// The changes a transcript records: each Bash call with the paths it names and
// when it ran, and the files that Edit and Write changed. One log per
// transcript; a session's subagents have their own transcripts, read here too.

import { open, readdir, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { shellPaths, type ShellRun } from "./shell.ts";

const MAX_RUNS = 1000;
const EDITS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

export class ToolLog {
  shell: ShellRun[] = [];
  /** Files changed with the edit tools, once the call succeeded. */
  edited = new Set<string>();
  private runs = new Map<string, ShellRun>();
  private edits = new Map<string, string>();

  record(record: any) {
    const content = record?.message?.content;
    if (!Array.isArray(content)) return;
    const time = record.timestamp ? Date.parse(record.timestamp) : Date.now();
    for (const block of content) {
      if (block?.type === "tool_use") {
        const input = block.input ?? {};
        if (block.name === "Bash" && typeof input.command === "string") {
          const run: ShellRun = { paths: shellPaths(input.command, typeof record.cwd === "string" ? record.cwd : undefined), from: time };
          this.shell.push(run);
          this.runs.set(block.id, run);
          if (this.shell.length > MAX_RUNS) this.shell.shift();
        }
        const path = input.file_path ?? input.notebook_path;
        if (EDITS.has(block.name) && typeof path === "string") this.edits.set(block.id, path);
      } else if (block?.type === "tool_result") {
        const run = this.runs.get(block.tool_use_id);
        if (run) run.to = time;
        this.runs.delete(block.tool_use_id);
        const path = this.edits.get(block.tool_use_id);
        if (path && !block.is_error) this.edited.add(path);
        this.edits.delete(block.tool_use_id);
      }
    }
  }

  /** Ends the calls still open: you interrupted them, so they never get a result. */
  interrupt(time: number) {
    for (const run of this.runs.values()) run.to ??= time;
    this.runs.clear();
    this.edits.clear();
  }
}

/** The logs of a session's subagents, from <sessionId>/subagents/ beside its transcript. Reads only what was added. */
export class SubagentLogs {
  private files = new Map<string, { log: ToolLog; offset: number }>();
  private dir: string;

  constructor(transcript: string) {
    this.dir = join(dirname(transcript), basename(transcript, ".jsonl"), "subagents");
  }

  get logs() {
    return [...this.files.values()].map((f) => f.log);
  }

  async update() {
    const names = (await readdir(this.dir).catch(() => [] as string[])).filter((n) => n.endsWith(".jsonl"));
    await Promise.all(names.map((n) => this.read(join(this.dir, n)).catch(() => {}))); // one that cannot be read is tried again next time
  }

  private async read(path: string) {
    let file = this.files.get(path);
    const { size } = await stat(path);
    if (!file || size < file.offset) this.files.set(path, (file = { log: new ToolLog(), offset: 0 }));
    if (size === file.offset) return;
    const handle = await open(path, "r");
    const buffer = Buffer.alloc(size - file.offset);
    try {
      await handle.read(buffer, 0, buffer.length, file.offset);
    } finally {
      await handle.close();
    }
    const end = buffer.lastIndexOf(0x0a) + 1; // the last line may still be being written
    file.offset += end;
    for (const line of buffer.subarray(0, end).toString("utf8").split("\n")) {
      if (!line.includes('"tool_use"') && !line.includes('"tool_result"')) continue;
      try {
        file.log.record(JSON.parse(line));
      } catch {
        // not a record
      }
    }
  }
}
