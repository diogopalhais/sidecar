// Run: pnpm test. Checks that a card lists only its own session's changes when other agents work at the same time.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileChanges } from "../core/files.ts";
import type { OtherSession, ShellRun } from "../core/shell.ts";
import { sessionWork } from "../core/work.ts";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, stdio: "pipe" });

test("another agent's changes stay off this card", async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "ward-owner-")));
  const make = async (name: string) => {
    const dir = join(base, name);
    await mkdir(dir);
    git(dir, "init", "-q", "-b", "main");
    git(dir, "commit", "-q", "--allow-empty", "-m", "start", "--date=2026-01-01T00:00:00Z");
    return dir;
  };
  const [ward, seen] = [await make("ward"), await make("seen")];
  const t = Date.now() + 100_000; // after the first commits
  const now = t + 100_000;
  const change = async (dir: string, name: string, s: number) => {
    await writeFile(join(dir, name), "x");
    await utimes(join(dir, name), new Date(t + s * 1000), new Date(t + s * 1000));
  };
  const run = (dir: string, from: number, to: number): ShellRun => ({ paths: [dir], from: t + from * 1000, to: t + to * 1000 });
  await change(ward, "mine.ts", 32);
  await change(seen, "during-ward-tests.ts", 35); // the Ward agent ran a command, but not here
  await change(seen, "during-look.ts", 11); // while the Ward agent read this repo, and its own agent ran a command
  await change(seen, "visitor.ts", 51); // the Ward agent changed this one here

  const shell = [run(seen, 10, 12), run(ward, 30, 40), run(seen, 50, 52)];
  const seenAgent: OtherSession = { cwd: seen, edited: new Set(), shell: [run(seen, 5, 15)] };
  const list = async (cwd: string, runs: ShellRun[], others: OtherSession[]) =>
    (await fileChanges(cwd, new Set(), runs, now, others))?.edited.map((f) => f.label).sort();

  assert.deepEqual(await list(ward, shell, [seenAgent]), ["mine.ts", "seen/visitor.ts"]);
  // Changed with the other agent's edit tools: theirs, whatever ran at the time.
  const edited = { ...seenAgent, edited: new Set([join(seen, "visitor.ts")]) };
  assert.deepEqual(await list(ward, shell, [edited]), ["mine.ts"]);
  const files = await fileChanges(ward, new Set(), shell, now, [edited]);
  assert.deepEqual((await sessionWork(ward, files, shell, t, now, [edited]))?.map((w) => w.name), ["ward"]);
  // The agent that lives there keeps its own changes.
  assert.deepEqual(await list(seen, seenAgent.shell, [{ cwd: ward, edited: new Set(), shell }]), ["during-look.ts"]);
});
