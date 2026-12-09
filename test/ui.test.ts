import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch, type Output } from '../src/ui/launch.js';
import { anglesAt, heartbeatDegrees, renderLogo } from '../src/ui/logo.js';

test('the mark is a square of braille dots and has something in it', () => {
  const frame = renderLogo(0, 48);
  assert.equal(frame.length, 12);
  const text = frame.join('\n').replace(/\x1b\[[0-9;]*m/g, '');
  assert.match(text, /[⠁-⣿]/);
  // Nothing wider than 24 cells, so it fits a narrow terminal.
  for (const line of text.split('\n')) assert.ok([...line].length <= 24);
});

test('the mark turns: a moment later the frame is different', () => {
  assert.notEqual(renderLogo(0).join('\n'), renderLogo(900).join('\n'));
  // A frame is the same for the same moment.
  assert.equal(renderLogo(500).join('\n'), renderLogo(500).join('\n'));
});

test('the middle ring beats twice a second and rests, turning 30 degrees a cycle', () => {
  assert.equal(heartbeatDegrees(0), 0);
  assert.equal(heartbeatDegrees(700), 0);
  // The lub has landed by 820 ms, and the dub has not begun until 890.
  assert.ok(Math.abs(heartbeatDegrees(850) - 15) < 0.01);
  assert.ok(heartbeatDegrees(950) > 15 && heartbeatDegrees(950) < 30);
  assert.ok(Math.abs(heartbeatDegrees(1000) - 30) < 0.01);
  assert.ok(Math.abs(heartbeatDegrees(5000) - 150) < 0.01);
  const [outer, middle, inner] = anglesAt(4000);
  assert.equal(outer, 90);
  assert.equal(inner, 360);
  assert.ok(middle < 0);
});

test('off a terminal it is plain lines, in order, with no escape codes', async () => {
  const written: string[] = [];
  const out: Output = { write: (text) => void written.push(text), interactive: false };
  const order: string[] = [];
  await launch(
    {
      title: 'sync',
      steps: [
        { doing: 'a', done: 'A done', run: () => void order.push('a') },
        { doing: 'b', done: 'B done', run: async () => void order.push('b') },
      ],
      outro: ['all running'],
    },
    out,
  );
  assert.deepEqual(order, ['a', 'b']);
  assert.equal(written.join(''), 'A done\nB done\nall running\n');
});

test('a step that fails is rethrown and the later steps do not run', async () => {
  const out: Output = { write: () => undefined, interactive: false };
  let ran = false;
  await assert.rejects(
    launch(
      {
        title: 'sync',
        steps: [
          { doing: 'a', done: 'A', run: () => { throw new Error('nope'); } },
          { doing: 'b', done: 'B', run: () => void (ran = true) },
        ],
        outro: [],
      },
      out,
    ),
    /nope/,
  );
  assert.equal(ran, false);
});
