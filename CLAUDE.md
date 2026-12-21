# Sidecar

## Two folders: main and a branch

- `~/projects/sidecar` stays on main. Its server is the Sidecar in use every day (http://sidecar.localhost, port 4317), and other sessions work in it. Do not switch its branch: every session there, and the server, would move with it.
- Do branch work in the worktree `~/projects/sidecar-dev`. Start or switch it with `scripts/dev.sh <branch>`, and see it at http://dev.sidecar.localhost (port 4327).
- Merge to main only when asked. See "Use a branch beside main" in README.md.
