#!/bin/zsh
# Optional: serves Ward at http://ward.localhost, with no port in the address.
# Port 80 is shared by everything on this Mac: a container or proxy that also uses it
# clashes with this. http://ward.localhost:29273 needs none of it.
# macOS already sends every *.localhost name to 127.0.0.1; this forwards port 80
# there to WARD_DOOR_PORT (ports.env) with one pf (packet filter) rule, and the server
# passes that on to its own port. Only a root process can listen on port 80, so the rule
# does the job instead of the server.
# The rule cannot point at the server's port itself: pf drops direct connections to the port it
# forwards to, and the Toolbelt, hooks and status line connect to it directly.
#   - /etc/pf.anchors/dev.ward holds the rule. It loads into the com.apple/ward
#     anchor, which the stock /etc/pf.conf already includes, so pf.conf stays untouched.
#   - A launch daemon loads the rule at every boot.
# Side effect: every connection to port 80 on 127.0.0.1 (plain http://localhost/ too)
# reaches Ward. Asks for your password. `scripts/install-domain.sh --uninstall`
# removes the rule, the file and the daemon.
set -euo pipefail

if (( EUID != 0 )); then
  if [[ -t 0 ]]; then
    echo "Installing a system rule: sudo asks for your password."
    exec sudo "${0:A}" "$@"
  fi
  # No terminal to type a password in (for example Claude Code's ! prefix):
  # ask with the macOS administrator dialog instead.
  echo "Installing a system rule: macOS asks for your password in a dialog."
  exec osascript \
    -e 'on run argv' \
    -e 'set cmd to ""' \
    -e 'repeat with a in argv' \
    -e 'set cmd to cmd & quoted form of (a as text) & " "' \
    -e 'end repeat' \
    -e 'return do shell script cmd & "2>&1" with administrator privileges' \
    -e 'end run' \
    "${0:A}" "$@"
fi

WARD_DOOR_PORT=""
source "${0:A:h:h}/ports.env"
LABEL="dev.ward.port80"
DAEMON="/Library/LaunchDaemons/$LABEL.plist"
RULES="/etc/pf.anchors/dev.ward"
ANCHOR="com.apple/ward"
LOG="/var/log/$LABEL.log"

# The forwards from before the renames, when this app was Sidecar, then Collie.
for old in sidecar collie; do
  launchctl bootout "system/dev.$old.port80" 2>/dev/null || true
  pfctl -a "com.apple/$old" -F all 2>/dev/null || true
  rm -f "/Library/LaunchDaemons/dev.$old.port80.plist" "/etc/pf.anchors/dev.$old" "/var/log/dev.$old.port80.log"
done

if [[ "${1:-}" == "--uninstall" ]]; then
  launchctl bootout "system/$LABEL" 2>/dev/null || true
  pfctl -a "$ANCHOR" -F all 2>/dev/null || true
  rm -f "$DAEMON" "$RULES" "$LOG"
  echo "Removed the port 80 forward. Use http://ward.localhost:$WARD_MAIN_PORT."
  exit 0
fi

# Only loopback traffic: nothing from the network reaches Ward through this rule.
cat > "$RULES" <<RULES
rdr pass on lo0 inet proto tcp from any to 127.0.0.1 port 80 -> 127.0.0.1 port $WARD_DOOR_PORT
RULES
chown root:wheel "$RULES"
chmod 644 "$RULES"

# pfctl -E turns pf on and holds a reference, so it stays on while other parts of
# macOS turn their own use of it on and off.
cat > "$DAEMON" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string>
    <string>-c</string>
    <string>/sbin/pfctl -E; /sbin/pfctl -a $ANCHOR -f $RULES</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
PLIST
chown root:wheel "$DAEMON"
chmod 644 "$DAEMON"
plutil -lint "$DAEMON" >/dev/null

launchctl bootout "system/$LABEL" 2>/dev/null || true
launchctl bootstrap system "$DAEMON"
sleep 1

if pfctl -a "$ANCHOR" -s nat 2>/dev/null | grep -q "port $WARD_DOOR_PORT"; then
  echo "Port 80 forward installed. Restart Ward (ward stop, then ward), then open http://ward.localhost"
else
  echo "The rule did not load. See $LOG" >&2
  exit 1
fi
