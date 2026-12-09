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
  ['glpat-', /\bglpat-[A-Za-z0-9_-]{20,}\b/g],
  ['hf_', /\bhf_[A-Za-z0-9]{30,}\b/g],
  ['SG.', /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g],
  ['shp', /\bshp(?:at|ca|pa|ss)_[a-f0-9]{32}\b/g],
  ['dop_v1_', /\bdop_v1_[a-f0-9]{64}\b/g],
  ['-----BEGIN PGP', /-----BEGIN PGP PRIVATE KEY BLOCK-----[^"]*?-----END PGP PRIVATE KEY BLOCK-----/g],
  ['Basic ', /\bBasic [A-Za-z0-9+/]{20,}={0,2}/g],
  ['eyJ', /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g],
  ['Bearer ', /\bBearer [A-Za-z0-9._~+/-]{24,}=*/g],
  [
    '://',
    // A password inside a connection string: scheme://user:password@host
    /\b([a-z][a-z0-9+.-]{0,19}:\/\/[^\s:/@"\\]{1,200}:)[^\s@"\\]{3,200}(@)/gi,
  ],
];

/**
 * A secret assigned to a name that says it is one: `API_KEY=...`, `"password": "..."`.
 *
 * Strict on purpose, because it reads code as well as configuration: the value must look like a
 * token (16 or more characters of a token's alphabet, with a digit in it), so `crypto.randomBytes(`,
 * `process.env.X`, `$VAR`, `<your-key>` and plain words are left alone. The pattern has no
 * unbounded run in front of its keyword and a short, bounded tail after it, so a line that is one
 * enormous blob cannot make it slow.
 */
const NAMED =
  /((?:SECRET|TOKEN|PASSWORD|PASSWD|API[_-]?KEY|PRIVATE[_-]?KEY|ACCESS[_-]?KEY)[A-Za-z0-9_-]{0,40}\\?"?[ \t]*[=:][ \t]*\\?["']?)(?=[A-Za-z0-9_+/=-]*\d)([A-Za-z0-9_+/=-]{16,})/gi;

/** Past this a line is not looked at for named secrets: the specific patterns above still run. */
const NAMED_MAX_LINE = 1_000_000;

export function redact(line: string): string {
  let out = line;
  if (out.length < NAMED_MAX_LINE && /secret|token|password|passwd|key/i.test(out)) {
    out = out.replace(NAMED, (whole, head: string, value: string) =>
      /^(?:\d+$|0x[0-9a-f]+$|x{4,}|your[-_]|example|changeme|placeholder|redacted)/i.test(value) ? whole : `${head}${MARK}`,
    );
  }
  for (const [prefix, pattern] of PATTERNS) {
    if (!out.includes(prefix)) continue;
    out =
      prefix === '://'
        ? out.replace(pattern, `$1${MARK}$2`)
        : out.replace(pattern, prefix === 'Bearer ' ? `Bearer ${MARK}` : MARK);
  }
  return out;
}