// Services: processes that listen on a TCP port, such as dev servers, with who
// started them and how.
//
// - lsof lists the listening processes and their working folders.
// - ps gives the process tree and each process's environment. Claude Code sets
//   CLAUDE_CODE_SESSION_ID, CLAUDE_PID and AI_AGENT in the shells its tools
//   run, and every process they start inherits them, even after it detaches.
//   A terminal sets ITERM_SESSION_ID or TERM_PROGRAM; launchd sets XPC_SERVICE_NAME.
// - The session's transcript holds the Bash or Monitor call that started it.
//
// Apps (anything in /Applications or /System) and Claude Code's own sockets are
// left out. That also leaves out Docker: its ports belong to containers, not to
// whoever opened Docker Desktop.

import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { open, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import type { Service, ServiceCall, ServiceStarter } from "./types.ts";

const run = promisify(execFile);
const PROJECTS = join(homedir(), ".claude", "projects");
const C = { ...process.env, LC_ALL: "C" };

/** A service before the watcher adds what it knows about live sessions. */
export interface FoundService extends Omit<Service, "starter" | "stoppable"> {
  starter: ServiceStarter;
  claudePid?: number; // CLAUDE_PID: the Claude Code process that ran the tool
  transcriptTitle?: string;
}

interface Proc {
  pid: number;
  ppid: number;
  startedAt: number;
  command: string;
}

export class ServiceScanner {
  private calls = new CallIndex();
  private matched = new Map<string, { call?: ServiceCall; title?: string }>();

  async scan(): Promise<FoundService[]> {
    const listeners = await listening();
    if (!listeners.size) return [];
    const table = await processTable();
    const groups = group(listeners, table);
    const pids = [...groups.keys()];
    const [envs, cwds] = await Promise.all([environments(pids), workingFolders(pids)]);

    const services: FoundService[] = [];
    for (const [pid, ports] of groups) {
      const p = table.get(pid);
      if (!p || isSystem(p.command)) continue;
      const env = envs.get(pid) ?? {};
      const starter = starterOf(env);
      if (isBundled(p.command) && starter.kind !== "agent" && starter.kind !== "terminal") continue;
      const top = topOf(pid, table, Number(env.CLAUDE_PID) || 0);
      const service: FoundService = {
        id: `${pid}-${p.startedAt}`,
        pid,
        name: nameOf(p.command),
        command: p.command,
        launch: clean((top ?? p).command),
        ports: [...new Set(ports.map((l) => l.port))].sort((a, b) => a - b),
        network: ports.some((l) => !isLoopback(l.host)),
        cwd: cwds.get(pid),
        startedAt: p.startedAt,
        starter,
        claudePid: Number(env.CLAUDE_PID) || undefined,
      };
      if (starter.kind === "agent" && starter.sessionId) {
        let hit = this.matched.get(service.id);
        if (!hit) {
          const { calls, title } = await this.calls.read(starter.sessionId).catch(() => ({ calls: [], title: undefined }));
          const commands = top && top.pid !== pid ? [top.command, p.command] : [p.command];
          const call = matchCall(calls, top?.startedAt ?? p.startedAt, commands);
          hit = { call: call && { ...call, excerpt: excerpt(call.command, commands) }, title };
          if (hit.call || !title) this.matched.set(service.id, hit); // keep looking while the transcript may still grow
        }
        starter.call = hit.call;
        service.transcriptTitle = hit.title;
      }
      services.push(service);
    }
    // Forget matches for services that stopped.
    const ids = new Set(services.map((s) => s.id));
    for (const id of this.matched.keys()) if (!ids.has(id)) this.matched.delete(id);
    return services.sort((a, b) => b.startedAt - a.startedAt);
  }

  /**
   * Stops a service: SIGTERM to the top of its tree and every process under it,
   * then SIGKILL to those still running after 3 seconds. `protect` holds pids
   * that must never get a signal, such as Sidecar's own.
   */
  async stop(id: string, claudePid: number | undefined, protect: Set<number>) {
    const table = await processTable();
    const pid = Number(id.split("-")[0]);
    const p = table.get(pid);
    if (!p || `${p.pid}-${p.startedAt}` !== id) throw new Error("It has already stopped.");
    const top = topOf(pid, table, claudePid ?? 0) ?? p;
    const targets = treeOf(top.pid, table).filter((t) => t.pid > 1 && !protect.has(t.pid) && t.pid !== claudePid && !isSystem(t.command));
    if (!targets.some((t) => t.pid === pid)) throw new Error("Sidecar will not stop this process.");

    const signal = (t: Proc, sig: NodeJS.Signals) => {
      try {
        process.kill(t.pid, sig);
      } catch {
        // already gone
      }
    };
    for (const t of targets) signal(t, "SIGTERM");
    let left = targets;
    for (let waited = 0; waited < 3000 && left.length; waited += 250) {
      await new Promise((r) => setTimeout(r, 250));
      const now = await processTable();
      left = left.filter((t) => now.get(t.pid)?.startedAt === t.startedAt);
    }
    for (const t of left) signal(t, "SIGKILL");
    return { stopped: targets.length, forced: left.length };
  }
}

/** A process and every process under it. Exported for tests. */
export function treeOf(pid: number, table: Map<number, Proc>): Proc[] {
  const children = new Map<number, Proc[]>();
  for (const p of table.values()) children.set(p.ppid, [...(children.get(p.ppid) ?? []), p]);
  const out: Proc[] = [];
  const queue = [table.get(pid)].filter((p): p is Proc => !!p);
  while (queue.length) {
    const p = queue.shift()!;
    out.push(p);
    queue.push(...(children.get(p.pid) ?? []));
  }
  return out;
}

// ---- processes ----

export interface Listener {
  host: string; // "*", "127.0.0.1", "[::1]"
  port: number;
}

async function listening() {
  try {
    const { stdout } = await run("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"], { timeout: 5000, env: C });
    return parseListeners(stdout);
  } catch (error) {
    // lsof exits with 1 when nothing listens, with the output it has.
    return parseListeners(String((error as { stdout?: string }).stdout ?? ""));
  }
}

/** Parses `lsof -Fpn` output: a p<pid> line, then f and n<address> lines. Exported for tests. */
export function parseListeners(out: string): Map<number, Listener[]> {
  const found = new Map<number, Listener[]>();
  let pid = 0;
  for (const line of out.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1)) || 0;
    else if (line.startsWith("n") && pid) {
      const m = /^(.*):(\d+)$/.exec(line.slice(1));
      if (!m) continue;
      found.set(pid, [...(found.get(pid) ?? []), { host: m[1]!, port: Number(m[2]) }]);
    }
  }
  return found;
}

export const isLoopback = (host: string) => /^(127\.|\[::1\]|localhost)/.test(host);

async function processTable() {
  const { stdout } = await run("ps", ["-axww", "-o", "pid=,ppid=,lstart=,command="], {
    timeout: 5000,
    env: C, // LC_ALL=C: lstart in English, which Date.parse reads
    maxBuffer: 16 * 1024 * 1024,
  });
  return parseTable(stdout);
}

/**
 * Parses `ps -o pid=,ppid=,lstart=,command=`. lstart is the start time to the
 * second (Thu Dec 17 11:32:20 2026), the same on every scan, so pid and start
 * time name one process for its whole life. Exported for tests.
 */
export function parseTable(out: string): Map<number, Proc> {
  const table = new Map<number, Proc>();
  for (const line of out.split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(.*)$/.exec(line);
    if (!m) continue;
    const pid = Number(m[1]);
    table.set(pid, { pid, ppid: Number(m[2]), startedAt: Date.parse(m[3]!) || 0, command: m[4]!.trim() });
  }
  return table;
}

const SHELL = /^(-|\S*\/)?(zsh|bash|sh|fish|dash|login|tmux)(\s|$)/;

/**
 * Joins a listener into a listening ancestor of the same tree: a server and its
 * workers are one service. The tree ends at a shell, so a server never joins the
 * Claude Code process (which listens too) or a terminal above it. Exported for tests.
 */
export function group(listeners: Map<number, Listener[]>, table: Map<number, Proc>) {
  const groups = new Map<number, Listener[]>();
  const rootOf = (pid: number) => {
    let root = pid;
    let current = pid;
    for (let i = 0; i < 8; i++) {
      const parent = table.get(table.get(current)?.ppid ?? 0);
      if (!parent || parent.pid <= 1 || SHELL.test(parent.command) || isSystem(parent.command)) break;
      if (listeners.has(parent.pid)) root = parent.pid;
      current = parent.pid;
    }
    return root;
  };
  for (const [pid, ports] of listeners) {
    const root = rootOf(pid);
    groups.set(root, [...(groups.get(root) ?? []), ...ports]);
  }
  return groups;
}


/** The top of the service's own tree: the last process before a shell, the Claude Code process or launchd. */
export function topOf(pid: number, table: Map<number, Proc>, claudePid = 0): Proc | undefined {
  let top = table.get(pid);
  for (let i = 0; top && i < 12; i++) {
    const parent = table.get(top.ppid);
    if (!parent || parent.pid <= 1 || parent.pid === claudePid || SHELL.test(parent.command)) break;
    top = parent;
  }
  return top;
}

/** Apps, macOS itself and Claude Code: never a service, and never stopped from Sidecar. */
function isSystem(command: string) {
  const exe = command.split(/\s+/)[0] ?? "";
  return /^\/(Applications|System|usr\/libexec|usr\/sbin)\//.test(exe) || exe.includes("/claude/versions/") || basename(exe) === "claude";
}

/**
 * A program inside a bundle or /Library: an app's helper when launchd starts it,
 * but a dev server when you or an agent do (python.org's Python runs from
 * /Library/Frameworks/Python.framework/…/Python.app).
 */
function isBundled(command: string) {
  const exe = command.split(/\s+/)[0] ?? "";
  return exe.startsWith("/Library/") || exe.includes(".app/Contents/");
}

async function environments(pids: number[]) {
  const envs = new Map<number, Record<string, string>>();
  if (!pids.length) return envs;
  try {
    const { stdout } = await run("ps", ["eww", "-o", "pid=,command=", "-p", pids.join(",")], {
      timeout: 5000,
      env: C,
      maxBuffer: 16 * 1024 * 1024,
    });
    for (const line of stdout.split("\n")) {
      const m = /^\s*(\d+)\s+(.*)$/.exec(line);
      if (m) envs.set(Number(m[1]), parseEnv(m[2]!));
    }
  } catch {
    // processes gone: no environment
  }
  return envs;
}

const KEYS = ["CLAUDE_CODE_SESSION_ID", "CLAUDE_PID", "AI_AGENT", "CLAUDE_JOB_DIR", "ITERM_SESSION_ID", "REX_BLOCK", "TERM_PROGRAM", "XPC_SERVICE_NAME"];

/** The variables Sidecar needs from `ps eww` output, which puts the environment after the command. Exported for tests. */
export function parseEnv(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of KEYS) {
    const m = new RegExp(`(?:^|\\s)${key}=(\\S*)`).exec(text);
    if (m) env[key] = m[1]!;
  }
  return env;
}

async function workingFolders(pids: number[]) {
  const cwds = new Map<number, string>();
  if (!pids.length) return cwds;
  let out = "";
  try {
    ({ stdout: out } = await run("lsof", ["-a", "-d", "cwd", "-Fn", "-p", pids.join(",")], { timeout: 5000, env: C }));
  } catch (error) {
    out = String((error as { stdout?: string }).stdout ?? "");
  }
  let pid = 0;
  for (const line of out.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1)) || 0;
    else if (line.startsWith("n") && pid) cwds.set(pid, line.slice(1));
  }
  return cwds;
}

// ---- who and how ----

/** Who started the process, from its environment. Exported for tests. */
export function starterOf(env: Record<string, string>): ServiceStarter {
  if (env.AI_AGENT || env.CLAUDE_CODE_SESSION_ID) {
    return {
      kind: "agent",
      agent: agentName(env.AI_AGENT),
      sessionId: env.CLAUDE_CODE_SESSION_ID || undefined,
      alive: false,
      jobId: /\/jobs\/([^/\s]+)/.exec(env.CLAUDE_JOB_DIR ?? "")?.[1],
    };
  }
  if (env.ITERM_SESSION_ID) return { kind: "terminal", terminal: "iTerm" };
  if (env.REX_BLOCK) return { kind: "terminal", terminal: "Rex" };
  if (env.TERM_PROGRAM) return { kind: "terminal", terminal: env.TERM_PROGRAM === "Apple_Terminal" ? "Terminal" : env.TERM_PROGRAM.replace(/\.app$/, "") };
  if (env.XPC_SERVICE_NAME && env.XPC_SERVICE_NAME !== "0") return { kind: "launchd", label: env.XPC_SERVICE_NAME };
  return { kind: "unknown" };
}

/** claude-code_2-1-336_agent → Claude Code 2.1.336. Other agents keep their own name. */
export function agentName(value?: string) {
  if (!value) return "Claude Code";
  const m = /^claude-code_([\d-]+)(_|$)/.exec(value);
  if (m) return `Claude Code ${m[1]!.replace(/-/g, ".")}`;
  return value.replace(/_agent$/, "").replace(/[_-]+/g, " ").trim();
}

const RUNTIMES = /^(node|nodejs|bun|deno|python[\d.]*|ruby|php|java|tsx|ts-node)$/i; // python.org's binary is "Python"

/** Where the program starts in a command line: after its runtime and the runtime's flags (node --no-warnings x.js). */
function programAt(words: string[]) {
  let i = 0;
  while (i < words.length - 1 && RUNTIMES.test(basename(words[i]!))) {
    i++;
    while (i < words.length - 1 && words[i]!.startsWith("-")) i++;
  }
  return i;
}

/** A program's name from its path: …/astro/astro.js → astro; …/portless/dist/cli.js → portless. */
function programName(exe: string) {
  const name = basename(exe).replace(/\.(m|c)?(j|t)s$|\.py$/, "");
  if (!/^(cli|index|main|server|bin|run)$/.test(name)) return name;
  const pkg = /node_modules\/((?:@[^/]+\/)?[^/]+)\/(?!.*node_modules\/)/.exec(exe)?.[1];
  return pkg ? basename(pkg) : name;
}

/** A short name from a command line: node …/astro/astro.js dev --port 4321 → astro dev. Exported for tests. */
export function nameOf(command: string) {
  const words = command.split(/\s+/).filter(Boolean);
  const i = programAt(words);
  const name = programName(words[i] ?? command);
  const sub = words[i + 1];
  return sub && /^[a-z][\w:-]*$/.test(sub) ? `${name} ${sub}` : name;
}

/** A command line without its runtime and the program's path: /…/node /opt/homebrew/bin/pnpm dev → pnpm dev. Exported for tests. */
export function clean(command: string) {
  const words = command.split(/\s+/).filter(Boolean);
  const i = programAt(words);
  return [programName(words[i] ?? ""), ...words.slice(i + 1)].join(" ");
}

/** A command that keeps running after the shell or session ends, on purpose. */
export const DETACHED = /\b(nohup|setsid|disown)\b|(^|[^&>|])&\s*($|[;)]|\s+\S)/;

/** Words of a command, each path cut to its last part: "$DIR/tmp/dist" and /a/tmp/dist both give "dist". */
function words(command: string) {
  return command
    .split(/[\s'"`;|&()<>=]+/)
    .map((w) => basename(w).replace(/\.(m|c)?js$/, "").toLowerCase())
    .filter((w) => w && !RUNTIMES.test(w));
}

/**
 * The tool call that started a process. The call must come shortly before the
 * process and name its program; the call that holds most of the command's
 * arguments wins, then the closest in time. `commands` are the commands to look
 * for: the top of the process tree first, then the listening process. Exported for tests.
 */
export function matchCall(calls: ServiceCall[], startedAt: number, commands: string[]): ServiceCall | undefined {
  let best: { call: ServiceCall; score: number; gap: number } | undefined;
  for (const call of calls) {
    const gap = startedAt - call.at;
    if (gap < -15_000 || gap > 15 * 60_000) continue; // the process starts within seconds of the call; ps rounds to the second
    const said = new Set(words(call.command));
    for (const command of commands) {
      const [program, ...args] = words(clean(command));
      if (!program || !said.has(program)) continue;
      const score = args.length ? args.filter((a) => said.has(a)).length / args.length : 1;
      if (score < 0.5) continue;
      if (!best || score > best.score || (score === best.score && Math.abs(gap) < Math.abs(best.gap))) best = { call, score, gap };
    }
  }
  return best?.call;
}

const escape = (text: string) => text.replace(/[.*+?^$|{}()[\]\\]/g, "\\$&");

/**
 * The part of a call that started the service: from the program's name to the
 * next redirect or separator. Of several mentions, the one with most of the
 * command's arguments. Exported for tests.
 */
export function excerpt(command: string, commands: string[]): string | undefined {
  let best: { text: string; score: number } | undefined;
  for (const c of commands) {
    const [program, ...args] = words(clean(c));
    if (!program) continue;
    const mention = new RegExp(`(?:^|[\\s/(])${escape(program)}(?=\\s|$)`, "gi");
    for (const m of command.matchAll(mention)) {
      const from = m.index + m[0].length - program.length;
      const text = command.slice(from).split(/\s*(?:\d?>|\|\||\||&&|;|&|\)|\n)/)[0]!.trim().replace(/['"]+$/, "");
      const said = new Set(words(text));
      const score = args.filter((a) => said.has(a)).length;
      if (!best || score > best.score) best = { text, score };
    }
  }
  return best && best.text.length > 160 ? `${best.text.slice(0, 159)}…` : best?.text;
}

// ---- transcripts ----

interface FileIndex extends Titled {
  offset: number;
}

/** What one transcript says: its tool calls and the titles you or Claude gave it. */
export interface Titled {
  calls: ServiceCall[];
  customTitle?: string; // set with /rename
  aiTitle?: string;
}

/** Bash and Monitor calls of a session, from its transcript and its subagents' transcripts. Reads each file once, then only what was added. */
class CallIndex {
  private files = new Map<string, FileIndex>();
  private where = new Map<string, string>(); // sessionId → its project folder in ~/.claude/projects

  async read(sessionId: string) {
    const dir = await this.dirOf(sessionId);
    if (!dir) return { calls: [], title: undefined };
    const main = join(dir, `${sessionId}.jsonl`);
    const subagents = await readdir(join(dir, sessionId, "subagents")).catch(() => [] as string[]);
    const paths = [main, ...subagents.filter((f) => f.endsWith(".jsonl")).map((f) => join(dir, sessionId, "subagents", f))];
    const calls: ServiceCall[] = [];
    let title: string | undefined;
    for (const path of paths) {
      const index = await this.update(path, path !== main).catch(() => undefined);
      if (!index) continue;
      calls.push(...index.calls);
      if (path === main) title = index.customTitle ?? index.aiTitle;
    }
    return { calls, title };
  }

  private async dirOf(sessionId: string) {
    const hit = this.where.get(sessionId);
    if (hit) return hit;
    for (const dir of await readdir(PROJECTS).catch(() => [] as string[])) {
      const full = join(PROJECTS, dir);
      if (await stat(join(full, `${sessionId}.jsonl`)).catch(() => undefined)) {
        this.where.set(sessionId, full);
        return full;
      }
    }
    return undefined;
  }

  private async update(path: string, subagent: boolean) {
    const index = this.files.get(path) ?? { offset: 0, calls: [] };
    this.files.set(path, index);
    const { size } = await stat(path);
    if (size < index.offset) Object.assign(index, { offset: 0, calls: [], customTitle: undefined, aiTitle: undefined }); // replaced
    if (size === index.offset) return index;

    // Read only whole lines: the last one may still be being written.
    const handle = await open(path, "r");
    let end = size;
    try {
      const last = Buffer.alloc(1);
      await handle.read(last, 0, 1, size - 1);
      if (last[0] !== 0x0a) end = size - 1; // stop before the cut line; it is read next time
    } finally {
      await handle.close();
    }
    let consumed = 0;
    const lines = createInterface({ input: createReadStream(path, { start: index.offset, end: Math.max(index.offset, end - 1) }), crlfDelay: Infinity });
    for await (const line of lines) {
      consumed += Buffer.byteLength(line) + 1;
      if (index.offset + consumed > end) break; // the cut line
      readLine(line, subagent, index);
    }
    index.offset = Math.min(end, index.offset + consumed);
    return index;
  }
}

/** Takes the Bash and Monitor calls and the title from one transcript line. Exported for tests. */
export function readLine(line: string, subagent: boolean, index: Titled) {
  const title = line.includes('"type":"custom-title"') || line.includes('"type":"ai-title"');
  const tool = line.includes('"tool_use"') && (line.includes('"name":"Bash"') || line.includes('"name":"Monitor"'));
  if (!title && !tool) return;
  let record: any;
  try {
    record = JSON.parse(line);
  } catch {
    return;
  }
  if (record.type === "custom-title" && typeof record.customTitle === "string") index.customTitle = record.customTitle;
  if (record.type === "ai-title" && typeof record.aiTitle === "string") index.aiTitle = record.aiTitle;
  if (record.type !== "assistant" || !record.timestamp || !Array.isArray(record.message?.content)) return;
  const at = Date.parse(record.timestamp);
  for (const block of record.message.content) {
    if (block?.type !== "tool_use" || (block.name !== "Bash" && block.name !== "Monitor")) continue;
    const command = block.input?.command;
    if (typeof command !== "string" || !command.trim()) continue;
    const background = block.input?.run_in_background === true;
    index.calls.push({
      tool: block.name,
      command: command.trim(),
      description: typeof block.input?.description === "string" ? block.input.description : undefined,
      background,
      detached: !background && DETACHED.test(command),
      subagent: subagent || record.isSidechain === true,
      at,
    });
  }
}
