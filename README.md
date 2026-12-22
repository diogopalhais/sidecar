<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.png">
  <img alt="Ward, the control panel for Claude Code: the pixel ward logo and its wordmark, above a row of session creatures that work, wait and sleep" src="docs/images/banner-light.png">
</picture>

<a href="LICENSE"><img alt="License" src="https://shieldcn.dev/github/license/diogopalhais/ward.svg?variant=secondary&mode=dark"></a> <a href="https://github.com/diogopalhais/ward/commits/main"><img alt="Last commit" src="https://shieldcn.dev/github/last-commit/diogopalhais/ward.svg?variant=secondary&mode=dark"></a> <a href="https://docs.claude.com/en/docs/claude-code/overview"><img alt="For Claude Code" src="https://shieldcn.dev/badge/Claude%20Code-companion.svg?variant=branded&brand=claude&mode=dark"></a>

The control panel for Claude Code on your Mac. It sits beside your terminal and shows where every session stands, how the day is going across all of them, and which ones wait on you. You act on any of them from the same window.

**Website:** [diogopalhais.xyz/ward](https://diogopalhais.xyz/ward/), with a live demo.

## Features

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/screenshot-dark.png">
  <img alt="Ward in an 811 pixel window, shown as two panes, the top of the page and its continuation: the creatures of the sessions that wait on you in the header, the day's totals, and project cards where each session has a pixel creature and waiting sessions are orange with Yes and No buttons" src="docs/images/screenshot-light.png">
</picture>

Ward does three jobs: it shows the state of each session, it shows the state of everything at once, and it lets you act without looking for the right terminal tab.

### Each session

- **Live state:** working, waiting, idle or in the background, with the tool it runs now. Sessions are grouped by project, in an order that does not change.
- **Progress:** the steps of its task list, its subagents and the sessions it started, and its recent activity.
- **Changes:** every file it changed, also through shell commands and subagents, and how far each one got: uncommitted, not pushed or pushed. Click a file to open it in its default app; scripts and TypeScript open in your editor. Each file shows its lines added and removed, and a click on them shows the diff. This comes from git on your Mac, so a commit, a push or a missing remote never hides a change.
- **Its pull request:** whether it can merge and what stops it, the checks that fail or still run, and the reviews, comments and unresolved threads. It follows the branch the session pushed, also in another repo or worktree.
- **Cost and limits:** its cost, how full its context is, its model and its permission mode.
- **What Claude reports:** issues, decisions, risks, insights, milestones and follow-ups, which Claude sends as it works.

### Everything at once

- **Today's totals:** sessions by state, the time they waited on you, the day's cost, lines added and removed, and your plan's usage limits with the time each one resets.
- **Each project in one panel:** an **Agents** tab with its sessions, a **Repo** tab with its GitHub details, the pull requests and CI checks that need you and the commits not pushed yet, and a **Services** tab with what its sessions left running. A tab's count turns amber when it holds something that waits on you.
- **Standup:** the last two days, per project: the pull requests and commits that shipped, what is still open, what each session worked on and what Claude left for later. Copy it as text to paste in a chat.
- **Services:** every dev server and other process that listens on a port, with who started it (a session and its agent, you in a terminal, or launchd) and how. Services left by ended sessions are marked, so leftovers are easy to find.
- **Insights, scheduled tasks and background jobs** from every session, in one list each.
- **Your setup:** the CLAUDE.md, settings, MCP and memory files that shape each run, and your skills with 30 days of use. Each file opens in the editor you pick.

### What needs you

- A session that waits on you turns orange where it is, plays a sound and its creature waves at the top of the window: hover it to see what it asks, click it to open its card. The logo’s eye glows orange while anything waits, and closes when all is quiet.

### Act from the window

- **Answer:** allow or deny permission prompts, answer questions, reply, compact, stop, or jump to the session's pane. When Claude asks to go ahead, the card shows what it will do, summarised by Claude Haiku, with an Ok button.
- **Start a plan:** when a session has written a plan for you, its card shows the plan’s title and parts. Open it in your editor, ask for changes, or start it with one click.
- **Take the next step:** each card shows how far the work is (Planned, Changed, Committed, Pushed, PR, Merged) and one button for what comes next: commit, push, create the PR, update the branch, fix the checks, address the comments, mark it ready, merge, clean up. A menu holds the other steps that apply. Each one sends Claude a prompt you can read first, and Claude follows the repo's own rules. A merge asks for a second click. Every repo or worktree the session works in gets its own line.
- **Close:** ends a session with /exit, stops its background tasks and the services it started, and removes its card. Stop ends a leftover service with the processes it started.
- **Start:** a new iTerm tab running `claude` in any project or recent folder. A folder that is not on GitHub gets a helper that writes the prompt to publish it.
- **Run locally:** when a session's project has a `dev`, `start` or `serve` script in package.json, or a `dev` or `run` target in a Makefile, its card has a button that runs it in a new iTerm tab. While the project runs, the card links to it instead.
- **Keyboard:** ↑ ↓ move between sessions, `a` allows, `d` denies, `s` takes the next step, `r` replies, `j` jumps, `l` runs the project locally, `.` stops, `n` starts a new session, `?` lists them all.

Everything stays on your Mac. Ward asks GitHub for repo data through `gh`, and Claude Haiku for the Ok summaries through `claude`.

## Install

Ward runs on macOS. It needs Node.js 20.19 or later and pnpm. Actions work in [iTerm](https://iterm2.com) and Rex.

```bash
git clone https://github.com/diogopalhais/ward.git ~/ward
cd ~/ward
pnpm install
pnpm dev
```

Open <http://ward.localhost:29273>. Open <http://ward.localhost:29273/?demo> to see every state with sample sessions.

Ward lists your sessions with no other setup. **Connect Claude Code**, at the top of the window, adds the hooks and status line that give it prompt details, cost and context. To do it by hand, or to add the tool Claude reports with, see [the setup guide](docs/setup.md).

## Keep it beside your terminal

```bash
scripts/install.sh              # start Ward at login, add the ward command and iTerm's Toolbelt
scripts/install.sh --uninstall  # remove all three
```

- A login agent starts the server at login and restarts it if it stops. Its log is `~/Library/Logs/ward.log`. While it runs, `pnpm dev` stops with "Found another Vite dev process", because the server is already running.
- The `ward` command opens Ward from any terminal, and starts it first if needed. `ward stop` stops it.
- An iTerm script adds Ward to the Toolbelt each time iTerm starts, and opens the Toolbelt in each window. It needs iTerm's Python runtime (**Scripts › Manage › Install Python Runtime**). Then tick **View › Toolbelt › Ward** once.
- Run the script again after you move the folder, change Node or change a port.

## The address

Ward is at <http://ward.localhost:29273>. macOS sends every `*.localhost` name to 127.0.0.1, so the name needs no setup, and the port is Ward's own, so it does not clash with other local services. To open it like an app, add the page to the Dock from Safari or Chrome.

If another program has the port, `ward` names it. To use another port, put `WARD_MAIN_PORT=<number>` in `~/.claude/ward/ports.env` and run `scripts/install.sh` again. The hooks, the status line and the Toolbelt follow. Then restart iTerm, which keeps the Toolbelt's old address until it quits.

**Without a port (optional):** `scripts/install-domain.sh` serves Ward at <http://ward.localhost>. It asks for your password, because it adds a packet filter (pf) rule for port 80. Every connection to port 80 on 127.0.0.1 then reaches Ward, so do not use it beside a container or proxy that needs port 80. `scripts/install-domain.sh --uninstall` removes it.

## Development

```bash
pnpm test        # unit tests
pnpm typecheck
pnpm probe       # print what Ward sees, then exit
```

### Use a branch beside main

The Ward you use every day runs from this folder, on main. A branch runs beside it from a second folder, a git worktree, so work in progress is usable without putting it on main:

| Address | Folder |
|---|---|
| http://ward.localhost:29273 | `~/projects/ward`, on main |
| http://dev.ward.localhost:29274 | `~/projects/ward-dev`, on a branch |

```bash
scripts/dev.sh my-branch   # check out my-branch in ../ward-dev (made from main if new) and serve it
scripts/dev.sh             # serve what ../ward-dev has checked out
scripts/dev.sh --stop      # stop the dev server; the folder stays
```

To change the branch from the window, click the branch name in the dev page's header, or the branch button in the main Ward's header. It refuses while the dev folder has uncommitted files or an agent works in it. Branches from before the dev server cannot run there.

Do the branch work in `~/projects/ward-dev`. A login agent keeps its server running, and it reloads as files change. The main server passes hooks and status lines on, so the dev page shows prompts and cost too. Only the main server plays the sound. The dev page says `dev` and its branch in the header. Merge the branch to main when it is ready, and http://ward.localhost:29273 shows it.

## License

MIT. See [LICENSE](LICENSE).
