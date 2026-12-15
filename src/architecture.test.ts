import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Architectural boundaries, enforced by reading import statements:
 *   engine/  imports only engine/ and content/ (no React, no DOM layers)
 *   content/ is data: it imports only content/ and engine types
 *   ui/      imports nothing from engine/, os/ or apps/ (pure presentation)
 *   apps/X   never imports apps/Y
 *   os/      reaches applications only through the registry (apps/index.ts)
 *   nothing  at runtime talks to the network
 */

const SRC = resolve(import.meta.dirname);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}

const IMPORT = /^\s*(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]/gm;

function imports(file: string): { spec: string; target: string | null }[] {
  const text = readFileSync(file, 'utf8');
  const out: { spec: string; target: string | null }[] = [];
  for (const m of text.matchAll(IMPORT)) {
    const spec = m[1] ?? m[2];
    if (!spec) continue;
    const target = spec.startsWith('.') ? relative(SRC, resolve(file, '..', spec)) : null;
    out.push({ spec, target });
  }
  return out;
}

const all = files(SRC).filter((f) => !f.endsWith('.test.ts') && !f.endsWith('.test.tsx'));
const rel = (f: string) => relative(SRC, f).split(sep).join('/');
const area = (p: string) => p.split(/[\\/]/)[0] ?? '';

describe('architecture', () => {
  it('engine/ is self-contained and framework-free', () => {
    const bad: string[] = [];
    for (const f of all.filter((f) => rel(f).startsWith('engine/'))) {
      for (const { spec, target } of imports(f)) {
        if (target === null || (area(target) !== 'engine' && area(target) !== 'content')) bad.push(`${rel(f)} -> ${spec}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('content/ is data: no behaviour imported from the engine', () => {
    const bad: string[] = [];
    for (const f of all.filter((f) => rel(f).startsWith('content/'))) {
      const text = readFileSync(f, 'utf8');
      for (const { spec, target } of imports(f)) {
        if (!target || (area(target) !== 'content' && area(target) !== 'engine')) bad.push(`${rel(f)} -> ${spec}`);
        else if (area(target) === 'engine' && !new RegExp(`import type [^;]*['"]${spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]`).test(text))
          bad.push(`${rel(f)} -> ${spec} (must be import type)`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('ui/ depends on nothing but itself and React', () => {
    const bad: string[] = [];
    for (const f of all.filter((f) => rel(f).startsWith('ui/'))) {
      for (const { spec, target } of imports(f)) {
        if (target ? area(target) !== 'ui' : spec !== 'react') bad.push(`${rel(f)} -> ${spec}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('applications never import each other', () => {
    const bad: string[] = [];
    for (const f of all.filter((f) => /^apps\/[^/]+\//.test(rel(f)))) {
      const own = rel(f).split('/')[1];
      for (const { spec, target } of imports(f)) {
        const parts = target?.split(/[\\/]/) ?? [];
        if (parts[0] === 'apps' && parts.length > 2 && parts[1] !== own) bad.push(`${rel(f)} -> ${spec}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('os/ reaches applications only through the registry', () => {
    const bad: string[] = [];
    for (const f of all.filter((f) => rel(f).startsWith('os/'))) {
      for (const { spec, target } of imports(f)) {
        if (target && area(target) === 'apps' && target.split(/[\\/]/).join('/') !== 'apps') bad.push(`${rel(f)} -> ${spec}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('no source file opens a network connection', () => {
    const net = /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|RTCPeerConnection)\s*\(/;
    const offenders = all.filter((f) => net.test(readFileSync(f, 'utf8'))).map(rel);
    expect(offenders).toEqual([]);
  });
});
