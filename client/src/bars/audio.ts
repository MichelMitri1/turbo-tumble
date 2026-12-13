/**
 * Bar Fight sound, all synthesized: a boom-bap drum machine with an 808 and minor-key keys (a laid
 * back loop for the lobby and writing, the full battle beat locked to the server clock), the robot
 * vocal chain the Beatbots rap through, and the rooftop effects (air horn, record scratch, fireworks,
 * siren, pigeons, the crowd). DJ Static talks through the shared narrator.
 */
import { configureNarrator, hush, narratorOn as narratorEnabled, setNarratorEnabled, setNarratorMuted } from '../voice/narrator';
import { BF_BPM } from './protocol';
import { VOICE } from './voice-lines';

export { onTalking, prepareLines, renderVoice, say, startVoice } from '../voice/narrator';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let musicGain: GainNode | null = null;
let musicTimer = 0;
let musicStep = 0;
let musicNext = 0;
let musicKind: Mood | null = null;
let muted = localStorage.getItem('bf:muted') === '1';
setNarratorMuted(muted);
setNarratorEnabled(localStorage.getItem('bf:narrator') !== '0', false);
const MUSIC = 0.28;

export type Mood = 'lobby' | 'write' | 'idle' | 'battle';

export function unlockAudio(): void {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.85;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);
    musicGain = ctx.createGain();
    musicGain.gain.value = MUSIC;
    musicGain.connect(master);
  }
  void ctx.resume();
}
export const audioCtx = () => ctx;

configureNarrator({
  clipBase: '/bars/vo/',
  voice: VOICE,
  output: () => {
    if (!ctx) unlockAudio();
    return { ctx: ctx!, dest: master!, duck: musicGain, musicLevel: MUSIC };
  },
});

export const isMuted = () => muted;
export function setMuted(m: boolean): void {
  muted = m;
  setNarratorMuted(m);
  localStorage.setItem('bf:muted', m ? '1' : '0');
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.85, ctx.currentTime, 0.05);
}
export const narratorOn = narratorEnabled;
export function setNarrator(on: boolean): void {
  localStorage.setItem('bf:narrator', on ? '1' : '0');
  setNarratorEnabled(on);
  if (!on) hush();
}

let noiseBuf: AudioBuffer | null = null;
function noiseBuffer(): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === ctx!.sampleRate) return noiseBuf;
  const b = ctx!.createBuffer(1, ctx!.sampleRate * 2, ctx!.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return (noiseBuf = b);
}

function tone(freq: number, at: number, dur: number, type: OscillatorType, vol: number, to?: number, dest: AudioNode = master!, attack = 0.006): void {
  const o = ctx!.createOscillator();
  const g = ctx!.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (to) o.frequency.exponentialRampToValueAtTime(to, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(dest);
  o.start(at);
  o.stop(at + dur + 0.02);
}

function noise(at: number, dur: number, vol: number, hp: number, lp = 12000, dest: AudioNode = master!, bp?: number): void {
  const s = ctx!.createBufferSource();
  s.buffer = noiseBuffer();
  const f1 = ctx!.createBiquadFilter();
  f1.type = bp ? 'bandpass' : 'highpass';
  f1.frequency.value = bp ?? hp;
  if (bp) f1.Q.value = 2;
  const f2 = ctx!.createBiquadFilter();
  f2.type = 'lowpass';
  f2.frequency.value = lp;
  const g = ctx!.createGain();
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  s.connect(f1).connect(f2).connect(g).connect(dest);
  s.start(at, Math.random());
  s.stop(at + dur + 0.05);
}

const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12);
const ready = () => !!ctx && !muted;
const now = () => ctx!.currentTime;

// ------------------------------------------------------------------ drum machine

function kick(at: number, vol = 0.9, dest: AudioNode = musicGain!): void {
  tone(150, at, 0.32, 'sine', vol, 42, dest, 0.002);
  noise(at, 0.02, vol * 0.25, 1500, 6000, dest);
}
function snare(at: number, vol = 0.5, dest: AudioNode = musicGain!): void {
  noise(at, 0.2, vol, 1200, 9000, dest);
  tone(190, at, 0.1, 'triangle', vol * 0.6, 150, dest, 0.002);
}
function hat(at: number, vol = 0.12, open = false, dest: AudioNode = musicGain!): void {
  noise(at, open ? 0.22 : 0.045, vol, 7000, 15000, dest);
}
function bass(m: number, at: number, dur: number, vol = 0.5, dest: AudioNode = musicGain!): void {
  const o = ctx!.createOscillator();
  const g = ctx!.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(mtof(m) * 1.06, at);
  o.frequency.exponentialRampToValueAtTime(mtof(m), at + 0.05);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.01);
  g.gain.setTargetAtTime(0.0001, at + dur * 0.7, dur * 0.25);
  const sh = ctx!.createWaveShaper();
  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const x = (i / 128) - 1; curve[i] = Math.tanh(x * 2.2); }
  sh.curve = curve;
  o.connect(sh).connect(g).connect(dest);
  o.start(at);
  o.stop(at + dur + 0.3);
}
/** Dusty electric-piano stab. */
function keys(notes: number[], at: number, dur: number, vol = 0.05, dest: AudioNode = musicGain!): void {
  for (const m of notes) {
    const o = ctx!.createOscillator();
    const o2 = ctx!.createOscillator();
    const g = ctx!.createGain();
    const lp = ctx!.createBiquadFilter();
    o.type = 'triangle';
    o2.type = 'sine';
    o.frequency.value = mtof(m);
    o2.frequency.value = mtof(m) * 2.003;
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(lp);
    o2.connect(lp);
    lp.connect(g).connect(dest);
    o.start(at); o2.start(at);
    o.stop(at + dur + 0.05); o2.stop(at + dur + 0.05);
  }
}

/** Four bars in A minor: bass root per half bar, chord per bar. */
const PROG: Array<{ b: [number, number]; c: number[] }> = [
  { b: [33, 33], c: [57, 60, 64, 67] },
  { b: [29, 29], c: [57, 60, 65, 69] },
  { b: [26, 26], c: [57, 62, 65, 69] },
  { b: [28, 31], c: [56, 59, 64, 68] },
];
// 16 steps per bar.
const KICK = [1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0];
const KICK2 = [1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1];
const SNARE = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0];
const BASS = [1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0];

function step(kind: Mood, st: number, at: number, sixteenth: number): void {
  const bar = Math.floor(st / 16);
  const e = st % 16;
  const p = PROG[bar % 4]!;
  if (kind === 'idle') {
    if (e % 4 === 2) hat(at, 0.06);
    if (e === 0) bass(p.b[0], at, sixteenth * 6, 0.25);
    return;
  }
  const swing = e % 2 ? sixteenth * 0.12 : 0;
  const t = at + swing;
  if (kind === 'lobby' || kind === 'write') {
    if (KICK[e]) kick(t, 0.6);
    if (SNARE[e]) snare(t, 0.3);
    if (e % 2 === 0) hat(t, e % 4 === 0 ? 0.07 : 0.045);
    if (BASS[e]) bass(p.b[e < 8 ? 0 : 1], t, sixteenth * 3, 0.32);
    if (e === 0) keys(p.c, t, sixteenth * 10, kind === 'write' ? 0.03 : 0.04);
    if (e === 10 && bar % 2) keys(p.c.slice(1), t, sixteenth * 4, 0.025);
    return;
  }
  // The battle beat: harder, busier hats, a fill on every fourth bar.
  const fill = bar % 4 === 3 && e >= 12;
  if ((bar % 2 ? KICK2 : KICK)[e]) kick(t, 0.95);
  if (SNARE[e] || (fill && e % 2 === 0)) snare(t, fill ? 0.3 : 0.55);
  hat(t, e % 4 === 2 ? 0.1 : 0.06, e === 14 && !fill);
  if (BASS[e] || (bar % 2 && e === 13)) bass(p.b[e < 8 ? 0 : 1], t, sixteenth * 3.5, 0.55);
  if (e === 0 || e === 6) keys(p.c, t, sixteenth * 3, 0.045);
  if (e === 0 && bar % 4 === 0) tone(mtof(81), t, 0.5, 'square', 0.015, undefined, musicGain!);
}

/**
 * Background music. `battle` starts at `at` (AudioContext time) so bar one lines up with the server's
 * beat; the rest just loop.
 */
export function music(kind: Mood | null, at?: number): void {
  if (kind === musicKind && kind !== 'battle') return;
  musicKind = kind;
  clearInterval(musicTimer);
  if (!kind || !ctx) return;
  const bpm = kind === 'battle' ? BF_BPM : kind === 'idle' ? 84 : 88;
  const sixteenth = 60 / bpm / 4;
  musicStep = 0;
  musicNext = Math.max(ctx.currentTime + 0.05, at ?? ctx.currentTime + 0.1);
  // A beat that should have started already catches up to the right step.
  if (at !== undefined && at < ctx.currentTime) {
    const behind = Math.ceil((ctx.currentTime - at) / sixteenth);
    musicStep = behind;
    musicNext = at + behind * sixteenth;
  }
  musicTimer = window.setInterval(() => {
    if (!ctx || muted) return;
    while (musicNext < ctx.currentTime + 0.25) {
      step(kind, musicStep, musicNext, sixteenth);
      musicStep++;
      musicNext += sixteenth;
    }
  }, 60);
}

// ------------------------------------------------------------------ the robots rap

/**
 * Rap a rendered line at AudioContext time `at`, squeezed to fit `maxDur` seconds, through a robot
 * chain (a touch of ring modulation and a telephone band). Returns how long it plays (s).
 */
export function rap(buf: AudioBuffer, at: number, maxDur: number, robot = 0.32): number {
  if (!ctx || muted) return 0;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const rate = Math.min(1.45, Math.max(1, buf.duration / maxDur));
  src.playbackRate.value = rate;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 140;
  const pk = ctx.createBiquadFilter();
  pk.type = 'peaking';
  pk.frequency.value = 2400;
  pk.gain.value = 5;
  const dry = ctx.createGain();
  dry.gain.value = 1 - robot * 0.6;
  const rm = ctx.createGain();
  rm.gain.value = 0;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 62;
  const depth = ctx.createGain();
  depth.gain.value = 1;
  lfo.connect(depth).connect(rm.gain);
  const wet = ctx.createGain();
  wet.gain.value = robot;
  const out = ctx.createGain();
  out.gain.value = 1.5;
  src.connect(hp).connect(pk);
  pk.connect(dry).connect(out);
  pk.connect(rm).connect(wet).connect(out);
  out.connect(master!);
  const start = Math.max(at, ctx.currentTime);
  src.start(start);
  lfo.start(start);
  const dur = buf.duration / rate;
  lfo.stop(start + dur + 0.1);
  // Dip the beat a little under the vocal.
  if (musicGain) {
    musicGain.gain.setTargetAtTime(MUSIC * 0.6, start, 0.05);
    musicGain.gain.setTargetAtTime(MUSIC, start + dur, 0.2);
  }
  return dur;
}

/** Seconds on the AudioContext clock for a server time (ms), given the server's "now". */
export function ctxTimeFor(serverMs: number, serverNow: number): number {
  return ctx ? ctx.currentTime + (serverMs - serverNow) / 1000 : 0;
}

// ------------------------------------------------------------------ effects

export const sfx = {
  join(): void {
    if (!ready()) return;
    const t = now();
    keys([69, 72, 76], t, 0.4, 0.08, master!);
    kick(t, 0.5, master!);
  },
  lock(): void {
    if (!ready()) return;
    const t = now();
    tone(1200, t, 0.06, 'square', 0.05);
    tone(1800, t + 0.06, 0.08, 'square', 0.05);
  },
  tick(urgent = false): void {
    if (!ready()) return;
    tone(urgent ? 1500 : 1000, now(), 0.05, 'square', urgent ? 0.06 : 0.035);
  },
  /** Record scratch. */
  scratch(): void {
    if (!ready()) return;
    const t = now();
    for (const [d, f0, f1] of [[0, 400, 2400], [0.12, 2400, 300], [0.22, 500, 2000]] as const) {
      const s = ctx!.createBufferSource();
      s.buffer = noiseBuffer();
      const bp = ctx!.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 6;
      bp.frequency.setValueAtTime(f0, t + d);
      bp.frequency.exponentialRampToValueAtTime(f1, t + d + 0.1);
      const g = ctx!.createGain();
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(0.5, t + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.11);
      s.connect(bp).connect(g).connect(master!);
      s.start(t + d, Math.random());
      s.stop(t + d + 0.12);
    }
  },
  horn(): void {
    if (!ready()) return;
    const t = now();
    for (const [d, len] of [[0, 0.16], [0.2, 0.16], [0.4, 0.55]] as const) {
      for (const f of [466, 470, 933]) {
        const o = ctx!.createOscillator();
        const g = ctx!.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f * 0.94, t + d);
        o.frequency.linearRampToValueAtTime(f, t + d + 0.04);
        g.gain.setValueAtTime(0.0001, t + d);
        g.gain.exponentialRampToValueAtTime(0.06, t + d + 0.02);
        g.gain.setValueAtTime(0.06, t + d + len - 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d + len);
        o.connect(g).connect(master!);
        o.start(t + d);
        o.stop(t + d + len + 0.02);
      }
    }
  },
  boom(): void {
    if (!ready()) return;
    const t = now();
    tone(90, t, 0.9, 'sine', 0.7, 30, master!, 0.003);
    noise(t, 1.1, 0.5, 40, 900);
    noise(t + 0.05, 0.5, 0.15, 1500, 6000);
  },
  firework(): void {
    if (!ready()) return;
    const t = now();
    tone(600, t, 0.7, 'sine', 0.04, 2400);
    noise(t + 0.75, 0.25, 0.4, 200, 4000);
    for (let i = 0; i < 14; i++) noise(t + 0.85 + Math.random() * 0.8, 0.03, 0.12, 3000, 12000);
  },
  siren(): void {
    if (!ready()) return;
    const t = now();
    const o = ctx!.createOscillator();
    const g = ctx!.createGain();
    o.type = 'triangle';
    for (let i = 0; i < 4; i++) {
      o.frequency.setValueAtTime(700, t + i * 0.35);
      o.frequency.linearRampToValueAtTime(1050, t + i * 0.35 + 0.17);
      o.frequency.linearRampToValueAtTime(700, t + i * 0.35 + 0.35);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + 0.05);
    g.gain.setValueAtTime(0.07, t + 1.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.45);
    o.connect(g).connect(master!);
    o.start(t);
    o.stop(t + 1.5);
  },
  birds(): void {
    if (!ready()) return;
    const t = now();
    for (let i = 0; i < 18; i++) noise(t + i * 0.045 + Math.random() * 0.02, 0.03, 0.12, 600, 3000);
    tone(520, t + 0.2, 0.25, 'sine', 0.05, 380);
    tone(500, t + 0.55, 0.3, 'sine', 0.04, 360);
  },
  news(): void {
    if (!ready()) return;
    const t = now();
    tone(1318, t, 0.25, 'sine', 0.1);
    tone(1046, t + 0.18, 0.25, 'sine', 0.1);
    tone(1568, t + 0.36, 0.4, 'sine', 0.1);
  },
  /** A Fire from the crowd. */
  cheer(): void {
    if (!ready()) return;
    const t = now();
    noise(t, 0.35, 0.09, 500, 3500, master!, 1200);
    tone(300 + Math.random() * 120, t, 0.2, 'sawtooth', 0.012, 420);
  },
  /** A Boo. */
  boo(): void {
    if (!ready()) return;
    const t = now();
    const o = ctx!.createOscillator();
    const f = ctx!.createBiquadFilter();
    const g = ctx!.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(150 + Math.random() * 30, t);
    o.frequency.linearRampToValueAtTime(110, t + 0.5);
    f.type = 'lowpass';
    f.frequency.value = 500;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    o.connect(f).connect(g).connect(master!);
    o.start(t);
    o.stop(t + 0.6);
  },
  /** The crowd goes up. */
  crowd(n = 0.6): void {
    if (!ready()) return;
    const t = now();
    const len = 1 + n * 2;
    const s = ctx!.createBufferSource();
    s.buffer = noiseBuffer();
    const bp = ctx!.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1000;
    bp.Q.value = 0.7;
    const g = ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18 * n + 0.04, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(bp).connect(g).connect(master!);
    s.start(t);
    s.stop(t + len + 0.1);
    for (let i = 0; i < 30 * n; i++) noise(t + Math.random() * len * 0.8, 0.05, 0.05, 900, 5000);
  },
  coins(): void {
    if (!ready()) return;
    const t = now();
    for (let i = 0; i < 6; i++) tone(1300 + i * 170, t + i * 0.05, 0.08, 'square', 0.035);
  },
  fanfare(): void {
    if (!ready()) return;
    const t = now();
    sfx.horn();
    [57, 60, 64, 69, 72, 76].forEach((m, i) => keys([m, m + 7], t + 0.9 + i * 0.1, 0.6, 0.07, master!));
    kick(t + 0.9, 0.8, master!);
    sfx.crowd(1);
  },
};
