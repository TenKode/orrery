import { PROCESSES } from '../../content/network';
import { linksOf, pathTo, HOP_MS } from '../network/routes';
import type { TopoNode } from '../network/topology';
import { TOPOLOGY } from '../network/topology';
import { blockedOf, DEPARTMENTS, treeFrom } from '../subsystems/network';
import type { SimState } from '../types';
import { CLEARANCE_NAMES, TICK_MS } from '../types';
import { splitFlags } from './parser';
import type { Command, Io, ShellEnv } from './types';

/**
 * Commands that read the network and process table. Like every command they only read the
 * snapshot and return intents; the engine applies kills and isolation with the same rules.
 */

const topo = TOPOLOGY;
const pad2 = (n: number) => n.toString().padStart(2, '0');
const hms = (ms: number) => {
  const d = new Date(ms);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
};
const latlon = (n: TopoNode) => `${Math.abs(n.lat).toFixed(2)}${n.lat >= 0 ? 'N' : 'S'} ${Math.abs(n.lon).toFixed(2)}${n.lon >= 0 ? 'E' : 'W'}`;
const ms = (v: number) => (v >= 100 ? v.toFixed(0) : v.toFixed(2));

function findNode(arg: string | undefined): TopoNode | undefined {
  if (!arg) return undefined;
  const key = arg.toUpperCase();
  const i = topo.index(key) ?? topo.nodes.find((n) => n.id.endsWith(`-${key}`))?.index;
  return i === undefined ? undefined : topo.nodes[i];
}

function netdUp(s: SimState): boolean {
  return s.procs.list.some((p) => p.name === 'netd');
}

/** Validates a node argument; prints the reason and returns undefined when it cannot be used. */
function target(cmd: string, arg: string | undefined, env: ShellEnv, io: Io): TopoNode | undefined {
  if (!arg) {
    io.err(`usage: ${cmd} <node>`);
    return undefined;
  }
  if (!netdUp(env.state)) {
    io.err(`${cmd}: netd not running; node table unavailable until the watchdog restarts it`);
    return undefined;
  }
  const node = findNode(arg);
  if (!node || status(env.state, node.index) === 'hidden') {
    io.err(`${cmd}: ${arg}: unknown host`);
    return undefined;
  }
  if (node.clearance > env.state.clearance) {
    io.err(`${cmd}: ${node.id}: permission denied (requires C${node.clearance} ${CLEARANCE_NAMES[node.clearance]})`);
    io.out('attempt recorded by axiomd', 'dim');
    io.intent({ type: 'access/denied', target: `node:${node.id}` });
    return undefined;
  }
  return node;
}

function bar(v: number, w: number): string {
  const n = Math.max(0, Math.min(w, Math.round(v * w)));
  return `[${'#'.repeat(n).padEnd(w, '.')}]`;
}

function status(s: SimState, i: number): string {
  return s.net.nodeStatus[i] ?? 'up';
}

export const NET_COMMANDS: readonly Command[] = [
  {
    name: 'ps',
    usage: 'ps [-s cpu|mem]',
    summary: 'list mainframe processes',
    detail: 'Names longer than 15 characters are truncated by the kernel.\n-s cpu   sort by processor use\n-s mem   sort by resident memory',
    run(args, env, io) {
      const s = env.state;
      const { rest } = splitFlags(args);
      const sort = args.includes('-s') ? rest[0] : undefined;
      const rows = s.procs.list.map((p, i) => ({ p, cpu: s.procs.cpu[i] ?? 0, mem: s.procs.mem[i] ?? 0 }));
      if (sort === 'cpu') rows.sort((a, b) => b.cpu - a.cpu);
      else if (sort === 'mem') rows.sort((a, b) => b.mem - a.mem);
      else rows.sort((a, b) => a.p.pid - b.p.pid);
      const narrow = (env.cols ?? 80) < 60;
      io.out(narrow ? '  PID OWNER     %CPU    RSS COMMAND' : '  PID OWNER        %CPU    RSS MiB  START     COMMAND', 'dim');
      for (const { p, cpu, mem } of rows) {
        const owner = p.owner === 'none' ? '?' : p.owner.toLowerCase();
        const start = p.since < 0 ? 'boot    ' : hms(s.time - (s.tick - p.since) * TICK_MS);
        const name = p.name.slice(0, 15);
        io.out(
          narrow
            ? `${String(p.pid).padStart(5)} ${owner.slice(0, 8).padEnd(8)} ${cpu.toFixed(1).padStart(6)} ${String(mem).padStart(6)} ${name}`
            : `${String(p.pid).padStart(5)} ${owner.padEnd(11)} ${cpu.toFixed(1).padStart(6)} ${String(mem).padStart(10)}  ${start}  ${name}`,
          p.owner === 'none' ? 'hi' : 'normal',
        );
      }
      const pending = s.procs.respawn.map((r) => PROCESSES[r.def]?.name).filter(Boolean);
      if (pending.length) io.out(`watchdog: restart pending for ${pending.join(', ')}`, 'warn');
    },
  },
  {
    name: 'kill',
    usage: 'kill <pid|name>',
    summary: 'stop a process',
    detail: 'Processes under the watchdog are restarted after a delay. Others stay down,\nand some decisions are remembered by AXIOM. Requires C2 for mainframe services.',
    completes: 'proc',
    run(args, env, io) {
      const s = env.state;
      const arg = args[0];
      if (!arg) return io.err('usage: kill <pid|name>');
      const proc = /^\d+$/.test(arg) ? s.procs.list.find((p) => p.pid === Number(arg)) : s.procs.list.find((p) => p.name === arg);
      if (!proc) return io.err(`kill: ${arg}: no such process`);
      const def = PROCESSES[proc.def];
      io.intent({ type: 'proc/kill', pid: proc.pid });
      if (!def) return;
      if (def.owner === 'none') {
        io.err(`kill: (${proc.pid}) ${proc.name}: process has no owner; signal not delivered`);
        return;
      }
      if (def.kill === 'no') return io.err(`kill: (${proc.pid}) ${proc.name}: operation not permitted`);
      if (s.clearance < 2) {
        io.err(`kill: (${proc.pid}) ${proc.name}: permission denied (requires C2 ${CLEARANCE_NAMES[2]})`);
        io.out('attempt recorded by axiomd', 'dim');
        return;
      }
      io.out(`sent SIGTERM to ${proc.pid} (${proc.name})`, proc.name === 'axiomd' ? 'crit' : 'normal');
      if (def.kill === 'watchdog') io.out('watchdog: restart scheduled', 'dim');
      if (proc.name === 'axiomd') io.out('internal audit is offline. this has been noticed.', 'crit');
    },
  },
  {
    name: 'netstat',
    usage: 'netstat [-n | -l]',
    summary: 'network traffic summary',
    detail: '-n   node table\n-l   every link, busiest first',
    run(args, env, io) {
      const s = env.state;
      const n = s.net;
      const { flags } = splitFlags(args);
      if (flags.has('n')) {
        io.out('NODE          KIND      DEPT          STATUS        LOAD', 'dim');
        for (const node of topo.nodes) {
          if (status(s, node.index) === 'hidden') continue;
          const hidden = node.clearance > s.clearance;
          const st = status(s, node.index);
          io.out(
            `${node.id.padEnd(13)} ${node.kind.padEnd(9)} ${(hidden ? '--' : node.dept).padEnd(13)} ${st.padEnd(12)} ${bar(n.nodeLoad[node.index] ?? 0, 10)}`,
            st === 'down' || st === 'unreachable' ? 'warn' : st === 'maint' ? 'dim' : 'normal',
          );
        }
        return;
      }
      const counts = new Map<string, number>();
      for (const st of n.nodeStatus) counts.set(st, (counts.get(st) ?? 0) + 1);
      io.out(`ORRERY network at ${hms(s.time)} Z`, 'hi');
      const known = topo.nodes.length - (counts.get('hidden') ?? 0);
      counts.delete('hidden');
      io.out(`  nodes      ${known}: ${[...counts].map(([k, v]) => `${v} ${k}`).join(', ')}`);
      io.out(`  links      ${topo.links.length}`);
      io.out(`  delivered  ${n.totalMbps.toFixed(1)} Mbit/s${n.lostMbps > 0.05 ? `, lost ${n.lostMbps.toFixed(1)} Mbit/s` : ''}`, n.lostMbps > 5 ? 'warn' : 'normal');
      if (n.maint) io.out(`  maint      ${topo.nodes[n.maint.node]?.id ?? '?'} until ${hms(n.maint.until)} Z`, 'dim');
      io.out();
      io.out('  DEPT          Mbit/s', 'dim');
      const barW = (env.cols ?? 80) < 60 ? 14 : 24;
      for (const d of DEPARTMENTS) io.out(`  ${d.padEnd(12)} ${n.deptMbps[d].toFixed(1).padStart(7)}  ${bar(n.totalMbps > 0 ? n.deptMbps[d] / n.totalMbps : 0, barW)}`);
      if (n.foreignMbps > 0) io.out(`  ${'(no owner)'.padEnd(12)} ${n.foreignMbps.toFixed(1).padStart(7)}  ${bar(n.foreignMbps / Math.max(1e-9, n.totalMbps), barW)}`, 'crit');
      io.out();
      const order = topo.links.map((l) => l.index).sort((a, b) => (n.linkLoad[b] ?? 0) - (n.linkLoad[a] ?? 0));
      const show = flags.has('l') ? order : order.slice(0, 8);
      const narrow = (env.cols ?? 80) < 72;
      io.out(narrow ? '  LINK                       LOAD    LAT ms' : '  LINK                         MEDIUM     LOAD          LATENCY', 'dim');
      for (const li of show) {
        const l = topo.links[li];
        if (!l) continue;
        const name = `${topo.nodes[l.a]?.id ?? '?'} - ${topo.nodes[l.b]?.id ?? '?'}`;
        const load = n.linkLoad[li] ?? 0;
        io.out(
          narrow
            ? `  ${name.slice(0, 25).padEnd(25)} ${`${Math.round(load * 100)}%`.padStart(5)} ${ms(n.linkLatency[li] ?? 0).padStart(8)}`
            : `  ${name.padEnd(28)} ${l.medium.padEnd(10)} ${bar(load, 10)} ${ms(n.linkLatency[li] ?? 0).padStart(7)} ms`,
        );
      }
      if (!flags.has('l')) io.out(`  (${topo.links.length - show.length} more; netstat -l)`, 'dim');
    },
  },
  {
    name: 'connect',
    usage: 'connect <node>',
    summary: 'open a session on a network node',
    detail: 'Node names can be shortened to their last part: connect KV.',
    minClearance: 2,
    completes: 'node',
    run(args, env, io) {
      const s = env.state;
      const node = target('connect', args[0], env, io);
      if (!node) return;
      const st = status(s, node.index);
      if (node.index === topo.core) return io.out('connect: already connected to ORRERY-1 (T-11, rack 11)', 'dim');
      if (st === 'down') return io.err(`connect: ${node.id}: no route to host (isolated)`);
      if (st === 'maint' && s.net.maint) return io.err(`connect: ${node.id}: connection refused (scheduled maintenance until ${hms(s.net.maint.until)} Z)`);
      const tree = treeFrom(topo.core, blockedOf(s));
      const path = pathTo(tree, node.index);
      if (path.length === 0) return io.err(`connect: ${node.id}: no route to host`);
      let rtt = 0;
      for (const li of linksOf(topo, path)) rtt += 2 * (s.net.linkLatency[li] ?? 0);
      rtt += 2 * HOP_MS * (path.length - 1);
      io.out(`Trying ${node.id} via ${path.map((i) => topo.nodes[i]?.id ?? '?').join(' > ')} ...`, 'dim');
      io.out(`Connected (round trip ${ms(rtt)} ms).`, 'dim');
      io.out();
      if (node.kind === 'unknown') {
        io.out('T-11 RECV  // channel key accepted', 'hi');
        io.out('  there is no commissioning record for this host.');
        io.out('  it already had a session open for T-11. it was waiting.');
        io.out(`  mirrored 3 files to ~/recv`, 'warn');
        io.out();
        io.out('Connection closed by foreign host.', 'dim');
        io.intent({ type: 'net/connect', node: node.id });
        return;
      }
      io.out(`${node.id}   ${node.name}`, 'hi');
      io.out(`  department   ${node.dept.padEnd(14)} commissioned ${node.since}`);
      io.out(`  status       ${st.padEnd(14)} load ${Math.round((s.net.nodeLoad[node.index] ?? 0) * 100)}% of ${node.capacity} Mbit/s`);
      io.out(`  position     ${latlon(node)}`);
      const links = (topo.adj[node.index] ?? []).map((li) => topo.links[li]).filter((l) => l !== undefined);
      io.out(`  links        ${links.map((l) => `${topo.nodes[l.a === node.index ? l.b : l.a]?.id ?? '?'} (${l.medium})`).join(', ')}`);
      if (node.note) io.out(`  note         ${node.note}`);
      if (node.docs.length) io.out(`  cases        ${node.docs.join(', ')}`);
      io.out();
      io.out('Connection closed by foreign host.', 'dim');
      io.intent({ type: 'net/connect', node: node.id });
    },
  },
  {
    name: 'trace',
    usage: 'trace <node>',
    summary: 'trace the route to a node',
    minClearance: 2,
    completes: 'node',
    run(args, env, io) {
      const s = env.state;
      const node = target('trace', args[0], env, io);
      if (!node) return;
      io.intent({ type: 'flag', flag: 'cmd:trace' });
      const st = status(s, node.index);
      io.out(`trace to ${node.id} (${node.name}), 30 hops max`, 'dim');
      if (st === 'down' || st === 'maint') {
        io.out(`  1  ORRERY-1          ${ms(HOP_MS).padStart(8)} ms`);
        io.out('  2  * * *');
        io.err(`trace: ${node.id}: ${st === 'down' ? 'host isolated' : 'host in scheduled maintenance'}`);
        return;
      }
      const path = pathTo(treeFrom(topo.core, blockedOf(s)), node.index);
      if (path.length === 0) {
        io.out('  1  * * *');
        return io.err(`trace: ${node.id}: no route to host`);
      }
      const links = linksOf(topo, path);
      let acc = 0;
      path.forEach((v, i) => {
        if (i > 0) acc += (s.net.linkLatency[links[i - 1] ?? -1] ?? 0) + HOP_MS;
        const hop = topo.nodes[v];
        const l = i > 0 ? topo.links[links[i - 1] ?? -1] : undefined;
        io.out(`${String(i + 1).padStart(3)}  ${(hop?.id ?? '?').padEnd(14)} ${ms(acc + HOP_MS).padStart(8)} ms   ${l ? `${l.medium}, ${Math.round(l.km)} km` : 'local'}`);
      });
      io.out(`${path.length} hops, ${ms(acc)} ms one way`, 'dim');
    },
  },
  {
    name: 'isolate',
    usage: 'isolate <node> --confirm',
    summary: 'cut a node off the network permanently',
    detail: 'Isolation is recorded against your operator number and cannot be reversed from T-11.',
    minClearance: 2,
    completes: 'node',
    run(args, env, io) {
      const { flags, rest } = splitFlags(args);
      const node = target('isolate', rest[0], env, io);
      if (!node) return;
      if (node.index === topo.core) return io.err('isolate: refusing to isolate ORRERY-1 from itself');
      if (status(env.state, node.index) === 'down') return io.err(`isolate: ${node.id}: already isolated`);
      if (!flags.has('confirm')) {
        io.out(`isolate: ${node.id} (${node.name}) will be cut off from every link.`, 'warn');
        io.out('Traffic it originates will be lost; traffic through it will reroute.', 'warn');
        io.out('This cannot be undone from T-11. Repeat with --confirm to proceed.', 'warn');
        return;
      }
      io.intent({ type: 'net/isolate', node: node.id });
      io.out(`netd: ${node.id} isolated. Routes recomputed.`, 'crit');
    },
  },
];

/** Completion candidates for node and process arguments. */
export function nodeIds(s: SimState): string[] {
  return topo.nodes.filter((n) => n.clearance <= s.clearance && s.net.nodeStatus[n.index] !== 'hidden').map((n) => n.id);
}

export function procNames(s: SimState): string[] {
  return s.procs.list.map((p) => p.name);
}
