// The pushed branches a session works on, to find their pull requests: the
// branch checked out in the session's folder, and those of other repos and
// worktrees where the session edited files or committed. Read from git
// itself, because the transcript keeps the branch of the last message only.

import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { promisify } from "node:util";
import { rootFor } from "./files.ts";
import { gitState, repoRoot, type GitState } from "./git.ts";
import { parseGithubRemote } from "./repo.ts";
import { duringRun, type ShellRun } from "./shell.ts";
import type { FileChanges, SessionBranch } from "./types.ts";

const run = promisify(execFile);

export async function sessionBranches(
  cwd: string,
  files: FileChanges | undefined,
  shell: ShellRun[] = [],
  since: number,
  now = Date.now(),
): Promise<SessionBranch[] | undefined> {
  const own = await repoRoot(cwd);
  const edited = new Set(await Promise.all((files?.edited ?? []).filter((f) => !f.outside).map((f) => repoRoot(dirname(f.path)))));
  const named = new Set(await Promise.all(shell.flatMap((r) => r.paths).map(rootFor)));

  const out = new Map<string, SessionBranch>();
  for (const root of new Set([own, ...edited, ...named])) {
    if (!root) continue;
    const git = await gitState(root);
    const tip = git && (await pushed(git));
    if (!tip) continue;
    // Another folder counts only when its last commit is this session's: the folder may
    // have moved on to someone else's branch since.
    const mine = root === own || (edited.has(root) && tip.at >= since) || duringRun(shell, tip.at, now);
    const key = `${tip.repo}#${tip.branch}`;
    if (mine && !out.has(key)) out.set(key, { repo: tip.repo, branch: tip.branch, sha: tip.sha, dir: root.replace(homedir(), "~") });
  }
  return out.size ? [...out.values()] : undefined;
}

type Tip = { repo: string; branch: string; sha: string; at: number };
const tips = new WeakMap<GitState, Promise<Tip | undefined>>();

/** The checked-out branch as last pushed to a GitHub origin. Read once per git state, which is itself cached for a few seconds. */
function pushed(git: GitState): Promise<Tip | undefined> {
  let hit = tips.get(git);
  if (!hit) {
    hit = read(git).catch(() => undefined); // no origin, or never pushed
    tips.set(git, hit);
  }
  return hit;
}

async function read({ root, branch }: GitState): Promise<Tip | undefined> {
  if (!branch) return undefined;
  const git = async (...args: string[]) => (await run("git", args, { cwd: root, timeout: 4000 })).stdout.trim();
  // The branch's own copy on origin, not its upstream: a branch made from origin/main tracks main.
  const [sha, at, remote] = await Promise.all([
    git("rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`),
    git("log", "-1", "--format=%ct", "HEAD"),
    git("remote", "get-url", "origin"),
  ]);
  const repo = parseGithubRemote(remote);
  return repo && sha ? { repo, branch, sha, at: Number(at) * 1000 } : undefined;
}
