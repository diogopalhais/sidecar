// Run: pnpm test. Checks the prompt the "Commit and push" button sends.
import assert from "node:assert/strict";
import { test } from "node:test";
import { syncPrompt, toSync } from "../core/sync.ts";
import type { FileChanges } from "../core/types.ts";

const file = (label: string, uncommitted: boolean) => ({ path: `/r/${label}`, label, uncommitted, outside: false });

test("nothing to sync gives no prompt", () => {
  assert.equal(syncPrompt({ edited: [file("a.ts", false)], ahead: 0 }), undefined);
  assert.equal(toSync(undefined).any, false);
});

test("uncommitted files are named, and only those are committed", () => {
  const prompt = syncPrompt({ edited: [file("src/a.ts", true), file("b.ts", false), file("other-repo/c.ts", true)], ahead: 2 })!;
  assert.match(prompt, /Commit the 2 files you changed/);
  assert.match(prompt, /- src\/a\.ts\n {3}- other-repo\/c\.ts/);
  assert.doesNotMatch(prompt, /b\.ts/);
  assert.match(prompt, /Commit only your own changes/);
  assert.match(prompt, /2\. Push the branch to its remote \(2 commits are not pushed yet\)/);
});

test("only unpushed commits ask for a push alone", () => {
  const prompt = syncPrompt({ edited: [file("a.ts", false)], ahead: 1 })!;
  assert.doesNotMatch(prompt, /Commit the/);
  assert.match(prompt, /1\. Push the branch to its remote \(1 commit is not pushed yet\)/);
});

test("a long list is cut and counted", () => {
  const files: FileChanges = { edited: Array.from({ length: 34 }, (_, i) => file(`f${i}.ts`, true)) };
  const prompt = syncPrompt(files)!;
  assert.match(prompt, /- f29\.ts\n {3}- and 4 more/);
  assert.doesNotMatch(prompt, /f30\.ts/);
});

test("the push names the repos that hold the unpushed commits", () => {
  const prompt = syncPrompt({ edited: [], ahead: 1, unpushedIn: ["~/projects/skills"] })!;
  assert.match(prompt, /1\. Push the branch in ~\/projects\/skills to its remote \(1 commit is not pushed yet\)/);
});
