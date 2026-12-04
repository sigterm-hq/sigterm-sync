import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Source } from './types.js';

/** Every file under `dir` (to `depth` levels) whose name passes `match`. */
export function findFiles(dir: string, depth: number, match: (name: string) => boolean): string[] {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  const walk = (current: string, left: number) => {
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        if (left > 0) walk(full, left - 1);
      } else if (entry.isFile() && match(entry.name)) {
        found.push(full);
      }
    }
  };
  walk(dir, depth);
  return found;
}

/** A file as a source: its id is the file name, its stamp changes with size or modification. */
export function fileSource(path: string, idOf: (name: string) => string): Source | null {
  try {
    const info = statSync(path);
    return {
      id: idOf(basename(path)),
      stamp: `${info.size}:${info.mtimeMs}`,
      modified: info.mtimeMs,
    };
  } catch {
    return null;
  }
}
