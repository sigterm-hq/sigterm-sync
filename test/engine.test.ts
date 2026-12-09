import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Adapter, Chunk, Source } from '../src/adapters/types.js';
import { ApiError, type Api, type UploadBody } from '../src/api.js';
import { syncOnce } from '../src/engine.js';
import type { State } from '../src/state.js';

const DAY = 86_400_000;

/** One conversation whose text can be read from any position. */
function fake(id: string, text: string, modified = Date.now()): Adapter {
  return {
    agent: 'claude',
    probe: () => ({ installed: true, readable: true, sessions: 1 }),
    sources: (): Source[] => [{ id, stamp: String(text.length), modified }],
    read(_id, pos, max): Chunk | null {
      if (pos >= text.length) return null;
      const end = Math.min(text.length, pos + max);
      return { lines: text.slice(pos, end), pos: end, more: end < text.length };
    },
    watchPaths: () => [],
  };
}

/** A server that keeps what it is sent and insists on the right offset, like the real one. */
function server() {
  const held: Record<string, string> = {};
  const calls: UploadBody[] = [];
  const api: Api = {
    async upload(body) {
      calls.push(body);
      if (body.reset) held[body.local_id] = '';
      const have = held[body.local_id] ?? '';
      if (body.offset !== have.length) return { next_offset: have.length, accepted: false };
      held[body.local_id] = have + body.lines;
      return { next_offset: held[body.local_id]!.length, accepted: true };
    },
    async health() {},
  };
  return { api, held, calls };
}

const fresh = (): State => ({ sessions: {} });

test('a new conversation is uploaded whole, then nothing until it changes', async () => {
  const s = server();
  const state = fresh();
  const adapter = fake('a', 'one\ntwo\n');
  const first = await syncOnce([adapter], s.api, state, { backfillDays: 30 });
  assert.equal(s.held.a, 'one\ntwo\n');
  assert.equal(first.sessions, 1);
  const second = await syncOnce([adapter], s.api, state, { backfillDays: 30 });
  assert.equal(second.uploaded, 0);
  assert.equal(s.calls.length, 1);
});

test('only the new tail is sent when a conversation grows', async () => {
  const s = server();
  const state = fresh();
  await syncOnce([fake('a', 'one\n')], s.api, state, { backfillDays: 30 });
  await syncOnce([fake('a', 'one\ntwo\n')], s.api, state, { backfillDays: 30 });
  assert.equal(s.held.a, 'one\ntwo\n');
  assert.equal(s.calls[1]?.lines, 'two\n');
});

test('a server that holds something else makes us start that conversation over', async () => {
  const s = server();
  s.held.a = 'stale-and-wrong';
  const state = fresh();
  state.sessions['claude:a'] = { pos: 0, streamOffset: 0 };
  await syncOnce([fake('a', 'one\ntwo\n')], s.api, state, { backfillDays: 30 });
  assert.equal(s.held.a, 'one\ntwo\n');
  assert.equal(s.calls.at(-1)?.reset, true);
});

test('a conversation older than the backfill window is skipped until it was seen before', async () => {
  const s = server();
  const old = Date.now() - 40 * DAY;
  const state = fresh();
  await syncOnce([fake('a', 'x\n', old)], s.api, state, { backfillDays: 30 });
  assert.equal(s.calls.length, 0);
});

test('one refused conversation does not stop the others', async () => {
  const s = server();
  const refusing: Api = {
    health: s.api.health,
    upload: async (body) => {
      if (body.local_id === 'big') throw new ApiError(400, 'this session is too large to sync');
      return s.api.upload(body);
    },
  };
  const state = fresh();
  const pass = await syncOnce([fake('big', 'x\n'), fake('ok', 'y\n')], refusing, state, { backfillDays: 30 });
  assert.equal(s.held.ok, 'y\n');
  assert.equal(pass.refused.length, 1);
});

test('a network failure stops the pass so it is retried, and progress is kept', async () => {
  const down: Api = {
    health: async () => {},
    upload: async () => {
      throw new ApiError(0, 'cannot reach');
    },
  };
  const state = fresh();
  await assert.rejects(syncOnce([fake('a', 'x\n')], down, state, { backfillDays: 30 }), /cannot reach/);
  assert.equal(state.sessions['claude:a']?.stamp, undefined);
});

test('a revoked token is thrown to the caller', async () => {
  const revoked: Api = {
    health: async () => {},
    upload: async () => {
      throw new ApiError(401, 'no longer paired');
    },
  };
  await assert.rejects(
    syncOnce([fake('a', 'x\n')], revoked, fresh(), { backfillDays: 30 }),
    (error: ApiError) => error.revoked,
  );
});

test('an agent the server has paused is left as it is, and sent once it is taken again', async () => {
  let paused = true;
  const calls: UploadBody[] = [];
  const held: Record<string, string> = {};
  const api: Api = {
    health: async () => {},
    upload: async (body) => {
      calls.push(body);
      if (paused) return { next_offset: body.offset, accepted: false, paused: true };
      held[body.local_id] = (held[body.local_id] ?? '') + body.lines;
      return { next_offset: held[body.local_id]!.length, accepted: true };
    },
  };
  const state = fresh();
  const adapter = fake('a', 'one\n');
  const first = await syncOnce([adapter], api, state, { backfillDays: 30 });
  assert.equal(first.paused, 1);
  assert.equal(first.sessions, 0);
  assert.equal(state.sessions['claude:a']?.stamp, undefined);

  paused = false;
  const second = await syncOnce([adapter], api, state, { backfillDays: 30 });
  assert.equal(second.sessions, 1);
  assert.equal(held.a, 'one\n');
});

test('the newest conversations go first, across every agent', async () => {
  const s = server();
  const old = fake('old', 'a\n', Date.now() - 5 * DAY);
  const recent = fake('recent', 'b\n', Date.now() - 1000);
  const middle: Adapter = { ...fake('middle', 'c\n', Date.now() - DAY), agent: 'codex' };
  await syncOnce([old, middle, recent], s.api, fresh(), { backfillDays: 30 });
  assert.deepEqual(
    s.calls.map((call) => call.local_id),
    ['recent', 'middle', 'old'],
  );
});

test('only the last chunk of a send says it is the last', async () => {
  const s = server();
  const text = 'x'.repeat(4_000_000);
  await syncOnce([fake('big', text)], s.api, fresh(), { backfillDays: 30 });
  const flags = s.calls.map((call) => call.complete);
  assert.ok(flags.length >= 3);
  assert.deepEqual(flags.slice(0, -1).every((flag) => flag === false), true);
  assert.equal(flags[flags.length - 1], true);
});

test('progress is saved after every chunk, so a pass cut short resumes where it was', async () => {
  const s = server();
  const state = fresh();
  const saved: number[] = [];
  const cut: Api = {
    ...s.api,
    async upload(body) {
      // The third chunk never gets through, as when the process is killed.
      if (s.calls.length === 2) throw new Error('killed');
      return s.api.upload(body);
    },
  };
  const text = 'y'.repeat(4_000_000);
  await assert.rejects(
    syncOnce([fake('big', text)], cut, state, {
      backfillDays: 30,
      persist: () => saved.push(state.sessions['claude:big']?.streamOffset ?? -1),
    }),
  );
  // Two chunks went through and were each saved, with the offset the server now holds.
  assert.equal(saved.length, 2);
  assert.equal(saved[1], s.held.big?.length);
  // The next pass continues from there instead of starting over.
  await syncOnce([fake('big', text)], s.api, state, { backfillDays: 30 });
  assert.equal(s.held.big, text);
  assert.equal(s.calls.filter((call) => call.offset === 0).length, 1);
});
