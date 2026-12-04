import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cliVersion } from './detect.js';
import { fileSource, findFiles } from './files.js';
import { readLines } from './jsonl.js';
import type { Adapter, Chunk, Probe, Source } from './types.js';

export function codexRoot(env = process.env): string {
  return join(env.CODEX_HOME?.trim() || join(homedir(), '.codex'), 'sessions');
}

export function codexAdapter(root = codexRoot()): Adapter {
  // sessions/YYYY/MM/DD/rollout-*.jsonl
  const files = () => findFiles(root, 4, (name) => name.startsWith('rollout-') && name.endsWith('.jsonl'));
  const pathOf = (id: string) => files().find((f) => f.endsWith(`${id}.jsonl`));
  return {
    agent: 'codex',
    probe(): Probe {
      const cli = cliVersion('codex');
      const readable = existsSync(root);
      return {
        installed: cli.installed || readable,
        readable,
        agentVersion: cli.version,
        sessions: readable ? files().length : 0,
        problem: cli.installed && !readable ? 'no_sessions_dir' : undefined,
      };
    },
    sources(): Source[] {
      return files()
        .map((f) => fileSource(f, (name) => name.replace(/\.jsonl$/, '')))
        .filter((s): s is Source => s !== null);
    },
    read(id, pos, maxBytes): Chunk | null {
      const path = pathOf(id);
      return path ? readLines(path, pos, maxBytes) : null;
    },
    watchPaths: () => (existsSync(root) ? [root] : []),
  };
}
