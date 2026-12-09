import type { Adapter } from './adapters/types.js';
import { ApiError, type Api } from './api.js';
import { cwdOf, excludeStamp, isExcluded } from './privacy.js';
import type { Progress, State, Working } from './state.js';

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
  options: {
    backfillDays: number;
    now?: number;
    persist?: () => void;
    /** Folders never sent, and agents switched off. */
    exclude?: string[];
    disabledAgents?: string[];
    /** Called as conversations finish, for a progress line. */
    onProgress?: (working: Working) => void;
  },
): Promise<Pass> {
  const now = options.now ?? Date.now();
  const cutoff = now - options.backfillDays * DAY;
  const pass: Pass = { uploaded: 0, sessions: 0, paused: 0, refused: [] };
  // Newest first, across every agent: what the person was just doing is on their phone first, and
  // a long backlog of one agent does not keep the others waiting behind it.
  // A change to the exclusions re-opens what was left out under the old ones.
  const stamp = excludeStamp(options.exclude);
  if (state.excludeStamp !== stamp) {
    for (const progress of Object.values(state.sessions)) delete progress.skipped;
    state.excludeStamp = stamp;
  }
  const work = adapters
    .filter((adapter) => !options.disabledAgents?.includes(adapter.agent))
    .flatMap((adapter) => adapter.sources().map((source) => ({ adapter, source })))
    .filter(({ adapter, source }) => {
      const known = state.sessions[`${adapter.agent}:${source.id}`];
      if (known?.skipped) return false;
      if (isExcluded(known?.cwd, options.exclude)) return false;
      if (!known && source.modified < cutoff) return false;
      return known?.stamp !== source.stamp;
    })
    .sort((a, b) => b.source.modified - a.source.modified);
  const working: Working = { done: 0, total: work.length, bytes: 0, at: now };
  options.onProgress?.({ ...working });
  for (const { adapter, source } of work) {
    const key = `${adapter.agent}:${source.id}`;
    const known = state.sessions[key];
    const progress: Progress = known ?? { pos: 0, streamOffset: 0 };
    // Recorded before the first chunk goes, so progress that is saved along the way (below) has a
    // place to live: a pass that is cut short resumes where it was, not from the top.
    state.sessions[key] = progress;
    try {
      const pushed = await push(adapter, source.id, progress, api, options.persist, options.exclude);
      pass.uploaded += pushed.sent;
      working.bytes += pushed.sent;
      if (pushed.excluded) {
        progress.skipped = true;
      } else if (pushed.paused) {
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
      working.done += 1;
      working.at = Date.now();
      options.onProgress?.({ ...working });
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
  persist?: () => void,
  exclude?: string[],
): Promise<{ sent: number; paused: boolean; excluded?: boolean }> {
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
    // The first lines say which folder this is: one that was excluded is never sent.
    if (progress.cwd === undefined && progress.pos === 0 && chunk.lines !== '') {
      progress.cwd = cwdOf(chunk.lines);
      if (isExcluded(progress.cwd, exclude)) return { sent, paused: false, excluded: true };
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
      // The last chunk of this send: the server rebuilds the transcript once, not on every chunk.
      complete: !chunk.more,
    });
    if (result.paused) return { sent, paused: true };
    // The reply to an earlier try of this very chunk was lost: the server already holds it, and
    // says it is at the end of it. Taking that as "accepted" saves starting the conversation over.
    const bytes = Buffer.byteLength(chunk.lines);
    const alreadyThere = !result.accepted && !reset && result.next_offset === progress.streamOffset + bytes;
    if (result.accepted || alreadyThere) {
      progress.streamOffset = result.next_offset;
      progress.pos = chunk.pos;
      sent += Buffer.byteLength(chunk.lines);
      reset = false;
      persist?.();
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
