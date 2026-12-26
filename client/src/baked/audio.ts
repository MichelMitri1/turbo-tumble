/**
 * Half-Baked sound, all synthesized: a space-age lounge combo (vibraphone, organ pad, upright bass and
 * brushes) for the lobby, a ticking bossa for the workshop, a soft keynote pad under the pitches, plus
 * slide-projector clacks, chip clinks, a cash register, a sad trombone and applause.
 * Mister Moolah talks through the shared narrator.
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
let muted = localStorage.getItem('hb:muted') === '1';
setNarratorMuted(muted);
setNarratorEnabled(localStorage.getItem('hb:narrator') !== '0', false);
const MUSIC = 0.18;

export type Mood = 'lounge' | 'workshop' | 'keynote';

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
  clipBase: '/baked/vo/',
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
  localStorage.setItem('hb:muted', m ? '1' : '0');
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05);
}
export const narratorOn = narratorEnabled;
export function setNarrator(on: boolean): void {
  localStorage.setItem('hb:narrator', on ? '1' : '0');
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

/** Vibraphone: sine with a slow tremolo and a soft metallic partial. */
function vibe(freq: number, at: number, dur: number, vol: number, dest: AudioNode = musicGain!): void {
  const o = ctx!.createOscillator();
  const g = ctx!.createGain();
  const lfo = ctx!.createOscillator();
  const lg = ctx!.createGain();
  o.frequency.value = freq;
  lfo.frequency.value = 5.5;
  lg.gain.value = vol * 0.35;
  lfo.connect(lg).connect(g.gain);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(dest);
  o.start(at); lfo.start(at);
  o.stop(at + dur + 0.05); lfo.stop(at + dur + 0.05);
  tone(freq * 4.01, at, dur * 0.2, 'sine', vol * 0.12, undefined, dest, 0.002);
}

function organ(freqs: number[], at: number, dur: number, vol: number): void {
  for (const f of freqs) {
    tone(f, at, dur, 'sine', vol, undefined, musicGain!, 0.06);
    tone(f * 2, at, dur, 'sine', vol * 0.4, undefined, musicGain!, 0.06);
  }
}

const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12);
const ready = () => !!ctx && !muted;
const now = () => ctx!.currentTime;

export const sfx = {
  /** A doorbell ding as someone joins. */
  join(): void {
    if (!ready()) return;
    const t = now();
    tone(1318, t, 0.5, 'sine', 0.14);
    tone(1046, t + 0.16, 0.8, 'sine', 0.14);
  },
  /** Pencil scribble: somebody handed something in. */
  lock(): void {
    if (!ready()) return;
    const t = now();
    for (let i = 0; i < 4; i++) noise(t + i * 0.045, 0.04, 0.12, 2500, 7000);
  },
  tick(urgent = false): void {
    if (!ready()) return;
    tone(urgent ? 1800 : 1300, now(), 0.04, 'square', urgent ? 0.05 : 0.03);
  },
  /** Slide projector: a clack and the carousel turning. */
  clack(): void {
    if (!ready()) return;
    const t = now();
    noise(t, 0.05, 0.35, 800, 5000);
    tone(140, t, 0.08, 'square', 0.06, 70);
    noise(t + 0.12, 0.25, 0.06, 1500, 4000);
  },
  /** A chip lands. */
  chip(): void {
    if (!ready()) return;
    const t = now();
    tone(2400, t, 0.06, 'triangle', 0.12);
    tone(3100, t + 0.04, 0.08, 'triangle', 0.08);
  },
  /** Cha-ching. */
  register(): void {
    if (!ready()) return;
    const t = now();
    noise(t, 0.08, 0.3, 1500, 8000);
    tone(2637, t + 0.1, 0.5, 'sine', 0.12);
    tone(3520, t + 0.18, 0.7, 'sine', 0.1);
    for (let i = 0; i < 6; i++) tone(4000 + Math.random() * 1500, t + 0.15 + i * 0.04, 0.05, 'triangle', 0.04);
  },
  /** Wah-wah-wah-wahhh. */
  trombone(): void {
    if (!ready()) return;
    const t = now();
    [[58, 0.35], [57, 0.35], [56, 0.35], [55, 1.1]].reduce((at, [m, d]) => {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      const lp = ctx!.createBiquadFilter();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(mtof(m!), at);
      if (d! > 1) { const l = ctx!.createOscillator(); const lg = ctx!.createGain(); l.frequency.value = 6; lg.gain.value = 4; l.connect(lg).connect(o.frequency); l.start(at); l.stop(at + d!); }
      lp.type = 'lowpass';
      lp.frequency.value = 1200;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.1, at + 0.05);
      g.gain.setValueAtTime(0.1, at + d! - 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, at + d!);
      o.connect(lp).connect(g).connect(master!);
      o.start(at);
      o.stop(at + d! + 0.02);
      return at + d!;
    }, t);
  },
  applause(n = 0.6): void {
    if (!ready()) return;
    const t = now();
    const claps = Math.round(20 + n * 120);
    const len = 1.2 + n * 2;
    for (let i = 0; i < claps; i++) {
      const at = t + Math.random() * len;
      const fade = 1 - (at - t) / (len + 0.3);
      noise(at, 0.06, 0.05 + 0.06 * n * fade * Math.random(), 900, 5000);
    }
  },
  /** A reaction pops up. */
  pop(): void {
    if (!ready()) return;
    tone(600 + Math.random() * 400, now(), 0.1, 'sine', 0.06, 1400);
  },
  /** Space-age whoosh for a new round. */
  whoosh(): void {
    if (!ready()) return;
    const t = now();
    tone(200, t, 1.2, 'sine', 0.12, 1600);
    noise(t, 1.0, 0.08, 600, 4000);
    [72, 76, 79, 84].forEach((m, i) => vibe(mtof(m), t + 0.5 + i * 0.09, 1.2, 0.12, master!));
  },
  fanfare(): void {
    if (!ready()) return;
    const t = now();
    [60, 64, 67, 72, 67, 72, 76].forEach((m, i) => vibe(mtof(m), t + i * 0.13, i === 6 ? 1.8 : 0.5, 0.2, master!));
    sfx.applause(1);
  },
};

// ------------------------------------------------------------------ music: a space-age lounge combo

/** ii–V–I turns in F with a bossa feel: [bass root, bass fifth, chord tones]. */
const BARS: Array<[number, number, number[]]> = [
  [41, 48, [57, 60, 64, 67]], [38, 45, [57, 60, 62, 65]], [43, 50, [58, 62, 65, 69]], [36, 43, [58, 60, 64, 67]],
  [41, 48, [57, 60, 64, 69]], [46, 41, [58, 62, 65, 69]], [43, 38, [58, 62, 65, 68]], [36, 43, [58, 60, 64, 67]],
];
const MEL = [
  [72, 0, 0, 74, 76, 0, 79, 0], [77, 0, 76, 0, 74, 0, 72, 0], [74, 0, 0, 77, 81, 0, 79, 0], [76, 0, 74, 72, 0, 0, 70, 0],
  [72, 0, 76, 0, 79, 0, 81, 0], [82, 0, 81, 0, 77, 0, 74, 0], [77, 0, 0, 74, 75, 0, 74, 0], [72, 0, 0, 0, 0, 0, 0, 0],
];

export function music(kind: Mood | null): void {
  if (kind === musicKind) return;
  musicKind = kind;
  clearInterval(musicTimer);
  if (!kind || !ctx) return;
  musicStep = 0;
  musicNext = ctx.currentTime + 0.1;
  const eighth = kind === 'lounge' ? 0.19 : kind === 'workshop' ? 0.2 : 0.3;
  musicTimer = window.setInterval(() => {
    if (!ctx || muted) return;
    while (musicNext < ctx.currentTime + 0.4) {
      const at = musicNext;
      const st = musicStep;
      const bar = BARS[Math.floor(st / 8) % 8]!;
      const e = st % 8;
      if (kind === 'lounge') {
        // Bossa bass (1, and-of-2), a comped organ, a vibraphone tune, brushes.
        if (e === 0) tone(mtof(bar[0]), at, 0.45, 'triangle', 0.22, undefined, musicGain!);
        if (e === 3) tone(mtof(bar[1]), at, 0.3, 'triangle', 0.18, undefined, musicGain!);
        if (e === 4) tone(mtof(bar[1]), at, 0.4, 'triangle', 0.18, undefined, musicGain!);
        if (e === 2 || e === 5) organ(bar[2].map(mtof), at, 0.25, 0.018);
        const m = MEL[Math.floor(st / 8) % 8]![e]!;
        if (m) vibe(mtof(m), at, 0.9, 0.09);
        noise(at, 0.08, e % 2 ? 0.025 : 0.04, 4000, 10000, musicGain!);
      } else if (kind === 'workshop') {
        // Clockwork: a ticking rim, plucked bass, little vibe arpeggios.
        tone(e % 2 ? 2100 : 1500, at, 0.03, 'square', 0.012, undefined, musicGain!);
        if (e === 0 || e === 3) tone(mtof(bar[0] + (e === 3 ? 7 : 0)), at, 0.3, 'triangle', 0.18, undefined, musicGain!);
        if (e === 4 || e === 6) vibe(mtof(bar[2][(e + st) % bar[2].length]! + 12), at, 0.5, 0.05);
      } else {
        // Keynote: a soft organ pad and a heartbeat bass under the presenter.
        if (e === 0) organ(bar[2].map(mtof), at, eighth * 7.5, 0.016);
        if (e === 0 || e === 4) tone(mtof(bar[e === 0 ? 0 : 1]), at, 0.5, 'triangle', 0.13, undefined, musicGain!);
      }
      musicStep++;
      musicNext += eighth;
    }
  }, 100);
}
