/**
 * Slingularity sound, all synthesized: a synthwave house band (pulsing bass, arpeggios, gated
 * drums) and laser-y effects. Quasar Quinn talks through the shared narrator.
 */
import { configureNarrator, hush, narratorOn as narratorEnabled, setNarratorEnabled, setNarratorMuted } from '../voice/narrator';
import { VOICE } from './voice-lines';

export { onTalking, prepareLines, say, startVoice } from '../voice/narrator';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let musicGain: GainNode | null = null;
let muted = localStorage.getItem('sg:muted') === '1';
setNarratorMuted(muted);
setNarratorEnabled(localStorage.getItem('sg:narrator') !== '0', false);
const MUSIC = 0.18;

export type Mood = 'lobby' | 'battle' | 'tense' | 'results';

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
  clipBase: '/sling/vo/',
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
  localStorage.setItem('sg:muted', m ? '1' : '0');
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05);
}
export const narratorOn = narratorEnabled;
export function setNarrator(on: boolean): void {
  localStorage.setItem('sg:narrator', on ? '1' : '0');
  setNarratorEnabled(on);
  if (!on) hush();
}

let noiseBuf: AudioBuffer | null = null;
function noise(): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === ctx!.sampleRate) return noiseBuf;
  const b = ctx!.createBuffer(1, ctx!.sampleRate, ctx!.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return (noiseBuf = b);
}

function tone(freq: number, at: number, dur: number, type: OscillatorType, vol: number, to?: number, dest: AudioNode = master!, attack = 0.005): void {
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
  o.stop(at + dur + 0.05);
}

function hiss(at: number, dur: number, vol: number, f: number, q = 1, type: BiquadFilterType = 'bandpass', dest: AudioNode = master!, to?: number): void {
  const s = ctx!.createBufferSource();
  s.buffer = noise();
  s.loop = true;
  const bp = ctx!.createBiquadFilter();
  bp.type = type;
  bp.frequency.setValueAtTime(f, at);
  if (to) bp.frequency.exponentialRampToValueAtTime(to, at + dur);
  bp.Q.value = q;
  const g = ctx!.createGain();
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  s.connect(bp).connect(g).connect(dest);
  s.start(at);
  s.stop(at + dur + 0.05);
}

const live = () => !!ctx && !muted;
const now = () => ctx!.currentTime;

export const sfx = {
  join(): void { if (!live()) return; const t = now(); [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.06, 0.18, 'square', 0.06)); },
  fling(): void { if (!live()) return; const t = now(); hiss(t, 0.3, 0.25, 900, 2, 'bandpass', master!, 3500); tone(300, t, 0.2, 'sawtooth', 0.05, 900); },
  hit(f = 0.5): void { if (!live()) return; const t = now(); tone(140 + f * 80, t, 0.16, 'square', 0.12 + f * 0.1, 50); hiss(t, 0.08, 0.3 * f + 0.1, 2500, 0.8); },
  kill(): void { if (!live()) return; const t = now(); tone(880, t, 0.12, 'square', 0.1, 1760); tone(1320, t + 0.07, 0.2, 'square', 0.08, 2640); hiss(t, 0.25, 0.3, 4000, 0.7); },
  boom(big = 1): void { if (!live()) return; const t = now(); tone(90, t, 0.5 * big, 'sine', 0.4, 30); hiss(t, 0.6 * big, 0.5, 600, 0.6, 'lowpass', master!, 120); },
  ko(): void { if (!live()) return; const t = now(); tone(600, t, 0.7, 'triangle', 0.14, 120); },
  revive(): void { if (!live()) return; const t = now(); [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.05, 0.22, 'triangle', 0.1)); },
  grab(): void { if (!live()) return; const t = now(); [523, 784, 1047, 1568].forEach((f, i) => tone(f, t + i * 0.045, 0.16, 'square', 0.07)); },
  tele(): void { if (!live()) return; const t = now(); tone(2000, t, 0.25, 'sawtooth', 0.04, 200); },
  port(): void { if (!live()) return; const t = now(); tone(200, t, 0.3, 'sine', 0.12, 1600); },
  bounce(): void { if (!live()) return; const t = now(); tone(160, t, 0.25, 'sine', 0.2, 640); },
  nope(): void { if (!live()) return; const t = now(); tone(110, t, 0.12, 'square', 0.07); tone(104, t + 0.1, 0.12, 'square', 0.07); },
  heal(): void { if (!live()) return; const t = now(); tone(880, t, 0.15, 'sine', 0.1, 1320); },
  hurt(): void { if (!live()) return; const t = now(); tone(220, t, 0.14, 'sawtooth', 0.08, 110); },
  sting(good: boolean): void {
    if (!live()) return;
    const t = now();
    (good ? [523, 659, 784, 1047, 1319] : [392, 370, 349, 330, 196]).forEach((f, i) => tone(f, t + i * 0.11, 0.35, good ? 'square' : 'sawtooth', 0.07));
  },
  fanfare(): void { if (!live()) return; const t = now(); [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.36], [784, 0.6], [1047, 0.72]].forEach(([f, d]) => tone(f!, t + d!, 0.4, 'square', 0.08)); },
  tick(hi: boolean): void { if (!live()) return; tone(hi ? 1500 : 1000, now(), 0.05, 'square', 0.05); },
};

// ------------------------------------------------------------------ the band

let musicKind: Mood | null = null;
let musicTimer = 0;
let step = 0;
let next = 0;
const BPM: Record<Mood, number> = { lobby: 112, battle: 132, tense: 140, results: 104 };
// A minor-ish synthwave progression (Am F C G), roots in Hz.
const ROOTS = [110, 87.31, 130.81, 98];
const ARP = [0, 3, 7, 12, 7, 3, 10, 7];

export function music(kind: Mood | null): void {
  if (kind === musicKind) return;
  musicKind = kind;
  clearInterval(musicTimer);
  if (!kind || !ctx) return;
  step = 0;
  next = ctx.currentTime + 0.05;
  musicTimer = window.setInterval(schedule, 50);
}

function schedule(): void {
  if (!ctx || !musicKind || !musicGain) return;
  const spb = 60 / BPM[musicKind] / 4; // 16ths
  while (next < ctx.currentTime + 0.25) {
    const bar = Math.floor(step / 16) % 4, s = step % 16;
    const root = ROOTS[bar]!;
    const m = musicKind;
    // Bass: pulsing 8ths.
    if (s % 2 === 0) tone(root * (s % 8 === 6 ? 2 : 1) / 2, next, spb * 1.6, 'sawtooth', m === 'results' ? 0.12 : 0.16, undefined, musicGain);
    // Arp.
    if (m !== 'results' || s % 2 === 0) tone(root * 2 * 2 ** (ARP[s % 8]! / 12) * (m === 'tense' ? 1.0595 ** (s % 4 === 0 ? 1 : 0) : 1), next, spb * 0.9, 'square', 0.035, undefined, musicGain);
    // Drums.
    if (m !== 'lobby' || bar % 2 === 0 || s < 8) {
      if (s % 4 === 0) tone(120, next, 0.18, 'sine', 0.35, 40, musicGain);
      if (s % 8 === 4) hiss(next, 0.16, 0.22, 1800, 0.7, 'bandpass', musicGain);
      if (s % 2 === 1 && m !== 'results') hiss(next, 0.04, 0.08, 9000, 1, 'highpass', musicGain);
    }
    // Pad stab each bar.
    if (s === 0) for (const k of [0, 3, 7]) tone(root * 4 * 2 ** (k / 12), next, spb * 14, 'triangle', 0.02, undefined, musicGain, 0.3);
    next += spb;
    step++;
  }
}
