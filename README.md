# @sigterm-hq/sync

Syncs your Claude Code, Codex and opencode sessions to Sigterm, so you can read them on your phone and continue them there.

The package is `@sigterm-hq/sync`; the command it installs is `sigterm-sync`.

```
npx @sigterm-hq/sync pair ABCD-1234     # the code is shown in the Sigterm app: Settings, Sync
sigterm-sync status                 # what it can read here, and how syncing is going
sigterm-sync stop                   # stop syncing and do not start it at login
```

`pair` also installs a background service (launchd on macOS, a systemd user service on Linux) that syncs as you work.

- **Node 22.5 or newer.** No other dependencies.
- **What it reads:** `~/.claude/projects`, `~/.codex/sessions`, and opencode's database (`~/.local/share/opencode/opencode.db`, opened read-only). `CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `XDG_DATA_HOME` are honoured.
- **What it sends:** the session text as the agent wrote it (Claude's large request-log lines are left out). It sends only the last 30 days the first time, then everything new.
- **If an agent changes its files:** `status` says what cannot be read, and the same report is sent to Sigterm so the format can be fixed on the server without you updating anything.
- **Releases:** work happens on `develop`; merging into `main` publishes the version in `package.json` to npm.
- Stop it with `sigterm-sync stop`; forget the pairing with `sigterm-sync unpair`.
- **Newest first, and compressed:** the most recent sessions of every agent go first, and uploads are gzipped, so a slow connection still gets the sessions you were just working on quickly.
