import type { ClearanceLevel } from '../engine/types';
import type { Department } from './types';

/**
 * The Office's network as built. Positions are real coordinates; every name is invented.
 * Relays between these sites are generated deterministically by the engine (see engine/network/topology.ts)
 * from RELAY_SEED, so every operator sees the same network.
 */

export type NodeKind = 'core' | 'station' | 'facility' | 'base' | 'uplink' | 'relay' | 'unknown';
export type Medium = 'fibre' | 'cable' | 'microwave' | 'sat';
/** Traffic classes. PRC is a precursor capture and is rare; XMT is an incoming transmission; UNK has no registered owner. */
export type Proto = 'RAW' | 'LDG' | 'OPS' | 'FDY' | 'AUD' | 'CTL' | 'T11' | 'PRC' | 'XMT' | 'UNK';

export interface NodeDef {
  readonly id: string;
  readonly name: string;
  readonly kind: NodeKind;
  readonly dept: Department;
  readonly lat: number;
  readonly lon: number;
  /** Clearance needed to see the node's name and details; below it the map shows only a designator. */
  readonly clearance: ClearanceLevel;
  /** Year commissioned, printed by `connect`. */
  readonly since: number;
  /** Archive cases that concern this node. */
  readonly docs?: readonly string[];
  /** One line shown in node inspection. */
  readonly note?: string;
}

export interface LinkDef {
  readonly a: string;
  readonly b: string;
  readonly medium: Medium;
}

export const CORE_ID = 'ORRERY-1';
export const RELAY_SEED = 0x0c1983;
export const RELAY_COUNT = 34;

export const NODES: readonly NodeDef[] = [
  { id: CORE_ID, name: 'Central mainframe, Sublevel B4', kind: 'core', dept: 'DIRECTORATE', lat: 61.12, lon: 8.94, clearance: 1, since: 1983, note: 'All traffic terminates here. Terminal T-11 is in rack 11.' },
  { id: 'DIR-HQ', name: 'Directorate, Quiet House', kind: 'facility', dept: 'DIRECTORATE', lat: 50.84, lon: 4.36, clearance: 1, since: 1983, docs: ['DIR-1983-0001'] },
  { id: 'LDG-ANNEX', name: 'LEDGER records annex', kind: 'facility', dept: 'LEDGER', lat: 52.37, lon: -1.26, clearance: 1, since: 1984, docs: ['LED-2004-0031'], note: 'Holds the paper register. Replicates to ORRERY-1 continuously.' },
  { id: 'FDY-LAB', name: 'FOUNDRY research laboratory', kind: 'facility', dept: 'FOUNDRY', lat: 46.62, lon: 8.03, clearance: 2, since: 1986, docs: ['RES-1984-0003', 'RES-2009-0007'], note: 'Key search and signal research. Transmitter licence on file.' },
  { id: 'AXM-WATCH', name: 'AXIOM watch office', kind: 'facility', dept: 'AXIOM', lat: 59.33, lon: 18.07, clearance: 2, since: 1991, docs: ['AXM-2026-0301'], note: 'Audits every node. Polls them all on a fixed cycle.' },
  { id: 'SIGHT-KV', name: 'Station KV, coastal listening post', kind: 'station', dept: 'SIGHT', lat: 70.98, lon: 25.97, clearance: 1, since: 1979, docs: ['INC-1983-0001', 'INT-2011-0440'], note: 'First recording, 14 October 1983. Still the most sensitive receiver.' },
  { id: 'SIGHT-HL', name: 'Station HL, highland array', kind: 'station', dept: 'SIGHT', lat: 64.82, lon: -18.1, clearance: 1, since: 1981, docs: ['INC-1997-0012'] },
  { id: 'SIGHT-TR', name: 'Station TR, southern island post', kind: 'station', dept: 'SIGHT', lat: -54.28, lon: -36.51, clearance: 1, since: 1982, docs: ['SUR-2022-0019'], note: 'Reached only by satellite. A visitor is seen at the fence every 14 October.' },
  { id: 'SIGHT-MB', name: 'Station MB, equatorial post', kind: 'station', dept: 'SIGHT', lat: -4.62, lon: 55.45, clearance: 1, since: 1982 },
  { id: 'SIGHT-AN', name: 'Station AN, high desert array', kind: 'station', dept: 'SIGHT', lat: -23.03, lon: -67.75, clearance: 2, since: 1994 },
  { id: 'SIGHT-PK', name: 'Station PK, northern Pacific post', kind: 'station', dept: 'SIGHT', lat: 57.75, lon: -152.5, clearance: 2, since: 1998 },
  { id: 'SIGHT-CW', name: 'Station CW, southern ocean post', kind: 'station', dept: 'SIGHT', lat: -43.95, lon: 171.2, clearance: 2, since: 2003 },
  { id: 'CHR-BASE-N', name: 'CHORUS forward base north', kind: 'base', dept: 'CHORUS', lat: 67.86, lon: 20.22, clearance: 2, since: 1988 },
  { id: 'CHR-BASE-W', name: 'CHORUS forward base west', kind: 'base', dept: 'CHORUS', lat: 38.72, lon: -27.22, clearance: 2, since: 1996 },
  { id: 'CHR-BASE-E', name: 'CHORUS forward base east', kind: 'base', dept: 'CHORUS', lat: 1.35, lon: 103.82, clearance: 3, since: 2007 },
  { id: 'UPL-SV', name: 'Uplink SV, polar ground station', kind: 'uplink', dept: 'SIGHT', lat: 78.23, lon: 15.39, clearance: 1, since: 1990 },
  { id: 'UPL-AS', name: 'Uplink AS, mid-Atlantic ground station', kind: 'uplink', dept: 'SIGHT', lat: -7.95, lon: -14.36, clearance: 2, since: 1992 },
  { id: 'UPL-GU', name: 'Uplink GU, western Pacific ground station', kind: 'uplink', dept: 'SIGHT', lat: 13.44, lon: 144.79, clearance: 2, since: 2001 },
  // Not in any register. Present in the node table, invisible until it carries traffic.
  { id: 'UNREG-0', name: 'UNREGISTERED', kind: 'unknown', dept: 'DIRECTORATE', lat: -11.04, lon: 104.11, clearance: 1, since: 1983, note: 'No commissioning record. Answers on the T-11 channel key.' },
];

/** Authored trunks. Relays are joined to the nearest sites by the topology builder. */
export const TRUNKS: readonly LinkDef[] = [
  { a: CORE_ID, b: 'DIR-HQ', medium: 'fibre' },
  { a: CORE_ID, b: 'LDG-ANNEX', medium: 'fibre' },
  { a: CORE_ID, b: 'AXM-WATCH', medium: 'fibre' },
  { a: CORE_ID, b: 'FDY-LAB', medium: 'fibre' },
  { a: CORE_ID, b: 'UPL-SV', medium: 'cable' },
  { a: CORE_ID, b: 'CHR-BASE-N', medium: 'microwave' },
  { a: 'CHR-BASE-N', b: 'SIGHT-KV', medium: 'microwave' },
  { a: 'DIR-HQ', b: 'LDG-ANNEX', medium: 'fibre' },
  { a: 'DIR-HQ', b: 'FDY-LAB', medium: 'fibre' },
  { a: 'LDG-ANNEX', b: 'SIGHT-HL', medium: 'cable' },
  { a: 'UPL-SV', b: 'SIGHT-PK', medium: 'sat' },
  { a: 'UPL-SV', b: 'UPL-GU', medium: 'sat' },
  { a: 'UPL-AS', b: 'SIGHT-TR', medium: 'sat' },
  { a: 'UPL-AS', b: 'CHR-BASE-W', medium: 'cable' },
  { a: 'UPL-AS', b: 'SIGHT-AN', medium: 'sat' },
  { a: 'UPL-GU', b: 'SIGHT-CW', medium: 'sat' },
  { a: 'UPL-GU', b: 'CHR-BASE-E', medium: 'cable' },
  { a: 'CHR-BASE-E', b: 'SIGHT-MB', medium: 'cable' },
];

/** Baseline traffic each kind of site originates towards ORRERY-1, in Mbit/s. */
export const ORIGIN_RATE: Readonly<Record<NodeKind, number>> = {
  core: 0,
  station: 42,
  facility: 18,
  base: 9,
  uplink: 4,
  relay: 0.6,
  unknown: 0,
};

/** Proto each department speaks to the core. AXIOM polls everyone with AUD; relays send CTL. */
export const DEPT_PROTO: Readonly<Record<Department, Proto>> = {
  DIRECTORATE: 'OPS',
  SIGHT: 'RAW',
  LEDGER: 'LDG',
  CHORUS: 'OPS',
  FOUNDRY: 'FDY',
  AXIOM: 'AUD',
};

export interface SatelliteDef {
  readonly id: string;
  readonly dept: Department;
  /** Degrees. */
  readonly inclination: number;
  /** Minutes per orbit. */
  readonly period: number;
  /** Longitude of the ascending node at epoch, degrees. */
  readonly raan: number;
  /** Position along the orbit at epoch, degrees. */
  readonly phase: number;
  readonly clearance: ClearanceLevel;
  readonly note: string;
}

/** Six fictional satellites on circular orbits. Epoch is the founding of the Office. */
export const SATELLITES: readonly SatelliteDef[] = [
  { id: 'CANTOR-1', dept: 'SIGHT', inclination: 98.2, period: 101.4, raan: 12, phase: 0, clearance: 1, note: 'Polar collector. Relays raw captures to UPL-SV.' },
  { id: 'CANTOR-2', dept: 'SIGHT', inclination: 98.2, period: 101.4, raan: 132, phase: 120, clearance: 1, note: 'Polar collector, same plane family as CANTOR-1.' },
  { id: 'CANTOR-3', dept: 'SIGHT', inclination: 98.2, period: 101.4, raan: 252, phase: 240, clearance: 2, note: 'Polar collector. Replaced CANTOR-0 in 2011.' },
  { id: 'HALCYON-2', dept: 'CHORUS', inclination: 63.4, period: 718, raan: 40, phase: 70, clearance: 2, note: 'High elliptical relay for field teams, flown here as circular.' },
  { id: 'LOOM-4', dept: 'LEDGER', inclination: 51.6, period: 92.7, raan: 300, phase: 15, clearance: 2, note: 'Time-transfer payload. Its clock is compared with ORRERY-1 every pass.' },
  { id: 'VESPER', dept: 'FOUNDRY', inclination: 11.04, period: 194.4, raan: 191, phase: 33, clearance: 3, note: 'Owned by FOUNDRY. Purpose withheld. Carries a transmitter.' },
];

export type ProcOwner = Department | 'root' | 'none' | 'unknown';

export interface ProcDef {
  readonly name: string;
  readonly owner: ProcOwner;
  /** Cores used at full activity. */
  readonly weight: number;
  /** Resident memory at rest, MiB. */
  readonly mem: number;
  /** Department whose traffic drives this process's load. */
  readonly drives?: Department;
  /** How it may be stopped: 'no' refuses, 'watchdog' respawns after a delay, 'yes' stays down. */
  readonly kill: 'no' | 'watchdog' | 'yes';
  readonly about: string;
  /** Not started at link time; spawned by events. */
  readonly transient?: true;
}

/**
 * The mainframe's resident processes. Names are at most 15 characters, as the kernel truncates them.
 * Order is stable: PIDs are assigned in this order at link time.
 */
export const PROCESSES: readonly ProcDef[] = [
  { name: 'init', owner: 'root', weight: 0.02, mem: 6, kill: 'no', about: 'process 1' },
  { name: 'kthreadd', owner: 'root', weight: 0.05, mem: 0, kill: 'no', about: 'kernel threads' },
  { name: 'ksoftirqd/0', owner: 'root', weight: 0.25, mem: 0, kill: 'no', about: 'deferred interrupts, core 0' },
  { name: 'kswapd0', owner: 'root', weight: 0.2, mem: 0, kill: 'no', about: 'page reclaim' },
  { name: 'ecc_scrubd', owner: 'root', weight: 0.15, mem: 12, kill: 'no', about: 'memory scrubber' },
  { name: 'clkd', owner: 'root', weight: 0.1, mem: 18, kill: 'no', about: 'master clock discipline (hydrogen maser)' },
  { name: 'clk2d', owner: 'root', weight: 0.02, mem: 4, kill: 'yes', about: 'secondary reference; output discarded by policy' },
  { name: 'netd', owner: 'root', weight: 0.6, mem: 410, kill: 'watchdog', about: 'node table, routing, connect and trace' },
  { name: 'lnk0', owner: 'root', weight: 0.3, mem: 96, kill: 'no', about: 'terminal link and channel crypto' },
  { name: 'klogd', owner: 'root', weight: 0.05, mem: 22, kill: 'watchdog', about: 'kernel log' },
  { name: 'cron', owner: 'root', weight: 0.02, mem: 8, kill: 'watchdog', about: 'scheduled maintenance' },
  { name: 'tape3', owner: 'root', weight: 0.08, mem: 64, kill: 'yes', about: 'tape library, 3 drives' },
  { name: 'sightrecv', owner: 'SIGHT', weight: 1.6, mem: 3800, drives: 'SIGHT', kill: 'watchdog', about: 'station feed ingest' },
  { name: 'sightcorr', owner: 'SIGHT', weight: 2.2, mem: 6200, drives: 'SIGHT', kill: 'yes', about: 'cross-station correlation' },
  { name: 'prcmatch', owner: 'LEDGER', weight: 1.1, mem: 2400, drives: 'SIGHT', kill: 'yes', about: 'precursor to echo matching' },
  { name: 'ledgerd', owner: 'LEDGER', weight: 0.7, mem: 5100, drives: 'LEDGER', kill: 'watchdog', about: 'archive service' },
  { name: 'ledger_idx', owner: 'LEDGER', weight: 0.9, mem: 1900, drives: 'LEDGER', kill: 'yes', about: 'archive reindex' },
  { name: 'chorusd', owner: 'CHORUS', weight: 0.4, mem: 700, drives: 'CHORUS', kill: 'watchdog', about: 'field operations comms' },
  { name: 'chr_planner', owner: 'CHORUS', weight: 0.5, mem: 1100, drives: 'CHORUS', kill: 'yes', about: 'operation positioning' },
  { name: 'foundryd', owner: 'FOUNDRY', weight: 0.5, mem: 900, drives: 'FOUNDRY', kill: 'watchdog', about: 'research job control' },
  { name: 'fdy_keysearch', owner: 'FOUNDRY', weight: 2.6, mem: 4200, drives: 'FOUNDRY', kill: 'yes', about: 'exhaustive key search' },
  { name: 'fdy_orbitfit', owner: 'FOUNDRY', weight: 0.7, mem: 600, kill: 'yes', about: 'satellite orbit refit' },
  { name: 'axiomd', owner: 'AXIOM', weight: 0.8, mem: 1500, drives: 'AXIOM', kill: 'watchdog', about: 'internal security audit' },
  { name: 'axm_sweep', owner: 'AXIOM', weight: 0.4, mem: 300, drives: 'AXIOM', kill: 'yes', about: 'audit sweep worker' },
  { name: 'dirsvc', owner: 'DIRECTORATE', weight: 0.2, mem: 450, drives: 'DIRECTORATE', kill: 'watchdog', about: 'directorate services' },
  { name: 'sysstat', owner: 'root', weight: 0.05, mem: 40, kill: 'yes', about: 'session monitor' },
  { name: 'wardend', owner: 'none', weight: 0.05, mem: 11, kill: 'no', about: '' },
  { name: 'ecc_retry', owner: 'root', weight: 3.6, mem: 2200, kill: 'yes', about: 'memory error retry loop', transient: true },
  { name: '1nk0', owner: 'unknown', weight: 1.4, mem: 96, kill: 'yes', about: '', transient: true },
];
