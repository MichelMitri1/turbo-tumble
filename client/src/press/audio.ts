/**
 * Punchline Press sound: everything is synthesized (no samples). Clay plops and squishes, a
 * drumroll, rimshots and a little lounge loop for the lobby and writing. The narrator reads prompts
 * and answers in a neural voice (client/src/voice/narrator.ts).
 */
import { configureNarrator, hush, narratorOn as narratorEnabled, setNarratorEnabled, setNarratorMuted } from '../voice/narrator';
import { VOICE } from './voice-lines';

export { prepareLines, say, startVoice } from '../voice/narrator';
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let musicGain: GainNode | null = null;
let musicTimer = 0;
let musicStep = 0;
let musicNext = 0;
let musicKind: 'lobby' | 'write' | null = null;
let muted = localStorage.getItem('pp:muted') === '1';
setNarratorMuted(muted);
setNarratorEnabled(localStorage.getItem('pp:narrator') !== '0', false);

export function unlockAudio(): void {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(ctx.destination);
    musicGain = ctx.createGain();
    musicGain.gain.value = 0.22;
    musicGain.connect(master);
  }
  void ctx.resume();
}

export const isMuted = () => muted;
export function setMuted(m: boolean): void {
  muted = m;
  setNarratorMuted(m);
  localStorage.setItem('pp:muted', m ? '1' : '0');
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05);
  if (m) hush();
}
export const narratorOn = narratorEnabled;
export function setNarrator(on: boolean): void {
  localStorage.setItem('pp:narrator', on ? '1' : '0');
  setNarratorEnabled(on);
}

function noiseBuffer(sec: number): AudioBuffer {
  const b = ctx!.createBuffer(1, Math.floor(ctx!.sampleRate * sec), ctx!.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

function tone(freq: number, at: number, dur: number, type: OscillatorType, vol: number, to?: number, dest: AudioNode = master!): void {
  const o = ctx!.createOscillator();
  const g = ctx!.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (to) o.frequency.exponentialRampToValueAtTime(to, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(dest);
  o.start(at);
  o.stop(at + dur + 0.02);
}

function noise(at: number, dur: number, vol: number, hp: number, lp = 12000, dest: AudioNode = master!): void {
  const s = ctx!.createBufferSource();
  s.buffer = noiseBuffer(dur + 0.05);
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
  s.start(at);
  s.stop(at + dur + 0.05);
}

const ready = () => !!ctx && !muted;

export const sfx = {
  /** A lump of clay plopping down. */
  stamp(pitch = 1): void {
    if (!ready()) return;
    const t = ctx!.currentTime;
    tone(240 * pitch, t, 0.17, 'sine', 0.8, 62);
    tone(520 * pitch, t, 0.05, 'triangle', 0.12, 180);
    noise(t, 0.09, 0.35, 120, 900);
  },
  /** Someone joins: a rubbery boing. */
  join(): void {
    if (!ready()) return;
    const t = ctx!.currentTime;
    const o = ctx!.createOscillator();
    const g = ctx!.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(330, t);
    o.frequency.exponentialRampToValueAtTime(660, t + 0.08);
    o.frequency.exponentialRampToValueAtTime(420, t + 0.35);
    const lfo = ctx!.createOscillator();
    const lg = ctx!.createGain();
    lfo.frequency.value = 22;
    lg.gain.value = 30;
    lfo.connect(lg).connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(g).connect(master!);
    o.start(t); lfo.start(t);
    o.stop(t + 0.42); lfo.stop(t + 0.42);
  },
  /** Clay being stretched and squished (a card or round title squishes in). */
  press(dur = 0.7): void {
    if (!ready()) return;
    const t = ctx!.currentTime;
    const n = Math.max(2, Math.round(dur / 0.16));
    for (let i = 0; i < n; i++) {
      tone(140 + i * 35, t + i * 0.13, 0.12, 'sine', 0.35, 240 + i * 40);
      noise(t + i * 0.13, 0.08, 0.16, 150, 1100);
    }
  },
  /** A quick wet squish. */
  paper(): void {
    if (!ready()) return;
    const t = ctx!.currentTime;
    tone(180, t, 0.14, 'sine', 0.35, 430);
    noise(t, 0.12, 0.2, 200, 1400);
  },
  tick(urgent = false): void {
    if (!ready()) return;
    tone(urgent ? 1800 : 1200, ctx!.currentTime, 0.05, 'square', 0.06);
  },
  drumroll(sec: number): void {
    if (!ready()) return;
    const t = ctx!.currentTime;
    for (let i = 0; i < sec / 0.045; i++) noise(t + i * 0.045, 0.05, 0.08 + (i / (sec / 0.045)) * 0.2, 600, 4500);
  },
  /** Ba-dum-tss. */
  rimshot(): void {
    if (!ready()) return;
    const t = ctx!.currentTime;
    tone(180, t, 0.12, 'sine', 0.6, 90);
    tone(140, t + 0.16, 0.14, 'sine', 0.7, 70);
    noise(t + 0.34, 0.6, 0.35, 5000);
  },
  fanfare(): void {
    if (!ready()) return;
    const t = ctx!.currentTime;
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => {
      tone(f, t + i * 0.11, i === 5 ? 0.7 : 0.16, 'square', 0.09);
      tone(f / 2, t + i * 0.11, i === 5 ? 0.7 : 0.16, 'triangle', 0.12);
    });
    noise(t + 0.55, 0.9, 0.12, 6000);
  },
  sad(): void {
    if (!ready()) return;
    const t = ctx!.currentTime;
    [392, 370, 349, 330].forEach((f, i) => tone(f, t + i * 0.32, i === 3 ? 0.9 : 0.3, 'sawtooth', 0.07, i === 3 ? 300 : undefined));
  },
  points(): void {
    if (!ready()) return;
    const t = ctx!.currentTime;
    for (let i = 0; i < 6; i++) tone(880 + i * 140, t + i * 0.04, 0.08, 'triangle', 0.08);
  },
};

// ------------------------------------------------------------------ music

/** A walking upright-bass line with brushes, in two moods. */
const BASS = [55, 65.4, 73.4, 82.4, 87.3, 82.4, 73.4, 65.4, 49, 58.3, 65.4, 73.4, 77.8, 73.4, 65.4, 58.3];
const CHORDS = [[220, 277, 330, 392], [196, 247, 294, 349]];

export function music(kind: 'lobby' | 'write' | null): void {
  if (kind === musicKind) return;
  musicKind = kind;
  clearInterval(musicTimer);
  if (!kind || !ctx) return;
  musicStep = 0;
  musicNext = ctx.currentTime + 0.1;
  const beat = kind === 'lobby' ? 0.42 : 0.33;
  musicTimer = window.setInterval(() => {
    if (!ctx || muted) return;
    while (musicNext < ctx.currentTime + 0.25) {
      const i = musicStep % BASS.length;
      tone(BASS[i]!, musicNext, beat * 0.9, 'triangle', 0.5, undefined, musicGain!);
      noise(musicNext + beat / 2, 0.07, 0.05, 4000, 9000, musicGain!);
      if (musicStep % 2 === 0) noise(musicNext, 0.12, 0.04, 2500, 7000, musicGain!);
      if (musicStep % 8 === 0) for (const f of CHORDS[(musicStep / 8) % 2]!) tone(f, musicNext, beat * 3, 'sine', 0.05, undefined, musicGain!);
      musicStep++;
      musicNext += beat;
    }
  }, 100);
}

// ------------------------------------------------------------------ narrator

configureNarrator({
  clipBase: '/press/vo/',
  voice: VOICE,
  output: () => {
    if (!ctx) unlockAudio();
    return { ctx: ctx!, dest: master!, duck: musicGain, musicLevel: 0.22 };
  },
});
