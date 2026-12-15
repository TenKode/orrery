import type { Topology } from './topology';

/**
 * Shortest-latency routing. Routes depend only on which nodes are passable, so they are
 * cached by that set and recomputed only when a node goes down or comes back.
 */

export interface RouteTree {
  /** Previous node on the best path from the root, or -1. */
  readonly prev: readonly number[];
  /** Link used to reach each node from prev, or -1. */
  readonly via: readonly number[];
  /** Idle latency from the root, ms; Infinity when unreachable. */
  readonly cost: readonly number[];
}

/** Per-hop switching delay, ms. Also biases routing towards fewer hops. */
export const HOP_MS = 0.35;

export function shortestTree(topo: Topology, root: number, passable: (node: number) => boolean, linkOk: (link: number) => boolean = () => true): RouteTree {
  const n = topo.nodes.length;
  const cost = new Array<number>(n).fill(Infinity);
  const prev = new Array<number>(n).fill(-1);
  const via = new Array<number>(n).fill(-1);
  const done = new Array<boolean>(n).fill(false);
  if (!passable(root)) return { prev, via, cost };
  cost[root] = 0;
  // n is ~50: a linear scan beats a heap here.
  for (;;) {
    let v = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const c = cost[i] ?? Infinity;
      if (!done[i] && c < best) {
        best = c;
        v = i;
      }
    }
    if (v < 0) break;
    done[v] = true;
    for (const li of topo.adj[v] ?? []) {
      const l = topo.links[li];
      if (!l || !linkOk(li)) continue;
      const w = l.a === v ? l.b : l.a;
      if (done[w] || !passable(w)) continue;
      const c = best + l.baseLatency + HOP_MS;
      if (c < (cost[w] ?? Infinity)) {
        cost[w] = c;
        prev[w] = v;
        via[w] = li;
      }
    }
  }
  return { prev, via, cost };
}

/** Node path from the tree's root to `to`, inclusive; empty when unreachable. */
export function pathTo(tree: RouteTree, to: number): number[] {
  if (!Number.isFinite(tree.cost[to] ?? Infinity)) return [];
  const out = [to];
  let v = to;
  while ((tree.prev[v] ?? -1) >= 0) {
    v = tree.prev[v] ?? -1;
    out.push(v);
  }
  return out.reverse();
}

/** Link indices along a node path. */
export function linksOf(topo: Topology, path: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] ?? -1;
    const b = path[i] ?? -1;
    const li = (topo.adj[a] ?? []).find((x) => {
      const l = topo.links[x];
      return !!l && ((l.a === a && l.b === b) || (l.a === b && l.b === a));
    });
    if (li !== undefined) out.push(li);
  }
  return out;
}

/** Small cache of route trees keyed by root and the blocked set. */
export class RouteCache {
  private readonly trees = new Map<string, RouteTree>();
  constructor(private readonly topo: Topology) {}

  tree(root: number, blocked: ReadonlySet<number>, key: string, cut: ReadonlySet<number> = new Set()): RouteTree {
    const k = `${root}|${key}`;
    let t = this.trees.get(k);
    if (!t) {
      if (this.trees.size > 256) this.trees.clear();
      t = shortestTree(this.topo, root, (v) => !blocked.has(v), (li) => !cut.has(li));
      this.trees.set(k, t);
    }
    return t;
  }
}
