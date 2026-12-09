import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ApiError, withRetries } from '../src/api.js';
import { installKind, installedVersion, replacedOnDisk } from '../src/selfupdate.js';

const quick = async () => undefined;

test('a newer version on disk is believed only once it holds still', async () => {
  const seen: string[] = ['0.1.5', '0.1.5'];
  assert.equal(await replacedOnDisk('0.1.4', () => seen.shift(), quick), '0.1.5');
  // Still being written: the number moved between looks.
  const moving: string[] = ['0.1.5', '0.1.6'];
  assert.equal(await replacedOnDisk('0.1.4', () => moving.shift(), quick), undefined);
});

test('the same, an older or an unreadable version never restarts anything', async () => {
  assert.equal(await replacedOnDisk('0.1.4', () => '0.1.4', quick), undefined);
  assert.equal(await replacedOnDisk('0.1.4', () => '0.1.3', quick), undefined);
  assert.equal(await replacedOnDisk('0.1.4', () => undefined, quick), undefined);
});

test('the installed version is read from the package next to the code', () => {
  const root = mkdtempSync(join(tmpdir(), 'pkg-'));
  mkdirSync(join(root, 'dist', 'src'), { recursive: true });
  writeFileSync(join(root, 'package.json'), JSON.stringify({ version: '9.8.7' }));
  assert.equal(installedVersion(join(root, 'dist', 'src')), '9.8.7');
  assert.equal(installedVersion(join(mkdtempSync(join(tmpdir(), 'empty-')), 'a', 'b')), undefined);
});

test('where a copy lives says how it was installed', () => {
  assert.equal(installKind('/Users/a/.npm/_npx/abc123/node_modules/@sigterm-hq/sync/dist/src', '/usr/local/lib/node_modules'), 'npx');
  assert.equal(installKind('/usr/local/lib/node_modules/@sigterm-hq/sync/dist/src', '/usr/local/lib/node_modules'), 'global');
  assert.equal(installKind('/Users/a/code/sigterm-sync/dist/src', '/usr/local/lib/node_modules'), 'local');
  assert.equal(installKind('/Users/a/code/sigterm-sync/dist/src', undefined), 'local');
});

test('a network hiccup is retried after a wait, an answer from the server is not', async () => {
  let tries = 0;
  const waits: number[] = [];
  const out = await withRetries(
    async () => {
      tries += 1;
      if (tries < 3) throw new ApiError(0, 'cannot reach');
      return 'ok';
    },
    async (ms) => void waits.push(ms),
  );
  assert.equal(out, 'ok');
  assert.deepEqual(waits, [1000, 4000]);
  let calls = 0;
  await assert.rejects(
    withRetries(async () => {
      calls += 1;
      throw new ApiError(400, 'bad');
    }, quick),
  );
  assert.equal(calls, 1);
  calls = 0;
  await assert.rejects(
    withRetries(async () => {
      calls += 1;
      throw new ApiError(0, 'down');
    }, quick),
  );
  assert.equal(calls, 3);
});
