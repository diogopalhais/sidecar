// Reads a Claude Code transcript (JSONL) a piece at a time and keeps the
// little state the window needs. The format is internal to Claude Code and can
// change between versions, so every field is optional and unknown records are
// skipped.

import { open, stat } from "node:fs/promises";
import { Activity } from "./activity.ts";
import { REPORT_TOOLS, Reports } from "./reports.ts";
import { describe } from "./describe.ts";
import { shellPaths, type ShellRun } from "./shell.ts";
import type { CurrentAction, Step, StepStatus, Waiting } from "./types.ts";

const MAX_FIRST_READ = 4 * 1024 * 1024; // on first read, only the last 4 MB
const MAX_SHELL_RUNS = 300;

interface PendingTool {
  name: string;
  input: Record<string, unknown>;
  since: number;
}

export class TranscriptReader {
  private offset = 0;
  private rest = "";
  private pending = new Map<string, PendingTool>();
  private creates = new Map<string, Record<string, unknown>>(); // TaskCreate calls waiting for their task id
  private stepMap = new Map<string, Step>();
  activity = new Activity();
  reports = new Reports();

  branch?: string;
  aiTitle?: string;
  model?: string;
  contextTokens?: number;
  lastPrompt?: string;
  lastPromptAt?: number;
  /** The text of Claude's last reply in the current turn; cleared by a new prompt. */
  lastReply?: string;
  lastReplyAt?: number;
  action?: CurrentAction;
  /** Claude Code's latest "while you were away" summary. */
  recap?: { text: string; at: number };
  /** Files edited with the Edit and Write tools, from Claude Code's file history records. */
  edited = new Set<string>();
  /** Bash calls, oldest first: what they named and when they ran. Changes made through Bash are found from these. */
  shell: ShellRun[] = [];
  private shellById = new Map<string, ShellRun>();

  constructor(readonly path: string) {}

  /** The session's task list, in creation order. */
  get steps(): Step[] {
    return [...this.stepMap.values()];
  }

  get waiting(): Waiting | undefined {
    for (const tool of this.pending.values()) {
      if (tool.name === "AskUserQuestion") {
        const questions = tool.input.questions as { question?: string }[] | undefined;
        return { kind: "question", text: questions?.[0]?.question ?? "", since: tool.since };
      }
      if (tool.name === "ExitPlanMode") {
        return { kind: "plan", text: "Approve the plan", since: tool.since };
      }
    }
    return undefined;
  }

  /** Reads what was added since the last call. Returns true when something changed. */
  async update(): Promise<boolean> {
    const info = await stat(this.path);
    if (info.size < this.offset) {
      // The file was replaced. Start again.
      this.offset = 0;
      this.rest = "";
      this.pending.clear();
      this.creates.clear();
      this.stepMap.clear();
      this.activity = new Activity();
      this.reports = new Reports();
      this.edited.clear();
      this.shell = [];
      this.shellById.clear();
      this.recap = undefined;
    }
    if (info.size === this.offset) return false;

    let start = this.offset;
    if (start === 0 && info.size > MAX_FIRST_READ) start = info.size - MAX_FIRST_READ;

    const handle = await open(this.path, "r");
    try {
      if (start > 0 && this.offset === 0) {
        // The task list and reports can start long before the last 4 MB:
        // read only their records from the part that is skipped.
        const head = Buffer.alloc(start);
        await handle.read(head, 0, start, 0);
        for (const line of head.toString("utf8").split("\n")) {
          if (
            line.includes('"Task') ||
            line.includes("TodoWrite") ||
            line.includes("Task #") ||
            REPORT_TOOLS.some((tool) => line.includes(tool)) ||
            line.includes('"away_summary"') ||
            line.includes('"file-history-') ||
            line.includes('"is_error":true')
          ) {
            this.line(line, true);
          }
        }
      }
      const length = info.size - start;
      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, start);
      let text = this.rest + buffer.toString("utf8");
      if (start !== this.offset) text = text.slice(text.indexOf("\n") + 1); // drop the cut line
      const lines = text.split("\n");
      this.rest = lines.pop() ?? "";
      for (const line of lines) if (line) this.line(line);
      this.offset = info.size;
    } finally {
      await handle.close();
    }
    return true;
  }

  /** headOnly: a record from the skipped head, read for tasks and reports only. */
  private line(line: string, headOnly = false) {
    let record: any;
    try {
      record = JSON.parse(line);
    } catch {
      return;
    }
    if (record.isSidechain) return; // subagent turns do not change the main session
    const message = record.message;
    this.reports.record(record);
    this.history(record);
    if (headOnly) {
      if (message && Array.isArray(message.content)) this.tasks(record, message.content);
      return;
    }
    if (typeof record.gitBranch === "string" && record.gitBranch) this.branch = record.gitBranch;
    if (record.type === "ai-title" && record.aiTitle) this.aiTitle = record.aiTitle;
    this.activity.record(record);

    const time = record.timestamp ? Date.parse(record.timestamp) : Date.now();
    if (!message || !Array.isArray(message.content) && typeof message.content !== "string") return;
    if (Array.isArray(message.content)) this.tasks(record, message.content);

    if (record.type === "assistant") {
      if (message.model) this.model = message.model;
      const u = message.usage;
      if (u) {
        this.contextTokens =
          (u.input_tokens ?? 0) +
          (u.cache_read_input_tokens ?? 0) +
          (u.cache_creation_input_tokens ?? 0) +
          (u.output_tokens ?? 0);
      }
      const text = (message.content as any[])
        .filter((b) => b?.type === "text" && typeof b.text === "string")
        .map((b) => b.text)
        .join("\n\n")
        .trim();
      if (text) {
        this.lastReply = text;
        this.lastReplyAt = record.timestamp ? Date.parse(record.timestamp) : Date.now();
      }
      for (const block of message.content as any[]) {
        if (block?.type !== "tool_use") continue;
        const input = (block.input ?? {}) as Record<string, unknown>;
        this.pending.set(block.id, { name: block.name, input, since: time });
        if (block.name === "Bash" && typeof input.command === "string") {
          const cwd = typeof record.cwd === "string" ? record.cwd : undefined;
          const run: ShellRun = { paths: shellPaths(input.command, cwd), from: time };
          this.shell.push(run);
          this.shellById.set(block.id, run);
          if (this.shell.length > MAX_SHELL_RUNS) this.shell.shift();
        }
        this.action = { tool: block.name, ...describe(block.name, input), since: time, done: false };
      }
    }

    if (record.type === "user") {
      if (typeof message.content === "string") {
        if (!record.isMeta) this.prompt(message.content, time);
        return;
      }
      for (const block of message.content as any[]) {
        if (block?.type === "tool_result") {
          this.pending.delete(block.tool_use_id);
          const run = this.shellById.get(block.tool_use_id);
          if (run) {
            run.to = time;
            this.shellById.delete(block.tool_use_id);
          }
          if (this.action && this.pending.size === 0) this.action = { ...this.action, done: true };
        } else if (block?.type === "text" && !record.isMeta) {
          this.prompt(block.text, time);
        }
      }
    }
  }

  /** Follows Claude Code's task list: TaskCreate, TaskUpdate and the older TodoWrite. */
  private tasks(record: any, content: any[]) {
    for (const block of content) {
      if (block?.type === "tool_use") {
        const input = (block.input ?? {}) as Record<string, any>;
        if (block.name === "TaskCreate") this.creates.set(block.id, input);
        if (block.name === "TaskUpdate" && input.taskId != null) {
          const id = String(input.taskId);
          const step = this.stepMap.get(id);
          if (input.status === "deleted") this.stepMap.delete(id);
          else if (step) {
            if (isStatus(input.status)) step.status = input.status;
            if (typeof input.subject === "string") step.subject = input.subject;
            if (typeof input.activeForm === "string") step.activeForm = input.activeForm;
          }
        }
        if (block.name === "TodoWrite" && Array.isArray(input.todos)) {
          this.stepMap.clear();
          input.todos.forEach((todo: any, i: number) => {
            const id = String(todo.id ?? i + 1);
            this.stepMap.set(id, {
              id,
              subject: String(todo.content ?? todo.subject ?? ""),
              activeForm: todo.activeForm,
              status: isStatus(todo.status) ? todo.status : "pending",
            });
          });
        }
      }
      if (block?.type === "tool_result" && this.creates.has(block.tool_use_id)) {
        const input = this.creates.get(block.tool_use_id)!;
        this.creates.delete(block.tool_use_id);
        const text = typeof block.content === "string" ? block.content : JSON.stringify(block.content ?? "");
        const id = record.toolUseResult?.task?.id ?? /Task #(\w+)/.exec(text)?.[1];
        if (id == null || block.is_error) continue;
        this.stepMap.set(String(id), {
          id: String(id),
          subject: String(input.subject ?? ""),
          activeForm: typeof input.activeForm === "string" ? input.activeForm : undefined,
          status: "pending",
        });
      }
    }
  }

  /** Recaps and edited files: records that matter wherever they are in the file. */
  private history(record: any) {
    if (record.type === "system" && record.subtype === "away_summary" && typeof record.content === "string") {
      const at = record.timestamp ? Date.parse(record.timestamp) : Date.now();
      if (!this.recap || at >= this.recap.at) this.recap = { text: record.content.trim(), at };
    }
    if (record.type === "file-history-snapshot") {
      for (const path of Object.keys(record.snapshot?.trackedFileBackups ?? {})) this.edited.add(path);
    }
    if (record.type === "file-history-delta" && typeof record.trackingPath === "string") this.edited.add(record.trackingPath);
  }

  private prompt(text: string, time: number) {
    const clean = text.trim();
    // Skip wrappers Claude Code adds around commands and reminders.
    if (!clean || clean.startsWith("<")) return;
    this.lastPrompt = clean.slice(0, 300);
    this.lastPromptAt = time;
    this.lastReply = undefined;
    this.pending.clear();
    for (const run of this.shellById.values()) run.to ??= time; // interrupted: it never got a result
    this.shellById.clear();
    this.action = undefined;
  }
}

function isStatus(value: unknown): value is StepStatus {
  return value === "pending" || value === "in_progress" || value === "completed";
}
