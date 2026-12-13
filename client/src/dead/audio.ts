/**
 * Dead Wrong sound, all synthesized: a wheezy minor-key calliope waltz, a ticking-clock tension bed,
 * a music-box Back Room theme and a chase for the final escape, plus stingers, a squeaky-toy join,
 * wheel clicks, gulps and ghostly theremin wobbles. Mister Stitches talks through the shared narrator.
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
let muted = localStorage.getItem('dw:muted') === '1';
setNarratorMuted(muted);
setNarratorEnabled(localStorage.getItem('dw:narrator') !== '0', false);
const MUSIC = 0.18;

export type Mood = 'waltz' | 'tense' | 'back' | 'chase';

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
  clipBase: '/dead/vo/',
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
  localStorage.setItem('dw:muted', m ? '1' : '0');
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.05);
}
export const narratorOn = narratorEnabled;
export function setNarrator(on: boolean): void {
  localStorage.setItem('dw:narrator', on ? '1' : '0');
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

/** A calliope pipe: detuned square + saw through a lowpass, with a wobbly vibrato. */
function pipe(freq: number, at: number, dur: number, vol: number, dest: AudioNode = musicGain!): void {
  const lp = ctx!.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2600;
  const g = ctx!.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.03);
  g.gain.setValueAtTime(vol, at + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  const lfo = ctx!.createOscillator();
  const lg = ctx!.createGain();
  lfo.frequency.value = 5.5;
  lg.gain.value = freq * 0.006;
  lfo.connect(lg);
  for (const [type, det] of [['square', -6], ['sawtooth', 7]] as const) {
    const o = ctx!.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = det;
    lg.connect(o.frequency);
    o.connect(lp);
    o.start(at);
    o.stop(at + dur + 0.02);
  }
  lfo.start(at);
  lfo.stop(at + dur + 0.02);
  lp.connect(g).connect(dest);
}

/** Music box tine. */
function tine(freq: number, at: number, vol: number, dest: AudioNode = musicGain!): void {
  tone(freq, at, 1.2, 'sine', vol, undefined, dest, 0.003);
  tone(freq * 4.02, at, 0.25, 'sine', vol * 0.18, undefined, dest, 0.002);
}

const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12);
const ready = () => !!ctx && !muted;
const now = () => ctx!.currentTime;

export const sfx = {
  /** A squeaky toy honk as someone joins. */
  join(): void {
    if (!ready()) return;
    const t = now();
    tone(900, t, 0.12, 'square', 0.06, 1400);
    tone(1300, t + 0.1, 0.16, 'square', 0.05, 800);
  },
  lock(): void {
    if (!ready()) return;
    const t = now();
    noise(t, 0.05, 0.2, 2000, 7000);
    tone(520, t, 0.07, 'triangle', 0.12, 380);
  },
  tick(urgent = false): void {
    if (!ready()) return;
    noise(now(), 0.03, urgent ? 0.22 : 0.12, urgent ? 3000 : 1800, 9000);
  },
  right(): void {
    if (!ready()) return;
    const t = now();
    [76, 79, 83, 88].forEach((m, i) => tine(mtof(m), t + i * 0.08, 0.14, master!));
  },
  /** A wrong answer: a sour pipe-organ slide. */
  wrong(): void {
    if (!ready()) return;
    const t = now();
    pipe(mtof(52), t, 0.9, 0.12, master!);
    pipe(mtof(53), t, 0.9, 0.1, master!);
    tone(220, t + 0.1, 0.8, 'sawtooth', 0.04, 110);
  },
  /** Horror stinger: dissonant cluster + rush of noise. */
  sting(): void {
    if (!ready()) return;
    const t = now();
    for (const m of [45, 46, 51, 57, 58, 63]) pipe(mtof(m), t, 1.6, 0.06, master!);
    noise(t, 1.2, 0.12, 300, 3000);
    tone(60, t, 1.4, 'sine', 0.35, 30);
  },
  /** Wheel pegs clicking past the pointer. */
  click(): void {
    if (!ready()) return;
    noise(now(), 0.025, 0.12, 2500, 9000);
  },
  thunk(): void {
    if (!ready()) return;
    const t = now();
    tone(140, t, 0.25, 'sine', 0.4, 60);
    noise(t, 0.1, 0.2, 400, 2500);
  },
  /** A death: low boom, a falling shriek, a bell. */
  death(): void {
    if (!ready()) return;
    const t = now();
    tone(70, t, 1.2, 'sine', 0.5, 28);
    noise(t, 0.6, 0.25, 120, 1600);
    tone(1500, t + 0.05, 0.9, 'sawtooth', 0.04, 300);
    tone(mtof(57), t + 0.6, 2.2, 'sine', 0.12);
    tone(mtof(57) * 2.76, t + 0.6, 1.2, 'sine', 0.04);
  },
  /** Ghostly theremin wobble. */
  ghost(): void {
    if (!ready()) return;
    const t = now();
    const o = ctx!.createOscillator();
    const g = ctx!.createGain();
    const lfo = ctx!.createOscillator();
    const lg = ctx!.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(600, t);
    o.frequency.linearRampToValueAtTime(900, t + 0.6);
    o.frequency.linearRampToValueAtTime(500, t + 1.4);
    lfo.frequency.value = 6;
    lg.gain.value = 18;
    lfo.connect(lg).connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.1, t + 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    o.connect(g).connect(master!);
    o.start(t);
    lfo.start(t);
    o.stop(t + 1.6);
    lfo.stop(t + 1.6);
  },
  survive(): void {
    if (!ready()) return;
    const t = now();
    [69, 72, 76, 81].forEach((m, i) => pipe(mtof(m), t + i * 0.1, 0.35, 0.07, master!));
  },
  gulp(): void {
    if (!ready()) return;
    const t = now();
    for (let i = 0; i < 3; i++) tone(260 - i * 30, t + i * 0.16, 0.12, 'sine', 0.25, 120);
  },
  flip(): void {
    if (!ready()) return;
    const t = now();
    noise(t, 0.08, 0.25, 2500, 9000);
    noise(t + 0.1, 0.06, 0.15, 1500, 6000);
  },
  bulb(c: number): void {
    if (!ready()) return;
    const f = [mtof(64), mtof(67), mtof(71), mtof(74)][c] ?? 440;
    pipe(f, now(), 0.35, 0.1, master!);
  },
  cash(): void {
    if (!ready()) return;
    const t = now();
    for (let i = 0; i < 4; i++) tone(1400 + i * 200, t + i * 0.05, 0.08, 'square', 0.04);
  },
  /** Someone's body gets stolen. */
  swap(): void {
    if (!ready()) return;
    const t = now();
    tone(300, t, 0.8, 'sawtooth', 0.06, 1200);
    tone(1200, t + 0.4, 0.8, 'sawtooth', 0.06, 300);
    noise(t, 0.9, 0.1, 800, 5000);
  },
  step(): void {
    if (!ready()) return;
    const t = now();
    tone(110, t, 0.12, 'sine', 0.3, 70);
    noise(t, 0.05, 0.1, 600, 3000);
  },
  /** The exit door bursts open. */
  escape(): void {
    if (!ready()) return;
    const t = now();
    [57, 60, 64, 69, 72, 76, 81].forEach((m, i) => pipe(mtof(m), t + i * 0.09, i === 6 ? 1.4 : 0.3, 0.07, master!));
    noise(t + 0.6, 1.2, 0.1, 4000);
  },
};

// ------------------------------------------------------------------ music

/** Eight bars of minor waltz: [bass root, chord, three melody notes] in MIDI. */
const WALTZ: Array<[number, number[], number[]]> = [
  [45, [57, 60, 64], [76, 75, 76]],
  [40, [56, 59, 62], [77, 76, 71]],
  [45, [57, 60, 64], [72, 71, 72]],
  [38, [57, 62, 65], [74, 72, 69]],
  [45, [57, 60, 64], [76, 75, 76]],
  [40, [56, 59, 62], [80, 77, 76]],
  [41, [57, 60, 65], [77, 76, 74]],
  [40, [56, 59, 64], [71, 68, 64]],
];
const CHASE_BASS = [45, 45, 48, 45, 51, 45, 52, 45];

export function music(kind: Mood | null): void {
  if (kind === musicKind) return;
  musicKind = kind;
  clearInterval(musicTimer);
  if (!kind || !ctx) return;
  musicStep = 0;
  musicNext = ctx.currentTime + 0.1;
  const beat = kind === 'waltz' ? 0.42 : kind === 'tense' ? 0.5 : kind === 'back' ? 0.2 : 0.17;
  musicTimer = window.setInterval(() => {
    if (!ctx || muted) return;
    while (musicNext < ctx.currentTime + 0.4) {
      const at = musicNext;
      const st = musicStep;
      if (kind === 'waltz') {
        const [root, chord, mel] = WALTZ[Math.floor(st / 3) % 8]!;
        const b = st % 3;
        if (b === 0) pipe(mtof(root), at, beat * 0.9, 0.09);
        else for (const m of chord) pipe(mtof(m), at, beat * 0.45, 0.025);
        pipe(mtof(mel[b]!), at, beat * (b === 2 ? 1 : 0.85), 0.05);
      } else if (kind === 'tense') {
        // Clock: tick… tock… over a low throb, with a minor-second stab every two bars.
        noise(at, 0.03, 0.1, st % 2 ? 2400 : 1500, 9000, musicGain!);
        if (st % 2 === 0) tone(55, at, beat * 1.6, 'sine', 0.35, undefined, musicGain!, 0.05);
        if (st % 8 === 6) { pipe(mtof(69), at, beat * 1.5, 0.035); pipe(mtof(70), at, beat * 1.5, 0.03); }
        if (st % 16 === 12) tine(mtof(81 + (st % 32 ? 0 : 3)), at, 0.08);
      } else if (kind === 'back') {
        // A wind-up music box, slightly out of tune, going round and round.
        const [, chord] = WALTZ[Math.floor(st / 6) % 8]!;
        const arp = [chord[0]! + 12, chord[1]! + 12, chord[2]! + 12, chord[1]! + 24, chord[2]! + 12, chord[1]! + 12];
        tine(mtof(arp[st % 6]!) * (1 + (Math.random() - 0.5) * 0.006), at, 0.07);
        if (st % 6 === 0) tone(mtof(WALTZ[Math.floor(st / 6) % 8]![0]), at, beat * 5, 'sine', 0.2, undefined, musicGain!, 0.05);
      } else {
        // The chase: pounding pipe-organ ostinato and stabs.
        const m = CHASE_BASS[st % 8]!;
        pipe(mtof(m - 12), at, beat * 0.8, 0.07);
        if (st % 4 === 0) noise(at, 0.12, 0.12, 80, 900, musicGain!);
        if (st % 8 === 4) noise(at, 0.08, 0.07, 2500, 9000, musicGain!);
        if (st % 16 === 0) for (const c of [57, 60, 64]) pipe(mtof(c + (Math.floor(st / 16) % 2 ? 1 : 0)), at, beat * 3, 0.03);
        if (st % 32 >= 24 && st % 2 === 0) pipe(mtof(76 + ((st / 2) % 4)), at, beat, 0.03);
      }
      musicStep++;
      musicNext += beat;
    }
  }, 100);
}
