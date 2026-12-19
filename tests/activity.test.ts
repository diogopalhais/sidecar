// Run: pnpm test. Checks how activity follows turns, subagents and background work.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Activity } from "../core/activity.ts";

const t = (s: number) => new Date(Date.UTC(2026, 11, 18, 10, 0, s)).toISOString();
const use = (id: string, name: string, input: object, s = 1) => ({ type: "assistant", timestamp: t(s), message: { content: [{ type: "tool_use", id, name, input }] } });
const result = (id: string, content: string, toolUseResult?: object, s = 2) => ({ type: "user", timestamp: t(s), toolUseResult, message: { content: [{ type: "tool_result", tool_use_id: id, content }] } });
const notify = (toolUseId: string, taskId: string, status: string, s: number) =>
  `<task-notification>\n<task-id>${taskId}</task-id>\n<tool-use-id>${toolUseId}</tool-use-id>\n<status>${status}</status>\n<summary>Agent "x" finished</summary>\n</task-notification>`;

test("turns hold the prompt and the tool calls that followed", () => {
  const a = new Activity();
  a.record({ type: "user", timestamp: t(0), message: { content: "fix the grid" } });
  a.record(use("e1", "Edit", { file_path: "/a/b/Grid.tsx" }));
  a.record(result("e1", "ok"));
  a.record({ type: "system", subtype: "turn_duration", durationMs: 4000, timestamp: t(4) });
  a.record({ type: "user", timestamp: t(5), message: { content: "<command-name>/dp-taste</command-name>\n<command-args>review</command-args>" } });
  a.record(use("s1", "Skill", { skill: "dp-taste" }, 6));
  const snap = a.snapshot();
  assert.equal(snap.turns.length, 2);
  assert.equal(snap.turns[0]!.prompt, "/dp-taste review"); // newest first
  assert.equal(snap.turns[1]!.prompt, "fix the grid");
  assert.equal(snap.turns[1]!.durationMs, 4000);
  assert.deepEqual(snap.turns[1]!.tools.map((x) => [x.verb, x.target, x.status]), [["Editing", "Grid.tsx", "done"]]);
  assert.deepEqual(snap.skills, { "dp-taste": 1 });
  assert.equal(snap.tools.Edit, 1);
});

test("a background subagent runs until its notification arrives", () => {
  const a = new Activity();
  a.record(use("ag1", "Agent", { description: "Verify hook facts", subagent_type: "claude-code-guide" }));
  a.record(result("ag1", "Async agent launched successfully.\nagentId: abc123", { isAsync: true, status: "async_launched", agentId: "abc123" }));
  assert.equal(a.snapshot().agents[0]!.status, "running");
  a.record({ type: "queue-operation", operation: "enqueue", timestamp: t(30), content: notify("ag1", "abc123", "completed", 30) });
  const agent = a.snapshot().agents[0]!;
  assert.equal(agent.status, "done");
  assert.equal(agent.type, "claude-code-guide");
  assert.equal(agent.ended, Date.parse(t(30)));
});

test("a background command is found by its task id; a foreground subagent ends with its result", () => {
  const a = new Activity();
  a.record(use("b1", "Bash", { command: "pnpm dev", description: "Start the dev server", run_in_background: true }));
  a.record(result("b1", "Command running in background with ID: bqw82", { backgroundTaskId: "bqw82" }));
  a.record(use("ag2", "Agent", { description: "Search the code" }, 3));
  a.record(result("ag2", "Found it in core/", undefined, 9));
  a.record({ type: "user", timestamp: t(20), origin: { kind: "task-notification" }, message: { content: notify("unknown", "bqw82", "failed", 20) } });
  const [shell, sub] = a.snapshot().agents;
  assert.deepEqual([shell!.kind, shell!.label, shell!.status], ["shell", "Start the dev server", "failed"]);
  assert.deepEqual([sub!.kind, sub!.status, sub!.background], ["subagent", "done", false]);
});
