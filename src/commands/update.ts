import { execFileSync } from 'node:child_process';
import { serviceState } from '../service.js';
import { globalCommand, installKind, installLatest } from '../selfupdate.js';
import { loadState, saveState } from '../state.js';
import { bold, green, grey, red, yellow } from '../ui/term.js';
import { cleanVersion } from '../security.js';
import { isNewer } from '../update.js';
import { VERSION } from '../version.js';
import { has } from './shared.js';

/** The newest version npm has, asked now (not from yesterday's answer). */
async function latestNow(): Promise<string | undefined> {
  try {
    const response = await fetch('https://registry.npmjs.org/@sigterm-hq%2Fsync/latest', { signal: AbortSignal.timeout(8000) });
    const body = (await response.json()) as { version?: string };
    return cleanVersion(body.version);
  } catch {
    return undefined;
  }
}

/**
 * Install the newest version and make the background sync use it.
 *
 * A copy run through `npx` lives in a throwaway cache, so it is replaced by a proper global
 * install; the service is then pointed at that. A global install is updated in place. The new
 * code, not this process, restarts the service, so it is the new version that is running after.
 */
export async function doUpdate(args: string[]): Promise<void> {
  const latest = await latestNow();
  if (!latest) {
    console.error(`${red('✗')} Could not reach npm to look for a newer version.`);
    process.exit(1);
  }
  const state = loadState();
  state.update = { latest, checkedAt: Date.now() };
  saveState(state);
  const kind = installKind();
  const hadService = serviceState() !== 'not-installed';
  const stale = state.daemon && state.daemon.version !== VERSION && hadService;
  if (!isNewer(latest, VERSION) && !(stale && kind !== 'npx')) {
    console.log(`${green('✓')} Already on the latest version ${grey(`(${VERSION})`)}`);
    return;
  }
  if (kind === 'local') {
    console.log(`${yellow('!')} This copy runs from a checkout, not an install. Update it with git.`);
    return;
  }
  if (isNewer(latest, VERSION)) {
    console.log(`  Updating ${bold('sigterm sync')}  ${grey(VERSION)} → ${bold(latest)}`);
    installLatest();
    console.log(`${green('✓')} Installed ${latest}${kind === 'npx' ? grey('  (as a global install, so it stays put)') : ''}`);
  }
  if (hadService && !has(args, 'no-service')) {
    // The newly installed code starts the service, so its path and its version are the new ones.
    execFileSync(globalCommand(), ['install'], { stdio: 'ignore' });
    console.log(`${green('✓')} Background sync restarted on the new version`);
  }
}
