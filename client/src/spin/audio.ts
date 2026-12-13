/**
 * Spinnacle sound, all synthesized: a 1970s game-show disco band (four on the floor, octave bass,
 * electric-piano chords, string stabs), a ticking quiz bed, a marimba bed for the wheel, a heavenly
 * synth choir whenever the Grand Gyro is being grand, and the effects: wheel pegs, dings, buzzers,
 * cash, skulls, fanfares. The Gyro talks through the shared narrator.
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
let muted = localStorage.getItem('sp:muted') === '1';
setNarratorMuted(muted);
setNarratorEnabled(localStorage.getItem('sp:narrator') !== '0', false);
const MUSIC = 0.2;

export type Mood = 'groove' | 'think' | 'wheel' | 'choir';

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
  clipBase: '/spin/vo/',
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
  localStorage.setItem('sp:muted', m ? '1' : '0');
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05);
}
export const narratorOn = narratorEnabled;
export function setNarrator(on: boolean): void {
  localStorage.setItem('sp:narrator', on ? '1' : '0');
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

/** Electric piano: sine body with a bell-ish tine. */
function epiano(freq: number, at: number, dur: number, vol: number, dest: AudioNode = musicGain!): void {
  tone(freq, at, dur, 'sine', vol, undefined, dest, 0.005);
  tone(freq * 2, at, dur * 0.4, 'triangle', vol * 0.3, undefined, dest, 0.003);
  tone(freq * 7.1, at, 0.08, 'sine', vol * 0.08, undefined, dest, 0.001);
}

/** A choir "aah": detuned saws through a vowel-ish band-pass, with a slow swell and vibrato. */
function aah(freq: number, at: number, dur: number, vol: number, dest: AudioNode = musicGain!): void {
  const g = ctx!.createGain();
  const bp1 = ctx!.createBiquadFilter();
  const bp2 = ctx!.createBiquadFilter();
  bp1.type = 'bandpass'; bp1.frequency.value = 800; bp1.Q.value = 4;
  bp2.type = 'bandpass'; bp2.frequency.value = 1150; bp2.Q.value = 5;
  const mix = ctx!.createGain();
  mix.gain.value = 1;
  bp1.connect(mix);
  bp2.connect(mix);
  mix.connect(g).connect(dest);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + Math.min(0.6, dur * 0.4));
  g.gain.setValueAtTime(vol, at + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  const lfo = ctx!.createOscillator();
  const lg = ctx!.createGain();
  lfo.frequency.value = 5.2;
  lg.gain.value = freq * 0.008;
  lfo.connect(lg);
  for (const det of [-7, 0, 6]) {
    const o = ctx!.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = freq;
    o.detune.value = det;
    lg.connect(o.frequency);
    o.connect(bp1);
    o.connect(bp2);
    o.start(at);
    o.stop(at + dur + 0.05);
  }
  lfo.start(at);
  lfo.stop(at + dur + 0.05);
}

const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12);
const ready = () => !!ctx && !muted;
const now = () => ctx!.currentTime;

export const sfx = {
  /** A player joins: a bright two-note "bling". */
  join(): void {
    if (!ready()) return;
    const t = now();
    tone(1320, t, 0.25, 'sine', 0.12);
    tone(1760, t + 0.08, 0.5, 'sine', 0.1);
  },
  /** One peg of the wheel passing the pointer. */
  peg(vol = 1): void {
    if (!ready()) return;
    const t = now();
    noise(t, 0.025, 0.18 * vol, 2500, 9000);
    tone(2200, t, 0.03, 'square', 0.03 * vol);
  },
  tick(urgent = false): void {
    if (!ready()) return;
    noise(now(), 0.03, urgent ? 0.22 : 0.1, urgent ? 3000 : 1800, 9000);
  },
  /** Right answer. */
  ding(): void {
    if (!ready()) return;
    const t = now();
    tone(1568, t, 0.5, 'sine', 0.14);
    tone(2093, t + 0.07, 0.6, 'sine', 0.1);
  },
  /** Wrong answer / frozen. */
  buzz(): void {
    if (!ready()) return;
    const t = now();
    tone(140, t, 0.35, 'sawtooth', 0.1, 110);
    tone(147, t, 0.35, 'square', 0.05, 116);
  },
  /** A slice dropping onto the wheel. */
  plonk(): void {
    if (!ready()) return;
    const t = now();
    tone(660, t, 0.1, 'triangle', 0.16, 440);
    noise(t, 0.03, 0.05, 2000, 6000);
  },
  /** Points paid out. */
  cash(): void {
    if (!ready()) return;
    const t = now();
    for (let i = 0; i < 8; i++) tone(1400 + (i % 4) * 260, t + i * 0.055, 0.12, 'square', 0.035);
    tone(2637, t + 0.48, 0.6, 'sine', 0.08);
  },
  /** Nobody on the wedge. */
  whomp(): void {
    if (!ready()) return;
    const t = now();
    tone(392, t, 0.25, 'triangle', 0.14, 330);
    tone(311, t + 0.28, 0.6, 'triangle', 0.14, 220);
  },
  skull(): void {
    if (!ready()) return;
    const t = now();
    [64, 63, 62, 61].forEach((m, i) => tone(mtof(m - 12), t + i * 0.22, i === 3 ? 0.9 : 0.24, 'sawtooth', 0.08, undefined, master!, 0.01));
    noise(t + 0.7, 0.8, 0.08, 80, 600);
  },
  /** The wheel starts spinning. */
  whoosh(): void {
    if (!ready()) return;
    const t = now();
    noise(t, 0.6, 0.18, 400, 3000);
    tone(200, t, 0.5, 'sine', 0.06, 600);
  },
  /** The Gyro makes a pronouncement: a choir swell. */
  heavenly(): void {
    if (!ready()) return;
    const t = now();
    for (const m of [60, 64, 67, 72]) aah(mtof(m), t, 2.6, 0.05, master!);
  },
  fanfare(): void {
    if (!ready()) return;
    const t = now();
    [67, 72, 76, 79, 76, 79, 84].forEach((m, i) => {
      tone(mtof(m), t + i * 0.11, i === 6 ? 1.2 : 0.2, 'sawtooth', 0.05, undefined, master!, 0.01);
      tone(mtof(m), t + i * 0.11, i === 6 ? 1.2 : 0.2, 'square', 0.03, undefined, master!, 0.01);
    });
    for (const m of [72, 76, 79, 84]) aah(mtof(m), t + 0.75, 2.4, 0.04, master!);
  },
  /** Round / phase sting. */
  sting(): void {
    if (!ready()) return;
    const t = now();
    for (const m of [60, 67, 72, 76]) tone(mtof(m), t, 0.5, 'sawtooth', 0.035, undefined, master!, 0.01);
    noise(t, 0.4, 0.1, 5000, 14000);
  },
  /** A new clue / a vote. */
  blip(): void {
    if (!ready()) return;
    tone(988, now(), 0.12, 'sine', 0.1, 1318);
  },
};

// ------------------------------------------------------------------ music

/** Four bars, Fmaj7 – Em7 – Dm7 – Cmaj7-ish disco loop: [bass, chord]. */
const BARS: Array<[number, number[]]> = [[41, [64, 69, 72, 76]], [40, [62, 67, 71, 74]], [38, [60, 65, 69, 72]], [36, [59, 64, 67, 71]]];
const ARP = [0, 2, 1, 3, 2, 1, 3, 2];

export function music(kind: Mood | null): void {
  if (kind === musicKind) return;
  musicKind = kind;
  clearInterval(musicTimer);
  if (!kind || !ctx) return;
  musicStep = 0;
  musicNext = ctx.currentTime + 0.1;
  const sixteenth = kind === 'groove' ? 0.125 : kind === 'think' ? 0.14 : kind === 'wheel' ? 0.12 : 0.25;
  musicTimer = window.setInterval(() => {
    if (!ctx || muted) return;
    while (musicNext < ctx.currentTime + 0.4) {
      const at = musicNext;
      const st = musicStep;
      const bar = BARS[Math.floor(st / 16) % 4]!;
      const s = st % 16;
      const G = musicGain!;
      if (kind === 'groove') {
        if (s % 4 === 0) tone(110, at, 0.18, 'sine', 0.5, 45, G, 0.003); // kick
        if (s % 4 === 2) noise(at, 0.05, 0.08, 7000, 14000, G); // open hat
        if (s === 4 || s === 12) noise(at, 0.12, 0.12, 1500, 8000, G); // clap
        if (s % 2 === 0) tone(mtof(bar[0] + (s % 4 === 2 ? 12 : 0)), at, 0.12, 'square', 0.06, undefined, G, 0.004); // octave bass
        if (s === 2 || s === 7 || s === 10) for (const m of bar[1]) epiano(mtof(m), at, 0.3, 0.035);
        if (s === 0 && Math.floor(st / 16) % 2 === 0) for (const m of bar[1].slice(1)) tone(mtof(m + 12), at, 0.18, 'sawtooth', 0.012, undefined, G, 0.01); // string stab
      } else if (kind === 'think') {
        if (s % 4 === 0) noise(at, 0.03, 0.08, 3000, 9000, G); // clock
        if (s % 4 === 2) noise(at, 0.02, 0.04, 4500, 9000, G);
        if (s === 0 || s === 8) tone(mtof(bar[0]), at, 0.5, 'triangle', 0.14, undefined, G, 0.01);
        if (s === 0 && Math.floor(st / 16) % 2 === 0) for (const m of bar[1]) aah(mtof(m), at, 4, 0.012, G);
        if (s === 6 || s === 14) epiano(mtof(bar[1][ARP[(st >> 1) % 8]! % 4]! + 12), at, 0.3, 0.03);
      } else if (kind === 'wheel') {
        // Marimba arpeggios and a bouncy bass.
        const m = bar[1][ARP[s % 8]! % 4]! + (s >= 8 ? 12 : 0);
        tone(mtof(m), at, 0.16, 'sine', 0.06, undefined, G, 0.002);
        tone(mtof(m) * 4, at, 0.04, 'sine', 0.015, undefined, G, 0.001);
        if (s % 8 === 0) tone(mtof(bar[0]), at, 0.3, 'triangle', 0.16, undefined, G, 0.005);
        if (s % 8 === 4) tone(mtof(bar[0] + 7), at, 0.2, 'triangle', 0.1, undefined, G, 0.005);
        if (s % 4 === 2) noise(at, 0.03, 0.04, 6000, 12000, G);
      } else {
        // Choir: long chords on the bar, a harp run now and then.
        if (s === 0) for (const m of bar[1]) aah(mtof(m), at, 4.2, 0.03, G);
        if (s === 0) tone(mtof(bar[0]), at, 4, 'sine', 0.08, undefined, G, 0.3);
        if (s >= 8 && Math.floor(st / 16) % 2 === 1) epiano(mtof(bar[1][s % 4]! + 12), at, 0.6, 0.02);
      }
      musicStep++;
      musicNext += sixteenth;
    }
  }, 100);
}
