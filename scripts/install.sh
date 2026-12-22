#!/bin/zsh
# Makes Ward permanent on this Mac:
#   1. A login agent starts the server at login and restarts it if it stops.
#   2. The `ward` command opens it from any terminal.
#   3. An iTerm AutoLaunch script adds Ward to the Toolbelt and opens the Toolbelt in every window.
# Run again after moving the repo, changing Node or changing a port. `scripts/install.sh --uninstall` removes all three.
set -euo pipefail

LABEL="dev.ward.server"
REPO="${0:A:h:h}"
WARD_REPO="$REPO"
source "$REPO/bin/ward-ports"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/ward.log"
AUTOLAUNCH="$HOME/Library/Application Support/iTerm2/Scripts/AutoLaunch"
DOMAIN="gui/$(id -u)"

# The login agents and Toolbelt scripts from before the renames, when this app was Sidecar, then Collie.
for old in sidecar collie; do
  launchctl bootout "$DOMAIN/dev.$old.server" 2>/dev/null || true
  rm -f "$HOME/Library/LaunchAgents/dev.$old.server.plist" "$AUTOLAUNCH/${old}_toolbelt.py"
done

# Where the `ward` command can go: the first of these folders on your PATH that you can write to.
command_dirs=("$HOME/.local/bin" "$HOME/bin" /opt/homebrew/bin /usr/local/bin)
is_ours() { [[ -L "$1" && "$(readlink "$1")" == */bin/ward && -f "${1:A:h}/ward-hook" ]]; }

if [[ "${1:-}" == "--uninstall" ]]; then
  for dir in $command_dirs; do is_ours "$dir/ward" && rm -f "$dir/ward"; done
  launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
  rm -f "$PLIST" "$AUTOLAUNCH/ward_toolbelt.py"
  echo "Removed the login agent, the ward command and the Toolbelt script."
  exit 0
fi

# The agent does not get your shell's PATH. Give it the folders of the programs
# the server runs: node, claude (Ok summaries), gh (PRs), git, plus the system ones.
folders=()
for cmd in node claude gh git; do
  found="$(command -v "$cmd" || true)"
  if [[ -z "$found" ]]; then
    [[ "$cmd" == node ]] && { echo "node is not on PATH: install it first." >&2; exit 1; }
    echo "Note: $cmd is not on PATH; the parts that need it will not work." >&2
    continue
  fi
  folders+=("${found:h}")
done
folders+=(/usr/bin /bin /usr/sbin /sbin)
agent_path="${(j/:/)${(@u)folders}}"
node="$(command -v node)"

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
    <string>$REPO/node_modules/vite/bin/vite.js</string>
  </array>
  <key>WorkingDirectory</key><string>$REPO</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$agent_path</string>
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
echo "Login agent installed: $PLIST (log: $LOG)"

target=""
for dir in $command_dirs; do
  [[ ":$PATH:" == *":$dir:"* && -d "$dir" && -w "$dir" ]] && { target="$dir"; break; }
done
if [[ -z "$target" ]]; then
  target="$HOME/.local/bin"
  mkdir -p "$target"
  echo "Note: add $target to your PATH to use the ward command."
fi
if [[ -e "$target/ward" || -L "$target/ward" ]] && ! is_ours "$target/ward"; then
  echo "Note: $target/ward is another program, so the ward command is not installed. Run $REPO/bin/ward instead." >&2
else
  ln -sfn "$REPO/bin/ward" "$target/ward"
  echo "Command installed: $target/ward"
fi

mkdir -p "$AUTOLAUNCH"
sed "s|__WARD_REPO__|$REPO|" "$REPO/scripts/iterm/ward_toolbelt.py" > "$AUTOLAUNCH/ward_toolbelt.py"
echo "Toolbelt script installed: $AUTOLAUNCH/ward_toolbelt.py"
runtimes=("$HOME/Library/Application Support/iTerm2/iterm2env"*(N/))
if (( ${#runtimes} == 0 )); then
  echo "iTerm's Python runtime is missing: in iTerm, choose Scripts > Manage > Install Python Runtime, then restart iTerm." >&2
fi
echo "Open Ward: ward, or http://ward.localhost:$WARD_MAIN_PORT"
