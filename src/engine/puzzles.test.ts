import { describe, expect, it } from 'vitest';
import { PUZZLES } from '../content/puzzles';
import type { ChecksumPuzzle, RotorPuzzle, SignalPuzzle, SubstitutionPuzzle, VigenerePuzzle } from '../content/puzzles';
import { Engine } from './engine';
import { applyMapping, blockOk, check, checksumBlocks, demodulate, readMorse, rotor, rotorCipher, signalSamples, substitutionCipher, vigenere } from './puzzles';
import type { EngineInit } from './types';

const byKind = <K extends string>(k: K) => PUZZLES.find((p) => p.kind === k);
const sub = byKind('substitution') as SubstitutionPuzzle;
const vig = byKind('vigenere') as VigenerePuzzle;
const rot = byKind('rotor') as RotorPuzzle;
const sig = byKind('signal') as SignalPuzzle;
const chk = byKind('checksum') as ChecksumPuzzle;

describe('ciphers', () => {
  it('every puzzle has a unique id and file', () => {
    expect(new Set(PUZZLES.map((p) => p.id)).size).toBe(PUZZLES.length);
    expect(new Set(PUZZLES.map((p) => p.file)).size).toBe(PUZZLES.length);
  });

  it('substitution: the alphabet is a permutation and the true mapping solves it', () => {
    expect([...sub.alphabet].sort().join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    const cipher = substitutionCipher(sub);
    expect(cipher).not.toBe(sub.plain);
    const mapping: Record<string, string> = {};
    [...sub.alphabet].forEach((c, i) => (mapping[c] = String.fromCharCode(65 + i)));
    expect(applyMapping(cipher, mapping)).toBe(sub.plain);
    expect(check(sub, { kind: 'substitution', mapping })).toBe(true);
    // The known first word alone is not enough.
    const partial = Object.fromEntries([...'QUIET'].map((p) => [sub.alphabet[p.charCodeAt(0) - 65]!, p]));
    expect(check(sub, { kind: 'substitution', mapping: partial })).toBe(false);
  });

  it('running key: only the right key reads', () => {
    const c = vigenere(vig.plain, vig.key);
    expect(vigenere(c, vig.key, true)).toBe(vig.plain);
    expect(check(vig, { kind: 'vigenere', key: 'hornvik' })).toBe(true);
    expect(check(vig, { kind: 'vigenere', key: 'KV' })).toBe(false);
  });

  it('rotors: the known header pins the fast and middle rotors', () => {
    const c = rotorCipher(rot);
    expect(rotor(c, rot.rotors, true)).toBe(rot.plain);
    expect(rotor(c, [rot.rotors[0], rot.rotors[1], 0], true).startsWith('QUIET HEADER')).toBe(true);
    expect(check(rot, { kind: 'rotor', rotors: [rot.rotors[0], rot.rotors[1], 0] })).toBe(false);
    expect(check(rot, { kind: 'rotor', rotors: rot.rotors })).toBe(true);
  });

  it('signal: readable with sensible filter settings, garbled without', () => {
    const s = signalSamples(sig);
    expect(readMorse(demodulate(s, 0.85, 0.5))).toBe(sig.answer);
    expect(readMorse(demodulate(s, 0, 0.5))).not.toBe(sig.answer);
    expect(check(sig, { kind: 'signal', word: ' answer ' })).toBe(true);
  });

  it('checksum: exactly the damaged block fails its checksum', () => {
    const blocks = checksumBlocks(chk);
    expect(blocks.filter((b) => !blockOk(b)).length).toBe(1);
    expect(blockOk(blocks[chk.bad]!)).toBe(false);
    expect(check(chk, { kind: 'checksum', block: chk.bad })).toBe(true);
    expect(check(chk, { kind: 'checksum', block: 0 })).toBe(false);
  });
});

const init: EngineInit = { seed: 9, operator: 'OQC-TR-202-51', session: 1, firstContact: 1_700_000_000_000, clearance: 2, flags: [], startTime: 1_700_000_000_000 };

describe('workbench intents', () => {
  it('solving sets a permanent flag; above clearance is refused', () => {
    const e = new Engine(init);
    const mapping: Record<string, string> = {};
    [...sub.alphabet].forEach((c, i) => (mapping[c] = String.fromCharCode(65 + i)));
    e.dispatch({ type: 'puzzle/solve', id: sub.id, attempt: { kind: 'substitution', mapping } });
    expect(e.getState().flags).toContain(`solved:${sub.id}`);
    e.dispatch({ type: 'puzzle/solve', id: vig.id, attempt: { kind: 'vigenere', key: vig.key } });
    expect(e.getState().flags).not.toContain(`solved:${vig.id}`);
  });

  it('hints are counted and lengthen the next review', () => {
    const e = new Engine({ ...init, clearance: 1, flags: ['read:/var/log/boot.log', 'read:~/.handover', 'doc:A', 'doc:B', 'doc:C'] });
    e.dispatch({ type: 'puzzle/hint', id: sub.id });
    expect(e.getState().flags.filter((f) => f.startsWith('hint:'))).toHaveLength(0);
    const f = new Engine({ ...init, flags: ['solved:x'] });
    f.dispatch({ type: 'puzzle/hint', id: sub.id });
    f.dispatch({ type: 'puzzle/hint', id: sub.id });
    f.dispatch({ type: 'puzzle/hint', id: sub.id });
    expect(f.getState().flags.filter((x) => x.startsWith(`hint:${sub.id}`))).toEqual([`hint:${sub.id}:1`, `hint:${sub.id}:2`]);
    e.dispatch({ type: 'clearance/request' });
    const r = e.getState().review;
    expect(r?.due).toBe(e.getState().tick + 80);
  });
});

describe('answering WARDEN', () => {
  it('a reply below OBSIDIAN goes nowhere; at OBSIDIAN it is answered', () => {
    const low = new Engine({ ...init, clearance: 2 });
    low.step(130);
    low.dispatch({ type: 'mail/reply', id: 'm:warden0', text: 'who are you' });
    expect(low.getState().flags).not.toContain('reply:warden');

    const e = new Engine({ ...init, clearance: 4 });
    e.step(130);
    e.dispatch({ type: 'mail/reply', id: 'm:warden0', text: 'who are you' });
    expect(e.getState().flags).toContain('reply:warden');
    e.step(80);
    const answer = e.getState().world.mail.find((m) => m.id === 'm:warden4');
    expect(answer?.body).toContain(`-- ${init.operator}`);
  });
});

describe('LACUNA', () => {
  it('sends one precursor at UMBRA, cleaned, and only once', () => {
    const e = new Engine({ ...init, clearance: 4 });
    e.dispatch({ type: 'lacuna/send', text: 'hello' });
    expect(e.getState().flags).not.toContain('lacuna:sent');
    const u = new Engine({ ...init, clearance: 5 });
    u.dispatch({ type: 'lacuna/send', text: '  it <was> me\n' });
    expect(u.getState().flags).toContain('lacuna:msg:IT WAS ME');
    u.dispatch({ type: 'lacuna/send', text: 'again' });
    expect(u.getState().flags.filter((f) => f.startsWith('lacuna:msg:'))).toHaveLength(1);
  });
});
