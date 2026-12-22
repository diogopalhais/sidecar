// Run: pnpm test. Checks what hook events and the status line change.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HookStore } from "../core/hooks.ts";

const ev = (hook_event_name: string, extra: object = {}) => ({ session_id: "s1", hook_event_name, ...extra });

test("a permission request waits until the tool runs", () => {
  const h = new HookStore();
  assert.equal(h.event(ev("PermissionRequest", { tool_name: "Bash", tool_input: { command: "pnpm deploy", description: "Deploy the preview" } }), 1000), true);
  assert.deepEqual(h.get("s1")?.waiting, { kind: "permission", text: "pnpm deploy", since: 1000 });
  assert.equal(h.event(ev("PostToolUse")), true);
  assert.equal(h.get("s1")?.waiting, undefined);
});

test("the permission notification is a fallback, and a denial or a new prompt clears it", () => {
  const h = new HookStore();
  h.event(ev("Notification", { notification_type: "permission_prompt", message: "Claude needs your permission to use Bash" }), 5);
  assert.equal(h.get("s1")?.waiting?.text, "Claude needs your permission to use Bash");
  h.event(ev("PermissionDenied"));
  assert.equal(h.get("s1")?.waiting, undefined);
  h.event(ev("Notification", { notification_type: "elicitation_dialog", message: "Pick a workspace" }));
  assert.equal(h.get("s1")?.waiting?.kind, "question");
  h.event(ev("UserPromptSubmit"));
  assert.equal(h.get("s1")?.waiting, undefined);
});

test("questions and plans are left to the transcript; idle notifications change nothing", () => {
  const h = new HookStore();
  assert.equal(h.event(ev("PermissionRequest", { tool_name: "AskUserQuestion", tool_input: {} })), false);
  assert.equal(h.event(ev("Notification", { notification_type: "idle_prompt" })), false);
  assert.equal(h.get("s1")?.waiting, undefined);
});

test("the status line gives cost and context use", () => {
  const h = new HookStore();
  assert.equal(h.status({ session_id: "s1", cost: { total_cost_usd: 1.25 }, context_window: { used_percentage: 42.5 } }), true);
  assert.deepEqual([h.get("s1")?.cost, h.get("s1")?.contextPercent], [1.25, 42.5]);
  assert.equal(h.status({ session_id: "s1", cost: { total_cost_usd: 1.25 }, context_window: { used_percentage: 42.5 } }), false);
});

test("Stop lists the session's loops; an empty list removes them; SessionEnd forgets the session", () => {
  const h = new HookStore();
  const cron = { id: "4aec238d", schedule: "*/30 * * * *", recurring: true, prompt: "say hi", next_fire_at: 1797638663399.12 };
  assert.equal(h.event(ev("Stop", { session_crons: [cron] })), true);
  assert.deepEqual(h.get("s1")?.crons, [{ id: "4aec238d", schedule: "*/30 * * * *", recurring: true, prompt: "say hi", nextAt: 1797638663399 }]);
  assert.equal(h.event(ev("Stop", { session_crons: [cron] })), false);
  assert.equal(h.event(ev("Stop", { session_crons: [] })), true);
  assert.equal(h.get("s1")?.crons, undefined);
  h.event(ev("PermissionRequest", { tool_name: "Bash", tool_input: { command: "ls" } }));
  assert.equal(h.event(ev("SessionEnd")), true);
  assert.equal(h.get("s1"), undefined);
});

test("every hook event updates the permission mode", async () => {
  const { HookStore } = await import("../core/hooks.ts");
  const store = new HookStore();
  assert.equal(store.event({ session_id: "s", hook_event_name: "UserPromptSubmit", permission_mode: "plan" }), true);
  assert.equal(store.get("s")?.permissionMode, "plan");
  assert.equal(store.event({ session_id: "s", hook_event_name: "PostToolUse", permission_mode: "plan" }), false);
  assert.equal(store.event({ session_id: "s", hook_event_name: "Notification", notification_type: "idle_prompt", permission_mode: "auto" }), true);
  assert.equal(store.get("s")?.permissionMode, "auto");
});

test("a job's record: mode from its flags, PR links, repeats merged, newest first", async () => {
  const { toJob } = await import("../core/jobs.ts");
  const job = toJob(
    "9b11f623",
    {
      name: "Grid",
      state: "done",
      output: { result: "Done." },
      children: [{ kind: "pr", href: "https://github.com/me/site/pull/2" }, { kind: "pr", href: "javascript:alert(1)" }],
      respawnFlags: ["--reply-on-resume", "--permission-mode", "auto"],
      sessionId: "a",
      resumeSessionId: "b",
      updatedAt: "2026-12-17T22:20:27.156Z",
    },
    [
      JSON.stringify({ at: "2026-12-17T22:00:00Z", state: "working", detail: "x" }),
      JSON.stringify({ at: "2026-12-17T22:01:00Z", state: "working", detail: "x" }),
      JSON.stringify({ at: "2026-12-17T22:02:00Z", state: "blocked", detail: "y" }),
    ],
  );
  assert.equal(job.permissionMode, "auto");
  assert.equal(job.result, "Done.");
  assert.deepEqual(job.links, [{ kind: "pr", url: "https://github.com/me/site/pull/2", label: "PR #2" }]);
  assert.deepEqual(job.timeline.map((e) => e.state), ["blocked", "working"]);
  assert.deepEqual(job.sessionIds, ["a", "b"]);
});

test("cost and limits survive a restart; prompts, ended sessions and limits that reset do not", async () => {
  const { mkdtemp, writeFile } = await import("node:fs/promises");
  const path = `${await mkdtemp(`${(await import("node:os")).tmpdir()}/ward-hooks-`)}/status-lines.json`;
  const now = Date.now();
  const line = (id: string, cost: number) => ({
    session_id: id,
    cost: { total_cost_usd: cost },
    rate_limits: { five_hour: { used_percentage: 10, resets_at: (now + 60_000) / 1000 }, seven_day: { used_percentage: 7, resets_at: (now + 600_000) / 1000 } },
  });
  const a = new HookStore(path);
  a.status(line("one", 1));
  a.status(line("two", 2));
  a.event({ session_id: "one", hook_event_name: "Notification", notification_type: "permission_prompt", message: "x" });
  a.event({ session_id: "two", hook_event_name: "SessionEnd" });
  await a.save();

  const b = new HookStore(path);
  b.status(line("one", 5)); // arrived before the file was read
  await b.load();
  assert.equal(b.get("one")?.cost, 5);
  const c = new HookStore(path);
  await c.load(now + 120_000);
  assert.deepEqual([c.get("one")?.cost, c.get("one")?.waiting, c.get("two"), c.limits?.fiveHour, c.limits?.week?.percent], [1, undefined, undefined, undefined, 7]);
  await writeFile(path, "{ broken");
  await new HookStore(path).load();
});
