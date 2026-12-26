/**
 * Motion Sickness sound, all synthesized: an oompah town-band two-step for the hall (tuba, snare,
 * glockenspiel), a pizzicato tiptoe for writing, a ticking low pulse under the debates, plus the
 * gavel, a goose honk, crowd murmurs/cheers/boos, footsteps, a slide whistle for the switch.
 * Mayor Honkworth talks through the shared narrator; townsfolk speeches go through renderVoice.
 */
import { configureNarrator, hush, narratorOn as narratorEnabled, setNarratorEnabled, setNarratorMuted } from '../voice/narrator';
import { VOICE } from './voice-lines';

export { hush, onTalking, prepareLines, renderVoice, say, startVoice } from '../voice/narrator';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let musicGain: GainNode | null = null;
let musicTimer = 0;
let musicStep = 0;
let musicNext = 0;
let musicKind: Mood | null = null;
let muted = localStorage.getItem('ms:muted') === '1';
setNarratorMuted(muted);
setNarratorEnabled(localStorage.getItem('ms:narrator') !== '0', false);
const MUSIC = 0.17;

export type Mood = 'hall' | 'write' | 'debate';

export function unlockAudio(): void {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(ctx.destination);
    musicGain = ctx.createGain();
    musicGain.gain.value = MUSIC;
    musicGain.connect(master);
  }
  void ctx.resume();
}
export const audioCtx = () => ctx;

configureNarrator({
  clipBase: '/motion/vo/',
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
  localStorage.setItem('ms:muted', m ? '1' : '0');
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05);
}
export const narratorOn = narratorEnabled;
export function setNarrator(on: boolean): void {
  localStorage.setItem('ms:narrator', on ? '1' : '0');
  setNarratorEnabled(on);
  if (!on) hush();
}

/** Play a rendered townsperson's speech; resolves when it ends. Ducks the music; `stop()` cuts it. */
let speech: AudioBufferSourceNode | null = null;
export function playSpeech(b: AudioBuffer, onEnd?: () => void): void {
  if (!ctx || !master) return;
  stopSpeech();
  const src = ctx.createBufferSource();
  src.buffer = b;
  const g = ctx.createGain();
  g.gain.value = 1.15;
  src.connect(g).connect(master);
  musicGain?.gain.setTargetAtTime(MUSIC * 0.3, ctx.currentTime, 0.1);
  src.onended = () => {
    if (speech === src) speech = null;
    if (ctx) musicGain?.gain.setTargetAtTime(MUSIC, ctx.currentTime, 0.4);
    onEnd?.();
  };
  speech = src;
  src.start();
}
export function stopSpeech(): void {
  const s = speech;
  speech = null;
  try { s?.stop(); } catch { /* ended */ }
}

let noiseBuf: AudioBuffer | null = null;
function noiseBuffer(): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === ctx!.sampleRate) return noiseBuf;
  const b = ctx!.createBuffer(1, ctx!.sampleRate * 2, ctx!.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return (noiseBuf = b);
}

function tone(freq: number, at: number, dur: number, type: OscillatorType, vol: number, to?: number, dest: AudioNode = master!, attack = 0.008): void {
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

function noise(at: number, dur: number, vol: number, hp: number, lp = 12000, dest: AudioNode = master!): void {
  const s = ctx!.createBufferSource();
  s.buffer = noiseBuffer();
  const f1 = ctx!.createBiquadFilter();
  f1.type = 'highpass';
  f1.frequency.value = hp;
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

/** Brassy note: a filtered saw with a little bite. */
function brass(freq: number, at: number, dur: number, vol: number, dest: AudioNode = musicGain!): void {
  const o = ctx!.createOscillator();
  const lp = ctx!.createBiquadFilter();
  const g = ctx!.createGain();
  o.type = 'sawtooth';
  o.frequency.value = freq;
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(freq * 2, at);
  lp.frequency.linearRampToValueAtTime(freq * 5, at + 0.05);
  lp.frequency.linearRampToValueAtTime(freq * 2.5, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.03);
  g.gain.setValueAtTime(vol, at + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(lp).connect(g).connect(dest);
  o.start(at);
  o.stop(at + dur + 0.02);
}

const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12);
const ready = () => !!ctx && !muted;
const now = () => ctx!.currentTime;

function crowd(at: number, len: number, vol: number, bright: number): void {
  // Many overlapping band-limited "voices".
  for (let i = 0; i < 26; i++) {
    const t = at + Math.random() * len;
    noise(t, 0.25 + Math.random() * 0.4, vol * (0.5 + Math.random() * 0.5), 300 + bright * 300, 1200 + bright * 1500);
  }
}

export const sfx = {
  /** Someone takes a seat: a little glockenspiel ding. */
  join(): void {
    if (!ready()) return;
    const t = now();
    tone(mtof(84), t, 0.6, 'sine', 0.12);
    tone(mtof(91), t + 0.1, 0.8, 'sine', 0.1);
  },
  lock(): void {
    if (!ready()) return;
    const t = now();
    for (let i = 0; i < 3; i++) noise(t + i * 0.05, 0.04, 0.12, 2500, 7000);
    tone(mtof(88), t + 0.12, 0.3, 'sine', 0.07);
  },
  tick(urgent = false): void {
    if (!ready()) return;
    tone(urgent ? 1700 : 1200, now(), 0.04, 'square', urgent ? 0.05 : 0.03);
  },
  /** Bang bang: the gavel. */
  gavel(times = 2): void {
    if (!ready()) return;
    const t = now();
    for (let i = 0; i < times; i++) {
      const at = t + i * 0.22;
      tone(180, at, 0.12, 'triangle', 0.4, 60);
      noise(at, 0.08, 0.5, 200, 2500);
      noise(at, 0.25, 0.08, 1500, 5000);
    }
  },
  /** A goose honk. */
  honk(): void {
    if (!ready()) return;
    const t = now();
    for (const [at, f] of [[0, 520], [0.18, 470]] as const) {
      const o = ctx!.createOscillator();
      const bp = ctx!.createBiquadFilter();
      const g = ctx!.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t + at);
      o.frequency.exponentialRampToValueAtTime(f * 0.8, t + at + 0.15);
      bp.type = 'bandpass';
      bp.frequency.value = 1300;
      bp.Q.value = 2;
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(0.25, t + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.16);
      o.connect(bp).connect(g).connect(master!);
      o.start(t + at);
      o.stop(t + at + 0.2);
    }
  },
  murmur(): void {
    if (!ready()) return;
    crowd(now(), 1.6, 0.04, 0.2);
  },
  cheer(n = 0.7): void {
    if (!ready()) return;
    const t = now();
    crowd(t, 1.5 + n, 0.06 * n + 0.03, 1);
    for (let i = 0; i < 20 + n * 60; i++) noise(t + Math.random() * (1.2 + n * 1.5), 0.05, 0.05 + 0.05 * Math.random() * n, 900, 5000);
  },
  boo(): void {
    if (!ready()) return;
    const t = now();
    for (let i = 0; i < 8; i++) {
      const f = 110 + Math.random() * 70;
      const at = t + Math.random() * 0.3;
      const o = ctx!.createOscillator();
      const lp = ctx!.createBiquadFilter();
      const g = ctx!.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 1.1, at);
      o.frequency.linearRampToValueAtTime(f * 0.85, at + 1.2);
      lp.type = 'lowpass';
      lp.frequency.value = 700;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.035, at + 0.2);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 1.3);
      o.connect(lp).connect(g).connect(master!);
      o.start(at);
      o.stop(at + 1.4);
    }
  },
  /** Patter of feet as the crowd moves. */
  steps(n = 4): void {
    if (!ready()) return;
    const t = now();
    for (let i = 0; i < n; i++) noise(t + i * 0.09 + Math.random() * 0.03, 0.03, 0.05, 400, 2200);
  },
  /** Slide whistle up and down: the switch. */
  whistle(): void {
    if (!ready()) return;
    const t = now();
    tone(500, t, 0.45, 'sine', 0.14, 1500);
    tone(1500, t + 0.45, 0.5, 'sine', 0.14, 420);
  },
  pop(): void {
    if (!ready()) return;
    tone(500 + Math.random() * 500, now(), 0.1, 'sine', 0.06, 1300);
  },
  /** A heckle bubble. */
  blip(): void {
    if (!ready()) return;
    const t = now();
    tone(900 + Math.random() * 300, t, 0.07, 'square', 0.025);
  },
  /** Ammo! A heckle gets used. */
  zing(): void {
    if (!ready()) return;
    const t = now();
    tone(700, t, 0.25, 'triangle', 0.12, 2400);
    tone(1400, t + 0.08, 0.3, 'sine', 0.08, 2800);
  },
  fanfare(): void {
    if (!ready()) return;
    const t = now();
    [[67, 0.15], [72, 0.15], [76, 0.15], [79, 0.45], [76, 0.15], [79, 0.9]].reduce((at, [m, d]) => { brass(mtof(m!), at, d! * 1.05, 0.12, master!); brass(mtof(m! - 12), at, d! * 1.05, 0.06, master!); return at + d!; }, t);
    sfx.cheer(1);
  },
  whoosh(): void {
    if (!ready()) return;
    const t = now();
    noise(t, 0.8, 0.1, 500, 3500);
    [72, 76, 79, 84].forEach((m, i) => tone(mtof(m), t + 0.3 + i * 0.08, 0.6, 'sine', 0.09));
  },
};

// ------------------------------------------------------------------ music

/** Oompah in F: [bass root, bass fifth, chord]. */
const BARS: Array<[number, number, number[]]> = [
  [41, 36, [65, 69, 72]], [41, 36, [65, 69, 72]], [36, 43, [64, 67, 70]], [36, 43, [64, 67, 70]],
  [46, 41, [65, 70, 74]], [41, 36, [65, 69, 72]], [36, 43, [64, 67, 70]], [41, 36, [65, 69, 72]],
];
const TUNE = [
  [72, 0, 74, 0, 76, 0, 77, 0], [76, 0, 74, 0, 72, 0, 0, 0], [74, 0, 76, 0, 77, 0, 79, 0], [77, 0, 76, 0, 74, 0, 0, 0],
  [77, 0, 77, 0, 79, 0, 81, 0], [81, 0, 79, 0, 77, 0, 76, 0], [74, 0, 76, 0, 79, 0, 76, 0], [77, 0, 0, 0, 0, 0, 0, 0],
];

export function music(kind: Mood | null): void {
  if (kind === musicKind) return;
  musicKind = kind;
  clearInterval(musicTimer);
  if (!kind || !ctx) return;
  musicStep = 0;
  musicNext = ctx.currentTime + 0.1;
  const eighth = kind === 'hall' ? 0.17 : kind === 'write' ? 0.2 : 0.26;
  musicTimer = window.setInterval(() => {
    if (!ctx || muted) return;
    while (musicNext < ctx.currentTime + 0.4) {
      const at = musicNext;
      const st = musicStep;
      const bar = BARS[Math.floor(st / 8) % 8]!;
      const e = st % 8;
      if (kind === 'hall') {
        // Oom-pah: tuba on the beat, brass chord on the off-beat, glockenspiel tune, snare.
        if (e === 0) brass(mtof(bar[0] - 12), at, 0.28, 0.2);
        if (e === 4) brass(mtof(bar[1] - 12), at, 0.28, 0.18);
        if (e === 2 || e === 6) for (const n of bar[2]) brass(mtof(n - 12), at, 0.14, 0.035);
        const m = TUNE[Math.floor(st / 8) % 8]![e]!;
        if (m) { tone(mtof(m + 12), at, 0.5, 'sine', 0.06, undefined, musicGain!); tone(mtof(m + 24), at, 0.2, 'sine', 0.02, undefined, musicGain!); }
        if (e % 2 === 1) noise(at, 0.05, 0.03, 2500, 9000, musicGain!);
        if (e === 2 || e === 6) noise(at, 0.1, 0.07, 1200, 6000, musicGain!);
      } else if (kind === 'write') {
        // Pizzicato tiptoe.
        const ch = bar[2];
        if (e % 2 === 0) tone(mtof(ch[(e / 2) % ch.length]! - 12), at, 0.15, 'triangle', 0.1, undefined, musicGain!);
        if (e === 0) tone(mtof(bar[0]), at, 0.3, 'triangle', 0.14, undefined, musicGain!);
        if (e === 5) tone(mtof(ch[2]!), at, 0.12, 'sine', 0.06, undefined, musicGain!);
      } else {
        // Debate: low heartbeat pulse and a soft held chord.
        if (e === 0 || e === 1) tone(mtof(bar[0] - 12), at, 0.22, 'sine', e ? 0.12 : 0.18, undefined, musicGain!);
        if (e === 0 && st % 16 === 0) for (const n of bar[2]) tone(mtof(n - 12), at, eighth * 15, 'sine', 0.018, undefined, musicGain!, 0.4);
        if (e === 4) noise(at, 0.04, 0.02, 3000, 9000, musicGain!);
      }
      musicStep++;
      musicNext += eighth;
    }
  }, 100);
}
