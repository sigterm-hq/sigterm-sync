import { execFileSync } from 'node:child_process';

/** The version an agent's own CLI reports, or undefined when it is not on the PATH. */
export function cliVersion(bin: string): { installed: boolean; version?: string } {
  try {
    const out = execFileSync(bin, ['--version'], {
      timeout: 4000,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const match = /\d+\.\d+\.\d+[\w.+-]*/.exec(out);
    return match ? { installed: true, version: match[0] } : { installed: true };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { installed: code !== 'ENOENT' };
  }
}
