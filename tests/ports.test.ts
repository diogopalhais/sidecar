// Run: pnpm test. Checks that the server and the shell scripts read the same ports.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadPorts, parsePorts } from "../core/ports.ts";

const repo = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");

test("only WARD_ lines with a valid port count", () => {
  assert.deepEqual(parsePorts('# x\nWARD_A=1\n WARD_B="22" # note\nWARD_C=99999\nWARD_D=0\nOTHER=5\nWARD_E=x'), { WARD_A: 1, WARD_B: 22 });
});

test("your own file replaces the main and dev ports, for the server, sh and zsh alike", async () => {
  const home = await mkdtemp(join(tmpdir(), "ward-home-"));
  const own = join(home, ".claude", "ward", "ports.env");
  const shell = (sh: string) =>
    execFileSync(sh, ["-c", `WARD_REPO='${repo}'; . "$WARD_REPO/bin/ward-ports"; echo $WARD_MAIN_PORT $WARD_DEV_PORT $WARD_DOOR_PORT`], { env: { PATH: "/usr/bin:/bin", HOME: home } }).toString().trim();
  const server = () => Object.values(loadPorts(own)).join(" ");
  for (const read of [server, () => shell("/bin/sh"), () => shell("/bin/zsh")]) assert.equal(read(), "29273 29274 29275");
  await mkdir(join(home, ".claude", "ward"), { recursive: true });
  await writeFile(own, "WARD_MAIN_PORT=30001\nWARD_DOOR_PORT=1\n");
  for (const read of [server, () => shell("/bin/sh"), () => shell("/bin/zsh")]) assert.equal(read(), "30001 29274 29275");
});
