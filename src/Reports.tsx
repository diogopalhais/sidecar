import { Bug, CircleCheckBig, CornerDownRight, Lightbulb, Scale, Shuffle, TriangleAlert, type LucideIcon } from "lucide-react";
import type { Report, ReportKind } from "../core/types.ts";
import { ChainOfThought, ChainOfThoughtContent, ChainOfThoughtHeader } from "@/components/chain-of-thought/chain-of-thought";
import { cn } from "@/lib/utils";
import { time } from "./format.ts";
import { useOpen } from "./Progress.tsx";

const KIND: Record<ReportKind, { label: string; plural: string; icon: LucideIcon; alert?: boolean }> = {
  issue: { label: "issue", plural: "issues", icon: Bug, alert: true },
  risk: { label: "risk", plural: "risks", icon: TriangleAlert, alert: true },
  diversion: { label: "diversion", plural: "diversions", icon: Shuffle },
  decision: { label: "decision", plural: "decisions", icon: Scale },
  follow_up: { label: "follow-up", plural: "follow-ups", icon: CornerDownRight },
  insight: { label: "insight", plural: "insights", icon: Lightbulb },
  milestone: { label: "milestone", plural: "milestones", icon: CircleCheckBig },
};
const ORDER = Object.keys(KIND) as ReportKind[];
const CAUSE = { user: "you asked", claude: "Claude's choice", external: "outside cause" } as const;
const SHOW = 5;

/** What Claude reported in this session: issues, decisions and the rest. Closed until opened; the header counts each kind. */
export function Reports({ sessionKey, reports }: { sessionKey: string; reports: Report[] }) {
  const [open, setOpen] = useOpen(`sidecar.fold.reports.${sessionKey}`, false);
  const [all, setAll] = useOpen(`sidecar.reports.all.${sessionKey}`, false);
  const counts = ORDER.map((k) => [k, reports.filter((r) => r.kind === k).length] as const).filter(([, n]) => n > 0);
  const shown = all ? reports : reports.slice(0, SHOW);

  return (
    <ChainOfThought open={open} onOpenChange={setOpen} className="mt-2">
      <ChainOfThoughtHeader className="pointer-events-auto w-full">
        <span className="shrink-0">Reported</span>
        <span className="min-w-0 truncate font-mono text-[11px] text-subtle-foreground tabular-nums">
          {counts.map(([k, n]) => `${n} ${n === 1 ? KIND[k].label : KIND[k].plural}`).join(" · ")}
        </span>
      </ChainOfThoughtHeader>
      <ChainOfThoughtContent list={false}>
        <ul className="flex flex-col gap-2 pb-1">
          {shown.map((r) => {
            const { icon: Icon, label, alert } = KIND[r.kind];
            return (
              <li key={r.id} className="grid min-w-0 grid-cols-[14px_1fr_auto] gap-x-2 text-[12px]">
                <Icon
                  size={14}
                  strokeWidth={2}
                  aria-hidden
                  className={cn("mt-[2px]", alert ? "text-destructive" : "text-subtle-foreground")}
                />
                <p className="min-w-0 break-words text-foreground">
                  <span className={cn("mr-1.5 font-mono text-[11px]", alert ? "text-destructive" : "text-muted-foreground")}>
                    {label}
                  </span>
                  {r.title}
                  {r.causedBy && <span className="text-muted-foreground"> · {CAUSE[r.causedBy]}</span>}
                </p>
                <span className="font-mono text-[11px] text-subtle-foreground tabular-nums">{time(r.time)}</span>
                {r.detail && <p className="col-start-2 col-end-4 mt-0.5 break-words text-muted-foreground">{r.detail}</p>}
              </li>
            );
          })}
        </ul>
        {reports.length > SHOW && (
          <button
            type="button"
            onClick={() => setAll(!all)}
            className="pointer-events-auto relative rounded-sm font-mono text-[11px] text-muted-foreground transition-[color] hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {all ? "Show fewer" : `Show all ${reports.length}`}
          </button>
        )}
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}
