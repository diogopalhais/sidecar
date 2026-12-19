import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePlan } from "../core/plan.ts";

test("a plan file is a markdown checklist", () => {
  const steps = parsePlan("# Plan\n\n- [x] Spec\n- [~] Build\n* [>] Also building\n- [ ] Ship\nnot a step\n- [?] not a step");
  assert.deepEqual(steps.map((s) => [s.subject, s.status]), [
    ["Spec", "completed"],
    ["Build", "in_progress"],
    ["Also building", "in_progress"],
    ["Ship", "pending"],
  ]);
});
