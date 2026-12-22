// Services: processes that listen on a port, such as dev servers, with who
// started each one and how. A service whose session ended is a leftover: the
// list says so, so you can find what still runs and why.

import { Play, Server, Square } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { runningApp } from "../core/running.ts";
import type { LocalRun, Service, ServiceStarter, Session } from "../core/types.ts";
import { Creature } from "@/components/creature/creature";
import { LinkBadge } from "@/components/link-badge/link-badge";
import { cn } from "@/lib/utils";
import { duration, fullTime } from "./format.ts";
import { act } from "./Actions.tsx";
import { reveal } from "./reveal.ts";

const SHOW_PORTS = 2;
const demo = new URLSearchParams(location.search).has("demo");

/** Services left by a session that has ended: nothing will stop them on its own. */
const isLeftover = (s: Service) => s.stoppable && s.starter.kind === "agent" && !s.starter.alive;

export function Services({ items, now }: { items: Service[]; now: number }) {
  const [error, setError] = useState<string>();
  if (!items.length) {
    return (
      <p className="pl-1 text-[12px] text-subtle-foreground">
        Nothing is listening on a port right now. Dev servers show here, with the session or terminal that started them.
      </p>
    );
  }
  const leftovers = items.filter(isLeftover);
  const n = leftovers.length;
  return (
    <div className="pl-1">
      <div className="mb-2 flex min-w-0 items-center gap-2 font-mono text-[11px] text-subtle-foreground tabular-nums">
        <p title={`${items.length} running${n ? `, ${n} of them outlived the session that started ${n === 1 ? "it" : "them"}` : ""}`} className="min-w-0 truncate">
          {items.length} running
          {n > 0 && <span className="text-status-waiting-foreground"> · {n} outlived {n === 1 ? "its session" : "their sessions"}</span>}
        </p>
        <span className="flex-1" />
        {n > 0 && (
          <StopButton
            ids={leftovers.map((s) => s.id)}
            label={n === 1 ? "Stop it" : `Stop those ${n}`}
            confirm={`Confirm: stop ${n}`}
            title={`Stop the ${n === 1 ? "service" : `${n} services`} whose session has ended, with the processes ${n === 1 ? "it" : "they"} started:\n${leftovers.map((s) => `${s.name} ${s.ports.map((p) => `:${p}`).join(" ")}`).join("\n")}`}
            onError={setError}
          />
        )}
      </div>
      {error && (
        <p role="status" className="-mt-1 mb-2 text-[12px] text-status-waiting-foreground">
          {error}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {items.map((s) => (
          <ServiceRow key={s.id} service={s} now={now} />
        ))}
      </ul>
    </div>
  );
}

function ServiceRow({ service: s, now }: { service: Service; now: number }) {
  const [error, setError] = useState<string>();
  const shown = s.ports.slice(0, SHOW_PORTS);
  const hidden = s.ports.slice(SHOW_PORTS);
  return (
    <li className="min-w-0 text-[12px]">
      <div className="flex min-w-0 items-center gap-2">
        <p title={s.command} className="min-w-[3ch] truncate text-foreground">
          {s.name}
        </p>
        <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums">
          {shown.map((port) => (
            <LinkBadge key={port} href={`http://localhost:${port}`} title={`Open http://localhost:${port}`}>
              :{port}
            </LinkBadge>
          ))}
          {hidden.length > 0 && (
            <span title={`Also listens on ${hidden.map((p) => `:${p}`).join(", ")}`} className="text-subtle-foreground">
              +{hidden.length}
            </span>
          )}
        </span>
        {s.network && (
          <span
            title="Listens on every network interface, so other devices on your network can reach it"
            className="shrink-0 font-mono text-[11px] text-subtle-foreground"
          >
            network
          </span>
        )}
        <span className="flex-1" />
        <span title={`Started ${fullTime(s.startedAt)}`} className="shrink-0 font-mono text-[11px] text-subtle-foreground tabular-nums">
          {duration(now - s.startedAt)}
        </span>
        {s.stoppable && (
          <StopButton
            ids={[s.id]}
            label="Stop"
            confirm="Confirm stop"
            name={s.name}
            title={`Stop ${s.name} and the processes it started (SIGTERM, then SIGKILL after 3 seconds)`}
            onError={setError}
          />
        )}
      </div>
      <Who starter={s.starter} />
      <How service={s} />
      {s.cwd && (
        <p title={`${s.cwd}\nProcess ${s.pid}`} className="mt-0.5 truncate font-mono text-[11px] text-subtle-foreground">
          {home(s.cwd)}
        </p>
      )}
      {error && (
        <p role="status" className="mt-0.5 text-status-waiting-foreground">
          {error}
        </p>
      )}
    </li>
  );
}

/**
 * Stops services and every process under them. Two clicks, like the session's
 * Stop: a stopped server cannot be brought back from here.
 */
function StopButton(props: { ids: string[]; label: string; confirm: string; title: string; name?: string; onError: (m?: string) => void }) {
  const { ids, label, confirm, title, name, onError } = props;
  const [state, setState] = useState<"idle" | "armed" | "stopping">("idle");
  useEffect(() => {
    if (state !== "armed") return;
    const t = setTimeout(() => setState("idle"), 3000);
    return () => clearTimeout(t);
  }, [state]);

  async function click() {
    if (state === "stopping") return;
    if (state === "idle") return setState("armed");
    setState("stopping");
    onError(undefined);
    if (demo) return setState("idle");
    const res = await fetch("/api/service/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    }).catch(() => undefined);
    setState("idle");
    if (!res?.ok) {
      onError((res && (await res.text())) || "Could not reach the Ward server.");
      setTimeout(() => onError(undefined), 8000);
    }
  }

  return (
    <button
      type="button"
      onClick={click}
      aria-label={name ? (state === "armed" ? `Confirm: stop ${name}` : `Stop ${name}`) : undefined}
      title={title}
      className={cn(
        "relative -my-1 inline-flex h-6 shrink-0 items-center gap-1 self-center rounded-md px-1.5 font-mono text-[11px] transition-[background-color,color] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
        state === "idle" ? "text-subtle-foreground hover:bg-foreground/5 hover:text-foreground" : "bg-destructive/10 text-destructive",
      )}
    >
      <Square size={10} strokeWidth={2.5} aria-hidden />
      {state === "armed" ? confirm : state === "stopping" ? "Stopping…" : label}
    </button>
  );
}

/** Who started the service: a session (live or ended), you in a terminal, or launchd. */
function Who({ starter: st }: { starter: ServiceStarter }) {
  if (st.kind === "terminal") return <p className="text-muted-foreground">You, in {st.terminal}</p>;
  if (st.kind === "launchd") {
    return (
      <p title="Started by launchd, such as a login agent or a Homebrew service" className="truncate text-muted-foreground">
        launchd <span className="font-mono text-[11px]">{st.label}</span>
      </p>
    );
  }
  if (st.kind === "unknown") return <p className="text-muted-foreground">Started by something Ward cannot tell</p>;

  const name = st.title ?? (st.sessionId ? `session ${st.sessionId.slice(0, 8)}` : "a session");
  return (
    <p className="flex min-w-0 items-baseline gap-1.5 text-muted-foreground">
      <span title={st.agent} className="max-w-[45%] shrink-0 truncate">
        {st.agent}
      </span>
      <span aria-hidden className="shrink-0 text-subtle-foreground">·</span>
      {st.sessionKey ? (
        <button
          type="button"
          onClick={() => reveal(st.sessionKey!)}
          title={`${name}${st.jobId ? `\nJob ${st.jobId}` : ""}\nShow this session's card`}
          className="inline-flex min-w-0 items-baseline gap-1.5 rounded-sm text-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
        >
          <Creature hash={st.sessionKey} size={14} className="self-center" />
          <span className="truncate">{name}</span>
        </button>
      ) : (
        <span title={[name, st.jobId && `Job ${st.jobId}`, st.sessionId && `Session ${st.sessionId}`].filter(Boolean).join("\n")} className="min-w-0 truncate">
          {name}
        </span>
      )}
      {!st.alive && (
        <span
          title="The session that started it has ended, and the service still runs"
          className="shrink-0 text-status-waiting-foreground"
        >
          session ended
        </span>
      )}
    </p>
  );
}

/** How it was started: the tool call, else the command at the top of its process tree. */
function How({ service: s }: { service: Service }) {
  const call = s.starter.kind === "agent" ? s.starter.call : undefined;
  if (!call) {
    const ran = s.launch ?? s.command;
    const lost = s.starter.kind === "agent";
    return (
      <p
        title={lost ? `${ran}\n\nThe call that started it is not in the session's transcript any more.` : ran}
        className="mt-0.5 truncate font-mono text-[11px] text-subtle-foreground"
      >
        {lost ? "call not found · " : "ran · "}
        <span className="text-muted-foreground">{ran}</span>
      </p>
    );
  }
  const label = [
    call.tool,
    call.subagent && "in a subagent",
    call.background ? "in the background" : call.detached ? "detached" : undefined,
  ]
    .filter(Boolean)
    .join(", ");
  const why = call.background
    ? "Started with run_in_background: Claude Code tracks it as a background task of the session."
    : call.detached
      ? "Started with nohup, setsid or a trailing &, so it keeps running after the session ends."
      : undefined;
  const title = [call.description, why, call.command].filter(Boolean).join("\n\n");
  return (
    <p title={title} className="mt-0.5 truncate font-mono text-[11px] text-subtle-foreground">
      {label} · <span className="text-muted-foreground">{call.excerpt ?? call.command}</span>
    </p>
  );
}

function home(path: string) {
  return path.replace(/^\/Users\/[^/]+/, "~");
}

const All = createContext<Service[]>([]);
/** Services by the key of the live session that started them. */
const BySession = createContext<Map<string, Service[]>>(new Map());

export function SessionServicesProvider({ services, children }: { services: Service[]; children: ReactNode }) {
  const map = useMemo(() => {
    const m = new Map<string, Service[]>();
    for (const s of services) {
      const key = s.starter.kind === "agent" ? s.starter.sessionKey : undefined;
      if (key) m.set(key, [...(m.get(key) ?? []), s]);
    }
    return m;
  }, [services]);
  return (
    <All.Provider value={services}>
      <BySession.Provider value={map}>{children}</BySession.Provider>
    </All.Provider>
  );
}

/** The services a live session started. */
export function useSessionServices(sessionKey: string): Service[] {
  return useContext(BySession).get(sessionKey) ?? [];
}

/**
 * What runs for a session, on its card: the services it started and its own
 * project, however that was started. Each opens its first port in the browser.
 * While the project does not run, a button runs it.
 */
export function SessionServices({ session: s, nested, onError }: { session: Session; nested: boolean; onError: (m: string) => void }) {
  const started = useSessionServices(s.key);
  const all = useContext(All);
  // A session inside another leaves its project to its parent's card.
  const run = s.state === "ended" || nested ? undefined : s.run;
  const app = run ? runningApp(run, all) : [];
  const items = [...started, ...app.filter((v) => !started.some((o) => o.id === v.id))];
  const canRun = run && !app.length;
  if (!items.length && !canRun) return null;
  return (
    <ul aria-label="Running locally" className="mt-1.5 flex min-w-0 flex-wrap gap-1.5">
      {items.map((v) => (
        <li key={v.id} className="min-w-0">
          <ServiceChip service={v} shortcut={v.id === app[0]?.id} />
        </li>
      ))}
      {canRun && (
        <li>
          <RunButton session={s} run={run} onError={onError} />
        </li>
      )}
    </ul>
  );
}

/** A server that does not listen after this long has failed, or never will: its tab says why. */
const START_LIMIT = 30_000;

/** Runs the session's project in a new terminal tab. Once it listens on a port, its link takes this button's place. */
function RunButton({ session: s, run, onError }: { session: Session; run: LocalRun; onError: (m: string) => void }) {
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    if (!starting) return;
    const t = setTimeout(() => setStarting(false), START_LIMIT);
    return () => clearTimeout(t);
  }, [starting]);

  async function click() {
    setStarting(true);
    const error = await act(s.key, { action: "run" });
    if (error) {
      setStarting(false);
      onError(error);
    }
  }

  return (
    <button
      type="button"
      disabled={starting}
      onClick={click}
      data-shortcut="run"
      data-starting={starting || undefined}
      title={`Run this project on this Mac, in a new iTerm tab (l):\n\n${run.command}\n\nin ${home(run.dir)}`}
      className="pointer-events-auto relative inline-flex h-6 items-center gap-1 rounded-md border border-border px-1.5 text-[12px] text-muted-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:text-subtle-foreground disabled:hover:bg-transparent"
    >
      <Play size={11} strokeWidth={2} aria-hidden />
      {starting ? "Starting…" : "Run locally"}
    </button>
  );
}

function ServiceChip({ service: s, shortcut }: { service: Service; shortcut: boolean }) {
  const port = s.ports[0];
  const url = `http://localhost:${port}`;
  const others = s.ports.slice(1);
  const title = [
    `Open ${url}${shortcut ? " (l)" : ""}`,
    others.length > 0 && `Also listens on ${others.map((p) => `:${p}`).join(", ")}`,
    s.network && "Listens on every network interface",
    `\n${s.command}`,
    s.stoppable && "Stop it from Services at the top.",
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      title={title}
      data-shortcut={shortcut ? "run" : undefined}
      className="pointer-events-auto relative inline-flex h-6 max-w-full min-w-0 items-baseline gap-1.5 pt-[3px] rounded-md border border-border bg-background/60 px-1.5 text-[12px] text-muted-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring active:bg-foreground/10"
    >
      <Server size={12} strokeWidth={2} aria-hidden className="shrink-0 self-center" />
      <span className="min-w-0 truncate">{s.name}</span>
      <span className="shrink-0 font-mono text-[11px] tabular-nums">
        :{port}
        {others.length > 0 && <span className="text-subtle-foreground"> +{others.length}</span>}
      </span>
    </a>
  );
}
