import { gzipSync } from 'node:zlib';
import { checkServer, plain } from './security.js';
import { VERSION } from './version.js';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
  /** The token was refused: this computer is no longer paired. */
  get revoked() {
    return this.status === 401;
  }
  /** Worth trying again later: a network failure or a server fault. */
  get transient() {
    return this.status === 0 || this.status >= 500 || this.status === 429;
  }
}

export interface UploadBody {
  agent: string;
  local_id: string;
  offset: number;
  lines: string;
  reset?: boolean;
  /** The last chunk of this send. */
  complete?: boolean;
}
export interface UploadResult {
  next_offset: number;
  accepted: boolean;
  /** Uploads of this agent are switched off for now; leave the session as it is and ask again later. */
  paused?: boolean;
}
export interface AdapterHealth {
  agent: string;
  installed: boolean;
  agent_version?: string;
  readable: boolean;
  problem?: string;
}

export interface Api {
  upload(body: UploadBody): Promise<UploadResult>;
  health(adapters: AdapterHealth[]): Promise<void>;
}

const call = async <T>(server: string, path: string, method: string, token: string | null, body?: unknown): Promise<T> => {
  // The token is in every request: never over plain http, and never to an address with credentials.
  const refusal = checkServer(server);
  if (refusal) throw new ApiError(0, refusal);
  let response: Response;
  try {
    // Session text is repetitive and uplinks are slow: a big body goes gzipped (about 5x smaller).
    const json = body === undefined ? undefined : JSON.stringify(body);
    const packed = json !== undefined && json.length > 1024 ? gzipSync(json) : undefined;
    response = await fetch(`${server}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        'user-agent': `sigterm-sync/${VERSION}`,
        ...(packed ? { 'content-encoding': 'gzip' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: packed ?? json,
      signal: AbortSignal.timeout(120_000),
    });
  } catch (error) {
    throw new ApiError(0, `cannot reach ${plain(server, 120)}: ${plain((error as Error).message)}`);
  }
  const text = await response.text();
  if (!response.ok) throw new ApiError(response.status, plain(text) || plain(response.statusText));
  return (text ? JSON.parse(text) : undefined) as T;
};

const RETRY_WAITS_MS = [1_000, 4_000];

/** Try again after a short wait when the network or the server hiccups; anything else is final. */
export async function withRetries<T>(attempt: () => Promise<T>, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<T> {
  for (let tries = 0; ; tries += 1) {
    try {
      return await attempt();
    } catch (error) {
      const pause = RETRY_WAITS_MS[tries];
      if (pause === undefined || !(error instanceof ApiError) || !error.transient) throw error;
      await wait(pause);
    }
  }
}

export const connect = (server: string, token: string): Api => ({
  upload: (body) => withRetries(() => call(server, '/building/sync/upload', 'PUT', token, body)),
  health: (adapters) =>
    call(server, '/building/sync/health', 'POST', token, { cli_version: VERSION, adapters }),
});

export const pair = (server: string, code: string, name: string, os: string) =>
  call<{ token: string; machine_id: string }>(server, '/building/sync/pair', 'POST', null, {
    code,
    name,
    os,
    cli_version: VERSION,
  });
