import type { Draft } from '../draft';
import type { Rng } from '../rng';
import type { ActiveEvent, ClearanceLevel, EventKind, Incident } from '../types';
import { caseNumber, deliver, hms, notify } from './world';

/**
 * Incident reports. Every major event closes into a case file built from its own timeline,
 * so the report says exactly what the operator saw happen. A few older cases are on file
 * before the operator arrives, so the board is never empty.
 */

export const INCIDENT_TITLES: Readonly<Record<EventKind, string>> = {
  transmission: 'Unscheduled transmission received',
  instability: 'Memory fault and retry storm on ORRERY-1',
  breach: 'Foreign traffic on the ORRERY network',
  intruder: 'Unauthorised session on T-11',
  comms: 'Loss of field communications',
  lockdown: 'AXIOM lockdown of ORRERY-1',
  'unknown-node': 'Traffic from an unregistered node',
  unseal: 'Material released above clearance',
  anomaly: 'Unclassified anomaly',
};

const HISTORY: readonly { kind: EventKind; lines: readonly string[]; outcome: string; clearance: ClearanceLevel; hoursAgo: [number, number] }[] = [
  {
    kind: 'instability',
    lines: ['ecc: bank 5 uncorrectable error rate above threshold', 'ecc_retry started by kernel', 'integrity fell to 88.4%', 'ecc_retry terminated by REYES'],
    outcome: 'Resolved by operator. Bank 5 mapped out pending replacement.',
    clearance: 1,
    hoursAgo: [30, 90],
  },
  {
    kind: 'comms',
    lines: ['microwave hop CHR-BASE-N to relay lost', 'field team on WINTER NAVE out of contact', 'link restored after 212 s'],
    outcome: 'Restored without intervention. Weather.',
    clearance: 1,
    hoursAgo: [6, 28],
  },
  {
    kind: 'breach',
    lines: ['foreign traffic entering at a relay', 'process 1nk0 observed, owner unknown', 'relay isolated by AXIOM', 'traffic ceased'],
    outcome: 'Contained by isolation. Origin not established.',
    clearance: 2,
    hoursAgo: [100, 300],
  },
  {
    kind: 'transmission',
    lines: ['carrier on 4.1 MHz at SIGHT-KV', 'duration 71 s', 'intercept filed with LEDGER'],
    outcome: 'Filed. No modulation recovered.',
    clearance: 1,
    hoursAgo: [2, 20],
  },
];

export function historicalIncidents(seed: number, rng: Rng, origin: number): Incident[] {
  const picks = HISTORY.map((h) => ({ h, at: origin - rng.int(h.hoursAgo[0], h.hoursAgo[1]) * 3_600_000 - rng.int(0, 3_599) * 1000 })).sort((a, b) => a.at - b.at);
  return picks.map(({ h, at }, i) => {
    let t = at;
    const lines = h.lines.map((l) => {
      t += rng.int(20, 120) * 1000;
      return `${hms(t)} ${l}`;
    });
    return { id: caseNumber('INC', seed, i + 1, at), kind: h.kind, title: INCIDENT_TITLES[h.kind], opened: at, closed: t, outcome: h.outcome, lines, clearance: h.clearance };
  });
}

/** Closes an event into a case file, tells the operator, and copies AXIOM's circular to everyone. */
export function fileIncident(d: Draft, e: ActiveEvent, outcome: string, clearance: ClearanceLevel = 1): Incident {
  const w = d.world;
  w.incSeq += 1;
  const inc: Incident = {
    id: caseNumber('INC', d.seed, w.incSeq, e.startedAt),
    kind: e.kind,
    title: INCIDENT_TITLES[e.kind],
    opened: e.startedAt,
    closed: d.time,
    outcome,
    lines: [...e.timeline],
    clearance,
  };
  w.incidents.push(inc);
  notify(d, 'info', `${inc.id} filed: ${inc.title.toLowerCase()}`, 'archive', inc.id);
  deliver(
    d,
    { from: 'znoor', to: 'all', subject: `${inc.id}: ${inc.title}`, body: `${inc.title}.\n\nOpened ${hms(inc.opened)} Z, closed ${hms(inc.closed)} Z.\n\n${outcome}\n\nThe full timeline is in the archive under ${inc.id}. Do not discuss it outside your department.\n\nZ. Noor\nAXIOM`, kind: 'incident', direct: false },
    true,
  );
  return inc;
}
