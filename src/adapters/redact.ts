/**
 * Take likely secrets out of a line before it leaves the computer.
 *
 * Sessions hold whatever was pasted or printed in them: keys, tokens, private keys. The patterns
 * below are the shapes that are unmistakable (a prefix no ordinary text has, or a PEM block), so a
 * match is nearly never anything else. Each is replaced inside the JSON string it sits in with a
 * marker that has no quotes or backslashes, so the line stays valid JSON.
 */

const MARK = '[redacted]';

/** `[prefix, pattern]`: the prefix is a cheap check run first, so most lines never see a regex. */
const PATTERNS: Array<[string, RegExp]> = [
  ['-----BEGIN', /-----BEGIN [A-Z ]*PRIVATE KEY-----[^"]*?-----END [A-Z ]*PRIVATE KEY-----/g],
  ['AKIA', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['gh', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g],
  ['github_pat_', /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g],
  ['xox', /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g],
  ['sk-', /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g],
  ['sk-', /\bsk-(?:proj-|or-v1-)?[A-Za-z0-9_-]{32,}\b/g],
  ['_live_', /\b[sr]k_live_[A-Za-z0-9]{20,}\b/g],
  ['AIza', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['npm_', /\bnpm_[A-Za-z0-9]{36}\b/g],
  ['sgs_', /\bsgs_[A-Za-z0-9_-]{20,}\b/g],
  ['eyJ', /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g],
  ['Bearer ', /\bBearer [A-Za-z0-9._~+/-]{24,}=*/g],
  [
    '://',
    // A password inside a connection string: scheme://user:password@host
    /\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@"\\]+:)[^\s@"\\]{3,}(@)/gi,
  ],
];

export function redact(line: string): string {
  let out = line;
  for (const [prefix, pattern] of PATTERNS) {
    if (!out.includes(prefix)) continue;
    out =
      prefix === '://'
        ? out.replace(pattern, `$1${MARK}$2`)
        : out.replace(pattern, prefix === 'Bearer ' ? `Bearer ${MARK}` : MARK);
  }
  return out;
}
