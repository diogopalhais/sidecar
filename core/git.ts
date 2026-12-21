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
  /** Commits on this branch not yet on its upstream; undefined without an upstream. */
  ahead?: number;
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
    if (state.ahead) {
      const log = await run("git", ["log", "--format=%ct", "@{upstream}..HEAD"], opts).catch(() => undefined);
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
  let branch: string | undefined;
  for (const line of output.split("\n")) {
    if (line.startsWith("# branch.ab ")) ahead = Number(line.split(" ")[2]?.replace("+", "")) || 0;
    else if (line.startsWith("# branch.head ")) branch = line.slice(14) === "(detached)" ? undefined : line.slice(14);
    else if (line.startsWith("1 ")) uncommitted.add(join(root, line.split(" ").slice(8).join(" ")));
    else if (line.startsWith("2 ")) uncommitted.add(join(root, line.split(" ").slice(9).join(" ").split("\t")[0]!));
    else if (line.startsWith("u ")) uncommitted.add(join(root, line.split(" ").slice(10).join(" ")));
    else if (line.startsWith("? ")) uncommitted.add(join(root, line.slice(2)));
  }
  return { root, branch, uncommitted, ahead };
}
