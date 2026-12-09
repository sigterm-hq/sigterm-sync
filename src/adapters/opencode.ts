import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cliVersion } from './detect.js';
import { prepareLine } from './prepare.js';
import type { Adapter, Chunk, Probe, Source } from './types.js';

/** The tables and columns the reader on the server depends on. Anything else means a new schema. */
const EXPECTED: Record<string, string[]> = {
  session_v2: ['id', 'title', 'directory', 'version', 'time_updated'],
  session_message: ['id', 'session_id', 'type', 'seq', 'time_created', 'time_updated', 'data'],
};

const BATCH = 500;

export function opencodeDb(env = process.env): string {
  const base = env.XDG_DATA_HOME?.trim() || join(homedir(), '.local', 'share');
  return join(base, 'opencode', 'opencode.db');
}

type Row = Record<string, string | number | null>;
interface Db {
  prepare(sql: string): { all(...args: unknown[]): Row[]; get(...args: unknown[]): Row | undefined };
  close(): void;
}

async function openDb(path: string): Promise<Db> {
  // node:sqlite prints an experimental-feature notice on first load; it is not for the person.
  process.removeAllListeners('warning');
  const { DatabaseSync } = await import('node:sqlite');
  return new DatabaseSync(path, { readOnly: true }) as unknown as Db;
}

/** Names of tables and columns this reader needs and the database lacks. */
export function schemaProblems(db: Db): string[] {
  const missing: string[] = [];
  for (const [table, columns] of Object.entries(EXPECTED)) {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((r) => String(r.name)));
    for (const column of columns) if (!have.has(column)) missing.push(`${table}.${column}`);
  }
  return missing;
}

/**
 * opencode keeps sessions in SQLite, not a growing file, so each message row is uploaded as a
 * line and the position is a time cursor. The database is opened read-only; opencode may be
 * writing to it at the same moment.
 */
export async function opencodeAdapter(path = opencodeDb()): Promise<Adapter> {
  let db: Db | null = null;
  let problem: string | undefined;
  if (existsSync(path)) {
    try {
      db = await openDb(path);
      const missing = schemaProblems(db);
      if (missing.length > 0) {
        problem = 'schema_changed';
        db.close();
        db = null;
      }
    } catch {
      problem = 'db_locked';
      db = null;
    }
  }
  const cli = cliVersion('opencode');
  return {
    agent: 'opencode',
    probe(): Probe {
      let sessions = 0;
      if (db) sessions = Number(db.prepare('SELECT count(*) AS n FROM session_v2').get()?.n ?? 0);
      return {
        installed: cli.installed || existsSync(path),
        readable: db !== null,
        agentVersion: cli.version,
        sessions,
        problem: db ? undefined : (problem ?? (cli.installed ? 'no_sessions_dir' : undefined)),
      };
    },
    sources(): Source[] {
      if (!db) return [];
      return db
        .prepare('SELECT session_id AS id, max(time_updated) AS t FROM session_message GROUP BY session_id')
        .all()
        .map((r) => ({ id: String(r.id), stamp: String(r.t), modified: Number(r.t) }));
    },
    read(id, pos, maxBytes): Chunk | null {
      if (!db) return null;
      const rows = db
        .prepare(
          `SELECT id, session_id, type, seq, time_created, time_updated, data
           FROM session_message WHERE session_id = ? AND time_updated > ?
           ORDER BY time_updated, id LIMIT ${BATCH}`,
        )
        .all(id, pos);
      if (rows.length === 0) return null;
      const session = db
        .prepare('SELECT id, title, directory, version FROM session_v2 WHERE id = ?')
        .get(id);
      const out: string[] = [];
      if (session) out.push(JSON.stringify({ table: 'session_v2', row: session }));
      let bytes = 0;
      let cursor = pos;
      let taken = 0;
      for (const row of rows) {
        const line = prepareLine(
          JSON.stringify({ table: 'session_message', row: { ...row, data: parseData(row.data ?? null) } }),
        );
        if (taken > 0 && bytes + line.length > maxBytes) break;
        out.push(line);
        bytes += line.length;
        taken += 1;
        cursor = Number(row.time_updated);
      }
      const full = taken === BATCH || taken < rows.length;
      return { lines: out.join('\n') + '\n', pos: cursor, more: full };
    },
    watchPaths: () => (existsSync(path) ? [join(path, '..')] : []),
  };
}

function parseData(data: string | number | null): unknown {
  if (typeof data !== 'string') return data;
  try {
    return JSON.parse(data);
  } catch {
    return data;
  }
}
