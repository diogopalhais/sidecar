// Run: pnpm test. Checks how reported items are read from the transcript.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Reports } from "../core/reports.ts";

const t = (s: number) => new Date(Date.UTC(2026, 11, 18, 10, 0, s)).toISOString();
const report = (id: string, input: object, s = 1) => ({
  type: "assistant",
  timestamp: t(s),
  message: { content: [{ type: "tool_use", id, name: "mcp__ward__report", input }] },
});

test("reports are listed newest first, with only the fields that apply", () => {
  const r = new Reports();
  r.record(report("a", { type: "issue", title: "  Grid overflows at 390px ", detail: "scrapbook.css:40" }, 1));
  r.record(report("b", { type: "diversion", title: "Fixed the failing lint first", caused_by: "external" }, 2));
  r.record(report("c", { type: "insight", title: "Astro inlines small CSS", caused_by: "user" }, 3));
  assert.deepEqual(
    r.list().map((x) => [x.kind, x.title, x.detail, x.causedBy]),
    [
      ["insight", "Astro inlines small CSS", undefined, undefined],
      ["diversion", "Fixed the failing lint first", undefined, "external"],
      ["issue", "Grid overflows at 390px", "scrapbook.css:40", undefined],
    ],
  );
});

test("a rejected or invalid call reports nothing", () => {
  const r = new Reports();
  r.record(report("a", { type: "risk", title: "Deploy has no rollback" }));
  r.record({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "a", is_error: true, content: "denied" }] } });
  r.record(report("b", { type: "gossip", title: "x" }));
  r.record(report("c", { type: "issue", title: "" }));
  assert.equal(r.list().length, 0);
});

test("reports made with the tool's names from before the renames still show", () => {
  const r = new Reports();
  for (const [id, name, title] of [
    ["old", "mcp__sidecar__report", "Shipped"],
    ["older", "mcp__collie__report", "Merged"],
  ]) {
    r.record({
      type: "assistant",
      timestamp: t(1),
      message: { content: [{ type: "tool_use", id, name, input: { type: "milestone", title } }] },
    });
  }
  assert.deepEqual(r.list().map((x) => x.title).sort(), ["Merged", "Shipped"]);
});
