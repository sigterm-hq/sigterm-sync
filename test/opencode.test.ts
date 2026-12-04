import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { opencodeAdapter } from '../src/adapters/opencode.js';

function database(extra = '') {
  const path = join(mkdtempSync(join(tmpdir(), 'oc-')), 'opencode.db');
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE session_v2 (id TEXT PRIMARY KEY, title TEXT, directory TEXT, version TEXT, time_updated INTEGER);
    CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER,
      time_created INTEGER, time_updated INTEGER, data TEXT ${extra});
  `);
  db.prepare('INSERT INTO session_v2 VALUES (?,?,?,?,?)').run('s1', 'Fix', '/w', '2.2.7', 10);
  const add = db.prepare('INSERT INTO session_message (id,session_id,type,seq,time_created,time_updated,data) VALUES (?,?,?,?,?,?,?)');
  add.run('m1', 's1', 'user', 1, 1, 100, JSON.stringify({ text: 'hi' }));
  add.run('m2', 's1', 'assistant', 2, 2, 200, JSON.stringify({ content: [] }));
  return { path, db };
}

test('rows become lines and the cursor moves past them', async () => {
  const { path } = database();
  const adapter = await opencodeAdapter(path);
  assert.deepEqual(adapter.sources().map((s) => s.id), ['s1']);
  const chunk = adapter.read('s1', 0, 100_000);
  const lines = chunk!.lines.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines[0].table, 'session_v2');
  assert.equal(lines[1].row.data.text, 'hi');
  assert.equal(chunk!.pos, 200);
  assert.equal(adapter.read('s1', 200, 100_000), null);
});

test('a changed message is sent again', async () => {
  const { path, db } = database();
  const adapter = await opencodeAdapter(path);
  db.prepare('UPDATE session_message SET time_updated = 300, data = ? WHERE id = ?').run('{"content":[1]}', 'm2');
  const chunk = adapter.read('s1', 200, 100_000);
  assert.equal(chunk!.lines.includes('"m2"'), true);
  assert.equal(chunk!.pos, 300);
});

test('a database whose tables changed is reported, not read', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'oc-')), 'opencode.db');
  const db = new DatabaseSync(path);
  db.exec('CREATE TABLE session_v2 (id TEXT); CREATE TABLE session_message (id TEXT);');
  db.close();
  const adapter = await opencodeAdapter(path);
  const probe = adapter.probe();
  assert.equal(probe.readable, false);
  assert.equal(probe.problem, 'schema_changed');
  assert.deepEqual(adapter.sources(), []);
});

test('no database at all is simply not installed', async () => {
  const adapter = await opencodeAdapter(join(tmpdir(), 'nope', 'opencode.db'));
  assert.equal(adapter.probe().readable, false);
  assert.deepEqual(adapter.sources(), []);
});
