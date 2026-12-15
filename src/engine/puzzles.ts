import type { ChecksumPuzzle, Puzzle, RotorPuzzle, SignalPuzzle, SubstitutionPuzzle } from '../content/puzzles';
import { noise1 } from './rng';

/**
 * The mechanics of every cipher in the workbench. Ciphertexts are derived from the
 * plaintexts in content, and solutions are checked here, never in a view.
 */

const A = 65;
const isLetter = (c: string) => c >= 'A' && c <= 'Z';
const mod = (n: number, m: number) => ((n % m) + m) % m;

// ---------------------------------------------------------------- substitution

export function substitute(plain: string, alphabet: string): string {
  return [...plain].map((c) => (isLetter(c) ? (alphabet[c.charCodeAt(0) - A] ?? c) : c)).join('');
}

/** Applies a partial mapping (cipher letter -> plain letter); unmapped letters show as '_'. */
export function applyMapping(cipher: string, mapping: Readonly<Record<string, string>>): string {
  return [...cipher].map((c) => (isLetter(c) ? (mapping[c] ?? '_') : c)).join('');
}

export function letterCounts(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of text) if (isLetter(c)) out[c] = (out[c] ?? 0) + 1;
  return out;
}

export function substitutionCipher(p: SubstitutionPuzzle): string {
  return substitute(p.plain, p.alphabet);
}

// ---------------------------------------------------------------- running key

export function vigenere(text: string, key: string, decrypt = false): string {
  const k = key.toUpperCase().replace(/[^A-Z]/g, '');
  if (!k) return text;
  let i = 0;
  return [...text]
    .map((c) => {
      if (!isLetter(c)) return c;
      const shift = (k.charCodeAt(i++ % k.length) - A) * (decrypt ? -1 : 1);
      return String.fromCharCode(A + mod(c.charCodeAt(0) - A + shift, 26));
    })
    .join('');
}

// ---------------------------------------------------------------- rotors

/**
 * Three rotors: the fast one sets the starting shift, the middle one adds its value for
 * every letter enciphered, and the slow one adds its value once per 26 letters.
 */
export function rotor(text: string, rotors: readonly [number, number, number], decrypt = false): string {
  const [f, m, s] = rotors;
  let k = 0;
  return [...text]
    .map((c) => {
      if (!isLetter(c)) return c;
      const shift = f + m * k + s * Math.floor(k / 26);
      k++;
      return String.fromCharCode(A + mod(c.charCodeAt(0) - A + (decrypt ? -shift : shift), 26));
    })
    .join('');
}

export function rotorCipher(p: RotorPuzzle): string {
  return rotor(p.plain, p.rotors);
}

// ---------------------------------------------------------------- signal

const MORSE: Readonly<Record<string, string>> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
  N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
};

/** Key-down/key-up runs in Morse units: dot 1, dash 3, gap 1 within a letter, 3 between letters. */
export function morseRuns(word: string): { on: boolean; units: number }[] {
  const runs: { on: boolean; units: number }[] = [{ on: false, units: 4 }];
  [...word.toUpperCase()].forEach((ch, li) => {
    const code = MORSE[ch] ?? '';
    if (li > 0) runs.push({ on: false, units: 3 });
    [...code].forEach((sym, si) => {
      if (si > 0) runs.push({ on: false, units: 1 });
      runs.push({ on: true, units: sym === '.' ? 1 : 3 });
    });
  });
  runs.push({ on: false, units: 4 });
  return runs;
}

export const SIGNAL_RATE = 24;

/** The raw trace: Morse keying on a carrier, buried in noise. Deterministic per puzzle. */
export function signalSamples(p: SignalPuzzle): Float32Array {
  const runs = morseRuns(p.answer);
  const total = runs.reduce((a, r) => a + r.units, 0) * SIGNAL_RATE;
  const out = new Float32Array(total);
  let i = 0;
  const seed = [...p.id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
  for (const r of runs) {
    for (let k = 0; k < r.units * SIGNAL_RATE; k++, i++) {
      const hiss = (noise1(seed, 1, i * 0.9) - 0.5) * 2 * p.noise + (noise1(seed, 2, i * 0.13) - 0.5) * p.noise * 0.8;
      out[i] = (r.on ? 1 : 0) + hiss;
    }
  }
  return out;
}

/** A one-pole low-pass filter, then a threshold: what the operator's controls do. */
export function demodulate(samples: Float32Array, smoothing: number, threshold: number): boolean[] {
  const out: boolean[] = [];
  let y = 0;
  const a = Math.max(0.01, Math.min(1, 1 - smoothing));
  for (const x of samples) {
    y += a * (x - y);
    out.push(y > threshold);
  }
  return out;
}

/** Reads keyed runs back as Morse letters. Returns what can be read, '?' for anything unreadable. */
export function readMorse(keyed: readonly boolean[]): string {
  const runs: { on: boolean; n: number }[] = [];
  for (const k of keyed) {
    const last = runs.at(-1);
    if (last && last.on === k) last.n++;
    else runs.push({ on: k, n: 1 });
  }
  const unit = SIGNAL_RATE;
  let letter = '';
  let out = '';
  const flush = () => {
    if (!letter) return;
    const hit = Object.entries(MORSE).find(([, c]) => c === letter);
    out += hit ? hit[0] : '?';
    letter = '';
  };
  for (const r of runs) {
    if (r.on) {
      if (r.n < unit * 0.4) continue;
      letter += r.n < unit * 2 ? '.' : '-';
    } else if (r.n >= unit * 2) flush();
  }
  flush();
  return out;
}

// ---------------------------------------------------------------- checksum

export interface Block {
  readonly bytes: readonly number[];
  /** Stored checksum. */
  readonly sum: number;
}

const sum8 = (b: readonly number[]) => b.reduce((a, x) => (a + x) & 0xff, 0);

/** The dump as stored: 16-byte blocks with their checksums, one block damaged. */
export function checksumBlocks(p: ChecksumPuzzle): Block[] {
  const bytes = [...p.plain].map((c) => c.charCodeAt(0) & 0xff);
  const blocks: Block[] = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const b = bytes.slice(i, i + 16);
    while (b.length < 16) b.push(0);
    blocks.push({ bytes: b, sum: sum8(b) });
  }
  const bad = blocks[p.bad];
  if (bad) {
    const broken = bad.bytes.map((x, i) => (i % 5 === 2 ? x ^ 0x5a : x));
    blocks[p.bad] = { bytes: broken, sum: bad.sum };
  }
  return blocks;
}

export function blockOk(b: Block): boolean {
  return sum8(b.bytes) === b.sum;
}

// ---------------------------------------------------------------- checking

/** What the operator submits, by puzzle kind. */
export type Attempt =
  | { readonly kind: 'substitution'; readonly mapping: Readonly<Record<string, string>> }
  | { readonly kind: 'vigenere'; readonly key: string }
  | { readonly kind: 'rotor'; readonly rotors: readonly [number, number, number] }
  | { readonly kind: 'signal'; readonly word: string }
  | { readonly kind: 'checksum'; readonly block: number };

export function check(p: Puzzle, a: Attempt): boolean {
  if (p.kind !== a.kind) return false;
  switch (p.kind) {
    case 'substitution': {
      const m = (a as Extract<Attempt, { kind: 'substitution' }>).mapping;
      return applyMapping(substitutionCipher(p), m) === p.plain;
    }
    case 'vigenere': {
      const key = (a as Extract<Attempt, { kind: 'vigenere' }>).key;
      return vigenere(vigenere(p.plain, p.key), key, true) === p.plain;
    }
    case 'rotor': {
      const r = (a as Extract<Attempt, { kind: 'rotor' }>).rotors;
      return rotor(rotorCipher(p), r, true) === p.plain;
    }
    case 'signal':
      return (a as Extract<Attempt, { kind: 'signal' }>).word.trim().toUpperCase() === p.answer;
    case 'checksum':
      return (a as Extract<Attempt, { kind: 'checksum' }>).block === p.bad;
  }
}
