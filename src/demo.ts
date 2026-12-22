// Sample sessions for checking every state and the worst data. Open /?demo.
import type { ActivityData, BranchStatus, DiffPart, PrDetail, RepoWork, Session, Snapshot, Standup } from "../core/types.ts";

function demoActivity(now: number): ActivityData {
  const s = 1000;
  const tool = (id: string, tool: string, verb: string, target: string, ago: number, status: "running" | "done" | "error" = "done") => ({
    id, tool, verb, target, time: now - ago * s, status,
  });
  return {
    turns: [
      {
        id: "3", prompt: "the grid still overflows on phones, fix the column widths and check screenshots", time: now - 95 * s, toolCount: 7,
        tools: [
          tool("t1", "Read", "Reading", "Scrapbook.tsx", 90), tool("t2", "Read", "Reading", "scrapbook.css", 88),
          tool("t3", "Grep", "Searching", "grid-template-columns", 80), tool("t4", "Edit", "Editing", "scrapbook.css", 60),
          tool("t5", "Bash", "Running", "pnpm check", 40, "error"), tool("t6", "Edit", "Editing", "Scrapbook.tsx", 10),
          tool("t7", "Edit", "Editing", "Scrapbook.tsx", 4, "running"),
        ],
      },
      { id: "2", prompt: "/dp-taste review the scrapbook", time: now - 30 * 60 * s, endedAt: now - 26 * 60 * s, durationMs: 240 * s, toolCount: 2,
        tools: [tool("t8", "Skill", "Using skill", "dp-taste", 1790), tool("t9", "Read", "Reading", "layout.md", 1780)] },
      { id: "1", prompt: "why does the scrapbook grid overflow at 390px?", time: now - 50 * 60 * s, endedAt: now - 47 * 60 * s, durationMs: 180 * s, toolCount: 0, tools: [] },
    ],
    agents: [
      { id: "a1", kind: "subagent", type: "Explore", label: "Find every grid that sets fixed columns", background: true, started: now - 75 * s, status: "running" },
      { id: "a2", kind: "shell", label: "Start the dev server", background: true, started: now - 20 * 60 * s, status: "running" },
      { id: "a3", kind: "subagent", type: "claude-code-guide", label: "Check how container queries fall back", background: true, started: now - 40 * 60 * s, ended: now - 38 * 60 * s, status: "done" },
      { id: "a4", kind: "shell", label: "Record the phone video", background: true, started: now - 35 * 60 * s, ended: now - 33 * 60 * s, status: "failed" },
    ],
    tools: { Edit: 3, Read: 3, Bash: 1, Grep: 1, Skill: 1 },
    skills: { "dp-taste": 1 },
    toolTotal: 9,
  };
}

export function demoSnapshot(): Snapshot {
  const now = Date.now();
  const min = 60_000;
  const base = (over: Partial<Session> & Pick<Session, "key" | "title" | "state">): Session => ({
    pid: 1,
    sessionId: over.key,
    kind: "interactive",
    registryStatus: "busy",
    stateSince: now - 3 * min,
    cwd: "/Users/me/projects/site",
    projectKey: "/Users/me/projects/site",
    projectName: "site",
    startedAt: now - 50 * min,
    activeSince: now - 50 * min,
    model: "claude-opus-5-5",
    contextTokens: 84_000,
    transcriptFound: true,
    terminal: "iTerm",
    waits: [],
    repo: "me/site",
    linesAdded: 212,
    linesRemoved: 48,
    cost: 0.84,
    contextPercent: 42,
    ...over,
  });

  const work = (over: Partial<RepoWork>): RepoWork => ({
    root: "/Users/me/projects/site", dir: "~/projects/site", name: "site", own: true, edited: 0, uncommitted: 0, ahead: 0, behind: 0,
    remote: true, repo: "me/site", base: "main", worktree: false, ...over,
  });
  const pr = (number: number, title: string, over: Partial<PrDetail> & { verdict: PrDetail["verdict"] }): PrDetail => ({
    repo: "me/site", number, url: `https://github.com/me/site/pull/${number}`, title, base: "main", head: `h${number}`, additions: 18, deletions: 41,
    mine: true, draft: false, changesRequested: false, checks: [{ name: "lint", state: "passed" }], comments: [], commentCount: 0, ...over,
  });
  // One idle session for each step of the way to a merge, on its own project.
  const steps: { title: string; work: Partial<RepoWork>[]; status?: BranchStatus; planned?: boolean }[] = [
    { title: "Commit, on main", work: [{ branch: "main", head: "x", sha: "x", edited: 3, uncommitted: 3 }], planned: true },
    { title: "Push", work: [{ branch: "step/push", head: "x", edited: 88, ahead: 5 }], planned: true },
    { title: "Behind the remote", work: [{ branch: "step/behind", head: "x", sha: "y", edited: 2, ahead: 1, behind: 3 }] },
    { title: "Conflicts and failing checks", work: [{ branch: "step/conflict", head: "h51", sha: "h51", edited: 2 }], status: { base: "main", head: "h51", ahead: 2, pr: pr(51, "Conflicts", { verdict: { can: "no", text: "Conflicts with main", needsYou: true, reasons: ["1 check fails"] }, blocked: "conflict", checks: [{ name: "test", state: "failed" }] }) } },
    { title: "Draft", work: [{ branch: "step/draft", head: "h52", sha: "h52", edited: 2 }], status: { base: "main", head: "h52", ahead: 2, pr: pr(52, "Draft", { verdict: { can: "no", text: "Draft", needsYou: false, reasons: [] }, draft: true }) } },
    { title: "Waiting for a review", work: [{ branch: "step/review", head: "h53", sha: "h53", edited: 2 }], status: { base: "main", head: "h53", ahead: 2, pr: pr(53, "Review", { verdict: { can: "no", text: "Cannot merge yet", needsYou: false, reasons: ["1 check still runs", "A review is required"] }, checks: [{ name: "test", state: "running" }] }) } },
    { title: "Merge", work: [{ branch: "step/merge", head: "h54", sha: "h54", edited: 2 }], status: { base: "main", head: "h54", ahead: 2, pr: pr(54, "Merge", { verdict: { can: "yes", text: "Can merge", needsYou: true, reasons: [] } }) } },
    { title: "Merged", work: [{ branch: "step/merged", head: "h55", sha: "h55", edited: 2 }], status: { base: "main", ahead: 0, pr: pr(55, "Merged", { verdict: { can: "merged", text: "Merged into main", needsYou: false, reasons: [] } }) }, planned: true },
    { title: "Pushed to main", work: [{ branch: "main", head: "x", sha: "x", edited: 2 }] },
    { title: "No remote", work: [{ branch: "main", head: "x", edited: 2, remote: false, repo: undefined }] },
    { title: "Two repos", work: [{ branch: "step/push", head: "x", edited: 2, ahead: 1 }, { root: "/w", dir: "~/w", name: "a-second-worktree-with-a-long-folder-name", own: false, worktree: true, branch: "feat/another-long-branch-name-for-truncation", head: "x", edited: 1, uncommitted: 1 }] },
  ];
  const FLOW = "/Users/me/projects/every-step";

  return {
    now,
    sound: true,
    // ?demo&connect shows the notice for a Claude Code that is not connected.
    connection: new URLSearchParams(location.search).has("connect") ? { hooks: false, statusLine: "none" } : { hooks: true, statusLine: "ward" },
    limits: { fiveHour: { percent: 34, resetsAt: now + 2 * 3600_000 }, week: { percent: 82, resetsAt: now + 3 * 86400_000 } },
    prs: {
      checkedAt: now - 70_000,
      repos: {
        "me/site": { url: "https://github.com/me/site", private: false, description: "My personal site: scrapbook, writing and experiments", stars: 12, issues: 3, pushedAt: now - 2 * 3600_000, license: "MIT" },
      },
      branches: {
        "me/site": { name: "main", checks: "passed" },
        "me/an-extremely-long-repository-name-for-testing-truncation": { name: "main", checks: "failed" },
      },
      items: [
        { url: "https://github.com/me/site/pull/41", repo: "me/site", number: 41, title: "Scrapbook: fit the grid on phones", draft: false, updatedAt: now, role: "mine", branch: "fix/scrapbook-grid", checks: "failed", review: "required", needsYou: true, why: "checks failing" },
        { url: "https://github.com/me/site/pull/1288", repo: "me/site", number: 1288, title: "Rate-limit the export endpoint per workspace, with a longer title to test truncation", draft: false, updatedAt: now, role: "review", author: "a-colleague", needsYou: true, why: "review requested" },
        { url: "https://github.com/me/site/pull/39", repo: "me/site", number: 39, title: "README: install and run", draft: false, updatedAt: now, role: "mine", branch: "docs/readme", checks: "passed", review: "approved", needsYou: true, why: "ready to merge" },
        { url: "https://github.com/me/an-extremely-long-repository-name-for-testing-truncation/pull/7", repo: "me/an-extremely-long-repository-name-for-testing-truncation", number: 7, title: "dp-taste: hover rules", draft: true, updatedAt: now, role: "mine", branch: "taste-hover", checks: "running", review: "none", needsYou: false },
        { url: "https://github.com/me/site/pull/40", repo: "me/site", number: 40, title: "Nightly report script", draft: false, updatedAt: now, role: "mine", branch: "nightly", checks: "none", review: "required", needsYou: false },
      ],
    },
    branches: {
      "me/site#fix/scrapbook-grid": {
        base: "main", head: "a1", ahead: 3,
        pr: {
          repo: "me/site", number: 41, url: "https://github.com/me/site/pull/41", title: "Scrapbook: fit the grid on phones", base: "main", head: "a1", additions: 212, deletions: 48,
          mine: true, draft: false, changesRequested: true,
          verdict: { can: "no", text: "Cannot merge yet", needsYou: true, reasons: ["1 check fails", "1 check still runs", "Changes are requested", "1 unresolved thread"] },
          checks: [
            { name: "test / playwright (webkit, phone, shard 2 of 4, with a long name to test truncation)", state: "failed", url: "https://github.com/me/site/actions/runs/1" },
            { name: "preview", state: "running", url: "https://github.com/me/site/actions/runs/2" },
            { name: "lint", state: "passed" }, { name: "types", state: "passed" }, { name: "docs", state: "skipped" },
          ],
          commentCount: 27,
          comments: [
            { id: "1", kind: "thread", author: "a-colleague", text: "This also changes the desktop grid. Can the minimum apply only under 40rem?", at: now - 9 * min, url: "https://github.com/me/site/pull/41#r1", where: "src/components/scrapbook/a-very-long-folder-name-for-truncation/scrapbook.css:118", replies: 2 },
            { id: "2", kind: "changes", author: "a-colleague", text: "", at: now - 9 * min, url: "https://github.com/me/site/pull/41#r2" },
            { id: "3", kind: "comment", author: "preview-deployments-bot-with-a-long-name", text: "Preview is ready at https://fix-scrapbook-grid.site-preview.example.com/scrapbook/with/a/long/path/that/does/not/break", at: now - 30 * min, url: "https://github.com/me/site/pull/41#r3" },
            { id: "4", kind: "approved", author: "second-reviewer", text: "Looks good on my phone.", at: now - 3 * 3600_000, url: "https://github.com/me/site/pull/41#r4" },
            { id: "5", kind: "review", author: "third-reviewer", text: "Two questions, nothing that blocks.", at: now - 4 * 3600_000, url: "https://github.com/me/site/pull/41#r5" },
            { id: "6", kind: "comment", author: "me", text: "Screenshots at 320, 390 and 1280px are in the description.", at: now - 5 * 3600_000, url: "https://github.com/me/site/pull/41#r6" },
          ],
        },
      },
      "me/site#docs/readme": {
        base: "main", head: "c1", ahead: 1,
        pr: {
          repo: "me/site", number: 39, url: "https://github.com/me/site/pull/39", title: "README: install and run", base: "main", head: "c1", additions: 18, deletions: 41,
          mine: true, draft: false, changesRequested: false,
          verdict: { can: "yes", text: "Can merge", needsYou: true, reasons: [] },
          checks: [{ name: "lint", state: "passed" }], comments: [], commentCount: 0,
        },
      },
      ...Object.fromEntries(steps.flatMap((s) => (s.status ? [[`me/site#${s.work[0]!.branch}`, s.status]] : []))),
      "me/site#feat/rss": { base: "main", head: "s1", ahead: 2 },
    },
    projects: [
      { key: FLOW, name: "every-step", firstSeen: now - 5 * min, repo: "me/site" },
      {
        key: "/Users/me/projects/notes-tool",
        name: "notes-tool",
        firstSeen: now - 20 * min,
        local: { git: true, branch: "main", commits: 14, uncommitted: 3, hasLicense: false, hasReadme: true, description: "Small notes app with search and export" },
      },
      {
        key: "/Users/me/projects/site",
        name: "site",
        firstSeen: now - 60 * min,
        repo: "me/site",
        local: { git: true, github: "me/site", remote: "git@github.com:me/site.git", branch: "fix/scrapbook-grid", commits: 210, uncommitted: 4, ahead: 2, upstream: true, hasLicense: true, hasReadme: true },
      },
      {
        key: "/Users/me/work/an-extremely-long-repository-name-for-testing-truncation",
        name: "an-extremely-long-repository-name-for-testing-truncation",
        firstSeen: now - 30 * min,
        repo: "me/an-extremely-long-repository-name-for-testing-truncation",
      },
    ],
    services: [
      {
        id: "s1", stoppable: true, pid: 80928, name: "astro dev", ports: [4321], network: true, cwd: "/Users/me/projects/site", startedAt: now - 42 * min,
        command: "node /Users/me/projects/site/node_modules/.bin/../astro/astro.js dev --port 4321 --host",
        launch: "pnpm dev --port 4321 --host",
        starter: {
          kind: "agent", agent: "Claude Code 2.1.353", sessionId: "a", sessionKey: "a", title: "Scrapbook layout fix", alive: true,
          call: { tool: "Bash", command: "pnpm dev --port 4321 --host > /tmp/dev.log 2>&1", description: "Start the dev server, reachable on the local network", background: true, detached: false, subagent: false, at: now - 42 * min },
        },
      },
      {
        id: "s2", stoppable: true, pid: 32229, name: "wrangler dev", ports: [8787, 9229, 51952], network: false, cwd: "/Users/me/projects/site/serverless/visitors-counter-with-a-long-folder-name", startedAt: now - 2 * 86400_000 - 5 * 3600_000,
        command: "node --no-warnings /Users/me/.npm/_npx/3202/node_modules/.bin/wrangler dev --port 8787 --local --persist-to .wrangler/state",
        starter: {
          kind: "agent", agent: "Claude Code 2.1.336", sessionId: "gone", title: "Count visitors with a Cloudflare worker and keep the totals in KV", alive: false,
          call: { tool: "Bash", command: "nohup npx wrangler dev --port 8787 --local --persist-to .wrangler/state > wrangler.log 2>&1 &", description: "Start the worker locally so the counter can be tested", background: false, detached: true, subagent: true, at: now - 2 * 86400_000 - 5 * 3600_000 },
        },
      },
      {
        id: "s3", stoppable: true, pid: 18118, name: "portless proxy", ports: [1355], network: false, cwd: "/Users/me/work/api/e2e", startedAt: now - 37 * 86400_000,
        command: "node /Users/me/work/api/node_modules/portless/dist/cli.js proxy start --foreground --port 1355",
        launch: "portless proxy start --foreground --port 1355",
        starter: { kind: "terminal", terminal: "iTerm" },
      },
      {
        id: "s4", stoppable: false, pid: 49269, name: "vite", ports: [29273], network: false, cwd: "/Users/me/ward", startedAt: now - 5 * 3600_000,
        command: "node /Users/me/ward/node_modules/.bin/vite",
        launch: "vite",
        starter: { kind: "launchd", label: "dev.ward.server" },
      },
    ],
    sessions: [
      ...steps.map((step, i) =>
        base({
          key: `step${i}`, title: step.title, state: "idle", stateSince: now - min, projectKey: FLOW, projectName: "every-step", cwd: FLOW,
          branch: step.work[0]!.branch, planned: step.planned, work: step.work.map(work),
        }),
      ),
      base({
        key: "a",
        title: "Scrapbook layout fix",
        permissionMode: "auto",
        state: "working",
        branch: "fix/scrapbook-grid",
        work: [work({ branch: "fix/scrapbook-grid", head: "a1", sha: "a1", edited: 6 })],
        action: { tool: "Edit", verb: "Editing", target: "Scrapbook.tsx", since: now - 4000, done: false },
        activity: demoActivity(now),
        crons: [
          { id: "c1", schedule: "*/10 * * * *", recurring: true, prompt: "Check the deploy and report when it finishes or fails", nextAt: now + 7 * 60_000 },
          { id: "c2", schedule: "0 9 * * 1-5", recurring: true, prompt: "/dp-outstanding-prs", nextAt: now + 9 * 3600_000 },
        ],
        reports: [
          { id: "r6", kind: "milestone", title: "Grid fits at 320px and up", time: now - 20_000 },
          { id: "r5", kind: "decision", title: "Use auto-fit with a 20rem minimum, not fixed columns", detail: "auto-fill left empty columns at 1280px; auto-fit stretches the cards instead.", time: now - 60_000 },
          { id: "r4", kind: "issue", title: "pnpm check fails on an unused import in Lens.tsx", detail: "src/components/Lens.tsx:3 imports clsx and never uses it. Not part of this task; left as is.", time: now - 41_000 },
          { id: "r3", kind: "diversion", title: "Updated Playwright to take phone screenshots", causedBy: "external", time: now - 30 * 60_000 },
          { id: "r2", kind: "follow_up", title: "The scrapbook images have no width and height, so they shift on load", time: now - 35 * 60_000 },
          { id: "r1", kind: "insight", title: "Safari ignores min() inside grid-template-columns before version 16", time: now - 45 * 60_000 },
          { id: "r0", kind: "risk", title: "The CSS is shared with the v1 archive", time: now - 49 * 60_000 },
        ],
        progress: {
          source: "tasks",
          steps: [
            { id: "1", subject: "Find why the grid overflows", status: "completed" },
            { id: "2", subject: "Fix the column widths", activeForm: "Fixing the column widths", status: "in_progress" },
            { id: "3", subject: "Check phone and desktop screenshots", status: "pending" },
          ],
        },
      }),
      base({
        key: "b",
        title: "Spec the observer app",
        state: "waiting",
        branch: "master",
        stateSince: now - 2 * min - 12_000,
        waiting: { kind: "question", text: "Which job matters most when you glance at the app?", since: now - 2 * min },
        menu: {
          question: "Which job matters most when you glance at the app?",
          selected: 0,
          options: [
            { label: "What needs me now", detail: "Waiting sessions first, highlighted in place" },
            { label: "Status of every agent", detail: "One line per session, with its current action" },
            { label: "Type something else" },
          ],
        },
        progress: {
          source: "plan",
          steps: [
            { id: "1", subject: "Interview and spec", status: "in_progress" },
            { id: "2", subject: "Live session list", status: "pending" },
            { id: "3", subject: "Session detail: timeline, subagents, skills, with a very long step name to test wrapping", status: "pending" },
          ],
        },
      }),
      base({
        key: "c",
        title: "README rewrite",
        suggestion: "The install section is now four lines and every command runs. Should I commit this on docs/readme and open a PR against main, with screenshots of the README in light and dark?",
        terminal: "Rex",
        state: "idle",
        branch: "docs/readme",
        work: [work({ branch: "docs/readme", head: "c2", sha: "c1", edited: 3, uncommitted: 2, ahead: 1 })],
        stateSince: now - 7 * min,
        lastPrompt: "make the install section shorter and check every command",
        outcome: "The install section is now four lines, and every command in it runs on a clean clone.",
        files: {
          ahead: 1,
          edited: [
            { path: "/Users/me/projects/site/README.md", label: "README.md", uncommitted: true, added: 3, removed: 1, outside: false, root: "/Users/me/projects/site" },
            { path: "/Users/me/projects/site/docs/install.md", label: "docs/install.md", uncommitted: true, added: 1204, removed: 380, outside: false, root: "/Users/me/projects/site" },
            { path: "/Users/me/projects/site/package.json", label: "package.json", uncommitted: false, unpushed: true, outside: false },
            { path: "/Users/me/notes/readme-ideas.md", label: "~/notes/readme-ideas.md", uncommitted: false, outside: true },
          ],
        },
        proposal: {
          title: "Commit the README and open a PR against main",
          steps: [
            "Commit the shorter install section on docs/readme",
            "Take README screenshots in light and dark",
            "Open a draft PR with the screenshots",
          ],
        },
      }),
      base({
        key: "plan",
        title: "Search across notes",
        state: "idle",
        stateSince: now - 2 * min,
        branch: "main",
        outcome: "The plan is ready for your review.",
        plan: {
          path: "/Users/me/.claude/plans/plan-drafts/plan-for-review.md",
          title: "Search across every note, with filters by tag and date, and results as you type",
          parts: ["Index the notes", "Search field and results", "Filters by tag and date", "Keyboard shortcuts", "Tests", "Order and release"],
          updatedAt: now - 2 * min,
        },
      }),
      base({
        key: "s",
        title: "RSS feed",
        state: "idle",
        stateSince: now - min,
        branch: "feat/rss",
        work: [work({ branch: "feat/rss", head: "s1", sha: "s1", edited: 4 })],
        outcome: "I pushed 2 commits to feat/rss. The feed validates and lists every post.",
      }),
      base({
        key: "q",
        title: "Lighthouse website evaluation",
        state: "idle",
        stateSince: now - 3 * 60 * min,
        branch: "perf/lighthouse",
        contextPercent: 86,
        outcome: "Performance is 98 on desktop and 91 on mobile; the grain image was the largest cost.",
        lastPrompt: "yes",
        recap: {
          text: "You wanted the site's Lighthouse scores improved. The changes are in PR #3; next, merge it once the checks pass.",
          at: now - 2 * 60 * min,
        },
        outcomeAt: now - 3 * 60 * min,
      }),
      base({
        key: "n",
        title: "Notes tool: first version",
        state: "idle",
        stateSince: now - 4 * min,
        cwd: "/Users/me/projects/notes-tool",
        run: { dir: "/Users/me/projects/notes-tool", command: "pnpm run dev", script: "vite" },
        projectKey: "/Users/me/projects/notes-tool",
        projectName: "notes-tool",
        branch: "main",
        repo: undefined,
        outcome: "The notes tool saves, searches and exports notes, and all 12 tests pass.",
      }),
      base({
        key: "d",
        title: "Audit the dependency tree for known vulnerabilities and upgrade what is safe",
        state: "working",
        projectKey: "/Users/me/work/an-extremely-long-repository-name-for-testing-truncation",
        projectName: "an-extremely-long-repository-name-for-testing-truncation",
        branch: "chore/dependency-vulnerability-fix-for-december-release-train",
        contextTokens: 912_000,
        action: { tool: "Bash", verb: "Running", target: "pnpm audit --prod --json | jq '.advisories | length'", since: now, done: false },
      }),
      base({
        key: "e",
        title: "Plan the migration",
        permissionMode: "plan",
        state: "waiting",
        projectKey: "/Users/me/work/an-extremely-long-repository-name-for-testing-truncation",
        projectName: "an-extremely-long-repository-name-for-testing-truncation",
        branch: "main",
        stateSince: now - 40_000,
        waiting: { kind: "plan", text: "Approve the plan", since: now - 40_000 },
      }),
      base({
        key: "p",
        title: "Deploy the preview",
        permissionMode: "bypassPermissions",
        state: "waiting",
        projectKey: "/Users/me/work/an-extremely-long-repository-name-for-testing-truncation",
        projectName: "an-extremely-long-repository-name-for-testing-truncation",
        branch: "main",
        stateSince: now - 15_000,
        waiting: { kind: "permission", text: "pnpm deploy --prod", since: now - 15_000 },
        menu: {
          question: "Do you want to proceed?",
          selected: 0,
          options: [
            { label: "Yes" },
            { label: "Yes, and don't ask again for pnpm deploy commands in /Users/me/work/an-extremely-long-repository-name-for-testing-truncation" },
            { label: "No" },
          ],
        },
        cost: 3.17,
        contextPercent: 81,
        waits: [
          { kind: "question", text: "Which region?", since: now - 9 * 60_000, until: now - 8 * 60_000 },
          { kind: "permission", text: "pnpm deploy --prod", since: now - 15_000 },
        ],
      }),
      base({
        key: "f",
        title: "Nightly report",
        state: "background",
        kind: "bg",
        terminal: "other",
        registryStatus: "shell",
        startedAt: now - 3 * 24 * 60 * min,
        activeSince: now - 26 * 60 * min,
        lastPrompt: "summarise yesterday's CI failures",
        branch: "main",
        permissionMode: "auto",
        job: {
          id: "4c1e9a02",
          name: "Nightly report",
          state: "working",
          detail: "Reading the logs of 6 failed runs on main",
          intent: "summarise yesterday's CI failures",
          links: [],
          tasks: [{ kind: "shell", label: "gh run list --status failure --limit 20 --json databaseId,name", startedAt: now - 2 * min }],
          tokens: 184_000,
          createdAt: now - 26 * 60 * min,
          updatedAt: now - min,
          timeline: [
            { at: now - min, state: "working", detail: "Reading the logs of 6 failed runs on main" },
            { at: now - 9 * min, state: "working", detail: "Listing yesterday's failed runs" },
          ],
          sessionIds: ["f"],
        },
      }),
      base({
        key: "job-9b11f623",
        title: "Editorial three-column grid layout",
        state: "ended",
        kind: "bg",
        pid: 0,
        terminal: "other",
        registryStatus: "done",
        stateSince: now - 40 * min,
        endedAt: now - 40 * min,
        startedAt: now - 5 * 60 * min,
        activeSince: now - 5 * 60 * min,
        lastPrompt: "add this idea to one document where we can add future features to add",
        permissionMode: "auto",
        cost: undefined,
        contextPercent: undefined,
        linesAdded: undefined,
        linesRemoved: undefined,
        job: {
          id: "9b11f623",
          name: "Editorial three-column grid layout",
          state: "done",
          detail: "live visitors idea saved to docs/ideas.md, uncommitted",
          intent: "add this idea to one document where we can add future features to add",
          result: "Created docs/ideas.md with the live visitors idea (To do and Done sections) and saved a memory note; not committed.",
          links: [{ kind: "pr", url: "https://github.com/me/site/pull/2", label: "PR #2" }],
          tasks: [{ kind: "shell", label: "pnpm dev --port 4321 --host", startedAt: now - 4 * 60 * min }],
          tokens: 2_156_123,
          createdAt: now - 5 * 60 * min,
          updatedAt: now - 40 * min,
          timeline: [
            { at: now - 40 * min, state: "done", detail: "live visitors idea saved to docs/ideas.md, uncommitted" },
            { at: now - 41 * min, state: "blocked", detail: "add this idea to one document where we can add future features to add" },
            { at: now - 3 * 60 * min, state: "blocked", detail: "presence plan ready; awaiting build go-ahead and avatar style" },
            { at: now - 3 * 60 * min - 30_000, state: "working", detail: "checking the browser render of the visitors widget" },
          ],
          sessionIds: ["job"],
        },
      }),
      base({
        key: "jb",
        title: "Weekly dependency bump",
        state: "waiting",
        kind: "bg",
        terminal: "other",
        registryStatus: "blocked",
        stateSince: now - 6 * min,
        waiting: { kind: "job", text: "3 majors need a decision: React 20, Vite 9, Tailwind 5", since: now - 6 * min },
        lastPrompt: "bump dependencies, minors only unless I say so",
        permissionMode: "acceptEdits",
        job: {
          id: "77ad0c3e",
          name: "Weekly dependency bump",
          state: "blocked",
          detail: "3 majors need a decision: React 20, Vite 9, Tailwind 5",
          intent: "bump dependencies, minors only unless I say so",
          links: [],
          tasks: [],
          tokens: 96_000,
          createdAt: now - 30 * min,
          updatedAt: now - 6 * min,
          timeline: [],
          sessionIds: ["jb"],
        },
      }),
      base({
        key: "g",
        title: "Fix flaky test",
        state: "ended",
        branch: "fix/flaky",
        endedAt: now - 20 * min,
        stateSince: now - 20 * min,
      }),
      base({
        key: "a1",
        parentKey: "a",
        title: "Check the grid on a phone",
        state: "waiting",
        branch: "fix/scrapbook-grid",
        stateSince: now - 8_000,
        waiting: { kind: "permission", text: "npx playwright test --project=phone", since: now - 8_000 },
        menu: { question: "Do you want to proceed?", selected: 0, options: [{ label: "Yes" }, { label: "No" }] },
      }),
      base({ key: "a2", parentKey: "a", title: "Record the before and after video", state: "working", branch: "fix/scrapbook-grid",
        action: { tool: "Bash", verb: "Running", target: "node record.mjs --frames 120", since: now - 20_000, done: false } }),
      base({ key: "h", title: "New registry status", state: "unknown", terminal: "other", terminalName: "vscode", registryStatus: "compacting", branch: "main" }),
    ],
  };
}

export const demoDiff: DiffPart[] = [
  {
    title: "Not committed",
    patch: "@@ -1,5 +1,6 @@\n # Site\n \n-Run npm install, then npm start, and open the address it prints in your browser of choice.\n+## Install\n+\n+Run `pnpm dev`.\n \n",
  },
  { title: "3f2a91c Shorten the install section", patch: "@@ -10,3 +10,2 @@\n one\n-two\n three\n" },
];

export function demoStandup(now: number): Standup {
  const hour = 3600_000;
  const pr = (number: number, title: string, ago: number) => ({ number, title, at: now - ago * hour, url: `https://github.com/me/site/pull/${number}` });
  return {
    since: now - 48 * hour,
    projects: [
      {
        key: "/Users/me/projects/site", name: "site", repo: "me/site", uncommitted: 3, ahead: 1,
        shipped: [
          pr(12, "Faster section pages, with images that keep their place while they load and a much longer title than fits", 2),
          pr(11, "Dark theme by default", 20),
          ...[1, 2, 3, 4, 5].map((i) => ({ title: `Scrapbook: spread ${i}`, at: now - (24 + i) * hour, url: `https://github.com/me/site/commit/${i}` })),
        ],
        open: [{ ...pr(13, "Add the uses page", 1), draft: true }],
        sessions: [
          { id: "a", title: "Scrapbook layout fix", text: "The grid fits at 320px and up. Next, look at the phone screenshots and say if the gaps are right.", at: now - 60_000 },
          { id: "z", title: "Lighthouse pass", text: "Every page scores over 95.", at: now - 26 * hour },
        ],
        later: [{ title: "The scrapbook images have no width and height, so they shift on load", at: now - hour }],
      },
      { key: "/Users/me/projects/notes-tool", name: "notes-tool", shipped: [], open: [], later: [], uncommitted: 0, ahead: 0,
        sessions: [{ id: "n", title: "Notes tool: first version", at: now - 4 * hour }] },
    ],
  };
}
