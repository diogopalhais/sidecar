// Run: pnpm test. Checks which branches the dev server offers, and when a switch is refused.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { devState, switchDev } from "../core/dev-branch.ts";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, stdio: "pipe" }).toString().trim();
const PORT = 1; // nothing answers there
const free = () => undefined;

test("the dev server's branches, and the switch", async () => {
  const main = join(await realpath(await mkdtemp(join(tmpdir(), "ward-dev-"))), "ward");
  await mkdir(main);
  git(main, "init", "-q", "-b", "main");
  git(main, "commit", "-q", "--allow-empty", "-m", "start");
  git(main, "branch", "old");
  await writeFile(join(main, "vite.config.ts"), "Number(process.env.WARD_PORT)");
  git(main, "add", ".");
  git(main, "commit", "-q", "-m", "port");
  git(main, "branch", "a");
  git(main, "branch", "b");
  git(main, "update-ref", "refs/remotes/origin/a", "a");
  assert.equal(await devState(PORT, free, main), undefined); // no dev folder
  const dev = `${main}-dev`;
  git(main, "worktree", "add", "-q", dev, "a");

  const state = (await devState(PORT, free, dev))!; // the same from either folder
  assert.deepEqual([state.branch, state.running, state.blocked], ["a", undefined, undefined]);
  assert.deepEqual(state.branches.map((b) => [b.name, !!b.blocked]).sort(), [["a", false], ["b", false], ["old", true]]); // main is in the main folder

  let restarts = 0;
  const go = async (branch: string, busy = free as (root: string) => string | undefined) =>
    Promise.all(await switchDev(branch, PORT, busy, main, async () => void restarts++));
  await assert.rejects(go("main"), /cannot run that branch/);
  await assert.rejects(go("--detach"), /cannot run that branch/);
  await assert.rejects(go("old"), /before the dev server/);
  await assert.rejects(go("b", (root) => (root === dev ? "Agent" : undefined)), /“Agent” is working/);
  await writeFile(join(dev, "x"), "x");
  await assert.rejects(go("b"), /1 file is not committed on a/);
  await rm(join(dev, "x"));
  assert.deepEqual([git(dev, "branch", "--show-current"), restarts], ["a", 0]);
  await go("b");
  assert.deepEqual([git(dev, "branch", "--show-current"), restarts, git(main, "branch", "--show-current")], ["b", 1, "main"]);
});
