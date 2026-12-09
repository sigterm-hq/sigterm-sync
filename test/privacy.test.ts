import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cwdOf, excludeStamp, isExcluded } from '../src/privacy.js';

test('the folder is read from the first lines of each agent', () => {
  assert.equal(cwdOf('{"type":"user","cwd":"/Users/a/proj","x":1}\n'), '/Users/a/proj');
  assert.equal(cwdOf('{"type":"session_meta","payload":{"cwd":"/work/x"}}'), '/work/x');
  assert.equal(cwdOf('{"table":"session_v2","row":{"directory":"/home/me/app"}}'), '/home/me/app');
  assert.equal(cwdOf('{"cwd":"C:\\\\Users\\\\me\\\\proj"}'), 'C:\\Users\\me\\proj');
  assert.equal(cwdOf('{"type":"user"}\n'), undefined);
});

test('a folder is excluded with everything inside it, and no look-alike', () => {
  const left = ['/Users/a/secret'];
  assert.equal(isExcluded('/Users/a/secret', left), true);
  assert.equal(isExcluded('/Users/a/secret/deep/er', left), true);
  assert.equal(isExcluded('/Users/a/secrets', left), false);
  assert.equal(isExcluded('/Users/a/other', left), false);
  assert.equal(isExcluded(undefined, left), false);
  assert.equal(isExcluded('/Users/a/secret', []), false);
  assert.equal(isExcluded('/Users/a/secret/', ['/Users/a/secret/']), true);
});

test('the exclusion stamp changes with the list, not with its order', () => {
  assert.equal(excludeStamp(['/a', '/b']), excludeStamp(['/b', '/a']));
  assert.notEqual(excludeStamp(['/a']), excludeStamp(['/a', '/b']));
  assert.equal(excludeStamp(undefined), excludeStamp([]));
});
