// A project's own git state, for the repo line and the "Publish to GitHub"
// helper: whether the folder is a git repo, its origin, branch, commits not
// pushed, and the files a new public repo usually needs. Also the GitHub
// accounts you can create a repo under, from `gh`.

import { execFile } from "node:child_process";
import { access, readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { parseStatus } from "./git.ts";
import type { LocalRepo } from "./types.ts";

const run = promisify(execFile);

/** owner/name when the remote is on github.com: git@github.com:o/r.git, https://github.com/o/r and ssh://git@github.com/o/r all give "o/r". */
export function parseGithubRemote(url: string) {
  const m = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(url);
  return m ? `${m[1]}/${m[2]}` : undefined;
}

async function git(dir: string, args: string[]) {
  const { stdout } = await run("git", ["-C", dir, ...args], { timeout: 3000, maxBuffer: 4 * 1024 * 1024 });
  return stdout.trim();
}

/** The folder's git state. `root` is the project folder (the main worktree for a repo). */
export async function localRepo(root: string): Promise<LocalRepo> {
  const files = await readdir(root).catch(() => [] as string[]);
  const has = (pattern: RegExp) => files.some((f) => pattern.test(f));
  const base = { hasLicense: has(/^(licen[cs]e|copying)(\.|$)/i), hasReadme: has(/^readme(\.|$)/i), description: await describe(root) };
  try {
    await git(root, ["rev-parse", "--git-dir"]);
  } catch {
    return { ...base, git: false, holdsRepos: root === homedir() || (await holdsRepos(root)) };
  }
  const [remote, commits, status] = await Promise.all([
    git(root, ["remote", "get-url", "origin"]).catch(() => ""),
    git(root, ["rev-list", "--count", "HEAD"]).catch(() => "0"),
    git(root, ["status", "--porcelain=v2", "--branch", "--untracked-files=normal"]).catch(() => ""),
  ]);
  const parsed = parseStatus(status, root);
  const branch = /^# branch\.head (.+)$/m.exec(status)?.[1];
  return {
    ...base,
    git: true,
    remote: remote || undefined,
    github: remote ? parseGithubRemote(remote) : undefined,
    branch: branch && branch !== "(detached)" ? branch : undefined,
    commits: Number(commits) || 0,
    uncommitted: parsed.uncommitted.size,
    ahead: parsed.ahead,
    upstream: /^# branch\.upstream /m.test(status),
  };
}

/** True when a folder that is not a repo holds repos, such as ~/projects: publishing it as one repo would be wrong. */
async function holdsRepos(root: string) {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  for (const e of entries.slice(0, 300)) {
    if (!e.isDirectory() || e.name.startsWith(".")) continue;
    try {
      await access(join(root, e.name, ".git"));
      return true;
    } catch {
      // not a repo
    }
  }
  return false;
}

/** A one-line description from package.json, if the project has one. */
async function describe(root: string) {
  try {
    const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
    return typeof pkg.description === "string" && pkg.description.trim() ? pkg.description.trim() : undefined;
  } catch {
    return undefined;
  }
}

let accounts: { at: number; value: Promise<{ login?: string; orgs: string[]; error?: string }> } | undefined;

/** Your GitHub login and organisations, from `gh`, kept for 10 minutes. */
export function githubAccounts() {
  if (!accounts || Date.now() - accounts.at > 10 * 60_000) {
    const value = (async () => {
      try {
        const [user, orgs] = await Promise.all([
          run("gh", ["api", "user", "--jq", ".login"], { timeout: 10_000 }),
          run("gh", ["api", "user/orgs", "--jq", ".[].login"], { timeout: 10_000 }).catch(() => ({ stdout: "" })),
        ]);
        return { login: user.stdout.trim(), orgs: orgs.stdout.split("\n").map((o) => o.trim()).filter(Boolean) };
      } catch {
        accounts = undefined; // try again next time
        return { orgs: [], error: "GitHub CLI is not signed in: run gh auth login in a terminal." };
      }
    })();
    accounts = { at: Date.now(), value };
  }
  return accounts.value;
}
