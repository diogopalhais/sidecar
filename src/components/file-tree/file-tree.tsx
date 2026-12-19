// A folder tree for a list of file paths. Folders with a single subfolder are
// merged into one row ("src/components"), folders start open, and each folder
// counts the uncommitted files inside it. The tree scrolls inside its own box,
// with a fade only on an edge that has more files.

import { ChevronRight, File, Folder, FolderOpen } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface TreeFile {
  /** Path segments are split on "/". A leading "/" or "~" is kept as the first folder. */
  label: string;
  /** Full path, shown on hover. */
  title?: string;
  /** Text at the end of the row, such as "uncommitted". */
  status?: string;
  /** Counted in folders and shown in the main text colour. */
  strong?: boolean;
}

export interface Node {
  name: string;
  path: string;
  folders: Map<string, Node>;
  files: TreeFile[];
  strong: number;
}

export function buildTree(files: TreeFile[]): Node {
  const root: Node = { name: "", path: "", folders: new Map(), files: [], strong: 0 };
  for (const file of files) {
    const parts = file.label.split("/");
    if (parts[0] === "") parts.splice(0, 2, `/${parts[1] ?? ""}`); // "/private/…" keeps its slash
    const name = parts.pop()!;
    let node = root;
    if (file.strong) node.strong++;
    for (const part of parts) {
      let next = node.folders.get(part);
      if (!next) {
        next = { name: part, path: node.path ? `${node.path}/${part}` : part, folders: new Map(), files: [], strong: 0 };
        node.folders.set(part, next);
      }
      node = next;
      if (file.strong) node.strong++;
    }
    node.files.push({ ...file, label: name });
  }
  return compact(root);
}

/** Merges a folder that holds only one folder into it, so chains read as one row. */
function compact(node: Node): Node {
  for (const [key, child] of node.folders) node.folders.set(key, compact(child));
  if (node.path && node.files.length === 0 && node.folders.size === 1) {
    const only = [...node.folders.values()][0]!;
    return { ...only, name: `${node.name}/${only.name}`.replace("//", "/") };
  }
  return node;
}

export function FileTree({ files, strongLabel, className }: { files: TreeFile[]; strongLabel: string; className?: string }) {
  const tree = useMemo(() => buildTree(files), [files]);
  const box = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ top: false, bottom: false });

  function measure() {
    const el = box.current;
    if (!el) return;
    setEdges({ top: el.scrollTop > 1, bottom: el.scrollTop + el.clientHeight < el.scrollHeight - 1 });
  }
  useEffect(measure);

  const fade = `linear-gradient(to bottom, ${edges.top ? "transparent" : "black"}, black 24px, black calc(100% - 24px), ${edges.bottom ? "transparent" : "black"})`;
  return (
    <div
      ref={box}
      onScroll={measure}
      tabIndex={0}
      aria-label="Edited files"
      style={{ maskImage: fade, WebkitMaskImage: fade }}
      className={cn(
        "pointer-events-auto relative max-h-64 overflow-y-auto overscroll-contain rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className,
      )}
    >
      <Level node={tree} depth={0} strongLabel={strongLabel} />
    </div>
  );
}

function Level({ node, depth, strongLabel }: { node: Node; depth: number; strongLabel: string }) {
  const folders = [...node.folders.values()].sort((a, b) => a.name.localeCompare(b.name));
  const files = [...node.files].sort((a, b) => a.label.localeCompare(b.label));
  return (
    <ul className={cn("flex flex-col", depth > 0 && "ml-[7px] border-l border-border pl-2")}>
      {folders.map((f) => (
        <FolderRow key={f.path} node={f} depth={depth} strongLabel={strongLabel} />
      ))}
      {files.map((f) => (
        <li key={f.title ?? f.label} title={f.title} className="flex h-6 min-w-0 items-center gap-1.5 pl-[18px] text-[12px]">
          <File size={12} strokeWidth={1.75} aria-hidden className="shrink-0 text-subtle-foreground" />
          <span className={cn("min-w-0 flex-1 truncate font-mono text-[11px]", f.strong ? "text-foreground" : "text-muted-foreground")}>
            {f.label}
          </span>
          {f.status && <span className="shrink-0 pr-1 font-mono text-[11px] text-subtle-foreground">{f.status}</span>}
        </li>
      ))}
    </ul>
  );
}

function FolderRow({ node, depth, strongLabel }: { node: Node; depth: number; strongLabel: string }): ReactNode {
  const [open, setOpen] = useState(true);
  const Icon = open ? FolderOpen : Folder;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        title={node.path}
        className="flex h-6 w-full min-w-0 items-center gap-1.5 rounded-sm text-left text-[12px] text-muted-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <ChevronRight
          size={12}
          strokeWidth={2}
          aria-hidden
          className={cn("shrink-0 transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")}
        />
        <Icon size={12} strokeWidth={1.75} aria-hidden className="shrink-0 text-subtle-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{node.name}</span>
        {node.strong > 0 && (
          <span className="shrink-0 pr-1 font-mono text-[11px] text-subtle-foreground tabular-nums">
            {node.strong} {strongLabel}
          </span>
        )}
      </button>
      {open && <Level node={node} depth={depth + 1} strongLabel={strongLabel} />}
    </li>
  );
}
