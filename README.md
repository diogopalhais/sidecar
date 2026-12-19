# Sidecar (working name)

A window that shows every Claude Code session on this Mac, live, and marks the ones that wait on you.

Step 1 of the plan: a read-only list. It installs nothing and changes no Claude Code settings. It reads two things Claude Code already writes:

- `~/.claude/sessions/<pid>.json`, one file per running session
- the session transcripts in `~/.claude/projects/`

Both formats are internal to Claude Code and can change between versions.

## Run

```sh
pnpm install
pnpm dev        # http://127.0.0.1:4317
```

Open `http://127.0.0.1:4317/?demo` to see every state with sample sessions.

## Keep it running

```sh
scripts/install.sh              # start the server at login, add Sidecar to iTerm's Toolbelt
scripts/install.sh --uninstall  # remove both
```

- A login agent (`~/Library/LaunchAgents/dev.sidecar.server.plist`) starts the server at login and restarts it if it stops. Its log is `~/Library/Logs/sidecar.log`.
- An iTerm AutoLaunch script adds Sidecar to the Toolbelt each time iTerm starts. It needs iTerm's Python runtime: **Scripts › Manage › Install Python Runtime**. Then tick **View › Toolbelt › Sidecar**.
- Run the script again after you move the repo or change Node.

## Check

```sh
pnpm test       # transcript reader
pnpm typecheck
pnpm probe      # print what the watcher sees, then exit
```

## License

MIT. See [LICENSE](LICENSE).
