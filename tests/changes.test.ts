// Run: pnpm test. Checks that a file the session changed stays on its card whatever git or GitHub do with it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFile, mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileChanges } from "../core/files.ts";
import { fileDiff } from "../core/diff.ts";
import { needsEditor } from "../core/editor.ts";
import { toSync } from "../core/sync.ts";
import { sessionWork } from "../core/work.ts";
import { TranscriptReader } from "../core/transcript.ts";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, stdio: "pipe" }).toString().trim();

async function repo(remote: boolean) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "ward-changes-")));
  const dir = join(base, "r");
  await mkdir(dir);
  git(dir, "init", "-q", "-b", "main");
  await writeFile(join(dir, "old.ts"), "a\n");
  git(dir, "add", ".");
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "before the session"], {
    cwd: dir,
    env: { ...process.env, GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z", GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z" },
  });
  if (remote) {
    git(base, "init", "-q", "--bare", "remote.git");
    git(dir, "remote", "add", "origin", join(base, "remote.git"));
    git(dir, "push", "-q", "-u", "origin", "main");
  }
  return dir;
}

/** Each look is a minute later, so no cached git state is used. */
function looker(dir: string) {
  const from = Date.now() - 1000;
  let now = Date.now();
  return async (edited = new Set<string>()) => {
    now += 60_000;
    const files = await fileChanges(dir, edited, [{ paths: [dir], from, to: Date.now() + 1000 }], now);
    return { files, list: files?.edited.map((f) => `${f.label} ${f.uncommitted ? "uncommitted" : f.pushed ? "pushed" : "committed"}`).sort() };
  };
}

test("a file changed through Bash stays listed: uncommitted, committed, pushed, then merged with its branch deleted", async () => {
  const dir = await repo(true);
  const look = looker(dir);
  assert.equal((await look()).files, undefined);
  git(dir, "switch", "-qc", "feat");
  await writeFile(join(dir, "a é.ts"), "1\n");
  assert.deepEqual((await look()).list, ["a é.ts uncommitted"]);

  git(dir, "add", ".");
  git(dir, "commit", "-qm", "one");
  const committed = await look();
  assert.deepEqual(committed.list, ["a é.ts committed"]);
  assert.equal(committed.files!.ahead, 1); // never pushed: no upstream, and it still counts
  assert.equal(toSync(committed.files).any, true);

  git(dir, "push", "-q", "-u", "origin", "feat");
  const pushed = await look();
  assert.deepEqual(pushed.list, ["a é.ts pushed"]);
  assert.equal(pushed.files!.ahead, 0);

  await writeFile(join(dir, "b.ts"), "1\n");
  assert.deepEqual((await look()).list, ["a é.ts pushed", "b.ts uncommitted"]);
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "two");
  git(dir, "push", "-q");

  git(dir, "switch", "-q", "main"); // another branch checked out
  assert.deepEqual((await look()).list, ["a é.ts pushed", "b.ts pushed"]);
  git(dir, "branch", "-D", "feat"); // squash-merged on GitHub, then cleaned up
  git(dir, "push", "-q", "origin", "--delete", "feat");
  assert.deepEqual((await look()).list, ["a é.ts pushed", "b.ts pushed"]);
});

test("with no remote, committed files are listed and there is nothing to push", async () => {
  const dir = await repo(false);
  const look = looker(dir);
  await writeFile(join(dir, "a.ts"), "1\n");
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "one");
  const { list, files } = await look();
  assert.deepEqual(list, ["a.ts committed"]);
  assert.equal(files!.ahead, undefined);
  assert.equal(toSync(files).any, false);
});

test("a file edited with the edit tools and committed by someone else says how far it got", async () => {
  const dir = await repo(true);
  await writeFile(join(dir, "old.ts"), "b\n");
  const edited = new Set([join(dir, "old.ts")]);
  const at = async (now: number) => (await fileChanges(dir, edited, [], now))!.edited[0]!;
  const now = Date.now();
  assert.equal((await at(now)).uncommitted, true);
  git(dir, "commit", "-qam", "two");
  assert.deepEqual([(await at(now + 60_000)).uncommitted, (await at(now + 60_000)).pushed], [false, false]);
  git(dir, "push", "-q");
  assert.equal((await at(now + 120_000)).pushed, true);
});

test("the transcript gives the Bash calls from its start and the changes of its subagents", async () => {
  const base = await mkdtemp(join(tmpdir(), "ward-log-"));
  const path = join(base, "s1.jsonl");
  const use = (id: string, name: string, input: object, s: number) =>
    `${JSON.stringify({ type: "assistant", cwd: "/r", timestamp: new Date(s * 1000).toISOString(), message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] } })}\n`;
  const done = (id: string, s: number, is_error = false) =>
    `${JSON.stringify({ type: "user", timestamp: new Date(s * 1000).toISOString(), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok", is_error }] } })}\n`;
  const filler = `${JSON.stringify({ type: "x", text: "y".repeat(1024 * 1024) })}\n`.repeat(5); // over the 4 MB read at first
  await writeFile(path, use("1", "Bash", { command: "cd /first && make" }, 10) + done("1", 12) + filler + use("2", "Bash", { command: "ls" }, 20));
  await mkdir(join(base, "s1", "subagents"), { recursive: true });
  const sub = join(base, "s1", "subagents", "agent-a.jsonl");
  await writeFile(sub, use("3", "Bash", { command: "sed -i x /sub/a.ts" }, 30) + done("3", 31) + use("4", "Edit", { file_path: "/sub/b.ts" }, 32));

  const r = new TranscriptReader(path);
  await r.update();
  assert.deepEqual(r.shell.map((x) => [x.from / 1000, x.to && x.to / 1000]), [[10, 12], [20, undefined], [30, 31]]);
  assert.ok(r.shell[0]!.paths.includes("/first"));
  assert.equal(r.edited.size, 0); // the edit has no result yet
  await appendFile(sub, done("4", 33) + use("5", "Write", { file_path: "/sub/no.ts" }, 34) + done("5", 35, true));
  await r.update();
  assert.deepEqual([...r.edited], ["/sub/b.ts"]);
});

test("a commit that two worktrees hold counts once, and so do its files", async () => {
  const dir = await repo(true);
  const dev = `${dir}-dev`;
  git(dir, "worktree", "add", "-q", "-b", "feat", dev);
  const from = Date.now() - 1000;
  await writeFile(join(dev, "old.ts"), "b\n");
  await writeFile(join(dev, "new.ts"), "1\n");
  git(dev, "add", ".");
  git(dev, "commit", "-qm", "one");
  const shell = [{ paths: [dir, dev], from, to: Date.now() + 1000 }];
  let now = Date.now();
  const look = async () => {
    now += 60_000;
    const files = (await fileChanges(dir, new Set(), shell, now))!;
    const work = await sessionWork(dir, files, shell, from, now);
    return { ahead: files.ahead, list: files.edited.filter((f) => !f.copy).map((f) => f.path).sort(), work: work?.map((w) => [w.branch, w.ahead]) };
  };
  // Before the merge, the files are where the commit is checked out.
  const before = await look();
  assert.deepEqual([before.ahead, before.list], [1, [join(dev, "new.ts"), join(dev, "old.ts")]]);
  assert.ok(before.work!.some(([branch, ahead]) => branch === "feat" && ahead === 1));

  git(dir, "merge", "-q", "--ff-only", "feat");
  assert.deepEqual(await look(), { ahead: 1, list: [join(dir, "new.ts"), join(dir, "old.ts")], work: [["main", 1]] });

  git(dir, "push", "-q");
  assert.deepEqual(await look(), { ahead: 0, list: [join(dir, "new.ts"), join(dir, "old.ts")], work: [["main", 0]] });

  // Each worktree has its own uncommitted copy.
  await writeFile(join(dir, "old.ts"), "c\n");
  await writeFile(join(dev, "old.ts"), "d\n");
  shell[0]!.to = Date.now() + 1000;
  assert.deepEqual((await look()).list, [join(dev, "old.ts"), join(dir, "new.ts"), join(dir, "old.ts")].sort());
});

test("a file whose default app would run it, or play it, opens in the editor", () => {
  for (const path of ["/r/dev.sh", "/r/x.command", "/r/a.ts", "/r/a.mts"]) assert.ok(needsEditor(path, 0o644), path);
  assert.ok(needsEditor("/r/bin/ward", 0o755));
  for (const path of ["/r/a.tsx", "/r/README.md", "/r/logo.png", "/r/ports.env"]) assert.ok(!needsEditor(path, 0o644), path);
});

test("each file has its line counts, and its diff in parts: not committed, then the session's commits", async () => {
  const dir = await repo(true);
  const from = Date.now() - 1000;
  await writeFile(join(dir, "old.ts"), "b\nc\n");
  await writeFile(join(dir, "pic.png"), Buffer.from([0, 1, 2]));
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "one: with a colon");
  await appendFile(join(dir, "old.ts"), "d\n");
  await writeFile(join(dir, "a é.ts"), "1\n2");
  const files = (await fileChanges(dir, new Set(), [{ paths: [dir], from, to: Date.now() + 1000 }], Date.now() + 60_000))!;
  const file = (name: string) => files.edited.find((f) => f.label === name)!;
  assert.deepEqual([file("old.ts").added, file("old.ts").removed], [3, 1]); // 2 and 1 in the commit, 1 since
  assert.deepEqual([file("a é.ts").added, file("a é.ts").removed], [2, 0]);
  assert.equal(file("pic.png").added, undefined);

  const parts = await fileDiff(file("old.ts"));
  assert.deepEqual(parts.map((p) => p.title.replace(/^[0-9a-f]{7} /, "")), ["Not committed", "one: with a colon"]);
  assert.match(parts[0]!.patch, /^@@ .*\n b\n c\n\+d\n$/);
  assert.match(parts[1]!.patch, /\n-a\n\+b\n\+c\n$/);
  assert.match((await fileDiff(file("a é.ts")))[0]!.patch, /\+1\n\+2/);
  assert.equal((await fileDiff(file("pic.png")))[0]!.binary, true);
});
