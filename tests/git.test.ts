// Run: pnpm test. Checks how `git status --porcelain=v2` output is read.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseStatus } from "../core/git.ts";

test("changed, renamed, untracked and conflicted files, and commits ahead", () => {
  const out = [
    "# branch.oid abc",
    "# branch.head main",
    "# branch.upstream origin/main",
    "# branch.ab +2 -0",
    "1 .M N... 100644 100644 100644 aaa bbb src/a file.ts",
    "2 R. N... 100644 100644 100644 aaa bbb R100 src/new.ts\tsrc/old.ts",
    "u UU N... 100644 100644 100644 100644 aaa bbb ccc src/conflict.ts",
    "? notes/todo.md",
  ].join("\n");
  const state = parseStatus(out, "/repo");
  assert.equal(state.ahead, 2);
  assert.deepEqual([...state.uncommitted].sort(), ["/repo/notes/todo.md", "/repo/src/a file.ts", "/repo/src/conflict.ts", "/repo/src/new.ts"]);
});

test("no upstream leaves ahead unknown", () => {
  assert.equal(parseStatus("# branch.head main\n", "/repo").ahead, undefined);
});
