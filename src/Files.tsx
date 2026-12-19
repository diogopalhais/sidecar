import type { FileChanges, Session } from "../core/types.ts";
import { ChainOfThought, ChainOfThoughtContent, ChainOfThoughtHeader } from "@/components/chain-of-thought/chain-of-thought";
import { cn } from "@/lib/utils";
import { act } from "./Actions.tsx";
import { useOpen } from "./Progress.tsx";
import { FileTree } from "@/components/file-tree/file-tree";
import { useState } from "react";

/** One line for the fold's header: "25 edited · 23 uncommitted · 2 unpushed" (commits). */
export function filesSummary(files: FileChanges) {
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
 * Files the session edited with its Edit and Write tools, as a folder tree.
 * Files changed through Bash are not listed: Claude Code does not track them.
 */
export function Files({ session: s, canAct, onError }: { session: Session; canAct: boolean; onError: (m: string) => void }) {
  const [open, setOpen] = useOpen(`sidecar.fold.files.${s.key}`, false);
  const [sending, setSending] = useState(false);
  const files = s.files;
  if (!files?.edited.length) return null;
  const uncommitted = files.edited.filter((f) => f.uncommitted).length;

  async function commit() {
    setSending(true);
    const error = await act(s.key, { action: "reply", text: "Commit the uncommitted changes you made in this session." });
    setSending(false);
    if (error) onError(error);
  }

  return (
    <ChainOfThought open={open} onOpenChange={setOpen} className="mt-2">
      <ChainOfThoughtHeader className="pointer-events-auto w-full">
        <span className="shrink-0">Files</span>
        <span className="min-w-0 truncate font-mono text-[11px] text-subtle-foreground tabular-nums">{filesSummary(files)}</span>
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
        {canAct && s.state === "idle" && uncommitted > 0 && (
          <div className="mt-2">
            <button
              type="button"
              disabled={sending}
              onClick={commit}
              title="Replies to the session: Commit the uncommitted changes you made in this session."
              className="pointer-events-auto relative inline-flex h-6 items-center rounded-md border border-border px-2 text-[12px] text-muted-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:text-subtle-foreground"
            >
              {sending ? "Sending…" : `Ask Claude to commit ${uncommitted} ${uncommitted === 1 ? "file" : "files"}`}
            </button>
          </div>
        )}
        <p className="mt-1.5 text-[11px] text-subtle-foreground">Edits made through shell commands are not listed.</p>
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}
