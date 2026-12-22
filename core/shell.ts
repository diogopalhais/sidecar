// Changes a session makes through Bash. Claude Code tracks only its Edit and
// Write tools, so a file a session changes with sed, a script or a heredoc
// leaves no record. What the transcript does keep is each Bash command, where
// it ran and when. Ward uses that: a repo the session's commands named,
// and a file in it that changed while one of those commands ran.

import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";

/** One Bash call: the folders and files its command names, and when it ran. */
export interface ShellRun {
  paths: string[];
  from: number;
  to?: number; // when its result came back; undefined while it runs
}

const MAX_PATHS = 20;
const SLACK = 2000; // ms around a run: file times and commit times are rounded, clocks drift

/**
 * The folders and files a command names: the folder it runs in, `cd` and
 * `git -C` targets, and absolute or home paths anywhere in it, including
 * inside a heredoc or a script's quoted strings.
 */
export function shellPaths(command: string, cwd?: string, home = homedir()): string[] {
  const out = new Set<string>();
  const add = (raw: string) => {
    const p = expand(unquote(raw), home);
    if (!p) return;
    const full = isAbsolute(p) ? p : cwd ? resolve(cwd, p) : undefined;
    if (full && full !== "/" && !/^\/(dev|proc|sys)(\/|$)/.test(full)) out.add(full.replace(/\/+$/, ""));
  };
  if (cwd) add(cwd);
  for (const m of command.matchAll(/(?:^|[\s;&|(])(?:cd|pushd)\s+("[^"]*"|'[^']*'|[^\s;&|)]+)/g)) add(m[1]!);
  for (const m of command.matchAll(/\bgit\s+-C\s+("[^"]*"|'[^']*'|[^\s;&|)]+)/g)) add(m[1]!);
  const start = String.raw`(?:~|\$HOME|\$\{HOME\})?\/`;
  for (const m of command.matchAll(new RegExp(String.raw`(["'\x60])(${start}[^"'\x60\n*?]+)\1`, "g"))) add(m[2]!); // quoted, spaces allowed
  for (const m of command.matchAll(new RegExp(String.raw`(?:^|[\s=(])(${start}[^\s'"\x60;|&()<>{}$*?\\]+)`, "g"))) add(m[1]!);
  return [...out].slice(0, MAX_PATHS);
}

function unquote(s: string) {
  return /^(["']).*\1$/.test(s) ? s.slice(1, -1) : s;
}

function expand(p: string, home: string): string | undefined {
  if (p === "~" || p === "$HOME" || p === "${HOME}") return home;
  const m = /^(~|\$HOME|\$\{HOME\})\//.exec(p);
  if (m) return home + p.slice(m[1]!.length);
  if (p.startsWith("~") || p.startsWith("$") || p.startsWith("-")) return undefined; // ~user, other variables, flags
  return p;
}

/** True when `at` falls inside one of the runs, with a little slack either side. */
export function duringRun(runs: ShellRun[], at: number, now = Date.now()): boolean {
  return runs.some((r) => at >= r.from - SLACK && at <= (r.to ?? now) + SLACK);
}

/** What another session did, so its changes are not taken for this one's. */
export interface OtherSession {
  cwd: string;
  edited: Set<string>;
  shell: ShellRun[];
}
