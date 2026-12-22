// A folder tree for a list of file paths. Folders with a single subfolder are
// merged into one row ("src/components"), folders start open, and each folder
// counts the uncommitted files inside it. The tree scrolls inside its own box,
// with a fade only on an edge that has more files.

import { ChevronRight, File, Folder, FolderOpen } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useScrollFade } from "@/lib/scroll-fade";

export interface TreeFile {
  /** Path segments are split on "/". A leading "/" or "~" is kept as the first folder. */
  label: string;
  /** Full path, shown on hover and given to onOpen. */
  title?: string;
  /** Text at the end of the row, such as "uncommitted". */
  status?: string;
  /** Lines added and removed. They show as a button that unfolds the detail. */
  lines?: readonly [number, number];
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

interface Shared {
  strongLabel: string;
  onOpen: (path: string) => void;
  /** What unfolds under a file. `version` changes with its line counts. */
  detail: (path: string, version: string) => ReactNode;
}

export function FileTree({ files, className, ...rest }: { files: TreeFile[]; className?: string } & Shared) {
  const tree = useMemo(() => buildTree(files), [files]);
  const scroll = useScrollFade<HTMLDivElement>();
  return (
    <div
      {...scroll}
      tabIndex={0}
      aria-label="Edited files"
      className={cn(
        "pointer-events-auto relative max-h-64 overflow-y-auto has-[[data-file-detail]]:max-h-[min(70vh,36rem)] overscroll-contain rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className,
      )}
    >
      <Level node={tree} depth={0} {...rest} />
    </div>
  );
}

function Level({ node, depth, ...rest }: { node: Node; depth: number } & Shared) {
  const folders = [...node.folders.values()].sort((a, b) => a.name.localeCompare(b.name));
  const files = [...node.files].sort((a, b) => a.label.localeCompare(b.label));
  return (
    <ul className={cn("flex flex-col", depth > 0 && "ml-[7px] border-l border-border pl-2")}>
      {folders.map((f) => (
        <FolderRow key={f.path} node={f} depth={depth} {...rest} />
      ))}
      {files.map((f) => (
        <FileRow key={f.title ?? f.label} file={f} onOpen={rest.onOpen} detail={rest.detail} />
      ))}
    </ul>
  );
}

/** 1204 as 1.2k, so a large change leaves room for the file's name. The button's label has the full number. */
const brief = (n: number) => (n < 1000 ? String(n) : `${n < 9950 ? (n / 1000).toFixed(1).replace(".0", "") : Math.round(n / 1000)}k`);

function FileRow({ file: f, onOpen, detail }: { file: TreeFile } & Pick<Shared, "onOpen" | "detail">) {
  const [open, setOpen] = useState(false);
  const path = f.title ?? f.label;
  const [added, removed] = f.lines ?? [0, 0];
  return (
    <li>
      <div className="flex min-w-0 items-center gap-1 rounded-sm pr-1 pl-[18px] transition-[background-color] hover:bg-foreground/5">
        <button
          type="button"
          onClick={() => onOpen(path)}
          title={`${path}\nClick to open`}
          className="group flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded-sm text-left text-[12px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <File size={12} strokeWidth={1.75} aria-hidden className="shrink-0 text-subtle-foreground" />
          <span
            className={cn(
              "min-w-0 flex-1 truncate font-mono text-[11px] transition-[color] group-hover:text-foreground",
              f.strong ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {f.label}
          </span>
        </button>
        {f.lines && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={`Diff of ${f.label}: ${added} added, ${removed} removed`}
            title={open ? "Hide the diff" : "Show the diff"}
            onClick={() => setOpen(!open)}
            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-sm px-1 font-mono text-[11px] tabular-nums transition-[background-color] hover:bg-foreground/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          >
            <span className="text-status-working">+{brief(added)}</span>
            <span className="text-destructive">−{brief(removed)}</span>
            <ChevronRight
              size={12}
              strokeWidth={2}
              aria-hidden
              className={cn("text-subtle-foreground transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")}
            />
          </button>
        )}
        {f.status && <span className="w-[11ch] shrink-0 text-right font-mono text-[11px] text-subtle-foreground">{f.status}</span>}
      </div>
      {open && f.lines && (
        <div data-file-detail className="pl-[18px]">
          {detail(path, `${f.lines.join()} ${f.status}`)}
        </div>
      )}
    </li>
  );
}

function FolderRow({ node, depth, ...rest }: { node: Node; depth: number } & Shared): ReactNode {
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
            {node.strong} {rest.strongLabel}
          </span>
        )}
      </button>
      {open && <Level node={node} depth={depth + 1} {...rest} />}
    </li>
  );
}
