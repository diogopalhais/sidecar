// Run: pnpm test. Checks what the standup reads from a transcript, which commits count as shipped, and its text.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSession, withoutPrs } from "../core/standup.ts";
import { standupText } from "../core/standup-text.ts";

const at = (s: number) => new Date(s * 1000).toISOString();
const line = (r: object) => JSON.stringify(r);
const said = (type: string, content: unknown, s: number, more = {}) => line({ type, cwd: "/r", timestamp: at(s), message: { role: type, content }, ...more });

test("a session: its title, where it works now, its recap without the hint, and its follow-ups", () => {
  const report = { type: "tool_use", id: "1", name: "mcp__ward__report", input: { type: "follow_up", title: "Test on Safari" } };
  const s = parseSession("id", [
    '"cut line',
    said("user", "Make it fast", 10),
    said("assistant", [{ type: "text", text: "It is fast now. More detail." }, report], 20),
    line({ type: "ai-title", aiTitle: "Speed" }),
    line({ type: "system", subtype: "away_summary", content: "Pages load faster (all of them). Next: merge. (turn off recaps in /config)", timestamp: at(30) }),
    said("user", "<command-name>/clear</command-name>", 40, { cwd: "/r/app" }),
  ].join("\n"))!;
  assert.deepEqual([s.title, s.cwd, s.at, s.text], ["Speed", "/r/app", 40_000, "Pages load faster (all of them). Next: merge."]);
  assert.deepEqual(s.later, [{ title: "Test on Safari", at: 20_000 }]);
  const plain = parseSession("id", [said("user", "Make it fast", 10), said("assistant", [{ type: "text", text: "It is fast now. More detail." }], 20)].join("\n"))!;
  assert.deepEqual([plain.title, plain.text], ["Make it fast", "It is fast now."]);
  assert.equal(parseSession("id", said("user", "<local-command>", 10)), undefined); // you sent it nothing
});

test("a commit that a merged pull request brought in is not listed again", () => {
  const commit = (id: string, subject: string) => ({ id, subject, at: 1 });
  const merged = [{ number: 7, oid: "m", headlines: ["Part one"] }];
  const left = withoutPrs([commit("m", "Any title"), commit("x", "Squashed (#7)"), commit("y", "Part one"), commit("z", "Direct (#8)")], merged);
  assert.deepEqual(left.map((c) => c.title), ["Direct (#8)"]);
});

test("the text leaves out empty lists and cuts long ones", () => {
  const text = standupText({
    since: 0,
    projects: [{
      key: "/r", name: "r", uncommitted: 1, ahead: 0, later: [],
      shipped: Array.from({ length: 8 }, (_, i) => ({ title: i ? `c${i}` : "x".repeat(300), at: 1, number: i || undefined })),
      open: [], sessions: [{ id: "1", title: "Speed", text: "Pages load faster. Next: merge.", at: 1 }],
    }],
  });
  const lines = text.split("\n");
  assert.equal(lines[2]!.length, 102);
  assert.deepEqual(lines.slice(3, 5), ["- c1 (#1)", "- c2 (#2)"]);
  assert.deepEqual(lines.slice(8), ["- and 2 more", "Open:", "- 1 file not committed", "Worked on:", "- Speed: Pages load faster."]);
});
