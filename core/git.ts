// Git state of a session's folder: uncommitted files and unpushed commits.
// One `git status` per folder, cached for a few seconds, because several
// sessions often share a folder and the scan runs every second.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { parseNumstat, type Lines } from "./diff.ts";

const run = promisify(execFile);
const TTL = 5000;

export interface GitState {
  root: string;
  /** The branch checked out; undefined on a detached HEAD. */
  branch?: string;
  /** Absolute paths of changed, added, deleted and untracked files. */
  uncommitted: Set<string>;
  /** Those of them that git does not track yet. */
  untracked: Set<string>;
  /** The commit checked out. */
  head?: string;
  /** Commits on this branch not yet on its upstream, or on no remote branch when it has no upstream; undefined without a remote. */
  ahead?: number;
  /** Commits on the upstream that this branch does not have. */
  behind?: number;
  /** When each unpushed commit was made, in ms; read only when there are some. */
  aheadTimes?: number[];
  /** Those commits, so that one checked out in two worktrees counts once. */
  aheadIds?: string[];
}

const cache = new Map<string, { at: number; state: Promise<GitState | undefined> }>();
const roots = new Map<string, Promise<string | undefined>>();

/** The top folder of the git repo that holds `dir`; undefined outside a repo. Cached: a folder keeps its repo. */
export function repoRoot(dir: string): Promise<string | undefined> {
  let hit = roots.get(dir);
  if (!hit) {
    hit = run("git", ["rev-parse", "--show-toplevel"], { cwd: dir, timeout: 4000 }).then(
      (r) => r.stdout.trim() || undefined,
      () => undefined,
    );
    roots.set(dir, hit);
  }
  return hit;
}

const commons = new Map<string, Promise<string>>();

/** What names a repo across its worktrees: the git folder they share. */
export function commonDir(root: string): Promise<string> {
  let hit = commons.get(root);
  if (!hit) {
    hit = run("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root, timeout: 4000 }).then(
      (r) => r.stdout.trim() || root,
      () => (commons.delete(root), root),
    );
    commons.set(root, hit);
  }
  return hit;
}

const within = new Map<string, Promise<boolean>>();

/** True when commit `a` is in the history of commit `b`. Commits do not change, so each answer is kept. */
export function isWithin(root: string, a: string, b: string): Promise<boolean> {
  if (a === b) return Promise.resolve(true);
  const key = `${a} ${b}`;
  let hit = within.get(key);
  if (!hit) {
    hit = run("git", ["merge-base", "--is-ancestor", a, b], { cwd: root, timeout: 4000 }).then(
      () => true,
      (error: { code?: unknown }) => {
        if (error.code !== 1) within.delete(key); // 1 says no; anything else is a failure
        return false;
      },
    );
    within.set(key, hit);
  }
  return hit;
}

export function gitState(cwd: string, now = Date.now()): Promise<GitState | undefined> {
  const hit = cache.get(cwd);
  if (hit && now - hit.at < TTL) return hit.state;
  const state = read(cwd);
  cache.set(cwd, { at: now, state });
  return state;
}

async function read(cwd: string): Promise<GitState | undefined> {
  try {
    const opts = { cwd, timeout: 4000, maxBuffer: 4 * 1024 * 1024 };
    const root = (await run("git", ["rev-parse", "--show-toplevel"], opts)).stdout.trim();
    const { stdout } = await run("git", ["-c", "core.quotePath=false", "status", "--porcelain=v2", "--branch", "--untracked-files=all"], opts);
    const state = parseStatus(stdout, root);
    let range = ["@{upstream}..HEAD"];
    if (state.ahead === undefined && state.head && (await run("git", ["remote"], opts)).stdout.trim()) {
      // Never pushed, or its remote branch is deleted.
      range = ["HEAD", "--not", "--remotes"];
      state.ahead = Number((await run("git", ["rev-list", "--count", ...range], opts)).stdout) || 0;
    }
    if (state.ahead) {
      const log = await run("git", ["log", "--format=%H %ct", ...range], opts).catch(() => undefined);
      const commits = log?.stdout.split("\n").filter(Boolean).map((l) => l.split(" "));
      state.aheadTimes = commits?.map(([, at]) => Number(at) * 1000);
      state.aheadIds = commits?.map(([id]) => id!);
    }
    return state;
  } catch {
    return undefined; // not a git folder, or git is missing
  }
}

/** Reads `git status --porcelain=v2 --branch` output. */
export function parseStatus(output: string, root: string): GitState {
  const uncommitted = new Set<string>();
  const untracked = new Set<string>();
  let ahead: number | undefined;
  let behind: number | undefined;
  let branch: string | undefined;
  let head: string | undefined;
  for (const line of output.split("\n")) {
    if (line.startsWith("# branch.ab ")) {
      ahead = Number(line.split(" ")[2]?.replace("+", "")) || 0;
      behind = Number(line.split(" ")[3]?.replace("-", "")) || 0;
    } else if (line.startsWith("# branch.oid ")) head = line.slice(13) === "(initial)" ? undefined : line.slice(13);
    else if (line.startsWith("# branch.head ")) branch = line.slice(14) === "(detached)" ? undefined : line.slice(14);
    else if (line.startsWith("1 ")) uncommitted.add(join(root, line.split(" ").slice(8).join(" ")));
    else if (line.startsWith("2 ")) uncommitted.add(join(root, line.split(" ").slice(9).join(" ").split("\t")[0]!));
    else if (line.startsWith("u ")) uncommitted.add(join(root, line.split(" ").slice(10).join(" ")));
    else if (line.startsWith("? ")) {
      uncommitted.add(join(root, line.slice(2)));
      untracked.add(join(root, line.slice(2)));
    }
  }
  return { root, branch, head, uncommitted, untracked, ahead, behind };
}

export interface Commit {
  id: string;
  subject: string;
  at: number; // ms
  files: string[]; // absolute paths
  lines: Map<string, Lines>; // added and removed in each; none for a binary file
}

export interface Commits {
  /** Commits since a time, on any local branch or made here and since moved, squashed or deleted (from the reflog). */
  made: Commit[];
  /** Files in commits that are on no remote. */
  unpushed: Set<string>;
  /** Files in those commits that the folder has checked out: a worktree also sees the other worktrees' branches. */
  here: Set<string>;
  /** The commits since that time that the folder has checked out. */
  history: Commit[];
  remote: boolean;
}

const COMMITS_TTL = 30_000; // sooner when the branch, its last commit or a push changes
const MAX_COMMITS = 1000;
const commitCache = new Map<string, { at: number; sig: string; value: Promise<Commits> }>();

/** What was committed in a repo since `since`, with each commit's files. */
export function commitsSince(git: GitState, since: number, now = Date.now()): Promise<Commits> {
  const key = `${git.root}\0${Math.floor(since / 1000)}`;
  const sig = [git.branch, git.head, git.ahead].join();
  const hit = commitCache.get(key);
  if (hit && hit.sig === sig && now - hit.at < COMMITS_TTL) return hit.value;
  const value = readCommits(git, since).catch(() => ({ made: [], unpushed: new Set<string>(), here: new Set<string>(), history: [], remote: false }));
  commitCache.set(key, { at: now, sig, value });
  return value;
}

async function readCommits({ root, head }: GitState, since: number): Promise<Commits> {
  if (!head) return { made: [], unpushed: new Set(), here: new Set(), history: [], remote: false };
  const opts = { cwd: root, timeout: 8000, maxBuffer: 32 * 1024 * 1024 };
  const log = async (...which: string[]) => {
    const args = ["-c", "core.quotePath=false", "log", "--format=%x01%ct %H %s", "--numstat", "--no-renames", "-n", String(MAX_COMMITS), ...which];
    return parseLog((await run("git", args, opts)).stdout, root);
  };
  const remote = !!(await run("git", ["remote"], opts)).stdout.trim();
  const [made, here, local] = await Promise.all([
    log(`--since=${Math.floor(since / 1000)}`, "--branches", "--reflog", "HEAD"),
    log(`--since=${Math.floor(since / 1000)}`, "HEAD"),
    remote ? log("--branches", "HEAD", "--not", "--remotes") : [],
  ]);
  return { made, unpushed: new Set(local.flatMap((c) => c.files)), here: new Set(here.flatMap((c) => c.files)), history: here, remote };
}

/** Reads `git log --format="%x01%ct %H %s" --numstat`. */
export function parseLog(output: string, root: string): Commit[] {
  return output.split("\x01").slice(1).map((entry) => {
    const [head = "", ...stats] = entry.split("\n").filter(Boolean);
    const [at, id = "", ...subject] = head.split(" ");
    const files = stats.map((l) => join(root, l.split("\t").slice(2).join("\t")));
    return { id, subject: subject.join(" "), at: Number(at) * 1000, files, lines: parseNumstat(stats.join("\n"), root) };
  });
}
