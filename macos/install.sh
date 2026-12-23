#!/bin/bash
set -euo pipefail
[[ "$(uname -s)" == Darwin ]] || { echo "Run this on macOS." >&2; exit 1; }
[[ "$(id -u)" != 0 ]] || { echo "Run as your normal user, not sudo." >&2; exit 1; }
cd "$(dirname "$0")/.."
command -v go >/dev/null || { echo "Go is required (see go.mod)." >&2; exit 1; }
xcrun --find swiftc >/dev/null || { echo "Install Xcode Command Line Tools: xcode-select --install" >&2; exit 1; }
domain="gui/$(id -u)"
launchctl print "$domain" >/dev/null || { echo "Run from your logged-in Mac desktop." >&2; exit 1; }
support="$HOME/Library/Application Support/Codex Meter"
app="$HOME/Applications/Codex Meter.app"
agents="$HOME/Library/LaunchAgents"
logs="$HOME/Library/Logs/Codex Meter"
serverLabel=com.seanwessmith.codex-meter
menuLabel=com.seanwessmith.codex-meter.menu
sessions="${1:-${CODEX_HOME:-$HOME/.codex}/sessions}"
[[ "$sessions" == /* ]] || { echo "Sessions path must be absolute." >&2; exit 1; }
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/app/Contents/MacOS"
go build -trimpath -o "$tmp/codex-meter" .
xcrun swiftc -O -swift-version 5 -framework AppKit macos/MenuBar.swift -o "$tmp/app/Contents/MacOS/CodexMeterMenu"
cp macos/Info.plist "$tmp/app/Contents/Info.plist"
codesign --force --sign - "$tmp/app" >/dev/null
mkdir -p "$support" "$agents" "$logs" "$HOME/Applications"
chmod 700 "$support" "$logs"

# Build and validate both job definitions before replacing any installed files.
make_job() {
    local label="$1" executable="$2"
    local file="$tmp/$label.plist"
    /usr/bin/plutil -create xml1 "$file"
    /usr/bin/plutil -insert Label -string "$label" "$file"
    /usr/bin/plutil -insert ProgramArguments -array "$file"
    /usr/bin/plutil -insert ProgramArguments.0 -string "$executable" "$file"
    /usr/bin/plutil -insert RunAtLoad -bool YES "$file"
    /usr/bin/plutil -insert KeepAlive -bool YES "$file"
    /usr/bin/plutil -insert ThrottleInterval -integer 15 "$file"
    /usr/bin/plutil -insert StandardOutPath -string "$logs/$label.out.log" "$file"
    /usr/bin/plutil -insert StandardErrorPath -string "$logs/$label.err.log" "$file"
}
make_job "$serverLabel" "$support/codex-meter"
/usr/bin/plutil -insert ProgramArguments.1 -string "-dir" "$tmp/$serverLabel.plist"
/usr/bin/plutil -insert ProgramArguments.2 -string "$sessions" "$tmp/$serverLabel.plist"
make_job "$menuLabel" "$app/Contents/MacOS/CodexMeterMenu"
/usr/bin/plutil -lint "$tmp/"*.plist
# Stop only our own old launch agents, never arbitrary processes on the port.
for label in "$menuLabel" "$serverLabel"; do
    if launchctl print "$domain/$label" >/dev/null 2>&1; then
        launchctl bootout "$domain/$label"
    fi
done
if /usr/sbin/lsof -nP -iTCP:7331 -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Port 7331 is already in use. Stop the previous Codex Meter or other listener, then rerun this installer." >&2
    exit 1
fi
install -m 755 "$tmp/codex-meter" "$support/codex-meter"
mkdir -p "$app"
ditto "$tmp/app" "$app"
for label in "$serverLabel" "$menuLabel"; do
    install -m 644 "$tmp/$label.plist" "$agents/$label.plist"
    launchctl enable "$domain/$label"
    launchctl bootstrap "$domain" "$agents/$label.plist"
done
# Verify the actual installed server responds, and the menu agent has a PID.
for ((i=0; i<60; i++)); do
    if curl -fsS --max-time 2 http://127.0.0.1:7331/api/menu >"$tmp/status.json" 2>/dev/null &&
        launchctl print "$domain/$menuLabel" | grep -E '^[[:space:]]*pid = [0-9]+' >/dev/null; then
        echo "Codex Meter is running. Click Codex in your menu bar."
        cat "$tmp/status.json"; echo
        exit 0
    fi
    sleep 1
done
echo "Jobs installed, but readiness could not be confirmed. See $logs." >&2
exit 1
