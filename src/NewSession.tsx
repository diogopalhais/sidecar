// Starting a Claude Code session from Sidecar: a "+" on each project's header,
// and a list of your recent folders in the window header, for projects that
// are not on the board yet. Both open a new iTerm tab running claude there.

import { Plus, SquarePlus } from "lucide-react";
import { useEffect, useState } from "react";
import type { RecentFolder } from "../core/launch.ts";
import { note } from "./Keyboard.tsx";
import { useScrollFade } from "@/lib/scroll-fade";

const isDemo = () => new URLSearchParams(location.search).has("demo");
const home = (path: string) => path.replace(/^\/Users\/[^/]+/, "~");

/** Opens the tab. The new session shows on the board once Claude starts. */
export async function openSession(cwd: string, name: string) {
  if (isDemo()) return note(`Demo: would open a session in ${name}`);
  note(`Opening a session in ${name}…`);
  const res = await fetch("/api/new-session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cwd }),
  }).catch(() => undefined);
  if (res?.ok) note(`Opened a new iTerm tab in ${name}`);
  else note((res ? await res.text() : "") || "Could not reach the Sidecar server.");
}

/** The "+" on a project's header. */
export function NewSessionButton({ cwd, name }: { cwd: string; name: string }) {
  return (
    <button
      type="button"
      onClick={() => void openSession(cwd, name)}
      aria-label={`New session in ${name}`}
      title={`New Claude Code session in ${name}, in a new iTerm tab (n)`}
      className="grid size-6 shrink-0 place-items-center rounded-md text-subtle-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
    >
      <Plus size={14} strokeWidth={2} aria-hidden />
    </button>
  );
}

/** The header button that shows the recent folders. */
export function NewSessionHeaderButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls="new-session"
      aria-label="New session"
      title="New Claude Code session in a recent folder"
      onClick={onToggle}
      className="relative -my-1 grid size-6 shrink-0 place-items-center self-center rounded-md text-subtle-foreground transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-expanded:bg-foreground/5 aria-expanded:text-foreground"
    >
      <SquarePlus size={14} strokeWidth={2} aria-hidden />
    </button>
  );
}

function ago(ms: number) {
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${Math.max(1, min)}m ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)}h ago`;
  return `${Math.floor(min / (24 * 60))}d ago`;
}

const DEMO_FOLDERS: RecentFolder[] = [
  { path: "/Users/me/projects/site", name: "site", lastUsed: Date.now() - 4 * 60_000 },
  { path: "/Users/me/projects/notes-tool", name: "notes-tool", lastUsed: Date.now() - 3 * 3600_000 },
  { path: "/Users/me/work/an-extremely-long-repository-name-for-testing-truncation", name: "an-extremely-long-repository-name-for-testing-truncation", lastUsed: Date.now() - 2 * 86400_000 },
  { path: "/Users/me/projects/sidecar", name: "sidecar", lastUsed: Date.now() - 40 * 60_000, nearby: true },
];

function FolderList({ title, folders, now, onDone }: { title: string; folders: RecentFolder[]; now: number; onDone: () => void }) {
  if (!folders.length) return null;
  return (
    <section aria-label={title}>
      <h3 className="font-mono text-[11px] text-subtle-foreground">{title}</h3>
      <ul className="flex flex-col">
        {folders.map((f) => (
          <li key={f.path}>
            <button
              type="button"
              onClick={() => {
                void openSession(f.path, f.name);
                onDone();
              }}
              title={`New session in ${f.path}`}
              className="-mx-1.5 grid w-[calc(100%+0.75rem)] min-w-0 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-2 rounded-md px-1.5 py-1 text-left transition-[background-color] hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
            >
              <span className="min-w-0 truncate text-[12px] text-foreground">{f.name}</span>
              <span className="font-mono text-[11px] text-subtle-foreground tabular-nums">{ago(now - f.lastUsed)}</span>
              <span className="col-span-2 min-w-0 truncate font-mono text-[11px] text-subtle-foreground">{home(f.path)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Your recent Claude Code folders, newest first, then repos next to them. A click opens a session there. */
export function NewSessionPanel({ onDone, now }: { onDone: () => void; now: number }) {
  const [folders, setFolders] = useState<RecentFolder[]>();
  const scroll = useScrollFade<HTMLDivElement>();
  useEffect(() => {
    if (isDemo()) return setFolders(DEMO_FOLDERS);
    fetch("/api/recent-folders")
      .then((r) => r.json() as Promise<RecentFolder[]>)
      .then(setFolders, () => setFolders([]));
  }, []);

  return (
    <section id="new-session" aria-label="New session" className="px-4 pb-3">
      <h2 className="mb-1 text-[12px] text-muted-foreground">New session in</h2>
      {!folders ? (
        <p className="text-[12px] text-subtle-foreground">Reading your recent folders…</p>
      ) : folders.length === 0 ? (
        <p className="text-[12px] text-subtle-foreground">No folders in your Claude Code history yet.</p>
      ) : (
        <div {...scroll} className="flex max-h-[min(50vh,22rem)] flex-col gap-2 overflow-y-auto overscroll-contain">
          <FolderList title="Recent" folders={folders.filter((f) => !f.nearby)} now={now} onDone={onDone} />
          <FolderList title="Other repos nearby" folders={folders.filter((f) => f.nearby)} now={now} onDone={onDone} />
        </div>
      )}
    </section>
  );
}
