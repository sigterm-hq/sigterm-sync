import { spawnSync } from 'node:child_process';

type Env = Record<string, string | undefined>;

const KEYS = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'NO_PROXY', 'no_proxy'];

/** Whether a proxy is named in the environment. */
export const proxyNamed = (env: Env = process.env): boolean =>
  Boolean(env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy);

/** Node reads `NODE_USE_ENV_PROXY` from 22.21 (and from 24.0). Older versions send requests direct. */
export function nodeSupportsEnvProxy(version = process.versions.node): boolean {
  const [major = 0, minor = 0] = version.split('.').map((n) => Number.parseInt(n, 10) || 0);
  return major >= 24 || (major === 22 && minor >= 21);
}

/**
 * Make requests go through the company proxy, as people behind one expect.
 *
 * Node only reads the switch when it starts, so a process that finds a proxy named and the switch
 * off starts itself again with it on, and exits with the copy's own status. Returns `false` when
 * there is nothing to do (no proxy, already on, or a Node too old for it).
 */
export function restartForProxy(env: Env = process.env): boolean {
  if (!proxyNamed(env) || env.NODE_USE_ENV_PROXY || !nodeSupportsEnvProxy()) return false;
  const again = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
    stdio: 'inherit',
    env: { ...env, NODE_USE_ENV_PROXY: '1' },
  });
  process.exit(again.status ?? 1);
}

/** The proxy settings to carry into the background service, which does not inherit a shell's. */
export function proxyEnv(env: Env = process.env): Record<string, string> {
  if (!proxyNamed(env) || !nodeSupportsEnvProxy()) return {};
  const found: Record<string, string> = { NODE_USE_ENV_PROXY: '1' };
  for (const key of KEYS) {
    const value = env[key];
    if (value) found[key] = value;
  }
  return found;
}
