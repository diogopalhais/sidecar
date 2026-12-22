// Git state of a session's folder: uncommitted files and unpushed commits.
// One `git status` per folder, cached for a few seconds, because several
// sessions often share a folder and the scan runs every second.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";

const run = promisify(execFile);
const TTL = 5000;

export interface GitState {
  root: string;
  /** The branch checked out; undefined on a detached HEAD. */
  branch?: string;
  /** Absolute paths of changed, added, deleted and untracked files. */
  uncommitted: Set<string>;
  /** The commit checked out. */
  head?: string;
  /** Commits on this branch not yet on its upstream, or on no remote branch when it has no upstream; undefined without a remote. */
  ahead?: number;
  /** Commits on the upstream that this branch does not have. */
  behind?: number;
  /** When each unpushed commit was made, in ms; read only when there are some. */
  aheadTimes?: number[];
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
      const log = await run("git", ["log", "--format=%ct", ...range], opts).catch(() => undefined);
      state.aheadTimes = log?.stdout.split("\n").filter(Boolean).map((t) => Number(t) * 1000);
    }
    return state;
  } catch {
    return undefined; // not a git folder, or git is missing
  }
}

/** Reads `git status --porcelain=v2 --branch` output. */
export function parseStatus(output: string, root: string): GitState {
  const uncommitted = new Set<string>();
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
    else if (line.startsWith("? ")) uncommitted.add(join(root, line.slice(2)));
  }
  return { root, branch, head, uncommitted, ahead, behind };
}

export interface Commit {
  at: number; // ms
  files: string[]; // absolute paths
}

export interface Commits {
  /** Commits since a time, on any local branch or made here and since moved, squashed or deleted (from the reflog). */
  made: Commit[];
  /** Files in commits that are on no remote. */
  unpushed: Set<string>;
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
  const value = readCommits(git, since).catch(() => ({ made: [], unpushed: new Set<string>(), remote: false }));
  commitCache.set(key, { at: now, sig, value });
  return value;
}

async function readCommits({ root, head }: GitState, since: number): Promise<Commits> {
  if (!head) return { made: [], unpushed: new Set(), remote: false };
  const opts = { cwd: root, timeout: 8000, maxBuffer: 32 * 1024 * 1024 };
  const log = async (...which: string[]) => {
    const args = ["-c", "core.quotePath=false", "log", "--format=%x01%ct", "--name-only", "--no-renames", "-n", String(MAX_COMMITS), ...which];
    return parseLog((await run("git", args, opts)).stdout, root);
  };
  const remote = !!(await run("git", ["remote"], opts)).stdout.trim();
  const [made, local] = await Promise.all([
    log(`--since=${Math.floor(since / 1000)}`, "--branches", "--reflog", "HEAD"),
    remote ? log("--branches", "HEAD", "--not", "--remotes") : [],
  ]);
  return { made, unpushed: new Set(local.flatMap((c) => c.files)), remote };
}

/** Reads `git log --format=%x01%ct --name-only`. */
export function parseLog(output: string, root: string): Commit[] {
  return output.split("\x01").slice(1).map((entry) => {
    const [at, ...files] = entry.split("\n").filter(Boolean);
    return { at: Number(at) * 1000, files: files.map((f) => join(root, f)) };
  });
}
