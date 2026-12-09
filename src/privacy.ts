import { createHash } from 'node:crypto';

/**
 * The folder a conversation belongs to, read from its first lines: Claude Code and Codex write a
 * `cwd`, opencode a `directory`. `undefined` when the text does not say.
 */
export function cwdOf(text: string): string | undefined {
  const head = text.slice(0, 40_000);
  const match = /"(?:cwd|directory)"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(head);
  if (!match?.[1]) return undefined;
  try {
    const value = JSON.parse(match[1]) as unknown;
    return typeof value === 'string' && value ? value : undefined;
  } catch {
    return undefined;
  }
}

const tidy = (path: string): string => {
  const slashes = path.replaceAll('\\', '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? slashes.toLowerCase() : slashes;
};

/** Whether `cwd` is one of the excluded folders or inside one. */
export function isExcluded(cwd: string | undefined, excluded: string[] | undefined): boolean {
  if (!cwd || !excluded?.length) return false;
  const here = tidy(cwd);
  return excluded.some((folder) => {
    const root = tidy(folder);
    return root !== '' && (here === root || here.startsWith(`${root}/`));
  });
}

/** A short stamp of the exclusion list, so a change to it re-opens what was skipped. */
export const excludeStamp = (excluded: string[] | undefined): string =>
  createHash('sha1').update(JSON.stringify([...(excluded ?? [])].sort())).digest('hex').slice(0, 12);
