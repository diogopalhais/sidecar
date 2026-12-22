# Connect Claude Code to Ward

Ward lists your sessions with no setup: it reads the session files and transcripts that Claude Code already writes. Three additions in Claude Code give it more. Each one is optional.

The **Connect Claude Code** button at the top of Ward adds the first two for you. It adds only what is missing, keeps a status line of your own, and saves the old file as `settings.json.before-ward`.

The paths below assume you cloned Ward into `~/ward`. Change them if it lives somewhere else.

## Hooks: what a prompt asks and the permission mode

Without them, a waiting session shows only Claude Code's short reason, such as "permission". With them, Ward shows the command or file the prompt is about, and each session's permission mode (plan, edits, auto, bypass).

Add this to `~/.claude/settings.json`. If the file already has a `hooks` key, add these events to it.

```json
{
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "~/ward/bin/ward-hook" }] }],
    "PermissionRequest": [{ "hooks": [{ "type": "command", "command": "~/ward/bin/ward-hook" }] }],
    "PermissionDenied": [{ "hooks": [{ "type": "command", "command": "~/ward/bin/ward-hook" }] }],
    "PostToolUse": [{ "hooks": [{ "type": "command", "command": "~/ward/bin/ward-hook" }] }],
    "PostToolUseFailure": [{ "hooks": [{ "type": "command", "command": "~/ward/bin/ward-hook" }] }],
    "Notification": [{ "hooks": [{ "type": "command", "command": "~/ward/bin/ward-hook" }] }],
    "Stop": [{ "hooks": [{ "type": "command", "command": "~/ward/bin/ward-hook" }] }],
    "StopFailure": [{ "hooks": [{ "type": "command", "command": "~/ward/bin/ward-hook" }] }],
    "SessionEnd": [{ "hooks": [{ "type": "command", "command": "~/ward/bin/ward-hook" }] }]
  }
}
```

The hook sends each event to Ward and exits at once. It never blocks a session: when Ward is not running, it fails in a few milliseconds and exits cleanly. The hook and the status line find Ward's port in `ports.env`, so they need no address.

## Status line: cost, context and plan limits

Without it, Ward shows no cost, context use, lines changed or plan usage limits.

Add this to `~/.claude/settings.json`. It replaces a status line you already have. The script needs `jq`.

```json
{
  "statusLine": { "type": "command", "command": "~/ward/bin/ward-statusline" }
}
```

The terminal then shows a short line such as `Opus 5.5 · 42% context · $1.23`.

## The report tool: what Claude tells you

Without it, the "Reported" list under each session stays empty. With it, Claude reports issues, diversions, insights, follow-ups, decisions, risks and milestones as it works.

```bash
claude mcp add --scope user ward -- node ~/ward/bin/ward-mcp.mjs
```

Then ask Claude to use it. Add this to `~/.claude/CLAUDE.md`:

```markdown
## Ward
- Report to Ward as you work: call the `report` tool when you find an issue, leave the task, learn something worth keeping, leave a follow-up, make a decision I may want to check, see a risk, or finish a milestone.
```

## What else Ward uses

- **iTerm or Rex** to answer prompts, reply, stop, jump to a session's pane and open new sessions. Sessions in other terminals are listed, but Ward cannot act on them.
- **`gh`, signed in,** for pull requests, CI and repo details.
- **`claude` on the PATH** for the short summary that the Ok button shows: one call to Claude Haiku per proposal, about $0.002, billed to your Claude account.
