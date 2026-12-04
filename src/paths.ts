import { homedir } from 'node:os';
import { join } from 'node:path';

export const stateDir = (env = process.env) =>
  env.SIGTERM_SYNC_HOME?.trim() || join(homedir(), '.sigterm-sync');
