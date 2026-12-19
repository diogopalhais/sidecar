// Run: pnpm test. Checks which closing questions count as a proposed next step.
import assert from "node:assert/strict";
import { test } from "node:test";
import { suggestion } from "../core/suggest.ts";

test("a closing question that asks for approval is the suggestion, in Claude's words", () => {
  assert.equal(
    suggestion("Done. All tests pass.\n\nShould I mark it done and start **step 6**, the `permanent setup`?"),
    "Should I mark it done and start step 6, the permanent setup?",
  );
  assert.equal(
    suggestion("Fixed.\n\nThe PR is open. Want me to request a review from the team?"),
    "The PR is open. Want me to request a review from the team?",
  );
});

test("dots in names, a note after the question, and other phrasings", () => {
  assert.equal(
    suggestion("Should I commit step 1, and move the spec into it as `docs/spec.md`?"),
    "Should I commit step 1, and move the spec into it as docs/spec.md?",
  );
  assert.equal(
    suggestion("Should I start the report tool? I can wait until you have seen a real prompt."),
    "Should I start the report tool?",
  );
  assert.equal(suggestion("Only sessions have avatars. Should they get avatars too?"), "Only sessions have avatars. Should they get avatars too?");
});

test("no suggestion for a plain answer, an open question, or a question earlier in the reply", () => {
  assert.equal(suggestion("The grid overflows because of min-width."), undefined);
  assert.equal(suggestion("Which colour do you prefer?"), undefined);
  assert.equal(suggestion("Should I fix it?\n\nI fixed it anyway and the tests pass."), undefined);
  assert.equal(suggestion(undefined), undefined);
});

test("the first sentence skips headings and keeps names with dots", async () => {
  const { firstSentence } = await import("../core/suggest.ts");
  assert.equal(firstSentence("## Done\n\nFixed the grid in `Scrapbook.tsx`. Tests pass."), "Fixed the grid in Scrapbook.tsx.");
  assert.equal(firstSentence(undefined), undefined);
});

test("a summary needs a title and steps, and keeps at most five", async () => {
  const { toProposal } = await import("../core/summarize.ts");
  const steps = ["a", "b", "", "c", "d", "e", "f"];
  assert.deepEqual(toProposal({ structured_output: { title: " Build it ", steps } }), { title: "Build it", steps: ["a", "b", "c", "d", "e"] });
  assert.throws(() => toProposal({ is_error: true }));
  assert.throws(() => toProposal({ structured_output: { title: "x" } }));
});
