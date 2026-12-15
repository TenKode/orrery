import { DOCUMENTS } from '../content/documents';
import type { ArchiveDocument } from '../content/types';
import type { ClearanceLevel, Incident, Intercept } from './types';

/**
 * Archive access: lookup, search and redaction. Redacted words are removed here,
 * before anything reaches a view, so text above the reader's clearance never exists in the DOM.
 */

export type Segment =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'redacted'; readonly length: number; readonly level: ClearanceLevel | null }
  | { readonly kind: 'revealed'; readonly text: string; readonly level: ClearanceLevel };

export interface Paragraph {
  readonly quote: boolean;
  readonly segments: readonly Segment[];
}

const BY_ID = new Map(DOCUMENTS.map((d) => [d.id, d]));

/**
 * What the archive holds beyond its authored cases: incident reports and intercepts the
 * running world has filed, and documents LEDGER has released early (`unsealed:` flags).
 */
export interface ArchiveScope {
  readonly world?: { readonly incidents: readonly Incident[]; readonly intercepts: readonly Intercept[] };
  readonly flags?: readonly string[];
}

const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const hms = (ms: number) => new Date(ms).toISOString().slice(11, 19);

export function incidentDocument(inc: Incident): ArchiveDocument {
  return {
    id: inc.id,
    title: inc.title,
    type: 'incident',
    dept: 'AXIOM',
    clearance: inc.clearance,
    date: isoDate(inc.opened),
    caveat: 'AXIOM // AUTOMATIC',
    refs: [],
    body: `Filed by axiomd from the event timeline. Times are ORRERY-1 master clock, Z.

${inc.lines.map((l) => `> ${l}`).join('\n')}

Outcome: ${inc.outcome}

Opened ${hms(inc.opened)} Z, closed ${hms(inc.closed)} Z.`,
  };
}

export function interceptDocument(ic: Intercept): ArchiveDocument {
  const how = ic.encoding === 'plain' ? 'Recovered as plain text.' : `Recovered text is encoded (${ic.encoding.toUpperCase()}). It is reproduced as received; FOUNDRY has not been asked to decode it.`;
  return {
    id: ic.id,
    title: `Intercept, ${ic.station}, ${ic.freq} MHz`,
    type: 'intercept',
    dept: 'SIGHT',
    clearance: 1,
    date: isoDate(ic.time),
    caveat: 'SIGHT // RAW',
    refs: [],
    body: `Received at ${ic.station} on ${ic.freq} MHz at ${hms(ic.time)} Z and filed by sightrecv. ${how}

> ${ic.text}`,
  };
}

const live = new WeakMap<readonly Incident[], { intercepts: readonly Intercept[]; docs: readonly ArchiveDocument[]; byId: Map<string, ArchiveDocument> }>();

function liveOf(scope: ArchiveScope | undefined): { docs: readonly ArchiveDocument[]; byId: Map<string, ArchiveDocument> } | null {
  const w = scope?.world;
  if (!w || (w.incidents.length === 0 && w.intercepts.length === 0)) return null;
  const hit = live.get(w.incidents);
  if (hit && hit.intercepts === w.intercepts) return hit;
  const docs = [...DOCUMENTS, ...w.incidents.map(incidentDocument), ...w.intercepts.map(interceptDocument)];
  const entry = { intercepts: w.intercepts, docs, byId: new Map(docs.map((d) => [d.id, d])) };
  live.set(w.incidents, entry);
  return entry;
}

export function getDocument(id: string, scope?: ArchiveScope): ArchiveDocument | undefined {
  const key = id.toUpperCase();
  return BY_ID.get(key) ?? liveOf(scope)?.byId.get(key);
}

export function allDocuments(scope?: ArchiveScope): readonly ArchiveDocument[] {
  return liveOf(scope)?.docs ?? DOCUMENTS;
}

/** The clearance a document is read at: the reader's own, or the document's when LEDGER released it. */
export function readLevel(doc: ArchiveDocument, clearance: ClearanceLevel, flags: readonly string[] = []): ClearanceLevel {
  return doc.clearance > clearance && flags.includes(`unsealed:${doc.id}`) ? doc.clearance : clearance;
}

const MARK = /\[\[([1-5x]):([^\]]*)\]\]/g;

export function parseLine(line: string, clearance: ClearanceLevel): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of line.matchAll(MARK)) {
    const [whole, lvl, inner] = m;
    if (m.index > last) out.push({ kind: 'text', text: line.slice(last, m.index) });
    if (lvl === 'x') {
      out.push({ kind: 'redacted', length: Number(inner) || 8, level: null });
    } else {
      const level = Number(lvl) as ClearanceLevel;
      const text = inner ?? '';
      out.push(clearance >= level ? { kind: 'revealed', text, level } : { kind: 'redacted', length: text.length, level });
    }
    last = m.index + (whole?.length ?? 0);
  }
  if (last < line.length) out.push({ kind: 'text', text: line.slice(last) });
  return out;
}

/** Body as paragraphs. Returns null when the reader may not open the document at all. */
export function renderBody(doc: ArchiveDocument, clearance: ClearanceLevel): Paragraph[] | null {
  if (doc.clearance > clearance) return null;
  const paras: Paragraph[] = [];
  for (const block of doc.body.split(/\n\s*\n/)) {
    const lines = block.split('\n');
    if (lines.every((l) => l.startsWith('> '))) {
      for (const l of lines) paras.push({ quote: true, segments: parseLine(l.slice(2), clearance) });
    } else {
      paras.push({ quote: false, segments: parseLine(lines.join(' '), clearance) });
    }
  }
  return paras;
}

/** Plain text with redactions as solid blocks, for the terminal. */
export function plainText(paras: readonly Paragraph[]): string[] {
  return paras.map(
    (p) =>
      (p.quote ? '  > ' : '') +
      p.segments.map((s) => (s.kind === 'redacted' ? '█'.repeat(Math.max(3, s.length)) : s.text)).join(''),
  );
}

export interface SearchHit {
  readonly doc: ArchiveDocument;
  readonly readable: boolean;
  /** A short excerpt around the first match in readable text, or null. */
  readonly excerpt: string | null;
  readonly score: number;
}

/**
 * Search case numbers, titles, departments and readable body text. Material above the
 * reader's clearance matches on its header only, so search never leaks sealed words.
 */
export function search(query: string, clearance: ClearanceLevel, scope?: ArchiveScope): SearchHit[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits: SearchHit[] = [];
  for (const doc of allDocuments(scope)) {
    const level = readLevel(doc, clearance, scope?.flags);
    const readable = doc.clearance <= level;
    const header = `${doc.id} ${doc.title} ${doc.dept} ${doc.type} ${doc.date}`.toLowerCase();
    const body = readable ? plainText(renderBody(doc, level) ?? []).join(' ') : '';
    const bodyLower = body.toLowerCase();
    let score = 0;
    let first = -1;
    let ok = true;
    for (const t of terms) {
      const inHead = header.includes(t);
      const at = bodyLower.indexOf(t);
      if (!inHead && at < 0) {
        ok = false;
        break;
      }
      score += inHead ? 3 : 1;
      if (at >= 0 && (first < 0 || at < first)) first = at;
    }
    if (!ok) continue;
    const excerpt = first >= 0 ? excerptAt(body, first) : null;
    hits.push({ doc, readable, excerpt, score: terms.length === 0 ? 0 : score });
  }
  return hits.sort((a, b) => b.score - a.score || a.doc.date.localeCompare(b.doc.date));
}

function excerptAt(text: string, at: number): string {
  let start = Math.max(0, at - 40);
  // Start on a word boundary so the excerpt does not open mid-token.
  if (start > 0) {
    const space = text.indexOf(' ', start);
    if (space >= 0 && space < at) start = space + 1;
  }
  const end = Math.min(text.length, at + 80);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
}
