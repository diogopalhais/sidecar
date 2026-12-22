// What Claude Code hooks and the status line tell Ward, per session. Both
// scripts in bin/ send their JSON here through the server.
//
// Hooks give the one state the transcript cannot: a permission prompt. The
// status line gives cost and context use.

import { describe } from "./describe.ts";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Cron, Limits, Waiting } from "./types.ts";

export interface HookInfo {
  waiting?: Waiting;
  cost?: number; // US dollars, estimated by Claude Code at list price
  contextPercent?: number;
  linesAdded?: number;
  linesRemoved?: number;
  repo?: string; // owner/name of the GitHub repo
  crons?: Cron[];
  permissionMode?: string; // "default", "plan", "acceptEdits", "auto", "bypassPermissions", as of the last hook event
}

// Events after which a permission prompt is no longer open.
const CLEARS = new Set([
  "PostToolUse",
  "PostToolUseFailure",
  "PermissionDenied",
  "UserPromptSubmit",
  "Stop",
  "StopFailure",
  "SessionEnd",
  "Interrupt",
]);

const KEEP_MS = 7 * 86400_000; // a session with no status line for this long is not kept on disk
/** What the status line said last. Kept on disk, so a restart does not blank it until each session runs again. */
type Saved = Pick<HookInfo, "cost" | "contextPercent" | "linesAdded" | "linesRemoved" | "repo"> & { at: number };

export class HookStore {
  private sessions = new Map<string, HookInfo>();
  private saved = new Map<string, Saved>();
  private saving?: ReturnType<typeof setTimeout>;

  /** With a path, what the status line says is kept in that file. */
  constructor(private path?: string) {}

  /** Reads what was kept. A limit that has reset since is dropped, and what arrived already wins. */
  async load(now = Date.now()) {
    if (!this.path) return;
    let file: { limits?: Limits; sessions?: Record<string, Saved> };
    try {
      file = JSON.parse(await readFile(this.path, "utf8"));
    } catch {
      return; // none yet, or not readable: it is written again at the next status line
    }
    const open = (l?: { percent: number; resetsAt: number }) => (l && l.resetsAt > now ? l : undefined);
    const [fiveHour, week] = [open(file?.limits?.fiveHour), open(file?.limits?.week)];
    if (fiveHour || week) this.limits ??= { fiveHour, week };
    for (const [id, info] of Object.entries(file?.sessions ?? {})) {
      if (!(now - info?.at < KEEP_MS) || this.saved.has(id)) continue;
      this.saved.set(id, info);
      const { at: _, ...rest } = info;
      this.sessions.set(id, { ...rest, ...this.sessions.get(id) });
    }
  }

  async save() {
    clearTimeout(this.saving);
    this.saving = undefined;
    if (!this.path) return;
    await mkdir(dirname(this.path), { recursive: true });
    const next = `${this.path}.${process.pid}`;
    await writeFile(next, JSON.stringify({ limits: this.limits, sessions: Object.fromEntries(this.saved) }), { mode: 0o600 });
    await rename(next, this.path); // whole or not at all: the main and dev servers share it
  }

  /** Account-wide, so the newest status line wins. */
  limits?: Limits;

  get(sessionId: string): HookInfo | undefined {
    return this.sessions.get(sessionId);
  }

  private of(sessionId: string) {
    let info = this.sessions.get(sessionId);
    if (!info) this.sessions.set(sessionId, (info = {}));
    return info;
  }

  /** A hook event. Returns true when it changed what Ward shows. */
  event(p: any, now = Date.now()): boolean {
    const id = p?.session_id;
    const name = p?.hook_event_name;
    if (typeof id !== "string" || typeof name !== "string") return false;
    const info = this.of(id);
    // Every hook event carries the session's permission mode.
    let modeChanged = false;
    if (typeof p.permission_mode === "string" && p.permission_mode !== info.permissionMode) {
      info.permissionMode = p.permission_mode;
      modeChanged = true;
    }

    if (name === "PermissionRequest") {
      const tool = String(p.tool_name ?? "");
      // Questions and plans show from the transcript, with their text.
      if (tool === "AskUserQuestion" || tool === "ExitPlanMode") return modeChanged;
      const input = p.tool_input ?? {};
      const { verb, target } = describe(tool, input);
      // For a command, show the command itself: that is what you approve.
      const text = tool === "Bash" && typeof input.command === "string" ? input.command : `${verb} ${target}`.trim();
      info.waiting = { kind: "permission", text: text || tool, since: now };
      return true;
    }

    if (name === "Notification") {
      const type = p.notification_type;
      const message = typeof p.message === "string" ? p.message : "";
      if (type === "permission_prompt" && !info.waiting) {
        info.waiting = { kind: "permission", text: message || "Needs your permission", since: now };
        return true;
      }
      if (type === "elicitation_dialog" || type === "elicitation_url_dialog" || type === "agent_needs_input") {
        info.waiting = { kind: "question", text: message || "Needs your answer", since: now };
        return true;
      }
      if ((type === "elicitation_complete" || type === "elicitation_response") && info.waiting) {
        info.waiting = undefined;
        return true;
      }
      return modeChanged;
    }

    let changed = modeChanged;
    // Stop lists the session's loops and scheduled prompts as they are now.
    if ((name === "Stop" || name === "SubagentStop") && Array.isArray(p.session_crons)) {
      const crons: Cron[] = p.session_crons
        .filter((c: any) => c && typeof c.id === "string")
        .map((c: any) => ({
          id: c.id,
          schedule: String(c.schedule ?? ""),
          recurring: !!c.recurring,
          prompt: String(c.prompt ?? ""),
          nextAt: Number.isFinite(Number(c.next_fire_at)) ? Math.round(Number(c.next_fire_at)) : undefined,
        }));
      changed = JSON.stringify(crons) !== JSON.stringify(info.crons ?? []);
      info.crons = crons.length ? crons : undefined;
    }

    if (CLEARS.has(name) && info.waiting) {
      info.waiting = undefined;
      changed = true;
    }
    if (name === "SessionEnd") {
      this.sessions.delete(id);
      this.saved.delete(id);
      changed = true;
    }
    return changed;
  }

  /** The status line's JSON. Returns true when it changed what Ward shows. */
  status(p: any): boolean {
    const id = p?.session_id;
    if (typeof id !== "string") return false;
    const info = this.of(id);
    const cost = Number(p.cost?.total_cost_usd);
    const percent = Number(p.context_window?.used_percentage);
    const added = Number(p.cost?.total_lines_added);
    const removed = Number(p.cost?.total_lines_removed);
    const before = JSON.stringify([info, this.limits]);
    if (Number.isFinite(cost)) info.cost = cost;
    if (Number.isFinite(percent)) info.contextPercent = percent;
    if (Number.isFinite(added)) info.linesAdded = added;
    if (Number.isFinite(removed)) info.linesRemoved = removed;
    const limit = (l: any) =>
      Number.isFinite(Number(l?.used_percentage)) ? { percent: Number(l.used_percentage), resetsAt: Number(l.resets_at) * 1000 } : undefined;
    const fiveHour = limit(p.rate_limits?.five_hour);
    const week = limit(p.rate_limits?.seven_day);
    if (fiveHour || week) this.limits = { fiveHour, week };
    const repo = p.workspace?.repo;
    if (repo?.host === "github.com" && repo.owner && repo.name) info.repo = `${repo.owner}/${repo.name}`;
    const changed = before !== JSON.stringify([info, this.limits]);
    if (changed) {
      const { cost: c, contextPercent, linesAdded, linesRemoved, repo: r } = info;
      this.saved.set(id, { cost: c, contextPercent, linesAdded, linesRemoved, repo: r, at: Date.now() });
      this.saving ??= setTimeout(() => void this.save().catch((e) => console.warn("[ward] could not save the status lines", e)), 1000);
    }
    return changed;
  }
}
