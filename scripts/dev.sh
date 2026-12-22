#!/bin/zsh
# Runs a branch of Ward beside the main one, so work in progress is usable
# without putting it on main:
#   http://ward.localhost:29273      main, from ~/projects/ward
#   http://dev.ward.localhost:29274  a branch, from ~/projects/ward-dev
# The ports are in ports.env.
# The dev folder is a git worktree. Do branch work there, and ~/projects/ward
# stays on main. A login agent keeps the dev server running, like the main one.
# The main server passes hooks on.
#
#   scripts/dev.sh <branch>   check the branch out in the dev folder (made from main
#                             if it does not exist yet) and serve it
#   scripts/dev.sh            serve what the dev folder has checked out
#   scripts/dev.sh --stop     stop the dev server; the folder stays
set -euo pipefail

LABEL="dev.ward.dev"
MAIN="$(git -C "${0:A:h}" rev-parse --path-format=absolute --git-common-dir)"
MAIN="${MAIN:h}"
DEV="${MAIN}-dev"
WARD_REPO="${0:A:h:h}"
source "$WARD_REPO/bin/ward-ports"
PORT="$WARD_DEV_PORT"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/ward-dev.log"
DOMAIN="gui/$(id -u)"

# The dev agents from before the renames, when this app was Sidecar, then Collie.
for old in sidecar collie; do
  launchctl bootout "$DOMAIN/dev.$old.dev" 2>/dev/null || true
  rm -f "$HOME/Library/LaunchAgents/dev.$old.dev.plist"
done

if [[ "${1:-}" == "--stop" ]]; then
  launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "Stopped the dev server. The folder $DEV stays."
  exit 0
fi

branch="${1:-}"
has_branch() { git -C "$MAIN" show-ref --verify --quiet "refs/heads/$1"; }

if [[ ! -d "$DEV" ]]; then
  [[ -n "$branch" ]] || { echo "Name a branch: scripts/dev.sh <branch>" >&2; exit 1; }
  if has_branch "$branch"; then
    git -C "$MAIN" worktree add "$DEV" "$branch"
  else
    git -C "$MAIN" worktree add -b "$branch" "$DEV" main
  fi
elif [[ -n "$branch" && "$(git -C "$DEV" branch --show-current)" != "$branch" ]]; then
  if [[ -n "$(git -C "$DEV" status --porcelain)" ]]; then
    echo "$DEV has uncommitted changes on $(git -C "$DEV" branch --show-current): commit them first." >&2
    exit 1
  fi
  if has_branch "$branch"; then
    git -C "$DEV" switch "$branch"
  else
    git -C "$DEV" switch -c "$branch" main
  fi
fi

echo "Installing packages in $DEV"
(cd "$DEV" && pnpm install --prefer-offline --silent)

# The agent does not get your shell's PATH: give it the folders of the programs the
# server runs, as scripts/install.sh does for the main server.
folders=()
for cmd in node claude gh git; do
  found="$(command -v "$cmd" || true)"
  [[ -n "$found" ]] && folders+=("${found:h}")
done
folders+=(/usr/bin /bin /usr/sbin /sbin)
agent_path="${(j/:/)${(@u)folders}}"
node="$(command -v node)" || { echo "node is not on PATH: install it first." >&2; exit 1; }

mkdir -p "${PLIST:h}" "${LOG:h}"
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$node</string>
    <string>$DEV/node_modules/vite/bin/vite.js</string>
  </array>
  <key>WorkingDirectory</key><string>$DEV</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$agent_path</string>
    <key>WARD_PORT</key><string>$PORT</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
PLIST
plutil -lint "$PLIST" >/dev/null

launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
# The old agent can take a moment to go, and bootstrap fails until it has.
for try in {1..10}; do
  launchctl bootstrap "$DOMAIN" "$PLIST" 2>/dev/null && break
  (( try < 10 )) || { echo "launchd did not take the agent: $PLIST" >&2; exit 1; }
  sleep 0.5
done

for _ in {1..30}; do
  if curl -s -o /dev/null --max-time 1 "http://127.0.0.1:$PORT/"; then
    echo "Serving $(git -C "$DEV" branch --show-current) at http://dev.ward.localhost:$PORT (log: $LOG)"
    exit 0
  fi
  sleep 0.5
done
echo "The dev server did not answer on port $PORT. See $LOG" >&2
exit 1
