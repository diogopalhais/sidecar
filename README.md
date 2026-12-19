# Sidecar

<a href="LICENSE"><img alt="License" src="https://shieldcn.dev/github/license/diogopalhais/sidecar.svg?variant=secondary&mode=dark"></a> <a href="https://github.com/diogopalhais/sidecar/commits/main"><img alt="Last commit" src="https://shieldcn.dev/github/last-commit/diogopalhais/sidecar.svg?variant=secondary&mode=dark"></a> <a href="https://docs.claude.com/en/docs/claude-code/overview"><img alt="For Claude Code" src="https://shieldcn.dev/badge/Claude%20Code-companion.svg?variant=branded&brand=claude&mode=dark"></a>

A window beside your terminal that shows every Claude Code session on your Mac, live, and marks the ones that wait on you. Answer prompts, reply or stop a session from it, without finding its tab.

**Website:** [diogopalhais.xyz/sidecar](https://diogopalhais.xyz/sidecar/), with a demo where a session waits until you answer it.

<a href="https://diogopalhais.xyz/sidecar/"><img alt="Sidecar's website: the headline &quot;Know which session needs you&quot;, and a terminal with the Sidecar panel beside it, where a session that asks to deploy is amber with Yes and No buttons" src="docs/images/website-light.png#gh-light-mode-only"></a>
<a href="https://diogopalhais.xyz/sidecar/"><img alt="Sidecar's website: the headline &quot;Know which session needs you&quot;, and a terminal with the Sidecar panel beside it, where a session that asks to deploy is amber with Yes and No buttons" src="docs/images/website-dark.png#gh-dark-mode-only"></a>

## Features

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/screenshot-dark.png">
  <img alt="Sidecar with sample sessions: three projects in columns, sessions waiting on a permission prompt highlighted in amber with Yes and No buttons, and a strip of the sessions that need you at the top" src="docs/images/screenshot-light.png">
</picture>

- **Every session, live:** grouped by project in a fixed order. A session that waits on you is highlighted where it is, plays a sound and joins the "Needs you" strip at the top.
- **What each session is doing:** its state and current tool, the steps of its task list, its subagents and the sessions it started, the files it edited with their git state, cost, context use and permission mode. Cards fold.
- **What Claude reports:** issues, decisions, risks, milestones and follow-ups, sent as it works.
- **Act from the window:** answer permission prompts and questions, reply, compact, stop, or jump to the session's pane. When a session has uncommitted files or unpushed commits, Commit and push asks Claude to commit its own changes and push the branch. When Claude asks to go ahead, the card shows what it will do, summarised by Claude Haiku, with an Ok button.
- **Keyboard:** ↑ ↓ move between sessions, `a` allows, `d` denies, `r` replies, `j` jumps, `.` stops, `n` starts a new session, `?` lists them all.
- **New sessions:** a new iTerm tab running `claude` in any project or recent folder.
- **Each project's repo:** GitHub details, the PRs and CI that need you, and commits not pushed yet. A folder that is not on GitHub gets a helper that writes the prompt to publish it.
- **Today at a glance:** totals, your plan's usage limits, insights, scheduled tasks and background jobs.
- **Services:** every dev server and other process that listens on a port, with who started it (a session and its agent, you in a terminal, or launchd) and how (the Bash call, in the background or detached). A service whose session has ended is marked, so leftovers are easy to find, and Stop ends a service with the processes it started.
- **Your setup:** the CLAUDE.md, settings, MCP and memory files that shape each run, and your skills with 30 days of use. Each file opens in the editor you pick.

Everything stays on your Mac. Sidecar asks GitHub for repo data through `gh`, and Claude Haiku for the Ok summaries through `claude`.

## Install

Sidecar runs on macOS. It needs Node.js 20.19 or later and pnpm. Actions work in [iTerm](https://iterm2.com) and Rex.

```bash
git clone https://github.com/diogopalhais/sidecar.git ~/sidecar
cd ~/sidecar
pnpm install
pnpm dev
```

Open <http://127.0.0.1:4317>. Open <http://127.0.0.1:4317/?demo> to see every state with sample sessions.

Sidecar lists your sessions with no other setup. Hooks, a status line and a report tool add prompt details, cost and what Claude reports: see [Connect Claude Code](docs/setup.md).

## Keep it beside your terminal

```bash
scripts/install.sh              # start Sidecar at login and add it to iTerm's Toolbelt
scripts/install.sh --uninstall  # remove both
```

- A login agent starts the server at login and restarts it if it stops. Its log is `~/Library/Logs/sidecar.log`. While it runs, `pnpm dev` stops with "Found another Vite dev process", because the server is already running.
- An iTerm script adds Sidecar to the Toolbelt each time iTerm starts. It needs iTerm's Python runtime (**Scripts › Manage › Install Python Runtime**). Then tick **View › Toolbelt › Sidecar**.
- Run the script again after you move the folder or change Node.

## Development

```bash
pnpm test        # unit tests
pnpm typecheck
pnpm probe       # print what Sidecar sees, then exit
```

## License

MIT. See [LICENSE](LICENSE).
