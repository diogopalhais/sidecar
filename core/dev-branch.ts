// The branch the dev server runs (scripts/dev.sh): which ones it can run, and
// the switch from one to another. The dev folder is a git worktree beside the
// main one. A switch changes its files, so it is refused while the folder has
// uncommitted files or an agent works in it.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { DevState } from "./types.ts";

const run = promisify(execFile);
const LABEL = "dev.ward.dev"; // the login agent scripts/dev.sh makes
const git = (cwd: string, ...args: string[]) => run("git", args, { cwd, timeout: 15_000 }).then((r) => r.stdout.trim());

/** The title of a session at work in a folder, if there is one. */
export type Busy = (root: string) => string | undefined;

let error: string | undefined;
let switching = false;

/** The main folder and the dev folder, from either one. Undefined when there is no dev folder. */
export async function devFolders(here = fileURLToPath(new URL("..", import.meta.url))) {
  const common = await git(here, "rev-parse", "--path-format=absolute", "--git-common-dir").catch(() => "");
  if (!common.endsWith("/.git")) return undefined;
  const main = dirname(common);
  return existsSync(join(`${main}-dev`, ".git")) ? { main, dev: `${main}-dev` } : undefined;
}

export async function devState(port: number, busy: Busy, here?: string): Promise<DevState | undefined> {
  const folders = await devFolders(here);
  if (!folders) return undefined;
  const { dev } = folders;
  const [branch, dirty, refs, trees, running] = await Promise.all([
    git(dev, "branch", "--show-current"),
    git(dev, "status", "--porcelain"),
    git(dev, "for-each-ref", "--sort=-committerdate", "--format=%(refname)%09%(committerdate:unix)", "refs/heads", "refs/remotes/origin"),
    git(dev, "worktree", "list", "--porcelain"),
    probe(port),
  ]);
  const elsewhere = new Set([...trees.matchAll(/^branch refs\/heads\/(.+)$/gm)].map((m) => m[1]!).filter((b) => b !== branch));
  const seen = new Set<string>();
  const found: { name: string; ref: string; at: number }[] = [];
  for (const line of refs ? refs.split("\n") : []) {
    const [ref = "", at] = line.split("\t");
    const name = ref.replace(/^refs\/(heads|remotes\/origin)\//, "");
    if (name === "HEAD" || elsewhere.has(name)) continue; // git allows a branch in one folder only: main stays in the main one
    // A branch only on GitHub is offered too; git makes the local one from it.
    if (ref.startsWith("refs/remotes/") && refs.includes(`refs/heads/${name}\t`)) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    found.push({ name, ref, at: Number(at) * 1000 });
  }
  const branches = await Promise.all(
    found.map(async ({ name, ref, at }) => {
      const [port, menu] = await Promise.all([
        git(dev, "grep", "-q", "process.env.WARD_PORT", ref, "--", "vite.config.ts").then(() => true, () => false),
        git(dev, "cat-file", "-e", `${ref}:core/dev-branch.ts`).then(() => true, () => false),
      ]);
      return { name, at, blocked: port ? undefined : "From before the dev server, so it cannot run here", plain: menu ? undefined : true };
    }),
  );
  const files = dirty ? dirty.split("\n").length : 0;
  const who = busy(dev);
  return {
    url: `http://dev.ward.localhost:${port}`,
    branch,
    running,
    error,
    blocked: switching
      ? "The branch is changing now."
      : files
        ? `${files} ${files === 1 ? "file is" : "files are"} not committed on ${branch || "this commit"}. Commit them first.`
        : who
          ? `“${who}” is working in this folder. Wait until it is idle.`
          : undefined,
    branches,
  };
}

/** Checks the switch, then does it after the caller has answered, because it restarts the dev server. */
export async function switchDev(branch: string, port: number, busy: Busy, here?: string, restart = restartDev): Promise<Promise<void>[]> {
  const state = await devState(port, busy, here);
  const folders = await devFolders(here);
  if (!state || !folders) throw new Error("There is no dev folder. Make it with scripts/dev.sh <branch>.");
  if (state.blocked) throw new Error(state.blocked);
  const target = state.branches.find((b) => b.name === branch);
  if (!target) throw new Error("The dev server cannot run that branch.");
  if (target.blocked) throw new Error(`${branch}: ${target.blocked}.`);
  error = undefined;
  switching = true;
  const done = new Promise((r) => setTimeout(r, 100))
    .then(async () => {
      const lock = () => git(folders.dev, "rev-parse", "HEAD:pnpm-lock.yaml").catch(() => "");
      const before = await lock();
      if (branch !== state.branch) await git(folders.dev, "switch", branch);
      if ((await lock()) !== before) await run("pnpm", ["install", "--prefer-offline", "--silent"], { cwd: folders.dev, timeout: 120_000 });
      await restart(folders.main);
    })
    .catch((e: Error & { stderr?: string }) => {
      error = (e.stderr?.trim() || e.message).slice(0, 500);
    })
    .finally(() => {
      switching = false;
    });
  return [done]; // in a list, so that awaiting this function does not wait for the switch
}

/** Restarts the dev server through its login agent, or starts it when it is stopped. */
async function restartDev(main: string) {
  const service = `gui/${process.getuid!()}/${LABEL}`;
  const loaded = await run("launchctl", ["print", service], { timeout: 5000 }).then(() => true, () => false);
  if (loaded) await run("launchctl", ["kickstart", "-k", service], { timeout: 30_000 });
  else await run("/bin/zsh", [join(main, "scripts", "dev.sh")], { timeout: 120_000 });
}

async function probe(port: number): Promise<DevState["running"]> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/instance`, { signal: AbortSignal.timeout(1500) });
    const body = (await res.json()) as { branch?: unknown; pid?: unknown };
    return typeof body.branch === "string" ? { branch: body.branch, pid: typeof body.pid === "number" ? body.pid : undefined } : undefined;
  } catch {
    return undefined;
  }
}
