import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { stateDir } from './paths.js';

export interface Config {
  server: string;
  token: string;
  machineId: string;
  name: string;
  /** How far back a conversation never synced before is picked up. */
  backfillDays: number;
  /** Syncing is switched off for now; the pairing and the service stay. */
  paused?: boolean;
  /** Folders whose conversations are never sent (and everything inside them). */
  exclude?: string[];
  /** Agents the person switched off. */
  disabledAgents?: string[];
}

/** Where each conversation stands: how far it was read, and how many bytes the server holds. */
export interface Progress {
  pos: number;
  streamOffset: number;
  stamp?: string;
  /** The folder the conversation belongs to, once its first lines were read. */
  cwd?: string;
  /** Left out on purpose (an excluded folder); looked at again if the exclusions change. */
  skipped?: boolean;
}

/** How far a pass has got, for `status` to show while it runs. */
export interface Working {
  done: number;
  total: number;
  bytes: number;
  at: number;
}

export interface State {
  sessions: Record<string, Progress>;
  lastSyncAt?: number;
  lastError?: string;
  lastHealthAt?: number;
  working?: Working;
  /** The background service that last started: what it runs, so `status` can say it is out of date. */
  daemon?: { version: string; pid: number; startedAt: number };
  /** The exclusion list the `skipped` marks were made under. */
  excludeStamp?: string;
  /** The newest version npm reported, and when it was asked. */
  update?: { latest: string; checkedAt: number };
}

const read = <T>(path: string, fallback: T): T => {
  try {
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : fallback;
  } catch {
    return fallback;
  }
};

/** Write beside the file and rename over it, so a crash never leaves half a file. */
const write = (path: string, value: unknown, mode: number) => {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value, null, 2), { mode });
  renameSync(temp, path);
  chmodSync(path, mode);
};

export const configPath = (dir = stateDir()) => join(dir, 'config.json');
const statePath = (dir = stateDir()) => join(dir, 'state.json');

export const loadConfig = (dir?: string): Config | null => read<Config | null>(configPath(dir), null);
export const saveConfig = (config: Config, dir?: string) => write(configPath(dir), config, 0o600);
export const loadState = (dir?: string): State => read<State>(statePath(dir), { sessions: {} });
export const saveState = (state: State, dir?: string) => write(statePath(dir), state, 0o600);
