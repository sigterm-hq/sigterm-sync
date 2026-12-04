import type { Adapter } from './adapters/types.js';
import { ApiError, type Api } from './api.js';
import type { Progress, State } from './state.js';

/** Upload size per request. The server accepts up to 4 MB; stay well under it. */
export const CHUNK_BYTES = 1_500_000;
const DAY = 86_400_000;

export interface Pass {
  uploaded: number;
  sessions: number;
  /** Conversations the server is not taking right now (an agent switched off). Left as they are. */
  paused: number;
  /** Conversations the server refused for a reason of its own (too large, unreadable). */
  refused: string[];
}

/**
 * One pass over every conversation of every agent: send whatever is new.
 *
 * A failure that is the network's or the server's stops the pass (the caller retries later); a
 * refusal of one conversation is noted and the pass carries on, so one bad file never blocks
 * the rest. A token the server no longer knows is thrown for the caller to act on.
 */
export async function syncOnce(
  adapters: Adapter[],
  api: Api,
  state: State,
  options: { backfillDays: number; now?: number },
): Promise<Pass> {
  const now = options.now ?? Date.now();
  const cutoff = now - options.backfillDays * DAY;
  const pass: Pass = { uploaded: 0, sessions: 0, paused: 0, refused: [] };
  for (const adapter of adapters) {
    for (const source of adapter.sources()) {
      const key = `${adapter.agent}:${source.id}`;
      const known = state.sessions[key];
      if (!known && source.modified < cutoff) continue;
      if (known?.stamp === source.stamp) continue;
      const progress: Progress = known ?? { pos: 0, streamOffset: 0 };
      try {
        const pushed = await push(adapter, source.id, progress, api);
        pass.uploaded += pushed.sent;
        if (pushed.paused) {
          // Not marked as seen: it is sent when the server takes this agent again.
          pass.paused += 1;
        } else {
          progress.stamp = source.stamp;
          pass.sessions += 1;
        }
      } catch (error) {
        if (error instanceof ApiError && !error.transient && !error.revoked) {
          pass.refused.push(`${key}: ${error.message}`);
          progress.stamp = source.stamp;
        } else {
          throw error;
        }
      } finally {
        state.sessions[key] = progress;
      }
    }
  }
  return pass;
}

/** Send one conversation until it is caught up, or the server says it is not taking it for now. */
async function push(
  adapter: Adapter,
  id: string,
  progress: Progress,
  api: Api,
): Promise<{ sent: number; paused: boolean }> {
  let sent = 0;
  let reset = false;
  let resyncs = 0;
  for (;;) {
    const chunk = adapter.read(id, progress.pos, CHUNK_BYTES);
    if (!chunk) return { sent, paused: false };
    if (chunk.reset) {
      progress.streamOffset = 0;
      reset = true;
    }
    if (chunk.lines === '') {
      progress.pos = chunk.pos;
      if (!chunk.more) return { sent, paused: false };
      continue;
    }
    const result = await api.upload({
      agent: adapter.agent,
      local_id: id,
      offset: progress.streamOffset,
      lines: chunk.lines,
      reset: reset || undefined,
    });
    if (result.paused) return { sent, paused: true };
    if (result.accepted) {
      progress.streamOffset = result.next_offset;
      progress.pos = chunk.pos;
      sent += Buffer.byteLength(chunk.lines);
      reset = false;
      if (!chunk.more) return { sent, paused: false };
      continue;
    }
    // The server holds something else than we think: start this conversation over, once.
    if (resyncs++ > 0) throw new ApiError(409, 'the server and this computer disagree about the upload');
    progress.pos = 0;
    progress.streamOffset = 0;
    reset = true;
  }
}
