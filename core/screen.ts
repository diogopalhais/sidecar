// Acts on a session through its terminal pane: reads the screen, and sends
// keys and text as if you typed them. This is how Sidecar answers a prompt,
// replies and stops a session without a hook that waits.
//
// Claude Code draws every choice (permission, question, plan, folder trust) as
// a menu: a title, options with a ❯ cursor on the chosen one, and a hint line
// such as "enter to select · esc to cancel". Arrow keys move the cursor and
// Enter picks; that works for numbered and unnumbered menus alike.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { it2, rex, type Terminal } from "./terminal.ts";
import type { Menu } from "./types.ts";

const run = promisify(execFile);

const HINT = /esc to cancel|enter to (select|confirm)|to navigate/i;
const CURSOR = /^(\s*)❯ /;

/** The menu at the bottom of the screen, if one is open. */
export function parseMenu(screen: string): Menu | undefined {
  // iTerm returns NUL for cells nothing was drawn in.
  const lines = screen.replace(/\0/g, " ").replace(/\s+$/, "").split("\n").map((l) => l.replace(/\s+$/, ""));
  // The hint line sits within the last few lines.
  let hint = -1;
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 4); i--) {
    if (HINT.test(lines[i]!)) {
      hint = i;
      break;
    }
  }
  if (hint < 0) return undefined;

  let cursor = -1;
  for (let i = hint - 1; i >= 0 && i >= hint - 40; i--) {
    if (CURSOR.test(lines[i]!)) {
      cursor = i;
      break;
    }
    if (/^[─━]{8,}/.test(lines[i]!.trim())) break; // the menu starts below a rule
  }
  if (cursor < 0) return undefined;

  // Options start where the text after "❯ " starts.
  const column = CURSOR.exec(lines[cursor]!)![0].length;
  const isOption = (line: string) => {
    if (line.length <= column || /\s/.test(line[column]!)) return false;
    const before = line.slice(0, column);
    return /^\s*$/.test(before) || /^\s*❯ $/.test(before);
  };
  const isDetail = (line: string) => line.length > column && /^\s+$/.test(line.slice(0, column + 1));

  let first = cursor;
  for (let i = cursor - 1; i >= 0; i--) {
    if (isOption(lines[i]!)) first = i;
    else if (!isDetail(lines[i]!)) break;
  }
  // A line was wrapped when the next line's first word would not have fitted on it.
  const width = Math.max(...lines.map((l) => l.length));
  const wraps = (line: string, next: string) => line.length + 1 + (next.trim().split(/\s/)[0]?.length ?? 0) > width;

  const options: Menu["options"] = [];
  let selected = 0;
  for (let i = first; i < hint; i++) {
    const line = lines[i]!;
    const last = options[options.length - 1];
    if (isOption(line)) {
      if (CURSOR.test(line)) selected = options.length;
      options.push({ label: line.slice(column).replace(/^\d+\.\s+/, "").trim() });
    } else if (isDetail(line) && last) {
      if (!last.detail && wraps(lines[i - 1]!, line)) {
        // A path that runs to the edge (menus leave one column free) was cut inside it.
        const above = lines[i - 1]!;
        const cut = above.length >= width - 1 && /\/\S*$/.test(above);
        last.label += (cut ? "" : " ") + line.trim();
      }
      else last.detail = [last.detail, line.trim()].filter(Boolean).join(" ");
    } else if (line.trim()) break;
  }
  if (options.length < 2) return undefined;

  // The question is the nearest text above the options.
  let question: string | undefined;
  for (let i = first - 1; i >= 0 && i >= first - 4; i--) {
    const text = lines[i]!.trim();
    if (/^[─━╌]{8,}/.test(text)) break;
    if (text) {
      question = text;
      break;
    }
  }
  return { question, options, selected };
}

/** The text on the pane's screen. */
export async function readScreen(terminal: Terminal): Promise<string> {
  if (terminal.app === "iTerm") {
    const { stdout } = await run(await need(it2(), "it2"), ["session", "read", "--session", terminal.session], { timeout: 4000 });
    return stdout;
  }
  if (terminal.app === "Rex") {
    const { stdout } = await run(await need(rex(), "rex"), ["block", "capture", "-b", terminal.block], {
      timeout: 4000,
      maxBuffer: 64 * 1024 * 1024,
    });
    return stdout.split("\n").slice(-80).join("\n");
  }
  throw new Error("This session does not run in iTerm or Rex.");
}

export type Key = "up" | "down" | "enter" | "escape";
const BYTES: Record<Key, string> = { up: "\x1b[A", down: "\x1b[B", enter: "\r", escape: "\x1b" };

/** Presses keys in the pane, in order. */
export async function pressKeys(terminal: Terminal, keys: Key[]) {
  if (!keys.length) return;
  if (terminal.app === "iTerm") {
    const bin = await need(it2(), "it2");
    // One key per call, so a menu redraw cannot split an arrow's escape sequence.
    for (const key of keys) await run(bin, ["session", "send", "--session", terminal.session, BYTES[key]], { timeout: 4000 });
    return;
  }
  if (terminal.app === "Rex") {
    await run(await need(rex(), "rex"), ["block", "send-key", "-b", terminal.block, ...keys], { timeout: 4000 });
    return;
  }
  throw new Error("This session does not run in iTerm or Rex.");
}

/** Types text into the pane as one paste, so new lines do not send it early. */
export async function typeText(terminal: Terminal, text: string, { paste = true } = {}) {
  // Pasted, so new lines stay in the message; typed, so a slash command opens its menu as it does for you.
  const pasted = paste ? `\x1b[200~${text}\x1b[201~` : text;
  if (terminal.app === "iTerm") {
    await run(await need(it2(), "it2"), ["session", "send", "--session", terminal.session, pasted], { timeout: 4000 });
    return;
  }
  if (terminal.app === "Rex") {
    await run(await need(rex(), "rex"), ["block", "send", "-b", terminal.block, pasted], { timeout: 4000 });
    return;
  }
  throw new Error("This session does not run in iTerm or Rex.");
}

/**
 * In the menu /exit opens while background work runs, the option that exits
 * and stops that work: a closed session leaves nothing running.
 */
export function exitChoice(menu: Menu): number | undefined {
  const i = menu.options.findIndex((o) => /^exit and stop/i.test(o.label));
  return i < 0 ? undefined : i;
}

/** The keys that move the cursor from the selected option to `index`, then pick it. */
export function keysFor(menu: Menu, index: number): Key[] {
  const steps = index - menu.selected;
  return [...Array<Key>(Math.abs(steps)).fill(steps > 0 ? "down" : "up"), "enter"];
}

async function need(path: Promise<string | undefined>, name: string) {
  const found = await path;
  if (!found) throw new Error(`The ${name} command was not found.`);
  return found;
}
