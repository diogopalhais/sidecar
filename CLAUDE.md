# Ward

## What Ward is

The control panel for Claude Code on this Mac. It has three jobs, and every feature serves at least one:

1. **Each session:** where it stands. Its state, current tool, progress, changes, cost, context and what Claude reports.
2. **Everything at once:** the state of all of it. Today's totals and plan limits, each project's sessions, repo and services, and the global panels (insights, scheduled tasks, services, setup, skills).
3. **What needs you, and acting on it:** waiting sessions turn orange and wave from the top of the window, and every common action (answer, reply, stop, close, start, and the next step from a change to its merge) works from the window, also from the keyboard.

Alerts are one part of the app, not the whole of it: describe Ward as a control panel, not as a notifier.

## Two folders: main and a branch

- `~/projects/ward` stays on main. Its server is the Ward in use every day (http://ward.localhost:29273), and other sessions work in it. Do not switch its branch: every session there, and the server, would move with it.
- Do branch work in the worktree `~/projects/ward-dev`. Start or switch it with `scripts/dev.sh <branch>`, and see it at http://dev.ward.localhost:29274. The ports are in ports.env.
- Merge to main only when asked. See "Use a branch beside main" in README.md.
