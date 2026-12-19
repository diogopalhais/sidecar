// The prompt the "Publish to GitHub" helper sends to a session. It holds only
// the steps this folder needs: a first commit, a licence, a README, then
// `gh repo create`. Claude does the work in the session, where you can watch
// it, and asks before anything it cannot decide alone.

import type { LocalRepo } from "./types.ts";

export interface PublishChoice {
  owner: string;
  name: string;
  visibility: "private" | "public";
  description: string;
  license: "none" | "MIT" | "Apache-2.0";
}

/** GitHub keeps letters, digits, ".", "-" and "_" in a repo name and turns the rest into "-". */
export function repoName(folder: string) {
  return folder.trim().replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "project";
}

const quote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;

export function publishPrompt(c: PublishChoice, local: LocalRepo) {
  const repo = `${c.owner}/${repoName(c.name)}`;
  const steps: string[] = [];
  if (!local.git) {
    steps.push("Turn this folder into a git repo on a branch named main, with a .gitignore that keeps out dependencies, build output, logs, local settings and secrets.");
  }
  if (!local.git || (local.uncommitted ?? 0) > 0) {
    const what = local.git ? `the ${local.uncommitted} uncommitted ${local.uncommitted === 1 ? "file" : "files"}` : "the files";
    steps.push(`Look at ${what}. Commit those that belong in the repo. If any should stay out, such as secrets, personal files or large build output, ask me first.`);
  }
  steps.push(
    `Check every file that will be pushed for secrets, tokens, private keys and personal details such as email addresses and home folder paths. If you find any, stop and tell me.${c.visibility === "public" ? " The repo will be public." : ""}`,
  );
  if (c.license !== "none" && !local.hasLicense) {
    steps.push(`Add a LICENSE file with the ${c.license} licence, this year and the copyright holder's name from git config, and commit it.`);
  }
  if (c.visibility === "public" && !local.hasReadme) {
    steps.push("Add a short README.md that says what the project does and how to run it, and commit it.");
  }
  if (local.remote) {
    steps.push(`origin already points to ${local.remote}. Ask me before you change it.`);
  }
  const description = c.description.trim() ? ` --description ${quote(c.description.trim())}` : "";
  steps.push(`Create the repo and push: gh repo create ${repo} --${c.visibility} --source . --remote origin --push${description}`);
  steps.push("Check that the push worked, then give me the repo's URL.");

  return [`Publish this project to GitHub as ${repo} (${c.visibility}).`, "", ...steps.map((s, i) => `${i + 1}. ${s}`), "", "Do not change anything else."].join("\n");
}
