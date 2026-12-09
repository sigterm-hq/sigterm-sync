import { allAdapters } from '../adapters/index.js';
import { connect } from '../api.js';
import { run } from '../daemon.js';
import { syncOnce } from '../engine.js';
import { loadState, saveState } from '../state.js';
import { bold, clearLine, green, grey, yellow } from '../ui/term.js';
import { need } from './shared.js';

const megabytes = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;

/** One pass in the foreground, with a live line while it runs. */
export async function doSync(): Promise<void> {
  const config = need();
  if (config.paused) {
    console.log(`${yellow('❚❚')} Paused. ${grey('Run')} ${bold('sigterm-sync resume')} ${grey('first.')}`);
    return;
  }
  const state = loadState();
  const live = process.stdout.isTTY === true;
  const pass = await syncOnce(await allAdapters(), connect(config.server, config.token), state, {
    backfillDays: config.backfillDays,
    persist: () => saveState(state),
    exclude: config.exclude,
    disabledAgents: config.disabledAgents,
    onProgress: (work) => {
      if (live && work.total > 0) {
        process.stdout.write(`\r${clearLine}  ${green('↑')} Syncing ${work.done} of ${work.total} sessions  ${grey(megabytes(work.bytes))}`);
      }
    },
  });
  state.lastSyncAt = Date.now();
  state.lastError = undefined;
  state.working = undefined;
  saveState(state);
  if (live) process.stdout.write(`\r${clearLine}`);
  console.log(`${green('✓')} Synced ${pass.sessions} session${pass.sessions === 1 ? '' : 's'} ${grey(`(${megabytes(pass.uploaded)} sent)`)}`);
  if (pass.paused > 0) console.log(`  ${grey(`${pass.paused} wait: Sigterm has paused syncing for that agent.`)}`);
  for (const refused of pass.refused) console.log(`  ${yellow('!')} ${refused}`);
}

export async function doRun(): Promise<void> {
  return run(need(), await allAdapters());
}
