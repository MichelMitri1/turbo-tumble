/**
 * The party games' narrator: a neural voice (Kokoro-82M). Each game's fixed lines and prompts are
 * pre-recorded clips (tools/voice-render.mjs → /<game>/vo/ + index.json); anything else (names,
 * answers) is voiced live by voice-worker.ts in the same voice. The browser's robotic
 * speechSynthesis is never used: a line the neural voice can't do in time is skipped.
 *
 * One game per page, so the configuration is module-wide: call configureNarrator() once.
 */
export interface NarratorOutput {
  ctx: AudioContext;
  /** Where the voice plays (the game's master gain, so mute works). */
  dest: AudioNode;
  /** Music bus to duck under speech, and its normal level. */
  duck?: GainNode | null;
  musicLevel?: number;
}

let cfg: { clipBase: string; voice: string; output: () => NarratorOutput } | null = null;
let enabled = true;
let muted = false;

let clipIndex: Promise<Record<string, string>> | null = null;
const clips = new Map<string, Promise<AudioBuffer | null>>();
let worker: Worker | null = null;
let workerState: 'off' | 'loading' | 'ready' | 'failed' = 'off';
let jobId = 0;
const jobs = new Map<number, (b: AudioBuffer | null) => void>();
/** Prepared (low-priority) lines still waiting in the worker, so say() can move them to the front. */
const waiting = new Map<string, number>();
let voiceGain: GainNode | null = null;
let speaking: AudioBufferSourceNode | null = null;
let queueGen = 0;
let chain: Promise<void> = Promise.resolve();
/** Listeners for "the narrator started / stopped talking" (a host character's mouth, say). */
const talkers = new Set<(on: boolean) => void>();

export function configureNarrator(c: { clipBase: string; voice: string; output: () => NarratorOutput }): void {
  cfg = c;
}
export const narratorOn = () => enabled;
export function setNarratorEnabled(on: boolean, stop = true): void {
  enabled = on;
  if (!on && stop) hush();
}
export function setNarratorMuted(m: boolean): void {
  muted = m;
  if (m) hush();
}
export function onTalking(f: (on: boolean) => void): void {
  talkers.add(f);
}

function out(): NarratorOutput {
  const o = cfg!.output();
  if (!voiceGain || voiceGain.context !== o.ctx) {
    voiceGain = o.ctx.createGain();
    voiceGain.gain.value = 1.15;
    voiceGain.connect(o.dest);
  }
  return o;
}

/** Start loading the live voice (call once the big screen is in use). */
export function startVoice(): void {
  if (worker || !cfg) return;
  clipIndex ??= loadIndex();
  try {
    worker = new Worker(new URL('./voice-worker.ts', import.meta.url), { type: 'module' });
  } catch {
    workerState = 'failed';
    return;
  }
  workerState = 'loading';
  worker.onmessage = (e: MessageEvent<{ ready?: boolean; failed?: string; threads?: number; id?: number; audio?: Float32Array; rate?: number; ms?: number; queued?: number }>) => {
    const d = e.data;
    if (d.ready || d.failed) {
      workerState = d.ready ? 'ready' : 'failed';
      if (import.meta.env.DEV) console.debug(`[voice] live voice ${workerState}`, d.threads ?? '');
      if (d.failed) {
        console.warn('Narrator: neural voice unavailable', d.failed);
        for (const [id, done] of jobs) { jobs.delete(id); done(null); }
      }
      return;
    }
    if (import.meta.env.DEV) console.debug(`[voice] rendered #${d.id} in ${d.ms}ms (${((d.audio?.length ?? 0) / (d.rate ?? 24000)).toFixed(1)}s audio, ${d.queued} queued)`);
    const done = jobs.get(d.id!);
    if (!done) return;
    jobs.delete(d.id!);
    for (const [k, id] of waiting) if (id === d.id) waiting.delete(k);
    if (!d.audio) return done(null);
    const b = out().ctx.createBuffer(1, d.audio.length, d.rate!);
    b.copyToChannel(d.audio as Float32Array<ArrayBuffer>, 0);
    done(trim(b));
  };
  worker.onerror = (ev) => {
    console.warn('Narrator: voice worker error', ev.message);
    workerState = 'failed';
    for (const [id, done] of jobs) { jobs.delete(id); done(null); }
  };
}

async function loadIndex(): Promise<Record<string, string>> {
  try {
    return (await (await fetch(`${cfg!.clipBase}index.json`)).json()) as Record<string, string>;
  } catch {
    return {};
  }
}

/** Cut the model's leading/trailing silence (keeps a short breath either side). */
function trim(b: AudioBuffer): AudioBuffer {
  const d = b.getChannelData(0);
  let a = 0, z = d.length - 1;
  while (a < z && Math.abs(d[a]!) < 0.012) a++;
  while (z > a && Math.abs(d[z]!) < 0.012) z--;
  a = Math.max(0, a - Math.round(b.sampleRate * 0.03));
  z = Math.min(d.length, z + Math.round(b.sampleRate * 0.12));
  if (z - a < 64) return b;
  const o = out().ctx.createBuffer(1, z - a, b.sampleRate);
  o.copyToChannel(d.slice(a, z), 0);
  return o;
}

export const voiceKey = (t: string): string => t.replace(/\s+/g, ' ').trim();

function synth(text: string, prio: number): Promise<AudioBuffer | null> {
  if (!worker || workerState === 'failed') return Promise.resolve(null);
  return new Promise((res) => {
    const id = ++jobId;
    jobs.set(id, res);
    if (prio < 2) waiting.set(text, id);
    worker!.postMessage({ id, text: text.replace(/_{2,}/g, 'blank'), voice: cfg!.voice, prio });
  });
}

/** The voiced line, from a pre-recorded clip or the live voice (cached). */
function clip(text: string, prio: number): Promise<AudioBuffer | null> {
  const key = voiceKey(text);
  let p = clips.get(key);
  if (!p) {
    p = (async () => {
      const file = (await (clipIndex ??= loadIndex()))[key];
      if (file) {
        try {
          const data = await (await fetch(`${cfg!.clipBase}${file}`)).arrayBuffer();
          return trim(await out().ctx.decodeAudioData(data));
        } catch { /* fall through to the live voice */ }
      }
      return synth(key, prio);
    })();
    clips.set(key, p);
    // A failed live render can be retried later.
    void p.then((b) => { if (!b) clips.delete(key); });
  }
  return p;
}

/**
 * Voice lines ahead of time so they play without a pause later. `prio` 1 = needed soon (the next
 * scene's lines), 0 = whenever (names for later reveals). Lines being said right now are 2.
 */
export function prepareLines(texts: string[], prio = 0): void {
  if (!enabled || !cfg) return;
  for (const t of texts) {
    if (!t) continue;
    const queued = waiting.get(voiceKey(t));
    if (queued && jobs.has(queued)) worker?.postMessage({ bump: queued, prio });
    void clip(t, prio);
  }
}

function play(b: AudioBuffer): Promise<void> {
  const o = out();
  return new Promise((res) => {
    const src = o.ctx.createBufferSource();
    src.buffer = b;
    src.connect(voiceGain!);
    src.onended = () => {
      if (speaking === src) speaking = null;
      if (o.duck) o.duck.gain.setTargetAtTime(o.musicLevel ?? 0.22, o.ctx.currentTime, 0.3);
      talkers.forEach((f) => f(false));
      res();
    };
    speaking = src;
    if (o.duck) o.duck.gain.setTargetAtTime((o.musicLevel ?? 0.22) * 0.35, o.ctx.currentTime, 0.1);
    talkers.forEach((f) => f(true));
    src.start();
  });
}

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);

/**
 * Render a line in any voice (a game's characters, not the narrator) without playing it. Cached by
 * voice + text; `prio` 2 = needed now, 1 = soon, 0 = whenever. Null if the live voice is unavailable.
 */
const voiced = new Map<string, Promise<AudioBuffer | null>>();
export function renderVoice(text: string, voice: string, prio = 1, speed = 1): Promise<AudioBuffer | null> {
  if (!cfg || !text.trim()) return Promise.resolve(null);
  const key = `${voice}|${speed}|${voiceKey(text)}`;
  const had = voiced.get(key);
  if (had) {
    const queued = waiting.get(key);
    if (queued && jobs.has(queued)) worker?.postMessage({ bump: queued, prio });
    return had;
  }
  if (!worker || workerState === 'failed') return Promise.resolve(null);
  const p = new Promise<AudioBuffer | null>((res) => {
    const id = ++jobId;
    jobs.set(id, res);
    if (prio < 2) waiting.set(key, id);
    worker!.postMessage({ id, text: voiceKey(text), voice, prio, speed });
  });
  voiced.set(key, p);
  void p.then((b) => { if (!b) voiced.delete(key); });
  return p;
}
export const voiceReady = () => workerState === 'ready';

/** Stop talking and drop everything queued. */
export function hush(): void {
  queueGen++;
  chain = Promise.resolve();
  try { speaking?.stop(); } catch { /* already stopped */ }
  speaking = null;
}

/** Read a line aloud (queued after anything already speaking unless `cut`). Resolves when it's been said (or skipped). */
export function say(text: string, cut = false): Promise<void> {
  if (!enabled || muted || !text || !cfg) return Promise.resolve();
  if (cut) hush();
  const g = queueGen;
  const t0 = performance.now();
  const line = clip(text, 2); // starts rendering now, while earlier lines are still playing
  const queued = waiting.get(voiceKey(text));
  if (queued && jobs.has(queued)) worker?.postMessage({ bump: queued, prio: 2 });
  chain = chain.then(async () => {
    if (g !== queueGen) return;
    // Recorded clips are instant; a live line waits a little while the model loads, then is skipped.
    // Long live lines take a few seconds to render; give them time in proportion.
    const b = await withTimeout(line, workerState === 'loading' ? 3500 : Math.max(7000, text.length * 85));
    if (g !== queueGen) return;
    if (import.meta.env.DEV) console.debug(`[voice] ${b ? 'say' : 'SKIP'} +${Math.round(performance.now() - t0)}ms ${workerState}: ${text.slice(0, 50)}`);
    if (b) await play(b);
  });
  return chain;
}
