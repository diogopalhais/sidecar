// Finds the terminal pane a Claude Code process runs in, and brings it to the
// front. Each terminal sets a variable in the processes it starts:
// - iTerm: ITERM_SESSION_ID=w0t1p0:<session uuid>
// - Rex:   REX_BLOCK=block:<uuid>
// The variables are read from the process environment with `ps eww`, which
// works for processes of the same user.

import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export type Terminal =
  | { app: "iTerm"; session: string }
  | { app: "Rex"; block: string }
  | { app: "other"; name?: string };

const cache = new Map<number, Terminal>();
const parents = new Map<number, number>();

export async function terminalOf(pid: number): Promise<Terminal> {
  const hit = cache.get(pid);
  if (hit) return hit;
  let found: Terminal = { app: "other" };
  try {
    const { stdout } = await run("ps", ["eww", "-o", "command=", "-p", String(pid)], { timeout: 2000 });
    const iterm = /(?:^|\s)ITERM_SESSION_ID=[^:\s]*:([0-9A-F-]{36})/i.exec(stdout);
    const rex = /(?:^|\s)REX_BLOCK=(block:[0-9a-f-]+)/i.exec(stdout);
    const program = /(?:^|\s)TERM_PROGRAM=(\S+)/.exec(stdout);
    if (iterm) found = { app: "iTerm", session: iterm[1]! };
    else if (rex) found = { app: "Rex", block: rex[1]! };
    else found = { app: "other", name: program?.[1] };
  } catch {
    // the process is gone, or ps failed: try again next time
    return found;
  }
  cache.set(pid, found);
  return found;
}

export function forget(pid: number) {
  cache.delete(pid);
  parents.delete(pid);
}

async function firstExisting(paths: string[]) {
  for (const p of paths) {
    try {
      await access(p);
      return p;
    } catch {
      // next
    }
  }
  return undefined;
}

export const it2 = () =>
  firstExisting([join(homedir(), ".config/iterm2/it2"), "/Applications/iTerm.app/Contents/Resources/utilities/it2"]);
export const rex = () =>
  firstExisting([
    join(homedir(), ".local/bin/rex"),
    "/opt/homebrew/bin/rex",
    "/usr/local/bin/rex",
    "/Applications/Rex.app/Contents/Helpers/Rex Server.rex/Contents/MacOS/rex",
  ]);

/** Brings the pane to the front. Throws with a message for the person when it cannot. */
export async function focus(terminal: Terminal) {
  if (terminal.app === "iTerm") {
    const bin = await it2();
    if (!bin) throw new Error("The iTerm command-line tool (it2) was not found.");
    await run(bin, ["session", "focus", terminal.session], { timeout: 5000 });
    await run(bin, ["app", "activate"], { timeout: 5000 });
    return;
  }
  if (terminal.app === "Rex") {
    const bin = await rex();
    if (!bin) throw new Error("The rex command was not found.");
    await run(bin, ["block", "focus", terminal.block], { timeout: 5000 });
    await run("open", ["-a", "Rex"], { timeout: 5000 });
    return;
  }
  throw new Error("This session does not run in iTerm or Rex.");
}

/** The process's parent pid, or 0 when it is gone. Cached: a live process keeps its parent. */
export async function parentPid(pid: number): Promise<number> {
  const hit = parents.get(pid);
  if (hit !== undefined) return hit;
  try {
    const { stdout } = await run("ps", ["-o", "ppid=", "-p", String(pid)], { timeout: 2000 });
    const ppid = Number(stdout.trim()) || 0;
    if (ppid > 1) parents.set(pid, ppid);
    return ppid;
  } catch {
    return 0;
  }
}

/** The nearest ancestor of `pid` that is in `candidates`, looking up to `depth` levels. */
export async function ancestorIn(pid: number, candidates: Set<number>, depth = 10): Promise<number | undefined> {
  let current = pid;
  for (let i = 0; i < depth; i++) {
    current = await parentPid(current);
    if (current <= 1) return undefined;
    if (candidates.has(current)) return current;
  }
  return undefined;
}
