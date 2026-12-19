// Run: pnpm test. Checks how Sidecar finds services and who started them.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  agentName,
  clean,
  DETACHED,
  excerpt,
  group,
  matchCall,
  nameOf,
  parseEnv,
  parseListeners,
  parseTable,
  readLine,
  starterOf,
  topOf,
  treeOf,
  type Titled,
} from "../core/services.ts";
import type { ServiceCall } from "../core/types.ts";

test("lsof output gives each process's listening addresses", () => {
  const out = "p80928\nf17\nn*:4321\np3038\nf21\nn[::1]:4401\nf22\nn127.0.0.1:4401\n";
  const found = parseListeners(out);
  assert.deepEqual(found.get(80928), [{ host: "*", port: 4321 }]);
  assert.deepEqual(found.get(3038)?.map((l) => l.host), ["[::1]", "127.0.0.1"]);
});

test("the process tree: start times, the top of a service, and what a stop takes", () => {
  const table = parseTable(
    [
      "    1     0 Mon Nov  9 08:00:00 2026     /sbin/launchd",
      "80906     1 Thu Dec 17 11:32:19 2026     /bin/zsh -c source /Users/me/.claude/shell-snapshots/snapshot-zsh.sh && pnpm dev",
      "80912 80906 Thu Dec 17 11:32:19 2026     /usr/local/bin/node /opt/homebrew/bin/pnpm dev --port 4321",
      "80916 80912 Thu Dec 17 11:32:20 2026     node /Users/me/Library/pnpm/pnpm dev --port 4321",
      "80928 80916 Thu Dec 17 11:32:20 2026     node /Users/me/site/node_modules/astro/astro.js dev --port 4321",
      "80930 80928 Thu Dec 17 11:32:21 2026     /Users/me/site/node_modules/esbuild/bin/esbuild --service",
      "  500   400 Fri Dec 18 09:00:00 2026     claude",
      "  501   500 Fri Dec 18 09:01:00 2026     vite",
    ].join("\n"),
  );
  assert.equal(topOf(80928, table)?.pid, 80912);
  assert.equal(topOf(501, table, 500)?.pid, 501);
  assert.equal(table.get(80928)?.startedAt, new Date(2026, 11, 17, 11, 32, 20).getTime());
  assert.equal(table.get(1)?.startedAt, new Date(2026, 10, 9, 8).getTime()); // a day padded with a space
  // Stopping takes the top of the tree and everything under it, never the shell above.
  assert.deepEqual(treeOf(80912, table).map((p) => p.pid), [80912, 80916, 80928, 80930]);
});

test("a server joins its listening parent, but never the Claude Code process above its shell", () => {
  const table = parseTable(
    [
      "  500     1 Fri Dec 18 09:00:00 2026     claude",
      "  510   500 Fri Dec 18 09:01:00 2026     /bin/zsh -c source /Users/me/.claude/shell-snapshots/s.sh && eval 'python3 -m http.server'",
      "  511   510 Fri Dec 18 09:01:00 2026     /Library/Frameworks/Python.framework/Versions/3.14/Resources/Python.app/Contents/MacOS/Python -m http.server 8765",
      "  600     1 Fri Dec 18 09:02:00 2026     node wrangler dev",
      "  601   600 Fri Dec 18 09:02:01 2026     workerd serve",
    ].join("\n"),
  );
  const listeners = new Map([
    [500, [{ host: "127.0.0.1", port: 57487 }]],
    [511, [{ host: "127.0.0.1", port: 8765 }]],
    [600, [{ host: "127.0.0.1", port: 8787 }]],
    [601, [{ host: "127.0.0.1", port: 9229 }]],
  ]);
  const groups = group(listeners, table);
  assert.deepEqual([...groups.keys()].sort(), [500, 511, 600]);
  assert.deepEqual(groups.get(600)?.map((l) => l.port), [8787, 9229]);
});

test("names are the program and its subcommand", () => {
  assert.equal(nameOf("node /Users/me/site/node_modules/.bin/../astro/astro.js dev --port 4321 --host"), "astro dev");
  assert.equal(nameOf("node --no-warnings /Users/me/.npm/_npx/1/node_modules/.bin/wrangler dev --port 8787"), "wrangler dev");
  assert.equal(nameOf("/usr/bin/node /Users/me/work/node_modules/portless/dist/cli.js proxy start"), "portless proxy");
  assert.equal(nameOf("/opt/homebrew/opt/postgresql@16/bin/postgres -D /opt/homebrew/var/postgresql@16"), "postgres");
  assert.equal(nameOf("python3 -m http.server 8000"), "http.server");
  assert.equal(nameOf("/Library/Frameworks/Python.framework/Versions/3.14/Resources/Python.app/Contents/MacOS/Python -m http.server 8765"), "http.server");
  assert.equal(clean("/usr/local/bin/node /opt/homebrew/bin/pnpm dev --port 4321"), "pnpm dev --port 4321");
  assert.equal(clean("/usr/bin/node /Users/me/work/node_modules/portless/dist/cli.js proxy start"), "portless proxy start");
  assert.equal(clean("/usr/bin/node /Users/me/sidecar/node_modules/vite/bin/vite.js"), "vite");
});

test("the environment says who started a process", () => {
  const agent = starterOf(
    parseEnv(
      "node astro.js dev TERM_PROGRAM=iTerm.app ITERM_SESSION_ID=w0t1p0:ABC CLAUDE_CODE_SESSION_ID=b13a CLAUDE_PID=91633 AI_AGENT=claude-code_2-1-336_agent CLAUDE_JOB_DIR=/Users/me/.claude/jobs/9b11f623",
    ),
  );
  assert.deepEqual(agent, { kind: "agent", agent: "Claude Code 2.1.336", sessionId: "b13a", alive: false, jobId: "9b11f623" });
  assert.deepEqual(starterOf(parseEnv("node cli.js TERM_PROGRAM=iTerm.app ITERM_SESSION_ID=w0t0p0:AEA XPC_SERVICE_NAME=0")), {
    kind: "terminal",
    terminal: "iTerm",
  });
  assert.deepEqual(starterOf(parseEnv("node vite XPC_SERVICE_NAME=dev.sidecar.server")), { kind: "launchd", label: "dev.sidecar.server" });
  assert.deepEqual(starterOf(parseEnv("node vite XPC_SERVICE_NAME=0")), { kind: "unknown" });
  assert.equal(agentName("codex_agent"), "codex");
});

const call = (command: string, at: number, extra: Partial<ServiceCall> = {}): ServiceCall => ({
  tool: "Bash",
  command,
  background: false,
  detached: false,
  subagent: false,
  at,
  ...extra,
});

test("the call that started a service names its program and most of its arguments", () => {
  const start = 1_000_000;
  const calls = [
    call("pnpm dev --port 4000", start - 5_000),
    call("rm -rf dist && pnpm exec astro build --outDir $D/tmp/dist-check; pnpm exec astro preview --outDir $D/tmp/dist-check --port 4398 &", start - 6_000),
    call("pnpm exec astro preview --outDir $D/tmp/dist-check --port 4397 &", start - 2 * 3600_000), // too early
    call("cat notes.md", start - 1_000),
  ];
  const commands = ["/opt/homebrew/bin/pnpm exec astro preview --outDir /Users/me/.claude/jobs/9b/tmp/dist-check --port 4398"];
  const found = matchCall(calls, start, commands);
  assert.equal(found, calls[1]);
  assert.equal(excerpt(found!.command, commands), "pnpm exec astro preview --outDir $D/tmp/dist-check --port 4398");
  assert.equal(matchCall([call("cat notes.md", start)], start, commands), undefined);
  assert.equal(excerpt("cd x && sh -c 'python3 -m http.server 8765 --bind 127.0.0.1'", ["Python -m http.server 8765 --bind 127.0.0.1"]), "http.server 8765 --bind 127.0.0.1");
});

test("detached commands are told apart from redirects and &&", () => {
  assert.ok(DETACHED.test("nohup pnpm dev > log 2>&1"));
  assert.ok(DETACHED.test("(pnpm preview > log 2>&1 &) ; sleep 4"));
  assert.ok(DETACHED.test("pnpm dev &"));
  assert.ok(!DETACHED.test("pnpm build && pnpm test 2>&1"));
});

test("transcript lines give the Bash calls and the session's title", () => {
  const index: Titled = { calls: [] };
  readLine(JSON.stringify({ type: "ai-title", aiTitle: "Fix the grid" }), false, index);
  readLine(JSON.stringify({ type: "custom-title", customTitle: "Site grid" }), false, index);
  readLine(
    JSON.stringify({
      type: "assistant",
      timestamp: "2026-12-17T11:32:19.000Z",
      message: {
        content: [
          { type: "tool_use", name: "Bash", input: { command: "pnpm dev --port 4321", description: "Start the dev server", run_in_background: true } },
          { type: "tool_use", name: "Read", input: { file_path: "a" } },
        ],
      },
    }),
    true,
    index,
  );
  assert.equal(index.customTitle, "Site grid");
  assert.equal(index.aiTitle, "Fix the grid");
  assert.deepEqual(index.calls, [
    {
      tool: "Bash",
      command: "pnpm dev --port 4321",
      description: "Start the dev server",
      background: true,
      detached: false,
      subagent: true,
      at: Date.parse("2026-12-17T11:32:19.000Z"),
    },
  ]);
});
