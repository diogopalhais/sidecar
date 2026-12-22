import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { localRun } from "../core/run-local.ts";
import { runningApp } from "../core/running.ts";
import type { LocalRun, Service } from "../core/types.ts";

function folder(files: Record<string, string | object>, git = false) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "ward-run-")));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), typeof body === "string" ? body : JSON.stringify(body));
  }
  if (git) execFileSync("git", ["init", "-q"], { cwd: dir });
  return dir;
}
const command = async (dir: string) => (await localRun(dir))?.command;

test("the dev script runs with the project's own package manager", async () => {
  const scripts = { start: "next start", dev: "next dev" };
  assert.equal(await command(folder({ "package.json": { scripts }, "pnpm-lock.yaml": "" })), "pnpm run dev");
  assert.equal(await command(folder({ "package.json": { scripts, packageManager: "yarn@4.1.0" }, "package-lock.json": "" })), "yarn run dev");
  assert.equal(await command(folder({ "package.json": { scripts: { start: "node a.js" } } })), "npm run start");
  assert.equal(await command(folder({ "package.json": { scripts, packageManager: "x; rm -rf ~@1" } })), "npm run dev");
});

test("a folder without its packages installs them first", async () => {
  const pkg = { scripts: { dev: "vite" }, devDependencies: { vite: "8" } };
  assert.equal(await command(folder({ "package.json": pkg, "bun.lock": "" })), "bun install && bun run dev");
  assert.equal(await command(folder({ "package.json": pkg, "bun.lock": "", "node_modules/x": "" })), "bun run dev");
});

test("a project with nothing to run gets no command", async () => {
  assert.equal(await localRun(folder({ "README.md": "" })), undefined);
  assert.equal(await localRun(folder({ "package.json": { scripts: { test: "x" } } })), undefined);
  assert.equal(await localRun(folder({ "package.json": "{ broken" })), undefined);
  assert.equal(await localRun(folder({ Makefile: "dev := 1\nbuild:\n\tx\n" })), undefined);
});

test("a Makefile target, and the top of the repo from a folder inside it", async () => {
  assert.equal(await command(folder({ Makefile: "build:\n\tx\ndev: build\n\ty\n" })), "make dev");
  const top = folder({ "package.json": { scripts: { dev: "vite" } }, "pnpm-lock.yaml": "", "docs/a.md": "", "web/package.json": { scripts: { dev: "astro dev" } } }, true);
  assert.deepEqual(await localRun(join(top, "docs")), { dir: top, command: "pnpm run dev", script: "vite" });
  assert.deepEqual(await localRun(join(top, "web")), { dir: join(top, "web"), command: "pnpm run dev", script: "astro dev" });
});

test("the project runs when a service in its folder is the app", () => {
  const run: LocalRun = { dir: "/p/site", command: "pnpm run dev", script: "PORT=1 vite --host" };
  const service = (cwd: string, name = "node", kind = "terminal") => ({ cwd, name, starter: { kind } }) as unknown as Service;
  const runs = (s: Service) => runningApp(run, [s]).length === 1;
  assert.ok(runs(service("/p/site")));
  assert.ok(runs(service("/p/site/packages/web")));
  assert.ok(!runs(service("/p/site-two")));
  assert.ok(!runs(service("/p/site/.claude/worktrees/x")));
  assert.ok(runs(service("/p/site", "vite", "launchd")));
  assert.ok(!runs(service("/p/site", "dash agent", "launchd")));
});
