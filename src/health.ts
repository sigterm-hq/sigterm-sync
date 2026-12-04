import type { Adapter } from './adapters/types.js';
import type { AdapterHealth } from './api.js';

/** What each agent looks like from here, in the form the server wants. */
export function healthOf(adapters: Adapter[]): AdapterHealth[] {
  return adapters.map((adapter) => {
    const probe = adapter.probe();
    return {
      agent: adapter.agent,
      installed: probe.installed,
      agent_version: probe.agentVersion,
      readable: probe.readable,
      problem: probe.problem,
    };
  });
}
