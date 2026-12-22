// Keyboard shortcuts. ↑ ↓ move between session cards; the other keys act on
// the card that has focus by pressing that card's own buttons, so a key does
// exactly what the click does (the same checks, the same "sending…" state).
// Buttons carry data-shortcut so the keys can find them.

import { Keyboard } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { openSession } from "./NewSession.tsx";

const CARD = "li[id^='s-']";
const NOTE = "ward:note";

/** Shows a short note at the bottom of the window, from anywhere in the page. */
export function note(text: string) {
  dispatchEvent(new CustomEvent(NOTE, { detail: text }));
}

export const SHORTCUTS: [string, string][] = [
  ["↑ ↓", "Move between sessions"],
  ["Return", "Fold or unfold the session"],
  ["a", "Allow the prompt (plain Yes), or Ok a suggested next step"],
  ["d", "Deny the prompt (No)"],
  ["1–9", "Pick that option of the prompt"],
  ["s", "Take the next step: start the plan, commit, push, create the PR… (merge: press twice)"],
  ["r", "Reply"],
  ["l", "Run the project locally, or open it when it runs"],
  ["j", "Open the session's terminal pane"],
  ["n", "New session in the same project"],
  [".", "Stop the turn (press twice)"],
  ["?", "Show or hide these shortcuts"],
];

/** The card's own buttons of one kind, without those of sessions nested inside it. */
function buttons(card: Element, kind: string) {
  return [...card.querySelectorAll<HTMLButtonElement>(`[data-shortcut="${kind}"]`)].filter(
    (b) => b.closest(CARD) === card && !b.disabled,
  );
}

function visibleCards() {
  return [...document.querySelectorAll<HTMLElement>(CARD)].filter((c) => c.offsetParent !== null);
}

function focusCard(card: HTMLElement) {
  const fold = buttons(card, "fold")[0];
  fold?.focus({ preventScroll: true });
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  card.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
}

/** The option `a` may pick: a plain "Yes", or the plan's "manually approve". Never "always", "auto" or "bypass". */
export function allowIndex(labels: string[]) {
  const yes = labels.map((label, i) => ({ label, i })).filter((o) => /^yes\b/i.test(o.label));
  const pick =
    yes.find((o) => /^yes\.?$/i.test(o.label)) ??
    yes.find((o) => /manually approve/i.test(o.label)) ??
    (yes.length === 1 && !/always|don't ask|auto|bypass/i.test(yes[0]!.label) ? yes[0] : undefined);
  return pick?.i;
}

/** The option `d` picks: the first that starts with "No". */
export function denyIndex(labels: string[]) {
  const i = labels.findIndex((l) => /^no\b/i.test(l));
  return i < 0 ? undefined : i;
}

/** Unfolds a folded card, so its hidden buttons appear. False when it was already open. */
function unfold(card: Element) {
  const fold = buttons(card, "fold")[0];
  if (fold?.getAttribute("aria-expanded") !== "false") return false;
  fold.click();
  return true;
}

function typing(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

/** Listens for the shortcuts. Returns a message to show when a key had nothing to act on, and the help toggle. */
export function useShortcuts() {
  const [message, setMessage] = useState<string>();
  const [help, setHelp] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const say = useCallback((text: string) => {
    setMessage(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(undefined), 2500);
  }, []);

  useEffect(() => {
    const onNote = (e: Event) => say((e as CustomEvent<string>).detail);
    addEventListener(NOTE, onNote);
    return () => removeEventListener(NOTE, onNote);
  }, [say]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || typing(e.target)) return;
      const key = e.key;
      const card = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(CARD) ?? undefined;

      if (key === "?") {
        e.preventDefault();
        setHelp((h) => !h);
        return;
      }
      if (key === "Escape" && help) return setHelp(false);

      if (key === "ArrowDown" || key === "ArrowUp") {
        const cards = visibleCards();
        if (!cards.length) return;
        e.preventDefault();
        const at = card ? cards.indexOf(card) : -1;
        const next = at < 0 ? (key === "ArrowDown" ? 0 : cards.length - 1) : Math.min(cards.length - 1, Math.max(0, at + (key === "ArrowDown" ? 1 : -1)));
        focusCard(cards[next]!);
        return;
      }

      if (!["a", "d", "s", "r", "j", "l", "n", "."].includes(key) && !/^[1-9]$/.test(key)) return;
      e.preventDefault();
      setMessage(undefined); // a note from the last key must not stay up after this one
      if (!card) return say("Pick a session first: press ↓");
      const options = buttons(card, "option");

      if (/^[1-9]$/.test(key)) {
        const option = options[Number(key) - 1];
        if (option) option.click();
        else say(options.length ? `This prompt has ${options.length} options` : "No prompt open in this session");
        return;
      }
      switch (key) {
        case "a": {
          const at = allowIndex(options.map((b) => b.dataset.label ?? ""));
          const allow = at === undefined ? undefined : options[at];
          const ok = buttons(card, "ok")[0];
          if (allow) allow.click();
          else if (options.some((o) => /^yes\b/i.test(o.dataset.label ?? ""))) say("More than one way to allow: press the option's number");
          else if (options.length) say("This prompt has no Yes: press the option's number");
          else if (ok) ok.click();
          else if (card.dataset.ok === "true" && unfold(card)) say("Unfolded to show what Ok sends: press a again to send it");
          else say("Nothing to allow in this session");
          return;
        }
        case "d": {
          const at = denyIndex(options.map((b) => b.dataset.label ?? ""));
          const deny = at === undefined ? undefined : options[at];
          if (deny) deny.click();
          else say(options.length ? "This prompt has no No option: press the option's number" : "Nothing to deny in this session");
          return;
        }
        case "s": {
          const steps = buttons(card, "next");
          const next = steps.find((b) => b.closest("[aria-label='Plan ready to start']")) ?? steps[0];
          if (!next) return say("No next step in this session now");
          const armed = next.dataset.armed === "true";
          const label = next.textContent;
          next.click();
          if (!armed && /^merge/i.test(label ?? "")) say("Press s again to merge");
          return;
        }
        case "r": {
          const reply = buttons(card, "reply")[0];
          if (reply) reply.click();
          else if (unfold(card)) requestAnimationFrame(() => requestAnimationFrame(() => buttons(card, "reply")[0]?.click()));
          else say("You can reply when the session is idle");
          return;
        }
        case "j": {
          const jump = buttons(card, "jump")[0];
          if (jump) jump.click();
          else say("This session has no iTerm or Rex pane to open");
          return;
        }
        case "l": {
          const run = buttons(card, "run")[0];
          if (run) run.click();
          else say(card.querySelector("[data-starting]") ? "The project is starting" : "This project has no command to run it locally");
          return;
        }
        case "n": {
          const project = card.dataset.project;
          if (project) void openSession(project, card.dataset.projectName ?? project);
          return;
        }
        case ".": {
          const stop = buttons(card, "stop")[0];
          if (!stop) return say("Only a working session can be stopped");
          const armed = stop.dataset.armed === "true";
          stop.click();
          if (!armed) say("Press . again to stop");
          return;
        }
      }
    }
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [help, say]);

  return { message, help, setHelp };
}

/** The header button that shows the shortcuts. */
export function ShortcutsButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls="shortcuts"
      aria-label="Keyboard shortcuts"
      title="Keyboard shortcuts (?)"
      onClick={onToggle}
      className="relative -my-1 grid size-6 shrink-0 place-items-center self-center rounded-md text-subtle-foreground transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-expanded:bg-foreground/5 aria-expanded:text-foreground"
    >
      <Keyboard size={14} strokeWidth={2} aria-hidden />
    </button>
  );
}

export function ShortcutsHelp() {
  return (
    <section id="shortcuts" aria-label="Keyboard shortcuts" className="px-4 pb-3">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[12px]">
        {SHORTCUTS.map(([keys, what]) => (
          <div key={keys} className="contents">
            <dt className="text-right">
              <kbd className="inline-block min-w-5 rounded border border-border bg-card px-1 text-center font-mono text-[11px] text-foreground">
                {keys}
              </kbd>
            </dt>
            <dd className="min-w-0 text-muted-foreground">{what}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[11px] text-subtle-foreground">Keys act on the session that has focus. Click a card's arrow or press ↓ to pick one.</p>
    </section>
  );
}

/** A short note when a key had nothing to act on. */
export function ShortcutMessage({ message }: { message?: string }) {
  return (
    <p
      role="status"
      aria-live="polite"
      className={
        message
          ? "fixed bottom-3 left-1/2 z-30 max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-md bg-foreground px-2.5 py-1.5 text-[12px] text-background shadow-sm"
          : "sr-only"
      }
    >
      {message}
    </p>
  );
}
