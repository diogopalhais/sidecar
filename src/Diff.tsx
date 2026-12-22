// The diff of one changed file, under its row in the Changes list.

import { useEffect, useState } from "react";
import type { DiffPart } from "../core/types.ts";
import { cn } from "@/lib/utils";
import { demoDiff } from "./demo.ts";

const demo = new URLSearchParams(location.search).has("demo");
const SHOW = 200; // lines of one part before you ask for the rest

/** `version` changes when the file does, so an open diff follows the edits. */
export function Diff({ sessionKey, path, version }: { sessionKey: string; path: string; version: string }) {
  const [parts, setParts] = useState<DiffPart[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (demo) return setParts(demoDiff);
    let stop = false;
    void (async () => {
      const res = await fetch(`/api/diff?key=${encodeURIComponent(sessionKey)}&path=${encodeURIComponent(path)}`).catch(() => undefined);
      const body = res?.ok ? ((await res.json().catch(() => undefined)) as DiffPart[] | undefined) : undefined;
      const why = body ? undefined : (res && !res.ok && (await res.text())) || "Could not reach the Ward server.";
      if (stop) return;
      if (body) setParts(body);
      setError(why);
    })();
    return () => {
      stop = true;
    };
  }, [sessionKey, path, version]);

  if (error) return <p role="status" className="py-1 text-[12px] text-status-waiting-foreground">{error}</p>;
  if (!parts) return <p className="py-1 text-[12px] text-subtle-foreground">Reading the diff…</p>;
  if (!parts.length) return <p className="py-1 text-[12px] text-subtle-foreground">No difference to show.</p>;
  return (
    <div className="my-1 flex flex-col gap-2">
      {parts.map((p, i) => (
        <Part key={`${i}${p.title}`} part={p} />
      ))}
    </div>
  );
}

function Part({ part: p }: { part: DiffPart }) {
  const [all, setAll] = useState(false);
  const lines = p.patch.replace(/\n$/, "").split("\n");
  const hidden = all ? 0 : Math.max(0, lines.length - SHOW);
  return (
    <figure className="min-w-0 overflow-hidden rounded-md border border-border bg-background">
      <figcaption title={p.title} className="truncate border-b border-border px-2 py-1 text-[11px] text-muted-foreground">
        {p.title}
      </figcaption>
      {p.binary || !p.patch ? (
        <p className="px-2 py-1 text-[12px] text-subtle-foreground">{p.binary ? "A binary file: open it to see it." : "No lines changed."}</p>
      ) : (
        <div tabIndex={0} aria-label={`Diff: ${p.title}`} className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
          <pre className="w-max min-w-full py-1 font-mono text-[11px] leading-4">
            {(hidden ? lines.slice(0, SHOW) : lines).map((line, i) => (
              <span
                key={i}
                className={cn(
                  "block min-h-4 px-2",
                  line.startsWith("+") ? "bg-status-working/12 text-foreground" : line.startsWith("-") ? "bg-destructive/12 text-foreground" : "text-muted-foreground",
                  /^(@@|\\)/.test(line) && "text-subtle-foreground",
                )}
              >
                {line}
              </span>
            ))}
          </pre>
        </div>
      )}
      {(hidden > 0 || p.cut) && (
        <div className="border-t border-border px-1 py-0.5 text-[12px] text-subtle-foreground">
          {hidden > 0 ? (
            <button
              type="button"
              onClick={() => setAll(true)}
              className="h-6 rounded-md px-1 text-muted-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              Show {hidden} more lines
            </button>
          ) : (
            <span className="px-1">The rest is too long to show here: open the file.</span>
          )}
        </div>
      )}
    </figure>
  );
}
