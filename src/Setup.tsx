import { Brain, ChevronDown, ChevronRight, FileText, Keyboard, Plug, Search, Settings2, ShieldCheck, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { EditorChoice } from "../core/editor.ts";
import type { SetupFile, SetupGroup, Skill } from "../core/setup.ts";
import { cn } from "@/lib/utils";
import { count, tokens } from "./format.ts";

export interface SetupData {
  groups: SetupGroup[];
  skills: Skill[];
  editor: { current: string; options: EditorChoice[] };
  usage: { scanning: boolean; scannedAt?: number; days: number };
}

/** Setup files and skills, fetched now and every minute (more often while a usage scan runs). */
export function useSetup(demo: boolean) {
  const [data, setData] = useState<SetupData>();
  useEffect(() => {
    if (demo) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      const next = await fetch("/api/setup")
        .then((r) => (r.ok ? (r.json() as Promise<SetupData>) : undefined))
        .catch(() => undefined);
      if (stop) return;
      if (next) setData(next);
      timer = setTimeout(load, next?.usage.scanning ? 3000 : 60_000);
    };
    void load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [demo]);
  return data;
}

async function openFile(id: string, onError: (m: string) => void) {
  const res = await fetch(`/api/open?id=${encodeURIComponent(id)}`, { method: "POST" }).catch(() => undefined);
  if (!res?.ok) onError((res ? await res.text() : "") || "Could not reach the Sidecar server.");
}

function useError() {
  const [error, setError] = useState<string>();
  const fail = (m: string) => {
    setError(m);
    setTimeout(() => setError(undefined), 5000);
  };
  return [error, fail] as const;
}

/** "5m ago", "3h ago", "12d ago": one unit is enough for when something last happened. */
function ago(ms: number) {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)}h ago`;
  return `${Math.floor(min / (24 * 60))}d ago`;
}

const ICON: Record<SetupFile["kind"], LucideIcon> = {
  instructions: FileText,
  settings: Settings2,
  mcp: Plug,
  memory: Brain,
  keys: Keyboard,
  policy: ShieldCheck,
};

/** The files that shape every run, user-wide first, then each project's. Each one opens in your editor. */
export function Setup({ data, now }: { data?: SetupData; now: number }) {
  const [error, fail] = useError();
  if (!data) return <p className="pl-1 text-[12px] text-subtle-foreground">Reading your setup…</p>;
  return (
    <div className="flex flex-col gap-3 pl-1">
      <EditorPicker editor={data.editor} onError={fail} />
      {data.groups.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h3 className="flex min-w-0 items-baseline gap-2 text-[12px]">
            <span className="shrink-0 font-medium text-foreground">{g.title}</span>
            <span className="min-w-0 truncate font-mono text-[11px] text-subtle-foreground">{g.hint}</span>
          </h3>
          {g.files.length ? (
            <ul className="mt-1 flex flex-col">
              {g.files.map((f) => {
                const Icon = ICON[f.kind];
                return (
                  <li key={f.id + f.label}>
                    <button
                      type="button"
                      onClick={() => openFile(f.id, fail)}
                      title={`Open ${f.label} in your editor`}
                      className="-mx-1.5 grid w-[calc(100%+0.75rem)] min-w-0 grid-cols-[14px_minmax(0,1fr)_auto] items-center gap-x-2 rounded-md px-1.5 py-1 text-left transition-[background-color] hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                    >
                      <Icon size={14} strokeWidth={1.75} aria-hidden className="text-subtle-foreground" />
                      <span className="min-w-0 truncate font-mono text-[11px] text-foreground">{f.label}</span>
                      <span className="font-mono text-[11px] text-subtle-foreground tabular-nums">{ago(now - f.modifiedAt)}</span>
                      {f.facts.length > 0 && (
                        <span className="col-start-2 col-end-4 truncate text-[12px] text-muted-foreground">{f.facts.join(" · ")}</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-1 text-[12px] text-subtle-foreground">No project CLAUDE.md, settings or memory: only your own setup applies here.</p>
          )}
        </section>
      ))}
      {error && (
        <p role="status" className="text-[12px] text-status-waiting-foreground">
          {error}
        </p>
      )}
    </div>
  );
}

/** Which app opens the files listed here and in Skills. Saved in Sidecar's settings. */
function EditorPicker({ editor, onError }: { editor: SetupData["editor"]; onError: (m: string) => void }) {
  const [picked, setPicked] = useState<string>();
  const value = picked ?? editor.current;
  const pick = async (id: string) => {
    setPicked(id);
    const res = await fetch(`/api/editor?id=${encodeURIComponent(id)}`, { method: "POST" }).catch(() => undefined);
    if (!res?.ok) {
      setPicked(undefined);
      onError((res ? await res.text() : "") || "Could not reach the Sidecar server.");
    }
  };
  return (
    <label className="flex min-w-0 items-center gap-2 text-[12px]">
      <span className="shrink-0 text-muted-foreground">Open files in</span>
      <span className="relative min-w-0">
        <select
          value={value}
          onChange={(e) => void pick(e.target.value)}
          className="h-7 w-full min-w-0 appearance-none truncate rounded-md border border-border bg-background py-0 pr-7 pl-2 text-[12px] text-foreground transition-[border-color] hover:border-foreground/30 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
        >
          {editor.options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
        <ChevronDown size={14} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-subtle-foreground" />
      </span>
    </label>
  );
}

const SOURCE: Record<Skill["source"], string> = {
  personal: "Yours",
  project: "Project",
  "claude.ai": "claude.ai",
  command: "Commands",
  other: "No file",
};
const TAG: Record<Skill["source"], string> = { personal: "", project: "project", "claude.ai": "claude.ai", command: "command", other: "no file" };
const FILTERS = ["all", "personal", "project", "claude.ai", "command", "other"] as const;
type Filter = (typeof FILTERS)[number];

const runs = (s: Skill) => (s.usage ? s.usage.invoked + s.usage.typed : 0);

/** Skills used in the last 30 days, newest use first; the rest fold into one group. Filters by source, search on demand. */
export function Skills({ data, now }: { data?: SetupData; now: number }) {
  const [error, fail] = useError();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [showUnused, setShowUnused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (searching) input.current?.focus();
  }, [searching]);

  const all = data?.skills ?? [];
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = all.filter(
      (s) =>
        (filter === "all" || s.source === filter) &&
        (!q || s.name.toLowerCase().includes(q) || s.description?.toLowerCase().includes(q) || s.project?.toLowerCase().includes(q)),
    );
    return filter === "all" ? unique(matches) : matches.map((s) => ({ skill: s, copies: [s] }));
  }, [all, filter, query]);
  if (!data) return <p className="pl-1 text-[12px] text-subtle-foreground">Reading your skills…</p>;

  const used = shown.filter((r) => r.skill.usage).sort((a, b) => (b.skill.usage?.last ?? 0) - (a.skill.usage?.last ?? 0));
  const unused = shown.filter((r) => !r.skill.usage).sort((a, b) => a.skill.name.localeCompare(b.skill.name));
  const counts = (f: Filter) => (f === "all" ? unique(all).length : all.filter((s) => s.source === f).length);

  return (
    <div className="pl-1">
      <div className="sticky top-0 z-10 bg-background pb-2">
        <div className="flex items-center gap-1">
          <div role="group" aria-label="Show skills from" className="flex min-w-0 flex-1 flex-wrap gap-1">
            {FILTERS.filter((f) => counts(f) > 0).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  "inline-flex h-6 items-center gap-1 rounded-md px-2 text-[12px] transition-[background-color,color] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                  filter === f ? "bg-foreground/[0.08] text-foreground" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
                )}
              >
                {f === "all" ? "All" : SOURCE[f]}
                <span className="font-mono text-[11px] text-subtle-foreground tabular-nums">{counts(f)}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label={searching ? "Close the search" : "Search skills"}
            aria-pressed={searching}
            onClick={() => {
              setSearching(!searching);
              if (searching) setQuery("");
            }}
            className={cn(
              "grid size-6 shrink-0 place-items-center self-start rounded-md transition-[background-color,color] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
              searching ? "bg-foreground/[0.08] text-foreground" : "text-subtle-foreground hover:bg-foreground/5 hover:text-foreground",
            )}
          >
            <Search size={13} strokeWidth={2} aria-hidden />
          </button>
        </div>
        {searching && (
          <input
            ref={input}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
                setSearching(false);
              }
            }}
            aria-label="Search skills"
            placeholder="Name, description or project"
            className="mt-1.5 h-7 w-full rounded-md border border-border bg-transparent px-2 text-[12px] placeholder:text-subtle-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
          />
        )}
      </div>

      {error && (
        <p role="status" className="mb-2 text-[12px] text-status-waiting-foreground">
          {error}
        </p>
      )}

      {shown.length === 0 && <p className="text-[12px] text-subtle-foreground">No skill matches.</p>}

      {used.length > 0 && (
        <section aria-label="Used in the last 30 days">
          <h3 className="mb-0.5 font-mono text-[11px] text-subtle-foreground">
            Used in {data.usage.days} days · {used.length}
            {data.usage.scanning && " · reading transcripts…"}
          </h3>
          <ul className="flex flex-col">
            {used.map((r) => (
              <li key={`${r.skill.source}-${r.skill.project ?? ""}-${r.skill.name}`}>
                <SkillRow row={r} filter={filter} now={now} onError={fail} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {unused.length > 0 && (
        <section aria-label="Not used in the last 30 days" className={cn(used.length > 0 && "mt-2")}>
          <button
            type="button"
            aria-expanded={showUnused || !!query}
            onClick={() => setShowUnused(!showUnused)}
            className="-mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-1 rounded-md px-1.5 py-0.5 text-left font-mono text-[11px] text-subtle-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
          >
            <ChevronRight
              size={12}
              strokeWidth={2}
              aria-hidden
              className={cn("shrink-0 transition-transform duration-150 motion-reduce:transition-none", (showUnused || query) && "rotate-90")}
            />
            Not used in {data.usage.days} days · {unused.length}
          </button>
          {(showUnused || !!query) && (
            <ul className="flex flex-col">
              {unused.map((r) => (
                <li key={`${r.skill.source}-${r.skill.project ?? ""}-${r.skill.name}`}>
                  <SkillRow row={r} filter={filter} now={now} onError={fail} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

interface Row {
  skill: Skill; // the copy a click opens
  copies: Skill[]; // every copy with this name: yours, a project's, a command
}

const PRIORITY: Skill["source"][] = ["personal", "project", "claude.ai", "command", "other"];

/** One row per name: a skill installed in more than one place is one skill to you, and usage is counted by name. */
function unique(skills: Skill[]): Row[] {
  const byName = new Map<string, Skill[]>();
  for (const s of skills) byName.set(s.name, [...(byName.get(s.name) ?? []), s]);
  return [...byName.values()].map((copies) => {
    const sorted = [...copies].sort((a, b) => PRIORITY.indexOf(a.source) - PRIORITY.indexOf(b.source));
    return { skill: sorted[0]!, copies: sorted };
  });
}

const where = (s: Skill) => (s.project ? `${s.project} (project)` : SOURCE[s.source]);

/** Everything known about a skill, for its hover text. */
function details({ skill: s, copies }: Row) {
  const u = s.usage;
  return [
    `/${s.name}${s.hint ? ` ${s.hint}` : ""}`,
    copies.length > 1 ? `Installed in ${copies.length} places: ${copies.map(where).join(", ")}. A click opens the first.` : where(s),
    s.description,
    u &&
      [
        u.invoked && `Claude ran it ${count(u.invoked)}×`,
        u.typed && `you typed it ${count(u.typed)}×`,
        u.replies && `${count(u.replies)} replies made with it`,
        u.tokens && `${tokens(u.tokens)} output tokens`,
        `on ${u.activeDays} ${u.activeDays === 1 ? "day" : "days"}`,
        u.projects.length && `in ${u.projects.join(", ")}`,
      ]
        .filter(Boolean)
        .join(" · "),
    s.id ? "Click to open the file in your editor" : "No file for this skill on this Mac: it is built in, comes from a plugin, or was removed",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function SkillRow({ row, filter, now, onError }: { row: Row; filter: Filter; now: number; onError: (m: string) => void }) {
  const s = row.skill;
  const u = s.usage;
  const n = runs(s);
  // Only what the filter does not already say: "project" under All, nothing under Project.
  const tag = row.copies.length > 1 ? `${row.copies.length} copies` : filter === "all" && s.source !== "personal" ? TAG[s.source] : "";
  const body = (
    <>
      <span className="min-w-0 truncate font-mono text-[12px] text-foreground">/{s.name}</span>
      {tag && <span className="shrink-0 font-mono text-[11px] text-subtle-foreground">{tag}</span>}
      <span className="ml-auto shrink-0 font-mono text-[11px] text-subtle-foreground tabular-nums">
        {u ? [n > 0 && `${n}×`, u.last && ago(now - u.last)].filter(Boolean).join(" · ") : ""}
      </span>
    </>
  );
  const className = "-mx-1.5 flex h-7 w-[calc(100%+0.75rem)] min-w-0 items-center gap-2 rounded-md px-1.5 text-left";
  if (!s.id) {
    return (
      <div title={details(row)} className={className}>
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => openFile(s.id!, onError)}
      title={details(row)}
      className={cn(className, "transition-[background-color] hover:bg-foreground/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring")}
    >
      {body}
    </button>
  );
}
