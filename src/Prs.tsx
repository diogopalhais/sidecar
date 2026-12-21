import { Check, CircleDashed, LoaderCircle, X, type LucideIcon } from "lucide-react";
import { useEffect } from "react";
import type { LocalRepo, Project, PullRequest, PullRequests, RepoInfo } from "../core/types.ts";
import { LinkBadge } from "@/components/link-badge/link-badge";
import { cn } from "@/lib/utils";
import { duration } from "./format.ts";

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

/** What the Repo tab's label needs: the default branch's checks and the PRs, and how many wait on you. */
export function prStats(project: Project, prs: PullRequests) {
  const items = project.repo ? prs.items.filter((p) => p.repo === project.repo) : [];
  return {
    items,
    needYou: items.filter((p) => p.needsYou),
    branch: project.repo ? prs.branches[project.repo] : undefined,
  };
}

/** A project's repo on GitHub: its details, the default branch's checks, then the PRs that are yours or wait on your review. */
export function RepoPanel({ project, prs, now }: { project: Project; prs: PullRequests; now: number }) {
  if (!project.repo) return null;
  const { items, needYou, branch } = prStats(project, prs);
  const rest = items.filter((p) => !p.needsYou);
  return (
    <div className="flex flex-col gap-3 px-2 pb-1">
      <RepoDetails repo={project.repo} info={prs.repos?.[project.repo]} local={project.local} now={now} />
      {branch && (
        <p className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] text-subtle-foreground">
          <ChecksIcon checks={branch.checks} size={12} />
          <span className="truncate text-foreground">{branch.name}</span>
          <span className="shrink-0">{CHECKS[branch.checks].label.toLowerCase()}</span>
        </p>
      )}
      {prs.error && <p className="text-[12px] text-destructive">GitHub: {prs.error}</p>}
      {!prs.checkedAt && !items.length && !prs.error && <p className="text-[12px] text-subtle-foreground">Checking GitHub…</p>}
      {prs.checkedAt && !items.length && !prs.error && (
        <p className="text-[12px] text-subtle-foreground">No open PRs from you or waiting on your review.</p>
      )}
      {needYou.length > 0 && <PrList title="Need you" items={needYou} />}
      {rest.length > 0 && <PrList title={needYou.length ? "Other open PRs" : "Open PRs"} items={rest} />}
      {prs.checkedAt && <p className="font-mono text-[11px] text-subtle-foreground tabular-nums">Checked {duration(now - prs.checkedAt)} ago</p>}
    </div>
  );
}

/** The repo's own details, at the top of the Repo tab. */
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
      <div className="flex min-w-0 items-center gap-2">
        <LinkBadge href={info?.url ?? `https://github.com/${repo}`} className="shrink text-foreground">
          {repo}
        </LinkBadge>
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
