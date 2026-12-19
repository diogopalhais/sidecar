import { ArrowUpRight, Check, CircleDashed, LoaderCircle, X, type LucideIcon } from "lucide-react";
import { useEffect } from "react";
import type { LocalRepo, Project, PullRequest, PullRequests, RepoInfo } from "../core/types.ts";
import { ChainOfThought, ChainOfThoughtContent, ChainOfThoughtHeader } from "@/components/chain-of-thought/chain-of-thought";
import { cn } from "@/lib/utils";
import { duration } from "./format.ts";
import { useOpen } from "./Progress.tsx";

/** Asks the server for fresh PRs when you come back to the window. */
export function usePrRefresh(demo: boolean) {
  useEffect(() => {
    if (demo) return;
    const refresh = () => document.visibilityState === "visible" && fetch("/api/prs/refresh", { method: "POST" });
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [demo]);
}

/** A project's PRs and CI: the default branch's checks, then the PRs that are yours or wait on your review. */
export function ProjectPrs({ project, prs, now }: { project: Project; prs: PullRequests; now: number }) {
  const [open, setOpen] = useOpen(`sidecar.prs.${project.key}`, false);
  if (!project.repo) return null;
  const items = prs.items.filter((p) => p.repo === project.repo);
  const branch = prs.branches[project.repo];
  const needYou = items.filter((p) => p.needsYou);
  const rest = items.filter((p) => !p.needsYou);
  if (!prs.checkedAt && !items.length) return null; // first check still running

  return (
    <ChainOfThought open={open} onOpenChange={setOpen} className="mb-1.5 px-2">
      <ChainOfThoughtHeader className="w-full">
        {branch && (
          <span
            title={`${branch.name}: ${CHECKS[branch.checks].label.toLowerCase()}`}
            className="inline-flex min-w-0 shrink items-center gap-1 font-mono text-[11px]"
          >
            <ChecksIcon checks={branch.checks} size={12} />
            <span className="truncate">{branch.name}</span>
            <span aria-hidden className="text-subtle-foreground">
              ·
            </span>
          </span>
        )}
        <span className="min-w-0 truncate font-mono text-[11px] text-subtle-foreground tabular-nums">
          {items.length === 1 ? "1 PR" : `${items.length} PRs`}
          {needYou.length > 0 && (
            <span className="text-status-waiting-foreground">
              {" "}
              · {needYou.length} {needYou.length === 1 ? "needs" : "need"} you
            </span>
          )}
          {project.local?.ahead ? <span> · {project.local.ahead} not pushed</span> : null}
        </span>
      </ChainOfThoughtHeader>
      <ChainOfThoughtContent list={false}>
        <div className="flex flex-col gap-3 pb-1 pl-1">
          <RepoDetails repo={project.repo} info={prs.repos?.[project.repo]} local={project.local} now={now} />
          {prs.error && <p className="text-[12px] text-destructive">GitHub: {prs.error}</p>}
          {!items.length && !prs.error && (
            <p className="text-[12px] text-subtle-foreground">No open PRs from you or waiting on your review.</p>
          )}
          {needYou.length > 0 && <PrList title="Need you" items={needYou} />}
          {rest.length > 0 && <PrList title={needYou.length ? "Other open PRs" : "Open PRs"} items={rest} />}
          {prs.checkedAt && (
            <p className="font-mono text-[11px] text-subtle-foreground tabular-nums">Checked {duration(now - prs.checkedAt)} ago</p>
          )}
        </div>
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}

/** The repo's own details, at the top of the PRs fold. */
export function RepoDetails({ repo, info, local, now }: { repo: string; info?: RepoInfo; local?: LocalRepo; now: number }) {
  const facts = [
    info && `${info.stars} ${info.stars === 1 ? "star" : "stars"}`,
    info && `${info.issues} open ${info.issues === 1 ? "issue" : "issues"}`,
    info?.pushedAt && `pushed ${duration(now - info.pushedAt).split(" ")[0]} ago`,
  ].filter(Boolean);
  // This folder's side: the branch, then what has not reached GitHub yet (in amber).
  const mine = [
    local?.branch && { text: local.branch },
    local?.ahead && { text: `${local.ahead} ${local.ahead === 1 ? "commit" : "commits"} not pushed`, warn: true },
    local?.git && local.branch && !local.upstream && { text: "branch not pushed", warn: true },
    local?.uncommitted && { text: `${local.uncommitted} uncommitted ${local.uncommitted === 1 ? "file" : "files"}` },
  ].filter((x): x is { text: string; warn?: boolean } => !!x);
  return (
    <section aria-label="Repo" className="flex flex-col gap-0.5 text-[12px]">
      <div className="flex min-w-0 items-baseline gap-2">
        <a
          href={info?.url ?? `https://github.com/${repo}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-w-0 items-center gap-0.5 rounded-sm font-mono text-[11px] text-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="truncate">{repo}</span>
          <ArrowUpRight size={12} strokeWidth={2} aria-hidden className="shrink-0 text-subtle-foreground" />
        </a>
        {info && (
          <span className="shrink-0 font-mono text-[11px] text-subtle-foreground">
            {info.private ? "private" : "public"}
            {info.license && ` · ${info.license}`}
          </span>
        )}
      </div>
      {info?.description && <p className="line-clamp-2 text-muted-foreground">{info.description}</p>}
      {facts.length > 0 && <p className="font-mono text-[11px] text-subtle-foreground tabular-nums">{facts.join(" · ")}</p>}
      {mine.length > 0 && (
        <p className="font-mono text-[11px] text-subtle-foreground tabular-nums">
          {mine.map((m, i) => (
            <span key={m.text}>
              {i > 0 && " · "}
              <span className={cn(m.warn && "text-status-waiting-foreground")}>{m.text}</span>
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

function PrList({ title, items }: { title: string; items: PullRequest[] }) {
  return (
    <section>
      <h3 className="mb-1 font-mono text-[11px] text-subtle-foreground">{title}</h3>
      <ul className="flex flex-col">
        {items.map((p) => (
          <li key={p.url}>
            <a
              href={p.url}
              target="_blank"
              rel="noreferrer"
              className="-mx-1.5 grid min-w-0 grid-cols-[14px_1fr] gap-x-2 rounded-md px-1.5 py-1 text-[12px] transition-[background-color] hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
            >
              <span className="mt-[2px]">
                <ChecksIcon checks={p.checks} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-foreground" title={p.title}>
                  {p.title}
                </span>
                <span className="flex min-w-0 gap-1.5 font-mono text-[11px] text-subtle-foreground">
                  <span className="shrink-0">#{p.number}</span>
                  {p.why && <span className="shrink-0 text-status-waiting-foreground">{p.why}</span>}
                  {!p.why && p.draft && <span className="shrink-0">draft</span>}
                  {!p.why && !p.draft && p.review === "required" && <span className="shrink-0">waiting for review</span>}
                  {p.role === "review" && p.author && <span className="min-w-0 truncate">by {p.author}</span>}
                  {p.role === "mine" && p.branch && <span className="min-w-0 truncate">{p.branch}</span>}
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

const CHECKS: Record<NonNullable<PullRequest["checks"]>, { icon: LucideIcon; label: string; className: string }> = {
  passed: { icon: Check, label: "Checks passed", className: "text-status-working" },
  failed: { icon: X, label: "Checks failed", className: "text-destructive" },
  running: { icon: LoaderCircle, label: "Checks running", className: "text-subtle-foreground animate-spin motion-reduce:animate-none" },
  none: { icon: CircleDashed, label: "No checks", className: "text-subtle-foreground" },
};

export function ChecksIcon({ checks = "none", size = 14 }: { checks?: PullRequest["checks"]; size?: number }) {
  const { icon: Icon, label, className } = CHECKS[checks];
  return <Icon size={size} strokeWidth={2} role="img" aria-label={label} className={cn("shrink-0", className)} />;
}
