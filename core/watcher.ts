// Watches every Claude Code session on this Mac without installing anything.
//
// Sources, both written by Claude Code itself:
// - ~/.claude/sessions/<pid>.json: one file per running process, with its
//   status (busy, idle …), name and working directory. Undocumented.
// - ~/.claude/projects/<cwd>/<sessionId>.jsonl: the transcript. Internal format.

import { execFile } from "node:child_process";
import { readdir, readFile, access } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { BranchPrs } from "./branch-prs.ts";
import { readConnection } from "./connect.ts";
import { DATA_DIR } from "./data-dir.ts";
import { GitHub } from "./github.ts";
import { HookStore } from "./hooks.ts";
import { sessionWork } from "./work.ts";
import { readPlan } from "./plan.ts";
import { hasPlan, readyPlan, saysStart, settlePlan, startPrompt } from "./plan-file.ts";
import { firstSentence, suggestion } from "./suggest.ts";
import { SUMMARIZER_DIR, Summarizer } from "./summarize.ts";
import { fileChanges } from "./files.ts";
import { runInTab } from "./launch.ts";
import { localRun } from "./run-local.ts";
import { runningApp } from "./running.ts";
import { localRepo, parseGithubRemote } from "./repo.ts";
import { pathFor, readSetup, readSkills } from "./setup.ts";
import { SkillUsageScanner } from "./skill-usage.ts";
import { fileDiff } from "./diff.ts";
import { editors, openFile, openInEditor } from "./editor.ts";
import { readJobs } from "./jobs.ts";
import { ServiceScanner, type FoundService } from "./services.ts";
import { exitChoice, keysFor, parseMenu, pressKeys, readScreen, typeText } from "./screen.ts";
import { ancestorIn, focus, forget, terminalOf } from "./terminal.ts";
import { TranscriptReader } from "./transcript.ts";
import type { Connection, Job, Project, Service, Session, SessionState, Snapshot } from "./types.ts";

const run = promisify(execFile);
const CLAUDE = join(homedir(), ".claude");
const REGISTRY = join(CLAUDE, "sessions");
const PROJECTS = join(CLAUDE, "projects");

interface RegistryEntry {
  pid: number;
  sessionId: string;
  cwd: string;
  startedAt: number;
  kind?: string;
  status?: string;
  name?: string;
  statusUpdatedAt?: number;
  sessionSince?: number;
  waitingFor?: string; // with status "waiting", such as "permission prompt"
}

interface Tracked {
  session: Session;
  reader?: TranscriptReader;
  readerFor?: string; // the sessionId the reader belongs to
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function exists(path: string) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export class Watcher {
  private tracked = new Map<string, Tracked>();
  private projects = new Map<string, Project>();
  private repoCheckedAt = new Map<string, number>(); // project key → when its git state was last read
  private projectOf = new Map<string, { key: string; name: string; repo?: string }>();
  private dismissed = new Set<string>();
  /** Sessions closed from Ward: their cards go when they end, with no Dismiss. */
  private closing = new Set<string>();
  /** Folders whose project Ward has just started: folder → when. */
  private started = new Map<string, number>();
  private timer?: NodeJS.Timeout;
  private busy = false;
  private last = "";
  private listeners = new Set<(s: Snapshot) => void>();
  private hooks = new HookStore(join(DATA_DIR, "status-lines.json"));
  readonly github = new GitHub(() => this.emit());
  readonly branchPrs = new BranchPrs(() => this.emit());
  private usage = new SkillUsageScanner();
  private jobs: Job[] = [];
  private usageTimer?: ReturnType<typeof setInterval>;
  private services = new ServiceScanner();
  private found: FoundService[] = [];
  private servicesTimer?: ReturnType<typeof setTimeout>;
  private summarizer = new Summarizer(() => void this.tick());
  private connection?: Connection;
  private firstScan = true;
  private scanned!: () => void;
  /** Settles once the first scan of the sessions is done (the first snapshot can come earlier, from GitHub). */
  readonly ready = new Promise<void>((resolve) => (this.scanned = resolve));
  sound = true;
  /** Called when a session starts waiting on you. */
  onAlert?: (session: Session) => void;

  start(intervalMs = 1000) {
    if (this.timer) return;
    void this.hooks.load().then(() => this.tick());
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.github.start();
    this.usageTimer = setInterval(() => void this.usage.scan(), 5 * 60_000);
    setTimeout(() => void this.usage.scan(), 3000);
    void this.scanServices();
  }

  /** Lists the processes that listen on a port every 5 seconds: lsof is too slow for every tick. */
  private async scanServices() {
    try {
      this.found = await this.services.scan();
      this.emit();
    } catch (error) {
      console.error("[ward] service scan failed", error);
    }
    clearTimeout(this.servicesTimer); // a stop can run a scan between two timed ones: keep one timer
    if (this.timer) this.servicesTimer = setTimeout(() => void this.scanServices(), 5000);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = undefined;
    this.github.stop();
    this.branchPrs.stop();
    clearInterval(this.usageTimer);
    clearTimeout(this.servicesTimer);
  }

  subscribe(listener: (s: Snapshot) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Brings the session's terminal pane to the front. */
  async jump(key: string) {
    const s = this.tracked.get(key)?.session;
    if (!s) throw new Error("This session is no longer running.");
    if (s.state === "ended") throw new Error("This session has ended.");
    if (s.kind === "bg") throw new Error("Background sessions have no terminal pane.");
    await focus(await terminalOf(s.pid));
  }

  /** Picks option `index` of the menu on screen, if the menu is still the one you saw. */
  async choose(key: string, index: number, label: string) {
    const s = this.actionable(key);
    const terminal = await terminalOf(s.pid);
    const menu = parseMenu(await readScreen(terminal));
    if (!menu) throw new Error("The prompt is no longer open.");
    if (menu.options[index]?.label !== label) throw new Error("The prompt changed. Look at it again.");
    await pressKeys(terminal, keysFor(menu, index));
    setTimeout(() => void this.tick(), 400);
  }

  /** Types a message into an idle session and sends it. */
  async reply(key: string, text: string) {
    const s = this.actionable(key);
    const message = text.trim();
    if (!message) throw new Error("The message is empty.");
    if (s.state !== "idle") throw new Error("You can reply only when the session is idle.");
    const terminal = await terminalOf(s.pid);
    await typeText(terminal, message);
    await new Promise((r) => setTimeout(r, 150)); // let the paste land before Enter
    await pressKeys(terminal, ["enter"]);
  }

  /** Asks an idle session to implement the plan it wrote. `updatedAt` is the version on the card: a newer one must be seen first. */
  async startPlan(key: string, updatedAt: number) {
    const { s, plan } = await this.planOf(key);
    if (plan.updatedAt !== updatedAt) throw new Error("The plan changed just now. Look at it again, then start it.");
    await this.reply(key, startPrompt(plan));
    await settlePlan(s.sessionId, plan);
    void this.tick();
  }

  /** Takes a plan off the card without starting it. The file stays. */
  async hidePlan(key: string) {
    const { s, plan } = await this.planOf(key);
    await settlePlan(s.sessionId, plan);
    void this.tick();
  }

  async openPlan(key: string) {
    await openInEditor((await this.planOf(key)).plan.path);
  }

  /** Opens a file from the session's Changes list. Only a file on that list is accepted. */
  async openChanged(key: string, path: string) {
    const s = this.tracked.get(key)?.session;
    if (!s?.files?.edited.some((f) => f.path === path)) throw new Error("That file is not in this session's changes any more.");
    await openFile(path);
  }

  /** The diff of a file from the session's Changes list. */
  async diff(key: string, path: string) {
    const file = this.tracked.get(key)?.session.files?.edited.find((f) => f.path === path);
    if (!file) throw new Error("That file is not in this session's changes any more.");
    return fileDiff(file);
  }

  private async planOf(key: string) {
    const s = this.tracked.get(key)?.session;
    if (!s) throw new Error("This session is no longer running.");
    const plan = await readyPlan(s.sessionId);
    if (!plan) throw new Error("This session has no plan to start.");
    return { s, plan };
  }

  /** Runs /compact in an idle session, typed as you would, so its slash menu picks it. */
  async compact(key: string) {
    const s = this.actionable(key);
    if (s.state !== "idle") throw new Error("You can compact only when the session is idle.");
    const terminal = await terminalOf(s.pid);
    await typeText(terminal, "/compact", { paste: false });
    await new Promise((r) => setTimeout(r, 300)); // let the slash menu open
    await pressKeys(terminal, ["enter"]);
  }

  /**
   * Closes an idle session when its work is done: runs /exit, which ends
   * Claude Code and leaves the tab at its shell. With background work running,
   * Claude Code asks first, and Ward picks "Exit and stop tasks". Then it
   * stops the services the session started that still run: stopping a task
   * does not always end a dev server's own children.
   */
  async close(key: string) {
    const s = this.actionable(key);
    if (s.state !== "idle") throw new Error("You can close a session only when it is idle.");
    const services = this.found
      .map((f) => this.service(f))
      .filter((v) => v.starter.kind === "agent" && v.starter.sessionKey === key && v.stoppable)
      .map((v) => v.id);
    const terminal = await terminalOf(s.pid);
    await typeText(terminal, "/exit", { paste: false });
    await sleep(300); // let the slash menu open
    await pressKeys(terminal, ["enter"]);
    this.closing.add(key);

    // Wait for the process to end, or for the menu Claude Code shows when background work runs.
    for (let i = 0; i < 25 && alive(s.pid); i++) {
      await sleep(200);
      const menu = await this.readMenu(terminal);
      if (!menu) continue;
      const choice = exitChoice(menu);
      if (choice === undefined) {
        this.closing.delete(key);
        throw new Error("Claude Code asked something before it exits. Answer it in the terminal.");
      }
      await pressKeys(terminal, keysFor(menu, choice));
      break;
    }
    for (let i = 0; i < 25 && alive(s.pid); i++) await sleep(200);
    if (alive(s.pid)) {
      this.closing.delete(key);
      throw new Error("The session did not exit. Look at its terminal.");
    }
    if (services.length) await this.stopServices(services);
    void this.tick();
  }

  /** Runs the session's project on this Mac, in a new terminal tab, unless it runs already. */
  async runLocal(key: string) {
    const s = this.tracked.get(key)?.session;
    if (!s || s.state === "ended") throw new Error("This session is no longer running.");
    const project = await localRun(s.cwd);
    if (!project) throw new Error("Ward found no command that runs this project.");
    const { dir, command } = project;
    // Two cards can share a folder, and a server takes a moment to listen.
    if (Date.now() - (this.started.get(dir) ?? 0) < 15_000) throw new Error("It is starting. Look at its terminal tab.");
    this.started.set(dir, Date.now());
    try {
      await this.scanServices();
      const running = runningApp(project, this.found.map((f) => this.service(f)))[0];
      if (running) throw new Error(`It runs already, on port ${running.ports[0]}.`);
      await runInTab(dir, command);
    } catch (error) {
      this.started.delete(dir);
      throw error;
    }
  }

  /** Presses Esc in a working session, which stops its turn. */
  async interrupt(key: string) {
    const s = this.actionable(key);
    if (s.state !== "working") throw new Error("The session is not working.");
    await pressKeys(await terminalOf(s.pid), ["escape"]);
  }

  private actionable(key: string) {
    const s = this.tracked.get(key)?.session;
    if (!s) throw new Error("This session is no longer running.");
    if (!canAct(s)) throw new Error("Ward can act only on sessions in iTerm or Rex.");
    return s;
  }

  private async readMenu(terminal: Awaited<ReturnType<typeof terminalOf>>) {
    try {
      return parseMenu(await readScreen(terminal));
    } catch {
      return undefined;
    }
  }

  /** A Claude Code hook event, from bin/ward-hook. */
  hook(payload: unknown) {
    if (this.hooks.event(payload)) void this.tick();
  }

  /** The status line's JSON, from bin/ward-statusline. */
  statusLine(payload: unknown) {
    if (this.hooks.status(payload)) void this.tick();
  }

  setSound(on: boolean) {
    this.sound = on;
    this.emit(true);
  }

  dismiss(key: string) {
    const t = this.tracked.get(key);
    if (t?.session.state !== "ended") return;
    this.dismissed.add(key);
    this.tracked.delete(key);
    this.emit(true);
  }

  /** Setup files and skills for the shown projects; starts a usage scan if the last one is over a minute old. */
  async setup() {
    const projects = this.snapshot().projects.map((p) => ({ key: p.key, name: p.name }));
    if (!this.usage.scanning && Date.now() - (this.usage.scannedAt ?? 0) > 60_000) void this.usage.scan();
    const [groups, skills, editor] = await Promise.all([readSetup(projects), readSkills(projects, this.usage.totals()), editors()]);
    return { groups, skills, editor, usage: { scanning: this.usage.scanning, scannedAt: this.usage.scannedAt, days: 30 } };
  }

  /** Opens a file from the Setup or Skills list in your editor. */
  async open(id: string) {
    const path = pathFor(id);
    if (!path) throw new Error("That file is not in the list any more. Reopen the list.");
    await openInEditor(path);
  }

  snapshot(): Snapshot {
    const sessions = [...this.tracked.values()].map((t) => t.session).sort((a, b) => a.startedAt - b.startedAt);
    const used = new Set(sessions.map((s) => s.projectKey));
    const projects = [...this.projects.values()].filter((p) => used.has(p.key)).sort((a, b) => a.firstSeen - b.firstSeen);
    return {
      now: Date.now(),
      sound: this.sound,
      connection: this.connection,
      prs: this.github.state,
      branches: this.branchPrs.state,
      branchesError: this.branchPrs.error,
      limits: this.hooks.limits,
      projects,
      sessions,
      services: this.found.map((f) => this.service(f)),
    };
  }

  /** Processes a service stop must never signal: Ward's own server and every live Claude Code session. */
  private protected() {
    const pids = new Set([process.pid, process.ppid]);
    for (const t of this.tracked.values()) if (t.session.pid > 0 && t.session.state !== "ended") pids.add(t.session.pid);
    return pids;
  }

  /** Stops a service from the Services list, then lists the services again. */
  /**
   * Stops services from the Services list, all at once, then lists the services
   * again. One that has already stopped counts as stopped. Throws with what
   * could not be stopped and why.
   */
  async stopServices(ids: string[]) {
    const protect = this.protected();
    const results = await Promise.allSettled(
      ids.map(async (id) => {
        const found = this.found.find((f) => f.id === id);
        if (!found) return; // already stopped
        if (found.starter.kind === "launchd") throw new Error(`${found.name}: launchd would start it again, so stop it with launchctl.`);
        if (protect.has(found.pid)) throw new Error(`${found.name}: Ward will not stop itself or a Claude Code session.`);
        await this.services.stop(id, found.claudePid, protect).catch((error: Error) => {
          if (error.message !== "It has already stopped.") throw new Error(`${found.name}: ${error.message}`);
        });
      }),
    );
    await this.scanServices();
    const failed = results.flatMap((r) => (r.status === "rejected" ? [(r.reason as Error).message] : []));
    if (failed.length) {
      const stopped = ids.length - failed.length;
      throw new Error(`${ids.length > 1 ? `Stopped ${stopped} of ${ids.length}. ` : ""}${failed.join(" ")}`);
    }
  }

  /** Adds what Ward knows about the session that started a service: its card, its title, whether it still runs. */
  private service({ claudePid, transcriptTitle, ...f }: FoundService): Service {
    const stoppable = f.starter.kind !== "launchd" && !this.protected().has(f.pid);
    if (f.starter.kind !== "agent") return { ...f, stoppable };
    const { sessionId, jobId } = f.starter;
    const live = [...this.tracked.values()]
      .map((t) => t.session)
      .find((s) => s.state !== "ended" && s.pid > 0 && (s.sessionId === sessionId || (!!claudePid && s.pid === claudePid)));
    const job = this.jobs.find((j) => (jobId && j.id === jobId) || (sessionId && j.sessionIds.includes(sessionId)));
    return {
      ...f,
      stoppable,
      starter: {
        ...f.starter,
        sessionKey: live?.key,
        title: live?.title ?? job?.name ?? transcriptTitle,
        jobId: f.starter.jobId ?? job?.id,
        alive: !!live || (!!claudePid && alive(claudePid)),
      },
    };
  }

  private emit(force = false) {
    const snap = this.snapshot();
    const { now: _now, ...rest } = snap;
    const key = JSON.stringify(rest);
    if (!force && key === this.last) return;
    this.last = key;
    for (const l of this.listeners) l(snap);
  }

  private async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.scan();
      if (this.firstScan) this.scanned();
      this.firstScan = false;
      const shown = new Set([...this.tracked.values()].map((t) => t.session.projectKey));
      await this.checkRepos(shown);
      this.connection = await readConnection();
      this.github.setRepos([...this.projects.values()].filter((p) => shown.has(p.key) && p.repo).map((p) => p.repo!));
      this.branchPrs.setBranches([...this.tracked.values()].flatMap(({ session: s }) =>
        s.state === "ended" ? [] : (s.work ?? []).flatMap((w) => (w.repo && w.branch && w.sha ? [{ repo: w.repo, branch: w.branch, sha: w.sha }] : [])),
      ));
      this.emit();
    } catch (error) {
      console.error("[ward] scan failed", error);
    } finally {
      this.busy = false;
    }
  }

  /** Reads each shown project's git state every 30 seconds, so a remote added or a push made shows without a restart. */
  private async checkRepos(shown: Set<string>) {
    const now = Date.now();
    const due = [...shown].filter((key) => now - (this.repoCheckedAt.get(key) ?? 0) > 30_000);
    await Promise.all(
      due.map(async (key) => {
        const p = this.projects.get(key);
        if (!p) return;
        this.repoCheckedAt.set(key, now);
        p.local = await localRepo(key);
        p.repo = p.local.github;
      }),
    );
  }

  private async scan() {
    const now = Date.now();
    const seen = new Set<string>();
    this.jobs = await readJobs();
    let files: string[] = [];
    try {
      files = (await readdir(REGISTRY)).filter((f) => f.endsWith(".json"));
    } catch {
      // No registry yet: Claude Code has not run on this Mac.
    }

    for (const file of files) {
      let entry: RegistryEntry;
      try {
        entry = JSON.parse(await readFile(join(REGISTRY, file), "utf8"));
      } catch {
        continue; // being written
      }
      if (!entry.pid || !entry.sessionId || !entry.cwd) continue;
      if (entry.cwd === SUMMARIZER_DIR) continue; // Ward's own summary call
      if (!alive(entry.pid)) continue;
      const key = `${entry.pid}-${entry.startedAt}`;
      if (this.dismissed.has(key)) continue;
      seen.add(key);
      await this.update(key, entry, now);
    }

    // Background jobs from today that have no live process still get a card:
    // a finished one shows its result, a blocked one waits on you.
    const liveIds = new Set([...this.tracked.values()].filter((t) => seen.has(t.session.key)).map((t) => t.session.sessionId));
    for (const job of this.jobs) {
      if (job.sessionIds.some((id) => liveIds.has(id)) || !job.cwd || job.updatedAt < startOfToday()) continue;
      const key = `job-${job.id}`;
      if (this.dismissed.has(key)) continue;
      seen.add(key);
      await this.updateJob(key, job, now);
    }

    // A session started from inside another one (a `claude` run by a Bash tool,
    // say) belongs to that session: its card shows it.
    const live = new Map<number, string>();
    for (const [key, t] of this.tracked) if (seen.has(key) && t.session.pid) live.set(t.session.pid, key);
    const pids = new Set(live.keys());
    for (const key of seen) {
      const s = this.tracked.get(key)!.session;
      const parent = s.pid ? await ancestorIn(s.pid, pids) : undefined; // job cards have no process
      s.parentKey = parent ? live.get(parent) : undefined;
    }

    // A process that left the registry, or died, has ended. It stays until
    // dismissed or until the day ends.
    const today = startOfToday();
    for (const [key, t] of this.tracked) {
      const s = t.session;
      if (!seen.has(key) && s.state !== "ended" && this.closing.delete(key)) {
        forget(s.pid);
        this.dismissed.add(key);
        this.tracked.delete(key);
        continue;
      }
      if (!seen.has(key) && s.state !== "ended") {
        forget(s.pid);
        s.state = "ended";
        s.stateSince = now;
        s.endedAt = now;
        s.waiting = undefined;
        s.parentKey = undefined; // an ended session stands alone
      }
      if (s.state === "ended" && (s.endedAt ?? now) < today) this.tracked.delete(key);
    }
  }

  private async update(key: string, entry: RegistryEntry, now: number) {
    let t = this.tracked.get(key);
    const project = await this.project(entry.cwd, now);
    if (!t) {
      t = {
        session: {
          key,
          pid: entry.pid,
          sessionId: entry.sessionId,
          kind: entry.kind ?? "interactive",
          registryStatus: entry.status ?? "",
          state: "unknown",
          stateSince: entry.statusUpdatedAt ?? now,
          title: entry.name ?? basename(entry.cwd),
          cwd: entry.cwd,
          projectKey: project.key,
          projectName: project.name,
          startedAt: entry.startedAt,
          activeSince: entry.sessionSince ?? entry.startedAt,
          transcriptFound: false,
          terminal: "other",
          waits: [],
        },
      };
      this.tracked.set(key, t);
    }
    const s = t.session;
    s.sessionId = entry.sessionId;
    s.kind = entry.kind ?? s.kind;
    s.registryStatus = entry.status ?? "";
    s.cwd = entry.cwd;
    s.activeSince = entry.sessionSince ?? entry.startedAt;
    const terminal = await terminalOf(entry.pid);
    s.terminal = entry.kind === "bg" ? "other" : terminal.app;
    s.terminalName = terminal.app === "other" ? terminal.name : undefined;
    s.projectKey = project.key;
    s.projectName = project.name;

    // /clear starts a new transcript in the same process.
    if (t.readerFor !== entry.sessionId) {
      const path = await this.transcriptPath(entry.cwd, entry.sessionId);
      t.reader = path ? new TranscriptReader(path) : undefined;
      t.readerFor = path ? entry.sessionId : undefined;
    }
    const r = t.reader;
    if (r) {
      try {
        await r.update();
        s.transcriptFound = true;
      } catch {
        s.transcriptFound = false;
      }
      s.branch = r.branch;
      s.model = r.model;
      s.contextTokens = r.contextTokens;
      s.lastPrompt = r.lastPrompt;
      s.action = r.action;
      s.waiting = r.waiting;
      s.activity = r.activity.snapshot();
      const reports = r.reports.list();
      s.reports = reports.length ? reports : undefined;
    }
    s.title = entry.name || r?.aiTitle || basename(entry.cwd);

    // Hooks add permission prompts, and the status line adds cost and context use.
    const hook = this.hooks.get(entry.sessionId);
    if (!s.waiting && hook?.waiting) s.waiting = hook.waiting;
    if (!r) s.waiting = hook?.waiting;
    // The registry also says when a session waits, and why; it needs no hooks.
    if (!s.waiting && entry.status === "waiting") {
      const why = entry.waitingFor ?? "";
      s.waiting = {
        kind: /permission/i.test(why) ? "permission" : /plan/i.test(why) ? "plan" : "question",
        text: why ? why[0]!.toUpperCase() + why.slice(1) : "Needs you",
        since: entry.statusUpdatedAt ?? now,
      };
    }
    // A background job's own record: its name, its status line, and whether it is blocked on you.
    const job = this.jobs.find((j) => j.sessionIds.includes(entry.sessionId));
    s.job = job;
    if (job) {
      s.title = entry.name || job.name || s.title;
      s.lastPrompt ??= job.intent;
      if (!s.waiting && job.state === "blocked") s.waiting = { kind: "job", text: job.detail ?? "Needs you", since: job.updatedAt };
    }
    s.cost = hook?.cost;
    s.permissionMode = hook?.permissionMode ?? job?.permissionMode;
    s.contextPercent = hook?.contextPercent;
    s.linesAdded = hook?.linesAdded;
    s.linesRemoved = hook?.linesRemoved;
    s.repo = hook?.repo;
    s.crons = hook?.crons;

    // Claude Code's task list first; a plan file for sessions without one.
    const tasks = r?.steps ?? [];
    const plan = tasks.length ? undefined : await readPlan(entry.sessionId);
    s.progress = tasks.length
      ? { source: "tasks", steps: tasks.map((t) => ({ ...t })) }
      : plan?.length
        ? { source: "plan", steps: plan }
        : undefined;

    const state = this.state(entry, s);
    const wait = s.waits.at(-1);
    if (wait && !wait.until && (state !== "waiting" || wait.kind !== s.waiting?.kind || wait.text !== s.waiting?.text)) {
      wait.until = now;
    }
    if (state === "waiting" && s.waiting && (!wait || wait.until)) {
      s.waits.push({ kind: s.waiting.kind, text: s.waiting.text, since: s.waiting.since });
      if (s.waits.length > 20) s.waits.shift();
      if (!this.firstScan && s.state !== "waiting") this.onAlert?.(s);
    }
    s.suggestion = state === "idle" ? suggestion(r?.lastReply) : undefined;
    s.proposal = s.suggestion && r?.lastReply ? this.summarizer.get(r.lastReply) : undefined;
    s.outcome = state === "idle" ? firstSentence(r?.lastReply) : undefined;
    s.outcomeAt = r?.lastReplyAt;
    s.recap = r?.recap;
    const others = [...this.tracked.values()].flatMap((o) =>
      o !== t && o.reader ? [{ cwd: o.session.cwd, edited: o.reader.edited, shell: o.reader.shell }] : [],
    );
    s.files = r && (r.edited.size || r.shell.length) ? await fileChanges(s.cwd, r.edited, r.shell, now, others) : undefined;
    s.run = s.kind === "bg" ? undefined : await localRun(s.cwd, now);
    s.plan = await readyPlan(entry.sessionId);
    s.planned = !!s.plan || (await hasPlan(entry.sessionId)) || undefined;
    if (s.plan && r?.lastPrompt && (r.lastPromptAt ?? 0) > s.plan.updatedAt && saysStart(r.lastPrompt)) {
      await settlePlan(entry.sessionId, s.plan); // you typed it instead
      s.plan = undefined;
    }
    s.work = await sessionWork(s.cwd, s.files, r?.shell, s.activeSince, now, others);

    // While a session waits, read its menu from the screen, so the window can offer the same choices.
    s.menu = state === "waiting" && canAct(s) ? await this.readMenu(terminal) : undefined;

    if (state !== s.state) {
      // Its turn may have opened a PR or answered a review.
      if (s.state === "working" && s.work?.length) void this.branchPrs.refresh();
      s.stateSince = s.state === "unknown" && state !== "waiting" ? entry.statusUpdatedAt ?? now : now;
      if (state === "waiting" && s.waiting) s.stateSince = s.waiting.since;
      s.state = state;
    }
  }

  /** A card for a background job with no live process. */
  private async updateJob(key: string, job: Job, now: number) {
    const project = await this.project(job.cwd!, now);
    let t = this.tracked.get(key);
    const state: SessionState = job.state === "done" ? "ended" : job.state === "blocked" ? "waiting" : "background";
    if (!t) {
      t = {
        session: {
          key,
          pid: 0,
          sessionId: job.sessionIds[0] ?? job.id,
          kind: "bg",
          registryStatus: job.state,
          state,
          stateSince: job.updatedAt,
          title: job.name ?? `Job ${job.id}`,
          cwd: job.cwd!,
          projectKey: project.key,
          projectName: project.name,
          startedAt: job.createdAt,
          activeSince: job.createdAt,
          transcriptFound: false,
          terminal: "other",
          waits: [],
        },
      };
      this.tracked.set(key, t);
    }
    const s = t.session;
    if (s.state !== state && state === "waiting" && !this.firstScan) this.onAlert?.(s);
    if (s.state !== state) s.stateSince = job.updatedAt;
    s.state = state;
    s.registryStatus = job.state;
    s.title = job.name ?? s.title;
    s.job = job;
    s.lastPrompt = job.intent;
    s.permissionMode = job.permissionMode;
    s.endedAt = state === "ended" ? job.updatedAt : undefined;
    s.waiting = state === "waiting" ? { kind: "job", text: job.detail ?? "Needs you", since: job.updatedAt } : undefined;
    s.outcome = job.result;
    s.outcomeAt = job.updatedAt;
  }

  private state(entry: RegistryEntry, s: Session): SessionState {
    if (s.waiting) return "waiting";
    if (entry.kind === "bg") return "background";
    switch (entry.status) {
      case "busy":
        return "working";
      case "idle":
      case "shell": // idle at the prompt, with a background shell still running
        return "idle";
      default:
        return "unknown";
    }
  }

  private async transcriptPath(cwd: string, sessionId: string) {
    const guess = join(PROJECTS, cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${sessionId}.jsonl`);
    if (await exists(guess)) return guess;
    try {
      for (const dir of await readdir(PROJECTS)) {
        const path = join(PROJECTS, dir, `${sessionId}.jsonl`);
        if (await exists(path)) return path;
      }
    } catch {
      // no projects folder
    }
    return undefined;
  }

  /** Groups worktrees of one repo under the repo's main folder. */
  private async project(cwd: string, now: number) {
    let p = this.projectOf.get(cwd);
    if (!p) {
      let root = cwd;
      try {
        const { stdout } = await run("git", ["-C", cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"], {
          timeout: 2000,
        });
        const common = stdout.trim();
        root = basename(common) === ".git" ? dirname(common) : common.replace(/\.git$/, "");
      } catch {
        // not a git folder: the folder is the project
      }
      p = { key: root, name: basename(root), repo: await githubRepo(cwd) };
      this.projectOf.set(cwd, p);
    }
    if (!this.projects.has(p.key)) this.projects.set(p.key, { ...p, firstSeen: now });
    return p;
  }
}

/** owner/name when the folder's origin remote is on github.com. */
async function githubRepo(cwd: string) {
  try {
    const { stdout } = await run("git", ["-C", cwd, "remote", "get-url", "origin"], { timeout: 2000 });
    return parseGithubRemote(stdout.trim());
  } catch {
    return undefined;
  }
}

/** Sessions Ward can type into: live, in a terminal pane it can reach. */
export function canAct(s: Session) {
  return s.state !== "ended" && s.kind !== "bg" && (s.terminal === "iTerm" || s.terminal === "Rex");
}
