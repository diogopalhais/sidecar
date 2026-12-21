// Items Claude reports with the Ward MCP tool (bin/ward-mcp.mjs). The
// tool only answers "Reported"; the items are read back from the transcript,
// so they need no other store and follow the session they were made in.

import type { Report, ReportKind } from "./types.ts";

/** The report tool's name, then its name from before the rename, so older transcripts still show their reports. */
export const REPORT_TOOLS = ["mcp__ward__report", "mcp__collie__report", "mcp__sidecar__report"];
export const REPORT_KINDS: ReportKind[] = ["issue", "diversion", "insight", "follow_up", "decision", "risk", "milestone"];
const CAUSES = new Set(["user", "claude", "external"]);

export class Reports {
  private items = new Map<string, Report>();

  record(record: any) {
    const content = record?.message?.content;
    if (!Array.isArray(content)) return;
    const time = record.timestamp ? Date.parse(record.timestamp) : Date.now();
    for (const block of content) {
      if (record.type === "assistant" && block?.type === "tool_use" && REPORT_TOOLS.includes(block.name)) {
        const item = toReport(block.id, block.input, time);
        if (item) this.items.set(block.id, item);
      }
      // A denied or rejected call did not report anything.
      if (record.type === "user" && block?.type === "tool_result" && block.is_error) this.items.delete(block.tool_use_id);
    }
  }

  /** Newest first. */
  list(): Report[] {
    return [...this.items.values()].reverse();
  }
}

function toReport(id: string, input: any, time: number): Report | undefined {
  const title = typeof input?.title === "string" ? input.title.trim() : "";
  if (!title || !REPORT_KINDS.includes(input.type)) return undefined;
  const detail = typeof input.detail === "string" && input.detail.trim() ? input.detail.trim() : undefined;
  const causedBy = input.type === "diversion" && CAUSES.has(input.caused_by) ? input.caused_by : undefined;
  return { id, kind: input.type, title, detail, causedBy, time };
}
