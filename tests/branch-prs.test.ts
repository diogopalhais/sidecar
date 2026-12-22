// Run: pnpm test. Checks a session branch's pull request: which one counts, if it can merge, and when Ward offers to create one.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildBranchQuery, toBranchStatuses } from "../core/branch-prs.ts";
import { sessionBranches } from "../core/branches.ts";
import { mergePrompt, prPrompt, toMerge, withoutPr } from "../core/pr.ts";

const b = { repo: "o/r", branch: "feat", sha: "h", dir: "~/r" };
const node = (extra: object = {}) => ({
  number: 1, url: "https://github.com/o/r/pull/1", title: "T", state: "OPEN", isDraft: false, baseRefName: "main", headRefOid: "h",
  mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", reviewDecision: null, headRepositoryOwner: { login: "O" },
  baseRepository: { nameWithOwner: "o/r", viewerPermission: "ADMIN" }, ...extra,
});
const checks = (...nodes: object[]) => ({ commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes } } } }] } });
const run = (name: string, status: string, conclusion?: string) => ({ __typename: "CheckRun", name, status, conclusion });
const status = (prs: object[], repo: object = {}) =>
  toBranchStatuses({ b0: { ref: { target: { oid: "h" } }, defaultBranchRef: { name: "main", compare: { aheadBy: 2 } }, pullRequests: { nodes: prs }, ...repo } }, [b])["o/r#feat"]!;
const verdict = (extra: object) => status([node(extra)]).pr!.verdict;

test("whether a PR can merge, and why not", () => {
  const cases: [object, string, string, string[], boolean][] = [
    [{}, "yes", "Can merge", [], true],
    [{ mergeStateStatus: "UNSTABLE", ...checks(run("e2e", "COMPLETED", "FAILURE")) }, "yes", "Can merge", ["1 check fails"], true],
    [{ mergeStateStatus: "DIRTY", mergeable: "CONFLICTING" }, "no", "Conflicts with main", [], true],
    [{ isDraft: true, mergeStateStatus: "BLOCKED" }, "no", "Draft", [], false],
    [{ mergeStateStatus: "BEHIND" }, "no", "Behind main: update the branch", [], true],
    [{ mergeStateStatus: "BLOCKED", reviewDecision: "REVIEW_REQUIRED", ...checks(run("a", "IN_PROGRESS")) }, "no", "Cannot merge yet", ["1 check still runs", "A review is required"], false],
    [{ mergeStateStatus: "BLOCKED" }, "no", "Blocked by the repo's rules", [], false],
    [{ mergeStateStatus: "UNKNOWN", mergeable: "UNKNOWN" }, "wait", "GitHub is checking if it can merge", [], false],
    [{ baseRepository: { nameWithOwner: "o/r", viewerPermission: "READ" } }, "no", "Ready, but you do not have permission to merge", [], false],
    [{ state: "MERGED", mergeStateStatus: "UNKNOWN" }, "merged", "Merged into main", [], false],
    [{ state: "CLOSED" }, "closed", "Closed without a merge", [], false],
  ];
  for (const [extra, can, text, reasons, needsYou] of cases) assert.deepEqual(verdict(extra), { can, text, reasons, needsYou });
});

test("the PR that counts: the open one, from this repo or its parent, never a stranger's fork", () => {
  const stranger = node({ number: 9, headRepositoryOwner: { login: "x" } });
  const old = node({ number: 2, state: "MERGED" });
  assert.equal(status([stranger, old, node({ number: 3 })]).pr?.number, 3);
  assert.equal(status([stranger, old]).pr?.number, 2);
  assert.equal(status([stranger, node({ number: 8, headRepositoryOwner: null })]).pr, undefined);
  assert.equal(status([], { parent: { pullRequests: { nodes: [node({ number: 4 })] } } }).pr?.number, 4);
  const main = { b0: { defaultBranchRef: { name: "main" } }, b1: null };
  assert.deepEqual(toBranchStatuses(main, [{ repo: "o/r", branch: "main" }, { repo: "o/gone", branch: "x" }]), {});
});

test("comments: newest first, with resolved threads and empty reviews left out", () => {
  const c = (id: string, day: number, bodyText = "hi") => ({ id, author: { login: "a" }, bodyText, createdAt: `2026-12-0${day}T00:00:00Z`, submittedAt: `2026-12-0${day}T00:00:00Z`, url: "u" });
  const pr = status([node({
    comments: { totalCount: 25, nodes: [c("c", 1)] },
    latestReviews: { nodes: [{ ...c("empty", 2, ""), state: "COMMENTED" }, { ...c("ok", 3, ""), state: "APPROVED" }] },
    reviewThreads: { nodes: [
      { id: "open", isResolved: false, path: "a.ts", line: 4, comments: { totalCount: 3, nodes: [c("t", 4)] } },
      { id: "done", isResolved: true, path: "a.ts", line: 5, comments: { totalCount: 1, nodes: [c("u", 5)] } },
    ] },
  })]).pr!;
  assert.deepEqual(pr.comments.map((x) => [x.id, x.kind, x.where, x.replies]), [["open", "thread", "a.ts:4", 2], ["ok", "approved", undefined, undefined], ["c", "comment", undefined, undefined]]);
  assert.equal(pr.commentCount, 27); // 3 listed and 24 older ones
  assert.deepEqual(pr.verdict.reasons, ["1 unresolved thread"]);
});

test("Create PR: only for a pushed branch with commits that no PR holds", () => {
  const offer = (s: ReturnType<typeof status>) => withoutPr([b], { "o/r#feat": s }).length === 1;
  assert.equal(offer(status([])), true);
  assert.equal(offer(status([node()])), false);
  assert.equal(offer(status([node({ state: "MERGED" })])), false);
  assert.equal(offer(status([node({ state: "MERGED", headRefOid: "older" })])), true); // pushed to again after the merge
  assert.equal(offer(status([], { ref: null })), false); // deleted on GitHub
  assert.equal(offer(status([], { defaultBranchRef: { name: "main", compare: { aheadBy: 0 } } })), false);
  assert.equal(withoutPr([b], {}).length, 0); // GitHub has not answered yet
  const prompt = prPrompt([b], { "o/r#feat": status([]) })!;
  assert.match(prompt, /- feat into main, in o\/r \(~\/r, 2 commits\)/);
  assert.match(prompt, /Do not merge/);
});

test("Merge: only when GitHub allows it and no check fails or still runs", () => {
  const offer = (extra: object) => toMerge([b], { "o/r#feat": status([node(extra)]) });
  assert.equal(offer({}).length, 1); // no checks at all
  assert.equal(offer(checks(run("a", "COMPLETED", "SUCCESS"), run("b", "COMPLETED", "SKIPPED"))).length, 1);
  assert.equal(offer({ mergeStateStatus: "UNSTABLE", ...checks(run("optional", "COMPLETED", "FAILURE")) }).length, 0);
  assert.equal(offer({ mergeStateStatus: "UNSTABLE", ...checks(run("a", "IN_PROGRESS")) }).length, 0);
  assert.equal(offer({ mergeStateStatus: "BLOCKED" }).length, 0);
  assert.equal(offer({ state: "MERGED" }).length, 0);
  assert.equal(mergePrompt([]), undefined);
  assert.match(mergePrompt(offer({}))!, /- #1 into main: https:\/\/github.com\/o\/r\/pull\/1 \(I looked at commit h\)/);
});

test("branch names are quoted in the query", () => {
  assert.match(buildBranchQuery([{ repo: "o/r", branch: 'a"$&b' }]), /headRefName: "a\\"\$&b"/);
});

test("a session's branches: its own folder's once pushed, another repo's only when it committed there", async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "ward-branches-")));
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, stdio: "pipe" }).toString().trim();
  const make = async (name: string, push: boolean) => {
    const dir = join(base, name);
    await mkdir(dir);
    git(dir, "init", "-q", "-b", "feat");
    await writeFile(join(dir, "a"), "a");
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", "one");
    git(dir, "remote", "add", "origin", `https://github.com/o/${name}.git`);
    if (push) git(dir, "update-ref", "refs/remotes/origin/feat", "HEAD"); // what a push leaves behind
    return dir;
  };
  const own = await make("own", true);
  const other = await make("other", true);
  const local = await make("local", false);
  const now = Date.now();
  const files = { edited: [other, local].map((d) => ({ path: join(d, "a"), label: "a", uncommitted: false, outside: false })) };
  const names = async (since: number) => (await sessionBranches(own, files, [], since, now))?.map((x) => `${x.repo}#${x.branch}`);
  assert.deepEqual(await names(now - 60_000), ["o/own#feat", "o/other#feat"]);
  assert.deepEqual(await names(now + 60_000), ["o/own#feat"]); // the other repo's commit is older than the session
  assert.equal(await sessionBranches(local, undefined, [], 0, now), undefined);
});
