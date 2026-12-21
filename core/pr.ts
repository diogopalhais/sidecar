// The prompt the "Create PR" button sends to a session. Claude opens the PR in
// the session, where you can watch: it knows what it changed and why, and
// follows the repo's own template and rules.

import type { BranchStatus, SessionBranch } from "./types.ts";

/** How the snapshot names a branch. */
export const branchKey = (b: { repo: string; branch: string }) => `${b.repo}#${b.branch}`;

type Statuses = Record<string, BranchStatus>;

/** The session's pushed branches with commits to merge and no PR that holds them. A branch pushed to again after its PR merged counts. */
export function withoutPr(branches: SessionBranch[] | undefined, statuses: Statuses) {
  return (branches ?? []).filter((b) => {
    const s = statuses[branchKey(b)];
    if (!s?.head || !s.ahead) return false;
    return !s.pr || (["merged", "closed"].includes(s.pr.verdict.can) && s.pr.head !== s.head);
  });
}

export function prPrompt(branches: SessionBranch[] | undefined, statuses: Statuses): string | undefined {
  const open = withoutPr(branches, statuses);
  if (!open.length) return undefined;
  const lines = open.map((b) => {
    const s = statuses[branchKey(b)]!;
    return `- ${b.branch} into ${s.base}, in ${b.repo} (${b.dir}, ${s.ahead} ${s.ahead === 1 ? "commit" : "commits"})`;
  });
  return [
    `Open a pull request on GitHub for ${open.length === 1 ? "this pushed branch" : "each of these pushed branches"}:`,
    "",
    ...lines,
    "",
    "Read all the commits on the branch first, so the title and description cover the whole change: what it does, why, and how you checked it. Follow this repo's pull request template and its rules. If the rules name another base branch, use that one.",
    "If you have changes that are not committed or pushed, tell me and leave them as they are. Do not merge. Then give me the link.",
  ].join("\n");
}
