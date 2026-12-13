/**
 * Tough Crowd sound, all synthesized: a ragtime stride-piano house band, a brushed-snare vamp for the
 * writers' room, a quiet stage vamp, plus the rimshot, applause, crickets, ship's bell and steam
 * horn. Admiral Squawk talks through the shared narrator.
 */
import { configureNarrator, hush, narratorOn as narratorEnabled, setNarratorEnabled, setNarratorMuted } from '../voice/narrator';
import { VOICE } from './voice-lines';

export { onTalking, prepareLines, say, startVoice } from '../voice/narrator';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let musicGain: GainNode | null = null;
let musicTimer = 0;
let musicStep = 0;
let musicNext = 0;
let musicKind: Mood | null = null;
let muted = localStorage.getItem('tc:muted') === '1';
setNarratorMuted(muted);
setNarratorEnabled(localStorage.getItem('tc:narrator') !== '0', false);
const MUSIC = 0.2;

export type Mood = 'rag' | 'think' | 'stage';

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

configureNarrator({
  clipBase: '/crowd/vo/',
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
  localStorage.setItem('tc:muted', m ? '1' : '0');
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05);
}
export const narratorOn = narratorEnabled;
export function setNarrator(on: boolean): void {
  localStorage.setItem('tc:narrator', on ? '1' : '0');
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

/** Upright piano note: triangle body, a bright attack and a quick decay. */
function piano(freq: number, at: number, dur: number, vol: number, dest: AudioNode = musicGain!): void {
  tone(freq, at, dur, 'triangle', vol, undefined, dest, 0.004);
  tone(freq * 2, at, dur * 0.5, 'sine', vol * 0.35, undefined, dest, 0.003);
  tone(freq * 3.02, at, dur * 0.18, 'sine', vol * 0.12, undefined, dest, 0.002);
}

const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12);
const ready = () => !!ctx && !muted;
const now = () => ctx!.currentTime;

function clap(at: number, vol: number): void {
  noise(at, 0.06, vol, 900, 5000);
  noise(at + 0.008, 0.05, vol * 0.7, 1200, 6000);
}

export const sfx = {
  /** Ship's bell as someone comes aboard. */
  join(): void {
    if (!ready()) return;
    const t = now();
    for (const [f, v] of [[1180, 0.12], [2950, 0.05], [4100, 0.03]] as const) tone(f, t, 1.4, 'sine', v);
  },
  /** Typewriter clack. */
  lock(): void {
    if (!ready()) return;
    const t = now();
    noise(t, 0.03, 0.3, 2500, 9000);
    tone(1800, t, 0.03, 'square', 0.04);
  },
  /** A word dropping into the pot. */
  plop(): void {
    if (!ready()) return;
    const t = now();
    tone(500, t, 0.12, 'sine', 0.2, 900);
    noise(t, 0.04, 0.06, 2000, 6000);
  },
  tick(urgent = false): void {
    if (!ready()) return;
    noise(now(), 0.03, urgent ? 0.22 : 0.12, urgent ? 3000 : 1800, 9000);
  },
  /** Ba-dum-tss. */
  rimshot(): void {
    if (!ready()) return;
    const t = now();
    tone(180, t, 0.12, 'sine', 0.35, 90);
    noise(t, 0.12, 0.25, 1500, 7000);
    tone(140, t + 0.17, 0.14, 'sine', 0.4, 60);
    noise(t + 0.34, 1.1, 0.16, 6000, 14000);
    noise(t + 0.34, 0.08, 0.2, 1500, 7000);
  },
  /** Applause: a crowd of claps; `n` 0..1 is how big the hand is. */
  applause(n = 0.6): void {
    if (!ready()) return;
    const t = now();
    const claps = Math.round(20 + n * 120);
    const len = 1.2 + n * 2;
    for (let i = 0; i < claps; i++) {
      const at = t + Math.random() * len;
      const fade = 1 - (at - t) / (len + 0.3);
      clap(at, 0.05 + 0.06 * n * fade * Math.random());
    }
    if (n > 0.8) for (let i = 0; i < 3; i++) tone(1800 + i * 300, t + 0.4 + i * 0.5, 0.35, 'sine', 0.05, 2600 + i * 200);
  },
  /** Nobody laughs. */
  crickets(): void {
    if (!ready()) return;
    const t = now();
    for (let k = 0; k < 4; k++) for (let i = 0; i < 4; i++) tone(4300, t + k * 0.55 + i * 0.045, 0.03, 'sine', 0.05);
  },
  /** Steam horn for a new round. */
  horn(): void {
    if (!ready()) return;
    const t = now();
    for (const f of [87.3, 110, 130.8]) {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      const lp = ctx!.createBiquadFilter();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 0.97, t);
      o.frequency.linearRampToValueAtTime(f, t + 0.15);
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.12);
      g.gain.setValueAtTime(0.12, t + 1.3);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
      o.connect(lp).connect(g).connect(master!);
      o.start(t);
      o.stop(t + 1.9);
    }
    noise(t, 1.6, 0.05, 300, 2000);
  },
  /** A voting card flips. */
  flip(): void {
    if (!ready()) return;
    const t = now();
    noise(t, 0.08, 0.25, 2500, 9000);
    noise(t + 0.1, 0.06, 0.15, 1500, 6000);
  },
  /** Points tally. */
  coins(): void {
    if (!ready()) return;
    const t = now();
    for (let i = 0; i < 5; i++) tone(1300 + i * 180, t + i * 0.05, 0.08, 'square', 0.04);
  },
  fanfare(): void {
    if (!ready()) return;
    const t = now();
    [60, 64, 67, 72, 67, 72, 76].forEach((m, i) => {
      piano(mtof(m), t + i * 0.12, i === 6 ? 1.4 : 0.25, 0.2, master!);
      piano(mtof(m - 12), t + i * 0.12, 0.2, 0.1, master!);
    });
    sfx.applause(1);
  },
};

// ------------------------------------------------------------------ music: a ragtime house band

/** Eight bars in C: [bass root, bass fifth, chord]. */
const BARS: Array<[number, number, number[]]> = [
  [36, 43, [60, 64, 67]], [36, 43, [60, 64, 67]], [41, 48, [60, 65, 69]], [41, 48, [60, 65, 69]],
  [36, 43, [60, 64, 67]], [45, 40, [61, 64, 67]], [38, 45, [62, 66, 69]], [43, 38, [59, 62, 65]],
];
/** Syncopated right hand: 8 eighths per bar (0 = rest), relative to the bar's chord. */
const MEL = [
  [76, 0, 79, 76, 0, 72, 74, 0], [76, 75, 76, 0, 72, 0, 67, 0], [77, 0, 81, 77, 0, 72, 74, 0], [77, 76, 77, 0, 81, 0, 79, 0],
  [79, 0, 76, 79, 0, 84, 83, 0], [81, 0, 79, 76, 0, 73, 76, 0], [78, 0, 81, 78, 0, 74, 72, 0], [71, 74, 77, 79, 0, 77, 74, 71],
];

export function music(kind: Mood | null): void {
  if (kind === musicKind) return;
  musicKind = kind;
  clearInterval(musicTimer);
  if (!kind || !ctx) return;
  musicStep = 0;
  musicNext = ctx.currentTime + 0.1;
  const eighth = kind === 'rag' ? 0.16 : kind === 'think' ? 0.22 : 0.24;
  musicTimer = window.setInterval(() => {
    if (!ctx || muted) return;
    while (musicNext < ctx.currentTime + 0.4) {
      const at = musicNext;
      const st = musicStep;
      const bar = BARS[Math.floor(st / 8) % 8]!;
      const e = st % 8;
      if (kind === 'rag') {
        // Stride: bass on 1 and 3, chord on 2 and 4, a busy right hand on top.
        if (e === 0) piano(mtof(bar[0]), at, 0.3, 0.16);
        if (e === 4) piano(mtof(bar[1]), at, 0.3, 0.14);
        if (e === 2 || e === 6) for (const m of bar[2]) piano(mtof(m), at, 0.18, 0.05);
        const m = MEL[Math.floor(st / 8) % 8]![e]!;
        if (m) piano(mtof(m), at, 0.22, 0.07);
      } else if (kind === 'think') {
        // Writers' room: brushes and a soft walking bass, chords now and then.
        noise(at, 0.12, 0.035, 3000, 9000, musicGain!);
        if (e % 2 === 0) piano(mtof(bar[e % 4 === 0 ? 0 : 1]), at, 0.4, 0.11);
        if (e === 3) for (const m of bar[2]) piano(mtof(m), at, 0.5, 0.025);
      } else {
        // On stage: a quiet vamp under the comic.
        if (e === 0 || e === 4) piano(mtof(bar[e === 0 ? 0 : 1]), at, 0.35, 0.08);
        if (e === 2 || e === 6) noise(at, 0.1, 0.03, 3000, 9000, musicGain!);
      }
      musicStep++;
      musicNext += eighth;
    }
  }, 100);
}
