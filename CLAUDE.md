# Collie

## What Collie is

The control panel for Claude Code on this Mac. It has three jobs, and every feature serves at least one:

1. **Each session:** where it stands. Its state, current tool, progress, changes, cost, context and what Claude reports.
2. **Everything at once:** the state of all of it. Today's totals and plan limits, each project's sessions, repo and services, and the global panels (insights, scheduled tasks, services, setup, skills).
3. **What needs you, and acting on it:** waiting sessions turn amber and join the Needs you strip, and every common action (answer, reply, stop, commit and push, close, start) works from the window, also from the keyboard.

Alerts are one part of the app, not the whole of it: describe Collie as a control panel, not as a notifier.

## Two folders: main and a branch

- `~/projects/collie` stays on main. Its server is the Collie in use every day (http://collie.localhost, port 4317), and other sessions work in it. Do not switch its branch: every session there, and the server, would move with it.
- Do branch work in the worktree `~/projects/collie-dev`. Start or switch it with `scripts/dev.sh <branch>`, and see it at http://dev.collie.localhost (port 4327).
- Merge to main only when asked. See "Use a branch beside main" in README.md.
