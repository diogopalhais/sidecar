import { CalendarClock, ChevronRight, Lightbulb, Puzzle, Server, SlidersHorizontal, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Cron, Report, Session, Snapshot } from "../core/types.ts";
import { cn } from "@/lib/utils";
import { count, duration, money, time } from "./format.ts";
import { usePrRefresh } from "./Prs.tsx";
import { useStored } from "./useStored.ts";
import { Services } from "./Services.tsx";
import { Setup, Skills, useSetup } from "./Setup.tsx";

const PARTS = ["none", "insights", "scheduled", "services", "setup", "skills"] as const;
type Part = (typeof PARTS)[number];

/** Everything that is not about one session or project: totals, insights and scheduled prompts. */
export function GlobalArea({ snapshot, now, demo }: { snapshot: Snapshot; now: number; demo: boolean }) {
  const [open, setOpen] = useStored<Part>("sidecar.global.open", "none", PARTS);
  const { sessions } = snapshot;
  usePrRefresh(demo);
  const setup = useSetup(demo);

  const insights = sessions
    .flatMap((s) => (s.reports ?? []).filter((r) => r.kind === "insight").map((r) => ({ report: r, session: s })))
    .sort((a, b) => b.report.time - a.report.time);
  const crons = sessions.filter((s) => s.state !== "ended").flatMap((s) => (s.crons ?? []).map((cron) => ({ cron, session: s })));

  const toggle = (p: Part) => setOpen(open === p ? "none" : p);

  return (
    <section aria-label="Totals and shared items" className="border-b border-border px-4 pt-2.5 pb-2">
      <Totals snapshot={snapshot} now={now} />
      <div role="group" aria-label="Show" className="-mx-1.5 mt-1.5 flex flex-wrap gap-x-1">
        <PartButton icon={Lightbulb} label="Insights" n={insights.length} open={open === "insights"} onClick={() => toggle("insights")} />
        <PartButton icon={CalendarClock} label="Scheduled" n={crons.length} open={open === "scheduled"} onClick={() => toggle("scheduled")} />
        <PartButton
          icon={Server}
          label="Services"
          n={snapshot.services.length}
          title="Dev servers and other processes that listen on a port, with who started them and how"
          open={open === "services"}
          onClick={() => toggle("services")}
        />
        <PartButton
          icon={SlidersHorizontal}
          label="Setup"
          n={setup?.groups.reduce((n, g) => n + g.files.length, 0) ?? 0}
          title="CLAUDE.md, settings, MCP servers and memory that shape every run"
          open={open === "setup"}
          onClick={() => toggle("setup")}
        />
        <PartButton
          icon={Puzzle}
          label="Skills"
          n={new Set(setup?.skills.map((s) => s.name)).size}
          title="Skills and commands, with 30 days of usage"
          open={open === "skills"}
          onClick={() => toggle("skills")}
        />
      </div>
      {open !== "none" && (
        <div id="global-part" className="mt-1.5 max-w-3xl max-h-[min(60vh,36rem)] overflow-y-auto overscroll-contain pb-1">
          {open === "insights" && <Insights items={insights} />}
          {open === "scheduled" && <Scheduled items={crons} now={now} />}
          {open === "services" && <Services items={snapshot.services} now={now} />}
          {open === "setup" && <Setup data={setup} now={now} />}
          {open === "skills" && <Skills data={setup} now={now} />}
        </div>
      )}
    </section>
  );
}

/** One line: what today cost and how far it went. */
function Totals({ snapshot, now }: { snapshot: Snapshot; now: number }) {
  const { sessions, limits } = snapshot;
  const sum = (f: (s: Session) => number | undefined) => sessions.reduce((n, s) => n + (f(s) ?? 0), 0);
  const cost = sum((s) => s.cost);
  const added = sum((s) => s.linesAdded);
  const removed = sum((s) => s.linesRemoved);
  const waited = sum((s) => s.waits.reduce((n, w) => n + ((w.until ?? now) - w.since), 0));

  const facts: ReactNode[] = [
    `${sessions.length} ${sessions.length === 1 ? "session" : "sessions"}`,
    cost > 0 ? <span title="Estimated by Claude Code at list price">{money(cost)}</span> : null,
    added || removed ? (
      <span title="Lines added and removed">
        +{count(added)} −{count(removed)}
      </span>
    ) : null,
    waited > 0 ? <span title="Time sessions spent waiting on you">{duration(waited)} waited</span> : null,
    limits?.fiveHour ? <Limit label="5h" limit={limits.fiveHour} now={now} /> : null,
    limits?.week ? <Limit label="week" limit={limits.week} now={now} /> : null,
  ].filter(Boolean);

  return (
    <p className="flex flex-wrap items-baseline gap-x-3 font-mono text-[11px] text-subtle-foreground tabular-nums">
      <span title="The sessions shown: live ones and those that ended today" className="text-foreground">
        Totals
      </span>
      {facts.map((f, i) => (
        <span key={i} className="whitespace-nowrap">
          {f}
        </span>
      ))}
    </p>
  );
}

const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" });

/** When a limit resets: the time today, else the day and time. */
function resetsAt(at: number, now: number) {
  return at - now < 20 * 60 * 60_000 ? time(at) : weekday.format(at).replace(",", "");
}

function Limit({ label, limit, now }: { label: string; limit: { percent: number; resetsAt: number }; now: number }) {
  const high = limit.percent >= 80;
  return (
    <span
      title={`Plan usage in this ${label === "5h" ? "5-hour window" : "week"}. Resets in ${duration(limit.resetsAt - now)}.`}
      className={cn(high && "text-status-waiting-foreground")}
    >
      {label} {Math.round(limit.percent)}%{high && " near limit"}
      <span className="text-subtle-foreground"> · resets {resetsAt(limit.resetsAt, now)}</span>
    </span>
  );
}

function PartButton(props: {
  icon: LucideIcon;
  label: string;
  n: number;
  open: boolean;
  strong?: boolean;
  title?: string;
  onClick: () => void;
}) {
  const { icon: Icon, label, n, open, strong, title, onClick } = props;
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls="global-part"
      title={title}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[12px] transition-[background-color,color] hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
        open ? "text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      <ChevronRight size={12} strokeWidth={2} aria-hidden className={cn("transition-transform motion-reduce:transition-none", open && "rotate-90")} />
      <Icon size={13} strokeWidth={2} aria-hidden />
      {label}
      <span className={cn("font-mono text-[11px] tabular-nums", strong ? "text-status-waiting-foreground" : "text-subtle-foreground")}>{n}</span>
    </button>
  );
}

function Insights({ items }: { items: { report: Report; session: Session }[] }) {
  if (!items.length) {
    return <Empty>Insights that sessions report with the Sidecar tool show here.</Empty>;
  }
  return (
    <ul className="flex flex-col gap-2 pl-1">
      {items.map(({ report: r, session: s }) => (
        <li key={`${s.key}-${r.id}`} className="grid min-w-0 grid-cols-[1fr_auto] gap-x-2 text-[12px]">
          <p className="min-w-0 break-words text-foreground">{r.title}</p>
          <span className="font-mono text-[11px] text-subtle-foreground tabular-nums">{time(r.time)}</span>
          {r.detail && <p className="col-span-2 mt-0.5 break-words text-muted-foreground">{r.detail}</p>}
          <p className="col-span-2 mt-0.5 truncate font-mono text-[11px] text-subtle-foreground">
            {s.projectName} · {s.title}
          </p>
        </li>
      ))}
    </ul>
  );
}

function Scheduled({ items, now }: { items: { cron: Cron; session: Session }[]; now: number }) {
  if (!items.length) {
    return <Empty>Loops and scheduled prompts in open sessions show here. They update when a session finishes a turn.</Empty>;
  }
  return (
    <ul className="flex flex-col gap-2 pl-1">
      {items.map(({ cron: c, session: s }) => (
        <li key={`${s.key}-${c.id}`} className="grid min-w-0 grid-cols-[1fr_auto] gap-x-2 text-[12px]">
          <p title={c.prompt} className="min-w-0 truncate text-foreground">
            {c.prompt}
          </p>
          <span className="font-mono text-[11px] text-subtle-foreground tabular-nums">
            {c.nextAt ? (c.nextAt > now ? `in ${duration(c.nextAt - now)}` : "due") : ""}
          </span>
          <p className="col-span-2 mt-0.5 flex min-w-0 gap-1.5 font-mono text-[11px] text-subtle-foreground">
            <span className="shrink-0">{c.recurring ? c.schedule : `once · ${c.schedule}`}</span>
            <span className="min-w-0 truncate">
              · {s.projectName} · {s.title}
            </span>
          </p>
        </li>
      ))}
    </ul>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="pl-1 text-[12px] text-subtle-foreground">{children}</p>;
}
