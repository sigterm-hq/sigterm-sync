import { resolve } from 'node:path';
import { AGENTS } from '../adapters/types.js';
import { saveConfig } from '../state.js';
import { bold, green, grey, red } from '../ui/term.js';
import { need } from './shared.js';

export function doExclude(args: string[]): void {
  const config = need();
  const folder = args[0];
  if (!folder || folder.startsWith('--')) {
    const left = config.exclude ?? [];
    if (left.length === 0) console.log(grey('No folders are left out. Add one: sigterm-sync exclude <folder>'));
    for (const path of left) console.log(path);
    return;
  }
  const path = resolve(folder);
  const next = [...new Set([...(config.exclude ?? []), path])];
  saveConfig({ ...config, exclude: next });
  console.log(`${green('✓')} Leaving out ${bold(path)} ${grey('and everything inside it.')}`);
  console.log(`  ${grey('Sessions already uploaded from it stay in Sigterm until you remove them in the app.')}`);
}

export function doInclude(args: string[]): void {
  const config = need();
  const folder = args[0];
  if (!folder) {
    console.error('Usage: sigterm-sync include <folder>');
    process.exit(1);
  }
  const path = resolve(folder);
  const next = (config.exclude ?? []).filter((entry) => entry !== path);
  if (next.length === (config.exclude ?? []).length) {
    console.log(grey(`${path} was not left out.`));
    return;
  }
  saveConfig({ ...config, exclude: next });
  console.log(`${green('✓')} Including ${bold(path)} again. ${grey('Its sessions are picked up on the next pass.')}`);
}

/** `agents` lists them; `agents off codex` and `agents on codex` switch one. */
export function doAgents(args: string[]): void {
  const config = need();
  const [action, agent] = args;
  const off = new Set(config.disabledAgents ?? []);
  if (action === 'on' || action === 'off') {
    if (!agent || !(AGENTS as readonly string[]).includes(agent)) {
      console.error(red(`Name an agent: ${AGENTS.join(', ')}`));
      process.exit(1);
    }
    if (action === 'off') off.add(agent);
    else off.delete(agent);
    saveConfig({ ...config, disabledAgents: [...off] });
  }
  for (const name of AGENTS) {
    console.log(`  ${off.has(name) ? red('○') : green('●')} ${name.padEnd(10)} ${off.has(name) ? grey('switched off') : 'syncing'}`);
  }
}
