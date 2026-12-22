// Run: pnpm test. Checks what the "Connect Claude Code" button writes, always in a temporary file.
import assert from "node:assert/strict";
import { chmod, lstat, mkdtemp, readdir, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { connect, connectionOf, EVENTS, readConnection } from "../core/connect.ts";

const temp = async () => join(await mkdtemp(join(tmpdir(), "ward-connect-")), "settings.json");
const json = async (path: string) => JSON.parse(await readFile(path, "utf8"));

test("with no settings file, it makes one with every hook and the status line", async () => {
  const path = await temp();
  assert.deepEqual(await readConnection(path), { hooks: false, statusLine: "none" });
  assert.deepEqual(await connect(path, "/w/bin"), { hooks: true, statusLine: "ward" });
  const s = await json(path);
  assert.deepEqual(Object.keys(s.hooks).sort(), [...EVENTS].sort());
  assert.equal(s.hooks.Stop[0].hooks[0].command, "/w/bin/ward-hook");
  assert.deepEqual(await readConnection(path), { hooks: true, statusLine: "ward" });
});

test("it adds only what is missing, keeps the rest, the link and the mode, and saves a copy", async () => {
  const real = await temp();
  const mine = { type: "command", command: "say done" };
  const old = { model: "opus", statusLine: { type: "command", command: "mine" }, hooks: { Stop: [{ hooks: [mine] }], PreToolUse: [{ matcher: "Bash", hooks: [mine] }], SessionEnd: [{ hooks: [{ type: "command", command: "/w/bin/ward-hook" }] }] } };
  await writeFile(real, JSON.stringify(old));
  await chmod(real, 0o600);
  const path = join(await mkdtemp(join(tmpdir(), "ward-link-")), "settings.json");
  await symlink(real, path);

  assert.deepEqual(await connect(path, "/my folder/bin"), { hooks: true, statusLine: "other" });
  const s = await json(path);
  assert.equal(s.model, "opus");
  assert.equal(s.statusLine.command, "mine");
  assert.deepEqual(s.hooks.PreToolUse, old.hooks.PreToolUse);
  assert.deepEqual(s.hooks.Stop, [{ hooks: [mine] }, { hooks: [{ type: "command", command: "'/my folder/bin/ward-hook'" }] }]);
  assert.equal(s.hooks.SessionEnd.length, 1);
  assert.ok((await lstat(path)).isSymbolicLink());
  assert.equal((await stat(real)).mode & 0o777, 0o600);
  assert.deepEqual(await json(`${real}.before-ward`), old);

  const text = await readFile(real, "utf8");
  await connect(path, "/other/bin"); // already connected: nothing changes
  assert.equal(await readFile(real, "utf8"), text);
  assert.deepEqual((await readdir(join(real, ".."))).sort(), ["settings.json", "settings.json.before-ward"]);
});

test("a file it cannot read safely is left as it is", async () => {
  for (const bad of ["{ not json", "[]", '{"hooks":[]}', '{"hooks":{"Stop":{}}}']) {
    const path = await temp();
    await writeFile(path, bad);
    await assert.rejects(connect(path, "/w/bin"), /left/);
    assert.equal(await readFile(path, "utf8"), bad);
    assert.equal(await readConnection(path), undefined);
  }
});

test("the setup guide lists the same events", async () => {
  const guide = await readFile(new URL("../docs/setup.md", import.meta.url), "utf8");
  const settings = JSON.parse(/```json\n([\s\S]*?)```/.exec(guide)![1]!);
  assert.equal(connectionOf(settings).hooks, true);
});
