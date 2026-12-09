import { allAdapters } from '../adapters/index.js';
import { ApiError, connect } from '../api.js';
import { healthOf } from '../health.js';
import { serviceState, type ServiceState } from '../service.js';
import { loadConfig, loadState, saveState } from '../state.js';
import { stateDir } from '../paths.js';
import { bold, dim, green, grey, red, yellow } from '../ui/term.js';
import { updateAvailable } from '../update.js';
import { VERSION } from '../version.js';
import { join } from 'node:path';
import { ago, has } from './shared.js';
import { nodeSupportsEnvProxy, proxyNamed } from '../proxy.js';

const STATE_WORDS: Record<ServiceState, string> = {
  running: 'running',
  stopped: 'stopped',
  'not-installed': 'not installed',
  unsupported: 'not available on this system',
};

/** How far a running pass has got, if one is going right now. */
function activeWork(state: ReturnType<typeof loadState>, now = Date.now()) {
  const work = state.working;
  return work && now - work.at < 120_000 && work.done < work.total ? work : undefined;
}

export async function doStatus(args: string[]): Promise<void> {
  const adapters = await allAdapters();
  const config = loadConfig();
  const state = loadState();
  const service = serviceState();
  const health = healthOf(adapters);
  const newer = await updateAvailable(state);
  saveState(state);
  const agents = adapters.map((adapter, i) => {
    const probe = adapter.probe();
    return {
      agent: adapter.agent,
      version: health[i]?.agent_version ?? null,
      installed: probe.installed,
      readable: probe.readable,
      sessions: probe.sessions,
      problem: probe.problem ?? null,
      enabled: !config?.disabledAgents?.includes(adapter.agent),
    };
  });
  const work = activeWork(state);

  if (has(args, 'json')) {
    console.log(
      JSON.stringify(
        {
          version: VERSION,
          paired: Boolean(config),
          name: config?.name ?? null,
          server: config?.server ?? null,
          service,
          paused: Boolean(config?.paused),
          agents,
          exclude: config?.exclude ?? [],
          lastSyncAt: state.lastSyncAt ?? null,
          lastError: state.lastError ?? null,
          working: work ? { done: work.done, total: work.total } : null,
          updateAvailable: newer ?? null,
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log(`\n  ${bold('sigterm')} sync  ${dim(VERSION)}\n`);
  if (!config) {
    console.log(`  ${yellow('○')} Not paired  ${grey('(run `npx @sigterm-hq/sync pair <code>`)')}\n`);
    return;
  }
  console.log(`  ${green('●')} Paired as ${bold(config.name)}`);
  const running = service === 'running';
  const stale = running && state.daemon && state.daemon.version !== VERSION ? state.daemon.version : undefined;
  const dot = config.paused ? yellow('●') : running ? green('●') : yellow('○');
  const word = config.paused ? `paused  ${grey('(sigterm-sync resume)')}` : STATE_WORDS[service];
  console.log(`  ${dot} Background sync ${word}`);
  if (stale) console.log(`  ${yellow('!')} The background sync is still on ${stale}; ${bold('sigterm-sync update')} switches it to ${VERSION}`);
  if (work) console.log(`  ${green('↑')} Syncing ${work.done} of ${work.total} sessions`);
  console.log('');
  for (const entry of agents) {
    const what = !entry.installed
      ? grey('not installed')
      : !entry.enabled
        ? grey('switched off')
        : entry.readable
          ? `${entry.sessions} session${entry.sessions === 1 ? '' : 's'}`
          : red(`cannot read (${entry.problem ?? 'unknown'})`);
    console.log(`  ${entry.agent.padEnd(10)} ${grey((entry.version ?? '').padEnd(9))} ${what}`);
  }
  console.log('');
  console.log(`  ${grey('Last sync')}  ${state.lastSyncAt ? ago(state.lastSyncAt) : 'never'}`);
  if (state.lastError) console.log(`  ${red('Last error')} ${state.lastError}`);
  if (config.exclude?.length) console.log(`  ${grey('Left out')}   ${config.exclude.join(', ')}`);
  if (newer) console.log(`\n  ${yellow('↑')} Version ${newer} is out: npm install -g @sigterm-hq/sync`);
  console.log(`\n  ${grey(`Log: ${join(stateDir(), 'sync.log')}   (sigterm-sync logs)`)}\n`);
}

type Mark = 'ok' | 'warn' | 'fail';
interface Check {
  mark: Mark;
  text: string;
  hint?: string;
}

const symbol = (mark: Mark) => (mark === 'ok' ? green('✓') : mark === 'warn' ? yellow('!') : red('✗'));

/** Check everything that has to be true for syncing to work, and say how to fix what is not. */
export async function doDoctor(): Promise<void> {
  const checks: Check[] = [];
  const add = (mark: Mark, text: string, hint?: string) => checks.push({ mark, text, hint });

  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
  add(
    major > 22 || (major === 22 && minor >= 5) ? 'ok' : 'fail',
    `Node ${process.versions.node}`,
    'Sigterm Sync needs Node 22.5 or newer.',
  );
  if (proxyNamed() && !nodeSupportsEnvProxy()) {
    add('warn', 'A proxy is set but this Node cannot use it', 'Update to Node 22.21 or newer to sync through a proxy.');
  }

  const config = loadConfig();
  if (!config) {
    add('fail', 'Not paired', 'Open Sigterm, Settings, Sync, and run `npx @sigterm-hq/sync pair <code>`.');
  } else {
    add('ok', `Paired as ${config.name}`);
    try {
      const started = Date.now();
      const response = await fetch(`${config.server}/ready`, { signal: AbortSignal.timeout(8000) });
      add(response.ok ? 'ok' : 'warn', `Server answers (${Date.now() - started} ms)`, response.ok ? undefined : `It said ${response.status}.`);
    } catch (error) {
      add('fail', 'Cannot reach the server', `${(error as Error).message}. Check your connection or proxy.`);
    }
    const adapters = await allAdapters();
    try {
      await connect(config.server, config.token).health(healthOf(adapters));
      add('ok', 'This computer is accepted by Sigterm');
    } catch (error) {
      if (error instanceof ApiError && error.revoked) {
        add('fail', 'Sigterm no longer knows this computer', 'It was removed in the app. Pair again with a new code.');
      } else {
        add('warn', 'Could not confirm the pairing', (error as Error).message);
      }
    }
    for (const adapter of adapters) {
      const probe = adapter.probe();
      if (!probe.installed) add('ok', `${adapter.agent}: not installed here`);
      else if (probe.readable) add('ok', `${adapter.agent}: ${probe.sessions} sessions readable`);
      else add('fail', `${adapter.agent}: cannot read its sessions (${probe.problem ?? 'unknown'})`, 'The agent may have changed its files; this was reported to Sigterm.');
    }
    const service = serviceState();
    if (config.paused) add('warn', 'Syncing is paused', 'Run `sigterm-sync resume`.');
    else if (service === 'running') {
      const on = loadState().daemon?.version;
      if (on && on !== VERSION) add('warn', `Background sync is still running ${on}, this is ${VERSION}`, 'Run `sigterm-sync update`.');
      else add('ok', 'Background sync is running');
    }
    else add('fail', `Background sync is ${STATE_WORDS[service]}`, 'Run `sigterm-sync install` to start it.');
  }
  const state = loadState();
  if (state.lastError) add('warn', `Last sync error: ${state.lastError}`);
  const newer = await updateAvailable(state);
  saveState(state);
  if (newer) add('warn', `Version ${newer} is out`, 'npm install -g @sigterm-hq/sync');

  console.log(`\n  ${bold('sigterm')} doctor  ${dim(VERSION)}\n`);
  for (const check of checks) {
    console.log(`  ${symbol(check.mark)} ${check.text}`);
    if (check.hint && check.mark !== 'ok') console.log(`      ${grey(check.hint)}`);
  }
  const failed = checks.filter((check) => check.mark === 'fail').length;
  console.log(`\n  ${failed ? red(`${failed} problem${failed === 1 ? '' : 's'} found.`) : green('Everything checks out.')}\n`);
  if (failed) process.exitCode = 1;
}
