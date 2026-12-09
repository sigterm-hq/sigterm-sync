import { createInterface } from 'node:readline/promises';
import { loadConfig, type Config } from '../state.js';

export const flag = (args: string[], name: string): string | undefined => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
};

export const has = (args: string[], name: string): boolean => args.includes(`--${name}`);

/** The pairing, or a clear exit when there is none. */
export function need(): Config {
  const config = loadConfig();
  if (!config) {
    console.error('Not paired yet. Open Sigterm, go to Settings, Sync, and run `npx @sigterm-hq/sync pair <code>`.');
    process.exit(1);
  }
  return config;
}

/** A yes/no question, yes by default. Anything but an explicit no counts as yes. */
export async function confirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`${question} [Y/n] `)).trim().toLowerCase();
    return !(answer === 'n' || answer === 'no');
  } finally {
    rl.close();
  }
}

export const ago = (at: number, now = Date.now()): string => {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} h ago`;
  return `${Math.round(seconds / 86_400)} d ago`;
};
