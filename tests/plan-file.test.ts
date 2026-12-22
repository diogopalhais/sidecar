// Run: pnpm test. Checks when a session's plan is ready to start.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parsePlanFile, readyPlan, saysStart, settlePlan, startPrompt } from "../core/plan-file.ts";

test("the title and parts come from the headings, not from code", () => {
  assert.deepEqual(parsePlanFile("# Ward: `x`\n\n## 1. First **part**\n- a\n### deeper\n```sh\n# comment\n## no\n```\n## 2) Second ##\n"), {
    title: "Ward: x",
    parts: ["First part", "Second"],
  });
});

test("a plan shows until it is started, and again when it is written again", async () => {
  const base = await mkdtemp(join(tmpdir(), "ward-plan-"));
  const started = join(base, "data", "started.json");
  const dir = join(base, "abc-1-drafts");
  await mkdir(dir);
  const file = join(dir, "plan-for-review.md");
  const ready = () => readyPlan("abc-1", base, started);
  assert.equal(await ready(), undefined);
  await writeFile(file, "  \n");
  assert.equal(await ready(), undefined);
  await writeFile(file, "# One\n## A\n");
  await utimes(file, 1000, 1000);
  const plan = (await ready())!;
  assert.deepEqual([plan.title, plan.parts], ["One", ["A"]]);
  assert.match(startPrompt(plan), new RegExp(`plan in ${file} now`));
  await settlePlan("abc-1", plan, started);
  assert.equal(await ready(), undefined);
  await writeFile(file, "# Two\n");
  await utimes(file, 2000, 2000);
  assert.equal((await ready())?.title, "Two");
  assert.equal(await readyPlan("../abc-1", base, started), undefined);
});

test("typing that it can start counts; asking for something else does not", () => {
  for (const s of ["start", "Start.", "ok, go ahead", "yes", "yes, start the plan", "implement it now", "Great! Please proceed with the plan"]) assert.equal(saysStart(s), true, s);
  for (const s of ["", "yes. add that to the plan", "this last part implement now", "start with part 2", "don't start", "go back"]) assert.equal(saysStart(s), false, s);
});
