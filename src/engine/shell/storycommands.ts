import { OLDEST_LACUNA, lacunaMessage, lacunaTime } from '../subsystems/story';
import type { Command } from './types';

/**
 * Commands nobody documents. `tallow` is what FOUNDRY left in the command table when the
 * project was suspended; `lacuna` is the channel the T-11 account table hides.
 */

const stamp = (ms: number) => `${new Date(ms).toISOString().slice(0, 19).replace('T', ' ')} Z`;

export const STORY_COMMANDS: readonly Command[] = [
  {
    name: 'tallow',
    usage: 'tallow',
    summary: 'FOUNDRY transmit harness (suspended)',
    secret: true,
    minClearance: 4,
    run(_args, env, io) {
      io.intent({ type: 'flag', flag: 'cmd:tallow' });
      io.out('TALLOW transmit harness, FDY-LAB build 2009.11.14', 'hi');
      io.out('status: SUSPENDED by DIR-2009-1201. licence retained.', 'dim');
      io.out();
      io.out('  carrier      4.1 MHz');
      io.out('  lead         11.040 s (measured, not configured)');
      io.out('  transmitter  FDY-LAB bench rig 2');
      io.out('  line driver  T-11, serial 1983-0442', 'warn');
      io.out();
      io.out('tallow: refusing to key. the harness does not transmit while suspended.', 'warn');
      io.out('tallow: note left in the command table by the last FOUNDRY operator:', 'dim');
      io.out("  'we never needed the rig. the terminal's line driver was the transmitter all along.", 'dim');
      io.out("   ask the account table for the channel. it answers to LACUNA.'", 'dim');
      if (env.state.clearance < 5) io.out('the account table does not answer below C5.', 'dim');
    },
  },
  {
    name: 'lacuna',
    usage: 'lacuna',
    summary: 'the channel behind the account table',
    secret: true,
    minClearance: 5,
    run(_args, env, io) {
      io.intent({ type: 'flag', flag: 'cmd:lacuna' });
      const sent = lacunaMessage(env.state.flags);
      if (sent !== null) {
        const at = lacunaTime(env.state.flags);
        io.out(`lacuna: ${OLDEST_LACUNA} closed${at !== null ? ` at ${stamp(at)}` : ''}.`, 'dim');
        io.out(`lacuna: received 1986-02-11 02:51:06 Z: ${sent}`, 'hi');
      } else {
        io.out('lacuna: channel open on the T-11 line driver. handing over the display.', 'warn');
      }
      io.effect({ type: 'lacuna' });
    },
  },
];
