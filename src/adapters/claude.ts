import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cliVersion } from './detect.js';
import { fileSource, findFiles } from './files.js';
import { readLines } from './jsonl.js';
import type { Adapter, Chunk, Probe, Source } from './types.js';

const BULK_TYPES = new Set(['api-request', 'api-request-blob', 'api-request-shape', 'attachment']);

/** Line kinds that are most of a Claude file's bytes and carry no conversation. */
export function isBulk(line: string): boolean {
  // A cheap look first: only a line that names one of these kinds is parsed.
  if (!line.includes('"type":"api-request') && !line.includes('"type":"attachment"')) return false;
  try {
    return BULK_TYPES.has((JSON.parse(line) as { type?: string }).type ?? '');
  } catch {
    return false;
  }
}

export function claudeRoot(env = process.env): string {
  return join(env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), '.claude'), 'projects');
}

export function claudeAdapter(root = claudeRoot()): Adapter {
  const files = () => findFiles(root, 1, (name) => name.endsWith('.jsonl'));
  const pathOf = (id: string) => files().find((f) => f.endsWith(`/${id}.jsonl`) || f.endsWith(`\\${id}.jsonl`));
  return {
    agent: 'claude',
    probe(): Probe {
      const cli = cliVersion('claude');
      const readable = existsSync(root);
      const sessions = readable ? files().length : 0;
      return {
        installed: cli.installed || readable,
        readable,
        agentVersion: cli.version,
        sessions,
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
      return path ? readLines(path, pos, maxBytes, isBulk) : null;
    },
    watchPaths: () => (existsSync(root) ? [root] : []),
  };
}
