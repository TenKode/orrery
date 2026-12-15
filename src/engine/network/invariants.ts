import { TOPOLOGY } from './topology';
import { HOP_MS } from './routes';
import type { SimState } from '../types';
import { CORE_COUNT, CPU_HISTORY, LINK_FRAMES, PACKET_CAPACITY } from '../types';

/**
 * Consistency rules between the views' numbers. Throws on the first violation.
 * Used by tests every few thousand ticks, and available to development builds.
 */
export function assertNetworkInvariants(s: SimState): void {
  const n = s.net;
  const topo = TOPOLOGY;
  const fail = (msg: string) => {
    throw new Error(`network invariant: ${msg}`);
  };
  if (n.nodeLoad.length !== topo.nodes.length || n.nodeStatus.length !== topo.nodes.length) fail('node arrays sized to topology');
  if (n.linkLoad.length !== topo.links.length || n.linkLatency.length !== topo.links.length) fail('link arrays sized to topology');
  const deptSum = Object.values(n.deptMbps).reduce((a, b) => a + b, 0);
  if (n.foreignMbps < 0) fail('foreign traffic is never negative');
  if (Math.abs(deptSum + n.foreignMbps - n.totalMbps) > 1e-6 * Math.max(1, n.totalMbps)) fail(`departments and foreign traffic sum to total (${deptSum} + ${n.foreignMbps} vs ${n.totalMbps})`);
  for (const l of topo.links) {
    const mbps = n.linkMbps[l.index] ?? 0;
    const load = n.linkLoad[l.index] ?? 0;
    if (Math.abs(load - Math.min(1, mbps / l.capacity)) > 1e-9) fail(`link ${l.index} load matches its traffic`);
    if ((n.linkLatency[l.index] ?? 0) < l.baseLatency - 1e-9) fail(`link ${l.index} latency below propagation`);
  }
  for (const node of topo.nodes) {
    const st = n.nodeStatus[node.index];
    if ((st === 'down' || st === 'unreachable' || st === 'maint' || st === 'hidden') && (n.nodeLoad[node.index] ?? 0) > 0 && node.index !== topo.core) {
      fail(`dark node ${node.id} carries no traffic`);
    }
  }
  if (n.throughput.length > CPU_HISTORY) fail('throughput history capped');
  if (n.linkHist.length > LINK_FRAMES || n.latHist.length !== n.linkHist.length) fail('link history capped and paired');
  if (n.packets.length > PACKET_CAPACITY) fail('packets capped');
  for (const p of n.packets) {
    if (p.path[0] !== p.src || p.path.at(-1) !== p.dst) fail(`packet ${p.seq} path runs from src to dst`);
    if (p.latency < HOP_MS * (p.path.length - 1) - 1e-9) fail(`packet ${p.seq} latency covers its hops`);
  }
  // Process table and host meters agree.
  const procCores = s.procs.cpu.reduce((a, b) => a + b, 0) / 100;
  const hostCores = s.cpu.reduce((a, b) => a + b, 0);
  const saturated = s.cpu.some((c) => c >= 1);
  if (!saturated && Math.abs(procCores - hostCores) > 1e-6 * CORE_COUNT) fail(`process cpu sums to host cpu (${procCores} vs ${hostCores})`);
  const procMem = s.procs.mem.reduce((a, b) => a + b, 0);
  if (procMem > s.memUsedMiB) fail('resident memory covers the process table');
  if (s.procs.list.length !== s.procs.cpu.length || s.procs.list.length !== s.procs.mem.length) fail('process arrays aligned');
  if (new Set(s.procs.list.map((p) => p.pid)).size !== s.procs.list.length) fail('pids unique');
}
