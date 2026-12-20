// Run: pnpm test. Checks the transcript reader against small sample transcripts.
import assert from "node:assert/strict";
import { appendFile, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { TranscriptReader } from "../core/transcript.ts";

const t = "2026-12-18T10:00:00.000Z";
const line = (o: unknown) => `${JSON.stringify(o)}\n`;
const ask = line({
  type: "assistant", timestamp: t, gitBranch: "main",
  message: { model: "claude-opus-5-5", usage: { input_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0, output_tokens: 5 },
    content: [{ type: "tool_use", id: "q1", name: "AskUserQuestion", input: { questions: [{ question: "Which one?" }] } }] },
});
const answer = line({ type: "user", timestamp: t, message: { content: [{ type: "tool_result", tool_use_id: "q1", content: "A" }] } });

test("a question without an answer means waiting, and the answer clears it", async () => {
  const file = join(await mkdtemp(join(tmpdir(), "sidecar-")), "s.jsonl");
  await writeFile(file, line({ type: "user", timestamp: t, message: { content: "spec the app" } }) + ask);
  const r = new TranscriptReader(file);
  await r.update();
  assert.equal(r.waiting?.kind, "question");
  assert.equal(r.waiting?.text, "Which one?");
  assert.equal(r.branch, "main");
  assert.equal(r.contextTokens, 1015);
  assert.equal(r.lastPrompt, "spec the app");
  await appendFile(file, answer);
  await r.update();
  assert.equal(r.waiting, undefined);
  assert.equal(r.action?.done, true);
});

test("a half-written last line is read once it is complete", async () => {
  const file = join(await mkdtemp(join(tmpdir(), "sidecar-")), "s.jsonl");
  await writeFile(file, ask.slice(0, 40));
  const r = new TranscriptReader(file);
  await r.update();
  assert.equal(r.waiting, undefined);
  await appendFile(file, ask.slice(40));
  await r.update();
  assert.equal(r.waiting?.kind, "question");
});

test("the task list follows TaskCreate and TaskUpdate", async () => {
  const file = join(await mkdtemp(join(tmpdir(), "sidecar-")), "s.jsonl");
  const create = (id: string, n: string, subject: string) =>
    line({ type: "assistant", timestamp: t, message: { content: [{ type: "tool_use", id, name: "TaskCreate", input: { subject, activeForm: `${subject}ing` } }] } }) +
    line({ type: "user", timestamp: t, toolUseResult: { task: { id: n } }, message: { content: [{ type: "tool_result", tool_use_id: id, content: `Task #${n} created successfully: ${subject}` }] } });
  const update = (id: string, taskId: string, status: string) =>
    line({ type: "assistant", timestamp: t, message: { content: [{ type: "tool_use", id, name: "TaskUpdate", input: { taskId, status } }] } });
  await writeFile(file, create("c1", "1", "Spec") + create("c2", "2", "Build") + create("c3", "3", "Drop") + update("u1", "1", "completed") + update("u2", "2", "in_progress") + update("u3", "3", "deleted"));
  const r = new TranscriptReader(file);
  await r.update();
  assert.deepEqual(r.steps.map((s) => [s.id, s.subject, s.status]), [["1", "Spec", "completed"], ["2", "Build", "in_progress"]]);
});

test("recaps and edited files are read from Claude Code's own records", async () => {
  const { mkdtemp, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { TranscriptReader } = await import("../core/transcript.ts");
  const dir = await mkdtemp(join(tmpdir(), "sidecar-"));
  const path = join(dir, "t.jsonl");
  const lines = [
    { type: "file-history-snapshot", snapshot: { trackedFileBackups: { "/repo/a.ts": {}, "/repo/b.ts": {} } } },
    { type: "system", subtype: "away_summary", content: "Old recap.", timestamp: "2026-12-19T10:00:00Z" },
    { type: "file-history-delta", trackingPath: "/repo/c.ts" },
    { type: "system", subtype: "away_summary", content: " New recap. ", timestamp: "2026-12-19T11:00:00Z" },
  ];
  await writeFile(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const r = new TranscriptReader(path);
  await r.update();
  assert.deepEqual([...r.edited].sort(), ["/repo/a.ts", "/repo/b.ts", "/repo/c.ts"]);
  assert.equal(r.recap?.text, "New recap.");
});

test("skill usage counts Claude's runs, your slash commands and the replies a skill made", async () => {
  const { usageLine } = await import("../core/skill-usage.ts");
  const f = { size: 0, offset: 0, days: {}, last: {}, projects: {} } as any;
  const at = "2026-12-19T10:00:00Z";
  const lines = [
    { type: "assistant", timestamp: at, cwd: "/p/site", message: { content: [{ type: "tool_use", name: "Skill", input: { skill: "dp-taste" } }] } },
    { type: "assistant", timestamp: at, cwd: "/p/site", attributionSkill: "dp-taste", message: { usage: { output_tokens: 120 }, content: [] } },
    { type: "user", timestamp: at, cwd: "/p/site", message: { content: "<command-message>dp-taste</command-message>\n<command-name>/dp-taste</command-name>" } },
    { type: "user", timestamp: at, message: { content: "quoting <command-name>/dp-taste</command-name> in a prompt" } },
    { type: "api-request-blob", timestamp: at, body: '"name":"Skill","input":{"skill":"dp-taste"}' },
  ];
  for (const l of lines) usageLine(JSON.stringify(l), f);
  const day = Object.keys(f.days)[0]!;
  assert.deepEqual(f.days[day]["dp-taste"], [1, 1, 1, 120]);
  assert.deepEqual(f.projects["dp-taste"], ["site"]);
});

test("Bash calls are kept with the paths they name and when they ran", async () => {
  const { mkdtemp, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { TranscriptReader } = await import("../core/transcript.ts");
  const dir = await mkdtemp(join(tmpdir(), "sidecar-"));
  const path = join(dir, "t.jsonl");
  const use = (id: string, command: string, at: string) => ({
    type: "assistant",
    cwd: "/work",
    timestamp: at,
    message: { content: [{ type: "tool_use", id, name: "Bash", input: { command } }] },
  });
  const result = (id: string, at: string) => ({ type: "user", timestamp: at, message: { content: [{ type: "tool_result", tool_use_id: id }] } });
  const lines = [
    use("b1", "cd /repo && sed -i '' s/a/b/ x.ts", "2026-12-20T10:00:00Z"),
    result("b1", "2026-12-20T10:00:03Z"),
    use("b2", "sleep 100", "2026-12-20T10:01:00Z"),
    { type: "user", timestamp: "2026-12-20T10:02:00Z", message: { content: "never mind" } },
  ];
  await writeFile(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const r = new TranscriptReader(path);
  await r.update();
  assert.deepEqual(r.shell, [
    { paths: ["/work", "/repo"], from: Date.parse("2026-12-20T10:00:00Z"), to: Date.parse("2026-12-20T10:00:03Z") },
    { paths: ["/work"], from: Date.parse("2026-12-20T10:01:00Z"), to: Date.parse("2026-12-20T10:02:00Z") }, // closed by the next prompt
  ]);
});
