// The files a session changed, each in its own repo, with their git state. All
// of it is read on this Mac, and a commit or a push never takes a file off the
// list. Three sources: the edit tools (Claude Code's file history), files that
// changed on disk while one of the session's Bash calls ran (see shell.ts), and
// the commits made during those calls. Paths are resolved through symlinks, because git
// reports real paths: a skill edited through ~/.claude/skills/x, a link into a
// repo, must match the repo's own path for that file.

import { realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { setCommits, uncommittedLines } from "./diff.ts";
import { commitsSince, commonDir, gitState, repoRoot, type GitState } from "./git.ts";
import { ownerOf } from "./owner.ts";
import type { OtherSession, ShellRun } from "./shell.ts";
import type { FileChanges } from "./types.ts";

const MAX_SCAN = 2000; // uncommitted files to check in one repo; more is a build folder, not edits
const MAX_LIST = 500; // files sent to the window; the rest are counted
const RETRY = 30_000; // a path that is in no repo yet is checked again after this

/** The session's changed files. Undefined when there are none. */
export async function fileChanges(cwd: string, edited: Set<string>, shell: ShellRun[] = [], now = Date.now(), others: OtherSession[] = []): Promise<FileChanges | undefined> {
  const home = homedir();
  const own = await repoRoot(cwd);
  const label = (path: string, root?: string) =>
    !root ? path.replace(home, "~") : root === own ? relative(root, path) : `${basename(root)}/${relative(root, path)}`;

  // Edit and Write: every file, committed or not.
  const files: FileChanges["edited"] = await Promise.all(
    [...edited].map(async (raw) => {
      const path = await real(resolve(cwd, raw));
      const root = await repoRoot(dirname(path));
      const git = root ? await gitState(root, now) : undefined;
      return { path, label: label(path, root), root, uncommitted: !!git?.uncommitted.has(path), pushed: false, outside: !root };
    }),
  );

  // Bash: uncommitted files that changed while one of the session's commands ran,
  // in the repos those commands named (see owner.ts).
  const owner = await ownerOf(cwd, shell, others, now);
  const shellRoots = owner.roots;
  const seen = new Set(files.map((f) => f.path));
  const byTool = new Set(seen);
  for (const root of shellRoots) {
    const git = await gitState(root, now);
    if (!git || git.uncommitted.size > MAX_SCAN) continue;
    const times = await mtimes(git);
    for (const path of git.uncommitted) {
      const at = times.get(path);
      if (seen.has(path) || at === undefined || !owner.mine(root, at, path)) continue;
      seen.add(path);
      files.push({ path, label: label(path, root), root, uncommitted: true, pushed: false, outside: false });
    }
  }

  // Bash: files in the commits made while one of the session's commands ran.
  const since = shell.reduce((min, r) => Math.min(min, r.from), now) - 2000;
  for (const root of shellRoots) {
    const git = await gitState(root, now);
    if (!git) continue;
    for (const commit of (await commitsSince(git, since, now)).made) {
      if (!owner.mine(root, commit.at)) continue;
      for (const path of commit.files) {
        if (seen.has(path)) continue;
        seen.add(path);
        files.push({ path, label: label(path, root), root, uncommitted: git.uncommitted.has(path), pushed: false, outside: false });
      }
    }
  }

  // A committed file is pushed once no commit that holds it is still only here.
  for (const f of files) {
    const git = f.root && !f.uncommitted ? await gitState(f.root, now) : undefined;
    if (!git) continue;
    const { unpushed, remote } = await commitsSince(git, since, now);
    f.pushed = remote && !unpushed.has(f.path);
    f.unpushed = (remote && !f.pushed) || undefined;
  }

  // Lines: those not committed, and those of the session's commits that the folder has checked out.
  for (const f of files) {
    const git = f.root ? await gitState(f.root, now) : undefined;
    if (!git) continue;
    const mine = (await commitsSince(git, since, now)).history.filter(
      (c) => c.files.includes(f.path) && (byTool.has(f.path) || owner.mine(f.root!, c.at)),
    );
    setCommits(f, mine);
    const counts = mine.flatMap((c) => c.lines.get(f.path) ?? []);
    if (f.uncommitted && git.uncommitted.size <= MAX_SCAN) counts.push(...((await uncommittedLines(git)).get(f.path) ?? []));
    if (!counts.length) continue;
    f.added = counts.reduce((n, x, i) => (i % 2 ? n : n + x), 0);
    f.removed = counts.reduce((n, x, i) => (i % 2 ? n + x : n), 0);
  }

  // Unpushed commits: in the repos of edited files, and in Bash repos when a commit was made during a run.
  const roots = new Set(files.map((f) => f.root).filter((r): r is string => !!r));
  for (const root of shellRoots) {
    const git = await gitState(root, now);
    if (git?.aheadTimes?.some((at) => owner.mine(root, at))) roots.add(root);
  }
  let ahead: number | undefined;
  const unpushedIn: string[] = [];
  const counted = new Set<string>();
  for (const root of roots) {
    const git = await gitState(root, now);
    const n = git?.ahead;
    if (n !== undefined) {
      // Two worktrees can hold the same commit, such as after a local merge.
      ahead = (ahead ?? 0) + (git!.aheadIds ? git!.aheadIds.filter((id) => !counted.has(id)).length : n);
      for (const id of git!.aheadIds ?? []) counted.add(id);
    }
    if (n) unpushedIn.push(root.replace(home, "~"));
  }
  if (!files.length && !ahead) return undefined;
  await markCopies(files, own, since, now);
  const rank = (f: { uncommitted: boolean; pushed?: boolean }) => (f.uncommitted ? 0 : f.pushed ? 2 : 1);
  files.sort((a, b) => rank(a) - rank(b)); // the work still to do is never cut
  return {
    ahead,
    unpushedIn: unpushedIn.length ? unpushedIn : undefined,
    edited: files.slice(0, MAX_LIST),
    more: files.length > MAX_LIST ? files.length - MAX_LIST : undefined,
  };
}

/**
 * One committed file shows once, though every worktree of its repo lists it: in the folder that has the
 * commit checked out, the session's own first. The others are marked as copies. An uncommitted file is
 * never a copy, since each worktree has its own.
 */
async function markCopies(files: FileChanges["edited"], own: string | undefined, since: number, now: number) {
  const best = new Map<string, { file: FileChanges["edited"][number]; score: number }>();
  for (const f of files) {
    const git = f.root && !f.uncommitted ? await gitState(f.root, now) : undefined;
    if (!git) continue;
    const key = `${await commonDir(f.root!)}\0${relative(f.root!, f.path)}`;
    const score = ((await commitsSince(git, since, now)).here.has(f.path) ? 2 : 0) + (f.root === own ? 1 : 0);
    const hit = best.get(key);
    if (hit && hit.score >= score) f.copy = true;
    else {
      if (hit) hit.file.copy = true;
      best.set(key, { file: f, score });
    }
  }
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
