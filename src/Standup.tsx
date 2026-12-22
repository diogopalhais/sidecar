// Standup: the last two days in one place, per project. What shipped comes
// first, then what is still open, what each session worked on, and what Claude
// left for later. Built by core/standup.ts when the window asks.

import { Check, Clock, Copy, GitPullRequest, HardDrive } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { localWork, standupText } from "../core/standup-text.ts";
import type { Session, Standup, StandupProject } from "../core/types.ts";
import { Creature, poseOf } from "@/components/creature/creature";
import { cn } from "@/lib/utils";
import { demoStandup } from "./demo.ts";
import { fullTime, time } from "./format.ts";
import { note } from "./Keyboard.tsx";
import { reveal } from "./reveal.ts";

/** Asked for when the page loads, when the panel opens, and then every minute while it is open (every 10 when not). */
export function useStandup(demo: boolean, open: boolean) {
  const [data, setData] = useState<Standup>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (demo) return setData(demoStandup(Date.now()));
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      const res = await fetch("/api/standup").catch(() => undefined);
      const next = res?.ok ? ((await res.json().catch(() => undefined)) as Standup | undefined) : undefined;
      if (stop) return;
      if (next) setData(next);
      setError(next ? undefined : "Could not read the last two days. Trying again in a minute.");
      timer = setTimeout(load, open || !next ? 60_000 : 10 * 60_000);
    };
    void load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [demo, open]);
  return { data, error };
}

const n = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

export function StandupPanel({ data, error, sessions, now }: { data?: Standup; error?: string; sessions: Session[]; now: number }) {
  if (!data) return <p className="pl-1 text-[12px] text-subtle-foreground">{error ?? "Reading the last two days…"}</p>;
  const shipped = data.projects.flatMap((p) => p.shipped);
  const prs = shipped.filter((s) => s.number).length;
  const commits = shipped.length - prs;
  const what = [prs > 0 && n(prs, "pull request"), commits > 0 && n(commits, "commit")].filter(Boolean).join(" and ");

  async function copy() {
    note((await copyText(standupText(data!))) ? "Standup copied" : "Could not copy the standup");
  }

  return (
    <div className="pl-1">
      <div className="flex min-w-0 items-center gap-2 text-[12px]">
        <p title={`Since ${fullTime(data.since)}`} className="min-w-0 flex-1 text-muted-foreground tabular-nums">
          <span className="font-medium text-foreground">{what ? `Shipped ${what}` : "Nothing shipped"}</span> in the last two days
        </p>
        {data.projects.length > 0 && (
          <button
            type="button"
            onClick={copy}
            title="Copy as text, to paste in a chat"
            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-border px-1.5 text-[12px] text-muted-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
          >
            <Copy size={11} strokeWidth={2} aria-hidden />
            Copy
          </button>
        )}
      </div>
      {data.error && <p className="mt-1 text-[12px] text-status-waiting-foreground">Pull requests are missing: {data.error}</p>}
      <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] items-start gap-x-8 gap-y-5">
        {data.projects.map((p) => (
          <ProjectStandup key={p.key} project={p} sessions={sessions} now={now} />
        ))}
      </div>
    </div>
  );
}

function ProjectStandup({ project: p, sessions, now }: { project: StandupProject; sessions: Session[]; now: number }) {
  const local = localWork(p);
  return (
    <section aria-label={p.name} className="min-w-0">
      <h3 title={p.repo ?? p.key} className="truncate font-mono text-[11px] font-medium text-foreground">
        {p.name}
      </h3>
      <Part name="Shipped">
        {p.shipped.map((x) => (
          <Item key={x.url ?? `${x.at}${x.title}`} icon={<Check size={11} strokeWidth={2.5} className="text-status-working" />} at={x.at} now={now}>
            <Title {...x} />
          </Item>
        ))}
      </Part>
      <Part name="Open">
        {[
          ...p.open.map((x) => (
            <Item key={x.url} icon={<GitPullRequest size={11} strokeWidth={2} />} at={x.at} now={now}>
              <Title {...x} title={x.draft ? `${x.title} (draft)` : x.title} />
            </Item>
          )),
          ...(local
            ? [
                <Item key="local" icon={<HardDrive size={11} strokeWidth={2} />}>
                  <span className="text-foreground">{local}</span>
                </Item>,
              ]
            : []),
        ]}
      </Part>
      <Part name="Worked on">
        {p.sessions.map((x) => {
          const live = sessions.find((s) => s.sessionId === x.id && s.state !== "ended");
          return (
            <Item key={x.id} icon={live ? <Creature hash={live.key} pose={poseOf(live.state)} size={14} still /> : undefined} at={x.at} now={now}>
              {live ? (
                <button
                  type="button"
                  onClick={() => reveal(live.key)}
                  title={`${x.title}\nShow this session's card`}
                  className="block max-w-full truncate rounded-sm text-left text-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                >
                  {x.title}
                </button>
              ) : (
                <span title={x.title} className="block truncate text-foreground">
                  {x.title}
                </span>
              )}
              {x.text && (
                <span title={x.text} className="line-clamp-2 break-words text-muted-foreground">
                  {x.text}
                </span>
              )}
            </Item>
          );
        })}
      </Part>
      <Part name="Left for later">
        {p.later.map((x) => (
          <Item key={`${x.at}${x.title}`} icon={<Clock size={11} strokeWidth={2} />} at={x.at} now={now}>
            <span title={x.title} className="block truncate text-foreground">
              {x.title}
            </span>
          </Item>
        ))}
      </Part>
    </section>
  );
}

const SHOW = 5;

/** One list of a project, cut to the newest five until you ask for the rest. */
function Part({ name, children }: { name: string; children: ReactNode[] }) {
  const [all, setAll] = useState(false);
  if (!children.length) return null;
  const hidden = children.length - SHOW;
  return (
    <div className="mt-1.5">
      <h4 className="text-[11px] leading-4 text-subtle-foreground">{name}</h4>
      <ul className="mt-0.5 flex flex-col gap-1">{all ? children : children.slice(0, SHOW)}</ul>
      {hidden > 0 && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="mt-0.5 -ml-1 h-6 rounded-md px-1 text-[12px] text-muted-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
        >
          {all ? "Show fewer" : `Show ${hidden} more`}
        </button>
      )}
    </div>
  );
}

function Item({ icon, at, now, children }: { icon?: ReactNode; at?: number; now?: number; children: ReactNode }) {
  return (
    <li className="grid min-w-0 grid-cols-[14px_minmax(0,1fr)_auto] gap-x-1.5 text-[12px] leading-[18px]">
      <span aria-hidden className="flex h-[18px] items-center justify-center text-subtle-foreground">
        {icon ?? <span className="size-1 rounded-full bg-current" />}
      </span>
      <div className="min-w-0">{children}</div>
      {at !== undefined && now !== undefined && (
        <span title={fullTime(at)} className="font-mono text-[11px] whitespace-nowrap text-subtle-foreground tabular-nums">
          {when(at, now)}
        </span>
      )}
    </li>
  );
}

function Title({ title, url, number }: { title: string; url?: string; number?: number }) {
  const body = (
    <>
      <span className="min-w-0 truncate">{title}</span>
      {number && <span className="shrink-0 font-mono text-[11px] text-subtle-foreground tabular-nums">#{number}</span>}
    </>
  );
  const className = "flex min-w-0 items-baseline gap-1.5 text-foreground";
  if (!url) return <span title={title} className={className}>{body}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      title={`${title}\nOpen on GitHub`}
      className={cn(className, "rounded-sm underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring")}
    >
      {body}
    </a>
  );
}

const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short" });

/** The time today; the day and time before that. */
function when(at: number, now: number) {
  return new Date(at).toDateString() === new Date(now).toDateString() ? time(at) : `${weekday.format(at)} ${time(at)}`;
}

/** The clipboard API needs a secure page, which some browsers do not count a .localhost name as. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const from = document.activeElement as HTMLElement | null;
    const area = Object.assign(document.createElement("textarea"), { value: text });
    area.style.cssText = "position:fixed;opacity:0";
    document.body.append(area);
    area.select();
    const done = document.execCommand("copy");
    area.remove();
    from?.focus();
    return done;
  }
}
