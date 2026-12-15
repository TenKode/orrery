import type { Department } from './types';

/**
 * People, operations and the words they use. All names are invented.
 * Templates use {placeholders} filled by the engine from live state.
 */

export interface Person {
  readonly id: string;
  readonly name: string;
  readonly dept: Department;
  readonly role: string;
  /** Terminal they work from, shown in mail headers. */
  readonly tty: string;
}

export const PERSONNEL: readonly Person[] = [
  { id: 'hvane', name: 'H. Vane', dept: 'DIRECTORATE', role: 'Director', tty: 'T-01' },
  { id: 'ciwu', name: 'C. Iwu', dept: 'DIRECTORATE', role: 'Deputy Director, Continuity', tty: 'T-02' },
  { id: 'plaszlo', name: 'P. Laszlo', dept: 'DIRECTORATE', role: 'Secretariat', tty: 'T-03' },
  { id: 'tbrennan', name: 'T. Brennan', dept: 'SIGHT', role: 'Head of SIGHT', tty: 'T-04' },
  { id: 'nsato', name: 'N. Sato', dept: 'SIGHT', role: 'Duty officer, Station KV', tty: 'KV-2' },
  { id: 'rokonkwo', name: 'R. Okonkwo', dept: 'SIGHT', role: 'Duty officer, Station HL', tty: 'HL-1' },
  { id: 'jmarsh', name: 'J. Marsh', dept: 'SIGHT', role: 'Station chief, TR', tty: 'TR-1' },
  { id: 'lferreira', name: 'L. Ferreira', dept: 'SIGHT', role: 'Duty officer, Station MB', tty: 'MB-1' },
  { id: 'klindqvist', name: 'K. Lindqvist', dept: 'SIGHT', role: 'Correlation analyst', tty: 'T-05' },
  { id: 'aokafor', name: 'A. Okafor', dept: 'LEDGER', role: 'Registrar', tty: 'T-06' },
  { id: 'dhaldane', name: 'D. Haldane', dept: 'LEDGER', role: 'Archivist', tty: 'T-07' },
  { id: 'smoreau', name: 'S. Moreau', dept: 'LEDGER', role: 'Matching clerk', tty: 'T-08' },
  { id: 'ipetrov', name: 'I. Petrov', dept: 'LEDGER', role: 'Indexing', tty: 'T-09' },
  { id: 'ecastellan', name: 'E. Castellan', dept: 'CHORUS', role: 'Head of CHORUS', tty: 'T-10' },
  { id: 'gmbeki', name: 'G. Mbeki', dept: 'CHORUS', role: 'Field lead, north', tty: 'CN-1' },
  { id: 'ytan', name: 'Y. Tan', dept: 'CHORUS', role: 'Field lead, east', tty: 'CE-1' },
  { id: 'fduarte', name: 'F. Duarte', dept: 'CHORUS', role: 'Logistics', tty: 'CW-1' },
  { id: 'vkessler', name: 'V. Kessler', dept: 'FOUNDRY', role: 'Head of FOUNDRY', tty: 'T-12' },
  { id: 'olund', name: 'O. Lund', dept: 'FOUNDRY', role: 'Cryptanalyst', tty: 'T-13' },
  { id: 'bachterberg', name: 'B. Achterberg', dept: 'FOUNDRY', role: 'Orbit desk', tty: 'T-13' },
  { id: 'qruiz', name: 'Q. Ruiz', dept: 'FOUNDRY', role: 'Transmitter engineer', tty: 'FD-3' },
  { id: 'wstroud', name: 'W. Stroud', dept: 'AXIOM', role: 'Head of AXIOM', tty: 'T-14' },
  { id: 'znoor', name: 'Z. Noor', dept: 'AXIOM', role: 'Auditor', tty: 'T-14' },
];

export const CODENAMES: readonly string[] = [
  'FALLOW GATE', 'QUIET TIDE', 'PALE HARBOUR', 'LANTERN', 'COPPER WREN', 'SLOW MERIDIAN', 'GLASS ACRE', 'HOLLOW BELL',
  'NORTH LEDGE', 'STILL WATER', 'IRON FERN', 'GREY ORCHARD', 'ASHEN KEY', 'LOW SUMMIT', 'WINTER NAVE', 'SALT LINE',
  'DIM CANTICLE', 'OPEN SEAM', 'BRASS ECHO', 'LATE VESPER', 'CINDER PATH', 'SLATE CHOIR', 'FAR SOUNDING', 'NARROW HOUR',
];

export type OpPhase = 'PLANNING' | 'STAGING' | 'ACTIVE' | 'EXTRACTION' | 'CLOSED';
export const OP_PHASES: readonly OpPhase[] = ['PLANNING', 'STAGING', 'ACTIVE', 'EXTRACTION', 'CLOSED'];

export interface OpTemplate {
  readonly dept: Department;
  /** Kinds of site the operation is positioned at. */
  readonly at: readonly ('station' | 'base' | 'facility' | 'uplink' | 'relay')[];
  readonly summary: string;
  /** Ticked off in order through STAGING, ACTIVE and EXTRACTION. */
  readonly objectives: readonly string[];
  /** Field radius in km. */
  readonly radius: number;
}

export const OP_TEMPLATES: readonly OpTemplate[] = [
  {
    dept: 'CHORUS',
    at: ['station', 'base'],
    summary: 'Position a team at the predicted echo site near {node}.',
    objectives: ['Insert team at {zone}', 'Establish observation post', 'Record echo event', 'Recover sensor package', 'Exfiltrate'],
    radius: 420,
  },
  {
    dept: 'CHORUS',
    at: ['station', 'uplink'],
    summary: 'Escort the receiver replacement to {node}.',
    objectives: ['Collect hardware at {node}', 'Swap front end under SIGHT supervision', 'Witness first light', 'Return old unit to FOUNDRY'],
    radius: 160,
  },
  {
    dept: 'SIGHT',
    at: ['station'],
    summary: 'Recalibrate the receiver chain at {node} against LOOM-4.',
    objectives: ['Schedule LOOM-4 pass', 'Take reference over pass', 'Adjust delay line', 'Verify against KV'],
    radius: 60,
  },
  {
    dept: 'LEDGER',
    at: ['station', 'facility'],
    summary: 'Field verification of an open lacuna near {node}.',
    objectives: ['Pull register entries for the window', 'Interview duty officer', 'Search local records', 'File finding with the Registrar'],
    radius: 240,
  },
  {
    dept: 'FOUNDRY',
    at: ['facility', 'uplink'],
    summary: 'Key search pass against captured material at {node}.',
    objectives: ['Allocate compute on ORRERY-1', 'Run search pass 1 of 3', 'Run search pass 2 of 3', 'Run search pass 3 of 3', 'Hand candidates to LEDGER'],
    radius: 30,
  },
  {
    dept: 'AXIOM',
    at: ['relay', 'base', 'station'],
    summary: 'Unannounced audit of {node}.',
    objectives: ['Freeze local logs', 'Compare against ORRERY-1', 'Interview staff', 'Issue findings'],
    radius: 50,
  },
];

/** Comms lines per phase. {lead} is the field lead, {head} the department head, {node} the site. */
export const OP_COMMS: Readonly<Record<OpPhase, readonly string[]>> = {
  PLANNING: ['tasking received, assembling team', 'window agreed with SIGHT, waiting on transport', 'kit list signed off; two short on batteries again', 'LEDGER confirms the register entry is still open'],
  STAGING: ['team at staging point, {weather}', 'transport late by forty minutes, holding', 'receiver tested at staging, all channels clean', 'local liaison has not been told why we are here'],
  ACTIVE: ['in position, receiver up, waiting', 'window opens in {n} minutes', 'carrier noise rising on 4.1, logging', 'nothing yet. Holding position', 'clocks compared with ORRERY-1: agree to the microsecond'],
  EXTRACTION: ['echo recorded at {time}Z, pulling out', 'nothing seen inside the window; pulling out as briefed', 'package recovered, seals intact', 'leaving {node} now'],
  CLOSED: ['closed. Report to follow to LEDGER', 'closed without finding', 'closed. AXIOM has asked for the raw logs'],
};

export const WEATHER: readonly string[] = ['wind from the north, visibility good', 'low cloud, light rain', 'clear and very cold', 'fog on the approach', 'sea state four, landing delayed'];

export interface MailTemplate {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly body: string;
}

/** Background traffic between departments; the operator is copied on some of it. */
export const STAFF_MAIL: readonly MailTemplate[] = [
  { from: 'smoreau', to: 'klindqvist', subject: 'HL timestamps again', body: 'Your 0412 batch has three entries where HL logs the burst before KV by more than the baseline allows. Either HL drifted or the batch is wrong. Can you check before I match them?' },
  { from: 'klindqvist', to: 'smoreau', subject: 'Re: HL timestamps again', body: 'HL did not drift. I have the maser comparison. The bursts really did arrive in that order. I know what that implies. Match them as logged.' },
  { from: 'vkessler', to: 'aokafor', subject: 'Compute on ORRERY-1 this week', body: 'FOUNDRY will be running the key search at full weight overnight. Archive response times will suffer. This was agreed in October.' },
  { from: 'aokafor', to: 'vkessler', subject: 'Re: Compute on ORRERY-1 this week', body: 'It was agreed for October. It is December. Please keep fdy_keysearch under two cores during working hours.' },
  { from: 'znoor', to: 'all', subject: 'Reminder: denied access is logged', body: 'Every attempt to open material above your clearance is recorded and reviewed. Curiosity is not a defence. Ask your registrar.' },
  { from: 'fduarte', to: 'ecastellan', subject: 'Batteries', body: 'We are short again for the northern kits. I have ordered more. Please stop sending teams out with the old cells; they fail in the cold.' },
  { from: 'plaszlo', to: 'all', subject: 'Canteen, Sublevel B2', body: 'The canteen will be closed on Thursday for inspection. Sublevel B4 staff are reminded that food is not permitted in the machine hall.' },
  { from: 'bachterberg', to: 'olund', subject: 'VESPER pass', body: 'VESPER passes over FDY-LAB at 02:14 tonight. Qruiz wants the transmitter test inside the pass. I said I would ask you about the key.' },
  { from: 'olund', to: 'bachterberg', subject: 'Re: VESPER pass', body: 'Use the old key. Do not log the test on ORRERY-1. I will explain on Thursday.' },
  { from: 'rokonkwo', to: 'tbrennan', subject: 'HL receiver noise', body: 'Broadband noise floor up three dB since Tuesday. No local cause found. The noise has a period of eleven seconds, roughly. I have not written that down anywhere else.' },
  { from: 'tbrennan', to: 'rokonkwo', subject: 'Re: HL receiver noise', body: 'Write everything down. That is the job. Send me the plots.' },
  { from: 'dhaldane', to: 'all', subject: 'Register reindex Sunday', body: 'ledger_idx will run a full reindex on Sunday at 02:00 Z. Searches may return partial results until it completes.' },
  { from: 'wstroud', to: 'ciwu', subject: 'T-11', body: 'The new operator on T-11 is reading in the right order. Reyes did too. I would like that noted.' },
  { from: 'ciwu', to: 'wstroud', subject: 'Re: T-11', body: 'Noted. Leave them alone.' },
  { from: 'jmarsh', to: 'tbrennan', subject: 'TR supply ship', body: 'Supply ship due on the 20th. If it slips again we ration fuel for the generator and the receiver goes to half duty.' },
  { from: 'ytan', to: 'ecastellan', subject: 'East team', body: 'East team rested and ready. Request we are considered for the next positioning op; the north team has had the last four.' },
];

/** WARDEN never signs the same way twice. Lines are delivered in order across sessions. */
export const WARDEN_MAIL: readonly { readonly subject: string; readonly body: string }[] = [
  { subject: '(no subject)', body: 'You are reading their files.\n\nThey are reading yours.' },
  { subject: 'T-11', body: 'The terminal remembers the last operator. Look at what she left where the sealed directory cannot reach.\n\nDo not reply. Not yet.' },
  { subject: 'second session', body: 'That was me on your terminal. I was checking the clock.\n\nIt is still ahead.' },
  { subject: 'the count', body: 'Count the gaps between their precursors. Halve them. Keep halving.\n\nYou will land on a date you already know.' },
  { subject: 'Re: T-11', body: 'You answered.\n\nThen it is already sent. I have been reading your replies since 1983; they arrive before you write them, the way everything here does.\n\nThere is a subsystem they never documented. Type its name when they let you. You know the word. It is the thing the Office is afraid of.\n\n-- {operator}' },
];

/** Plain texts received by transmissions. {station} and {code} are filled in. */
export const INTERCEPT_TEXTS: readonly string[] = [
  'CARRIER ONLY. NO MODULATION. DURATION FOUR SECONDS.',
  'NUMBERS STATION FORMAT. GROUPS OF FIVE. 11040 11040 11040 THEN SILENCE.',
  'VOICE, FEMALE, ONE WORD REPEATED: CONTINUITY.',
  'TONE SEQUENCE MATCHES ORRERY-1 BOOT CHIME AT HALF SPEED.',
  'FRAGMENT: ... THE OFFICE WAS NOTIFIED IN ADVANCE ...',
  'MORSE AT 12 WPM: QRV QRV QRV DE T11 DE T11.',
  'FRAGMENT: ... AUTH {code} CONFIRM LOCKOUT CLEARED ...',
  'MARITIME BAND. A SHIP NAME THAT IS NOT IN ANY REGISTER: MERIDIAN LACUNA.',
];

/** Rare things that are never explained anywhere. */
export const ANOMALIES: readonly string[] = ['echo-self', 'mail-self', 'clock-1983', 'ghost-login'];
