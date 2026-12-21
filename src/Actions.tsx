import { CloudUpload, CornerDownLeft, LogOut, MessageSquare, Shrink, Square } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { syncPrompt, toSync } from "../core/sync.ts";
import type { Session } from "../core/types.ts";
import { cn } from "@/lib/utils";
import { useSessionServices } from "./Services.tsx";

const demo = new URLSearchParams(location.search).has("demo");

/** Sends an action to the server. Resolves to an error message, or undefined when it worked. */
export async function act(key: string, body: object): Promise<string | undefined> {
  if (demo) return undefined;
  const res = await fetch(`/api/act?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => undefined);
  if (res?.ok) return undefined;
  return (res && (await res.text())) || "Could not reach the Ward server.";
}

const FREE_TEXT = /^(type something|chat about this|other\b)/i;

/** The choices of the prompt on the session's screen, as buttons. A click picks that option in the terminal. */
export function MenuChoices({ session: s, onError, onJump }: { session: Session; onError: (m: string) => void; onJump: () => void }) {
  const [sending, setSending] = useState<number>();
  const menu = s.menu;
  // A new menu on screen clears the sent state.
  const shape = menu ? menu.options.map((o) => o.label).join("|") : "";
  useEffect(() => setSending(undefined), [shape]);
  if (!menu) return null;

  async function choose(index: number, label: string) {
    setSending(index);
    const error = await act(s.key, { action: "choose", index, label });
    if (error) {
      setSending(undefined);
      onError(error);
    }
  }

  return (
    <ol aria-label={menu.question ?? "Choices"} className="pointer-events-auto relative mt-2 flex flex-col gap-1">
      {menu.options.map((o, i) => {
        const free = FREE_TEXT.test(o.label);
        return (
          <li key={`${i}-${o.label}`}>
            <button
              type="button"
              disabled={sending !== undefined}
              data-shortcut="option"
              data-label={o.label}
              onClick={() => (free ? onJump() : choose(i, o.label))}
              title={[o.label, o.detail].filter(Boolean).join("\n")}
              className={cn(
                "grid w-full min-w-0 grid-cols-[1.25rem_1fr] items-baseline gap-x-1 rounded-md border border-border bg-card px-2 py-1.5 text-left text-[12px] transition-[background-color,border-color] hover:border-foreground/25 hover:bg-foreground/[0.03] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:cursor-default",
                sending === i && "border-ring",
                sending !== undefined && sending !== i && "text-subtle-foreground",
              )}
            >
              <span className="font-mono text-[11px] text-subtle-foreground tabular-nums">{i + 1}</span>
              <span className="min-w-0">
                <span className="block truncate text-foreground">
                  {free ? "Answer in the terminal" : o.label}
                  {sending === i && <span className="text-subtle-foreground"> · sending…</span>}
                </span>
                {o.detail && !free && <span className="block truncate text-muted-foreground">{o.detail}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** A small button that stops the session's turn, like pressing Esc. It asks once before it acts. */
export function StopButton({ session: s, onError }: { session: Session; onError: (m: string) => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);

  async function click() {
    if (!armed) return setArmed(true);
    setArmed(false);
    const error = await act(s.key, { action: "stop" });
    if (error) onError(error);
  }

  return (
    <button
      type="button"
      onClick={click}
      data-shortcut="stop"
      data-armed={armed}
      title="Stop this turn, like pressing Esc in the terminal (.)"
      className={cn(
        "pointer-events-auto relative inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[12px] transition-[background-color,color] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
        armed ? "border-destructive/40 bg-destructive/10 text-destructive" : "border-border text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
      )}
    >
      <Square size={10} strokeWidth={2.5} aria-hidden />
      {armed ? "Confirm stop" : "Stop"}
    </button>
  );
}

/**
 * Ends an idle session when its work is done: runs /exit, stops its background
 * tasks and the services it started, and the card goes once the session ends.
 * Two clicks, like Stop. The tooltip names what it stops and what stays: files
 * not committed or pushed.
 */
export function CloseButton({ session: s, onError }: { session: Session; onError: (m: string) => void }) {
  const [state, setState] = useState<"idle" | "armed" | "closing">("idle");
  const services = useSessionServices(s.key);
  useEffect(() => {
    if (state !== "armed") return;
    const t = setTimeout(() => setState("idle"), 3000);
    return () => clearTimeout(t);
  }, [state]);

  async function click() {
    if (state === "closing") return;
    if (state === "idle") return setState("armed");
    setState("closing");
    const error = await act(s.key, { action: "close" });
    if (error) {
      setState("idle");
      onError(error);
    }
  }

  const { uncommitted, ahead } = toSync(s.files);
  const stops = services.map((v) => `${v.name}${v.ports[0] ? ` :${v.ports[0]}` : ""}`);
  const stays = [
    uncommitted.length > 0 && `${uncommitted.length} uncommitted ${uncommitted.length === 1 ? "file" : "files"}`,
    ahead > 0 && `${ahead} unpushed ${ahead === 1 ? "commit" : "commits"}`,
  ].filter(Boolean);
  const title = [
    "Close this session: run /exit, which also stops its background tasks. The tab stays open at its shell, and claude --resume opens the conversation again.",
    stops.length > 0 && `Stops the ${stops.length === 1 ? "service" : "services"} it started: ${stops.join(", ")}.`,
    stays.length > 0 && `Stays as it is: ${stays.join("; ")}.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return (
    <button
      type="button"
      onClick={click}
      data-armed={state === "armed"}
      aria-label={state === "armed" ? `Confirm: close ${s.title}` : `Close ${s.title}`}
      title={title}
      className={cn(
        "pointer-events-auto relative inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[12px] transition-[background-color,color] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
        state === "armed" ? "border-destructive/40 bg-destructive/10 text-destructive" : "border-border text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
      )}
    >
      <LogOut size={11} strokeWidth={2} aria-hidden />
      {state === "armed" ? "Confirm close" : state === "closing" ? "Closing…" : "Close"}
    </button>
  );
}

/** A field to send the next message to an idle session. */
export function ReplyBox({ session: s, onError, onClose }: { session: Session; onError: (m: string) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => input.current?.focus(), []);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    const error = await act(s.key, { action: "reply", text });
    setSending(false);
    if (error) onError(error);
    else {
      setText("");
      onClose();
    }
  }

  return (
    <form onSubmit={send} className="pointer-events-auto relative mt-2 flex items-end gap-1.5">
      <label className="sr-only" htmlFor={`reply-${s.key}`}>
        Reply to {s.title}
      </label>
      <textarea
        ref={input}
        id={`reply-${s.key}`}
        rows={1}
        value={text}
        disabled={sending}
        aria-label={`Reply to ${s.title}`}
        placeholder="Reply… (Esc to close)"
        onChange={(e) => {
          setText(e.target.value);
          const el = e.target;
          el.style.height = "auto";
          el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) void send(e);
          if (e.key === "Escape") onClose();
        }}
        className="min-h-7 min-w-0 flex-1 resize-none rounded-md border border-border bg-card px-2 py-[5px] text-[12px] leading-4 text-foreground placeholder:text-subtle-foreground focus-visible:border-ring focus-visible:outline-none disabled:text-subtle-foreground"
      />
      <button
        type="submit"
        disabled={!text.trim() || sending}
        aria-label="Send"
        title="Send (Enter). Shift+Enter adds a line."
        className="grid size-7 shrink-0 place-items-center rounded-md border border-border bg-card text-muted-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:text-subtle-foreground disabled:hover:bg-card"
      >
        <CornerDownLeft size={13} strokeWidth={2} aria-hidden />
      </button>
    </form>
  );
}

/** A small button that opens the reply field. */
export function ReplyButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-shortcut="reply"
      title="Write a reply to this session (r)"
      className="pointer-events-auto relative inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[12px] border-border text-muted-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
    >
      <MessageSquare size={11} strokeWidth={2} aria-hidden />
      Reply
    </button>
  );
}

/**
 * Asks an idle session to commit the files it changed and push its branch.
 * Claude writes the message and follows the repo's rules, in the session where you can watch.
 */
export function SyncButton({ session: s, onError }: { session: Session; onError: (m: string) => void }) {
  const [sending, setSending] = useState(false);
  const { uncommitted, ahead, any } = toSync(s.files);
  const prompt = syncPrompt(s.files ?? { edited: [] });
  if (!any || !prompt) return null;
  const n = uncommitted.length;
  const what = [
    n > 0 && `commit ${n} ${n === 1 ? "file" : "files"}`,
    ahead > 0 ? `push ${ahead} ${ahead === 1 ? "commit" : "commits"}` : "push",
  ]
    .filter(Boolean)
    .join(" and ");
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
      title={`Ask Claude to ${what}. It sends:\n\n${prompt}`}
      className="pointer-events-auto relative inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[12px] border-border text-muted-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:text-subtle-foreground"
    >
      <CloudUpload size={11} strokeWidth={2} aria-hidden />
      {sending ? "Sending…" : n > 0 ? "Commit and push" : "Push"}
    </button>
  );
}

/** Runs /compact in an idle session whose context is nearly full. */
export function CompactButton({ session: s, onError }: { session: Session; onError: (m: string) => void }) {
  const [sending, setSending] = useState(false);
  return (
    <button
      type="button"
      disabled={sending}
      onClick={async () => {
        setSending(true);
        const error = await act(s.key, { action: "compact" });
        setSending(false);
        if (error) onError(error);
      }}
      title="Run /compact: Claude Code summarises the conversation to free context"
      className="pointer-events-auto relative inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[12px] border-status-waiting/40 text-status-waiting-foreground transition-[background-color] hover:bg-status-waiting/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:text-subtle-foreground"
    >
      <Shrink size={11} strokeWidth={2} aria-hidden />
      {sending ? "Compacting…" : "Compact"}
    </button>
  );
}

/**
 * The next step Claude asked you to approve: a short summary of what accepting
 * will do (made by Haiku), Claude's own question, and a quick Ok. The
 * summary opens the session's pane, to read the full reply.
 */
export function Suggestion({
  session: s,
  replying,
  onReply,
  onJump,
  onError,
}: {
  session: Session;
  replying: boolean;
  onReply: () => void;
  onJump: () => void;
  onError: (m: string) => void;
}) {
  const [sending, setSending] = useState(false);
  if (!s.suggestion) return null;
  const proposal = typeof s.proposal === "object" ? s.proposal : undefined;

  async function accept() {
    setSending(true);
    const error = await act(s.key, { action: "reply", text: "yes" });
    setSending(false);
    if (error) onError(error);
  }

  return (
    <div className="pointer-events-auto relative mt-2 rounded-md border border-border bg-card px-2.5 py-2">
      <button
        type="button"
        onClick={onJump}
        title={`Claude asks: ${s.suggestion}\n\nClick to open in ${s.terminal} and read the full reply`}
        className="group block w-full rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {proposal ? (
          <>
            <span className="block text-[12px] leading-[18px] font-medium text-foreground transition-[color] group-hover:text-primary">
              {proposal.title}
            </span>
            {proposal.steps.length > 0 && (
              <ul className="mt-1 flex flex-col gap-0.5">
                {proposal.steps.map((step, i) => (
                  <li key={i} className="flex gap-1.5 text-[12px] leading-[18px] text-muted-foreground">
                    <span aria-hidden className="mt-[7px] size-1 shrink-0 rounded-full bg-current opacity-70" />
                    <span className="min-w-0">{step}</span>
                  </li>
                ))}
              </ul>
            )}
            <span className="mt-1.5 block truncate text-[11px] text-subtle-foreground">Claude asks: {s.suggestion}</span>
          </>
        ) : (
          <>
            <span className="line-clamp-2 text-[12px] leading-[18px] text-foreground transition-[color] group-hover:text-primary">
              {s.suggestion}
            </span>
            {s.proposal === "pending" && <span className="mt-1 block text-[11px] text-subtle-foreground">Summarising what this will do…</span>}
          </>
        )}
      </button>
      <div className="mt-2 flex items-center gap-1.5">
        <button
          type="button"
          disabled={sending}
          onClick={accept}
          data-shortcut="ok"
          title='Replies "yes": Claude goes ahead with the suggested next step (a)'
          className="inline-flex h-7 items-center rounded-md bg-primary px-2.5 text-[12px] font-medium text-primary-foreground transition-[background-color] hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:bg-primary/60"
        >
          {sending ? "Sending…" : "Ok"}
        </button>
        {!replying && (
          <button
            type="button"
            onClick={onReply}
            data-shortcut="reply"
            title="Write a reply instead (r)"
            className="inline-flex h-7 items-center rounded-md border border-border px-2.5 text-[12px] text-muted-foreground transition-[background-color,color] hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Reply
          </button>
        )}
      </div>
    </div>
  );
}
