/**
 * Take likely secrets out of a line before it leaves the computer.
 *
 * Sessions hold whatever was pasted or printed in them: keys, tokens, private keys. The patterns
 * are the shapes that are unmistakable (a prefix no ordinary text has, a PEM block) plus secrets
 * assigned to a name that says so. A match is replaced inside the JSON string it sits in with a
 * marker that has no quotes or backslashes, so the line stays valid JSON.
 *
 * **Every pattern here is bounded.** A session can hold any text, including a megabyte of one
 * repeated token, and a pattern with an open-ended run scans the rest of the line from every place
 * it could start. Each quantifier below has a ceiling, and the private-key scan walks the line once,
 * so the cost grows with the length of the line, not with its square. The tests feed every pattern
 * its worst case.
 */

const MARK = '[redacted]';

/** `[prefix, pattern]`: the prefix is a cheap check run first, so most lines never see a regex. */
const PATTERNS: Array<[string, RegExp]> = [
  ['AKIA', /\bAKIA[0-9A-Z]{16}\b/g],
  ['ASIA', /\bASIA[0-9A-Z]{16}\b/g],
  ['gh', /\bgh[pousr]_[A-Za-z0-9]{30,100}\b/g],
  ['github_pat_', /\bgithub_pat_[A-Za-z0-9_]{40,120}\b/g],
  ['xox', /\bxox[abprs]-[A-Za-z0-9-]{10,120}\b/g],
  ['sk-ant-', /\bsk-ant-[A-Za-z0-9_-]{20,300}\b/g],
  ['sk-', /\bsk-(?:proj-|or-v1-)?[A-Za-z0-9_-]{32,300}\b/g],
  ['_live_', /\b[sr]k_live_[A-Za-z0-9]{20,100}\b/g],
  ['AIza', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['npm_', /\bnpm_[A-Za-z0-9]{36}\b/g],
  ['sgs_', /\bsgs_[A-Za-z0-9_-]{20,100}\b/g],
  ['glpat-', /\bglpat-[A-Za-z0-9_-]{20,100}\b/g],
  ['hf_', /\bhf_[A-Za-z0-9]{30,100}\b/g],
  ['SG.', /\bSG\.[A-Za-z0-9_-]{16,100}\.[A-Za-z0-9_-]{16,100}\b/g],
  ['shp', /\bshp(?:at|ca|pa|ss)_[a-f0-9]{32}\b/g],
  ['dop_v1_', /\bdop_v1_[a-f0-9]{64}\b/g],
  // A JWT: the header is short, so the first run is capped small and a long run of `eyJ` costs little.
  ['eyJ', /\beyJ[A-Za-z0-9_-]{8,200}\.eyJ[A-Za-z0-9_-]{8,2000}\.[A-Za-z0-9_-]{8,1000}\b/g],
  ['Bearer ', /\bBearer [A-Za-z0-9._~+/-]{24,2000}=*/g],
  ['Basic ', /\bBasic [A-Za-z0-9+/]{20,500}={0,2}/g],
  // A password inside a connection string: scheme://user:password@host
  ['://', /\b([a-z][a-z0-9+.-]{0,19}:\/\/[^\s:/@"\\]{1,200}:)[^\s@"\\]{3,200}(@)/gi],
];

/** Private key blocks start with one of these; the block runs to its END line, or the end of the string. */
const KEY_HEADERS = [/^-----BEGIN [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----/];

/**
 * Replace each private key block. One pass over the line: every search starts where the last one
 * ended, and a search that finds nothing is not repeated for the next block.
 */
function redactKeys(line: string): string {
  const START = '-----BEGIN ';
  let from = line.indexOf(START);
  if (from < 0) return line;
  let out = '';
  let pos = 0;
  let noEnd = false;
  let noQuote = false;
  while (from >= 0) {
    if (!KEY_HEADERS.some((header) => header.test(line.slice(from, from + 64)))) {
      from = line.indexOf(START, from + START.length);
      continue;
    }
    // The block ends at its END line, but never runs past the JSON string it sits in.
    const quote = noQuote ? -1 : line.indexOf('"', from);
    if (quote < 0) noQuote = true;
    const limit = quote < 0 ? line.length : quote;
    let stop = limit;
    const end = noEnd ? -1 : line.indexOf('-----END ', from);
    if (end < 0) noEnd = true;
    if (end >= 0 && end < limit) {
      const close = line.indexOf('-----', end + 9);
      stop = close >= 0 && close < limit ? close + 5 : limit;
    }
    out += line.slice(pos, from) + MARK;
    pos = stop;
    from = line.indexOf(START, Math.max(stop, from + START.length));
  }
  return out + line.slice(pos);
}

/**
 * A secret assigned to a name that says it is one: `API_KEY=...`, `"password": "..."`.
 *
 * Strict on purpose, because it reads code as well as configuration: the value must look like a
 * token (16 or more characters of a token's alphabet, with a digit within its first 256), so
 * `crypto.randomBytes(`, `process.env.X`, `$VAR`, `<your-key>` and plain words are left alone. A
 * dotted token is taken whole. The digit check is bounded, so a line of repeated keywords cannot
 * make it rescan the line from each of them.
 */
const NAMED =
  /((?:SECRET|TOKEN|PASSWORD|PASSWD|API[_-]?KEY|PRIVATE[_-]?KEY|ACCESS[_-]?KEY)[A-Za-z0-9_-]{0,40}\\?"?[ \t]*[=:][ \t]*\\?["']?)(?=[A-Za-z0-9_+/=-]{0,256}\d)([A-Za-z0-9_+/=-]{16,}(?:\.[A-Za-z0-9_+/=-]{1,2000}){0,8})/gi;

/** Past this a line is not looked at for named secrets: the specific patterns above still run. */
const NAMED_MAX_LINE = 1_000_000;

const PLACEHOLDER = /^(?:\d+$|0x[0-9a-f]+$|x{4,}|your[-_]|example|changeme|placeholder|redacted)/i;

export function redact(line: string): string {
  // The specific shapes first: they know where a token ends, and a named-secret match must not cut
  // one in half and leave the rest behind.
  let out = redactKeys(line);
  for (const [prefix, pattern] of PATTERNS) {
    if (!out.includes(prefix)) continue;
    out =
      prefix === '://'
        ? out.replace(pattern, `$1${MARK}$2`)
        : out.replace(pattern, prefix === 'Bearer ' ? `Bearer ${MARK}` : MARK);
  }
  if (out.length < NAMED_MAX_LINE && /secret|token|password|passwd|key/i.test(out)) {
    out = out.replace(NAMED, (whole, head: string, value: string) =>
      PLACEHOLDER.test(value) ? whole : `${head}${MARK}`,
    );
  }
  return out;
}
