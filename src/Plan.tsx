import { ClipboardList, X } from "lucide-react";
import { useState } from "react";
import type { ReadyPlan, Session } from "../core/types.ts";
import { act } from "./Actions.tsx";

const SHOW = 5;

/**
 * A plan the session wrote and you have not started: its title and parts, and
 * the buttons to start it or ask for changes. The title opens the file in your
 * editor. While the session works, only the title shows.
 */
export function PlanCard({
  session: s,
  plan,
  idle,
  replying,
  onReply,
  onError,
}: {
  session: Session;
  plan: ReadyPlan;
  idle: boolean;
  replying: boolean;
  onReply: () => void;
  onError: (m: string) => void;
}) {
  const [sending, setSending] = useState(false);
  const run = async (body: object) => {
    const error = await act(s.key, body);
    if (error) onError(error);
  };
  const more = plan.parts.length - SHOW;

  return (
    <section aria-label="Plan ready to start" className="pointer-events-auto relative mt-2 rounded-md border border-border bg-card px-2.5 py-2">
      <div className="flex min-w-0 items-start gap-2">
        <ClipboardList size={14} strokeWidth={2} aria-hidden className="mt-[2px] shrink-0 text-subtle-foreground" />
        <button
          type="button"
          onClick={() => run({ action: "openPlan" })}
          title={`${plan.title}\n\nOpen the plan in your editor: ${plan.path}`}
          className="min-w-0 flex-1 rounded-sm text-left text-[12px] leading-[18px] font-medium text-foreground transition-[color] hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="line-clamp-2">{plan.title}</span>
        </button>
        <button
          type="button"
          onClick={() => run({ action: "hidePlan" })}
          aria-label="Hide this plan"
          title="Hide this plan without starting it. The file stays."
          className="-my-0.5 -mr-1 grid size-6 shrink-0 place-items-center rounded-md text-subtle-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
        >
          <X size={12} strokeWidth={2} aria-hidden />
        </button>
      </div>
      {idle && (
        <div className="pl-[22px]">
          {plan.parts.length > 0 && (
            <ol className="mt-1 flex flex-col gap-0.5 text-[12px] leading-[18px] text-muted-foreground">
              {plan.parts.slice(0, SHOW).map((part, i) => (
                <li key={i} className="grid min-w-0 grid-cols-[1.25rem_1fr]">
                  <span className="font-mono text-[11px] text-subtle-foreground tabular-nums">{i + 1}</span>
                  <span className="truncate" title={part}>
                    {part}
                  </span>
                </li>
              ))}
              {more > 0 && <li className="pl-5 text-subtle-foreground">and {more} more</li>}
            </ol>
          )}
          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              data-shortcut="next"
              disabled={sending}
              onClick={async () => {
                setSending(true);
                await run({ action: "startPlan", updatedAt: plan.updatedAt });
                setSending(false);
              }}
              title="Ask Claude to read the plan again, with your edits, and implement it (s)"
              className="inline-flex h-7 items-center rounded-md bg-primary px-2.5 text-[12px] font-medium text-primary-foreground transition-[background-color] hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:bg-primary/60"
            >
              {sending ? "Sending…" : "Start plan"}
            </button>
            {!replying && (
              <button
                type="button"
                onClick={onReply}
                data-shortcut="reply"
                title="Write what to change in the plan (r)"
                className="inline-flex h-7 items-center rounded-md border border-border px-2.5 text-[12px] text-muted-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Change plan
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
