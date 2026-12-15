import type { Draft } from '../draft';
import { appendLog } from '../draft';
import type { Rng } from '../rng';
import { CORE_COUNT, MEM_TOTAL_MIB } from '../types';

/**
 * Kernel chatter. Each line reports something true about the current draft state
 * (the busiest core, actual memory use), so the log agrees with Diagnostics.
 */

/** Mean ticks between routine kernel lines (about 9 s). */
const ROUTINE_RATE = 1 / 36;
/** The 11.04 s reference anomaly: rare, unexplained, always logged the same way. */
const ANOMALY_RATE = 1 / 9000;

export function tickKernelLog(d: Draft, rng: Rng): void {
  if (rng.chance(ANOMALY_RATE)) {
    appendLog(d, 'clk2', 'secondary reference ahead of master by 11.040 s; sample discarded', 'warn');
  }
  if (!rng.chance(ROUTINE_RATE)) return;

  const roll = rng.int(0, 7);
  switch (roll) {
    case 0: {
      let busiest = 0;
      for (let c = 1; c < CORE_COUNT; c++) if ((d.cpu[c] ?? 0) > (d.cpu[busiest] ?? 0)) busiest = c;
      const pct = Math.round((d.cpu[busiest] ?? 0) * 100);
      appendLog(d, 'sched', `cpu${busiest} at ${pct}%, rebalanced ${rng.int(2, 19)} tasks`);
      break;
    }
    case 1: {
      const pages = rng.int(64, 4096);
      appendLog(d, 'kswapd0', `reclaimed ${pages} pages, ${d.memUsedMiB}/${MEM_TOTAL_MIB} MiB resident`);
      break;
    }
    case 2:
      appendLog(d, 'lnk0', `carrier stable, skew ${(rng.next() * 4).toFixed(2)} us`);
      break;
    case 3: {
      const drift = Math.round(rng.gauss() * 16) / 10;
      appendLog(d, 'clk', `drift correction ${drift < 0 ? '-' : '+'}${Math.abs(drift).toFixed(1)} ms against master`);
      break;
    }
    case 4: {
      const bank = rng.int(0, 7);
      const addr = rng.int(0, 0xfffffff).toString(16).padStart(7, '0');
      appendLog(d, 'ecc', `bank ${bank}: corrected single-bit error at 0x${addr}`);
      break;
    }
    case 5:
      appendLog(d, 'axiomd', `audit sweep ${rng.int(1000, 9999)} complete, 0 findings`);
      break;
    case 6:
      appendLog(d, 'integ', `integrity ${d.integrity.toFixed(2)}%, parity ok`);
      break;
    default:
      appendLog(d, 'tape3', `retension cycle ${rng.int(1, 40)}/40 ok`);
  }
}
