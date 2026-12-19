// Run: pnpm test. Checks when an open PR needs you.
import assert from "node:assert/strict";
import { test } from "node:test";
import { toPullRequests } from "../core/github.ts";

const pr = (n: number, extra: object) => ({
  url: `https://github.com/o/r/pull/${n}`, number: n, title: `PR ${n}`, isDraft: false, updatedAt: "2026-12-18T10:00:00Z",
  repository: { nameWithOwner: "o/r" }, headRefName: `b${n}`, reviewDecision: "REVIEW_REQUIRED", mergeable: "MERGEABLE",
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] }, ...extra,
});
const rollup = (state: string | null) => ({ commits: { nodes: [{ commit: { statusCheckRollup: state && { state } } }] } });

test("your PRs need you when they fail, conflict, get changes requested or can merge", () => {
  const items = toPullRequests({
    review: { nodes: [{ ...pr(1, {}), author: { login: "a" } }, {}] },
    mine: {
      nodes: [
        pr(2, rollup("FAILURE")),
        pr(3, { mergeable: "CONFLICTING" }),
        pr(4, { reviewDecision: "CHANGES_REQUESTED" }),
        pr(5, { reviewDecision: "APPROVED" }),
        pr(6, { reviewDecision: "APPROVED", ...rollup("PENDING") }),
        pr(7, {}),
        pr(8, { isDraft: true, mergeable: "CONFLICTING" }),
      ],
    },
  });
  assert.deepEqual(
    items.map((p) => [p.number, p.role, p.why ?? null]),
    [
      [1, "review", "review requested"],
      [2, "mine", "checks failing"],
      [3, "mine", "merge conflict"],
      [4, "mine", "changes requested"],
      [5, "mine", "ready to merge"],
      [6, "mine", null],
      [7, "mine", null],
      [8, "mine", null],
    ],
  );
  assert.equal(items.find((p) => p.number === 6)?.checks, "running");
});

test("each repo's default branch and its checks; the remote URL gives the repo", async () => {
  const { toBranches, buildQuery } = await import("../core/github.ts");
  const { parseGithubRemote } = await import("../core/watcher.ts");
  const data = { r0: { defaultBranchRef: { name: "main", target: { statusCheckRollup: { state: "FAILURE" } } } }, r1: null };
  assert.deepEqual(toBranches(data, ["o/a", "o/gone"]), { "o/a": { name: "main", checks: "failed" } });
  assert.match(buildQuery(["o/a", "o/b"]), /author:@me repo:o\/a repo:o\/b/);
  assert.deepEqual(
    ["git@github.com:o/r.git", "https://github.com/o/r", "ssh://git@github.com/o/r.git", "https://gitlab.com/o/r"].map(parseGithubRemote),
    ["o/r", "o/r", "o/r", undefined],
  );
});

test("front matter: plain, quoted and folded values", async () => {
  const { frontMatter } = await import("../core/setup.ts");
  const fm = frontMatter('---\nname: dp-taste\ndescription: >\n  Rules for\n  interfaces.\nargument-hint: "[review <path>]"\n---\n# Taste');
  assert.deepEqual(fm, { name: "dp-taste", description: "Rules for interfaces.", "argument-hint": "[review <path>]" });
});
