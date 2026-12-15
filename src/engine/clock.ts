import type { Engine } from './engine';
import { MAX_CATCHUP_TICKS, TICK_MS } from './types';

export interface ClockHost {
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

/**
 * Drives an Engine from real time. Ticks are fixed-size; real elapsed time accumulates
 * and is converted into whole ticks, so timer jitter never changes simulation results.
 * While paused (tab hidden) nothing runs; on resume the missed time is replayed in one batch,
 * capped at MAX_CATCHUP_TICKS, so the world keeps moving while the operator is away.
 */
export class EngineClock {
  private handle: unknown = null;
  private last = 0;
  private acc = 0;
  private pausedAt: number | null = null;

  constructor(
    private readonly engine: Engine,
    private readonly host: ClockHost,
  ) {}

  get running(): boolean {
    return this.handle !== null;
  }

  start(): void {
    if (this.handle !== null) return;
    this.last = this.host.now();
    this.schedule();
  }

  stop(): void {
    if (this.handle !== null) this.host.clearTimer(this.handle);
    this.handle = null;
  }

  pause(): void {
    if (this.handle === null) return;
    this.pump();
    this.pausedAt = this.host.now();
    this.stop();
  }

  /** Returns the number of ticks replayed for the time spent paused. */
  resume(): number {
    if (this.pausedAt === null) return 0;
    const gap = this.host.now() - this.pausedAt;
    this.pausedAt = null;
    const ticks = Math.min(Math.floor(gap / TICK_MS), MAX_CATCHUP_TICKS);
    if (ticks > 0) {
      this.engine.step(ticks);
      const secs = Math.round((ticks * TICK_MS) / 1000);
      this.engine.dispatch({ type: 'log', src: 'clk', text: `link resumed after ${secs} s; replayed ${ticks} ticks` });
    }
    this.start();
    return ticks;
  }

  private schedule(): void {
    this.handle = this.host.setTimer(() => {
      this.pump();
      this.schedule();
    }, TICK_MS);
  }

  private pump(): void {
    const now = this.host.now();
    this.acc += Math.max(0, now - this.last);
    this.last = now;
    const ticks = Math.min(Math.floor(this.acc / TICK_MS), MAX_CATCHUP_TICKS);
    this.acc -= ticks * TICK_MS;
    if (this.acc > TICK_MS * MAX_CATCHUP_TICKS) this.acc = 0;
    if (ticks > 0) this.engine.step(ticks);
  }
}
