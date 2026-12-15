import type { KeyValueStore, LoadResult, NvramData } from './persistence';
import { load, purge, save } from './persistence';

type Listener = () => void;

/**
 * Live handle on the persisted record. Updates are applied in memory immediately
 * and written to storage after a short debounce, plus on demand via flush().
 */
export class Nvram {
  private data: NvramData;
  private dirty = false;
  private purged = false;
  private timer: unknown = null;
  private readonly listeners = new Set<Listener>();
  private readonly commitListeners = new Set<(bytes: number) => void>();
  readonly loaded: LoadResult;

  constructor(
    private readonly store: KeyValueStore,
    now: number,
    entropy: number,
    private readonly timers: { set(fn: () => void, ms: number): unknown; clear(h: unknown): void },
    private readonly debounceMs = 1000,
  ) {
    this.loaded = load(store, now, entropy);
    this.data = this.loaded.data;
  }

  get(): NvramData {
    return this.data;
  }

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  /** Called after each successful write with the record size in bytes. */
  onCommit(l: (bytes: number) => void): () => void {
    this.commitListeners.add(l);
    return () => {
      this.commitListeners.delete(l);
    };
  }

  getSnapshot = (): NvramData => this.data;

  update(fn: (d: NvramData) => NvramData): void {
    if (this.purged) return;
    const next = fn(this.data);
    if (next === this.data) return;
    this.data = next;
    this.dirty = true;
    for (const l of this.listeners) l();
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = this.timers.set(() => {
      this.timer = null;
      this.flush();
    }, this.debounceMs);
  }

  /** Writes pending changes now. Returns false if storage refused the write. */
  flush(): boolean {
    if (!this.dirty || this.purged) return true;
    const ok = save(this.store, this.data);
    if (ok) {
      this.dirty = false;
      const bytes = JSON.stringify(this.data).length;
      for (const l of this.commitListeners) l(bytes);
    }
    return ok;
  }

  /** Erases the stored record. The handle then refuses further writes until the page reloads. */
  purge(): void {
    this.purged = true;
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
    this.dirty = false;
    purge(this.store);
  }
}
