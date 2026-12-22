import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import { branchKey, flowOf, STAGES, type Action, type Flow } from "../core/flow.ts";
import type { RepoWork, Session } from "../core/types.ts";
import { cn } from "@/lib/utils";
import { act } from "./Actions.tsx";
import { showRepoTab } from "./reveal.ts";
import { useBranches } from "./SessionPr.tsx";

/**
 * Where the session's work is on its way from a change to a merge, one line
 * per repo or worktree, and the next step as a button. The line always shows;
 * the buttons show while the session is idle, and send Claude a prompt that
 * their tooltip holds in full.
 */
export function WorkFlow({ session: s, idle, quiet, onError }: {
  session: Session;
  idle: boolean;
  quiet: boolean; // another button on the card is the main one: a plan to start or a question to answer
  onError: (m: string) => void;
}) {
  const { branches, main } = useBranches();
  const all = (s.work ?? [])
    .map((w) => ({ w, flow: flowOf(w, s.files, branches[branchKey(w)], w.repo ? main[w.repo] : undefined) }))
    .filter(({ w, flow }) => w.edited || w.ahead || flow.stages.length === STAGES.length); // the default branch, untouched: nothing to follow
  // With several, those that are done on the default branch say nothing new.
  const open = all.filter(({ flow }) => flow.next || flow.stages.length === STAGES.length);
  const shown = open.length ? open : all.slice(0, 1);
  if (!shown.length) return s.plan ? <Steps stages={["Planned", ...STAGES]} reached={0} className="mt-2" /> : null;
  return (
    <ul aria-label="Where the work is" className="mt-2 flex flex-col gap-2">
      {shown.map(({ w, flow }) => (
        <Line key={w.root} session={s} work={w} flow={flow} named={shown.length > 1 || !w.own} idle={idle} quiet={quiet} onError={onError} />
      ))}
    </ul>
  );
}

function Line({ session: s, work: w, flow, named, idle, quiet, onError }: {
  session: Session; work: RepoWork; flow: Flow; named: boolean; idle: boolean; quiet: boolean; onError: (m: string) => void;
}) {
  const [armed, setArmed] = useState<Action>();
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(undefined), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  // What you confirm is what you saw: when the work moves on, it asks again.
  const shape = JSON.stringify([flow.next?.prompt, flow.more.map((a) => a.prompt)]);
  useEffect(() => setArmed(undefined), [shape]);

  async function run(a: Action) {
    if (a.id === "publish") return showRepoTab(s.projectKey);
    if (a.confirm && armed?.id !== a.id) return setArmed(a);
    setArmed(undefined);
    setSending(true);
    const error = await act(s.key, { action: "reply", text: a.prompt });
    setSending(false);
    if (error) onError(error);
  }

  const main = armed ?? flow.next;
  const planned = s.planned;
  return (
    <li className="@container min-w-0">
      {named && (
        <p title={`${w.dir}${w.branch ? `, branch ${w.branch}` : ""}`} className="truncate font-mono text-[11px] text-muted-foreground">
          {w.name}
          {w.branch && <span className="text-subtle-foreground"> · {w.branch}</span>}
        </p>
      )}
      <div className="flex min-h-6 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <Steps stages={planned ? ["Planned", ...flow.stages] : flow.stages} reached={flow.reached + (planned ? 1 : 0)} />
        <span title={flow.text} className="min-w-0 flex-1 basis-32 truncate text-[12px] text-muted-foreground tabular-nums">
          {flow.text}
        </span>
        {idle && (main || flow.more.length > 0) && (
          <span className="pointer-events-auto relative ml-auto flex shrink-0 items-center">
            {main && (
              <button
                type="button"
                disabled={sending}
                onClick={() => run(main)}
                data-shortcut="next"
                data-armed={!!armed}
                title={main.prompt ? `Sends Claude this (s):\n\n${main.prompt}` : "Choose where the repo goes (s)"}
                className={cn(
                  "inline-flex h-6 items-center rounded-md border px-2 text-[12px] font-medium transition-[background-color,color] focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                  flow.more.length > 0 && "rounded-r-none",
                  armed
                    ? "border-destructive/40 bg-destructive/10 text-destructive"
                    : quiet
                      ? "border-border text-muted-foreground hover:bg-foreground/5 hover:text-foreground disabled:text-subtle-foreground"
                      : "border-transparent bg-primary text-primary-foreground hover:bg-primary/90 disabled:bg-primary/60",
                )}
              >
                {sending ? "Sending…" : armed ? `Confirm: ${armed.label.toLowerCase()}` : main.label}
              </button>
            )}
            {flow.more.length > 0 && <More actions={flow.more} joined={!!main} filled={!!main && !quiet && !armed} disabled={sending} onPick={run} />}
          </span>
        )}
      </div>
    </li>
  );
}

/** The other steps that apply now. */
function More({ actions, joined, filled, disabled, onPick }: {
  actions: Action[]; joined: boolean; filled: boolean; disabled: boolean; onPick: (a: Action) => void;
}) {
  return (
    <Menu.Root>
      <Menu.Trigger
        disabled={disabled}
        aria-label="More steps"
        title="More steps"
        className={cn(
          "inline-flex h-6 items-center justify-center rounded-md border text-[12px] transition-[background-color,color] focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
          joined ? "w-6 rounded-l-none" : "gap-1 px-1.5",
          filled
            ? "ml-px border-transparent bg-primary text-primary-foreground hover:bg-primary/90 disabled:bg-primary/60"
            : cn("border-border text-muted-foreground hover:bg-foreground/5 hover:text-foreground", joined && "border-l-0"),
        )}
      >
        {!joined && "Steps"}
        <ChevronDown size={12} strokeWidth={2} aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="bottom" align="end" sideOffset={4} collisionPadding={8} className="z-50">
          <Menu.Popup className="min-w-44 max-w-[calc(100vw-1rem)] rounded-lg border border-border bg-card p-1 text-[12px] text-foreground shadow-[0_12px_40px_-12px_rgb(15_23_42/0.18),0_1px_2px_rgb(15_23_42/0.06)] outline-none">
            {actions.map((a) => (
              <Menu.Item
                key={a.id}
                onClick={() => onPick(a)}
                title={`Sends Claude this:\n\n${a.prompt}`}
                className="flex h-7 cursor-default items-center rounded-sm px-2 outline-none select-none data-[highlighted]:bg-foreground/[0.07]"
              >
                {a.label}
                {a.confirm && "…"}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** The stages as a row of marks. Wide cards name them all; narrow ones name the last one done. */
function Steps({ stages, reached, className }: { stages: string[]; reached: number; className?: string }) {
  return (
    <ol
      aria-label={`${stages[reached]}, step ${reached + 1} of ${stages.length}`}
      title={stages.map((s, i) => `${i <= reached ? "✓" : "·"} ${s}`).join("\n")}
      className={cn("flex shrink-0 items-center gap-1.5 font-mono text-[11px]", className)}
    >
      {stages.map((stage, i) => (
        <li key={stage} aria-hidden className={cn("flex items-center gap-1", i <= reached ? "text-muted-foreground" : "text-subtle-foreground", i === reached && "text-foreground")}>
          {i <= reached ? <Check size={10} strokeWidth={2.5} className="text-status-working" /> : <span className="mx-[2px] size-1.5 border border-current" />}
          <span className={cn(i !== reached && "hidden @[36rem]:inline")}>{stage}</span>
        </li>
      ))}
    </ol>
  );
}
