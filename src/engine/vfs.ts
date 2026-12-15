import { buildFilesystem, homeName } from '../content/filesystem';
import type { FsContext, FsDir, FsFile, FsNode } from '../content/types';
import type { ClearanceLevel } from './types';

/** Path handling and permission checks over the content filesystem. */

export function homeOf(operator: string): string {
  return `/home/${homeName(operator)}`;
}

export function normalize(path: string, cwd: string, home: string): string {
  let p = path.trim();
  if (p === '~' || p.startsWith('~/')) p = home + p.slice(1);
  const abs = p.startsWith('/') ? p : `${cwd}/${p}`;
  const parts: string[] = [];
  for (const seg of abs.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return '/' + parts.join('/');
}

/** Display form of an absolute path, with the home directory as "~". */
export function tilde(path: string, home: string): string {
  if (path === home) return '~';
  if (path.startsWith(home + '/')) return '~' + path.slice(home.length);
  return path;
}

export type Lookup =
  | { readonly ok: true; readonly node: FsNode; readonly path: string }
  | { readonly ok: false; readonly error: 'missing' | 'denied' | 'notdir'; readonly path: string; readonly need?: ClearanceLevel };

function exists(n: FsNode, flags: readonly string[]): boolean {
  return !n.requires || flags.includes(n.requires);
}

export class Vfs {
  private readonly root: FsDir;

  constructor(
    readonly operator: string,
    commands: readonly string[],
  ) {
    // Content functions read the live context at read time; the tree shape is fixed per operator.
    const shapeCtx: FsContext = { operator, home: homeOf(operator), session: 0, firstContact: 0, time: 0, clearance: 1, flags: [] };
    this.root = buildFilesystem(shapeCtx, commands);
  }

  get home(): string {
    return homeOf(this.operator);
  }

  /**
   * Walks to a path. Directories above clearance cannot be entered; a file above clearance
   * is found (so ls can list it) but reports denied when read.
   */
  lookup(path: string, clearance: ClearanceLevel, flags: readonly string[] = []): Lookup {
    const parts = path.split('/').filter(Boolean);
    let node: FsNode = this.root;
    let walked = '';
    for (const part of parts) {
      if (node.kind !== 'dir') return { ok: false, error: 'notdir', path: walked };
      if ((node.clearance ?? 1) > clearance) return { ok: false, error: 'denied', path: walked || '/', need: node.clearance ?? 1 };
      const next: FsNode | undefined = node.children.find((c) => c.name === part && exists(c, flags));
      walked += '/' + part;
      if (!next) return { ok: false, error: 'missing', path: walked };
      node = next;
    }
    return { ok: true, node, path: '/' + parts.join('/') };
  }

  /** Children visible to a listing. Hidden entries need `all`. */
  list(dir: FsDir, all: boolean, flags: readonly string[] = []): FsNode[] {
    return dir.children.filter((c) => exists(c, flags) && (all || !(c.hidden || c.name.startsWith('.'))));
  }

  read(file: FsFile, ctx: FsContext): string {
    return typeof file.content === 'function' ? file.content(ctx) : file.content;
  }
}
