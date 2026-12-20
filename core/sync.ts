// The prompt the "Commit and push" button sends to a session. Claude does the
// work in the session, where you can watch it: it writes the commit message,
// follows the repo's own rules for branches and commits, and asks before it
// commits anything that should stay out of git.

import type { FileChanges } from "./types.ts";

const LIST = 30; // files named in the prompt; the rest are counted

/** What there is to sync: uncommitted files the session edited, and commits not pushed. */
export function toSync(files?: FileChanges) {
  const uncommitted = files?.edited.filter((f) => f.uncommitted) ?? [];
  const ahead = files?.ahead ?? 0;
  return { uncommitted, ahead, any: uncommitted.length > 0 || ahead > 0 };
}

export function syncPrompt(files: FileChanges): string | undefined {
  const { uncommitted, ahead, any } = toSync(files);
  if (!any) return undefined;
  const steps: string[] = [];
  if (uncommitted.length) {
    const named = uncommitted.slice(0, LIST).map((f) => `   - ${f.label}`);
    if (uncommitted.length > LIST) named.push(`   - and ${uncommitted.length - LIST} more`);
    steps.push(
      [
        `Commit the ${uncommitted.length === 1 ? "file" : `${uncommitted.length} files`} you changed in this session that ${uncommitted.length === 1 ? "is" : "are"} not committed yet:`,
        ...named,
        "   Commit only your own changes: leave changes made by me or by other sessions as they are. If a file should stay out of git, such as a secret or a local setting, ask me first.",
      ].join("\n"),
    );
  }
  const where = files.unpushedIn?.length ? ` in ${files.unpushedIn.join(" and ")}` : "";
  steps.push(
    `Push the branch${where} to its remote${ahead ? ` (${ahead} ${ahead === 1 ? "commit is" : "commits are"} not pushed yet)` : ""}. If it has no upstream, set one. If the push is rejected, pull with rebase first, and ask me if there are conflicts.`,
  );
  return [
    "Sync your work in this session with the remote.",
    "",
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    "",
    "Follow this repo's rules for commit messages and branches. Then tell me what you pushed and where.",
  ].join("\n");
}
