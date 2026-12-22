import { Bot, ChevronRight, ClipboardList, FastForward, FilePen, GitBranch, Server, ShieldOff, Volume2, VolumeOff, X, type LucideIcon } from "lucide-react";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Project, PullRequest, PullRequests, Service, Session, SessionState } from "../core/types.ts";
import { Creature, poseOf } from "@/components/creature/creature";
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
import { CloseButton, CompactButton, MenuChoices, ReplyBox, ReplyButton, StopButton, Suggestion } from "./Actions.tsx";
import { ActivityPanel, RunningAgents } from "./Activity.tsx";
import { Progress, useOpen } from "./Progress.tsx";
import { Reports } from "./Reports.tsx";
import { Changes } from "./Changes.tsx";
import { WorkFlow } from "./Flow.tsx";
import { BranchesProvider, PullRequests as SessionPrs, useSessionPrs } from "./SessionPr.tsx";
import { PlanCard } from "./Plan.tsx";
import { JobPanel } from "./Job.tsx";
import { useSnapshot } from "./useSnapshot.ts";
import { REPO_TAB, REVEAL, reveal } from "./reveal.ts";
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
  const working = count("working");
  const mood: WardMood = waiting > 0 ? "alert" : working === 0 ? "sleep" : "watch";
  useEffect(() => setWardFavicon(mood), [mood]);
  // One sentence beside the ward says what its mood means. The counts by state are in the Sessions totals.
  // The short form fits beside the branch in a sidebar; the sentence shows when the header is wider.
  const [headline, short] =
    waiting > 0
      ? [`${waiting} ${waiting === 1 ? "session waits" : "sessions wait"} on you`, `${waiting} waiting`]
      : working > 0
        ? [`${working} ${working === 1 ? "session" : "sessions"} working`, `${working} working`]
        : sessions.length > 0
          ? ["All quiet", "All quiet"]
          : ["", ""];
  const projects = (snapshot?.projects ?? []).filter((project) => topLevel.some((s) => s.projectKey === project.key));
  const [grid, columns] = useColumns();
  const lanes = planLanes(
    projects,
    (project) => topLevel.filter((s) => s.projectKey === project.key).flatMap((s) => withChildren(s, family)).length,
    columns,
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur">
      {/* Three columns: the branch and the status on one line on the left, the brand in the
          centre, the buttons on the right. The side columns share the rest of the width
          equally, so the brand stays centred. */}
      <div className="@container grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 px-4 py-2.5">
        <h1 className="col-start-2 row-start-1 -my-1 flex items-center gap-2 font-brand text-[20px] leading-none font-semibold text-muted-foreground">
          <Ward size={32} mood={mood} />
          Ward
        </h1>
        <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-2">
          <DevMarker />
          {/* While sessions wait, a narrow header gives the room to their creatures; the
              sentence stays for screen readers. */}
          <p
            aria-live="polite"
            title={headline}
            className={cn(
              "shrink-0 text-[13px] font-medium whitespace-nowrap tabular-nums",
              waiting > 0 ? "text-status-waiting-foreground @max-[40rem]:sr-only" : "text-muted-foreground",
            )}
          >
            <span className="@[40rem]:hidden">{short}</span>
            <span className="hidden @[40rem]:inline">{headline}</span>
          </p>
          <NeedsYou sessions={sessions} now={now} />
        </div>
        <div className="col-start-3 row-start-1 flex items-center justify-self-end gap-3">
          <NewSessionHeaderButton open={starting} onToggle={() => setStarting(!starting)} />
          <ShortcutsButton open={keys.help} onToggle={() => keys.setHelp(!keys.help)} />
          {snapshot && <SoundToggle on={snapshot.sound} />}
        </div>
      </div>
      {starting && <NewSessionPanel now={now} onDone={() => setStarting(false)} />}
      {keys.help && <ShortcutsHelp />}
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
            <p className="font-medium">All quiet</p>
            <p className="mt-1 text-subtle-foreground">No sessions run. They show here as soon as Claude Code starts in any terminal.</p>
          </div>
        )}

        {/* Projects in columns wide enough for a 600 px session card: see useColumns and planLanes. */}
        <Family.Provider value={family}>
          <BranchesProvider branches={snapshot?.branches ?? {}} main={snapshot?.prs.branches ?? {}} error={snapshot?.branchesError}>
          <SessionServicesProvider services={snapshot?.services ?? []}>
          <div ref={grid} className="grid items-start gap-x-4" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
            {snapshot &&
              lanes.map((lane) => (
                <div key={lane.items[0]?.key} className={cn("flex min-w-0 flex-col", lane.span === 2 && "col-span-2")}>
                  {lane.items.map((project) => (
                    <ProjectSection
                      key={project.key}
                      project={project}
                      rows={topLevel.filter((s) => s.projectKey === project.key)}
                      prs={snapshot.prs}
                      services={snapshot.services}
                      now={now}
                      wide={lane.span === 2}
                    />
                  ))}
                </div>
              ))}
          </div>
          </SessionServicesProvider>
          </BranchesProvider>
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
      className="inline-flex h-5 max-w-full min-w-0 shrink items-center gap-1 rounded-sm bg-primary/15 px-1.5 font-mono text-[11px] leading-none font-normal text-primary"
    >
      {/* In a sidebar the colour says "dev", so the branch gets the room. */}
      <span className="hidden shrink-0 @[40rem]:inline">dev ·</span>
      <span className="min-w-0 truncate">{branch}</span>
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

/**
 * A session card is at least 600 px wide, so its title, status and actions sit
 * on one line. The project panel around it adds 14 px (6 px padding and a 1 px
 * border on each side), so a column needs 614 px. Below two columns' width
 * there is one column at full width, as in a sidebar.
 */
const CARD_MIN = 600;
const COLUMN_MIN = CARD_MIN + 14;
const COLUMN_GAP = 16;

/** How many project columns, COLUMN_GAP apart, fit the element's width. */
function useColumns() {
  const ref = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setColumns(Math.max(1, Math.floor((el.clientWidth + COLUMN_GAP) / (COLUMN_MIN + COLUMN_GAP))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, columns] as const;
}

/** A project with this many sessions takes two columns, when three or more fit. */
const WIDE_AT = 5;

/**
 * Places projects in columns. A project with many sessions takes two columns
 * and shows its sessions side by side; the others stack in the remaining
 * columns, each going to the column with the fewest sessions so far, so short
 * projects share a column and no column runs far below the rest.
 *
 * The plan counts sessions, never measures heights: opening or folding a card
 * never moves a project. A project moves only when a session starts or ends,
 * or the window changes width. Within a column, projects keep their order.
 */
function planLanes<T>(items: T[], size: (item: T) => number, columns: number) {
  const sizes = items.map(size);
  const wide = new Set<number>();
  for (const i of sizes.map((_, i) => i).filter((i) => (sizes[i] ?? 0) >= WIDE_AT).sort((a, b) => (sizes[b] ?? 0) - (sizes[a] ?? 0))) {
    if (2 * (wide.size + 1) <= columns - 1) wide.add(i);
  }
  type Lane = { span: 1 | 2; first: number; items: T[]; load: number };
  const lanes: Lane[] = [...wide].map((i) => ({ span: 2, first: i, items: [items[i] as T], load: Math.ceil((sizes[i] ?? 0) / 2) + 1 }));
  const singles: Lane[] = Array.from({ length: columns - 2 * wide.size }, () => ({ span: 1, first: Infinity, items: [], load: 0 }));
  items.forEach((item, i) => {
    if (wide.has(i)) return;
    const lane = singles.reduce((a, b) => (b.load < a.load ? b : a));
    if (!lane.items.length) lane.first = i;
    lane.items.push(item);
    lane.load += (sizes[i] ?? 0) + 1;
  });
  return [...lanes, ...singles].filter((l) => l.items.length).sort((a, b) => a.first - b.first);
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
function ProjectSection(props: { project: Project; rows: Session[]; prs: PullRequests; services: Service[]; now: number; wide?: boolean }) {
  const { project, rows, prs, services, now, wide } = props;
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

  // A waiting creature in the header asks for a session: open this project on its Agents tab if it holds it.
  useEffect(() => {
    const reveal = (e: Event) => {
      if (all.some((s) => s.key === (e as CustomEvent<string>).detail)) {
        setOpen(true);
        setTab("agents");
      }
    };
    const repo = (e: Event) => {
      if ((e as CustomEvent<string>).detail === project.key) setTab("repo");
    };
    addEventListener(REVEAL, reveal);
    addEventListener(REPO_TAB, repo);
    return () => {
      removeEventListener(REVEAL, reveal);
      removeEventListener(REPO_TAB, repo);
    };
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
    // One surface per project, a shade off the page, so its header, tabs and cards read as one group.
    // Cards inside are rounded-lg (10px); 6px of padding makes the outer corner 16px.
    <section
      aria-labelledby={`p-${project.key}`}
      className="mt-4 min-w-0 rounded-2xl border border-border bg-foreground/[0.025] p-1.5"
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
            {wide ? (
              // Two columns of sessions, filled in turn, so a big project is half as tall.
              <div className="grid grid-cols-2 items-start gap-1">
                {[0, 1].map((column) => (
                  <ul key={column} className="flex min-w-0 flex-col gap-1">
                    {active
                      .filter((_, i) => i % 2 === column)
                      .map((s) => (
                        <Row key={s.key} session={s} now={now} pr={prFor(s, project.repo, prs.items)} />
                      ))}
                  </ul>
                ))}
              </div>
            ) : (
              <ul className="flex flex-col gap-1">
                {active.map((s) => (
                  <Row key={s.key} session={s} now={now} pr={prFor(s, project.repo, prs.items)} />
                ))}
              </ul>
            )}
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
        <span aria-hidden className="flex shrink-0 gap-0.5">
          {sessions.slice(0, 4).map((s) => (
            <Creature key={s.key} hash={s.key} size={14} />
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
/**
 * The sessions that wait on you, as their waving creatures in the header's top
 * row: one button each, so the header never grows. As many as fit show, oldest
 * first; the rest fold into "+N". Hovering or focusing a creature shows what
 * the session asks and for how long; clicking it opens its card.
 */
function NeedsYou({ sessions, now }: { sessions: Session[]; now: number }) {
  const waiting = sessions.filter((s) => s.state === "waiting").sort((a, b) => a.stateSince - b.stateSince);
  const ref = useRef<HTMLElement>(null);
  const [room, setRoom] = useState(Infinity);
  const any = waiting.length > 0;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setRoom(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [any]);
  if (!any) return null;
  // Each creature takes 24 px and 2 px of gap; "+N" takes 32 px.
  const fits = waiting.length * 26 <= room ? waiting.length : Math.max(0, Math.floor((room - 32) / 26));
  const shown = waiting.slice(0, fits);
  const hidden = waiting.slice(fits);
  return (
    <nav ref={ref} aria-label="Sessions waiting on you" className="relative flex h-6 min-w-0 flex-1 items-center gap-0.5">
      {shown.map((s) => (
        <Hover key={s.key} card={<WaitingInfo session={s} now={now} />}>
          <button
            type="button"
            onClick={() => reveal(s.key)}
            aria-label={`${s.title}: ${s.waiting ? WAIT_LABEL[s.waiting.kind] : "waiting"}, waiting ${duration(now - s.stateSince)}. Show its card`}
            className="grid size-6 shrink-0 place-items-center rounded-md transition-[background-color] hover:bg-status-waiting/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
          >
            <Creature hash={s.key} pose="waiting" size={14} />
          </button>
        </Hover>
      ))}
      {hidden.length > 0 && (
        <Hover
          card={
            <ul className="flex flex-col">
              {hidden.map((s) => (
                <li key={s.key}>
                  <button
                    type="button"
                    onClick={() => reveal(s.key)}
                    className="flex w-full min-w-0 items-center gap-2 rounded-sm px-1.5 py-1 text-left hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <Creature hash={s.key} pose="waiting" size={14} still />
                    <span className="min-w-0 flex-1 truncate text-foreground">{s.title}</span>
                    <span className="shrink-0 font-mono text-[11px] text-status-waiting-foreground tabular-nums">
                      {duration(now - s.stateSince)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          }
        >
          <button
            type="button"
            aria-label={`${hidden.length} more ${hidden.length === 1 ? "session waits" : "sessions wait"} on you`}
            className="h-6 shrink-0 rounded-md px-1.5 font-mono text-[11px] text-status-waiting-foreground tabular-nums transition-[background-color] hover:bg-status-waiting/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
          >
            +{hidden.length}
          </button>
        </Hover>
      )}
    </nav>
  );
}

/** What a waiting session asks, for its creature's hover card. */
function WaitingInfo({ session: s, now }: { session: Session; now: number }) {
  return (
    <div aria-hidden className="flex flex-col gap-1 px-1.5 py-1">
      <div className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate font-medium text-foreground">{s.title}</span>
        <span className="shrink-0 font-mono text-[11px] text-status-waiting-foreground tabular-nums">{duration(now - s.stateSince)}</span>
      </div>
      <p className="line-clamp-3 text-muted-foreground">
        <span className="mr-1.5 font-mono text-[11px] text-status-waiting-foreground">{s.waiting ? WAIT_LABEL[s.waiting.kind] : "waiting"}</span>
        {s.waiting?.text}
      </p>
    </div>
  );
}

/**
 * A card that shows while the pointer is over its trigger or focus is inside
 * it. It opens below the row of creatures, from the row's left edge, so it
 * stays inside a narrow window. The gap above the card is padding, not margin,
 * so the pointer can move into the card without it closing.
 */
function Hover({ card, children }: { card: ReactNode; children: ReactNode }) {
  return (
    <div className="group/hover shrink-0">
      {children}
      <div className="invisible absolute top-full left-0 z-50 pt-1.5 opacity-0 transition-[opacity,visibility] duration-150 group-focus-within/hover:visible group-focus-within/hover:opacity-100 group-hover/hover:visible group-hover/hover:opacity-100 motion-reduce:transition-none">
        <div className="w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-card p-1 text-[12px] shadow-lg">{card}</div>
      </div>
    </div>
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
  const hasPr = useSessionPrs(s).length > 0; // its own fold shows the PR, so the last line does not repeat it

  // A waiting creature in the header for this session, or for one started inside it, unfolds the card.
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
        // Only a session that waits on you is tinted, so the orange stands out. The others are
        // plain cards: the creature's pose, the status word and, while it works, a band of
        // green dots crossing the card say the rest. A session started inside another is a
        // plain row on its parent's card, on the thread line.
        nested ? "rounded-md" : "border border-border bg-card",
        s.state === "waiting" && "border border-status-waiting/40 bg-status-waiting-surface",
        s.state === "background" && !nested && "bg-muted/60",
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

      <div className={cn("pointer-events-none relative", nested ? "py-1.5 pr-2 pl-2.5" : "py-2.5 pr-3 pl-3.5")}>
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
          <Creature hash={s.key} pose={poseOf(s.state)} size={nested ? 14 : 28} still={ended} className={cn(!nested && "-my-1", ended && "grayscale")} />
          <p className="min-w-0 flex-1 truncate font-medium">{s.title}</p>
          {!open && children.length > 0 && (
            <span
              title={`${children.length} ${children.length === 1 ? "session" : "sessions"} started here: ${children.map((c) => c.title).join(", ")}`}
              className="flex shrink-0 gap-0.5"
            >
              {children.slice(0, 3).map((c) => (
                <Creature key={c.key} hash={c.key} pose={poseOf(c.state)} size={14} />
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

        {/* An idle card can hold several actions: the ones that do not fit move to a second line, on the right. */}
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
          {idle && !s.suggestion && !s.plan && !replying && (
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
        {!ended && <WorkFlow session={s} idle={idle} quiet={!!s.plan || !!s.suggestion} onError={fail} />}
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

            {s.plan && !ended && <PlanCard session={s} plan={s.plan} idle={idle} replying={replying} onReply={() => setReplying(true)} onError={fail} />}
            {idle && s.suggestion && (
              <Suggestion session={s} replying={replying} onReply={() => setReplying(true)} onJump={jump} onError={fail} />
            )}
            {idle && replying && <ReplyBox session={s} onError={fail} onClose={() => setReplying(false)} />}

            {s.activity && !ended && <RunningAgents sessionKey={s.key} agents={s.activity.agents} now={now} />}

            {children.length > 0 && (
              <ul
                aria-label={`Sessions started by ${s.title}`}
                className="pointer-events-auto relative mt-2 ml-1 flex flex-col gap-1 border-l-2 border-border pl-2"
              >
                {children.map((c) => (
                  <Row key={c.key} session={c} now={now} nested />
                ))}
              </ul>
            )}

            {s.progress && s.progress.steps.length > 0 && <Progress sessionKey={s.key} progress={s.progress} />}

            {s.reports && <Reports sessionKey={s.key} reports={s.reports} />}

            <Changes session={s} />

            <SessionPrs session={s} now={now} />

            {s.activity && <ActivityPanel sessionKey={s.key} activity={s.activity} live={s.state === "working"} waits={s.waits} now={now} />}

            <Meta session={s} pr={hasPr ? undefined : pr} />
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
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-sm px-1.5 font-mono text-[11px]",
        m.warn ? "bg-destructive/12 text-destructive" : "bg-foreground/[0.07] text-muted-foreground",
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
