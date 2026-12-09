import { closeSync, existsSync, openSync, readSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { install, uninstall } from '../service.js';
import { stateDir } from '../paths.js';
import { configPath, saveConfig } from '../state.js';
import { bold, green, grey, yellow } from '../ui/term.js';
import { playLaunch } from './pair.js';
import { flag, need } from './shared.js';

export async function doInstall(): Promise<void> {
  need();
  await playLaunch([]);
}

export function doStop(): void {
  uninstall();
  console.log(`${green('✓')} Stopped. ${grey('Sessions already synced stay in the app.')}`);
  console.log(`  ${grey('Start again:')} ${bold('sigterm-sync install')}`);
}

export function doUnpair(): void {
  uninstall();
  rmSync(configPath(), { force: true });
  console.log(`${green('✓')} Forgot this computer. ${grey('Remove it in the app too (Settings, Sync).')}`);
}

function setPaused(paused: boolean): void {
  const config = need();
  saveConfig({ ...config, paused });
}

export function doPause(): void {
  setPaused(true);
  console.log(`${yellow('❚❚')} Paused. ${grey('Nothing is sent until you run')} ${bold('sigterm-sync resume')}${grey('.')}`);
}

export function doResume(): void {
  setPaused(false);
  console.log(`${green('▶')} Resumed. ${grey('New sessions are picked up within half a minute.')}`);
}

const logFile = () => join(stateDir(), 'sync.log');

/** The last `count` lines of the log, reading only the end of the file. */
export function tailLines(path: string, count: number): string[] {
  if (!existsSync(path)) return [];
  const size = statSync(path).size;
  const length = Math.min(size, 256 * 1024);
  const buffer = Buffer.alloc(length);
  const fd = openSync(path, 'r');
  try {
    readSync(fd, buffer, 0, length, size - length);
  } finally {
    closeSync(fd);
  }
  const lines = buffer.toString('utf8').split('\n');
  if (length < size) lines.shift();
  return lines.filter((line) => line !== '').slice(-count);
}

export async function doLogs(args: string[]): Promise<void> {
  const path = logFile();
  const count = Number.parseInt(flag(args, 'lines') ?? flag(args, 'n') ?? '40', 10) || 40;
  const lines = tailLines(path, count);
  if (lines.length === 0) console.log(grey('No log yet. It fills as syncing happens.'));
  for (const line of lines) console.log(line);
  if (!args.includes('-f') && !args.includes('--follow')) return;
  let shown = existsSync(path) ? statSync(path).size : 0;
  await new Promise<void>(() => {
    setInterval(() => {
      if (!existsSync(path)) return;
      const size = statSync(path).size;
      if (size < shown) shown = 0;
      if (size === shown) return;
      const fd = openSync(path, 'r');
      const buffer = Buffer.alloc(size - shown);
      try {
        readSync(fd, buffer, 0, buffer.length, shown);
      } finally {
        closeSync(fd);
      }
      shown = size;
      process.stdout.write(buffer.toString('utf8'));
    }, 500);
  });
}
