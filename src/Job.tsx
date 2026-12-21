import type { Job, Session } from "../core/types.ts";
import { ChainOfThought, ChainOfThoughtContent, ChainOfThoughtHeader } from "@/components/chain-of-thought/chain-of-thought";
import { LinkBadge } from "@/components/link-badge/link-badge";
import { cn } from "@/lib/utils";
import { duration, time } from "./format.ts";
import { useOpen } from "./Progress.tsx";

const STATE: Record<string, string> = { working: "working", blocked: "needs you", done: "done" };

/**
 * A background job's own record: its result once done, the PRs it opened, the
 * shells it started, and its recent changes of state.
 */
export function JobPanel({ session: s, now }: { session: Session; now: number }) {
  const job = s.job;
  if (!job) return null;
  return (
    <>
      {job.state === "done" && job.result && (
        <p title={job.result} className="mt-1 line-clamp-3 text-[12px] leading-[18px] text-foreground">
          <span className="mr-1.5 font-mono text-[11px] text-subtle-foreground">result</span>
          {job.result}
        </p>
      )}
      {job.links.length > 0 && (
        <p className="mt-1.5 flex flex-wrap gap-1.5">
          {job.links.map((l) => (
            <LinkBadge key={l.url} href={l.url}>
              {l.label}
            </LinkBadge>
          ))}
        </p>
      )}
      {job.tasks.length > 0 && (
        <ul aria-label="Tasks the job started" className="mt-2 flex flex-col gap-1 border-l-2 border-border pl-2.5">
          {job.tasks.map((t, i) => (
            <li key={i} className="flex min-w-0 items-baseline gap-2 text-[12px]">
              <span className="shrink-0 font-mono text-[11px] text-subtle-foreground">{t.kind}</span>
              <span title={t.label} className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground">
                {t.label}
              </span>
              {t.startedAt && (
                <span className="shrink-0 font-mono text-[11px] text-subtle-foreground tabular-nums">{duration(now - t.startedAt)}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      <JobHistory sessionKey={s.key} job={job} />
    </>
  );
}

function JobHistory({ sessionKey, job }: { sessionKey: string; job: Job }) {
  const [open, setOpen] = useOpen(`sidecar.fold.job.${sessionKey}`, false);
  if (job.timeline.length < 2) return null;
  return (
    <ChainOfThought open={open} onOpenChange={setOpen} className="mt-2">
      <ChainOfThoughtHeader className="pointer-events-auto w-full">
        <span className="shrink-0">History</span>
        <span className="min-w-0 truncate font-mono text-[11px] text-subtle-foreground tabular-nums">
          {job.timeline.length} recent changes · started {time(job.createdAt)}
        </span>
      </ChainOfThoughtHeader>
      <ChainOfThoughtContent list={false}>
        <ol className="flex flex-col gap-1.5 pb-1">
          {job.timeline.map((e, i) => (
            <li key={i} className="grid min-w-0 grid-cols-[auto_1fr] gap-x-2 text-[12px]">
              <span className="font-mono text-[11px] text-subtle-foreground tabular-nums">{time(e.at)}</span>
              <p className="min-w-0 break-words text-muted-foreground">
                <span className={cn("mr-1.5 font-mono text-[11px]", e.state === "blocked" ? "text-status-waiting-foreground" : "text-subtle-foreground")}>
                  {STATE[e.state] ?? e.state}
                </span>
                {e.detail}
              </p>
            </li>
          ))}
        </ol>
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}
