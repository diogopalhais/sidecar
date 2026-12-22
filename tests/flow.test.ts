// Run: pnpm test. Checks the next step for work at every point on the way from a change to its merge.
import assert from "node:assert/strict";
import { test } from "node:test";
import { flowOf } from "../core/flow.ts";
import type { BranchStatus, FileChanges, PrDetail, RepoWork } from "../core/types.ts";

const work = (over: Partial<RepoWork> = {}): RepoWork => ({
  root: "/r", dir: "~/r", name: "r", own: true, branch: "feat", head: "h", edited: 2, uncommitted: 0, ahead: 0, behind: 0,
  remote: true, repo: "o/r", sha: "h", base: "main", worktree: false, ...over,
});
const files = (n: number): FileChanges => ({
  edited: [
    ...Array.from({ length: n }, (_, i) => ({ path: `/r/f${i}.ts`, label: `f${i}.ts`, uncommitted: true, outside: false, root: "/r" })),
    { path: "/other/x.ts", label: "other/x.ts", uncommitted: true, outside: false, root: "/other" },
  ],
});
const pr = (over: Partial<PrDetail> = {}): PrDetail => ({
  repo: "o/r", number: 7, url: "https://github.com/o/r/pull/7", title: "T", base: "main", head: "h", additions: 1, deletions: 1, mine: true, draft: false,
  changesRequested: false, checks: [], comments: [], commentCount: 0, verdict: { can: "yes", text: "Can merge", reasons: [], needsYou: true }, ...over,
});
const no = (text: string, ...reasons: string[]) => ({ can: "no" as const, text, reasons, needsYou: true });
const thread = { id: "t", kind: "thread" as const, author: "a", text: "x", at: 0, url: "u" };
const status = (p?: PrDetail, over: Partial<BranchStatus> = {}): BranchStatus => ({ base: "main", head: "h", ahead: 2, pr: p, ...over });
const merged = pr({ verdict: { can: "merged", text: "Merged into main", reasons: [], needsYou: false } });

/** [last stage done, next step, the menu] */
const at = (w: RepoWork, s?: BranchStatus, f?: FileChanges, main?: Parameters<typeof flowOf>[3]) => {
  const flow = flowOf(w, f, s, main);
  return [flow.stages[flow.reached], flow.next?.id, flow.more.map((a) => a.id)];
};

test("before GitHub: commit, then push, from git alone", () => {
  const u = { uncommitted: 2 };
  assert.deepEqual(at(work(u)), ["Changed", "commit", ["commit-push", "commit-pr"]]);
  assert.deepEqual(at(work({ ...u, branch: "main" })), ["Changed", "commit", ["commit-push", "commit-branch"]]);
  assert.deepEqual(at(work({ ...u, branch: undefined })), ["Changed", "commit-branch", []]); // detached HEAD
  assert.deepEqual(at(work({ ...u, remote: false, repo: undefined })), ["Changed", "commit", []]);
  assert.deepEqual(at(work({ ahead: 5, sha: undefined })), ["Committed", "push", ["push-pr"]]);
  assert.deepEqual(at(work({ ahead: 5, branch: "main" })), ["Committed", "push", []]);
  assert.deepEqual(at(work({ ahead: 1, behind: 3 })), ["Committed", "update", []]);
  assert.deepEqual(at(work({ remote: false, repo: undefined })), ["Committed", "publish", []]);
  assert.deepEqual(at(work({ sha: undefined })), ["Committed", undefined, []]);
  assert.deepEqual(at(work()), ["Pushed", undefined, []]); // GitHub offline, or not asked yet
  assert.deepEqual(at(work({ ahead: 1, repo: undefined })), ["Committed", "push", []]); // a remote that is not GitHub
});

test("on the default branch the work ends with the push, and shows its checks", () => {
  const flow = flowOf(work({ branch: "main" }), undefined, undefined, { name: "main", checks: "failed" });
  assert.deepEqual([flow.stages.length, flow.text, flow.next], [3, "Pushed to main, checks fail", undefined]);
  assert.deepEqual(at(work({ branch: "trunk", base: undefined }), undefined, undefined, { name: "trunk", checks: "none" }), ["Pushed", undefined, []]);
});

test("the pull request: create it, then fix what stops it, in order", () => {
  assert.deepEqual(at(work(), status()), ["Pushed", "create-pr", []]);
  assert.deepEqual(at(work(), status(undefined, { ahead: 0 })), ["Pushed", undefined, []]);
  assert.deepEqual(at(work(), status(undefined, { head: undefined })), ["Pushed", undefined, []]);
  const failing = { checks: [{ name: "e2e", state: "failed" as const, url: "https://x/1" }] };
  assert.deepEqual(at(work(), status(pr({ verdict: no("Conflicts"), blocked: "conflict", ...failing, comments: [thread] }))), ["PR", "update", ["fix-checks", "comments"]]);
  assert.deepEqual(at(work(), status(pr({ verdict: no("Behind"), blocked: "behind" }))), ["PR", "update", []]);
  assert.deepEqual(at(work(), status(pr({ verdict: no("Draft"), draft: true, ...failing }))), ["PR", "fix-checks", ["ready"]]);
  assert.deepEqual(at(work(), status(pr({ verdict: no("Blocked"), changesRequested: true }))), ["PR", "comments", []]);
  assert.deepEqual(at(work(), status(pr({ verdict: no("Draft"), draft: true }))), ["PR", "ready", []]);
  const waits = flowOf(work(), undefined, status(pr({ verdict: no("Cannot merge yet", "A review is required") })));
  assert.deepEqual([waits.next, waits.text], [undefined, "Cannot merge yet · A review is required"]);
});

test("merge: only when allowed and every check is done and ok, with a second click", () => {
  const flow = flowOf(work(), undefined, status(pr()));
  assert.deepEqual([flow.next?.id, flow.next?.confirm, flow.next?.label], ["merge", true, "Merge #7"]);
  assert.deepEqual(at(work(), status(pr({ checks: [{ name: "a", state: "running" }] }))), ["PR", undefined, []]);
  assert.deepEqual(at(work(), status(pr({ checks: [{ name: "a", state: "failed" }] }))), ["PR", "fix-checks", []]);
  assert.deepEqual(at(work(), status(pr({ comments: [thread] }))), ["PR", "comments", ["merge"]]);
  assert.deepEqual(at(work(), status(pr({ mine: false }))), ["PR", undefined, ["merge"]]); // someone else's PR
  // New local work comes first, and no second PR is offered.
  assert.deepEqual(at(work({ uncommitted: 1 }), status(pr())), ["Changed", "commit", ["commit-push"]]);
  assert.deepEqual(at(work({ ahead: 1 }), status(pr())), ["Committed", "push", []]);
});

test("after the merge: clean up, and new work goes on a new branch", () => {
  assert.deepEqual(at(work(), status(merged)), ["Merged", "clean-up", []]);
  // The remote branch is deleted, so its commits look unpushed.
  assert.deepEqual(at(work({ ahead: 5, sha: undefined }), status(merged, { head: undefined, ahead: 0 })), ["Merged", "clean-up", []]);
  assert.deepEqual(at(work({ uncommitted: 1 }), status(merged)), ["Changed", "commit-branch", []]);
  assert.deepEqual(at(work({ head: "h2", sha: "h2" }), status(merged, { head: "h2" })), ["Pushed", "create-pr", []]); // pushed to again
  assert.deepEqual(at(work({ head: "h2", ahead: 1 }), status(merged)), ["Committed", "push", ["push-pr"]]);
  const closed = pr({ verdict: { can: "closed", text: "Closed", reasons: [], needsYou: false } });
  assert.deepEqual(at(work(), status(closed)), ["PR", undefined, []]);
  assert.match(flowOf(work({ worktree: true }), undefined, status(merged)).next!.prompt, /ask me whether to remove this worktree/);
});

test("prompts name the folder, this repo's files only, and the rules", () => {
  const flow = flowOf(work({ uncommitted: 34 }), files(34), status());
  const commit = flow.next!.prompt;
  assert.match(commit, /^Work in ~\/r, on the branch feat\./);
  assert.match(commit, /Commit the 34 files[\s\S]*- f29\.ts\n {3}- and 4 more/);
  assert.doesNotMatch(commit, /other\/x\.ts|f30\.ts|Push the branch/);
  const all = flow.more.find((a) => a.id === "commit-pr")!.prompt;
  assert.match(all, /1\. Commit[\s\S]*2\. Push the branch[\s\S]*3\. Open a pull request on GitHub for feat into main, in o\/r/);
  for (const p of [commit, all]) assert.match(p, /Do not force-push, bypass branch protection/);
  assert.match(flowOf(work(), undefined, status(pr({ checks: [{ name: "e2e", state: "failed", url: "https://x/1" }] }))).next!.prompt, /- e2e: https:\/\/x\/1/);
  assert.match(flowOf(work(), undefined, status(pr())).next!.prompt, /I looked at commit h\./);
});
