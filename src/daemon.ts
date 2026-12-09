import { existsSync, readFileSync, statSync, watch, writeFileSync, type FSWatcher } from 'node:fs';
import { join } from 'node:path';
import { stateDir } from './paths.js';
import type { Adapter } from './adapters/types.js';
import { ApiError, connect } from './api.js';
import { syncOnce } from './engine.js';
import { healthOf } from './health.js';
import { replacedOnDisk } from './selfupdate.js';
import { loadConfig, loadState, saveState, type Config } from './state.js';
import { VERSION } from './version.js';

const RESCAN_MS = 30_000;
const DEBOUNCE_MS = 2_000;
const HEALTH_EVERY_MS = 6 * 3_600_000;
const MAX_BACKOFF_MS = 5 * 60_000;

/** The log grows with every event; past 5 MB keep only the last megabyte. */
function trimLog(): void {
  const path = join(stateDir(), 'sync.log');
  try {
    if (existsSync(path) && statSync(path).size > 5 * 1_048_576) {
      writeFileSync(path, readFileSync(path).subarray(-1_048_576));
    }
  } catch {
    // A log that cannot be trimmed is not a reason to stop syncing.
  }
}

const log = (message: string) => console.log(`${new Date().toISOString()} ${message}`);

/** Report what can and cannot be read. Never fatal: the server being down must not stop syncing. */
async function reportHealth(config: Config, adapters: Adapter[]): Promise<boolean> {
  try {
    await connect(config.server, config.token).health(healthOf(adapters));
    return true;
  } catch (error) {
    if (error instanceof ApiError && error.revoked) throw error;
    log(`health report failed: ${(error as Error).message}`);
    return false;
  }
}

/** Run until stopped: sync on a timer and whenever an agent's files change. */
export async function run(config: Config, adapters: Adapter[]): Promise<void> {
  trimLog();
  const api = connect(config.server, config.token);
  const state = loadState();
  // What this service runs, so `status` can say when it is behind the installed version.
  state.daemon = { version: VERSION, pid: process.pid, startedAt: Date.now() };
  saveState(state);
  let failures = 0;
  let timer: NodeJS.Timeout | undefined;
  let running = false;
  let again = false;

  const pass = async (): Promise<void> => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      // Updated underneath us (`npm install -g`): stop, and the service manager starts the new code.
      const newer = await replacedOnDisk();
      if (newer) {
        log(`version ${newer} was installed; restarting to use it`);
        saveState(state);
        process.exit(0);
      }
      if (Date.now() - (state.lastHealthAt ?? 0) > HEALTH_EVERY_MS && (await reportHealth(config, adapters))) {
        state.lastHealthAt = Date.now();
      }
      // Read again each pass, so `pause`, `exclude` and `agents` take effect without a restart.
      const now = loadConfig() ?? config;
      if (now.paused) {
        state.working = undefined;
        return;
      }
      const result = await syncOnce(adapters, api, state, {
        backfillDays: now.backfillDays,
        persist: () => saveState(state),
        exclude: now.exclude,
        disabledAgents: now.disabledAgents,
        onProgress: (work) => {
          state.working = work.done < work.total ? work : undefined;
        },
      });
      state.working = undefined;
      state.lastSyncAt = Date.now();
      state.lastError = undefined;
      failures = 0;
      if (result.uploaded > 0) log(`synced ${result.sessions} session(s), ${result.uploaded} bytes`);
      for (const refused of result.refused) log(`refused: ${refused}`);
      if (result.paused > 0) log(`${result.paused} session(s) wait: syncing is paused for that agent`);
    } catch (error) {
      if (error instanceof ApiError && error.revoked) {
        log('this computer was unpaired from the app; stopping. Run `npx @sigterm-hq/sync pair <code>` to pair again.');
        process.exit(0);
      }
      failures += 1;
      state.lastError = (error as Error).message;
      log(`sync failed: ${state.lastError}`);
    } finally {
      saveState(state);
      running = false;
    }
    if (again) {
      again = false;
      schedule(DEBOUNCE_MS);
    }
  };

  const schedule = (delay: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => void pass().finally(() => schedule(next())), delay);
  };
  const next = () => Math.min(RESCAN_MS * 2 ** Math.min(failures, 4), MAX_BACKOFF_MS);

  const watchers: FSWatcher[] = [];
  for (const adapter of adapters) {
    for (const path of adapter.watchPaths()) {
      try {
        watchers.push(watch(path, { recursive: true }, () => schedule(DEBOUNCE_MS)));
      } catch {
        // The timed rescan still covers it.
      }
    }
  }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      for (const watcher of watchers) watcher.close();
      saveState(state);
      process.exit(0);
    });
  }
  log(`syncing ${adapters.map((a) => a.agent).join(', ')} to ${config.server}`);
  schedule(0);
  await new Promise<void>(() => undefined);
}
