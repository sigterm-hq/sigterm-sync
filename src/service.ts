import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stateDir } from './paths.js';

const LABEL = 'app.sigterm.sync';
const plistPath = () => join(homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
const unitPath = () => join(homedir(), '.config', 'systemd', 'user', 'sigterm-sync.service');

const entry = () => fileURLToPath(new URL('./cli.js', import.meta.url));
const quote = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function plist(node: string, script: string, logFile: string, home: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${quote(node)}</string><string>${quote(script)}</string><string>run</string></array>
  <key>EnvironmentVariables</key><dict><key>SIGTERM_SYNC_HOME</key><string>${quote(home)}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${quote(logFile)}</string>
  <key>StandardErrorPath</key><string>${quote(logFile)}</string>
</dict></plist>
`;
}

export function unit(node: string, script: string, home: string): string {
  return `[Unit]
Description=Sigterm transcript sync

[Service]
ExecStart="${node}" "${script}" run
Environment=SIGTERM_SYNC_HOME=${home}
Restart=always
RestartSec=10

[Install]
WantedBy=default.target
`;
}

/** Start syncing in the background and at every login. Returns what was done, in a sentence. */
export function install(): string {
  const home = stateDir();
  mkdirSync(home, { recursive: true, mode: 0o700 });
  if (platform() === 'darwin') {
    const path = plistPath();
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, plist(process.execPath, entry(), join(home, 'sync.log'), home));
    const domain = `gui/${process.getuid?.() ?? 501}`;
    try {
      execFileSync('launchctl', ['bootout', `${domain}/${LABEL}`], { stdio: 'ignore' });
    } catch {
      // Not loaded yet.
    }
    execFileSync('launchctl', ['bootstrap', domain, path]);
    return `Running in the background (launchd, ${path}). Log: ${join(home, 'sync.log')}`;
  }
  if (platform() === 'linux') {
    const path = unitPath();
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, unit(process.execPath, entry(), home));
    execFileSync('systemctl', ['--user', 'daemon-reload']);
    execFileSync('systemctl', ['--user', 'enable', '--now', 'sigterm-sync.service']);
    return `Running in the background (systemd user service). Log: journalctl --user -u sigterm-sync`;
  }
  return 'Background start is not set up for this system yet. Run `sigterm-sync run` and leave it open.';
}

export function uninstall(): string {
  if (platform() === 'darwin' && existsSync(plistPath())) {
    try {
      execFileSync('launchctl', ['bootout', `gui/${process.getuid?.() ?? 501}/${LABEL}`], { stdio: 'ignore' });
    } catch {
      // Already stopped.
    }
    rmSync(plistPath());
    return 'Stopped and removed the background service.';
  }
  if (platform() === 'linux' && existsSync(unitPath())) {
    execFileSync('systemctl', ['--user', 'disable', '--now', 'sigterm-sync.service'], { stdio: 'ignore' });
    rmSync(unitPath());
    return 'Stopped and removed the background service.';
  }
  return 'No background service was installed.';
}
