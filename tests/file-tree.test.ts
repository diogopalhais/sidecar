// Run: pnpm test. Checks how file paths become a folder tree.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTree, type Node } from "../src/components/file-tree/file-tree.tsx";

const names = (n: Node) => [...n.folders.values()].map((f) => f.name).sort();

test("single-folder chains merge, absolute and home paths keep their root, folders count strong files", () => {
  const tree = buildTree([
    { label: "collie/core/types.ts", strong: true },
    { label: "collie/core/watcher.ts", strong: true },
    { label: "collie/src/components/file-tree/file-tree.tsx" },
    { label: "/private/tmp/scratch/spec.md" },
    { label: "~/.claude/collie/plans/plan.md" },
    { label: "README.md", strong: true },
  ]);
  assert.deepEqual(names(tree), ["/private/tmp/scratch", "collie", "~/.claude/collie/plans"]);
  assert.deepEqual(tree.files.map((f) => f.label), ["README.md"]);
  assert.equal(tree.strong, 3);
  const collie = tree.folders.get("collie")!;
  assert.equal(collie.strong, 2);
  assert.deepEqual(names(collie), ["core", "src/components/file-tree"]);
});
