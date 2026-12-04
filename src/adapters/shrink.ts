/** A line longer than this is looked at for text worth cutting. Most lines are far shorter. */
export const BIG_LINE = 200_000;
/** What is left of one long piece of text: the start of a file read or a command's output is the useful part. */
export const KEEP_CHARS = 20_000;

function cut(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.length > KEEP_CHARS
      ? `${value.slice(0, KEEP_CHARS)}\n[${value.length - KEEP_CHARS} more characters left out when syncing]`
      : value;
  }
  if (Array.isArray(value)) return value.map(cut);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, cut(inner)]));
  }
  return value;
}

/**
 * Cut the long text out of a very long JSON line (a tool result that read a whole file, say) so a
 * session does not weigh megabytes of output nobody will scroll through. It knows nothing about
 * any agent's format: every long string, wherever it sits, is shortened. A line that is not JSON,
 * or is not long, is returned as it was.
 */
export function shrinkLine(line: string): string {
  if (line.length <= BIG_LINE) return line;
  try {
    return JSON.stringify(cut(JSON.parse(line)));
  } catch {
    return line;
  }
}
