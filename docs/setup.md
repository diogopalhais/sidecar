# Connect Claude Code to Collie

Collie lists your sessions with no setup: it reads the session files and transcripts that Claude Code already writes. Three additions in Claude Code give it more. Each one is optional.

The paths below assume you cloned Collie into `~/collie`. Change them if it lives somewhere else.

## Hooks: what a prompt asks and the permission mode

Without them, a waiting session shows only Claude Code's short reason, such as "permission". With them, Collie shows the command or file the prompt is about, and each session's permission mode (plan, edits, auto, bypass).

Add this to `~/.claude/settings.json`. If the file already has a `hooks` key, add these events to it.

```json
{
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "~/collie/bin/collie-hook" }] }],
    "PermissionRequest": [{ "hooks": [{ "type": "command", "command": "~/collie/bin/collie-hook" }] }],
    "PermissionDenied": [{ "hooks": [{ "type": "command", "command": "~/collie/bin/collie-hook" }] }],
    "PostToolUse": [{ "hooks": [{ "type": "command", "command": "~/collie/bin/collie-hook" }] }],
    "PostToolUseFailure": [{ "hooks": [{ "type": "command", "command": "~/collie/bin/collie-hook" }] }],
    "Notification": [{ "hooks": [{ "type": "command", "command": "~/collie/bin/collie-hook" }] }],
    "Stop": [{ "hooks": [{ "type": "command", "command": "~/collie/bin/collie-hook" }] }],
    "StopFailure": [{ "hooks": [{ "type": "command", "command": "~/collie/bin/collie-hook" }] }],
    "SessionEnd": [{ "hooks": [{ "type": "command", "command": "~/collie/bin/collie-hook" }] }]
  }
}
```

The hook sends each event to Collie and exits at once. It never blocks a session: when Collie is not running, it fails in a few milliseconds and exits cleanly.

## Status line: cost, context and plan limits

Without it, Collie shows no cost, context use, lines changed or plan usage limits.

Add this to `~/.claude/settings.json`. It replaces a status line you already have. The script needs `jq`.

```json
{
  "statusLine": { "type": "command", "command": "~/collie/bin/collie-statusline" }
}
```

The terminal then shows a short line such as `Opus 5.5 · 42% context · $1.23`.

## The report tool: what Claude tells you

Without it, the "Reported" list under each session stays empty. With it, Claude reports issues, diversions, insights, follow-ups, decisions, risks and milestones as it works.

```bash
claude mcp add --scope user collie -- node ~/collie/bin/collie-mcp.mjs
```

Then ask Claude to use it. Add this to `~/.claude/CLAUDE.md`:

```markdown
## Collie
- Report to Collie as you work: call the `report` tool when you find an issue, leave the task, learn something worth keeping, leave a follow-up, make a decision I may want to check, see a risk, or finish a milestone.
```

## What else Collie uses

- **iTerm or Rex** to answer prompts, reply, stop, jump to a session's pane and open new sessions. Sessions in other terminals are listed, but Collie cannot act on them.
- **`gh`, signed in,** for pull requests, CI and repo details.
- **`claude` on the PATH** for the short summary that the Ok button shows: one call to Claude Haiku per proposal, about $0.002, billed to your Claude account.
