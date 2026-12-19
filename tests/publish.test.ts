// Run: pnpm test. Checks the "Publish to GitHub" prompt and the repo's local state.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { publishPrompt, repoName } from "../core/publish.ts";
import { localRepo } from "../core/repo.ts";
import type { LocalRepo } from "../core/types.ts";

const clean: LocalRepo = { git: true, commits: 2, uncommitted: 0, hasLicense: true, hasReadme: true, branch: "main" };
const choice = { owner: "me", name: "sidecar", visibility: "private" as const, description: "", license: "none" as const };

test("a clean repo with a licence and README: check, create, confirm", () => {
  const prompt = publishPrompt(choice, clean);
  assert.match(prompt, /^Publish this project to GitHub as me\/sidecar \(private\)\./);
  assert.match(prompt, /1\. Check every file/);
  assert.match(prompt, /2\. Create the repo and push: gh repo create me\/sidecar --private --source \. --remote origin --push\n/);
  assert.match(prompt, /3\. Check that the push worked/);
  assert.doesNotMatch(prompt, /LICENSE|README|uncommitted/);
});

test("a public folder that is not a repo gets every step, in order", () => {
  const prompt = publishPrompt(
    { ...choice, visibility: "public", license: "MIT", description: "Shows what's running" },
    { git: false, hasLicense: false, hasReadme: false },
  );
  const steps = prompt.split("\n").filter((l) => /^\d+\. /.test(l)).map((l) => l.replace(/^\d+\. (\S+ \S+).*/, "$1"));
  assert.deepEqual(steps, ["Turn this", "Look at", "Check every", "Add a", "Add a", "Create the", "Check that"]);
  assert.match(prompt, /The repo will be public\./);
  assert.match(prompt, /MIT licence/);
  assert.match(prompt, /--public --source \. --remote origin --push --description 'Shows what'\\''s running'/);
});

test("uncommitted files and an existing origin are named", () => {
  const prompt = publishPrompt(choice, { ...clean, uncommitted: 1, remote: "https://gitlab.com/me/x.git" });
  assert.match(prompt, /the 1 uncommitted file\./);
  assert.match(prompt, /origin already points to https:\/\/gitlab\.com\/me\/x\.git\. Ask me before you change it\./);
});

test("repo names keep what GitHub allows", () => {
  assert.equal(repoName("my project (v2)"), "my-project-v2");
  assert.equal(repoName("diogopalhais.github.io"), "diogopalhais.github.io");
  assert.equal(repoName("  "), "project");
});

test("a folder's git state: commits, uncommitted files, no remote", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sidecar-repo-"));
  assert.deepEqual((await localRepo(dir)).git, false);
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args]);
  git("init", "-q", "-b", "main");
  writeFileSync(join(dir, "README.md"), "# x\n");
  writeFileSync(join(dir, "package.json"), JSON.stringify({ description: "A test" }));
  git("add", "README.md");
  git("commit", "-q", "-m", "first");
  const parent = mkdtempSync(join(tmpdir(), "sidecar-parent-"));
  execFileSync("git", ["init", "-q", join(parent, "child")]);
  assert.equal((await localRepo(parent)).holdsRepos, true);
  const state = await localRepo(dir);
  assert.equal(state.git, true);
  assert.equal(state.branch, "main");
  assert.equal(state.commits, 1);
  assert.equal(state.uncommitted, 1); // package.json
  assert.equal(state.remote, undefined);
  assert.equal(state.hasReadme, true);
  assert.equal(state.hasLicense, false);
  assert.equal(state.description, "A test");
});

test("folder paths are quoted for the shell", async () => {
  const { shellQuote } = await import("../core/launch.ts");
  assert.equal(shellQuote("/Users/me/my projects/it's"), `'/Users/me/my projects/it'\\''s'`);
  const echoed = execFileSync("/bin/zsh", ["-c", `print -r -- ${shellQuote("/a b/it's $HOME")}`]).toString().trim();
  assert.equal(echoed, "/a b/it's $HOME");
});
