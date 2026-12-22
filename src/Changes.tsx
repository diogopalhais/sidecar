import { count } from "./format.ts";
import type { FileChanges, Session } from "../core/types.ts";
import { ChainOfThought, ChainOfThoughtContent, ChainOfThoughtHeader } from "@/components/chain-of-thought/chain-of-thought";
import { act } from "./Actions.tsx";
import { Diff } from "./Diff.tsx";
import { useOpen } from "./Progress.tsx";
import { FileTree } from "@/components/file-tree/file-tree";

/** One line for the fold's header: "25 edited · 23 uncommitted · +236 −39 · 2 commits not pushed". */
export function changesSummary(files: FileChanges) {
  const listed = files.edited.filter((f) => !f.copy);
  const uncommitted = files.edited.filter((f) => f.uncommitted).length;
  const sum = (of: (f: (typeof listed)[number]) => number | undefined) => listed.reduce((n, f) => n + (of(f) ?? 0), 0);
  const [added, removed] = [sum((f) => f.added), sum((f) => f.removed)];
  return [
    `${listed.length + (files.more ?? 0)} edited`,
    uncommitted > 0 && `${uncommitted} uncommitted`,
    (added > 0 || removed > 0) && `+${count(added)} −${count(removed)}`,
    files.ahead ? `${files.ahead} ${files.ahead === 1 ? "commit" : "commits"} not pushed` : false,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Changes: every file the session changed, as a folder tree, with how far each one got:
 * uncommitted, not pushed, pushed, or committed when the repo has no remote. A click on its name opens the file, and one on its line counts shows the diff.
 */
export function Changes({ session: s, onError }: { session: Session; onError: (m: string) => void }) {
  const [open, setOpen] = useOpen(`ward.fold.files.${s.key}`, false);
  const files = s.files;
  if (!files) return null;

  return (
    <ChainOfThought open={open} onOpenChange={setOpen} className="mt-2">
      <ChainOfThoughtHeader className="pointer-events-auto w-full">
        <span className="shrink-0">Changes</span>
        <span className="min-w-0 truncate font-mono text-[11px] text-subtle-foreground tabular-nums">{changesSummary(files)}</span>
      </ChainOfThoughtHeader>
      <ChainOfThoughtContent list={false}>
        <FileTree
          files={files.edited.filter((f) => !f.copy).map((f) => ({
            label: f.label,
            title: f.path,
            status: f.uncommitted ? "uncommitted" : f.outside ? "not in git" : f.pushed ? "pushed" : f.unpushed ? "not pushed" : "committed",
            strong: f.uncommitted,
            lines: f.added === undefined ? undefined : ([f.added, f.removed ?? 0] as const),
          }))}
          strongLabel="uncommitted"
          detail={(path, version) => <Diff sessionKey={s.key} path={path} version={version} />}
          onOpen={async (path) => {
            const error = await act(s.key, { action: "openFile", path });
            if (error) onError(error);
          }}
        />
        {files.more && <p className="mt-1.5 text-[11px] text-subtle-foreground">and {files.more} more</p>}
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}
