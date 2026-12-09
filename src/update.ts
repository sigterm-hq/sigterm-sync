import type { State } from './state.js';
import { cleanVersion } from './security.js';
import { VERSION } from './version.js';

const DAY = 86_400_000;
const REGISTRY = 'https://registry.npmjs.org/@sigterm-hq%2Fsync/latest';

/** Whether version `a` is newer than `b` (plain `1.2.3` versions). */
export function isNewer(a: string, b: string): boolean {
  const parts = (v: string) => v.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i += 1) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
}

/**
 * The newer version npm has, if there is one. Asked at most once a day and never allowed to slow a
 * command down or fail it: no network, a slow registry, or `SIGTERM_SYNC_NO_UPDATE_CHECK=1` all
 * just mean no notice.
 */
export async function updateAvailable(state: State, now = Date.now()): Promise<string | undefined> {
  if (process.env.SIGTERM_SYNC_NO_UPDATE_CHECK) return undefined;
  if (!state.update || now - state.update.checkedAt > DAY) {
    try {
      const response = await fetch(REGISTRY, { signal: AbortSignal.timeout(1500) });
      const body = (await response.json()) as { version?: string };
      const latest = cleanVersion(body.version);
      if (latest) state.update = { latest, checkedAt: now };
    } catch {
      return state.update && isNewer(state.update.latest, VERSION) ? state.update.latest : undefined;
    }
  }
  return state.update && isNewer(state.update.latest, VERSION) ? state.update.latest : undefined;
}
