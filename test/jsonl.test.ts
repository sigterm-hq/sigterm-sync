import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { isBulk } from '../src/adapters/claude.js';
import { readLines } from '../src/adapters/jsonl.js';

const file = () => join(mkdtempSync(join(tmpdir(), 'ss-')), 'a.jsonl');

test('only whole lines are sent; a half-written last line waits', () => {
  const path = file();
  writeFileSync(path, '{"a":1}\n{"b":2');
  const first = readLines(path, 0, 1000);
  assert.equal(first?.lines, '{"a":1}\n');
  assert.equal(first?.pos, 8);
  assert.equal(readLines(path, 8, 1000), null);
  appendFileSync(path, '}\n');
  const second = readLines(path, 8, 1000);
  assert.equal(second?.lines, '{"b":2}\n');
  assert.equal(second?.more, false);
});

test('a file that shrank is read again from the top and says so', () => {
  const path = file();
  writeFileSync(path, '{"a":1}\n');
  const chunk = readLines(path, 500, 1000);
  assert.equal(chunk?.reset, true);
  assert.equal(readLines(path, 0, 1000)?.lines, '{"a":1}\n');
});

test('a big file comes in pieces that join back to the whole', () => {
  const path = file();
  const lines = Array.from({ length: 50 }, (_, i) => JSON.stringify({ i, pad: 'x'.repeat(100) }) + '\n');
  writeFileSync(path, lines.join(''));
  let pos = 0;
  let text = '';
  for (;;) {
    const chunk = readLines(path, pos, 700);
    if (!chunk) break;
    text += chunk.lines;
    pos = chunk.pos;
    if (!chunk.more) break;
  }
  assert.equal(text, lines.join(''));
});

test('bulk lines are dropped before upload and the offset still counts them', () => {
  const path = file();
  const bulk = JSON.stringify({ type: 'api-request-blob', pad: 'y'.repeat(50) });
  const real = JSON.stringify({ type: 'user', message: { content: 'hi' } });
  writeFileSync(path, `${bulk}\n${real}\n`);
  const chunk = readLines(path, 0, 10_000, isBulk);
  assert.equal(chunk?.lines, `${real}\n`);
  assert.equal(chunk?.pos, bulk.length + real.length + 2);
});

test('a line that merely mentions a bulk kind is kept', () => {
  const line = JSON.stringify({ type: 'user', message: { content: 'a "type":"api-request" example' } });
  assert.equal(isBulk(line), false);
});
