// Run: pnpm test. Checks which prompt option the a and d keys pick.
import assert from "node:assert/strict";
import { test } from "node:test";
import { allowIndex, denyIndex } from "../src/Keyboard.tsx";

test("a picks the plain Yes, never always allow or auto mode", () => {
  assert.equal(allowIndex(["Yes", "Yes, and always allow access to /tmp from this project", "Yes, and switch to auto mode", "No"]), 0);
  assert.equal(allowIndex(["Yes, and don't ask again for pnpm deploy commands", "Yes", "No"]), 1);
});

test("a on a plan picks manual approval; with only risky choices it picks nothing", () => {
  assert.equal(allowIndex(["Yes, and bypass permissions", "Yes, and auto-accept edits", "Yes, manually approve edits", "No, keep planning"]), 2);
  assert.equal(allowIndex(["Yes, and bypass permissions", "Yes, and auto-accept edits", "No, keep planning"]), undefined);
  assert.equal(allowIndex(["Yes, and always allow access to /tmp"]), undefined);
});

test("a on a question picks nothing; one safe Yes is enough", () => {
  assert.equal(allowIndex(["Red", "Blue", "Type something else"]), undefined);
  assert.equal(allowIndex(["No, exit", "Yes, I trust this folder"]), 1);
});

test("d picks the first No", () => {
  assert.equal(denyIndex(["Yes", "Yes, and always allow", "No"]), 2);
  assert.equal(denyIndex(["Yes, manually approve edits", "No, keep planning"]), 1);
  assert.equal(denyIndex(["Red", "Blue"]), undefined);
});
