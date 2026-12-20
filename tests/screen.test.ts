// Run: pnpm test. Checks how menus and the input box are read from a terminal screen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { exitChoice, keysFor, parseMenu } from "../core/screen.ts";

const screen = (name: string) => readFileSync(new URL(`./fixtures/${name}.txt`, import.meta.url), "utf8");

test("a permission prompt: four numbered options, a wrapped one, the cursor on the first", () => {
  const menu = parseMenu(screen("permission"))!;
  assert.equal(menu.question, "Do you want to proceed?");
  assert.deepEqual(
    menu.options.map((o) => o.label),
    [
      "Yes",
      "Yes, and always allow access to /Users/me/projects/some-folder/with-a-long-name/xxxxxxxxxxx from this project",
      "Yes, and switch to auto mode · auto mode handles these prompts for you",
      "No",
    ],
  );
  assert.equal(menu.options[1]!.label, "Yes, and always allow access to /Users/me/projects/some-folder/with-a-long-name/xxxxxxxxxxx from this project");
  assert.equal(menu.options[1]!.detail, undefined);
  assert.equal(menu.selected, 0);
  assert.equal(parseMenu(screen("permission-second"))!.selected, 1);
});

test("a question: options with descriptions; the folder trust menu without numbers", () => {
  const q = parseMenu(screen("question"))!;
  assert.equal(q.question, "Which colour do you prefer, red or blue?");
  assert.deepEqual(q.options, [
    { label: "Red", detail: "Choose red." },
    { label: "Blue", detail: "Choose blue." },
    { label: "Type something else" },
  ]);
  const t = parseMenu(screen("trust"))!;
  assert.equal(t.question, "Files here can run code without asking. Learn more");
  assert.deepEqual(t.options.map((o) => o.label), ["No, exit", "Yes, I trust this folder"]);
});

test("no menu while idle or working", () => {
  for (const name of ["idle-classic", "idle-after", "working-fullscreen"]) assert.equal(parseMenu(screen(name)), undefined, name);
});

test("keys move from the cursor to the option, then press Enter", () => {
  const menu = parseMenu(screen("permission-second"))!;
  assert.deepEqual(keysFor(menu, 3), ["down", "down", "enter"]);
  assert.deepEqual(keysFor(menu, 0), ["up", "enter"]);
  assert.deepEqual(keysFor(menu, 1), ["enter"]);
});

test("a narrow iTerm pane: wrapped options and empty cells read as NUL", () => {
  const menu = parseMenu(screen("permission-narrow-iterm"))!;
  assert.equal(menu.question, "Do you want to proceed?");
  assert.equal(menu.options.length, 4);
  assert.deepEqual([menu.options[0]!.label, menu.options[3]!.label], ["Yes", "No"]);
  assert.equal(menu.options[1]!.label, "Yes, and always allow access to /Users/me/projects/a-long-folder-nae/with-a-long-subfolder/ from this project");
  assert.equal(menu.options[2]!.label, "Yes, and switch to auto mode · auto mode handles these prompts for you");
});

test("a process finds its nearest ancestor among the given pids", async () => {
  const { ancestorIn } = await import("../core/terminal.ts");
  assert.equal(await ancestorIn(process.pid, new Set([process.ppid])), process.ppid);
  assert.equal(await ancestorIn(process.pid, new Set([999_999])), undefined);
});

test("/exit with background work running: Claude Code asks first, and Exit and stop tasks is first", () => {
  const menu = parseMenu(screen("exit-background"))!;
  assert.deepEqual(
    menu.options.map((o) => o.label),
    ["Exit and stop tasks", "Move to background and exit", "Stay"],
  );
  assert.equal(menu.selected, 0);
  assert.equal(exitChoice(menu), 0);
  assert.equal(exitChoice({ ...menu, options: [{ label: "Yes" }, { label: "No" }] }), undefined);
});
