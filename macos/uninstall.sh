#!/bin/bash
set -euo pipefail
[[ "$(uname -s)" == Darwin && "$(id -u)" != 0 ]] || exit 1
domain="gui/$(id -u)"
for label in com.seanwessmith.codex-meter.menu com.seanwessmith.codex-meter; do
    if launchctl print "$domain/$label" >/dev/null 2>&1; then
        launchctl bootout "$domain/$label"
    fi
    rm -f "$HOME/Library/LaunchAgents/$label.plist"
done
rm -f "$HOME/Library/Application Support/Codex Meter/codex-meter"
rm -f "$HOME/Applications/Codex Meter.app/Contents/MacOS/CodexMeterMenu" "$HOME/Applications/Codex Meter.app/Contents/Info.plist" "$HOME/Applications/Codex Meter.app/Contents/_CodeSignature/CodeResources"
rmdir "$HOME/Applications/Codex Meter.app/Contents/"{_CodeSignature,MacOS} "$HOME/Applications/Codex Meter.app/Contents" "$HOME/Applications/Codex Meter.app" 2>/dev/null || true
echo "Codex Meter login agents removed. Session files and logs are unchanged."
