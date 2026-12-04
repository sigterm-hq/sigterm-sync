import { claudeAdapter } from './claude.js';
import { codexAdapter } from './codex.js';
import { opencodeAdapter } from './opencode.js';
import type { Adapter } from './types.js';

export type { Adapter } from './types.js';

/** Every agent this version knows how to read. A new agent is one more line here. */
export async function allAdapters(): Promise<Adapter[]> {
  return [claudeAdapter(), codexAdapter(), await opencodeAdapter()];
}
