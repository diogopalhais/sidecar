import type { ReactNode } from "react";
import type { ActivityData, AgentRun, ToolEvent, Turn, WaitRecord } from "../core/types.ts";
import {
  ChainOfThought,
  ChainOfThoughtContent,
  ChainOfThoughtHeader,
  ChainOfThoughtStep,
} from "@/components/chain-of-thought/chain-of-thought";
import { AgentAvatar } from "@/components/agent-avatar/agent-avatar";
import { ToolCallChip, type ToolCallState } from "@/components/tool-call-chip/tool-call-chip";
import { duration, time } from "./format.ts";
import { useOpen } from "./Progress.tsx";

const KIND: Record<AgentRun["kind"], string> = { subagent: "subagent", shell: "shell", monitor: "monitor" };
const SHOW_GROUPS = 6;

/** Work the session started that is still running, nested under the session. Always visible. */
export function RunningAgents({ sessionKey, agents, now }: { sessionKey: string; agents: AgentRun[]; now: number }) {
  const running = agents.filter((a) => a.status === "running");
  if (!running.length) return null;
  return (
    <ul aria-label="Running now" className="mt-2 flex flex-col gap-1 border-l-2 border-border pl-2.5">
      {running.map((a) => (
        <li key={a.id} className="flex min-w-0 items-baseline gap-2 text-[12px]">
          {a.kind === "subagent" ? (
            <AgentAvatar hash={`${sessionKey}:${a.id}`} size={12} animated className="self-center" />
          ) : (
            <span aria-hidden className="neon-status-breathe mx-[3px] size-1.5 shrink-0 self-center bg-current text-status-working" />
          )}
          <span className="shrink-0 font-mono text-[11px] text-subtle-foreground">{a.type ?? KIND[a.kind]}</span>
          <span title={a.label} className="min-w-0 flex-1 truncate text-muted-foreground">
            {a.label}
          </span>
          <span className="shrink-0 font-mono text-[11px] text-subtle-foreground tabular-nums">{duration(now - a.started)}</span>
        </li>
      ))}
    </ul>
  );
}

/** The session's history: turns, finished agents, skills and tools. Closed until opened. */
export function ActivityPanel({
  sessionKey,
  activity,
  live,
  waits,
  now,
}: {
  sessionKey: string;
  activity: ActivityData;
  live: boolean;
  waits: WaitRecord[];
  now: number;
}) {
  const [open, setOpen] = useOpen(`sidecar.activity.${sessionKey}`, false);
  const finished = activity.agents.filter((a) => a.status !== "running");
  const skills = Object.entries(activity.skills).sort((a, b) => b[1] - a[1]);
  const tools = Object.entries(activity.tools).sort((a, b) => b[1] - a[1]);
  if (!activity.turns.length && !activity.agents.length && !waits.length) return null;

  const summary = [
    plural(activity.toolTotal, "tool call"),
    activity.agents.length ? plural(activity.agents.length, "subagent or task", "subagents and tasks") : undefined,
    skills.length ? plural(skills.length, "skill") : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <ChainOfThought open={open} onOpenChange={setOpen} className="mt-2">
      <ChainOfThoughtHeader className="pointer-events-auto w-full">
        <span className="shrink-0">Activity</span>
        <span className="min-w-0 truncate font-mono text-[11px] text-subtle-foreground tabular-nums">{summary}</span>
      </ChainOfThoughtHeader>
      <ChainOfThoughtContent list={false}>
        <div className="flex flex-col gap-3 pb-1">
          <ol aria-label="Recent turns" className="flex flex-col">
            {activity.turns.map((turn, i) => (
              <TurnStep key={turn.id} turn={turn} active={live && i === 0 && !turn.endedAt} />
            ))}
          </ol>

          {finished.length > 0 && (
            <Section title="Subagents and background tasks">
              <ul className="flex flex-col gap-0.5">
                {finished.map((a) => (
                  <li key={a.id} className="min-w-0">
                    <ToolCallChip
                      name={a.type ?? KIND[a.kind]}
                      detail={`${a.label}${a.ended ? ` · ${duration(a.ended - a.started)}` : ""}${a.status === "stopped" ? " · stopped" : ""}`}
                      state={a.status === "done" ? "done" : a.status === "stopped" ? "done" : "error"}
                      className="max-w-full"
                    />
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {waits.length > 0 && (
            <Section title="Waited on you">
              <ul className="flex flex-col gap-0.5">
                {[...waits].reverse().map((w) => (
                  <li key={`${w.since}-${w.kind}`} className="flex min-w-0 items-baseline gap-2 text-[12px]">
                    <span className="shrink-0 font-mono text-[11px] text-subtle-foreground tabular-nums">{time(w.since)}</span>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{w.kind}</span>
                    <span title={w.text} className="min-w-0 flex-1 truncate text-muted-foreground">
                      {w.text}
                    </span>
                    <span className={`shrink-0 font-mono text-[11px] tabular-nums ${w.until ? "text-subtle-foreground" : "text-status-waiting-foreground"}`}>
                      {duration((w.until ?? now) - w.since)}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {(skills.length > 0 || tools.length > 0) && (
            <Section title="Skills and tools">
              <p className="font-mono text-[11px] leading-[18px] text-muted-foreground tabular-nums">
                {skills.map(([name, n]) => (
                  <span key={name} className="mr-3 inline-block text-foreground">
                    {name}
                    {n > 1 && <span className="text-subtle-foreground"> ×{n}</span>}
                  </span>
                ))}
                {tools.map(([name, n]) => (
                  <span key={name} className="mr-3 inline-block">
                    {name} <span className="text-subtle-foreground">{n}</span>
                  </span>
                ))}
              </p>
            </Section>
          )}
        </div>
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 font-mono text-[11px] text-subtle-foreground">{title}</h3>
      {children}
    </section>
  );
}

function TurnStep({ turn, active }: { turn: Turn; active: boolean }) {
  const groups = group(turn.tools);
  const hidden = groups.length - SHOW_GROUPS + (turn.toolCount - turn.tools.length > 0 ? 1 : 0);
  const facts = [
    time(turn.time),
    turn.durationMs ? duration(turn.durationMs) : turn.endedAt ? duration(turn.endedAt - turn.time) : active ? "running" : undefined,
    turn.toolCount ? plural(turn.toolCount, "tool call") : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <ChainOfThoughtStep
      status={active ? "active" : "complete"}
      label={<span className="line-clamp-2 break-words">{turn.prompt}</span>}
      description={<span className="font-mono tabular-nums">{facts}</span>}
      className="pb-2.5"
    >
      {groups.length > 0 && (
        <ul className="mt-1 flex flex-col">
          {hidden > 0 && <li className="font-mono text-[11px] text-subtle-foreground">{hidden} earlier…</li>}
          {groups.slice(-SHOW_GROUPS).map((g) => (
            <li key={g.id} className="min-w-0">
              <ToolCallChip name={g.name} detail={g.detail} state={g.state} className="max-w-full" />
            </li>
          ))}
        </ul>
      )}
    </ChainOfThoughtStep>
  );
}

interface Group {
  id: string;
  name: string;
  detail: string;
  state: ToolCallState;
}

/** Joins calls of the same tool in a row: "Edit ×3 Grid.tsx, App.tsx". */
function group(tools: ToolEvent[]): Group[] {
  const groups: (Group & { key: string; targets: string[]; count: number })[] = [];
  for (const t of tools) {
    const name = t.tool.startsWith("mcp__") ? t.verb : t.tool;
    const key = `${t.tool}|${t.verb}`;
    const state: ToolCallState = t.status === "running" ? "running" : t.status === "error" ? "error" : "done";
    const last = groups.at(-1);
    if (last && last.key === key) {
      last.count++;
      if (t.target && !last.targets.includes(t.target)) last.targets.push(t.target);
      if (state === "error" || (state === "running" && last.state !== "error")) last.state = state;
    } else {
      groups.push({ id: t.id, key, name, detail: "", state, targets: t.target ? [t.target] : [], count: 1 });
    }
  }
  return groups.map((g) => ({
    id: g.id,
    name: g.count > 1 ? `${g.name} ×${g.count}` : g.name,
    detail: g.targets.join(", "),
    state: g.state,
  }));
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

