/**
 * Roundabout sound, all synthesized: wooden word tiles clacking into place, guess blips, a "warm!"
 * shimmer for close guesses, a bell for the right one, and a little swung lounge-jazz loop (walking
 * bass, electric-piano sevenths, brushed snare). The host talks through the shared neural narrator.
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
let muted = localStorage.getItem('rb:muted') === '1';
setNarratorMuted(muted);
setNarratorEnabled(localStorage.getItem('rb:narrator') !== '0', false);
const MUSIC = 0.2;

export type Mood = 'lobby' | 'think' | 'rapid';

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
  clipBase: '/roundabout/vo/',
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
  localStorage.setItem('rb:muted', m ? '1' : '0');
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05);
}
export const narratorOn = narratorEnabled;
export function setNarrator(on: boolean): void {
  localStorage.setItem('rb:narrator', on ? '1' : '0');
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

/** Electric-piano-ish note: a sine with a bell overtone. */
function ep(freq: number, at: number, dur: number, vol: number, dest: AudioNode): void {
  tone(freq, at, dur, 'sine', vol, undefined, dest, 0.01);
  tone(freq * 2, at, dur * 0.4, 'sine', vol * 0.25, undefined, dest, 0.005);
  tone(freq * 3.01, at, dur * 0.15, 'sine', vol * 0.08, undefined, dest, 0.003);
}

const ready = () => !!ctx && !muted;
const now = () => ctx!.currentTime;

export const sfx = {
  /** A wooden word tile dropping into its slot. */
  tile(pitch = 1): void {
    if (!ready()) return;
    const t = now();
    tone(820 * pitch, t, 0.06, 'triangle', 0.22, 560 * pitch);
    noise(t, 0.035, 0.18, 1800, 6000);
  },
  /** A sentence slides in. */
  slide(): void {
    if (!ready()) return;
    const t = now();
    noise(t, 0.28, 0.1, 900, 4000);
    tone(220, t, 0.25, 'sine', 0.12, 330);
  },
  /** Someone joins. */
  join(): void {
    if (!ready()) return;
    const t = now();
    ep(523, t, 0.3, 0.2, master!);
    ep(784, t + 0.08, 0.4, 0.18, master!);
  },
  /** A guess lands on the board. */
  guess(): void {
    if (!ready()) return;
    const t = now();
    tone(520 + Math.random() * 120, t, 0.09, 'sine', 0.2, 380);
  },
  /** A close guess: a warm shimmer. */
  close(): void {
    if (!ready()) return;
    const t = now();
    [659, 831, 988].forEach((f, i) => ep(f, t + i * 0.05, 0.45, 0.12, master!));
  },
  /** Got it! A bell and a rising run. */
  correct(): void {
    if (!ready()) return;
    const t = now();
    [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, t + i * 0.055, 0.3, 'triangle', 0.13));
    tone(2093, t + 0.3, 1.4, 'sine', 0.14);
    tone(2637, t + 0.3, 1.0, 'sine', 0.05);
    noise(t + 0.28, 0.6, 0.05, 7000);
  },
  /** Time's up / nobody got it: a slide-whistle droop. */
  miss(): void {
    if (!ready()) return;
    const t = now();
    tone(880, t, 0.9, 'sine', 0.16, 220);
    tone(110, t + 0.75, 0.5, 'triangle', 0.18, 82);
  },
  /** The roundabout spins up for a new turn. */
  whirl(): void {
    if (!ready()) return;
    const t = now();
    for (let i = 0; i < 8; i++) tone(300 + i * 70, t + i * 0.04, 0.08, 'triangle', 0.06);
    noise(t, 0.45, 0.08, 1500, 6000);
  },
  /** A card flips over. */
  flip(): void {
    if (!ready()) return;
    const t = now();
    noise(t, 0.08, 0.25, 2500, 9000);
    noise(t + 0.1, 0.06, 0.15, 1500, 6000);
  },
  tick(urgent = false): void {
    if (!ready()) return;
    tone(urgent ? 1760 : 1180, now(), 0.035, 'square', 0.04);
  },
  points(): void {
    if (!ready()) return;
    const t = now();
    for (let i = 0; i < 5; i++) tone(988 + i * 160, t + i * 0.045, 0.08, 'square', 0.045);
  },
  fanfare(): void {
    if (!ready()) return;
    const t = now();
    [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => {
      ep(f, t + i * 0.11, i === 6 ? 1.2 : 0.2, 0.16, master!);
      tone(f / 2, t + i * 0.11, i === 6 ? 1 : 0.15, 'triangle', 0.08);
    });
    noise(t + 0.7, 1, 0.08, 6000);
  },
};

// ------------------------------------------------------------------ music: swung lounge jazz

/** ii–V–I–VI in F, as [bass walk (4 per bar), chord voicing]. */
const BARS: Array<[number[], number[]]> = [
  [[98, 110, 117, 131], [174.6, 220, 261.6, 329.6]], // Gm7
  [[131, 123, 117, 110], [164.8, 233.1, 293.7, 349.2]], // C7
  [[87.3, 98, 110, 131], [174.6, 220, 261.6, 329.6].map((f) => f * 1.0)], // Fmaj7
  [[147, 139, 131, 117], [185, 220, 277.2, 349.2]], // D7
];

export function music(kind: Mood | null): void {
  if (kind === musicKind) return;
  musicKind = kind;
  clearInterval(musicTimer);
  if (!kind || !ctx) return;
  musicStep = 0;
  musicNext = ctx.currentTime + 0.1;
  const beat = kind === 'lobby' ? 0.5 : kind === 'think' ? 0.46 : 0.36;
  musicTimer = window.setInterval(() => {
    if (!ctx || muted) return;
    while (musicNext < ctx.currentTime + 0.4) {
      const bar = BARS[Math.floor(musicStep / 4) % 4]!;
      const b = musicStep % 4;
      const at = musicNext;
      // Walking bass, plucked.
      tone(bar[0][b]!, at, beat * 0.9, 'triangle', 0.4, undefined, musicGain!, 0.006);
      tone(bar[0][b]! * 2, at, beat * 0.2, 'sine', 0.08, undefined, musicGain!, 0.004);
      // Ride-ish brush: on every beat plus the swung "and".
      noise(at, 0.09, 0.05, 5000, 11000, musicGain!);
      noise(at + beat * 0.66, 0.06, 0.035, 6000, 12000, musicGain!);
      if (b === 1 || b === 3) noise(at, 0.16, kind === 'rapid' ? 0.09 : 0.06, 900, 4500, musicGain!);
      // Comping: chords on 1 and the swung "and" of 2.
      if (b === 0) for (const f of bar[1]) ep(f, at, beat * 1.4, 0.05, musicGain!);
      if (b === 1 && kind !== 'lobby') for (const f of bar[1]) ep(f, at + beat * 0.66, beat * 0.6, 0.035, musicGain!);
      // A lazy little melody on top in the lobby.
      if (kind === 'lobby' && (musicStep % 8 === 2 || musicStep % 8 === 6)) ep(bar[1][3]! * 2, at + beat * 0.33, beat * 1.2, 0.04, musicGain!);
      musicStep++;
      musicNext += beat;
    }
  }, 100);
}
