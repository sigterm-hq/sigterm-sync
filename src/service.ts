import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stateDir } from './paths.js';
import { proxyEnv } from './proxy.js';
import { isPlainValue, powershellPath, systemdPath } from './security.js';

const LABEL = 'app.sigterm.sync';
const TASK = 'SigtermSync';
const plistPath = () => join(homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
const unitPath = () => join(homedir(), '.config', 'systemd', 'user', 'sigterm-sync.service');
const logPath = () => join(stateDir(), 'sync.log');

const entry = () => fileURLToPath(new URL('./cli.js', import.meta.url));
const uid = () => process.getuid?.() ?? 501;

const xml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function plist(
  node: string,
  script: string,
  logFile: string,
  home: string,
  extra: Record<string, string> = {},
): string {
  const env = Object.entries({ SIGTERM_SYNC_HOME: home, ...extra })
    .map(([key, value]) => `<key>${key}</key><string>${xml(value)}</string>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(script)}</string><string>run</string></array>
  <key>EnvironmentVariables</key><dict>${env}</dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${xml(logFile)}</string>
  <key>StandardErrorPath</key><string>${xml(logFile)}</string>
</dict></plist>
`;
}

export function unit(
  node: string,
  script: string,
  home: string,
  logFile: string,
  extra: Record<string, string> = {},
): string {
  // A value with a line break could add a directive of its own to the file: it is left out.
  const env = Object.entries({ SIGTERM_SYNC_HOME: home, ...extra })
    .filter(([key, value]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && isPlainValue(value))
    .map(([key, value]) => `Environment="${key}=${systemdPath(value.replaceAll('"', ''))}"`)
    .join('\n');
  return `[Unit]
Description=Sigterm transcript sync

[Service]
ExecStart="${systemdPath(node)}" "${systemdPath(script)}" run
${env}
StandardOutput=append:${systemdPath(logFile)}
StandardError=append:${systemdPath(logFile)}
Restart=always
RestartSec=10

[Install]
WantedBy=default.target
`;
}

/** The command line Task Scheduler runs on Windows: hidden, so no console window opens at login. */
export function windowsCommand(node: string, script: string): string {
  return `powershell.exe -NoProfile -WindowStyle Hidden -Command "& '${powershellPath(node)}' '${powershellPath(script)}' run"`;
}

export type ServiceState = 'running' | 'stopped' | 'not-installed' | 'unsupported';

const tryRun = (command: string, args: string[]): string | null => {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
};

/** Whether the background service is set up, and whether it is running right now. */
export function serviceState(): ServiceState {
  switch (platform()) {
    case 'darwin': {
      if (!existsSync(plistPath())) return 'not-installed';
      const listed = tryRun('launchctl', ['print', `gui/${uid()}/${LABEL}`]);
      if (listed === null) return 'stopped';
      return /\bstate = running\b/.test(listed) ? 'running' : 'stopped';
    }
    case 'linux': {
      if (!existsSync(unitPath())) return 'not-installed';
      const active = tryRun('systemctl', ['--user', 'is-active', 'sigterm-sync.service']);
      return active?.trim() === 'active' ? 'running' : 'stopped';
    }
    case 'win32': {
      const found = tryRun('schtasks', ['/Query', '/TN', TASK, '/FO', 'LIST']);
      if (found === null) return 'not-installed';
      return /Status:\s*Running/i.test(found) ? 'running' : 'stopped';
    }
    default:
      return 'unsupported';
  }
}

/** Start syncing in the background and at every login. Throws, with a sentence, if it cannot. */
export function install(): void {
  const home = stateDir();
  mkdirSync(home, { recursive: true, mode: 0o700 });
  if (platform() === 'darwin') {
    const path = plistPath();
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, plist(process.execPath, entry(), logPath(), home, proxyEnv()));
    const domain = `gui/${uid()}`;
    tryRun('launchctl', ['bootout', `${domain}/${LABEL}`]);
    execFileSync('launchctl', ['bootstrap', domain, path]);
    return;
  }
  if (platform() === 'linux') {
    const path = unitPath();
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, unit(process.execPath, entry(), home, logPath(), proxyEnv()));
    execFileSync('systemctl', ['--user', 'daemon-reload']);
    execFileSync('systemctl', ['--user', 'enable', '--now', 'sigterm-sync.service']);
    return;
  }
  if (platform() === 'win32') {
    execFileSync('schtasks', [
      '/Create', '/TN', TASK, '/SC', 'ONLOGON', '/RL', 'LIMITED', '/F',
      '/TR', windowsCommand(process.execPath, entry()),
    ]);
    execFileSync('schtasks', ['/Run', '/TN', TASK]);
    return;
  }
  throw new Error('Background sync is not set up for this system yet. Run `sigterm-sync run` and leave it open.');
}

/** Stop the service and remove it from login. A service that was never installed is not an error. */
export function uninstall(): void {
  if (platform() === 'darwin' && existsSync(plistPath())) {
    tryRun('launchctl', ['bootout', `gui/${uid()}/${LABEL}`]);
    rmSync(plistPath());
  } else if (platform() === 'linux' && existsSync(unitPath())) {
    tryRun('systemctl', ['--user', 'disable', '--now', 'sigterm-sync.service']);
    rmSync(unitPath());
  } else if (platform() === 'win32') {
    tryRun('schtasks', ['/End', '/TN', TASK]);
    tryRun('schtasks', ['/Delete', '/TN', TASK, '/F']);
  }
}
