# Codex Meter

Local Go dashboard for Codex session JSONL files. The server embeds the dashboard and uses only the standard library. Tested on macOS arm64 with Go 1.27.1 and Chrome.

## Run

```sh
cd codex-meter
go run .
```

Open [Codex Meter](http://127.0.0.1:7331). Stop with Ctrl-C. The default directory is `$CODEX_HOME/sessions` or `~/.codex/sessions`. Override either setting with `go run . -dir /path/to/sessions -port 7332`. To build a standalone executable, run `go build -o codex-meter .` followed by `./codex-meter`.

The server listens only on IPv4 loopback. It has no authentication. Local applications can read the snapshot, which includes thread IDs, project folder names, agent names, models, timestamps, counters and account window usage. It does not serve prompts, responses, tool contents or full workspace paths. No database, external services or browser dependencies are required.

## Finding sessions

Click the session title or press **⌘K** (Ctrl+K) to search by label, project or session ID. Use the arrow keys and Enter to select a result, or Escape to close. Active sessions appear first. Pin frequently used sessions for quick access in this browser. The comparison picker excludes the current session.

The dashboard shortens existing Codex titles to one to three words using the local `session_index.jsonl` next to the `sessions` directory. It falls back to worker or project names. Short labels appear in the local snapshot. Use the pencil beside the session title to save an override in this browser. Clear the field to restore the automatic label.

## Compare runs

Use separate fresh threads for the same task with the same starting files, context and acceptance checks. Run one solo and one with delegation. Pick the delegated thread in the session selector, then use **Compare sessions** to choose the solo baseline. The difference is selected minus baseline. Check result quality before interpreting savings. Export CSV separately for each run for per-agent, per-model counts.

- Session totals include every turn in the thread and descendants linked through parent IDs. Missing parents leave separate groups. The default view starts on the most recently updated group. Selecting a thread puts its ID in the URL fragment.
- The dashboard shows uncached input, cached input and output separately. CSV exports retain inclusive input and add `uncached_input`. Input includes cached input. Total is input plus output. Uncached input is input minus cached input. Model splits use the latest turn context at each cumulative counter increase. Repeated totals contribute nothing. A falling counter starts a new series. Inherited records dated before session creation establish a baseline. Other inherited usage without clear history may inflate counts.
- Tokens per minute covers the latest 60 seconds. The chart groups counts by report time in 10, 20 or 60 second buckets. Reports arrive in bursts. These are observed tokens, not generation speed or charges.
- Active and peak concurrency use task starts, completions and aborts, including the main agent. Open turns become idle after five minutes without a tracked update. Orchestrating means a working thread has known children, even if they have finished.
- The latest reported Codex allowance windows apply to the account. They can include unrelated activity. The logs do not provide per-model allowance weights. Token differences alone cannot establish plan savings.
- Scans run every two seconds while active and ten seconds while idle by default. The browser polls every two seconds. Only newline-terminated JSONL records up to 8 MiB are parsed. Legacy logs without session metadata, separate archives and symlinks are excluded. A missing token report means no measured usage for that call.

## Verify

```sh
go test ./...
go test -race ./...
go vet ./...
node --check web/app.js
node --check web/labels.js
```

Node is optional for the JavaScript syntax check. For a live check, start a thread with workers, select its group and compare each row with the corresponding latest cumulative token report. Verify that repeated polls without new events leave totals unchanged.

## macOS menu bar and automatic startup

From the existing checkout, with Go (see go.mod) and Xcode Command Line Tools installed:

```sh
bash macos/install.sh
```

Run as your logged-in user, not with sudo. Close any manually started meter on
port 7331 first. The installer builds the existing embedded dashboard and a
small native AppKit companion, then loads two per-user launchd agents. They
start at GUI login and restart after a failure. The app has no Dock icon;
click **Codex N** in the menu bar for active agents, workers, sessions and the
latest reported account allowance, then **Open dashboard** for details.

No AI requests or external telemetry are made. The companion reads only a
compact localhost summary every five seconds; the server scans incremental
logs every two seconds while an agent is active and every ten seconds while
idle (override with `-idle-interval`). Allowance values represent the last
logged report, not a live account query; expired reports are marked stale.
The existing five-minute inactivity heuristic still applies.

The explicit session directory is captured when installing; pass an absolute
path as the first argument to install.sh to override the default.
The installer is rerunnable to upgrade the two components without changing
the Codex session files. It verifies the local summary endpoint and that the
menu job has a PID before reporting readiness.

Check or restart the service:

```sh
launchctl print gui/$(id -u)/com.seanwessmith.codex-meter
launchctl print gui/$(id -u)/com.seanwessmith.codex-meter.menu
curl -fsS http://127.0.0.1:7331/api/menu
launchctl kickstart -k gui/$(id -u)/com.seanwessmith.codex-meter
```

Logs: `~/Library/Logs/Codex Meter`. To remove both login agents and installed
executables (without touching Codex sessions), run `bash macos/uninstall.sh`.
