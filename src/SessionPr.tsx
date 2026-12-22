import {
  Check, CircleDashed, CircleSlash, GitMerge, GitPullRequest, GitPullRequestClosed, LoaderCircle, MessageSquare, TriangleAlert, X,
  type LucideIcon,
} from "lucide-react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { branchKey, mergePrompt, prPrompt, toMerge, withoutPr } from "../core/pr.ts";
import type { BranchStatus, MergeVerdict, PrCheck, PrComment, PrDetail, Session } from "../core/types.ts";
import { ChainOfThought, ChainOfThoughtContent, ChainOfThoughtHeader } from "@/components/chain-of-thought/chain-of-thought";
import { LinkBadge } from "@/components/link-badge/link-badge";
import { cn } from "@/lib/utils";
import { act } from "./Actions.tsx";
import { count, duration, fullTime } from "./format.ts";
import { useOpen } from "./Progress.tsx";

const Branches = createContext<{ branches: Record<string, BranchStatus>; error?: string }>({ branches: {} });

/** Gives every card what GitHub says about the sessions' pushed branches. */
export function BranchesProvider({ branches, error, children }: { branches: Record<string, BranchStatus>; error?: string; children: ReactNode }) {
  return <Branches.Provider value={{ branches, error }}>{children}</Branches.Provider>;
}

/** The pull requests of the branches a session works on. */
export function useSessionPrs(s: Session) {
  const { branches } = useContext(Branches);
  return (s.branches ?? []).flatMap((b) => {
    const pr = branches[branchKey(b)]?.pr;
    return pr ? [{ branch: b.branch, pr }] : [];
  });
}

/**
 * Asks an idle session to open a pull request for its pushed branch. It shows
 * once the branch is on GitHub with commits its base does not have, and goes
 * when a PR holds them.
 */
export function CreatePrButton({ session: s, onError }: { session: Session; onError: (m: string) => void }) {
  const [sending, setSending] = useState(false);
  const { branches } = useContext(Branches);
  const prompt = prPrompt(s.branches, branches);
  if (!prompt) return null;
  const n = withoutPr(s.branches, branches).length;
  return (
    <button
      type="button"
      disabled={sending}
      onClick={async () => {
        setSending(true);
        const error = await act(s.key, { action: "reply", text: prompt });
        setSending(false);
        if (error) onError(error);
      }}
      title={`Ask Claude to open ${n === 1 ? "a pull request" : `${n} pull requests`}. It sends:\n\n${prompt}`}
      className="pointer-events-auto relative inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[12px] border-border text-muted-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:text-subtle-foreground"
    >
      <GitPullRequest size={11} strokeWidth={2} aria-hidden />
      {sending ? "Sending…" : n === 1 ? "Create PR" : `Create ${n} PRs`}
    </button>
  );
}

/**
 * Asks an idle session to merge its pull request, when GitHub allows it and
 * every check is done and ok. Two clicks, like Stop: a merge changes the
 * branch for everyone.
 */
export function MergeButton({ session: s, onError }: { session: Session; onError: (m: string) => void }) {
  const [state, setState] = useState<"idle" | "armed" | "sending">("idle");
  const { branches } = useContext(Branches);
  const prs = toMerge(s.branches, branches);
  const prompt = mergePrompt(prs);
  useEffect(() => {
    if (state !== "armed") return;
    const t = setTimeout(() => setState("idle"), 3000);
    return () => clearTimeout(t);
  }, [state]);
  // What you confirm is what you saw: a new commit or another PR asks again.
  useEffect(() => setState((now) => (now === "armed" ? "idle" : now)), [prompt]);
  if (!prompt) return null;
  const what = prs.length === 1 ? `#${prs[0]!.number}` : `${prs.length} PRs`;

  async function click() {
    if (state === "idle") return setState("armed");
    setState("sending");
    const error = await act(s.key, { action: "reply", text: prompt });
    setState("idle");
    if (error) onError(error);
  }

  return (
    <button
      type="button"
      disabled={state === "sending"}
      onClick={click}
      data-armed={state === "armed"}
      title={`Ask Claude to merge ${prs.map((p) => `#${p.number} into ${p.base}`).join(" and ")}. It sends:\n\n${prompt}`}
      className={cn(
        "pointer-events-auto relative inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[12px] transition-[background-color,color] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:text-subtle-foreground",
        state === "armed" ? "border-destructive/40 bg-destructive/10 text-destructive" : "border-border text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
      )}
    >
      <GitMerge size={11} strokeWidth={2} aria-hidden />
      {state === "sending" ? "Sending…" : state === "armed" ? `Confirm merge ${what}` : `Merge ${what}`}
    </button>
  );
}

/** One fold per pull request of the session's branches. */
export function PullRequests({ session: s, now }: { session: Session; now: number }) {
  const { error } = useContext(Branches);
  const prs = useSessionPrs(s);
  return (
    <>
      {prs.map(({ branch, pr }) => (
        <PullRequest key={pr.url} sessionKey={s.key} branch={branch} pr={pr} now={now} />
      ))}
      {error && !!s.branches?.length && <p className="mt-2 text-[12px] text-destructive">Pull requests: {error}</p>}
    </>
  );
}

const SHOW = 5;

/** A pull request: the header says if it can merge; inside are what stops it, its checks and its comments. */
function PullRequest({ sessionKey, branch, pr, now }: { sessionKey: string; branch: string; pr: PrDetail; now: number }) {
  const [open, setOpen] = useOpen(`ward.fold.pr.${sessionKey}.${pr.url}`, false);
  const [all, setAll] = useOpen(`ward.pr.all.${sessionKey}.${pr.url}`, false);
  const { verdict, checks, comments } = pr;
  const { icon: Icon, className } = look(verdict);
  const by = (state: PrCheck["state"]) => checks.filter((c) => c.state === state);
  const passed = by("passed").length;
  const listed = [...by("failed"), ...by("running")];
  const live = verdict.can !== "merged" && verdict.can !== "closed";
  const shown = all ? comments : comments.slice(0, SHOW);
  const unlisted = pr.commentCount - comments.length;

  return (
    <ChainOfThought open={open} onOpenChange={setOpen} className="mt-2">
      <ChainOfThoughtHeader className="pointer-events-auto w-full">
        <span className="shrink-0">PR #{pr.number}</span>
        <Icon size={12} strokeWidth={2} aria-hidden className={cn("ml-0.5 shrink-0", className)} />
        <span title={verdict.text} className={cn("max-w-[65%] shrink-0 truncate font-mono text-[11px]", className)}>{verdict.text}</span>
        {pr.commentCount > 0 && (
          <span className="min-w-0 truncate font-mono text-[11px] text-subtle-foreground tabular-nums">
            · {pr.commentCount} {pr.commentCount === 1 ? "comment" : "comments"}
          </span>
        )}
      </ChainOfThoughtHeader>
      <ChainOfThoughtContent list={false}>
        <div className="pointer-events-auto relative flex flex-col gap-3 pb-1 text-[12px]">
          <section aria-label="Pull request" className="flex flex-col gap-1">
            <p className="break-words text-foreground">{pr.title}</p>
            <div className="flex min-w-0 items-center gap-2 font-mono text-[11px] text-subtle-foreground tabular-nums">
              <LinkBadge href={pr.url}>Open #{pr.number}</LinkBadge>
              <span className="min-w-0 truncate" title={`${branch} into ${pr.base}, in ${pr.repo}`}>
                {branch} → {pr.base}
              </span>
              <span className="shrink-0">
                +{count(pr.additions)} −{count(pr.deletions)}
              </span>
            </div>
            {verdict.reasons.length > 0 && (
              <p className="text-muted-foreground">{verdict.reasons.join(" · ")}</p>
            )}
          </section>

          {live && (
            <section aria-label="Checks">
              <h4 className="font-mono text-[11px] text-subtle-foreground tabular-nums">
                {checks.length === 0 ? "No checks" : `Checks · ${passed} of ${checks.length - by("skipped").length} passed`}
              </h4>
              {listed.length > 0 && (
                <ul className="mt-1 flex flex-col gap-0.5">
                  {listed.map((c, i) => (
                    <CheckRow key={`${i}-${c.name}`} check={c} />
                  ))}
                </ul>
              )}
            </section>
          )}

          {comments.length > 0 ? (
            <section aria-label="Comments">
              <h4 className="font-mono text-[11px] text-subtle-foreground">Reviews and comments</h4>
              <ul className="mt-1 flex flex-col gap-2">
                {shown.map((c) => (
                  <CommentRow key={c.id} comment={c} now={now} />
                ))}
              </ul>
              {comments.length > SHOW && (
                <button
                  type="button"
                  onClick={() => setAll(!all)}
                  className="mt-1.5 min-h-6 rounded-sm font-mono text-[11px] text-muted-foreground transition-[color] hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {all ? "Show fewer" : `Show all ${comments.length}`}
                </button>
              )}
              {unlisted > 0 && (all || comments.length <= SHOW) && (
                <p className="mt-1.5 text-[11px] text-subtle-foreground">{unlisted} older on GitHub</p>
              )}
            </section>
          ) : (
            live && <p className="text-subtle-foreground">No reviews or comments yet.</p>
          )}
        </div>
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}

/** The verdict's icon and colour: green to merge, amber when there is something to fix, grey while it waits on others. */
function look({ can, needsYou }: MergeVerdict): { icon: LucideIcon; className: string } {
  if (can === "merged") return { icon: GitMerge, className: "text-muted-foreground" };
  if (can === "closed") return { icon: GitPullRequestClosed, className: "text-muted-foreground" };
  if (can === "yes") return { icon: Check, className: "text-status-working" };
  if (can === "wait") return { icon: CircleDashed, className: "text-muted-foreground" };
  return needsYou
    ? { icon: TriangleAlert, className: "text-status-waiting-foreground" }
    : { icon: CircleSlash, className: "text-muted-foreground" };
}

function CheckRow({ check: c }: { check: PrCheck }) {
  const failed = c.state === "failed";
  const Icon = failed ? X : LoaderCircle;
  const row = (
    <>
      <Icon
        size={12}
        strokeWidth={2}
        role="img"
        aria-label={failed ? "Failed" : "Running"}
        className={cn("shrink-0", failed ? "text-destructive" : "animate-spin text-subtle-foreground motion-reduce:animate-none")}
      />
      <span className="min-w-0 truncate" title={c.name}>
        {c.name}
      </span>
    </>
  );
  const className = "flex min-h-6 min-w-0 items-center gap-1.5 text-foreground";
  return (
    <li>
      {c.url ? (
        <a
          href={c.url}
          target="_blank"
          rel="noreferrer"
          className={cn(className, "-mx-1.5 rounded-md px-1.5 transition-[background-color] hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring")}
        >
          {row}
        </a>
      ) : (
        <span className={className}>{row}</span>
      )}
    </li>
  );
}

const KINDS: Record<PrComment["kind"], { icon: LucideIcon; label?: string; className: string }> = {
  comment: { icon: MessageSquare, className: "text-subtle-foreground" },
  review: { icon: MessageSquare, label: "reviewed", className: "text-subtle-foreground" },
  approved: { icon: Check, label: "approved", className: "text-status-working" },
  changes: { icon: TriangleAlert, label: "requested changes", className: "text-status-waiting-foreground" },
  thread: { icon: MessageSquare, label: "unresolved", className: "text-status-waiting-foreground" },
};

/** One review, comment or unresolved thread. The whole row opens it on GitHub. */
function CommentRow({ comment: c, now }: { comment: PrComment; now: number }) {
  const { icon: Icon, label, className } = KINDS[c.kind];
  return (
    <li>
      <a
        href={c.url}
        target="_blank"
        rel="noreferrer"
        title={c.text || undefined}
        className="-mx-1.5 grid min-w-0 grid-cols-[14px_1fr_auto] gap-x-2 rounded-md px-1.5 py-0.5 transition-[background-color] hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
      >
        <Icon size={12} strokeWidth={2} aria-hidden className={cn("mt-[3px]", className)} />
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="min-w-0 truncate font-medium text-foreground">{c.author}</span>
          {label && <span className={cn("shrink-0 font-mono text-[11px]", className)}>{label}</span>}
        </span>
        <span title={fullTime(c.at)} className="font-mono text-[11px] text-subtle-foreground tabular-nums">
          {duration(now - c.at)}
        </span>
        <span className="col-start-2 col-end-4 min-w-0">
          {c.where && (
            <span className="block truncate font-mono text-[11px] text-subtle-foreground" title={c.where}>
              {c.where}
              {c.replies ? ` · ${c.replies} ${c.replies === 1 ? "reply" : "replies"}` : ""}
            </span>
          )}
          {c.text && <span className="line-clamp-3 break-words text-muted-foreground">{c.text}</span>}
        </span>
      </a>
    </li>
  );
}
