import { Bot, ChevronRight, ClipboardList, FastForward, FilePen, GitBranch, Server, ShieldOff, Volume2, VolumeOff, X, type LucideIcon } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { Project, PullRequest, PullRequests, Service, Session, SessionState } from "../core/types.ts";
import { AgentAvatar } from "@/components/agent-avatar/agent-avatar";
import { Ward, setWardFavicon, type WardMood } from "@/components/ward/ward";
import { LinkBadge } from "@/components/link-badge/link-badge";
import { StatusBadge } from "@/components/status-badge/status-badge";
import { ToolCallChip } from "@/components/tool-call-chip/tool-call-chip";
import { cn } from "@/lib/utils";
import { count, duration, fullTime, model, money, time, tokens } from "./format.ts";
import { GlobalArea } from "./Global.tsx";
import { hasRepoTab, ProjectRepo } from "./Repo.tsx";
import { ChecksIcon, prStats } from "./Prs.tsx";
import { useStored } from "./useStored.ts";
import { Tab, TabList, TabPanel, Tabs } from "@/components/tabs/tabs";
import { CloseButton, CompactButton, MenuChoices, ReplyBox, ReplyButton, StopButton, Suggestion, SyncButton } from "./Actions.tsx";
import { ActivityPanel, RunningAgents } from "./Activity.tsx";
import { Progress, useOpen } from "./Progress.tsx";
import { Reports } from "./Reports.tsx";
import { Changes } from "./Changes.tsx";
import { JobPanel } from "./Job.tsx";
import { useSnapshot } from "./useSnapshot.ts";
import { REVEAL, reveal } from "./reveal.ts";
import { Services, SessionServices, SessionServicesProvider } from "./Services.tsx";
import { ShortcutMessage, ShortcutsButton, ShortcutsHelp, useShortcuts } from "./Keyboard.tsx";
import { NewSessionButton, NewSessionHeaderButton, NewSessionPanel } from "./NewSession.tsx";

const demo = new URLSearchParams(location.search).has("demo");

export function App() {
  const { snapshot, connection, now } = useSnapshot();
  const sessions = snapshot?.sessions ?? [];
  const count = (state: SessionState) => sessions.filter((s) => s.state === state).length;
  const waiting = count("waiting");
  const { family, topLevel } = useFamily(sessions);
  const keys = useShortcuts();
  useOutsideLinks();
  const [starting, setStarting] = useState(false);
  const mood: WardMood = waiting > 0 ? "alert" : count("working") === 0 ? "sleep" : "watch";
  useEffect(() => setWardFavicon(mood), [mood]);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <h1 className="-my-1 -ml-1 flex shrink-0 items-center gap-1 text-[13px] font-semibold">
          <Ward size={24} mood={mood} />
          Ward
          <DevMarker />
        </h1>
        <p aria-live="polite" className="min-w-0 flex-1 truncate text-right font-mono text-[11px] text-subtle-foreground tabular-nums">
          {snapshot ? (
            <>
              {waiting > 0 && <span className="text-status-waiting-foreground">{waiting} waiting · </span>}
              {waiting === 0 && count("working") === 0 && count("idle") > 0
                ? `${count("idle")} idle · all quiet`
                : `${count("working")} working · ${count("idle")} idle`}
              {count("background") > 0 && ` · ${count("background")} background`}
            </>
          ) : null}
        </p>
        <NewSessionHeaderButton open={starting} onToggle={() => setStarting(!starting)} />
        <ShortcutsButton open={keys.help} onToggle={() => keys.setHelp(!keys.help)} />
        {snapshot && <SoundToggle on={snapshot.sound} />}
      </div>
      {starting && <NewSessionPanel now={now} onDone={() => setStarting(false)} />}
      {keys.help && <ShortcutsHelp />}
      <NeedsYou sessions={sessions} now={now} />
      </header>

      {snapshot && !snapshot.hooks && !demo && sessions.length > 0 && (
        <p className="mx-4 mt-3 text-[12px] text-subtle-foreground">
          Hooks are not set up yet, so permission prompts and cost do not show.
        </p>
      )}

      {snapshot && <GlobalArea snapshot={snapshot} now={now} demo={demo} />}

      {connection === "lost" && (
        <p role="status" className="mx-4 mt-3 rounded-md bg-status-waiting-surface px-3 py-2 text-[12px] text-status-waiting-foreground">
          Lost the connection to the Ward server. Retrying…
        </p>
      )}

      <main className="flex-1 px-2 pb-6">
        {snapshot && sessions.length === 0 && (
          <div className="px-2 py-16 text-center">
            <Ward size={48} mood="sleep" className="mx-auto mb-3" />
            <p className="font-medium">No Claude Code sessions running</p>
            <p className="mt-1 text-subtle-foreground">Start claude in a terminal and it appears here. Quiet for now.</p>
          </div>
        )}

        {/* Project groups share the width in columns of at least 20rem. Their order
            never changes; only the number of columns follows the width. */}
        <Family.Provider value={family}>
          <SessionServicesProvider services={snapshot?.services ?? []}>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] items-start gap-x-4">
            {snapshot?.projects
              .filter((project) => topLevel.some((s) => s.projectKey === project.key))
              .map((project) => (
                <ProjectSection
                  key={project.key}
                  project={project}
                  rows={topLevel.filter((s) => s.projectKey === project.key)}
                  prs={snapshot.prs}
                  services={snapshot.services}
                  now={now}
                />
              ))}
          </div>
          </SessionServicesProvider>
        </Family.Provider>
      </main>
      <ShortcutMessage message={keys.message} />
    </div>
  );
}

/**
 * Says when this page comes from the dev server (dev.ward.localhost, a branch in
 * progress) and not the main one, with the branch, so the two are never mixed up.
 */
function DevMarker() {
  const [branch, setBranch] = useState<string>();
  useEffect(() => {
    if (demo) return;
    const check = () =>
      fetch("/api/instance")
        .then((r) => r.json() as Promise<{ dev: boolean; branch: string }>)
        .then((i) => setBranch(i.dev ? i.branch || "detached" : undefined), () => {});
    check();
    addEventListener("focus", check);
    return () => removeEventListener("focus", check);
  }, []);
  useEffect(() => {
    document.title = branch ? `Ward dev · ${branch}` : "Ward";
  }, [branch]);
  if (!branch) return null;
  return (
    <span
      title={`The dev server: branch ${branch}, from the ward-dev worktree. The main Ward is at ward.localhost.`}
      className="ml-1.5 inline-flex h-5 max-w-40 min-w-0 items-center gap-1 rounded-sm border border-primary/40 bg-primary/10 px-1.5 font-mono text-[11px] font-normal text-primary"
    >
      <span className="shrink-0">dev</span>
      <span className="min-w-0 truncate">· {branch}</span>
    </span>
  );
}

/**
 * Links to other sites (GitHub, a job's PR) open in your default browser
 * through the server: iTerm's Toolbelt web view drops links that open a new window.
 */
function useOutsideLinks() {
  useEffect(() => {
    if (demo) return;
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href^='http']");
      if (!link || link.origin === location.origin || e.defaultPrevented) return;
      e.preventDefault();
      void fetch("/api/open-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: link.href }),
      }).catch(() => window.open(link.href, "_blank"));
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
}

/** Sessions started from inside another live session, by the key of that session. */
const Family = createContext<Map<string, Session[]>>(new Map());

/** Splits sessions into those with their own row and those shown inside their parent's card. */
function useFamily(sessions: Session[]) {
  return useMemo(() => {
    const keys = new Set(sessions.filter((s) => s.state !== "ended").map((s) => s.key));
    const family = new Map<string, Session[]>();
    const topLevel: Session[] = [];
    for (const s of sessions) {
      if (s.parentKey && keys.has(s.parentKey)) family.set(s.parentKey, [...(family.get(s.parentKey) ?? []), s]);
      else topLevel.push(s);
    }
    return { family, topLevel };
  }, [sessions]);
}

/** The session and every session started from inside it. */
function withChildren(s: Session, family: Map<string, Session[]>): Session[] {
  return [s, ...(family.get(s.key) ?? []).flatMap((c) => withChildren(c, family))];
}

const PROJECT_TABS = ["agents", "repo", "services"] as const;
type ProjectTab = (typeof PROJECT_TABS)[number];

/** The services that belong to a project: started by one of its sessions, or running in its folder. */
function projectServices(project: Project, sessions: Session[], services: Service[]) {
  const keys = new Set(sessions.map((s) => s.key));
  return services.filter(
    (sv) =>
      (sv.starter.kind === "agent" && sv.starter.sessionKey && keys.has(sv.starter.sessionKey)) ||
      (sv.cwd && (sv.cwd === project.key || sv.cwd.startsWith(`${project.key}/`))),
  );
}

/**
 * A project under a header that folds it away. Unfolded, tabs split it: Agents
 * (its sessions, first because they are what you act on), Repo (GitHub, CI and
 * PRs) and Services (what its sessions left listening on a port). Folded, the
 * header still counts what waits on you. Each tab's count turns amber when it
 * holds something that waits on you, so a hidden tab never hides it.
 */
function ProjectSection(props: { project: Project; rows: Session[]; prs: PullRequests; services: Service[]; now: number }) {
  const { project, rows, prs, services, now } = props;
  const [open, setOpen] = useOpen(`ward.project.${project.key}`, true);
  const [stored, setTab] = useStored<ProjectTab>(`ward.project.tab.${project.key}`, "agents", PROJECT_TABS);
  const family = useContext(Family);
  const all = rows.flatMap((s) => withChildren(s, family));
  const waiting = all.filter((s) => s.state === "waiting").length;
  const working = all.filter((s) => s.state === "working").length;
  const pr = prStats(project, prs);
  const prsNeedYou = pr.needYou.length;
  const mine = projectServices(project, all, services);
  const leftover = mine.filter((sv) => sv.stoppable && sv.starter.kind === "agent" && !sv.starter.alive).length;
  const bodyId = `p-body-${project.key}`;
  const isQuiet = (s: Session) => s.state === "idle" && now - s.stateSince > QUIET_AFTER && withChildren(s, family).length === 1;
  const active = rows.filter((s) => !isQuiet(s));
  const quiet = rows.filter(isQuiet);
  const [quietOpen, setQuietOpen] = useOpen(`ward.fold.quiet.${project.key}`, false);

  const tabs: ProjectTab[] = ["agents", ...(hasRepoTab(project) ? (["repo"] as const) : []), ...(mine.length ? (["services"] as const) : [])];
  const tab = tabs.includes(stored) ? stored : "agents";

  // A "Needs you" chip asks for a session: open this project on its Agents tab if it holds it.
  useEffect(() => {
    const reveal = (e: Event) => {
      if (all.some((s) => s.key === (e as CustomEvent<string>).detail)) {
        setOpen(true);
        setTab("agents");
      }
    };
    addEventListener(REVEAL, reveal);
    return () => removeEventListener(REVEAL, reveal);
  });

  const local = project.local;
  const repoTitle = [
    pr.branch && `${pr.branch.name}: ${pr.branch.checks === "none" ? "no checks" : `checks ${pr.branch.checks}`}`,
    project.repo && `${pr.items.length} open ${pr.items.length === 1 ? "PR" : "PRs"}`,
    prsNeedYou > 0 && `${prsNeedYou} ${prsNeedYou === 1 ? "needs" : "need"} you`,
    local?.ahead && `${local.ahead} not pushed`,
    !project.repo && local && !local.holdsRepos && (local.remote ? "origin is not on GitHub" : local.git ? "not on GitHub" : "not a git repo"),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    // One surface per project, so its header, tabs and cards read as one group.
    // Cards inside are rounded-lg (10px); 6px of padding makes the outer corner 16px.
    <section
      aria-labelledby={`p-${project.key}`}
      className="mt-4 min-w-0 rounded-2xl border border-border bg-card p-1.5 dark:bg-foreground/[0.025]"
    >
      <h2 id={`p-${project.key}`} className={cn("flex min-w-0 items-center gap-1 px-0.5 pt-0.5", open && "pb-1.5")}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          title={project.key}
          onClick={() => setOpen(!open)}
          className="group flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-0.5 text-left font-mono text-[11px] text-muted-foreground transition-[color,background-color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
        >
          <ChevronRight
            size={12}
            strokeWidth={2}
            aria-hidden
            className={cn("shrink-0 transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")}
          />
          <span className="truncate font-medium text-foreground">{project.name}</span>
          <span className="shrink-0 text-subtle-foreground tabular-nums">{all.length}</span>
          {!open && (waiting > 0 || working > 0 || prsNeedYou > 0) && (
            <span className="min-w-0 truncate tabular-nums">
              {waiting > 0 && <span className="text-status-waiting-foreground"> · {waiting} waiting</span>}
              {working > 0 && <span className="text-subtle-foreground"> · {working} working</span>}
              {prsNeedYou > 0 && (
                <span className="text-status-waiting-foreground">
                  {" "}
                  · {prsNeedYou} {prsNeedYou === 1 ? "PR needs" : "PRs need"} you
                </span>
              )}
            </span>
          )}
        </button>
        <NewSessionButton cwd={project.key} name={project.name} />
      </h2>
      {open && (
        <Tabs id={bodyId} value={tab} onValueChange={(v) => setTab(v as ProjectTab)}>
          {tabs.length > 1 && (
            <TabList aria-label={`${project.name}`} className="mx-1 mb-2">
              <Tab
                value="agents"
                icon={<Bot size={13} strokeWidth={2} aria-hidden />}
                label="Agents"
                count={all.length}
                warn={waiting > 0}
                title={[`${all.length} ${all.length === 1 ? "session" : "sessions"}`, waiting > 0 && `${waiting} waiting on you`, working > 0 && `${working} working`].filter(Boolean).join(" · ")}
              />
              {tabs.includes("repo") && (
                <Tab
                  value="repo"
                  icon={pr.branch ? <ChecksIcon checks={pr.branch.checks} size={13} /> : <GitBranch size={13} strokeWidth={2} aria-hidden />}
                  label="Repo"
                  count={project.repo ? pr.items.length : undefined}
                  warn={prsNeedYou > 0}
                  title={repoTitle}
                />
              )}
              {tabs.includes("services") && (
                <Tab
                  value="services"
                  icon={<Server size={13} strokeWidth={2} aria-hidden />}
                  label="Services"
                  count={mine.length}
                  warn={leftover > 0}
                  title={`${mine.length} listening on a port${leftover ? `, ${leftover} outlived ${leftover === 1 ? "its session" : "their sessions"}` : ""}`}
                />
              )}
            </TabList>
          )}
          <TabPanel value="agents">
            <ul className="flex flex-col gap-1">
              {active.map((s) => (
                <Row key={s.key} session={s} now={now} pr={prFor(s, project.repo, prs.items)} />
              ))}
            </ul>
            {quiet.length > 0 && (
              <QuietSessions open={quietOpen} onOpenChange={setQuietOpen} sessions={quiet}>
                <ul className="flex flex-col gap-1">
                  {quiet.map((s) => (
                    <Row key={s.key} session={s} now={now} pr={prFor(s, project.repo, prs.items)} />
                  ))}
                </ul>
              </QuietSessions>
            )}
          </TabPanel>
          {tabs.includes("repo") && (
            <TabPanel value="repo">
              <ProjectRepo project={project} prs={prs} now={now} sessions={all} />
            </TabPanel>
          )}
          {tabs.includes("services") && (
            <TabPanel value="services" className="px-1">
              <Services items={mine} now={now} />
            </TabPanel>
          )}
        </Tabs>
      )}
    </section>
  );
}

/** Idle longer than this, a session folds into the project's quiet list. */
const QUIET_AFTER = 60 * 60_000;

/** Idle sessions you have not touched for an hour, folded into one line under the project. */
function QuietSessions(props: { open: boolean; onOpenChange: (open: boolean) => void; sessions: Session[]; children: React.ReactNode }) {
  const { open, onOpenChange, sessions, children } = props;
  const n = sessions.length;
  return (
    <div className="mt-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className="flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-muted-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
      >
        <ChevronRight
          size={12}
          strokeWidth={2}
          aria-hidden
          className={cn("shrink-0 transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")}
        />
        <span aria-hidden className="flex shrink-0 -space-x-1">
          {sessions.slice(0, 4).map((s) => (
            <AgentAvatar key={s.key} hash={s.key} size={14} className="ring-2 ring-background" />
          ))}
        </span>
        <span className="min-w-0 truncate">
          {n} quiet {n === 1 ? "session" : "sessions"}
          <span className="text-subtle-foreground"> · idle over an hour</span>
        </span>
      </button>
      {open && <div className="mt-1">{children}</div>}
    </div>
  );
}

/** One chip per session that waits on you, so none is missed below the fold or in another column. */
function NeedsYou({ sessions, now }: { sessions: Session[]; now: number }) {
  const waiting = sessions.filter((s) => s.state === "waiting").sort((a, b) => a.stateSince - b.stateSince);
  if (!waiting.length) return null;
  return (
    <nav aria-label="Sessions waiting on you" className="-mt-1 flex flex-wrap gap-1.5 px-4 pb-2.5">
      {waiting.map((s) => {
        const kind = s.waiting ? WAIT_LABEL[s.waiting.kind] : "waiting";
        return (
          <button
            key={s.key}
            type="button"
            onClick={() => reveal(s.key)}
            title={`${s.title}\n${kind}: ${s.waiting?.text ?? ""}`}
            aria-label={`${s.title}: ${kind}, waiting ${duration(now - s.stateSince)}`}
            className="inline-flex h-7 max-w-[min(100%,13rem)] min-w-0 items-center gap-1.5 rounded-md border border-status-waiting/40 bg-status-waiting-surface pr-2 pl-1.5 text-[12px] transition-[background-color] hover:bg-status-waiting/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
          >
            <AgentAvatar hash={s.key} size={14} />
            <span className="min-w-0 truncate text-foreground">{s.title}</span>
            <span className="shrink-0 font-mono text-[11px] text-status-waiting-foreground tabular-nums">{duration(now - s.stateSince)}</span>
          </button>
        );
      })}
    </nav>
  );
}

function canJump(s: Session) {
  return s.state !== "ended" && s.kind !== "bg" && (s.terminal === "iTerm" || s.terminal === "Rex");
}

function whyNoJump(s: Session) {
  if (s.state === "ended") return undefined;
  if (s.kind === "bg") return "Background session: it has no terminal pane";
  if (s.terminal === "other") return `Runs in ${s.terminalName ?? "another terminal"}: only iTerm and Rex panes can be opened`;
  return undefined;
}

function Row({ session: s, now, pr, nested = false }: { session: Session; now: number; pr?: PullRequest; nested?: boolean }) {
  const [error, setError] = useState<string>();
  const family = useContext(Family);
  const children = family.get(s.key) ?? [];
  const [replying, setReplying] = useState(false);
  // Folded, a card keeps its title, status, summary and an open prompt's choices.
  const [open, setOpen] = useOpen(`ward.card.${s.key}`, true);
  const bodyId = `s-body-${s.key}`;

  // A "Needs you" chip for this session, or for one started inside it, unfolds the card.
  useEffect(() => {
    const onReveal = (e: Event) => {
      if (withChildren(s, family).some((c) => c.key === (e as CustomEvent<string>).detail)) setOpen(true);
    };
    addEventListener(REVEAL, onReveal);
    return () => removeEventListener(REVEAL, onReveal);
  });
  useEffect(() => {
    if (s.state !== "idle") setReplying(false);
  }, [s.state]);
  const idle = s.state === "idle" && canJump(s);
  const ended = s.state === "ended";
  const jumpable = canJump(s);

  function fail(message: string) {
    setError(message);
    setTimeout(() => setError(undefined), 5000);
  }

  async function jump() {
    setError(undefined);
    if (demo) return;
    const res = await fetch(`/api/jump?key=${encodeURIComponent(s.key)}`, { method: "POST" }).catch(() => undefined);
    if (!res?.ok) fail((res ? await res.text() : "") || "Could not reach the Ward server.");
  }

  return (
    <li
      id={`s-${s.key}`}
      data-ok={idle && !!s.suggestion}
      data-project={s.projectKey}
      data-project-name={s.projectName}
      title={whyNoJump(s)}
      className={cn(
        "enter relative rounded-lg transition-colors duration-200",
        // The card the keyboard acts on.
        "outline-ring/60 has-[[data-shortcut=fold]:focus-visible]:outline-1",
        nested && "rounded-md border border-border",
        // Each state has its own surface and edge, so a glance down the list reads every agent:
        // green and moving while it works, amber when it needs you, blue when it is done.
        "before:pointer-events-none before:absolute before:inset-y-2 before:left-1.5 before:z-10 before:w-[3px] before:rounded-full",
        s.state === "working" && "bg-status-working-surface before:bg-status-working before:animate-pulse motion-reduce:before:animate-none",
        s.state === "waiting" && "bg-status-waiting-surface ring-1 ring-status-waiting/30 ring-inset before:bg-status-waiting",
        s.state === "idle" && "bg-status-idle-surface/70 before:bg-status-idle/70",
        s.state === "background" && "bg-muted/70 before:bg-subtle-foreground/40",
        ended && "opacity-60",
      )}
    >
      {s.state === "working" && <span aria-hidden className="card-sheen" />}
      {jumpable && (
        <button
          type="button"
          onClick={jump}
          data-shortcut="jump"
          aria-label={`Open ${s.title} in ${s.terminal}`}
          title={`${s.title}\nClick to open in ${s.terminal}`}
          className="absolute inset-0 cursor-default rounded-lg transition-[background-color] duration-150 hover:bg-foreground/[0.045] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:bg-foreground/[0.08]"
        />
      )}

      <div className={cn("pointer-events-none relative", nested ? "py-2 pr-2.5 pl-3.5" : "py-2.5 pr-3 pl-4")}>
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            aria-label={`Details of ${s.title}`}
            data-shortcut="fold"
            title={open ? "Fold this card (Return)" : "Unfold this card (Return)"}
            onClick={() => setOpen(!open)}
            className="pointer-events-auto relative -my-1 -mr-1 -ml-1.5 grid size-6 shrink-0 place-items-center rounded-md text-subtle-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
          >
            <ChevronRight
              size={12}
              strokeWidth={2}
              aria-hidden
              className={cn("transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")}
            />
          </button>
          <AgentAvatar hash={s.key} size={nested ? 16 : 20} animated={s.state === "working"} className={cn(ended && "grayscale")} />
          <p className="min-w-0 flex-1 truncate font-medium">{s.title}</p>
          {!open && children.length > 0 && (
            <span
              title={`${children.length} ${children.length === 1 ? "session" : "sessions"} started here: ${children.map((c) => c.title).join(", ")}`}
              className="flex shrink-0 -space-x-1"
            >
              {children.slice(0, 3).map((c) => (
                <AgentAvatar key={c.key} hash={c.key} size={14} className="ring-2 ring-background" />
              ))}
            </span>
          )}
          <ModeBadge mode={s.permissionMode} />
          {ended ? (
            <button
              type="button"
              aria-label={`Dismiss ${s.title}`}
              onClick={() => fetch(`/api/dismiss?key=${encodeURIComponent(s.key)}`, { method: "POST" })}
              className="pointer-events-auto relative -my-1 -mr-1 grid size-6 shrink-0 place-items-center self-center rounded-md text-subtle-foreground hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <X size={14} strokeWidth={2} aria-hidden />
            </button>
          ) : (
            <span title={`Started ${fullTime(s.activeSince)}`} className="shrink-0 font-mono text-[11px] text-subtle-foreground tabular-nums">
              {duration(now - s.activeSince)}
            </span>
          )}
        </div>

        {/* An idle card can hold three actions: the ones that do not fit move to a second line, on the right. */}
        <div className={cn("mt-1 flex min-w-0 items-center gap-2", idle && "flex-wrap justify-end gap-y-1")}>
          <StatusBadge
            className={cn(idle && "mr-auto")}
            status={s.state}
            label={s.state === "unknown" ? s.registryStatus || undefined : undefined}
            since={since(s, now)}
          />
          {summaryOf(s) ? <span className="flex-1" /> : <Detail session={s} />}
          {s.state === "working" && jumpable && <StopButton session={s} onError={fail} />}
          {idle && contextHigh(s) && <CompactButton session={s} onError={fail} />}
          {idle && <SyncButton session={s} onError={fail} />}
          {idle && !s.suggestion && !replying && (
            <ReplyButton
              onClick={() => {
                setReplying(true);
                setOpen(true);
              }}
            />
          )}
          {idle && <CloseButton session={s} onError={fail} />}
        </div>

        <Summary session={s} />
        <SessionServices sessionKey={s.key} />
        {s.state === "waiting" && jumpable && <MenuChoices session={s} onError={fail} onJump={jump} />}

        {open && (
          <div id={bodyId}>
            {s.waiting?.kind === "job" && (
              <p
                title={`${s.waiting.text}\n\nWard cannot answer background jobs: answer it where you run your background jobs in Claude Code.`}
                className="mt-1 line-clamp-2 text-[12px] leading-[18px] text-foreground"
              >
                {s.waiting.text}
              </p>
            )}
            <JobPanel session={s} now={now} />

            {idle && s.suggestion && (
              <Suggestion session={s} replying={replying} onReply={() => setReplying(true)} onJump={jump} onError={fail} />
            )}
            {idle && replying && <ReplyBox session={s} onError={fail} onClose={() => setReplying(false)} />}

            {s.activity && !ended && <RunningAgents sessionKey={s.key} agents={s.activity.agents} now={now} />}

            {children.length > 0 && (
              <ul aria-label={`Sessions started by ${s.title}`} className="pointer-events-auto relative mt-2 flex flex-col gap-1">
                {children.map((c) => (
                  <Row key={c.key} session={c} now={now} nested />
                ))}
              </ul>
            )}

            {s.progress && s.progress.steps.length > 0 && <Progress sessionKey={s.key} progress={s.progress} />}

            {s.reports && <Reports sessionKey={s.key} reports={s.reports} />}

            <Changes session={s} />

            {s.activity && <ActivityPanel sessionKey={s.key} activity={s.activity} live={s.state === "working"} waits={s.waits} now={now} />}

            <Meta session={s} pr={pr} />
          </div>
        )}

        {error && (
          <p role="status" className="mt-1.5 text-[12px] text-status-waiting-foreground">
            {error}
          </p>
        )}
      </div>
    </li>
  );
}

/**
 * What a session that is not busy has to say, on its own line: Claude Code's
 * "while you were away" recap when it is newer than Claude's last reply, else
 * the reply's first sentence. Working and waiting sessions show their action instead.
 */
function summaryOf(s: Session): { text: string; recap: boolean; at?: number } | undefined {
  if (s.state === "working" || s.state === "waiting") return undefined;
  if (s.recap && (!s.outcome || s.recap.at > (s.outcomeAt ?? 0))) return { text: s.recap.text, recap: true, at: s.recap.at };
  if (s.state === "idle" && s.outcome) return { text: s.outcome, recap: false };
  return undefined;
}

function Summary({ session: s }: { session: Session }) {
  const summary = summaryOf(s);
  if (!summary) return null;
  const title = [s.lastPrompt && `You: ${s.lastPrompt}`, `${summary.recap ? "Recap" : "Claude"}: ${summary.text}`].filter(Boolean).join("\n\n");
  return (
    <p title={title} className="mt-1 line-clamp-2 text-[12px] leading-[18px] text-foreground">
      {summary.recap && (
        <span className="mr-1.5 font-mono text-[11px] text-subtle-foreground tabular-nums">recap {summary.at && time(summary.at)}</span>
      )}
      {summary.text}
    </p>
  );
}

const MODES: Record<string, { label: string; icon: LucideIcon; title: string; warn?: boolean }> = {
  plan: { label: "plan", icon: ClipboardList, title: "Plan mode: Claude only reads and plans until you approve the plan" },
  acceptEdits: { label: "edits", icon: FilePen, title: "Accept edits: file edits go through without asking; commands still ask" },
  auto: { label: "auto", icon: FastForward, title: "Auto mode: a classifier approves safe actions, so fewer prompts reach you" },
  bypassPermissions: { label: "bypass", icon: ShieldOff, title: "Bypass permissions: nothing asks before it runs", warn: true },
  dontAsk: { label: "don't ask", icon: ShieldOff, title: "Don't ask: actions that would ask are refused instead", warn: true },
};

/** The session's permission mode, when it is not the default: it decides how often the session stops to ask you. */
function ModeBadge({ mode }: { mode?: string }) {
  const m = mode ? MODES[mode] : undefined;
  if (!m) return null;
  const Icon = m.icon;
  return (
    <span
      title={m.title}
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-sm border px-1 font-mono text-[11px]",
        m.warn ? "border-destructive/40 text-destructive" : "border-border text-muted-foreground",
      )}
    >
      <Icon size={11} strokeWidth={2} aria-hidden />
      {m.label}
    </span>
  );
}

function since(s: Session, now: number) {
  if (s.state === "ended") return time(s.endedAt ?? s.stateSince);
  if (s.state === "working" || s.state === "background") return undefined;
  return duration(now - s.stateSince);
}

function Detail({ session: s }: { session: Session }) {
  if (s.state === "working" && s.action && !s.action.done) {
    const name = s.action.tool.startsWith("mcp__") ? s.action.verb : s.action.tool;
    return <ToolCallChip name={name} detail={s.action.target} state="running" className="min-w-0" />;
  }
  let text = "";
  if (s.waiting?.kind === "job") {
    return (
      <p className="min-w-0 flex-1 truncate font-mono text-[11px] text-status-waiting-foreground">
        {WAIT_LABEL.job}
      </p>
    );
  }
  if (s.waiting) {
    return (
      <p title={s.waiting.text} className="min-w-0 flex-1 truncate text-[12px] text-foreground">
        <span className="mr-1.5 font-mono text-[11px] text-status-waiting-foreground">{WAIT_LABEL[s.waiting.kind]}</span>
        {s.waiting.text}
      </p>
    );
  }
  if (s.job?.detail && s.state === "background") text = s.job.detail;
  else if (s.state === "working") text = "Thinking…";
  else if (s.outcome) text = s.outcome;
  else if (s.lastPrompt) text = `You: ${s.lastPrompt}`;
  if (!text) return null;
  const full = s.outcome ? [s.lastPrompt && `You: ${s.lastPrompt}`, `Claude: ${s.outcome}`].filter(Boolean).join("\n\n") : text;
  return (
    <p title={full} className={cn("min-w-0 flex-1 truncate text-[12px]", s.outcome ? "text-foreground" : "text-muted-foreground")}>
      {text}
    </p>
  );
}

const WAIT_LABEL: Record<NonNullable<Session["waiting"]>["kind"], string> = {
  permission: "permission",
  question: "question",
  plan: "plan",
  job: "needs you",
};


/** Turns the sound on or off for sessions that start waiting on you. */
function SoundToggle({ on }: { on: boolean }) {
  const Icon = on ? Volume2 : VolumeOff;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label="Sound when a session waits on you"
      title={on ? "Sound is on. Click to mute." : "Sound is off. Click to turn it on."}
      onClick={() => !demo && fetch(`/api/sound?on=${on ? 0 : 1}`, { method: "POST" })}
      className="relative -my-1 -mr-1.5 grid size-6 shrink-0 place-items-center self-center rounded-md text-subtle-foreground transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <Icon size={14} strokeWidth={2} aria-hidden />
    </button>
  );
}

/** The open PR you wrote for this session's branch, if any. */
function prFor(s: Session, projectRepo: string | undefined, prs: PullRequest[] | undefined) {
  const repo = projectRepo ?? s.repo;
  if (!repo || !s.branch) return undefined;
  return prs?.find((p) => p.role === "mine" && p.repo === repo && p.branch === s.branch);
}

const PR_CHECKS = { passed: "checks passed", failed: "checks failing", running: "checks running", none: "" } as const;

/** The context window is nearly full: Claude Code compacts it on its own soon. */
function contextHigh(s: Session) {
  return s.state !== "ended" && (s.contextPercent ?? 0) >= 80;
}

function Meta({ session: s, pr }: { session: Session; pr?: PullRequest }) {
  const where = s.job ? `job ${s.job.id}` : s.kind === "bg" ? "bg" : s.terminal === "other" ? s.terminalName : s.terminal;
  const high = contextHigh(s);
  const context =
    s.contextPercent != null
      ? `${Math.round(s.contextPercent)}% context${high ? ", nearly full" : ""}`
      : s.contextTokens
        ? `${tokens(s.contextTokens)} context`
        : undefined;
  const lines = s.linesAdded || s.linesRemoved ? `+${count(s.linesAdded ?? 0)} −${count(s.linesRemoved ?? 0)}` : undefined;
  const parts: { text: string; warn?: boolean; title?: string }[] = [
    { text: model(s.model) ?? "" },
    { text: context ?? "", warn: high, title: high ? "Claude Code compacts the conversation on its own soon" : undefined },
    { text: lines ?? "", title: "Lines added and removed in this session" },
    { text: s.cost != null ? money(s.cost) : "" },
    { text: s.job?.tokens ? `${tokens(s.job.tokens)} tokens` : "", title: "Tokens the job has used" },
    { text: where ?? "" },
  ].filter((p) => p.text);
  if (high) parts.unshift(...parts.splice(1, 1)); // the warning first, so truncation never hides it
  const rest = parts.map((p) => p.text).join(" · ");
  if (!s.branch && !rest) return null;
  return (
    <p className="mt-1 flex min-w-0 items-center gap-2 font-mono text-[11px] text-subtle-foreground">
      {s.branch && (
        <span title={s.branch} className="inline-flex min-w-0 max-w-[45%] shrink-0 items-center gap-1">
          <GitBranch size={12} strokeWidth={1.75} aria-hidden className="shrink-0" />
          <span className="truncate">{s.branch}</span>
        </span>
      )}
      {pr && (
        <LinkBadge
          href={pr.url}
          warn={pr.needsYou}
          title={[`PR #${pr.number}: ${pr.title}`, pr.why ?? PR_CHECKS[pr.checks ?? "none"], "Open on GitHub"].filter(Boolean).join(" · ")}
        >
          #{pr.number}
          {pr.why && ` ${pr.why}`}
        </LinkBadge>
      )}
      {rest && (
        <span title={rest} className="min-w-0 truncate tabular-nums">
          {s.branch && "· "}
          {parts.map((p, i) => (
            <span key={i} title={p.title} className={cn(p.warn && "text-status-waiting-foreground")}>
              {i > 0 && " · "}
              {p.text}
            </span>
          ))}
        </span>
      )}
    </p>
  );
}
