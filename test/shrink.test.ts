import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BIG_LINE, KEEP_CHARS, shrinkLine } from '../src/adapters/shrink.js';

test('a short line is left exactly as it was', () => {
  const line = JSON.stringify({ type: 'user', text: 'hello' });
  assert.equal(shrinkLine(line), line);
});

test('long text deep inside a very long line is cut, and the rest is kept', () => {
  const huge = 'x'.repeat(BIG_LINE + 10);
  const line = JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', content: huge }], id: 'm1' } });
  const out = JSON.parse(shrinkLine(line));
  const text: string = out.message.content[0].content;
  assert.ok(text.startsWith('x'.repeat(KEEP_CHARS)));
  assert.match(text, /more characters left out/);
  assert.equal(out.type, 'user');
  assert.equal(out.message.id, 'm1');
  assert.ok(shrinkLine(line).length < 30_000);
});

test('a long line that is not JSON is returned untouched, for the server to count', () => {
  const junk = 'not json '.repeat(40_000);
  assert.equal(shrinkLine(junk), junk);
});

test('many medium strings are kept: only a single long one is cut', () => {
  const parts = Array.from({ length: 30 }, (_, i) => `${i}`.repeat(10_000));
  const line = JSON.stringify({ parts });
  assert.ok(line.length > BIG_LINE);
  assert.deepEqual(JSON.parse(shrinkLine(line)).parts, parts);
});
