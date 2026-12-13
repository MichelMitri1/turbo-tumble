/**
 * Out of Context sound: all synthesized. Notification pings, send whooshes, glitches, likes, a reveal
 * sting and a lo-fi synth loop for the lobby and writing. The host talks through the shared neural
 * narrator (client/src/voice/narrator.ts) in the same voice as Punchline Press.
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
let muted = localStorage.getItem('oc:muted') === '1';
setNarratorMuted(muted);
setNarratorEnabled(localStorage.getItem('oc:narrator') !== '0', false);
const MUSIC = 0.2;

export type Mood = 'lobby' | 'write' | 'tense';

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
  clipBase: '/ooc/vo/',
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
  localStorage.setItem('oc:muted', m ? '1' : '0');
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05);
}
export const narratorOn = narratorEnabled;
export function setNarrator(on: boolean): void {
  localStorage.setItem('oc:narrator', on ? '1' : '0');
  setNarratorEnabled(on);
  if (!on) hush();
}

function noiseBuffer(sec: number): AudioBuffer {
  const b = ctx!.createBuffer(1, Math.floor(ctx!.sampleRate * sec), ctx!.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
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
const now = () => ctx!.currentTime;

export const sfx = {
  /** A phone notification: two bright pings. */
  notif(): void {
    if (!ready()) return;
    const t = now();
    tone(1568, t, 0.16, 'sine', 0.22);
    tone(2093, t + 0.09, 0.28, 'sine', 0.2);
  },
  /** Someone joins: a bubble pop. */
  join(): void {
    if (!ready()) return;
    const t = now();
    tone(420, t, 0.12, 'sine', 0.35, 980);
    tone(1300, t + 0.06, 0.14, 'triangle', 0.1);
  },
  /** Message sent: an upward whoosh. */
  send(): void {
    if (!ready()) return;
    const t = now();
    tone(300, t, 0.22, 'sine', 0.18, 1400);
    noise(t, 0.2, 0.12, 2500, 9000);
  },
  /** Digital glitch for scene changes. */
  glitch(len = 0.35): void {
    if (!ready()) return;
    const t = now();
    for (let i = 0; i < len / 0.035; i++) {
      const f = 80 + Math.random() * 1800;
      tone(f, t + i * 0.035, 0.03, 'square', 0.05 + Math.random() * 0.05);
    }
    noise(t, len, 0.1, 3000, 12000);
  },
  /** Screenshot shutter: a post gets cropped in. */
  shutter(): void {
    if (!ready()) return;
    const t = now();
    noise(t, 0.04, 0.4, 2000, 9000);
    noise(t + 0.07, 0.05, 0.3, 1500, 7000);
    tone(180, t, 0.06, 'square', 0.06, 90);
  },
  /** A like / vote landing. */
  pop(pitch = 1): void {
    if (!ready()) return;
    const t = now();
    tone(660 * pitch, t, 0.1, 'sine', 0.3, 1320 * pitch);
    tone(1980 * pitch, t + 0.03, 0.08, 'triangle', 0.06);
  },
  tick(urgent = false): void {
    if (!ready()) return;
    tone(urgent ? 1900 : 1250, now(), 0.04, 'square', 0.05);
  },
  /** The tense build before a reveal. */
  riser(sec = 1.2): void {
    if (!ready()) return;
    const t = now();
    tone(110, t, sec, 'sawtooth', 0.06, 440, master!, sec * 0.8);
    for (let i = 0; i < sec / 0.06; i++) noise(t + i * 0.06, 0.04, 0.02 + (i / (sec / 0.06)) * 0.1, 3000, 9000);
  },
  /** "What they actually said": a low dun-dun. */
  reveal(): void {
    if (!ready()) return;
    const t = now();
    tone(98, t, 0.35, 'sawtooth', 0.18, 92);
    tone(92.5, t + 0.42, 0.8, 'sawtooth', 0.2, 80);
    tone(49, t, 1.2, 'sine', 0.4);
    noise(t + 0.42, 0.6, 0.06, 200, 1200);
  },
  /** Trending: a bright arpeggio and a bell. */
  trending(): void {
    if (!ready()) return;
    const t = now();
    [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, t + i * 0.06, 0.25, 'triangle', 0.12));
    tone(2093, t + 0.4, 1.2, 'sine', 0.12);
    noise(t + 0.38, 0.8, 0.06, 7000);
  },
  points(): void {
    if (!ready()) return;
    const t = now();
    for (let i = 0; i < 5; i++) tone(988 + i * 160, t + i * 0.045, 0.08, 'square', 0.05);
  },
  sad(): void {
    if (!ready()) return;
    const t = now();
    [440, 415, 392, 330].forEach((f, i) => tone(f, t + i * 0.25, i === 3 ? 0.8 : 0.22, 'triangle', 0.12));
  },
  fanfare(): void {
    if (!ready()) return;
    const t = now();
    [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => {
      tone(f, t + i * 0.1, i === 6 ? 0.9 : 0.15, 'square', 0.07);
      tone(f / 2, t + i * 0.1, i === 6 ? 0.9 : 0.15, 'triangle', 0.1);
    });
    noise(t + 0.6, 1, 0.1, 6000);
  },
};

// ------------------------------------------------------------------ music

/** A lo-fi synth loop: soft kick, hats, a bass walk and a plucked arpeggio. Three moods. */
const PROG = [[110, 165, 220, 262, 330], [98, 147, 196, 247, 294], [87.3, 131, 175, 220, 262], [98, 147, 196, 247, 294]];

export function music(kind: Mood | null): void {
  if (kind === musicKind) return;
  musicKind = kind;
  clearInterval(musicTimer);
  if (!kind || !ctx) return;
  musicStep = 0;
  musicNext = ctx.currentTime + 0.1;
  const step = kind === 'lobby' ? 0.2 : kind === 'write' ? 0.17 : 0.14;
  musicTimer = window.setInterval(() => {
    if (!ctx || muted) return;
    while (musicNext < ctx.currentTime + 0.3) {
      const s = musicStep % 64;
      const chord = PROG[Math.floor(s / 16)]!;
      const at = musicNext;
      if (s % 4 === 0) tone(kind === 'tense' ? 70 : 58, at, 0.22, 'sine', 0.55, 38, musicGain!);
      if (s % 2 === 1) noise(at, 0.04, 0.05, 6000, 12000, musicGain!);
      if (s % 8 === 4 && kind !== 'lobby') noise(at, 0.12, 0.07, 1200, 5000, musicGain!);
      if (s % 4 === 0) tone(chord[0]! / 2, at, step * 3.5, 'triangle', 0.32, undefined, musicGain!);
      const arp = [0, 2, 3, 4, 3, 2, 1, 2][s % 8]!;
      if (kind !== 'tense' || s % 2 === 0) tone(chord[arp]! * 2, at, step * 1.6, 'triangle', 0.07, undefined, musicGain!, 0.004);
      if (s % 16 === 0) for (const f of chord.slice(1, 4)) tone(f, at, step * 14, 'sine', 0.035, undefined, musicGain!, 0.4);
      musicStep++;
      musicNext += step;
    }
  }, 100);
}
