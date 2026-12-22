// The pull request of each branch a session works on: whether it can merge,
// its checks, reviews and comments, from GitHub through `gh`. Asked at once
// when a push changes a branch and when a session's turn ends, every 3 minutes
// otherwise, and more often while GitHub or a check still works.

import { graphql, message } from "./github.ts";
import { branchKey } from "./flow.ts";
import type { BranchStatus, MergeVerdict, PrCheck, PrComment, PrDetail, SessionBranch } from "./types.ts";

const EVERY_MS = 3 * 60_000;
const CHECKS_MS = 30_000; // while checks run
const MERGE_MS = 8_000; // while GitHub works out if the PR can merge: it starts when first asked
const MIN_GAP_MS = 20_000; // a focus refresh never runs closer than this
const MAX_TEXT = 600;

const PRS = `pullRequests(headRefName: $BRANCH, first: 5, orderBy: { field: CREATED_AT, direction: DESC }) { nodes {
  number url title state isDraft viewerDidAuthor baseRefName headRefOid additions deletions mergeable mergeStateStatus reviewDecision
  headRepositoryOwner { login }
  baseRepository { nameWithOwner viewerPermission }
  comments(last: 20) { totalCount nodes { id author { login } bodyText createdAt url } }
  latestReviews(first: 20) { nodes { id author { login } state bodyText submittedAt url } }
  reviewThreads(last: 50) { nodes { id isResolved path line comments(first: 1) { totalCount nodes { author { login } bodyText createdAt url } } } }
  commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
    __typename
    ... on CheckRun { name status conclusion detailsUrl }
    ... on StatusContext { context state targetUrl }
  } } } } } }
} }`;

export function buildBranchQuery(branches: { repo: string; branch: string }[]) {
  const parts = branches.map((b, i) => {
    const [owner, name] = b.repo.split("/");
    const branch = JSON.stringify(b.branch);
    const prs = PRS.replace("$BRANCH", () => branch);
    return `b${i}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) {
  ref(qualifiedName: ${JSON.stringify(`refs/heads/${b.branch}`)}) { target { oid } }
  defaultBranchRef { name compare(headRef: ${branch}) { aheadBy } }
  ${prs}
  parent { ${prs} }
}`;
  });
  return `query {\n${parts.join("\n")}\n}`;
}

export class BranchPrs {
  state: Record<string, BranchStatus> = {};
  error?: string;
  private branches: SessionBranch[] = [];
  private asked = "";
  private timer?: NodeJS.Timeout;
  private running = false;
  private again = false;
  private stopped = false;
  private lastRun = 0;

  constructor(private onChange: () => void) {}

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  /** The branches shown. A new one, or a push to one, is checked at once. */
  setBranches(branches: SessionBranch[]) {
    const next = [...new Map(branches.map((b) => [`${branchKey(b)}@${b.sha}`, b])).entries()].sort(([a], [b]) => (a < b ? -1 : 1));
    const asked = next.map(([key]) => key).join("\n");
    if (asked === this.asked) return;
    this.asked = asked;
    this.branches = [...new Map(next.map(([, b]) => [branchKey(b), b])).values()];
    void this.refresh();
  }

  async refresh(soft = false): Promise<void> {
    if (this.stopped || (soft && Date.now() - this.lastRun < MIN_GAP_MS)) return;
    if (this.running) {
      this.again = true; // the answer on its way may be too old
      return;
    }
    clearTimeout(this.timer);
    const branches = this.branches;
    if (!branches.length) {
      this.state = {};
      this.error = undefined;
      return this.onChange();
    }
    this.running = true;
    this.lastRun = Date.now();
    try {
      this.state = toBranchStatuses(await graphql(buildBranchQuery(branches)), branches);
      this.error = undefined;
    } catch (error) {
      this.error = message(error);
    }
    this.running = false;
    this.onChange();
    if (this.again) {
      this.again = false;
      return this.refresh();
    }
    if (!this.stopped) this.timer = setTimeout(() => void this.refresh(), this.error ? EVERY_MS : nextCheck(this.state));
  }
}

function nextCheck(state: Record<string, BranchStatus>) {
  const prs = Object.values(state).flatMap((b) => (b.pr && !["merged", "closed"].includes(b.pr.verdict.can) ? [b.pr] : []));
  if (prs.some((p) => p.verdict.can === "wait")) return MERGE_MS;
  if (prs.some((p) => p.checks.some((c) => c.state === "running"))) return CHECKS_MS;
  return EVERY_MS;
}

/** Each branch's state. The default branch, and a repo GitHub cannot find, are left out. */
export function toBranchStatuses(data: any, branches: { repo: string; branch: string }[]): Record<string, BranchStatus> {
  const out: Record<string, BranchStatus> = {};
  branches.forEach((b, i) => {
    const repo = data?.[`b${i}`];
    const base = repo?.defaultBranchRef?.name;
    if (!base || base === b.branch) return;
    // Someone's fork can have a branch of the same name: only PRs from this repo count.
    const owner = b.repo.split("/")[0]!.toLowerCase();
    const prs = [...(repo.pullRequests?.nodes ?? []), ...(repo.parent?.pullRequests?.nodes ?? [])].filter(
      (n: any) => n?.url && n.headRepositoryOwner?.login?.toLowerCase() === owner,
    );
    const pr = prs.find((n: any) => n.state === "OPEN") ?? prs[0];
    out[branchKey(b)] = {
      base,
      head: repo.ref?.target?.oid,
      ahead: Number(repo.defaultBranchRef.compare?.aheadBy) || 0,
      pr: pr && toDetail(pr),
    };
  });
  return out;
}

function toDetail(n: any): PrDetail {
  const checks = toChecks(n.commits?.nodes?.[0]?.commit?.statusCheckRollup?.contexts?.nodes ?? []);
  const { comments, more } = toComments(n);
  return {
    repo: String(n.baseRepository?.nameWithOwner ?? ""),
    number: Number(n.number),
    url: String(n.url),
    title: String(n.title),
    base: String(n.baseRefName),
    head: String(n.headRefOid),
    additions: Number(n.additions) || 0,
    deletions: Number(n.deletions) || 0,
    verdict: mergeVerdict(n, checks, comments.filter((c) => c.kind === "thread").length),
    mine: n.viewerDidAuthor !== false,
    draft: !!n.isDraft,
    blocked: n.mergeable === "CONFLICTING" || n.mergeStateStatus === "DIRTY" ? "conflict" : n.mergeStateStatus === "BEHIND" ? "behind" : undefined,
    changesRequested: n.reviewDecision === "CHANGES_REQUESTED",
    checks,
    comments,
    commentCount: comments.length + more,
  };
}

/** Whether the PR can merge now. GitHub's mergeStateStatus decides, and the reasons say what stands in the way. */
export function mergeVerdict(n: any, checks: PrCheck[], unresolved: number): MergeVerdict {
  if (n.state === "MERGED") return { can: "merged", text: `Merged into ${n.baseRefName}`, reasons: [], needsYou: false };
  if (n.state === "CLOSED") return { can: "closed", text: "Closed without a merge", reasons: [], needsYou: false };

  const failed = checks.filter((c) => c.state === "failed").length;
  const running = checks.filter((c) => c.state === "running").length;
  const reasons = [
    failed > 0 && `${failed} ${failed === 1 ? "check fails" : "checks fail"}`,
    running > 0 && `${running} ${running === 1 ? "check still runs" : "checks still run"}`,
    n.reviewDecision === "CHANGES_REQUESTED" && "Changes are requested",
    n.reviewDecision === "REVIEW_REQUIRED" && "A review is required",
    unresolved > 0 && `${unresolved} unresolved ${unresolved === 1 ? "thread" : "threads"}`,
  ].filter((r): r is string => !!r);
  const toFix = failed > 0 || n.reviewDecision === "CHANGES_REQUESTED" || unresolved > 0;
  const no = (text: string, needsYou: boolean): MergeVerdict => ({ can: "no", text, reasons, needsYou });

  if (n.mergeable === "CONFLICTING" || n.mergeStateStatus === "DIRTY") return no(`Conflicts with ${n.baseRefName}`, true);
  if (n.isDraft) return no("Draft", toFix);
  if (n.mergeStateStatus === "BEHIND") return no(`Behind ${n.baseRefName}: update the branch`, true);
  if (n.mergeStateStatus === "BLOCKED") {
    return no(reasons.length ? "Cannot merge yet" : "Blocked by the repo's rules", toFix);
  }
  if (n.mergeable === "UNKNOWN" || !n.mergeStateStatus || n.mergeStateStatus === "UNKNOWN") {
    return { can: "wait", text: "GitHub is checking if it can merge", reasons, needsYou: toFix };
  }
  if (!["WRITE", "MAINTAIN", "ADMIN"].includes(n.baseRepository?.viewerPermission)) {
    return no("Ready, but you do not have permission to merge", false);
  }
  return { can: "yes", text: "Can merge", reasons, needsYou: true };
}

const ORDER = { failed: 0, running: 1, passed: 2, skipped: 3 } as const;

function toChecks(nodes: any[]): PrCheck[] {
  const checks = nodes.filter(Boolean).map((c): PrCheck => {
    if (c.__typename === "StatusContext") {
      const state = c.state === "SUCCESS" ? "passed" : c.state === "FAILURE" || c.state === "ERROR" ? "failed" : "running";
      return { name: String(c.context), state, url: c.targetUrl || undefined };
    }
    const state =
      c.status !== "COMPLETED" ? "running"
      : c.conclusion === "SUCCESS" ? "passed"
      : c.conclusion === "SKIPPED" || c.conclusion === "NEUTRAL" ? "skipped"
      : "failed";
    return { name: String(c.name), state, url: c.detailsUrl || undefined };
  });
  return checks.sort((a, b) => ORDER[a.state] - ORDER[b.state]);
}

const REVIEWS: Record<string, PrComment["kind"]> = { APPROVED: "approved", CHANGES_REQUESTED: "changes" };

function toComments(n: any): { comments: PrComment[]; more: number } {
  const text = (body: unknown) => {
    const s = String(body ?? "").trim();
    return s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s;
  };
  const by = (c: any) => c.author?.login ?? "ghost";
  const conversation = (n.comments?.nodes ?? []).filter(Boolean);
  const comments: PrComment[] = [
    ...conversation.map((c: any) => ({ id: c.id, kind: "comment", author: by(c), text: text(c.bodyText), at: Date.parse(c.createdAt), url: c.url })),
    ...(n.latestReviews?.nodes ?? [])
      // A review that only holds line comments has no text: its threads show instead.
      .filter((r: any) => r && r.state !== "PENDING" && r.state !== "DISMISSED" && (REVIEWS[r.state] || r.bodyText?.trim()))
      .map((r: any) => ({ id: r.id, kind: REVIEWS[r.state] ?? "review", author: by(r), text: text(r.bodyText), at: Date.parse(r.submittedAt), url: r.url })),
    ...(n.reviewThreads?.nodes ?? []).flatMap((t: any) => {
      const first = t?.comments?.nodes?.[0];
      if (!first || t.isResolved) return [];
      return [{
        id: t.id, kind: "thread" as const, author: by(first), text: text(first.bodyText), at: Date.parse(first.createdAt), url: first.url,
        where: t.line ? `${t.path}:${t.line}` : t.path, replies: (t.comments.totalCount ?? 1) - 1 || undefined,
      }];
    }),
  ];
  comments.sort((a, b) => b.at - a.at);
  return { comments, more: Math.max(0, (n.comments?.totalCount ?? 0) - conversation.length) };
}
