export const AGENTS = ['claude', 'codex', 'opencode'] as const;
export type Agent = (typeof AGENTS)[number];

/** One conversation an agent has on this computer. */
export interface Source {
  id: string;
  /** Changes whenever the conversation may have new content. */
  stamp: string;
  /** Last change, in ms: a conversation never synced before is skipped if it is older than the backfill window. */
  modified: number;
}

/** What `read` returns: text to upload, and where to continue from. */
export interface Chunk {
  /** Whole lines, each ending in a newline. */
  lines: string;
  /** The position after these lines. A byte offset for files, a time cursor for opencode. */
  pos: number;
  /** More content is waiting past this chunk. */
  more: boolean;
  /** The saved position was past the end: the source was rewritten, start the upload over. */
  reset?: boolean;
}

export interface Probe {
  installed: boolean;
  /** Its data was found and could be read. */
  readable: boolean;
  agentVersion?: string;
  /** A short word for what is wrong: no_sessions_dir, schema_changed, db_locked. */
  problem?: string;
  sessions: number;
}

export interface Adapter {
  agent: Agent;
  probe(): Probe;
  sources(): Source[];
  read(id: string, pos: number, maxBytes: number): Chunk | null;
  /** Folders worth watching for changes. */
  watchPaths(): string[];
}
