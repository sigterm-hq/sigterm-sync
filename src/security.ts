import { DEFAULT_SERVER } from './version.js';

/** Make text that came from outside safe to print: no escape sequences, no control characters. */
export function plain(text: string, max = 300): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').trim().slice(0, max);
}

/** A version string that is only digits and dots, or nothing. */
export const cleanVersion = (value: unknown): string | undefined =>
  typeof value === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(value) ? value : undefined;

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Why a server address cannot be used, or `undefined` when it can. The token travels in every
 * request, so it only ever goes over https; plain http is for a server on this same computer.
 */
export function checkServer(address: string): string | undefined {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return `"${plain(address, 80)}" is not a web address.`;
  }
  if (url.username || url.password) return 'The server address must not contain a user name or password.';
  if (url.protocol === 'https:') return undefined;
  if (url.protocol === 'http:' && LOOPBACK.has(url.hostname)) return undefined;
  return 'The server must be an https:// address (http:// is only allowed for this computer).';
}

/** Whether the address is Sigterm's own server. */
export function isOwnServer(address: string): boolean {
  try {
    return new URL(address).origin === new URL(DEFAULT_SERVER).origin;
  } catch {
    return false;
  }
}

/** A value that is safe to put inside a service file: no line breaks or other control characters. */
// eslint-disable-next-line no-control-regex
export const isPlainValue = (value: string): boolean => !/[\u0000-\u001f\u007f]/.test(value);

/** A path made safe for systemd's `ExecStart`: `%` is a specifier and `$` an expansion there. */
export const systemdPath = (path: string): string => path.replaceAll('%', '%%').replaceAll('$', '$$$$');

/** A path inside a PowerShell single-quoted string: a quote is doubled. */
export const powershellPath = (path: string): string => path.replaceAll("'", "''");
