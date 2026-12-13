/**
 * Racket's instruments: all synthesized in WebAudio, no samples. Each instrument turns a chart
 * note (pitches or percussion sounds) into a short graph of oscillators, noise and filters.
 * `play()` takes an AudioContext time, so the big screen can schedule ahead and a phone can play
 * a tap right now; held notes can be cut short with the returned voice's `stop()`.
 */
import type { Drum } from './music';

export interface Voice { stop(at?: number): void }

const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

export class Synth {
  readonly ctx: AudioContext;
  readonly out: GainNode;
  private noise: AudioBuffer;
  private pulse: PeriodicWave;

  constructor(ctx: AudioContext, dest: AudioNode, level = 0.8) {
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    this.out = ctx.createGain();
    this.out.gain.value = level;
    this.out.connect(comp).connect(dest);
    const n = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = n;
    // A 25% pulse wave for the chip sounds.
    const N = 32;
    const re = new Float32Array(N), im = new Float32Array(N);
    for (let k = 1; k < N; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * 0.25);
    this.pulse = ctx.createPeriodicWave(re, im);
  }

  // ---------------------------------------------------------------- building blocks

  private gainEnv(at: number, a: number, peak: number, hold: number, rel: number, dest: AudioNode): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + a);
    g.gain.setValueAtTime(peak, at + a + Math.max(0, hold));
    g.gain.exponentialRampToValueAtTime(0.0001, at + a + Math.max(0, hold) + rel);
    g.connect(dest);
    return g;
  }

  private osc(type: OscillatorType | 'pulse', f: number, at: number, end: number, dest: AudioNode, detune = 0): OscillatorNode {
    const o = this.ctx.createOscillator();
    if (type === 'pulse') o.setPeriodicWave(this.pulse);
    else o.type = type;
    o.frequency.setValueAtTime(f, at);
    o.detune.value = detune;
    o.connect(dest);
    o.start(at);
    o.stop(end + 0.05);
    return o;
  }

  private noiseSrc(at: number, end: number, dest: AudioNode): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.connect(dest);
    s.start(at, Math.random());
    s.stop(end + 0.05);
    return s;
  }

  private filter(type: BiquadFilterType, f: number, q: number, dest: AudioNode): BiquadFilterNode {
    const b = this.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(dest);
    return b;
  }

  private vibrato(o: OscillatorNode, at: number, rate: number, cents: number, end: number, delay = 0.08): void {
    const l = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    l.frequency.value = rate;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(cents, at + delay + 0.1);
    l.connect(g).connect(o.detune);
    l.start(at);
    l.stop(end + 0.05);
  }

  /** A voice whose gain node can be faded early (held notes let go). */
  private voice(g: GainNode, end: number): Voice {
    return {
      stop: (at = this.ctx.currentTime) => {
        if (at >= end) return;
        g.gain.cancelScheduledValues(at);
        g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), at);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
      },
    };
  }

  // ---------------------------------------------------------------- the instruments

  /** Play one chart note. `dur` (s) is how long it rings; `vel` 0–1. */
  play(inst: string, note: { p: number[]; k?: Drum[]; l: number }, at: number, dur: number, vel = 1): Voice {
    at = Math.max(at, this.ctx.currentTime);
    if (note.k) {
      for (const k of note.k) this.perc(inst, k, at, vel, note.l);
      return { stop() {} };
    }
    const n = note.p.length;
    const v = vel / Math.sqrt(n);
    let last: Voice = { stop() {} };
    const voices: Voice[] = [];
    for (const p of note.p) voices.push((last = this.tone(inst, p, at, dur, v)));
    return n === 1 ? last : { stop: (t) => voices.forEach((x) => x.stop(t)) };
  }

  /** A sour, off-key splat: how a missed note sounds in the playback. */
  sour(inst: string, note: { p: number[]; k?: Drum[]; l: number }, at: number): void {
    if (note.k) return void this.perc('kit', 'tom', at, 0.25, 0);
    const p = (note.p[0] ?? 60) + (Math.random() < 0.5 ? 1 : -1);
    this.tone(inst, p, at, 0.18, 0.35);
    const g = this.gainEnv(at, 0.005, 0.12, 0.02, 0.12, this.out);
    this.noiseSrc(at, at + 0.2, this.filter('bandpass', 900, 2, g));
  }

  private tone(inst: string, m: number, at: number, dur: number, vel: number): Voice {
    const f = hz(m);
    const end = at + dur;
    switch (inst) {
      case 'kazoo': {
        const g = this.gainEnv(at, 0.02, 0.32 * vel, dur - 0.05, 0.06, this.out);
        const bp = this.filter('bandpass', 1300, 2.5, g);
        const pk = this.filter('peaking', 600, 1, bp);
        pk.gain.value = 8;
        const o = this.osc('sawtooth', f, at, end + 0.1, pk);
        this.vibrato(o, at, 6.5, 14, end + 0.1, 0.03);
        const buzz = this.gainEnv(at, 0.01, 0.05 * vel, dur - 0.05, 0.05, this.out);
        this.noiseSrc(at, end + 0.1, this.filter('bandpass', 2600, 3, buzz));
        return this.voice(g, end + 0.06);
      }
      case 'duck': {
        const g = this.gainEnv(at, 0.006, 0.3 * vel, Math.min(dur, 0.5) - 0.06, 0.08, this.out);
        const lp = this.filter('bandpass', 1700, 1.8, g);
        const o = this.osc('square', f * 1.6, at, end, lp);
        o.frequency.exponentialRampToValueAtTime(f, at + 0.05);
        o.frequency.setValueAtTime(f, at + Math.max(0.06, dur - 0.08));
        o.frequency.exponentialRampToValueAtTime(f * 1.25, at + dur);
        return this.voice(g, end);
      }
      case 'theremin': {
        const g = this.gainEnv(at, 0.07, 0.38 * vel, dur - 0.1, 0.15, this.out);
        const o = this.osc('sine', f * 0.97, at, end + 0.15, g);
        o.frequency.exponentialRampToValueAtTime(f, at + 0.08);
        this.vibrato(o, at, 5.5, 30, end + 0.15, 0.1);
        return this.voice(g, end + 0.15);
      }
      case 'chip': {
        const g = this.gainEnv(at, 0.004, 0.16 * vel, dur - 0.03, 0.04, this.out);
        this.osc('pulse', f, at, end + 0.04, g);
        return this.voice(g, end + 0.04);
      }
      case 'whistle': {
        const g = this.gainEnv(at, 0.03, 0.3 * vel, dur - 0.06, 0.08, this.out);
        const o = this.osc('sine', f * 2, at, end + 0.08, g);
        this.vibrato(o, at, 5, 12, end + 0.08, 0.15);
        const b = this.gainEnv(at, 0.02, 0.04 * vel, dur - 0.05, 0.06, this.out);
        this.noiseSrc(at, end + 0.08, this.filter('bandpass', f * 2, 8, b));
        return this.voice(g, end + 0.08);
      }
      case 'bottle': {
        const g = this.gainEnv(at, 0.08, 0.34 * vel, dur - 0.1, 0.18, this.out);
        this.osc('sine', f, at, end + 0.2, g);
        const b = this.gainEnv(at, 0.05, 0.09 * vel, dur - 0.08, 0.15, this.out);
        this.noiseSrc(at, end + 0.2, this.filter('bandpass', f, 6, b));
        return this.voice(g, end + 0.18);
      }
      case 'toypiano': {
        const g = this.gainEnv(at, 0.003, 0.3 * vel, 0.01, 0.55, this.out);
        this.osc('triangle', f, at, at + 0.6, g);
        const g2 = this.gainEnv(at, 0.002, 0.1 * vel, 0, 0.25, this.out);
        this.osc('sine', f * 3.9, at, at + 0.3, g2);
        return this.voice(g, at + 0.6);
      }
      case 'steel': {
        const g = this.gainEnv(at, 0.004, 0.3 * vel, 0.02, 0.5, this.out);
        const o = this.osc('sine', f * 1.02, at, at + 0.6, g);
        o.frequency.exponentialRampToValueAtTime(f, at + 0.04);
        const g2 = this.gainEnv(at, 0.004, 0.12 * vel, 0.01, 0.3, this.out);
        this.osc('sine', f * 2, at, at + 0.4, g2);
        const g3 = this.gainEnv(at, 0.004, 0.06 * vel, 0, 0.18, this.out);
        this.osc('sine', f * 3.02, at, at + 0.25, g3);
        return this.voice(g, at + 0.6);
      }
      case 'organ': {
        const g = this.gainEnv(at, 0.02, 0.2 * vel, dur - 0.04, 0.08, this.out);
        for (const [h, a] of [[1, 1], [2, 0.5], [3, 0.3], [4, 0.15]] as const) {
          const gh = this.ctx.createGain();
          gh.gain.value = a;
          gh.connect(g);
          this.osc('sine', f * h, at, end + 0.1, gh);
        }
        return this.voice(g, end + 0.08);
      }
      case 'accordion': {
        const g = this.gainEnv(at, 0.03, 0.15 * vel, dur - 0.05, 0.08, this.out);
        const bp = this.filter('lowpass', 2200, 0.8, g);
        this.osc('sawtooth', f, at, end + 0.1, bp, -7);
        this.osc('sawtooth', f, at, end + 0.1, bp, 7);
        this.osc('square', f / 2, at, end + 0.1, bp);
        return this.voice(g, end + 0.08);
      }
      case 'glass': {
        const g = this.gainEnv(at, 0.12, 0.22 * vel, dur - 0.12, 0.3, this.out);
        this.osc('sine', f * 2, at, end + 0.4, g, -4);
        this.osc('sine', f * 2, at, end + 0.4, g, 5);
        return this.voice(g, end + 0.3);
      }
      case 'synth': {
        const g = this.gainEnv(at, 0.04, 0.12 * vel, dur - 0.06, 0.2, this.out);
        const lp = this.filter('lowpass', 2400, 2, g);
        lp.frequency.setValueAtTime(900, at);
        lp.frequency.exponentialRampToValueAtTime(2600, at + 0.12);
        this.osc('sawtooth', f, at, end + 0.25, lp, -9);
        this.osc('sawtooth', f, at, end + 0.25, lp, 9);
        return this.voice(g, end + 0.2);
      }
      case 'banjo': {
        const g = this.gainEnv(at, 0.002, 0.28 * vel, 0, 0.35, this.out);
        const lp = this.filter('lowpass', 5000, 3, g);
        lp.frequency.setValueAtTime(5000, at);
        lp.frequency.exponentialRampToValueAtTime(700, at + 0.18);
        this.osc('sawtooth', f, at, at + 0.4, lp);
        const g2 = this.gainEnv(at, 0.002, 0.06 * vel, 0, 0.12, this.out);
        this.osc('square', f * 2, at, at + 0.15, g2);
        return this.voice(g, at + 0.4);
      }
      case 'tuba': {
        const g = this.gainEnv(at, 0.02, 0.5 * vel, dur - 0.05, 0.08, this.out);
        const lp = this.filter('lowpass', 520, 3, g);
        const o = this.osc('sawtooth', f * 0.89, at, end + 0.1, lp);
        o.frequency.exponentialRampToValueAtTime(f, at + 0.06);
        const g2 = this.gainEnv(at, 0.005, 0.08 * vel, 0.02, 0.05, this.out);
        this.noiseSrc(at, at + 0.1, this.filter('lowpass', 300, 1, g2));
        return this.voice(g, end + 0.08);
      }
      case 'slap': {
        const g = this.gainEnv(at, 0.003, 0.5 * vel, Math.min(dur, 0.4) - 0.05, 0.12, this.out);
        const lp = this.filter('lowpass', 3000, 4, g);
        lp.frequency.setValueAtTime(3000, at);
        lp.frequency.exponentialRampToValueAtTime(400, at + 0.15);
        this.osc('triangle', f, at, end + 0.15, lp);
        this.osc('sawtooth', f, at, end + 0.15, lp);
        return this.voice(g, end + 0.12);
      }
      case 'chipbass': {
        const g = this.gainEnv(at, 0.004, 0.42 * vel, dur - 0.03, 0.03, this.out);
        this.osc('triangle', f, at, end + 0.04, g);
        return this.voice(g, end + 0.03);
      }
      default: {
        const g = this.gainEnv(at, 0.01, 0.25 * vel, dur - 0.04, 0.08, this.out);
        this.osc('triangle', f, at, end + 0.1, g);
        return this.voice(g, end + 0.08);
      }
    }
  }

  // ---------------------------------------------------------------- percussion

  private perc(inst: string, k: Drum, at: number, vel: number, lane: number): void {
    const o = this.out;
    const bang = (f0: number, f1: number, t: number, a: number) => {
      const g = this.gainEnv(at, 0.002, a * vel, 0, t, o);
      const s = this.osc('sine', f0, at, at + t + 0.05, g);
      s.frequency.exponentialRampToValueAtTime(f1, at + t * 0.7);
    };
    const hiss = (type: BiquadFilterType, f: number, q: number, t: number, a: number) => {
      const g = this.gainEnv(at, 0.002, a * vel, 0, t, o);
      this.noiseSrc(at, at + t + 0.05, this.filter(type, f, q, g));
    };
    const clank = (fs: number[], t: number, a: number) => {
      const g = this.gainEnv(at, 0.002, a * vel, 0, t, o);
      for (const f of fs) this.osc('square', f, at, at + t + 0.05, this.filter('bandpass', f, 6, g));
    };
    if (inst === 'trash') {
      switch (k) {
        case 'kick': bang(110, 50, 0.25, 0.8); hiss('lowpass', 250, 1, 0.12, 0.4); return;
        case 'snare': clank([340, 920, 1430], 0.16, 0.5); hiss('bandpass', 3000, 1, 0.1, 0.2); return;
        case 'tom': clank([220, 610], 0.2, 0.45); return;
        case 'crash': clank([520, 1250, 1890, 2770], 0.9, 0.35); hiss('highpass', 5000, 1, 0.6, 0.15); return;
        default: hiss('bandpass', 6500, 4, k === 'open' ? 0.2 : 0.05, 0.3); clank([3100], 0.04, 0.1); return;
      }
    }
    if (inst === 'beatbox') {
      switch (k) {
        case 'kick': bang(130, 45, 0.18, 0.9); hiss('lowpass', 400, 1, 0.05, 0.4); return;
        case 'snare': hiss('bandpass', 1800, 1.5, 0.12, 0.7); bang(260, 180, 0.05, 0.2); return;
        case 'tom': bang(200, 120, 0.15, 0.6); return;
        case 'crash': hiss('highpass', 4000, 0.7, 0.45, 0.4); return;
        default: hiss('highpass', 8000, 1, k === 'open' ? 0.16 : 0.04, 0.45); return;
      }
    }
    if (inst === 'kit') {
      switch (k) {
        case 'kick': bang(150, 42, 0.32, 1); return;
        case 'snare': hiss('highpass', 1500, 0.7, 0.16, 0.5); bang(220, 160, 0.08, 0.35); return;
        case 'tom': bang(160, 90, 0.25, 0.7); return;
        case 'crash': hiss('highpass', 4500, 0.6, 1.1, 0.32); return;
        case 'open': hiss('highpass', 7000, 1, 0.25, 0.25); return;
        default: hiss('highpass', 7500, 1, 0.045, 0.28); return;
      }
    }
    // Bits & bobs: the chosen toy plays every sound, pitched by lane.
    const step = [0, 3, 5, 7, 10][lane] ?? 0;
    const up = 2 ** (step / 12);
    switch (inst) {
      case 'claps':
        for (const d of [0, 0.011, 0.024]) {
          const g = this.gainEnv(at + d, 0.001, 0.4 * vel, 0, 0.07 + (d ? 0 : 0.05), o);
          this.noiseSrc(at + d, at + d + 0.15, this.filter('bandpass', 1100 * up, 1.6, g));
        }
        return;
      case 'cowbell': clank([540 * up, 800 * up], 0.22, 0.32); return;
      case 'horns': {
        const g = this.gainEnv(at, 0.01, 0.3 * vel, 0.08, 0.08, o);
        const bp = this.filter('bandpass', 1200, 1.5, g);
        const s = this.osc('square', 330 * up, at, at + 0.2, bp);
        s.frequency.exponentialRampToValueAtTime(300 * up, at + 0.16);
        this.osc('square', 415 * up, at, at + 0.2, bp);
        return;
      }
      case 'squeaky': {
        const g = this.gainEnv(at, 0.005, 0.22 * vel, 0.04, 0.05, o);
        const s = this.osc('sine', 1100 * up, at, at + 0.12, g);
        s.frequency.exponentialRampToValueAtTime(1900 * up, at + 0.08);
        return;
      }
      default:
        hiss('highpass', 6000, 1, 0.06, 0.3);
    }
  }

  /** Count-in sticks / sync clicks. */
  click(at: number, accent = false): void {
    const g = this.gainEnv(at, 0.001, accent ? 0.5 : 0.3, 0, 0.05, this.out);
    this.osc('square', accent ? 1800 : 1200, at, at + 0.06, this.filter('bandpass', accent ? 1800 : 1200, 4, g));
  }
}
