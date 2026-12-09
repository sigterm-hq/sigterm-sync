# @sigterm-hq/sync

Syncs your Claude Code, Codex and opencode sessions to Sigterm, so you can read them on your phone and continue them there.

```
npx @sigterm-hq/sync pair ABCD-1234     # the code is shown in the Sigterm app: Settings, Sync
```

The package is `@sigterm-hq/sync`; the command it installs is `sigterm-sync`. `pair` also starts a background service (launchd on macOS, a systemd user service on Linux, a Task Scheduler task on Windows) that syncs as you work. For anything permanent, install it once: `npm install -g @sigterm-hq/sync`.

## Commands

| | |
|---|---|
| `pair <code>` | Pair this computer and start syncing |
| `status [--json]` | What is syncing, whether the background service is running, progress of a sync in flight |
| `doctor` | Check everything and say how to fix what is wrong |
| `sync` | Sync once now, with progress |
| `logs [-f]` | Show the sync log |
| `pause` / `resume` | Stop sending for a while, keep the pairing |
| `stop` | Stop syncing and do not start it at login |
| `exclude <folder>` / `include <folder>` | Never send sessions from a folder (and everything inside it) |
| `agents [on\|off <agent>]` | Switch Claude Code, Codex or opencode on or off |
| `update` | Install the newest version and restart the background sync |
| `install`, `run`, `unpair` | Start the service, run in the foreground, forget this computer |
| `completions <bash\|zsh\|fish>` | Shell completions |

`sigterm-sync help <command>` explains any of them.

## What it sends, and what it does not

- **Reads:** `~/.claude/projects`, `~/.codex/sessions`, and opencode's database (`~/.local/share/opencode/opencode.db`, opened read-only). `CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `XDG_DATA_HOME` are honoured.
- **Sends:** the session text, from the last 30 days the first time and everything new after that, newest first, gzipped. Very long tool output is shortened.
- **Never sends:** likely secrets. API keys and tokens (AWS, GitHub, Slack, Stripe, Anthropic, OpenAI, Google, npm), JWTs, `Bearer` tokens, private key blocks and passwords inside connection strings are replaced with `[redacted]` before anything leaves your computer. This is pattern-based, not a guarantee: leave sensitive folders out with `exclude`.
- **Paused agents:** if Sigterm switches an agent off on its side, that agent's sessions wait and are sent later.
- **If an agent changes its files:** `status` says what cannot be read, and the same report is sent to Sigterm so the reader can be fixed on the server without you updating anything.

## Notes

- **Node 22.5 or newer.** A proxy in `HTTPS_PROXY` / `HTTP_PROXY` (and `NO_PROXY`) is used on Node 22.21 or newer.
- **Releases:** work happens on `develop`; merging into `main` publishes the version in `package.json` to npm.
- **Windows:** the Task Scheduler service is new and has not been tested on a real Windows machine yet; `doctor` and `status` will say if it is not running.
- **Updating:** `sigterm-sync update`, or `npm install -g @sigterm-hq/sync@latest`. A global install's background sync notices the new version on disk and restarts itself within a minute; `status` says if it is still on an older one. An `npx` copy is replaced by a global install.
- `SIGTERM_SYNC_NO_UPDATE_CHECK=1` turns off the once-a-day check for a newer version.

## Security

- **Your token** is stored in `~/.sigterm-sync/config.json`, readable only by you (mode 0600, in a 0700 folder). It only opens Sigterm's sync routes: it cannot read your account, and removing the computer in the app revokes it at once.
- **Network:** everything goes over https. The token is never sent over plain `http://` (except to a server on this same computer), and `pair --server` warns loudly when the address is not Sigterm's own.
- **Reads only the agents' own folders, read-only.** It follows no symlinks, never writes to an agent's files, and opens opencode's database read-only.
- **No dependencies.** The package has none at runtime, and each release is published from CI with an npm provenance statement, so you can check which commit a version was built from.
- **What the server gives back is treated as untrusted** before it reaches your terminal or a service file.
- Found a problem? See [SECURITY.md](SECURITY.md).

