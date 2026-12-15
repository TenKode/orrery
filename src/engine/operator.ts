import type { Rng } from './rng';

/**
 * Operator identity. Format: OQC-<station>-<cohort>-<check>, e.g. OQC-KV-417-08.
 *
 * station: two letters naming the listening station that "issued" the operator.
 * cohort:  three digits, the intake cohort.
 * check:   two digits, ISO 7064 mod 97-10 over the station and cohort (as IBAN does),
 *          so a mistyped ID is detectable in-fiction by the terminal.
 */

export const STATIONS = ['KV', 'HL', 'TR', 'MB', 'OS', 'VN', 'RD', 'EK'] as const;
export type Station = (typeof STATIONS)[number];

export interface OperatorId {
  readonly station: Station;
  readonly cohort: number;
  readonly check: number;
  readonly text: string;
}

function toDigits(station: string, cohort: number): string {
  // Letters become two-digit numbers (A=10 ... Z=35), as in IBAN validation.
  const letters = [...station].map((c) => (c.charCodeAt(0) - 55).toString()).join('');
  return letters + cohort.toString().padStart(3, '0');
}

function mod97(digits: string): number {
  let rem = 0;
  for (const d of digits) rem = (rem * 10 + Number(d)) % 97;
  return rem;
}

export function checkDigits(station: string, cohort: number): number {
  return 98 - mod97(toDigits(station, cohort) + '00');
}

export function formatOperatorId(station: Station, cohort: number): OperatorId {
  const check = checkDigits(station, cohort);
  const text = `OQC-${station}-${cohort.toString().padStart(3, '0')}-${check.toString().padStart(2, '0')}`;
  return { station, cohort, check, text };
}

export function generateOperatorId(rng: Rng): OperatorId {
  return formatOperatorId(rng.pick(STATIONS), rng.int(100, 999));
}

const PATTERN = /^OQC-([A-Z]{2})-(\d{3})-(\d{2})$/;

export function parseOperatorId(text: string): OperatorId | null {
  const m = PATTERN.exec(text.trim().toUpperCase());
  if (!m) return null;
  const [, station, cohortText, checkText] = m;
  if (!station || !cohortText || !checkText) return null;
  if (!(STATIONS as readonly string[]).includes(station)) return null;
  const cohort = Number(cohortText);
  if (checkDigits(station, cohort) !== Number(checkText)) return null;
  return formatOperatorId(station as Station, cohort);
}
