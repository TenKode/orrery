import type { ClearanceLevel } from '../engine/types';
import type { Department } from './types';

/**
 * Encrypted material the operator can work on in the Decryption workbench.
 * Plaintexts are written here; the engine derives every ciphertext from them, so the
 * puzzle and its answer can never drift apart.
 */

export type PuzzleKind = 'substitution' | 'vigenere' | 'rotor' | 'signal' | 'checksum';

interface Base {
  readonly id: string;
  readonly title: string;
  /** Where the file lives: a filesystem path or an archive case. */
  readonly file: string;
  readonly clearance: ClearanceLevel;
  readonly dept: Department;
  /** What the workbench says about the material before it is solved. */
  readonly brief: string;
  /** Two hints, gentle then plain. Each costs review time. */
  readonly hints: readonly [string, string];
  /** Shown once solved: what the operator now knows. */
  readonly after: string;
}

export interface SubstitutionPuzzle extends Base {
  readonly kind: 'substitution';
  readonly plain: string;
  /** Cipher alphabet: the letter that stands for A, B, C ... */
  readonly alphabet: string;
}

export interface VigenerePuzzle extends Base {
  readonly kind: 'vigenere';
  readonly plain: string;
  readonly key: string;
}

export interface RotorPuzzle extends Base {
  readonly kind: 'rotor';
  readonly plain: string;
  /** Fast, middle and slow rotor positions, 0..25. */
  readonly rotors: readonly [number, number, number];
}

export interface SignalPuzzle extends Base {
  readonly kind: 'signal';
  /** The word the pulse train spells in Morse. */
  readonly answer: string;
  /** Noise amplitude relative to the pulses. */
  readonly noise: number;
}

export interface ChecksumPuzzle extends Base {
  readonly kind: 'checksum';
  /** The repaired text, split into 16-byte blocks by the engine. */
  readonly plain: string;
  /** The block whose bytes were damaged. */
  readonly bad: number;
}

export type Puzzle = SubstitutionPuzzle | VigenerePuzzle | RotorPuzzle | SignalPuzzle | ChecksumPuzzle;

export const PUZZLES: readonly Puzzle[] = [
  {
    id: 'sub-hl',
    kind: 'substitution',
    title: 'Station HL duty note',
    file: '/var/spool/sight/hl-0412.sub',
    clearance: 2,
    dept: 'SIGHT',
    brief:
      'A duty officer at Station HL enciphered a note on a hand key rather than send it on the station link. Simple substitution: each letter stands for one other letter, the same way throughout.',
    hints: [
      'Every SIGHT header opens with the same word. The orientation document tells you what the Office calls itself.',
      'The first word is QUIET. After that, the commonest cipher letters are likely E, T and A.',
    ],
    plain:
      'QUIET HEADER STATION HL. THE NOISE ON THE RECEIVER HAS A PERIOD OF ELEVEN SECONDS. IT IS LOUDER WHEN TERMINAL T ELEVEN IS IN USE. I HAVE NOT WRITTEN THIS ANYWHERE THE STATION LINK CAN READ. OKONKWO.',
    alphabet: 'MZKWPRYDXCLQSHGOUVBEJNTFAI',
    after: 'Okonkwo connected the receiver noise at HL to terminal T-11, and kept it off the station link. Something on that link reads.',
  },
  {
    id: 'vig-reyes',
    kind: 'vigenere',
    title: 'Personnel dossier: REYES, Mira',
    file: 'PER-2019-0412',
    clearance: 3,
    dept: 'LEDGER',
    brief:
      'LEDGER sealed the dossier with a running key (Vigenere). Registrars choose a word from a case they filed. The key is a place name.',
    hints: ['The first case in the archive names the transmitter that keyed 11.04 seconds late. It was released to GRAPHITE.', 'The key is HORNVIK.'],
    key: 'HORNVIK',
    plain:
      'REYES, MIRA. LEDGER, MATCHING, THEN REGISTRAR DESK T ELEVEN. ENROLLED TWENTY NINETEEN. ASSESSMENT: METICULOUS, READS IN THE RIGHT ORDER. IN TWENTY TWENTY FIVE SHE EXTENDED THE INTERVAL SERIES BY HAND AND ARRIVED AT THE CONVERGENCE DATE WITHOUT BEING TOLD IT. SHE ASKED WHY THE DATE WAS NOT A DATE IN THE PAST. SHE THEN ASKED WHO WOULD BE SITTING AT T ELEVEN ON THAT DATE. RELEASED BY THE DIRECTORATE ON THE SECOND OF NOVEMBER. NOTE BY AXIOM: SHE DID NOT LEAVE THE BUILDING BY ANY DOOR WE WATCH.',
    after: 'Reyes computed the convergence date herself, and asked who would be at T-11 on it. Then she was released, and nobody saw her leave.',
  },
  {
    id: 'rotor-tallow',
    kind: 'rotor',
    title: 'TALLOW transmit log',
    file: '/ledger/foundry/tallow-tx.rot',
    clearance: 3,
    dept: 'FOUNDRY',
    brief:
      'FOUNDRY sent TALLOW traffic on SIGHT equipment, so every message carries the SIGHT header. Their machine has three rotors: fast, middle and slow. Set them so the text begins with the header.',
    hints: ['SIGHT headers begin QUIET. The fast rotor sets the first letter; the middle rotor sets how each letter after it moves.', 'Fast 7, middle 11, slow 4.'],
    rotors: [7, 11, 4],
    plain:
      'QUIET HEADER FOUNDRY TALLOW. TRANSMIT LOG TWENTY OH NINE NOVEMBER FOURTEEN. CARRIER FOUR POINT ONE MEGAHERTZ FROM FDY LAB AT ZERO TWO FIVE ONE. MESSAGE SENT: ONE WORD, CONTINUITY. NO REPLY EXPECTED. LEDGER LATER MATCHED THIS TRANSMISSION TO AN INTERCEPT HEARD AT KV IN NINETEEN NINETY. LUND.',
    after: 'FOUNDRY transmitted CONTINUITY in 2009. KV heard it in 1990. TALLOW did not fail: it was received nineteen years before it was sent.',
  },
  {
    id: 'sig-0011',
    kind: 'signal',
    title: 'Raw carrier, capture 0011',
    file: '/var/spool/sight/carrier-0011.raw',
    clearance: 4,
    dept: 'SIGHT',
    brief:
      'A precursor carrier with keying on it, which precursors never have. Filter the noise, set the threshold, and read the pulse widths as Morse: short is a dot, long is a dash, a long gap ends a letter.',
    hints: ['Lower the filter until the pulses stop splitting, then raise the threshold until the noise floor disappears.', 'The word is six letters, and it is something you were asked to do.'],
    answer: 'ANSWER',
    noise: 0.55,
    after: 'The carrier spells ANSWER. Someone expects a reply, and knows which terminal will send it.',
  },
  {
    id: 'chk-core',
    kind: 'checksum',
    title: 'Core dump, pid 1104',
    file: '/tmp/core.1104',
    clearance: 4,
    dept: 'AXIOM',
    brief: 'The dump is stored in 16-byte blocks, each with a one-byte checksum (sum of the block, modulo 256). One block does not match its checksum. Find it and restore it.',
    hints: ['Compare each block with the checksum printed at the end of its row.', 'It is block 7, counting from zero.'],
    bad: 7,
    plain:
      'core dumped 1983-10-14 02:51:06 by pid 1104 (wardend). if you are reading this you repaired the block i broke on purpose. the process that wrote this is still running. its pid is the lead. it is waiting for the terminal to answer. -- w',
    after: 'wardend dumped this core on the night of the first recording, and broke one block on purpose so that only a careful reader would get through. It is waiting for T-11 to answer.',
  },
];

export function puzzleById(id: string): Puzzle | undefined {
  return PUZZLES.find((p) => p.id === id);
}

export function puzzleForFile(file: string): Puzzle | undefined {
  const f = file.toUpperCase();
  return PUZZLES.find((p) => p.file.toUpperCase() === f || p.file.toUpperCase().endsWith(`/${f}`) || p.id.toUpperCase() === f);
}
