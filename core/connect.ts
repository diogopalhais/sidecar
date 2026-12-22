// Connects Claude Code to Ward: adds Ward's hooks and status line to
// ~/.claude/settings.json. Only what is missing is added, everything else in
// the file stays, and a copy of the old file is kept beside it.

import { execFile } from "node:child_process";
import { copyFile, readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { Connection } from "./types.ts";

const run = promisify(execFile);
const SETTINGS = join(homedir(), ".claude", "settings.json");

/** The events bin/ward-hook reads. docs/setup.md lists the same ones. */
export const EVENTS = [
  "UserPromptSubmit", "PermissionRequest", "PermissionDenied", "PostToolUse", "PostToolUseFailure", "Notification", "Stop", "StopFailure", "SessionEnd",
];

const isObject = (x: unknown): x is Record<string, any> => !!x && typeof x === "object" && !Array.isArray(x);

function missing(settings: Record<string, any>) {
  return EVENTS.filter((event) => {
    const groups = settings.hooks?.[event];
    return !(Array.isArray(groups) && groups.some((g) => Array.isArray(g?.hooks) && g.hooks.some((h: any) => /\bward-hook\b/.test(String(h?.command)))));
  });
}

export function connectionOf(settings: Record<string, any>): Connection {
  const line = settings.statusLine?.command;
  return { hooks: missing(settings).length === 0, statusLine: !settings.statusLine ? "none" : /\bward-statusline\b/.test(String(line)) ? "ward" : "other" };
}

let cache: { path: string; mtime: number; value: Connection } | undefined;

/** What is set up now. Undefined when the file cannot be read as settings, so nothing is claimed about it. */
export async function readConnection(path = SETTINGS): Promise<Connection | undefined> {
  const mtime = (await stat(path).catch(() => undefined))?.mtimeMs ?? 0;
  if (cache?.path === path && cache.mtime === mtime) return cache.value;
  try {
    const value = connectionOf(await load(path));
    cache = { path, mtime, value };
    return value;
  } catch {
    return undefined;
  }
}

async function load(path: string): Promise<Record<string, any>> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  let settings: unknown;
  try {
    settings = text.trim() ? JSON.parse(text) : {};
  } catch {
    throw new Error(`${path} is not valid JSON, so Ward left it as it is. Correct it, then try again.`);
  }
  if (!isObject(settings) || (settings.hooks !== undefined && !isObject(settings.hooks))) {
    throw new Error(`${path} does not have the shape Ward expects, so Ward left it as it is. Add the hooks by hand: see docs/setup.md.`);
  }
  for (const event of EVENTS) {
    if (settings.hooks?.[event] !== undefined && !Array.isArray(settings.hooks[event])) {
      throw new Error(`The ${event} hooks in ${path} are not a list, so Ward left the file as it is.`);
    }
  }
  return settings;
}

/** Adds the missing hooks, and the status line when there is none. A status line of your own stays. */
export async function connect(path = SETTINGS, bin?: string): Promise<Connection> {
  bin ??= join(await repo(), "bin");
  const settings = await load(path);
  const before = connectionOf(settings);
  if (before.hooks && before.statusLine !== "none") return before;
  const hook = { type: "command", command: shellWord(join(bin, "ward-hook")) };
  for (const event of missing(settings)) {
    settings.hooks ??= {};
    settings.hooks[event] = [...(settings.hooks[event] ?? []), { hooks: [hook] }];
  }
  settings.statusLine ??= { type: "command", command: shellWord(join(bin, "ward-statusline")) };

  const file = await realpath(path).catch(() => path); // a link into a dotfiles repo stays a link
  const mode = (await stat(file).catch(() => undefined))?.mode;
  if (mode !== undefined) await copyFile(file, `${file}.before-ward`);
  const next = `${file}.ward-${process.pid}`;
  await writeFile(next, `${JSON.stringify(settings, null, 2)}\n`, { mode: mode ?? 0o600 });
  await rename(next, file);
  cache = undefined;
  return connectionOf(settings);
}

/** Ward's main folder, also from the dev worktree: a worktree's branch changes, and the hooks must not. */
async function repo() {
  const here = fileURLToPath(new URL("..", import.meta.url));
  const common = await run("git", ["-C", here, "rev-parse", "--path-format=absolute", "--git-common-dir"], { timeout: 3000 }).then((r) => r.stdout.trim(), () => "");
  return common.endsWith("/.git") ? dirname(common) : here;
}

const shellWord = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
