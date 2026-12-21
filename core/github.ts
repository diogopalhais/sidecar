// Pull requests and CI for the projects Ward shows, from GitHub through
// `gh`: in each project's repo, the PRs where your review is requested, your
// own open PRs with their review and check state, and the checks on the
// default branch. One GraphQL query every 3 minutes, when the set of repos
// changes, and on request when the window gains focus.

import { execFile } from "node:child_process";
import type { PullRequest, PullRequests, RepoInfo } from "./types.ts";

const EVERY_MS = 3 * 60_000;
const MIN_GAP_MS = 20_000; // a focus refresh never runs closer than this

const PR_FIELDS = `number title url isDraft updatedAt headRefName reviewDecision mergeable
  repository { nameWithOwner } author { login }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }`;

/** One query for all repos: two PR searches, and each repo's default branch. */
export function buildQuery(repos: string[]) {
  const scope = repos.map((r) => `repo:${r}`).join(" ");
  const branches = repos
    .map((r, i) => {
      const [owner, name] = r.split("/");
      return `r${i}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) {
    nameWithOwner url isPrivate description stargazerCount pushedAt homepageUrl
    issues(states: OPEN) { totalCount }
    licenseInfo { spdxId }
    defaultBranchRef { name target { ... on Commit { statusCheckRollup { state } } } }
  }`;
    })
    .join("\n  ");
  return `query {
  review: search(query: ${JSON.stringify(`is:pr is:open archived:false review-requested:@me ${scope}`)}, type: ISSUE, first: 30) {
    nodes { ... on PullRequest { ${PR_FIELDS} } }
  }
  mine: search(query: ${JSON.stringify(`is:pr is:open archived:false author:@me ${scope}`)}, type: ISSUE, first: 50) {
    nodes { ... on PullRequest { ${PR_FIELDS} } }
  }
  ${branches}
}`;
}

const CHECKS: Record<string, PullRequest["checks"]> = {
  SUCCESS: "passed",
  FAILURE: "failed",
  ERROR: "failed",
  PENDING: "running",
  EXPECTED: "running",
};
const REVIEW: Record<string, PullRequest["review"]> = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes",
  REVIEW_REQUIRED: "required",
};

export class GitHub {
  state: PullRequests = { items: [], branches: {} };
  private repos: string[] = [];
  private timer?: NodeJS.Timeout;
  private running = false;
  private lastRun = 0;

  constructor(private onChange: () => void) {}

  start() {
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), EVERY_MS);
  }

  stop() {
    clearInterval(this.timer);
  }

  /** The repos of the projects shown. A new set is checked at once. */
  setRepos(repos: string[]) {
    const next = [...new Set(repos)].sort();
    if (next.join() === this.repos.join()) return;
    this.repos = next;
    void this.refresh();
  }

  async refresh(soft = false) {
    if (this.running || (soft && Date.now() - this.lastRun < MIN_GAP_MS)) return;
    if (!this.repos.length) {
      this.state = { items: [], branches: {} };
      return this.onChange();
    }
    this.running = true;
    this.lastRun = Date.now();
    try {
      const repos = this.repos;
      const answer = JSON.parse(await gh(["api", "graphql", "-f", `query=${buildQuery(repos)}`]));
      if (!answer.data) throw new Error(answer.errors?.[0]?.message ?? "GitHub did not answer.");
      this.state = {
        items: toPullRequests(answer.data),
        branches: toBranches(answer.data, repos),
        repos: toRepos(answer.data, repos),
        checkedAt: Date.now(),
      };
    } catch (error) {
      this.state = { ...this.state, error: message(error), checkedAt: Date.now() };
    } finally {
      this.running = false;
      this.onChange();
    }
  }
}

/** The GraphQL answer as a list: review requests first, then your own PRs. */
export function toPullRequests(data: any): PullRequest[] {
  const nodes = (x: any) => (Array.isArray(x?.nodes) ? x.nodes.filter((n: any) => n?.url) : []);
  return [...nodes(data?.review).map(review), ...nodes(data?.mine).map(mine)];
}

/** Each repo's default branch and its checks. A repo GitHub cannot find is left out. */
export function toBranches(data: any, repos: string[]): PullRequests["branches"] {
  const out: PullRequests["branches"] = {};
  repos.forEach((repo, i) => {
    const ref = data?.[`r${i}`]?.defaultBranchRef;
    if (ref?.name) out[repo] = { name: ref.name, checks: CHECKS[ref.target?.statusCheckRollup?.state] ?? "none" };
  });
  return out;
}

/** Each repo's details. A repo GitHub cannot find is left out. */
export function toRepos(data: any, repos: string[]): Record<string, RepoInfo> {
  const out: Record<string, RepoInfo> = {};
  repos.forEach((repo, i) => {
    const r = data?.[`r${i}`];
    if (!r?.url) return;
    const license = r.licenseInfo?.spdxId;
    out[repo] = {
      url: String(r.url),
      private: !!r.isPrivate,
      description: r.description || undefined,
      stars: Number(r.stargazerCount) || 0,
      issues: Number(r.issues?.totalCount) || 0,
      pushedAt: r.pushedAt ? Date.parse(r.pushedAt) : undefined,
      license: license && license !== "NOASSERTION" ? license : undefined,
      homepage: r.homepageUrl || undefined,
    };
  });
  return out;
}

function review(n: any): PullRequest {
  return { ...common(n), role: "review", author: n.author?.login, needsYou: true, why: "review requested" };
}

function mine(n: any): PullRequest {
  const checks = CHECKS[n.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state] ?? "none";
  const reviewState = REVIEW[n.reviewDecision] ?? "none";
  const conflict = n.mergeable === "CONFLICTING";
  const why = n.isDraft
    ? checks === "failed" ? "checks failing" : undefined
    : conflict ? "merge conflict"
    : checks === "failed" ? "checks failing"
    : reviewState === "changes" ? "changes requested"
    : reviewState === "approved" && checks !== "running" ? "ready to merge"
    : undefined;
  return { ...common(n), role: "mine", branch: n.headRefName, checks, review: reviewState, conflict, needsYou: !!why, why };
}

function common(n: any) {
  return {
    url: String(n.url),
    repo: String(n.repository?.nameWithOwner ?? ""),
    number: Number(n.number),
    title: String(n.title),
    draft: !!n.isDraft,
    updatedAt: Date.parse(n.updatedAt),
  };
}

/** Runs a GraphQL query. gh fails when any part of the answer has an error, such as one deleted branch: the rest still counts. */
export async function graphql(query: string): Promise<any> {
  const out = await new Promise<string>((resolve, reject) =>
    execFile("gh", ["api", "graphql", "-f", `query=${query}`], { timeout: 30_000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) =>
      error && !stdout.trim().startsWith("{") ? reject(new Error(stderr.trim() || error.message)) : resolve(stdout),
    ),
  );
  const answer = JSON.parse(out);
  if (!answer.data) throw new Error(answer.errors?.[0]?.message ?? answer.message ?? "GitHub did not answer.");
  return answer.data;
}

function gh(args: string[]): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile("gh", args, { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) =>
      error ? reject(new Error(stderr.trim() || error.message)) : resolve(stdout),
    ),
  );
}

export function message(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  if (/ENOENT/.test(text)) return "The gh command is not installed.";
  if (/auth|login|401/i.test(text)) return "gh is not logged in. Run gh auth login.";
  return text.split("\n")[0] ?? "GitHub did not answer.";
}
