import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isNewer } from './update.js';
import { VERSION } from './version.js';

const here = (): string => dirname(fileURLToPath(import.meta.url));

/** The version of the package as it is on disk right now (it changes when someone updates it). */
export function installedVersion(dir = here()): string | undefined {
  try {
    const manifest = JSON.parse(readFileSync(join(dir, '..', '..', 'package.json'), 'utf8')) as { version?: string };
    return typeof manifest.version === 'string' ? manifest.version : undefined;
  } catch {
    return undefined;
  }
}

const SETTLE_MS = 5_000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * A newer version than the one running, if one has been installed over it.
 *
 * An update writes many files over a few seconds, so a newer number is looked at again after a
 * pause and only believed when it holds still: a half-written install must not restart the sync
 * into broken code. The service manager starts it again, and the new code loads.
 */
export async function replacedOnDisk(
  running = VERSION,
  read: () => string | undefined = installedVersion,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<string | undefined> {
  const first = read();
  if (!first || !isNewer(first, running)) return undefined;
  await wait(SETTLE_MS);
  const second = read();
  return second === first ? first : undefined;
}

export type InstallKind = 'npx' | 'global' | 'local';

/** How this copy got here: `npx`'s throwaway cache, a global install, or something else (a checkout). */
export function installKind(path = here(), globalRoot = npmRoot()): InstallKind {
  if (/[\\/]_npx[\\/]/.test(path)) return 'npx';
  if (globalRoot && path.toLowerCase().startsWith(globalRoot.toLowerCase() + sep)) return 'global';
  return 'local';
}

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function npmRoot(): string | undefined {
  try {
    const root = execFileSync(npm, ['root', '-g'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], shell: process.platform === 'win32' }).trim();
    return root ? realpathSync(root) : undefined;
  } catch {
    return undefined;
  }
}

/** Install the newest version globally. Throws with npm's own words if it cannot. */
export function installLatest(): void {
  try {
    execFileSync(npm, ['install', '-g', '@sigterm-hq/sync@latest'], { stdio: 'pipe', shell: process.platform === 'win32' });
  } catch (error) {
    const stderr = (error as { stderr?: Buffer }).stderr?.toString().trim().split('\n').slice(-3).join(' ');
    throw new Error(`npm could not install it${stderr ? `: ${stderr}` : ''}`);
  }
}

/** The command a global install put on the path, to run the *new* code after an update. */
export function globalCommand(): string {
  try {
    const prefix = execFileSync(npm, ['prefix', '-g'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], shell: process.platform === 'win32' }).trim();
    return process.platform === 'win32' ? join(prefix, 'sigterm-sync.cmd') : join(prefix, 'bin', 'sigterm-sync');
  } catch {
    return 'sigterm-sync';
  }
}
