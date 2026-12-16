import type { AudioSettings } from '../../engine';
import type { Cue } from './cues';

/**
 * Procedural sound: everything is synthesised, nothing is downloaded. Four buses under a
 * master: interface (keys, windows), ambience (the machine room), signals (carriers, the
 * second clock) and alerts. The context is created on the first user gesture after sound is
 * enabled, because browsers refuse to start audio before one.
 */

type Bus = 'interface' | 'ambience' | 'signals' | 'alerts';
export type UiSound = 'key' | 'enter' | 'open' | 'close' | 'error';

const BUS_OF: Readonly<Record<Cue, Bus>> = {
  notice: 'interface',
  mail: 'interface',
  warden: 'signals',
  precursor: 'signals',
  transmission: 'signals',
  granted: 'interface',
  denied: 'alerts',
  alert: 'alerts',
  lockdown: 'alerts',
};

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buses = new Map<Bus, GainNode>();
  private hum: { stop(): void } | null = null;
  private noise: AudioBuffer | null = null;
  private settings: AudioSettings;
  private lastKey = 0;
  private drone: { stop(): void } | null = null;

  constructor(settings: AudioSettings) {
    this.settings = settings;
  }

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  /** Applies new settings; starting needs a user gesture, so it is deferred to `unlock`. */
  configure(settings: AudioSettings): void {
    this.settings = settings;
    if (!settings.enabled) {
      this.stopAmbience();
      void this.ctx?.suspend();
      return;
    }
    if (this.ctx) {
      void this.ctx.resume();
      this.applyGains();
      this.startAmbience();
    }
  }

  /** Called from a user gesture. Creates or resumes the context if sound is on. */
  unlock(): void {
    if (!this.settings.enabled) return;
    if (!this.ctx) {
      const Ctor = window.AudioContext as typeof AudioContext | undefined;
      if (!Ctor) return;
      this.ctx = new Ctor({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      // A gentle limiter keeps stacked cues from clipping.
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      this.master.connect(comp).connect(this.ctx.destination);
      for (const b of ['interface', 'ambience', 'signals', 'alerts'] as const) {
        const g = this.ctx.createGain();
        g.connect(this.master);
        this.buses.set(b, g);
      }
      this.noise = this.makeNoise(2);
      this.applyGains();
    }
    void this.ctx.resume();
    this.startAmbience();
  }

  dispose(): void {
    this.stopAmbience();
    this.drone?.stop();
    void this.ctx?.close();
    this.ctx = null;
  }

  private applyGains(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    this.master.gain.setTargetAtTime(this.settings.master, t, 0.05);
    for (const [b, g] of this.buses) g.gain.setTargetAtTime(this.settings[b], t, 0.05);
  }

  private makeNoise(seconds: number): AudioBuffer | null {
    if (!this.ctx) return null;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * seconds), this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) {
      // Brownish noise: integrated white noise, leaky.
      b = (b + (Math.random() * 2 - 1) * 0.08) * 0.985;
      d[i] = b * 3;
    }
    return buf;
  }

  private ready(bus: Bus): { ctx: AudioContext; out: GainNode } | null {
    if (!this.settings.enabled || !this.ctx || this.ctx.state !== 'running') return null;
    const out = this.buses.get(bus);
    return out ? { ctx: this.ctx, out } : null;
  }

  /** A short tone with an attack/decay envelope. */
  private tone(bus: Bus, freq: number, at: number, dur: number, gain: number, type: OscillatorType = 'square'): void {
    const r = this.ready(bus);
    if (!r) return;
    const t = r.ctx.currentTime + at;
    const o = r.ctx.createOscillator();
    const g = r.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(r.out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** A burst of filtered noise: relays, keys, switches. */
  private click(bus: Bus, at: number, dur: number, gain: number, freq: number): void {
    const r = this.ready(bus);
    if (!r || !this.noise) return;
    const t = r.ctx.currentTime + at;
    const src = r.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = r.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = 2;
    const g = r.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(r.out);
    src.start(t, Math.random());
    src.stop(t + dur + 0.02);
  }

  ui(sound: UiSound): void {
    const now = performance.now();
    switch (sound) {
      case 'key':
        // Key repeat would turn into a buzz; one click per 28 ms at most.
        if (now - this.lastKey < 28) return;
        this.lastKey = now;
        this.click('interface', 0, 0.025, 0.5, 2600 + Math.random() * 900);
        return;
      case 'enter':
        this.click('interface', 0, 0.04, 0.7, 1500);
        this.click('interface', 0.035, 0.05, 0.4, 900);
        return;
      case 'open':
        this.tone('interface', 880, 0, 0.05, 0.05);
        this.tone('interface', 1320, 0.045, 0.06, 0.04);
        return;
      case 'close':
        this.tone('interface', 1320, 0, 0.04, 0.035);
        this.tone('interface', 660, 0.035, 0.06, 0.035);
        return;
      case 'error':
        this.tone('interface', 220, 0, 0.12, 0.05, 'sawtooth');
        return;
    }
  }

  cue(cue: Cue): void {
    const bus = BUS_OF[cue];
    switch (cue) {
      case 'notice':
        this.tone(bus, 1760, 0, 0.07, 0.035, 'sine');
        return;
      case 'mail':
        this.tone(bus, 1046, 0, 0.08, 0.04, 'sine');
        this.tone(bus, 1568, 0.09, 0.12, 0.04, 'sine');
        return;
      case 'granted':
        [523, 659, 784, 1046].forEach((f, i) => this.tone(bus, f, i * 0.09, 0.18, 0.04, 'triangle'));
        return;
      case 'denied':
        this.tone(bus, 196, 0, 0.18, 0.06, 'square');
        this.tone(bus, 185, 0.2, 0.25, 0.06, 'square');
        return;
      case 'alert':
        for (let i = 0; i < 3; i++) {
          this.tone(bus, 990, i * 0.36, 0.16, 0.07, 'square');
          this.tone(bus, 740, i * 0.36 + 0.18, 0.16, 0.07, 'square');
        }
        return;
      case 'lockdown':
        this.tone(bus, 110, 0, 1.4, 0.09, 'sawtooth');
        this.tone(bus, 116.5, 0, 1.4, 0.07, 'sawtooth');
        return;
      case 'precursor':
      case 'warden':
        // Four short keyings on a 4.1 kHz stand-in for the carrier, the way KV hears it.
        for (let i = 0; i < 4; i++) this.tone(bus, 4100 / 4, i * 0.14, 0.08, 0.03, 'sine');
        if (cue === 'warden') this.tone(bus, 4100 / 8, 0.62, 0.6, 0.025, 'sine');
        return;
      case 'transmission':
        this.click(bus, 0, 0.3, 0.25, 1025);
        this.tone(bus, 1025, 0.05, 0.4, 0.02, 'sine');
        return;
    }
  }

  /** The machine room: mains hum, its harmonics and the fans, very low. */
  private startAmbience(): void {
    const r = this.ready('ambience');
    if (!r || this.hum || !this.noise) return;
    const { ctx, out } = r;
    const nodes: AudioScheduledSourceNode[] = [];
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.setTargetAtTime(1, ctx.currentTime, 1.5);
    g.connect(out);
    for (const [f, a] of [
      [50, 0.05],
      [100, 0.025],
      [150, 0.012],
    ] as const) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      const og = ctx.createGain();
      og.gain.value = a;
      o.connect(og).connect(g);
      o.start();
      nodes.push(o);
    }
    const fan = ctx.createBufferSource();
    fan.buffer = this.noise;
    fan.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const fg = ctx.createGain();
    fg.gain.value = 0.05;
    // A slow wobble, as if the fan bearings were older than anyone in the building.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.13;
    const lfoAmt = ctx.createGain();
    lfoAmt.gain.value = 0.015;
    lfo.connect(lfoAmt).connect(fg.gain);
    fan.connect(lp).connect(fg).connect(g);
    fan.start();
    lfo.start();
    nodes.push(fan, lfo);
    this.hum = {
      stop: () => {
        g.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
        for (const n of nodes) n.stop(ctx.currentTime + 1.5);
      },
    };
  }

  private stopAmbience(): void {
    this.hum?.stop();
    this.hum = null;
  }

  /** LACUNA's drone: two sines 11.04 cents apart, beating slowly against each other. */
  lacuna(on: boolean): void {
    if (!on) {
      this.drone?.stop();
      this.drone = null;
      return;
    }
    const r = this.ready('signals');
    if (!r || this.drone) return;
    const { ctx, out } = r;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.setTargetAtTime(0.06, ctx.currentTime, 2);
    g.connect(out);
    const a = ctx.createOscillator();
    const b = ctx.createOscillator();
    a.type = b.type = 'sine';
    a.frequency.value = 82.4;
    b.frequency.value = 82.4 * Math.pow(2, 11.04 / 1200);
    a.connect(g);
    b.connect(g);
    a.start();
    b.start();
    this.drone = {
      stop: () => {
        g.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
        a.stop(ctx.currentTime + 2);
        b.stop(ctx.currentTime + 2);
      },
    };
  }
}
