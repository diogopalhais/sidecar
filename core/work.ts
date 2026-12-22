// Where a session's work is, per repo: the branch, what is not committed or
// pushed, and the branch's copy on origin. Read from git on this Mac. The
// session's own folder comes first, then other repos and worktrees where it
// changed files or committed.

import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { basename } from "node:path";
import { promisify } from "node:util";
import { rootFor } from "./files.ts";
import { gitState, repoRoot, type GitState } from "./git.ts";
import { parseGithubRemote } from "./repo.ts";
import { duringRun, type ShellRun } from "./shell.ts";
import type { FileChanges, RepoWork } from "./types.ts";

const run = promisify(execFile);

export async function sessionWork(
  cwd: string,
  files: FileChanges | undefined,
  shell: ShellRun[] = [],
  since: number,
  now = Date.now(),
): Promise<RepoWork[] | undefined> {
  const own = await repoRoot(cwd);
  const edited = new Set((files?.edited ?? []).map((f) => f.root));
  const named = new Set(await Promise.all([...new Set(shell.flatMap((r) => r.paths))].map(rootFor)));

  const out: RepoWork[] = [];
  for (const root of new Set([own, ...edited, ...named])) {
    if (!root) continue;
    const git = await gitState(root, now);
    if (!git) continue;
    const meta = await read(git);
    const dir = root.replace(homedir(), "~");
    const mine = files?.edited.filter((f) => f.root === root) ?? [];
    const uncommitted = mine.filter((f) => f.uncommitted).length;
    const ahead = files?.unpushedIn?.includes(dir) ? (git.ahead ?? 0) : 0;
    // The last commit is this session's. If not, another folder may have moved on to someone else's branch since.
    const tip = meta.at !== undefined && ((edited.has(root) && meta.at >= since) || duringRun(shell, meta.at, now));
    const branch = !!meta.sha && git.branch !== meta.base;
    if (!(uncommitted || ahead || (root === own ? mine.length || branch : tip))) continue;
    out.push({
      root, dir, name: basename(root), own: root === own, branch: git.branch, head: git.head, edited: mine.length, uncommitted, ahead, behind: git.behind ?? 0,
      remote: meta.remote, repo: meta.repo, sha: meta.sha, base: meta.base, worktree: meta.worktree,
    });
  }
  return out.length ? out : undefined;
}

interface Meta {
  remote: boolean;
  repo?: string;
  sha?: string;
  base?: string;
  at?: number; // when the last commit was made
  worktree: boolean;
}
const metas = new WeakMap<GitState, Promise<Meta>>();

/** What `git status` does not say. Read once per git state, which is itself cached for a few seconds. */
function read(git: GitState): Promise<Meta> {
  let hit = metas.get(git);
  if (!hit) metas.set(git, (hit = readMeta(git)));
  return hit;
}

async function readMeta({ root, branch }: GitState): Promise<Meta> {
  const git = (...args: string[]) => run("git", args, { cwd: root, timeout: 4000 }).then((r) => r.stdout.trim(), () => "");
  const [remote, sha, at, base, dirs] = await Promise.all([
    git("remote", "get-url", "origin"),
    // The branch's own copy on origin, not its upstream: a branch made from origin/main tracks main.
    branch ? git("rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`) : "",
    git("log", "-1", "--format=%ct", "HEAD"),
    git("symbolic-ref", "--short", "refs/remotes/origin/HEAD"),
    git("rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"),
  ]);
  const [dir, common] = dirs.split("\n");
  return {
    remote: !!remote,
    repo: remote ? parseGithubRemote(remote) : undefined,
    sha: sha || undefined,
    base: base.replace(/^origin\//, "") || undefined,
    at: at ? Number(at) * 1000 : undefined,
    worktree: dir !== common,
  };
}
