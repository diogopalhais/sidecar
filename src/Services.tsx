// Services: processes that listen on a port, such as dev servers, with who
// started each one and how. A service whose session ended is a leftover: the
// list says so, so you can find what still runs and why.

import { Square } from "lucide-react";
import { useEffect, useState } from "react";
import type { Service, ServiceStarter } from "../core/types.ts";
import { AgentAvatar } from "@/components/agent-avatar/agent-avatar";
import { cn } from "@/lib/utils";
import { duration, fullTime } from "./format.ts";
import { reveal } from "./reveal.ts";

const SHOW_PORTS = 3;

export function Services({ items, now }: { items: Service[]; now: number }) {
  if (!items.length) {
    return (
      <p className="pl-1 text-[12px] text-subtle-foreground">
        Dev servers and other processes that listen on a port show here, with the session or terminal that started them.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-3 pl-1">
      {items.map((s) => (
        <ServiceRow key={s.id} service={s} now={now} />
      ))}
    </ul>
  );
}

function ServiceRow({ service: s, now }: { service: Service; now: number }) {
  const [error, setError] = useState<string>();
  const shown = s.ports.slice(0, SHOW_PORTS);
  const hidden = s.ports.slice(SHOW_PORTS);
  return (
    <li className="min-w-0 text-[12px]">
      <div className="flex min-w-0 items-baseline gap-2">
        <p title={s.command} className="min-w-0 truncate text-foreground">
          {s.name}
        </p>
        <span className="flex shrink-0 items-baseline gap-1.5 font-mono text-[11px] tabular-nums">
          {shown.map((port) => (
            <a
              key={port}
              href={`http://localhost:${port}`}
              target="_blank"
              rel="noreferrer"
              title={`Open http://localhost:${port}`}
              className="inline-flex h-6 items-center rounded-sm text-muted-foreground underline-offset-2 transition-[color] hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
            >
              :{port}
            </a>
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
        {s.stoppable && <StopService service={s} onError={setError} />}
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
 * Stops the service and every process under it. Two clicks, like the session's
 * Stop: a stopped server cannot be brought back from here.
 */
function StopService({ service: s, onError }: { service: Service; onError: (m?: string) => void }) {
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
    if (new URLSearchParams(location.search).has("demo")) return setState("idle");
    const res = await fetch(`/api/service/stop?id=${encodeURIComponent(s.id)}`, { method: "POST" }).catch(() => undefined);
    setState("idle");
    if (!res?.ok) {
      onError((res && (await res.text())) || "Could not reach the Sidecar server.");
      setTimeout(() => onError(undefined), 5000);
    }
  }

  return (
    <button
      type="button"
      onClick={click}
      aria-label={state === "armed" ? `Confirm: stop ${s.name}` : `Stop ${s.name}`}
      title={`Stop ${s.name} and the processes it started (SIGTERM, then SIGKILL after 3 seconds)`}
      className={cn(
        "relative -my-1 inline-flex h-6 shrink-0 items-center gap-1 self-center rounded-md px-1.5 font-mono text-[11px] transition-[background-color,color] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
        state === "idle" ? "text-subtle-foreground hover:bg-foreground/5 hover:text-foreground" : "bg-destructive/10 text-destructive",
      )}
    >
      <Square size={10} strokeWidth={2.5} aria-hidden />
      {state === "armed" ? "Confirm stop" : state === "stopping" ? "Stopping…" : "Stop"}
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
  if (st.kind === "unknown") return <p className="text-muted-foreground">Started by something Sidecar cannot tell</p>;

  const name = st.title ?? (st.sessionId ? `session ${st.sessionId.slice(0, 8)}` : "a session");
  return (
    <p className="flex min-w-0 items-baseline gap-1.5 text-muted-foreground">
      <span className="shrink-0">{st.agent}</span>
      <span aria-hidden className="shrink-0 text-subtle-foreground">·</span>
      {st.sessionKey ? (
        <button
          type="button"
          onClick={() => reveal(st.sessionKey!)}
          title={`${name}\nShow this session's card`}
          className="inline-flex min-w-0 items-baseline gap-1.5 rounded-sm text-foreground underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
        >
          <AgentAvatar hash={st.sessionKey} size={12} className="shrink-0 self-center" />
          <span className="truncate">{name}</span>
        </button>
      ) : (
        <span title={st.sessionId ? `${name}\nSession ${st.sessionId}` : name} className="min-w-0 truncate">
          {name}
        </span>
      )}
      {st.jobId && <span className="shrink-0 font-mono text-[11px] text-subtle-foreground">job {st.jobId}</span>}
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
