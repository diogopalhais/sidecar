// Starts a Claude Code session in a folder: a new iTerm tab, then
// `cd <folder> && claude` typed into its shell, so the tab keeps your shell
// and profile and stays open when Claude exits. Also lists the folders you
// used Claude Code in lately, from Claude Code's prompt history.

import { execFile } from "node:child_process";
import { open, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { it2 } from "./terminal.ts";

const run = promisify(execFile);
const HISTORY = join(homedir(), ".claude", "history.jsonl");

/** Quotes a path for zsh: 'it'\''s' */
export const shellQuote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;

const SESSION_ID = /\b[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\b/i;

export async function newSession(dir: string) {
  if (!isAbsolute(dir)) throw new Error("That folder is not a full path.");
  const info = await stat(dir).catch(() => undefined);
  if (!info?.isDirectory()) throw new Error("That folder no longer exists.");
  const bin = await it2();
  if (!bin) throw new Error("iTerm's it2 command was not found: new sessions open in iTerm.");
  const { stdout } = await run(bin, ["tab", "new"], { timeout: 5000 });
  // The new tab's session, when it2 prints it; else the active session, which the new tab is.
  const id = SESSION_ID.exec(stdout)?.[0];
  await new Promise((r) => setTimeout(r, 400)); // let the shell start
  const command = `cd -- ${shellQuote(dir)} && claude`;
  await run(bin, ["session", "run", ...(id ? ["--session", id] : []), command], { timeout: 5000 });
}

export interface RecentFolder {
  path: string;
  name: string;
  lastUsed: number; // last prompt, or for a nearby repo the last change to its git index
  nearby?: boolean; // not in your history: a repo next to the folders you use
}

const TEMPORARY = /^\/(private\/)?(tmp|var\/folders)\//;

/** Folders you sent Claude Code a prompt from, newest first: read from the end of the history file. */
export async function recentFolders(limit = 15): Promise<RecentFolder[]> {
  const text = await tail(HISTORY, 2 * 1024 * 1024);
  const last = new Map<string, number>();
  for (const line of text.split("\n")) {
    try {
      const r = JSON.parse(line);
      if (typeof r.project === "string" && typeof r.timestamp === "number") last.set(r.project, Math.max(last.get(r.project) ?? 0, r.timestamp));
    } catch {
      // a cut or broken line
    }
  }
  const sorted = [...last].sort((a, b) => b[1] - a[1]);
  const out: RecentFolder[] = [];
  for (const [path, lastUsed] of sorted) {
    if (out.length >= limit) break;
    if (TEMPORARY.test(path) || !(await stat(path).catch(() => undefined))?.isDirectory()) continue;
    out.push({ path, name: basename(path), lastUsed });
  }
  return [...out, ...(await nearbyRepos(out, 30))];
}

/**
 * Repos in the folders your recent ones sit in (such as ~/projects), that are
 * not recent themselves: a project you never ran Claude Code in shows here.
 * Newest activity first, judged by the git index.
 */
async function nearbyRepos(recent: RecentFolder[], limit: number) {
  const known = new Set(recent.map((f) => f.path));
  const parents = new Set(recent.map((f) => dirname(f.path)).filter((p) => p !== homedir() && p !== "/"));
  const found: RecentFolder[] = [];
  for (const parent of parents) {
    const entries = await readdir(parent, { withFileTypes: true }).catch(() => []);
    for (const e of entries.slice(0, 300)) {
      const path = join(parent, e.name);
      if (!e.isDirectory() || e.name.startsWith(".") || known.has(path)) continue;
      const index = await stat(join(path, ".git", "index")).catch(() => undefined);
      if (index) found.push({ path, name: e.name, lastUsed: index.mtimeMs, nearby: true });
    }
  }
  return found.sort((a, b) => b.lastUsed - a.lastUsed).slice(0, limit);
}

async function tail(path: string, bytes: number) {
  const file = await open(path, "r").catch(() => undefined);
  if (!file) return "";
  try {
    const { size } = await file.stat();
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    await file.read(buffer, 0, buffer.length, start);
    const text = buffer.toString("utf8");
    return start > 0 ? text.slice(text.indexOf("\n") + 1) : text; // drop the cut first line
  } finally {
    await file.close();
  }
}
