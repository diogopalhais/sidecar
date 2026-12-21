import type { FileChanges, Session } from "../core/types.ts";
import { ChainOfThought, ChainOfThoughtContent, ChainOfThoughtHeader } from "@/components/chain-of-thought/chain-of-thought";
import { useOpen } from "./Progress.tsx";
import { FileTree } from "@/components/file-tree/file-tree";

/** One line for the fold's header: "25 edited · 23 uncommitted · 2 unpushed" (commits). */
export function changesSummary(files: FileChanges) {
  const uncommitted = files.edited.filter((f) => f.uncommitted).length;
  return [
    `${files.edited.length} edited`,
    uncommitted > 0 && `${uncommitted} uncommitted`,
    files.ahead ? `${files.ahead} unpushed` : false,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Changes: the files the session changed, as a folder tree. Claude Code tracks only its Edit and
 * Write tools, so a file changed through Bash is listed while it is uncommitted.
 */
export function Changes({ session: s }: { session: Session }) {
  const [open, setOpen] = useOpen(`sidecar.fold.files.${s.key}`, false);
  const files = s.files;
  if (!files?.edited.length) return null;

  return (
    <ChainOfThought open={open} onOpenChange={setOpen} className="mt-2">
      <ChainOfThoughtHeader className="pointer-events-auto w-full">
        <span className="shrink-0">Changes</span>
        <span className="min-w-0 truncate font-mono text-[11px] text-subtle-foreground tabular-nums">{changesSummary(files)}</span>
      </ChainOfThoughtHeader>
      <ChainOfThoughtContent list={false}>
        <FileTree
          files={files.edited.map((f) => ({
            label: f.label,
            title: f.path,
            status: f.uncommitted ? "uncommitted" : f.outside ? "not in git" : "committed",
            strong: f.uncommitted,
          }))}
          strongLabel="uncommitted"
        />
        <p className="mt-1.5 text-[11px] text-subtle-foreground">Files changed by shell commands are listed until they are committed.</p>
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}
