// Run: pnpm test. Checks how changes made through Bash are found.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, realpath, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { duringRun, shellPaths } from "../core/shell.ts";

test("a command's paths: its folder, cd and git -C targets, and paths in scripts and heredocs", () => {
  const command = [
    "cd ~/projects/skills && git add skills/dp-taste",
    "git -C '/work/other repo' status",
    "cat > /tmp/s/apply.py <<'EOF'",
    'root = pathlib.Path("/Users/me/projects/skills/skills/dp-taste")',
    "EOF",
    "python3 /tmp/s/apply.py > /dev/null 2>&1; curl https://example.com/a/b; ls $HOME/notes ~bob/x",
  ].join("\n");
  assert.deepEqual(shellPaths(command, "/Users/me/projects", "/Users/me").sort(), [
    "/Users/me/notes",
    "/Users/me/projects",
    "/Users/me/projects/skills",
    "/Users/me/projects/skills/skills/dp-taste",
    "/tmp/s/apply.py",
    "/work/other repo",
  ]);
});

test("relative cd targets resolve against the folder the command runs in", () => {
  assert.deepEqual(shellPaths("cd ../site && ls", "/repo/app", "/h"), ["/repo/app", "/repo/site"]);
});

test("a time counts when it falls inside a run, with slack; an open run lasts until now", () => {
  const runs = [{ paths: [], from: 10_000, to: 20_000 }, { paths: [], from: 50_000 }];
  assert.equal(duringRun(runs, 15_000), true);
  assert.equal(duringRun(runs, 21_500), true);
  assert.equal(duringRun(runs, 30_000), false);
  assert.equal(duringRun(runs, 60_000, 70_000), true);
  assert.equal(duringRun(runs, 80_000, 70_000), false);
});

test("file changes: Bash edits and commits in a linked repo, and Edit paths through a symlink", async () => {
  const { fileChanges } = await import("../core/files.ts");
  const base = await realpath(await mkdtemp(join(tmpdir(), "ward-files-")));
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, stdio: "pipe" });
  const remote = join(base, "remote.git");
  const repo = join(base, "skills");
  await mkdir(remote);
  git(remote, "init", "-q", "--bare");
  git(base, "clone", "-q", remote, repo);
  await mkdir(join(repo, "taste"));
  for (const f of ["SKILL.md", "rules.md", "old.md", "theirs.md"]) await writeFile(join(repo, "taste", f), "a\n");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "one");
  git(repo, "push", "-q", "-u", "origin", "HEAD");
  const link = join(base, "link");
  await symlink(join(repo, "taste"), link); // like ~/.claude/skills/x -> a repo

  const t = Date.now() - 60_000;
  const at = (ms: number) => new Date(ms);
  await writeFile(join(repo, "taste", "rules.md"), "b\n"); // changed by a Bash run
  await utimes(join(repo, "taste", "rules.md"), at(t + 5_000), at(t + 5_000));
  await writeFile(join(repo, "taste", "theirs.md"), "b\n"); // changed outside any run
  await utimes(join(repo, "taste", "theirs.md"), at(t + 30_000), at(t + 30_000));
  await writeFile(join(repo, "taste", "SKILL.md"), "b\n"); // changed with Edit, through the link

  const shell = [{ paths: [base, join(repo, "taste", "apply")], from: t, to: t + 10_000 }];
  const files = (await fileChanges(base, new Set([join(link, "SKILL.md")]), shell, t + 60_000))!;
  assert.deepEqual(
    files.edited.map((f) => [f.label, f.uncommitted]).sort(),
    [["skills/taste/SKILL.md", true], ["skills/taste/rules.md", true]],
  );

  // Committed by a Bash run and not pushed: the commit makes the repo count for Push.
  git(repo, "commit", "-qam", "two");
  const committed = Date.now();
  const later = [{ paths: [repo], from: committed - 1_000, to: committed + 1_000 }];
  await new Promise((r) => setTimeout(r, 5_100)); // git state is cached for 5 seconds
  const pushed = (await fileChanges(base, new Set(), later))!;
  assert.equal(pushed.ahead, 1);
  assert.deepEqual(pushed.unpushedIn, [repo]);
  // The commit's files stay listed, now as committed.
  const committedFiles = pushed.edited.filter((f) => !f.uncommitted && !f.pushed).map((f) => f.label).sort();
  assert.deepEqual(committedFiles, ["skills/taste/SKILL.md", "skills/taste/rules.md", "skills/taste/theirs.md"]);
  assert.equal(await fileChanges(base, new Set(), shell, committed), undefined); // no run when that commit was made
});
