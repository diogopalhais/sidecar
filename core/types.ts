// The shape the window receives. Shared by the core and the UI.

export type SessionState =
  | "working" // the session is running a turn
  | "waiting" // the session waits for your answer to a question or a plan
  | "idle" // the turn ended; the session waits for your next message
  | "background" // a background session (claude --bg)
  | "ended" // the process is gone
  | "unknown"; // the registry reports a status this version does not know

export interface CurrentAction {
  tool: string;
  verb: string; // "Running", "Editing" …
  target: string; // "pnpm test", "app.tsx" …
  since: number; // epoch ms
  done: boolean; // the tool returned
}

export interface Waiting {
  kind: "question" | "plan" | "permission" | "job"; // job: a background job is blocked on you
  text: string;
  since: number;
}

export type StepStatus = "pending" | "in_progress" | "completed";

export interface Step {
  id: string;
  subject: string; // "Build the progress list"
  activeForm?: string; // "Building the progress list", shown while in progress
  status: StepStatus;
}

export interface Progress {
  /** tasks: Claude Code's task list (TaskCreate, TaskUpdate, TodoWrite).
      plan: a checklist file in ~/.claude/ward/plans/<sessionId>.md */
  source: "tasks" | "plan";
  steps: Step[];
}

export interface ToolEvent {
  id: string;
  tool: string;
  verb: string;
  target: string;
  time: number;
  status: "running" | "done" | "error";
}

/** One prompt from you and the tool calls that followed it. */
export interface Turn {
  id: string;
  prompt: string;
  time: number;
  endedAt?: number;
  durationMs?: number;
  tools: ToolEvent[]; // the last 40
  toolCount: number;
}

/** Work a session started that runs on its own: a subagent, a background command or a monitor. */
export interface AgentRun {
  id: string;
  kind: "subagent" | "shell" | "monitor";
  label: string;
  type?: string; // subagent type, such as Explore
  background: boolean;
  started: number;
  ended?: number;
  status: "running" | "done" | "failed" | "stopped";
  summary?: string;
}

export interface ActivityData {
  turns: Turn[]; // newest first
  agents: AgentRun[];
  tools: Record<string, number>;
  skills: Record<string, number>;
  toolTotal: number;
}

export type ReportKind = "issue" | "diversion" | "insight" | "follow_up" | "decision" | "risk" | "milestone";

/** Something Claude reported with the Ward tool. */
export interface Report {
  id: string;
  kind: ReportKind;
  title: string;
  detail?: string;
  causedBy?: "user" | "claude" | "external"; // diversions only
  time: number;
}

/** A loop or scheduled prompt in a session (CronCreate, /loop with an interval). */
export interface Cron {
  id: string;
  schedule: string; // cron expression
  recurring: boolean;
  prompt: string;
  nextAt?: number;
}

/** A choice Claude Code shows in the terminal: permission, question, plan or folder trust. */
export interface Menu {
  question?: string;
  options: { label: string; detail?: string }[];
  selected: number; // where the cursor is
}

/** One time a session waited on you. */
export interface WaitRecord {
  kind: Waiting["kind"];
  text: string;
  since: number;
  until?: number;
}

export interface Session {
  key: string; // stable for the life of the process: pid + start time
  pid: number;
  sessionId: string;
  kind: string; // "interactive" | "bg" | …
  registryStatus: string; // raw status from ~/.claude/sessions
  state: SessionState;
  stateSince: number;
  title: string;
  cwd: string;
  projectKey: string;
  projectName: string;
  branch?: string;
  startedAt: number; // process start
  activeSince: number; // start of the current conversation (resets on /clear)
  endedAt?: number;
  model?: string;
  contextTokens?: number;
  lastPrompt?: string;
  action?: CurrentAction;
  waiting?: Waiting;
  progress?: Progress;
  activity?: ActivityData;
  cost?: number; // US dollars, from the status line
  linesAdded?: number;
  linesRemoved?: number;
  repo?: string; // owner/name on GitHub, from the status line
  contextPercent?: number; // from the status line
  waits: WaitRecord[]; // newest last, at most 20
  reports?: Report[]; // newest first
  crons?: Cron[]; // as of the session's last Stop event
  menu?: Menu; // read from the terminal screen while the session waits
  suggestion?: string; // while idle: the next step Claude asked you to approve, in its words
  proposal?: Proposal | "pending"; // that next step summarised by Haiku; "pending" while the call runs
  outcome?: string; // while idle: the first sentence of Claude's last reply
  outcomeAt?: number; // when that reply was written
  recap?: { text: string; at: number }; // Claude Code's own "while you were away" summary, the latest one
  files?: FileChanges; // files this session edited, with their git state
  plan?: ReadyPlan; // a plan the session wrote that you have not started
  planned?: boolean; // it wrote a plan, started or not
  work?: RepoWork[]; // where its changes are on the way to a merge, its own folder first
  run?: LocalRun; // how to run its project on this Mac, when it can
  permissionMode?: string; // from hook events: "default", "plan", "acceptEdits", "auto", "bypassPermissions"
  job?: Job; // a background job's own record, for background sessions
  parentKey?: string; // the live session that started this one, found through the process tree
  transcriptFound: boolean;
  terminal: "iTerm" | "Rex" | "other"; // where the session runs; iTerm and Rex panes can be focused
  terminalName?: string; // TERM_PROGRAM for other terminals
}

/**
 * Files a session and its subagents changed: with the edit tools, or through Bash (see
 * core/files.ts). Uncommitted files first, then committed, then pushed.
 */
export interface FileChanges {
  /** label: the path inside its repo, with the repo's name when it is not the session's own repo. */
  edited: { path: string; label: string; uncommitted: boolean; pushed?: boolean; unpushed?: boolean; outside: boolean; root?: string; copy?: boolean; added?: number; removed?: number }[]; // added, removed: lines, when git can count them; unpushed: committed, and not on the remote; root: its repo; outside: in no git repo; copy: another worktree lists the same file
  more?: number; // changed files beyond those listed
  ahead?: number; // commits not yet pushed, each counted once, in the repos these files are in or where the session made a commit
  unpushedIn?: string[]; // the folders of the repos with those commits, with ~ for home
}

/** The command that runs a project on this Mac. */
export interface LocalRun {
  dir: string; // where it runs
  command: string; // "pnpm run dev"
  script: string; // what a package.json script holds, such as "vite --host"; "" for a Makefile target
}

/** One part of a file's diff: the changes not committed, or one commit. */
export interface DiffPart {
  title: string;
  patch: string; // from its first @@ line
  binary?: boolean;
  cut?: boolean; // too long to send whole
}

/** Something that reached the default branch: a merged pull request, or a commit pushed without one. */
export interface Shipped {
  title: string;
  at: number;
  url?: string;
  number?: number; // the pull request's
}

/** What a session worked on, from its transcript. */
export interface StandupSession {
  id: string; // Claude Code's session id
  title: string;
  text?: string; // Claude Code's recap, or the first sentence of the last reply
  at: number; // last active
}

export interface StandupProject {
  key: string;
  name: string;
  repo?: string;
  shipped: Shipped[]; // each list is newest first
  open: (Shipped & { draft: boolean })[]; // your open pull requests that moved
  sessions: StandupSession[];
  later: { title: string; at: number }[]; // follow-ups Claude reported
  uncommitted: number; // files, now
  ahead: number; // commits not pushed, now
}

/** The last two days, the latest project first. */
export interface Standup {
  since: number;
  projects: StandupProject[];
  error?: string; // why the pull requests are missing
}

/** A plan file a session wrote for you to approve. */
export interface ReadyPlan {
  path: string;
  title: string;
  parts: string[]; // its section headings
  updatedAt: number;
}

/** One repo, or one worktree of it, that a session works in, as git on this Mac sees it. */
export interface RepoWork {
  root: string;
  dir: string; // the same folder with ~ for home
  name: string; // the folder's name
  own: boolean; // the session's own folder
  branch?: string; // undefined on a detached HEAD
  head?: string; // the last commit
  edited: number; // files this session changed here
  uncommitted: number; // of those
  ahead: number; // commits not pushed
  behind: number; // commits on the remote branch that are not here
  remote: boolean; // origin exists
  repo?: string; // owner/name, when origin is on GitHub
  sha?: string; // the branch's last commit on origin, as last seen here; undefined when never pushed
  base?: string; // the default branch, if git knows it
  worktree: boolean; // a linked worktree, not the main folder
}

/** A pushed branch to look up on GitHub. */
export interface SessionBranch {
  repo: string;
  branch: string;
  sha: string;
}

/** A pushed branch as GitHub sees it. */
export interface BranchStatus {
  base: string; // the repo's default branch
  head?: string; // its last commit; undefined when the branch is deleted
  ahead: number; // commits that are not on the default branch
  pr?: PrDetail; // its open pull request, or else its newest one
}

/** Whether a pull request can merge now, and what stops it. */
export interface MergeVerdict {
  can: "yes" | "no" | "wait" | "merged" | "closed"; // wait: GitHub is still working it out
  text: string; // "Can merge", "Merge conflict"
  reasons: string[]; // more to know, such as "A review is required"
  needsYou: boolean; // something to fix, not only to wait for
}

export interface PrCheck {
  name: string;
  state: "passed" | "failed" | "running" | "skipped";
  url?: string;
}

export interface PrComment {
  id: string;
  kind: "comment" | "approved" | "changes" | "review" | "thread"; // thread: an unresolved one on a line of code
  author: string;
  text: string;
  at: number;
  url: string;
  where?: string; // threads: file and line
  replies?: number;
}

/** The pull request of a session's branch, with what its card shows. */
export interface PrDetail {
  repo: string; // where the PR is: the parent repo for a fork
  number: number;
  url: string;
  title: string;
  base: string;
  head: string; // the last commit in it
  additions: number;
  deletions: number;
  verdict: MergeVerdict;
  mine: boolean; // you opened it
  draft: boolean;
  blocked?: "conflict" | "behind"; // the branch must take in its base first
  changesRequested: boolean;
  checks: PrCheck[]; // failed first, then running
  comments: PrComment[]; // newest first
  commentCount: number; // all of them, also those not listed
}

/** A background job, from ~/.claude/jobs/<id>/state.json and timeline.jsonl. */
export interface Job {
  id: string; // the short id Claude Code shows
  name?: string;
  state: string; // "working", "blocked" (waiting on you) or "done"
  detail?: string; // what it is doing now, or where it stopped
  intent?: string; // your latest request
  result?: string; // its answer, once done
  links: { kind: string; url: string; label: string }[]; // PRs and other things it made
  tasks: { kind: string; label: string; startedAt?: number }[]; // shells and monitors it runs
  tokens?: number;
  createdAt: number;
  updatedAt: number;
  permissionMode?: string;
  timeline: { at: number; state: string; detail?: string }[]; // newest first, repeats merged
  sessionIds: string[];
  cwd?: string;
}

/** What accepting Claude's proposed next step will do. */
export interface Proposal {
  title: string;
  steps: string[];
}

export interface Project {
  key: string;
  name: string;
  firstSeen: number;
  repo?: string; // owner/name on GitHub, from the origin remote
  local?: LocalRepo; // the folder's own git state, checked every 30 seconds
}

/** A project folder's git state, for the repo line and the publish helper. */
export interface LocalRepo {
  git: boolean; // a git repo at all
  holdsRepos?: boolean; // not a repo, but holds repos (or is your home folder): no publish helper
  remote?: string; // origin's URL
  github?: string; // owner/name, when origin is on GitHub
  branch?: string;
  commits?: number;
  uncommitted?: number; // changed and new files
  ahead?: number; // commits not pushed
  upstream?: boolean; // the branch tracks a remote branch
  hasLicense: boolean;
  hasReadme: boolean;
  description?: string; // from package.json
}

/** A GitHub repo's own details. */
export interface RepoInfo {
  url: string;
  private: boolean;
  description?: string;
  stars: number;
  issues: number; // open
  pushedAt?: number;
  license?: string; // SPDX id, such as MIT
  homepage?: string;
}

/** An open pull request from GitHub. */
export interface PullRequest {
  url: string;
  repo: string; // owner/name
  number: number;
  title: string;
  draft: boolean;
  updatedAt: number;
  role: "review" | "mine"; // your review is requested, or you wrote it
  author?: string;
  branch?: string;
  checks?: "passed" | "failed" | "running" | "none";
  review?: "approved" | "changes" | "required" | "none";
  conflict?: boolean;
  needsYou: boolean;
  why?: string; // why it needs you: "checks failing", "ready to merge" and so on
}

export interface PullRequests {
  items: PullRequest[];
  /** Each repo's default branch and the state of its checks, by owner/name. */
  branches: Record<string, { name: string; checks: NonNullable<PullRequest["checks"]> }>;
  /** Each repo's details, by owner/name. */
  repos?: Record<string, RepoInfo>;
  checkedAt?: number;
  error?: string;
}

/** Your plan's usage limits, from the newest status line. */
export interface Limits {
  fiveHour?: { percent: number; resetsAt: number };
  week?: { percent: number; resetsAt: number };
}

/**
 * A process that listens on a TCP port, such as a dev server, with who started
 * it and how. Processes of one tree (a server and its workers) are one service.
 */
export interface Service {
  id: string; // pid + start time
  pid: number;
  name: string; // "astro dev", "wrangler dev"
  command: string; // the listening process's command line
  launch?: string; // the command at the top of its process tree, without runtime or paths, such as "pnpm dev --port 4321"
  ports: number[];
  network: boolean; // listens on every interface, so other devices can reach it
  cwd?: string;
  startedAt: number;
  starter: ServiceStarter;
  stoppable: boolean; // false for Ward's own server and launchd jobs, which launchd would start again
}

export type ServiceStarter =
  | {
      kind: "agent";
      agent: string; // "Claude Code 2.1.336", from AI_AGENT
      sessionId?: string;
      title?: string; // the session's title, or its job's name
      sessionKey?: string; // the live session's card
      alive: boolean; // the session that started it still runs
      jobId?: string; // started by a background job
      call?: ServiceCall; // the tool call that started it, from the transcript
    }
  | { kind: "terminal"; terminal: string } // you, in a terminal
  | { kind: "launchd"; label: string } // a login agent or other launchd job
  | { kind: "unknown" };

/** The tool call that started a service. */
export interface ServiceCall {
  tool: string; // Bash or Monitor
  command: string; // the whole call, which can be a long script
  excerpt?: string; // the part of it that started the service, such as "pnpm dev --port 4321"
  description?: string; // what Claude said the call does
  background: boolean; // run_in_background
  detached: boolean; // nohup, setsid or a trailing &: it outlives the session on purpose
  subagent: boolean; // a subagent made the call
  at: number;
}

/** What of Ward is in Claude Code's settings. */
export interface Connection {
  hooks: boolean; // every event Ward reads
  statusLine: "ward" | "other" | "none"; // other: one of your own
}

/** The dev server beside the main one: the branch it runs, and the ones it can run. */
export interface DevState {
  url: string;
  branch: string; // checked out in the dev folder; "" on a detached HEAD
  running?: { branch: string; pid?: number }; // what answers on the dev port
  blocked?: string; // why the branch cannot change now
  error?: string; // why the last switch failed
  branches: { name: string; at: number; blocked?: string; plain?: boolean }[]; // plain: its page has no branch menu to come back with
}

export interface Snapshot {
  now: number;
  sound: boolean;
  connection?: Connection; // undefined when Claude Code's settings cannot be read
  prs: PullRequests;
  /** The sessions' pushed branches and their pull requests, by "owner/name#branch". */
  branches: Record<string, BranchStatus>;
  branchesError?: string;
  limits?: Limits;
  projects: Project[];
  sessions: Session[];
  services: Service[];
}
