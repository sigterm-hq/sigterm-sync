import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { prepareLine } from './prepare.js';
import type { Chunk } from './types.js';

/** A line this long is dropped rather than held in memory. */
const MAX_LINE = 16 * 1024 * 1024;

/**
 * Whole lines of a growing file from a byte offset, at most about `maxBytes` of them.
 * A last line with no newline yet is left for next time: the agent is still writing it.
 * `drop` removes lines before they are sent (bulk lines the server ignores anyway).
 */
export function readLines(
  path: string,
  pos: number,
  maxBytes: number,
  drop?: (line: string) => boolean,
): Chunk | null {
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    let reset = false;
    if (pos > size) {
      pos = 0;
      reset = true;
    }
    if (pos === size) return reset ? { lines: '', pos: 0, more: false, reset } : null;

    let buf = Buffer.alloc(0);
    let at = pos;
    while (at < size && (buf.length < maxBytes || buf.lastIndexOf(10) < 0)) {
      if (buf.length >= MAX_LINE && buf.lastIndexOf(10) < 0) {
        // One line larger than we will hold: skip past it.
        return { lines: '', pos: at, more: at < size, reset };
      }
      const block = Buffer.alloc(Math.min(1024 * 1024, size - at));
      const n = readSync(fd, block, 0, block.length, at);
      if (n <= 0) break;
      buf = Buffer.concat([buf, block.subarray(0, n)]);
      at += n;
    }
    const end = buf.lastIndexOf(10);
    if (end < 0) return reset ? { lines: '', pos, more: false, reset } : null;

    const text = buf.subarray(0, end + 1).toString('utf8');
    const kept = text
      .split('\n')
      .filter((line) => line !== '' && !(drop?.(line) ?? false))
      .map((line) => prepareLine(line) + '\n')
      .join('');
    const next = pos + end + 1;
    return { lines: kept, pos: next, more: next < size, reset };
  } finally {
    closeSync(fd);
  }
}
