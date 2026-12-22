import { useState } from "react";
import type { Connection } from "../core/types.ts";

/**
 * Says when Claude Code does not send Ward its hooks or status line, and what
 * is missing because of it, with a button that sets both up.
 */
export function ConnectNotice({ connection: c, demo }: { connection?: Connection; demo: boolean }) {
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string>();
  if (state === "done") {
    return (
      <p role="status" className="mx-4 mt-3 text-[12px] text-muted-foreground">
        Set up. Prompts and cost show from each session’s next event. If one stays without them, restart that session.
        {c?.statusLine === "other" && " Your own status line stays, so cost and context do not show."}
      </p>
    );
  }
  if (!c || (c.hooks && c.statusLine !== "none")) return null;
  const lost = !c.hooks && c.statusLine === "none" ? "permission prompts and cost do" : !c.hooks ? "permission prompts do" : "cost and context do";

  async function setUp() {
    setError(undefined);
    setState("sending");
    const res = demo ? undefined : await fetch("/api/connect", { method: "POST" }).catch(() => undefined);
    if (demo || res?.ok) return setState("done");
    setState("idle");
    setError((res && (await res.text())) || "Could not reach the Ward server.");
  }

  return (
    <section aria-label="Connect Claude Code" className="mx-4 mt-3 rounded-md border border-border bg-card px-3 py-2 text-[12px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <p className="min-w-0 flex-1 basis-56 text-muted-foreground">
          Claude Code is not connected to Ward yet, so {lost} not show.
        </p>
        <button
          type="button"
          disabled={state === "sending"}
          onClick={setUp}
          title={[
            "Adds to ~/.claude/settings.json:",
            !c.hooks && "• Ward’s hooks, beside any you have",
            c.statusLine === "none" && "• Ward’s status line: model, context and cost",
            "",
            "Nothing else in the file changes, and the old one is kept as settings.json.before-ward.",
          ]
            .filter((l) => l !== false)
            .join("\n")}
          className="inline-flex h-7 shrink-0 items-center rounded-md bg-primary px-2.5 font-medium text-primary-foreground transition-[background-color] hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:bg-primary/60"
        >
          {state === "sending" ? "Setting up…" : "Connect Claude Code"}
        </button>
      </div>
      <p className="mt-1 text-[11px] text-subtle-foreground">Adds Ward’s {!c.hooks && c.statusLine === "none" ? "hooks and status line" : !c.hooks ? "hooks" : "status line"} to ~/.claude/settings.json and keeps a copy of the old file.</p>
      {error && <p role="alert" className="mt-1 text-destructive">{error}</p>}
    </section>
  );
}
