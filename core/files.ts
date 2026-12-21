// The files a session changed, each in its own repo, with their git state.
// Two sources: Claude Code's file history (Edit and Write), and the session's
// Bash calls (see shell.ts). Paths are resolved through symlinks, because git
// reports real paths: a skill edited through ~/.claude/skills/x, a link into a
// repo, must match the repo's own path for that file.

import { realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { gitState, repoRoot, type GitState } from "./git.ts";
import { duringRun, type ShellRun } from "./shell.ts";
import type { FileChanges } from "./types.ts";

const MAX_SCAN = 2000; // uncommitted files to check in one repo; more is a build folder, not edits
const RETRY = 30_000; // a path that is in no repo yet is checked again after this

/** The session's changed files. Undefined when there are none. */
export async function fileChanges(cwd: string, edited: Set<string>, shell: ShellRun[] = [], now = Date.now()): Promise<FileChanges | undefined> {
  const home = homedir();
  const own = await repoRoot(cwd);
  const label = (path: string, root?: string) =>
    !root ? path.replace(home, "~") : root === own ? relative(root, path) : `${basename(root)}/${relative(root, path)}`;

  // Edit and Write: every file, committed or not.
  const files = await Promise.all(
    [...edited].map(async (raw) => {
      const path = await real(resolve(cwd, raw));
      const root = await repoRoot(dirname(path));
      const git = root ? await gitState(root) : undefined;
      return { path, label: label(path, root), root, uncommitted: !!git?.uncommitted.has(path), outside: !root };
    }),
  );

  // Bash: uncommitted files that changed while one of the session's commands ran,
  // in the repos its commands named.
  const shellRoots = new Set((await Promise.all(shell.flatMap((r) => r.paths).map(rootFor))).filter((r): r is string => !!r));
  const seen = new Set(files.map((f) => f.path));
  for (const root of shellRoots) {
    const git = await gitState(root);
    if (!git || git.uncommitted.size > MAX_SCAN) continue;
    const times = await mtimes(git);
    for (const path of git.uncommitted) {
      const at = times.get(path);
      if (seen.has(path) || at === undefined || !duringRun(shell, at, now)) continue;
      seen.add(path);
      files.push({ path, label: label(path, root), root, uncommitted: true, outside: false });
    }
  }

  // Unpushed commits: in the repos of edited files, and in Bash repos when a commit was made during a run.
  const roots = new Set(files.map((f) => f.root).filter((r): r is string => !!r));
  for (const root of shellRoots) {
    const git = await gitState(root);
    if (git?.aheadTimes?.some((at) => duringRun(shell, at, now))) roots.add(root);
  }
  let ahead: number | undefined;
  const unpushedIn: string[] = [];
  for (const root of roots) {
    const n = (await gitState(root))?.ahead;
    if (n !== undefined) ahead = (ahead ?? 0) + n;
    if (n) unpushedIn.push(root.replace(home, "~"));
  }
  if (!files.length && !ahead) return undefined;
  return { ahead, unpushedIn: unpushedIn.length ? unpushedIn : undefined, edited: files.map(({ root: _, ...f }) => f) };
}

/** The real path, through symlinks. A deleted file keeps its name under its folder's real path. */
async function real(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    try {
      return join(await realpath(dirname(path)), basename(path));
    } catch {
      return path;
    }
  }
}

const roots = new Map<string, { at: number; root: Promise<string | undefined> }>();

/** The repo that holds a path a command named, from its nearest folder that exists. */
export function rootFor(path: string): Promise<string | undefined> {
  const hit = roots.get(path);
  if (hit && Date.now() - hit.at < RETRY) return hit.root;
  const root = (async () => {
    for (let dir = path; dir !== dirname(dir); dir = dirname(dir)) {
      const info = await stat(dir).catch(() => undefined);
      if (!info) continue;
      return repoRoot(info.isDirectory() ? dir : dirname(dir));
    }
    return undefined;
  })();
  root.then((r) => r && roots.set(path, { at: Infinity, root })); // a repo stays a repo: keep it
  roots.set(path, { at: Date.now(), root });
  return root;
}

const mtimeCache = new WeakMap<GitState, Promise<Map<string, number>>>();

/** When each uncommitted file last changed. Read once per git state, which is itself cached for a few seconds. */
function mtimes(git: GitState): Promise<Map<string, number>> {
  let hit = mtimeCache.get(git);
  if (!hit) {
    hit = Promise.all(
      [...git.uncommitted].map(async (p) => [p, (await stat(p).catch(() => undefined))?.mtimeMs] as const),
    ).then((pairs) => new Map(pairs.filter((x): x is [string, number] => x[1] !== undefined)));
    mtimeCache.set(git, hit);
  }
  return hit;
}
