import { ZM_SFX } from './sim/zweapons';
import type { WeaponClass } from './sim/weapons';

export type Surface = 'hard' | 'soft' | 'gravel' | 'snow' | 'metal' | 'wood';

/** Where a sound comes from, relative to the listener: `pan` −1..1, `muffle` 0 (clear) .. 1 (behind solid walls). */
export interface Dir {
  pan: number;
  muffle: number;
}
export type Pan = number | Dir;
/** How a weapon is reloaded (the same families the first-person animation uses). */
export type ReloadKind = 'mag' | 'pump' | 'clip' | 'revolver' | 'hinge';

/** Recorded foley banks (CC0; tools/zh-sfx.mjs): each is one sprite, cut up by foley.json. */
const FOLEY = ['magout', 'magin', 'charge', 'chargebig', 'pmagout', 'pmagin', 'slide', 'boltopen', 'boltclose', 'pump', 'shell', 'dry', 'pin', 'casing', 'cloth', 'whoosh', 'stepHard', 'stepSoft', 'stepGravel', 'stepMetal', 'stepWood', 'stepSnow', 'fall', 'whizz', 'ricochet', 'hitDirt', 'hitFlesh', 'glass', 'blast', 'blastFar', 'jet', 'heli'] as const;
type Bank = (typeof FOLEY)[number];
const STEP: Record<Surface, Bank> = { hard: 'stepHard', soft: 'stepSoft', gravel: 'stepGravel', snow: 'stepSnow', metal: 'stepMetal', wood: 'stepWood' };

/** Enemy gunfire further than this is inaudible under the action (and costs nodes). */
const SHOT_CULL = 90;
/** Most gunshot voices playing at once (a full lobby on full-auto). */
const MAX_SHOT_VOICES = 28;
/** Most foley voices (steps, impacts, casings, handling) at once; your own handling always plays. */
const MAX_FOLEY_VOICES = 26;

/**
 * Real recordings per weapon (CC0, The Free Firearm Sound Library; tools/fps-sfx.mjs):
 * `src` = recording, `rate` = playback rate (heavier calibre → lower), `vol` = level.
 * Each recording has a `near` take (your gun) and a `far` take (other players at range).
 */
export interface GunSfx {
  src: string;
  rate: number;
  vol: number;
  /** Shelf gains (dB) that set the weapon's own weight and bite. */
  low?: number;
  high?: number;
}
export const GUN_SFX: Record<string, GunSfx> = {
  m13: { src: 'ar15', rate: 1, vol: 1, high: 1 },
  kr47: { src: 'ak47', rate: 0.97, vol: 1, low: 3 },
  grau: { src: 'savage', rate: 1.12, vol: 0.95, low: -2, high: 2 },
  raptor: { src: 'sks', rate: 1.06, vol: 0.95 },
  viper: { src: 'm45', rate: 1, vol: 0.9 },
  striker: { src: 'm1911', rate: 1.06, vol: 0.85, low: 2, high: -2 },
  fennec: { src: 'ppsh', rate: 1.1, vol: 0.85, high: 2 },
  carbine: { src: 'ppq', rate: 0.84, vol: 0.95, low: 3 },
  holger: { src: 'marlin', rate: 1.05, vol: 1, low: 3, high: -1 },
  r725: { src: 'nova', rate: 1, vol: 1.1 },
  origin: { src: 'daly', rate: 1, vol: 1.05 },
  hdr: { src: 'tikka', rate: 0.82, vol: 1.15, low: 4 },
  kar: { src: 'mosin', rate: 1, vol: 1.1 },
  ebr: { src: 'm1917', rate: 1, vol: 1.05 },
  x9: { src: 'ppq', rate: 1, vol: 0.85 },
  deagle: { src: 'm1911', rate: 0.8, vol: 1.05, low: 5 },
  magnum: { src: 'sw642', rate: 0.9, vol: 1 },
  sawed: { src: 'model12', rate: 0.95, vol: 1.1 },
  // Killstreak guns.
  heli: { src: 'ak47', rate: 1.25, vol: 0.9 },
  sentry: { src: 'savage', rate: 1.35, vol: 0.85 },
  gunner: { src: 'm45', rate: 0.72, vol: 1.1 },
};

Object.assign(GUN_SFX, ZM_SFX);

/** Procedural war sounds: gunshots per weapon class (with distance), reloads, hits, explosions, announcer. */
export class FpsAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  /** Everything in the world (guns, steps, blasts) goes through here, so a close blast can dull it for a moment. */
  private world: BiquadFilterNode | null = null;
  /** The two spaces the listener can be in: open air (a long, thin slap) and a room (short, dense). */
  private air: GainNode | null = null;
  private room: GainNode | null = null;
  private indoors = 0;
  private foleyVoices = 0;
  private foley = new Map<Bank, Array<[number, number]>>();
  private lastTake = new Map<Bank, number>();
  /** Reload sounds still to come, per player, so a cancelled reload goes quiet. */
  private pending = new Map<string, AudioScheduledSourceNode[]>();
  private lastOwn: GainNode | null = null;
  private lastCasing = 0;
  /** Reverb send shared by every sound (one gain per sound instead of one per burst). */
  private verbIn: GainNode | null = null;
  private heli: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  private samples = new Map<string, AudioBuffer>();
  private shotVoices = 0;
  volume = 0.7;
  announcer = true;
  /** Slowest speechSynthesis.speak() call so far (ms), for the perf probe. */
  sayMs = 0;

  constructor() {
    // The voice list loads lazily; ask early so the first callout doesn't wait for it.
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.getVoices();
  }

  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const c = (this.ctx = new AC());
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    this.master.connect(comp).connect(c.destination);
    const len = c.sampleRate * 2;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.world = c.createBiquadFilter();
    this.world.type = 'lowpass';
    this.world.frequency.value = 20000;
    this.world.Q.value = 0.3;
    this.world.connect(this.master);
    this.verbIn = c.createGain();
    this.verbIn.gain.value = 0.25;
    this.air = this.space(1.9, 2.6, 0.045, 2600);
    this.room = this.space(0.55, 2.2, 0.004, 5200);
    this.room.gain.value = 0;
    void this.loadFoley();
    void this.loadGuns();
    // The first utterance initialises the speech engine (can stall a frame): do it now, silently, at menu time.
    if (typeof speechSynthesis !== 'undefined') {
      try {
        const u = new SpeechSynthesisUtterance(' ');
        u.volume = 0;
        speechSynthesis.speak(u);
      } catch {
        /* no voice */
      }
    }
  }

  /** One reverb space: decaying noise with a pre-delay and a tone, fed by the shared send. */
  private space(sec: number, decay: number, pre: number, tone: number): GainNode {
    const c = this.ctx!;
    const ir = c.createBuffer(2, Math.ceil(c.sampleRate * sec), c.sampleRate);
    const skip = Math.floor(pre * c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const x = ir.getChannelData(ch);
      for (let i = skip; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / x.length, decay);
    }
    const conv = c.createConvolver();
    conv.buffer = ir;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = tone;
    const g = c.createGain();
    this.verbIn!.connect(conv).connect(lp).connect(g).connect(this.world!);
    return g;
  }

  /** Is the listener under a roof? Crossfades between the open-air and the room tail. */
  setIndoors(k: number): void {
    if (!this.ctx || !this.air || !this.room || Math.abs(k - this.indoors) < 0.02) return;
    this.indoors = k;
    this.air.gain.setTargetAtTime(1 - 0.85 * k, this.ctx.currentTime, 0.15);
    this.room.gain.setTargetAtTime(1.3 * k, this.ctx.currentTime, 0.15);
  }

  /** A blast right next to you: the world goes dull, then comes back. */
  private deafen(k: number): void {
    if (!this.ctx || !this.world) return;
    const t = this.ctx.currentTime;
    const f = this.world.frequency;
    f.cancelScheduledValues(t);
    f.setValueAtTime(Math.max(700, 20000 * Math.pow(1 - k, 3)), t);
    f.exponentialRampToValueAtTime(20000, t + 0.4 + k * 1.6);
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  /** One output per sound: direction, obstruction and an optional reverb send. Every part of the sound connects here. */
  private out(pan: Pan, verb = 0): AudioNode | null {
    const c = this.ctx;
    if (!c || !this.world) return null;
    const side = typeof pan === 'number' ? pan : pan.pan;
    const muffle = typeof pan === 'number' ? 0 : pan.muffle;
    if (!side && !verb && !muffle) return this.world;
    const p = c.createStereoPanner();
    // Not hard left / right: both ears hear everything a little.
    p.pan.value = Math.max(-1, Math.min(1, side)) * 0.85;
    p.connect(this.world);
    if (verb && this.verbIn) {
      const vg = c.createGain();
      vg.gain.value = verb;
      p.connect(vg).connect(this.verbIn);
    }
    if (muffle < 0.03) return p;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 16000 * Math.pow(0.055, muffle);
    const g = c.createGain();
    g.gain.value = 1 - 0.45 * muffle;
    f.connect(g).connect(p);
    return f;
  }

  /** Play a recorded take from a bank. False if the bank isn't there (the caller falls back to synthesis). */
  private take(bank: Bank, vol: number, dest: AudioNode | null, opt: { rate?: number; delay?: number; owner?: string; lowpass?: number } = {}): boolean {
    const c = this.ctx;
    const buf = this.samples.get(`f:${bank}`);
    const cuts = this.foley.get(bank);
    if (!c || !dest || !buf || !cuts?.length) return false;
    if (!opt.owner && this.foleyVoices >= MAX_FOLEY_VOICES) return true;
    // Never the same take twice running.
    let i = Math.floor(Math.random() * cuts.length);
    if (cuts.length > 1 && i === this.lastTake.get(bank)) i = (i + 1) % cuts.length;
    this.lastTake.set(bank, i);
    const [at, dur] = cuts[i]!;
    const s = c.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = (opt.rate ?? 1) * (0.96 + Math.random() * 0.08);
    const g = c.createGain();
    g.gain.value = vol;
    if (opt.lowpass) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = opt.lowpass;
      s.connect(f).connect(g).connect(dest);
    } else s.connect(g).connect(dest);
    s.start(c.currentTime + (opt.delay ?? 0), at, dur);
    this.foleyVoices++;
    const list = opt.owner ? (this.pending.get(opt.owner) ?? []) : null;
    if (list) {
      list.push(s);
      this.pending.set(opt.owner!, list);
    }
    s.onended = () => {
      this.foleyVoices--;
      if (list) list.splice(list.indexOf(s), 1);
    };
    return true;
  }

  private async loadFoley(): Promise<void> {
    const c = this.ctx!;
    try {
      const r = await fetch('/assets/fps/foley/foley.json');
      if (!r.ok) return;
      const index = (await r.json()) as Record<Bank, Array<[number, number]>>;
      await Promise.all(
        FOLEY.map(async (b) => {
          const a = await fetch(`/assets/fps/foley/${b}.m4a`);
          if (!a.ok) return;
          this.samples.set(`f:${b}`, await c.decodeAudioData(await a.arrayBuffer()));
          this.foley.set(b, index[b]);
        }),
      );
    } catch {
      /* every caller has a synthesised fallback */
    }
  }

  private burst(dur: number, freq: number, q: number, vol: number, type: BiquadFilterType, delay = 0, sweep = 0, dest: AudioNode | null = this.world): void {
    const c = this.ctx;
    if (!c || !dest || !this.noise) return;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(30, freq * sweep), t + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
  }

  private tone(f: number, dur: number, type: OscillatorType, vol: number, slide = 1, delay = 0, dest: AudioNode | null = this.world): void {
    const c = this.ctx;
    if (!c || !dest) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (slide !== 1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Fetch + decode every gun recording (once, after the audio context exists). */
  private async loadGuns(): Promise<void> {
    const c = this.ctx;
    if (!c) return;
    const srcs = new Set(Object.values(GUN_SFX).map((g) => g.src));
    await Promise.all(
      [...srcs].flatMap((src) =>
        ['near', 'far'].map(async (tag) => {
          try {
            const r = await fetch(`/assets/fps/sfx/${src}-${tag}.wav`);
            if (r.ok) this.samples.set(`${src}-${tag}`, await c.decodeAudioData(await r.arrayBuffer()));
          } catch {
            /* falls back to the synthesised shot */
          }
        }),
      ),
    );
  }

  /** A gunshot from `weapon`. `dist` in metres (0 = you), `pan` −1..1. */
  shot(weapon: string, cls: WeaponClass, suppressed: boolean, dist = 0, pan: Pan = 0): void {
    const c = this.ctx;
    if (dist > SHOT_CULL || !c) return;
    const def = GUN_SFX[weapon];
    const own = dist < 2;
    const buf = def && (this.samples.get(`${def.src}-${own || dist < 14 ? 'near' : 'far'}`) ?? this.samples.get(`${def.src}-near`));
    if (!def || !buf) return this.synthShot(cls, suppressed, dist, pan);
    // Busy firefight: drop distant voices first.
    if (this.shotVoices >= MAX_SHOT_VOICES && !own) return;
    const t = c.currentTime;
    const s = c.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = def.rate * (0.985 + Math.random() * 0.03);
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    // Distance eats the crack; a suppressor eats most of everything.
    f.frequency.value = suppressed ? (own ? 2600 : 1400) : own ? 20000 : Math.max(1100, 14000 / (1 + dist * 0.045));
    const g = c.createGain();
    const near = own ? 1 : Math.max(0.05, 1 / (1 + dist * 0.07));
    g.gain.value = def.vol * near * (suppressed ? 0.3 : own ? 0.85 : 0.9);
    const o = this.out(pan, suppressed ? 0.1 : own ? 0.3 : 0.55);
    if (!o) return;
    let head: AudioNode = s.connect(f);
    for (const [type, freq, db] of [['lowshelf', 180, def.low], ['highshelf', 3200, def.high]] as const) {
      if (!db || dist > 40) continue;
      const e = c.createBiquadFilter();
      e.type = type;
      e.frequency.value = freq;
      e.gain.value = db;
      head = head.connect(e);
    }
    head.connect(g).connect(o);
    if (own) {
      // Automatic fire: each new shot takes over from the last one's tail, so bursts stay crisp.
      if (this.lastOwn) this.lastOwn.gain.setTargetAtTime(this.lastOwn.gain.value * 0.3, t, 0.03);
      this.lastOwn = g;
    }
    s.start(t);
    this.shotVoices++;
    s.onended = () => this.shotVoices--;
    // Your own gun: a little extra low-end punch (the recordings are mic'd from the side).
    if (own && !suppressed) this.tone(cls === 'pistol' ? 120 : 85, cls === 'sniper' || cls === 'shotgun' ? 0.22 : 0.12, 'sine', cls === 'sniper' || cls === 'shotgun' ? 0.6 : 0.35, 0.5, 0, o);
    if (suppressed) this.burst(0.05, 2400, 0.8, 0.18 * near, 'bandpass', 0, 0.6, o);
  }

  /** Fallback (before the recordings have loaded): crack, body, boom, tail. */
  private synthShot(cls: WeaponClass, suppressed: boolean, dist: number, pan: Pan): void {
    const near = Math.max(0.04, 1 / (1 + dist * 0.06));
    if (suppressed) {
      if (dist > 30) return;
      const o = this.out(pan);
      this.burst(0.08, 1400, 0.8, 0.45 * near, 'bandpass', 0, 0.5, o);
      this.tone(160, 0.06, 'sine', 0.25 * near, 0.6, 0, o);
      return;
    }
    const heavy = cls === 'sniper' || cls === 'shotgun' ? 1.6 : cls === 'pistol' ? 0.75 : cls === 'lmg' ? 1.15 : cls === 'smg' ? 0.85 : 1;
    const far = dist > 25;
    const o = this.out(pan, 0.6);
    if (!far) this.burst(0.05, 3500, 0.7, 0.55 * near, 'highpass', 0, 0.4, o);
    this.burst(0.16 * heavy, far ? 700 : 1300, 0.6, 0.8 * near, 'lowpass', 0, 0.35, o);
    if (!far || heavy > 1.1) this.tone(far ? 70 : 95 * (2 - heavy * 0.5), 0.14 * heavy, 'sine', 0.75 * near * heavy, 0.45, 0, o);
    if (cls === 'sniper') this.burst(0.9, 500, 0.5, 0.35 * near, 'lowpass', 0.05, 0.3, o);
  }

  /**
   * Reload foley, timed to the animation's own cues (`cues` = fractions of the reload: mag out, mag in, action).
   * `id` = whose reload, so `stopReload` can cut it short; `dry` = the action has to be worked at the end.
   */
  reload(cls: WeaponClass, t: number, opt: { kind?: ReloadKind; dry?: boolean; id?: string; dist?: number; pan?: Pan; cues?: { out: number; in: number; rack: number } } = {}): void {
    const { kind = cls === 'shotgun' ? 'pump' : 'mag', dry = true, id = 'me', dist = 0, pan = 0, cues = { out: 0.2, in: 0.62, rack: 0.79 } } = opt;
    if (dist > 16) return;
    this.stopReload(id);
    const o = this.out(pan, 0.12);
    const v = dist > 1 ? 0.5 / (1 + dist * 0.22) : 0.62;
    const at = (bank: Bank, k: number, vol: number, rate = 1): void => {
      if (!this.take(bank, v * vol, o, { delay: Math.max(0, k * t), owner: id, rate })) this.click(k * t, 1100 * rate, v * vol * 0.6);
    };
    const big = cls === 'lmg' || cls === 'sniper';
    at('cloth', 0.02, 0.35);
    if (kind === 'mag') {
      const pistol = cls === 'pistol';
      at(pistol ? 'pmagout' : 'magout', cues.out - 0.02, 0.8, big ? 0.88 : 1);
      at('cloth', 0.36, 0.3);
      at(pistol ? 'pmagin' : 'magin', cues.in - 0.06, 1, big ? 0.86 : cls === 'smg' ? 1.06 : 1);
      if (dry) at(pistol ? 'slide' : big ? 'chargebig' : 'charge', cues.rack - (pistol ? 0.03 : 0.07), 0.95);
    } else if (kind === 'pump') {
      for (let i = 0; i < 4; i++) at('shell', 0.12 + (0.74 * (i + 0.68)) / 4, 0.85);
      at('pump', 0.89, 1);
    } else if (kind === 'clip') {
      at('boltopen', 0.06, 1);
      at('shell', 0.5, 0.9, 0.9);
      at('magin', 0.6, 0.5, 1.15);
      at('boltclose', 0.84, 1);
    } else {
      // Revolver cylinder / break-action: open, empty the cases, load, snap shut.
      at('boltopen', 0.1, 0.8, 1.15);
      at('casing', 0.2, 0.5);
      at('shell', 0.46, 0.9, kind === 'revolver' ? 1.2 : 0.95);
      at('boltclose', 0.8, 1, 0.95);
    }
  }
  /** The reload was cancelled (weapon swap, sprint, death): stop what hasn't sounded yet. */
  stopReload(id = 'me'): void {
    for (const s of [...(this.pending.get(id) ?? [])]) {
      try {
        s.stop();
      } catch {
        /* already done */
      }
    }
  }
  /** Working a bolt or pump between shots; `cycle` = the animation's length (it starts 0.2 s after the shot). */
  bolt(cycle = 0.75, pump = false, pan: Pan = 0, dist = 0): void {
    const o = this.out(pan, 0.1);
    const v = 0.6 / (1 + dist * 0.2);
    const T = cycle - 0.2;
    if (pump) {
      if (!this.take('pump', v, o, { delay: 0.2 + T * 0.1 })) this.click(0.3, 700, 0.3);
    } else if (!this.take('boltopen', v, o, { delay: 0.2 + T * 0.08 })) this.click(0.25, 600, 0.3);
    else this.take('boltclose', v, o, { delay: 0.2 + T * 0.62 });
  }
  /** A spent case hitting the floor, a moment after the shot. */
  casing(surface: Surface, shell: boolean, delay = 0.45): void {
    const c = this.ctx;
    if (!c || surface === 'soft' || surface === 'snow' || c.currentTime - this.lastCasing < 0.09) return;
    this.lastCasing = c.currentTime;
    this.take('casing', surface === 'gravel' ? 0.05 : 0.12, this.out(0.35, 0.05), { delay: delay + Math.random() * 0.12, rate: shell ? 0.72 : 1.05 });
  }
  /** Raising a different weapon. */
  swap(): void {
    if (this.take('cloth', 0.35, this.world)) this.take('magin', 0.12, this.world, { delay: 0.12, rate: 1.25 });
  }
  private click(delay: number, f: number, vol = 0.25, kind: 'click' | 'shell' = 'click'): void {
    this.burst(kind === 'shell' ? 0.06 : 0.04, f, 2, vol, 'bandpass', delay);
    this.tone(f * (kind === 'shell' ? 1.2 : 1.8), 0.03, kind === 'shell' ? 'triangle' : 'square', vol * 0.25, 1, delay);
  }
  empty(): void {
    if (!this.take('dry', 0.4, this.world)) this.click(0, 2400, 0.2);
  }
  /** Hit: a short dry tick. Kill: a bright two-note ding on top. */
  hitmarker(kill: boolean, head: boolean): void {
    this.burst(0.025, head ? 5200 : 4000, 3, 0.3, 'bandpass');
    this.tone(head ? 2600 : 1900, 0.035, 'square', 0.08);
    if (kill) {
      this.tone(1568, 0.22, 'sine', 0.2, 1, 0.02);
      this.tone(2349, 0.32, 'sine', 0.14, 1, 0.07);
      this.tone(3136, 0.18, 'triangle', 0.05, 1, 0.07);
    }
  }
  hurt(): void {
    this.burst(0.12, 300, 1, 0.4, 'lowpass');
  }
  /** Footstep on a surface: heel + toe (+ scuff), filtered by what's underfoot. */
  footstep(dist: number, pan: Pan = 0, surface: Surface = 'hard'): void {
    if (dist > 30) return;
    // Someone else's steps carry a touch further than your own seem to: hearing a flank is part of the game.
    const v = dist < 2 ? 0.16 : Math.max(0.02, 0.5 / (1 + dist * 0.24));
    const o = this.out(pan, 0.08);
    if (this.take(STEP[surface], v, o, { rate: 0.95, lowpass: dist > 8 ? 9000 : 0 })) return;
    const r = 0.9 + Math.random() * 0.2;
    if (surface === 'soft' || surface === 'snow' || surface === 'gravel') {
      this.burst(0.09, 500 * r, 0.8, v * 0.9, 'bandpass', 0, 0.6, o);
      this.burst(0.07, 1800 * r, 0.6, v * 0.35, 'highpass', 0.05, 0, o);
    } else if (surface === 'metal') {
      this.burst(0.05, 260 * r, 1.4, v, 'bandpass', 0, 0, o);
      this.tone(420 * r, 0.12, 'triangle', v * 0.25, 0.9, 0.01, o);
      this.burst(0.04, 2400 * r, 2, v * 0.4, 'bandpass', 0.05, 0, o);
    } else if (surface === 'wood') {
      this.burst(0.06, 180 * r, 1.2, v * 1.1, 'bandpass', 0, 0, o);
      this.burst(0.05, 700 * r, 1.6, v * 0.5, 'bandpass', 0.045, 0, o);
    } else {
      this.burst(0.05, 240 * r, 1.4, v, 'bandpass', 0, 0, o);
      this.burst(0.04, 1200 * r, 1.2, v * 0.45, 'bandpass', 0.05, 0, o);
      if (Math.random() < 0.5) this.burst(0.06, 3000 * r, 0.8, v * 0.15, 'highpass', 0.07, 0, o);
    }
  }
  /** A bullet snapping past your head. */
  whizz(pan: Pan = 0): void {
    const o = this.out(pan);
    if (this.take('whizz', 0.5, o, { rate: 1.1 })) return;
    this.burst(0.14, 3200, 4, 0.35, 'bandpass', 0, 0.35, o);
    this.burst(0.06, 6000, 1, 0.12, 'highpass', 0, 0, o);
  }
  /** One double-thump heartbeat (low health). */
  heartbeat(vol: number): void {
    this.tone(55, 0.12, 'sine', 0.5 * vol, 0.8);
    this.tone(48, 0.14, 'sine', 0.38 * vol, 0.8, 0.22);
  }
  /** A bullet striking something `dist` metres away. */
  impact(mat: 'metal' | 'wood' | 'dust' | 'flesh', dist: number, pan: Pan = 0): void {
    if (dist > 32 || this.foleyVoices > MAX_FOLEY_VOICES * 0.6) return;
    const o = this.out(pan, 0.12);
    const v = 0.42 / (1 + dist * 0.16);
    if (mat === 'flesh') this.take('hitFlesh', v, o);
    else if (mat === 'metal') {
      this.tone(1500 + Math.random() * 900, 0.09, 'triangle', v * 0.6, 0.92, 0, o);
      this.burst(0.05, 3400, 1.1, v * 1.4, 'bandpass', 0, 0.6, o);
      if (Math.random() < 0.22) this.take('ricochet', v * 0.6, o);
    } else if (mat === 'wood') {
      this.burst(0.09, 520, 0.9, v * 2.2, 'bandpass', 0, 0.6, o);
      this.tone(210, 0.06, 'triangle', v * 0.5, 0.7, 0, o);
      this.burst(0.03, 2600, 1, v * 0.4, 'bandpass', 0, 0, o);
    } else {
      this.take('hitDirt', v, o, { rate: 1.1 });
      this.burst(0.05, 2100, 0.8, v * 0.5, 'bandpass', 0, 0.5, o);
      if (Math.random() < 0.06) this.take('ricochet', v * 0.4, o);
    }
  }
  /** A body hitting the ground. */
  fall(dist: number, pan: Pan = 0): void {
    if (dist < 30) this.take('fall', 0.55 / (1 + dist * 0.14), this.out(pan, 0.1), { delay: 0.45 });
  }
  land(): void {
    this.take('fall', 0.16, this.world, { rate: 1.3 });
    this.burst(0.12, 180, 1, 0.35, 'lowpass');
  }
  knife(hit: boolean): void {
    if (!this.take('whoosh', 0.45, this.world)) this.burst(0.16, 2500, 0.8, 0.3, 'bandpass', 0, 0.4);
    if (hit && !this.take('hitFlesh', 0.5, this.world, { delay: 0.05 })) this.burst(0.12, 400, 1, 0.5, 'lowpass', 0.05);
  }
  explosion(dist: number, pan: Pan = 0): void {
    const v = Math.max(0.08, 1.2 / (1 + dist * 0.05));
    const o = this.out(pan, 1);
    if (dist < 9) this.deafen(0.75 * (1 - dist / 9));
    const far = dist > 38;
    if (this.take(far ? 'blastFar' : 'blast', far ? Math.max(0.12, 14 / dist) * 0.9 : v * 0.85, o, { lowpass: far ? 5000 : Math.max(3500, 18000 / (1 + dist * 0.06)) })) {
      if (!far) this.tone(52, 0.5, 'sine', v * 0.5, 0.55, 0, o);
      return;
    }
    this.burst(1.8, 900, 0.4, v, 'lowpass', 0, 0.08, o);
    this.tone(45, 0.9, 'sine', v, 0.5, 0, o);
    if (dist < 60) this.burst(0.25, 3000, 0.6, v * 0.4, 'highpass', 0, 0.3, o);
  }
  /** Jet fly-over: a rising roar into a falling howl, panned with the jet. */
  jet(dist = 0, pan: Pan = 0): void {
    const v = Math.max(0.15, 0.9 / (1 + dist * 0.015));
    const o = this.out(pan, 0.4);
    if (this.take('jet', v, o)) return;
    this.burst(1.2, 300, 0.5, v * 0.6, 'bandpass', 0, 5, o);
    this.burst(2.4, 1600, 0.4, v, 'bandpass', 0.9, 0.2, o);
    this.burst(2.2, 120, 0.6, v * 0.8, 'lowpass', 0.9, 0.5, o);
  }
  heliLoop(on: boolean, dist = 30): void {
    const c = this.ctx;
    if (!c || !this.world || !this.noise) return;
    if (on && !this.heli) {
      const src = c.createBufferSource();
      const rotor = this.samples.get('f:heli');
      src.buffer = rotor ?? this.noise;
      src.loop = true;
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = rotor ? 7000 : 220;
      const gain = c.createGain();
      gain.gain.value = 0;
      // Rotor chop via an LFO on the gain.
      const lfo = c.createOscillator();
      lfo.frequency.value = 11;
      const lfoG = c.createGain();
      lfoG.gain.value = rotor ? 0 : 0.15;
      lfo.connect(lfoG).connect(gain.gain);
      lfo.start();
      src.connect(filter).connect(gain).connect(this.world!);
      src.start();
      src.onended = () => lfo.stop();
      this.heli = { src, gain, filter };
    } else if (!on && this.heli) {
      this.heli.gain.gain.setTargetAtTime(0, c.currentTime, 0.3);
      this.heli.src.stop(c.currentTime + 1);
      this.heli = null;
    }
    if (this.heli) this.heli.gain.gain.setTargetAtTime(Math.max(0.05, 0.6 / (1 + dist * 0.04)), c.currentTime, 0.2);
  }
  /** Flashbang: a sharp crack; `ring` 0..1 adds the tinnitus whine (when it got you). */
  flashbang(dist: number, pan: Pan = 0, ring = 0): void {
    const v = Math.max(0.1, 1.3 / (1 + dist * 0.06));
    const o = this.out(pan, 0.8);
    this.burst(0.35, 4000, 0.5, v, 'highpass', 0, 0.3, o);
    this.burst(0.5, 900, 0.5, v * 0.8, 'lowpass', 0, 0.2, o);
    if (ring > 0) this.tone(3600, 1 + ring * 3.5, 'sine', 0.12 * ring, 1);
  }
  /** Stun grenade: a heavy thump and a muffled wobble. */
  stunPop(dist: number, pan: Pan = 0, hit = 0): void {
    const v = Math.max(0.1, 1 / (1 + dist * 0.06));
    const o = this.out(pan, 0.6);
    this.tone(70, 0.5, 'sine', v, 0.4, 0, o);
    this.burst(0.25, 600, 0.6, v * 0.7, 'lowpass', 0, 0.3, o);
    if (hit > 0) this.tone(220, 1.5 + hit * 2, 'triangle', 0.08 * hit, 0.5);
  }
  /** Smoke grenade: a pop then a long hiss. */
  smokePop(dist: number, pan: Pan = 0): void {
    const v = Math.max(0.05, 0.6 / (1 + dist * 0.07));
    const o = this.out(pan, 0.3);
    this.burst(0.06, 1200, 1, v, 'bandpass', 0, 0, o);
    this.burst(2.2, 5000, 0.4, v * 0.5, 'highpass', 0.05, 0.6, o);
  }
  /** Molotov: glass shatter + a whoosh of fire. */
  molotov(dist: number, pan: Pan = 0): void {
    const v = Math.max(0.05, 0.9 / (1 + dist * 0.07));
    const o = this.out(pan, 0.5);
    if (!this.take('glass', v * 0.8, o)) for (let i = 0; i < 5; i++) this.burst(0.05, 5000 + Math.random() * 3000, 3, v * 0.4, 'bandpass', i * 0.025, 0, o);
    this.burst(1.2, 700, 0.5, v * 0.8, 'lowpass', 0.05, 2.5, o);
  }
  /** Attack dog: a gruff bark (or a snarl on a bite). */
  bark(dist: number, pan: Pan = 0, bite = false): void {
    if (dist > 45) return;
    const v = Math.max(0.05, 0.7 / (1 + dist * 0.08));
    const o = this.out(pan, 0.3);
    this.tone(bite ? 180 : 420, bite ? 0.35 : 0.13, 'sawtooth', v * 0.5, bite ? 0.7 : 0.55, 0, o);
    this.burst(bite ? 0.3 : 0.12, bite ? 700 : 1100, 2, v * 0.6, 'bandpass', 0, 0.6, o);
  }
  grenadePin(): void {
    if (this.take('pin', 0.4, this.world)) this.take('whoosh', 0.2, this.world, { delay: 0.18, rate: 0.8 });
    else this.click(0, 3000, 0.2);
  }
  capture(): void {
    [523, 659, 784].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.14, 1, i * 0.1));
  }
  /** Dog tag: bright chime when confirmed, lower when denied. */
  tag(confirmed: boolean): void {
    const base = confirmed ? 988 : 659;
    this.tone(base, 0.1, 'triangle', 0.14);
    this.tone(base * 1.5, 0.16, 'triangle', 0.11, 1, 0.07);
    this.burst(0.05, 5000, 2, 0.12, 'bandpass', 0.02);
  }
  medal(): void {
    this.tone(1046, 0.08, 'triangle', 0.1);
    this.tone(1568, 0.12, 'triangle', 0.08, 1, 0.06);
  }
  ui(): void {
    this.tone(800, 0.04, 'triangle', 0.08);
  }

  /** CoD-style voice callouts via the browser's speech synthesis. */
  say(text: string): void {
    if (!this.announcer || typeof speechSynthesis === 'undefined') return;
    const t0 = performance.now();
    try {
      const u = new SpeechSynthesisUtterance(text);
      const voices = speechSynthesis.getVoices();
      u.voice = voices.find((v) => /en[-_](GB|US)/.test(v.lang) && /male|daniel|alex|fred|google uk english male/i.test(v.name)) ?? voices.find((v) => v.lang.startsWith('en')) ?? null;
      u.rate = 1.05;
      u.pitch = 0.75;
      u.volume = Math.min(1, this.volume + 0.2);
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch {
      /* no voice */
    }
    this.sayMs = Math.max(this.sayMs, performance.now() - t0);
  }
  // ---------------------------------------------------------------- zombies

  private zLoaded = false;
  /** CC0 recordings (tools/zombies-sfx.py): groans, attacks, hellhounds, boards, hammering, the box. */
  private async loadZombies(): Promise<void> {
    const c = this.ctx;
    if (!c || this.zLoaded) return;
    this.zLoaded = true;
    const names = ['groan1', 'groan2', 'groan3', 'groan4', 'groan5', 'groan6', 'groan7', 'groan8', 'attack', 'dog1', 'dog2', 'dog3', 'board1', 'board2', 'board3', 'hammer1', 'hammer2', 'hammer3', 'box', 'howl'];
    await Promise.all(
      names.map(async (n) => {
        try {
          const r = await fetch(`/assets/fps/zsfx/${n}.m4a`);
          if (r.ok) this.samples.set(`z:${n}`, await c.decodeAudioData(await r.arrayBuffer()));
        } catch {
          /* silent */
        }
      }),
    );
  }
  zPrepare(): void {
    void this.loadZombies();
  }

  private zPlay(name: string, dist: number, pan: Pan, vol = 1, rate = 1, verb = 0.25): void {
    const c = this.ctx;
    const buf = this.samples.get(`z:${name}`);
    if (!c || !buf || dist > 45) return;
    const s = c.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = rate;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = Math.max(900, 16000 / (1 + dist * 0.08));
    const g = c.createGain();
    g.gain.value = vol * Math.max(0.04, 1 / (1 + dist * 0.12));
    const o = this.out(pan, verb);
    if (!o) return;
    s.connect(f).connect(g).connect(o);
    s.start();
  }

  zGroan(dist: number, pan: Pan, dog: boolean): void {
    if (dog) this.zPlay(`dog${1 + Math.floor(Math.random() * 3)}`, dist, pan, 0.8, 0.9 + Math.random() * 0.2);
    else this.zPlay(`groan${1 + Math.floor(Math.random() * 8)}`, dist, pan, 0.75, 0.82 + Math.random() * 0.3);
  }
  zSwing(dist: number, pan: Pan, dog: boolean): void {
    if (dog) this.bark(dist, pan, true);
    else this.zPlay('attack', dist, pan, 0.6, 1.1 + Math.random() * 0.25);
  }
  zBoard(dist: number, pan: Pan, add: boolean): void {
    if (add) this.zPlay(`hammer${1 + Math.floor(Math.random() * 3)}`, dist, pan, 0.9, 0.95 + Math.random() * 0.1, 0.1);
    else this.zPlay(`board${1 + Math.floor(Math.random() * 3)}`, dist, pan, 0.9, 0.9 + Math.random() * 0.2);
  }
  zBox(dist: number, pan: Pan): void {
    this.zPlay('box', dist, pan, 0.8, 1, 0.3);
  }
  zHowl(): void {
    this.zPlay('howl', 2, 0, 1, 0.8, 0.5);
  }
  /** Points spent: the register. */
  zBuy(): void {
    this.tone(1318, 0.12, 'square', 0.06);
    this.tone(1760, 0.25, 'square', 0.05, 1, 0.08);
    this.burst(0.18, 5000, 1, 0.08, 'highpass', 0.05);
  }
  zDeny(): void {
    this.tone(180, 0.18, 'sawtooth', 0.08, 0.8);
  }
  /** The perk machine's little tune, then the burp. */
  zJingle(notes: number[]): void {
    notes.forEach((n, i) => this.tone(440 * Math.pow(2, (n - 69) / 12), 0.22, 'triangle', 0.09, 1, i * 0.16));
    this.burst(0.35, 260, 3, 0.25, 'bandpass', notes.length * 0.16 + 0.5, 0.6);
  }
  /** Round start (a low, dark chord with a bell) / round end (falling). */
  zRound(start: boolean, dog: boolean): void {
    const base = dog ? 98 : start ? 110 : 130.8;
    const chord = start ? [1, 1.189, 1.498, 2] : [1, 1.26, 1.498, 0.75];
    chord.forEach((m, i) => this.tone(base * m, 2.8, 'sawtooth', 0.035, start ? 1 : 0.94, i * 0.05));
    chord.forEach((m, i) => this.tone(base * m * 2, 2.4, 'sine', 0.05, 1, 0.4 + i * 0.12));
    this.tone(base * 4, 3.5, 'sine', 0.07, 1, 0.1);
    this.burst(2.5, 120, 1, 0.12, 'lowpass', 0, 0.5);
    if (dog) this.zHowl();
  }
  zPower(): void {
    this.burst(0.6, 90, 1, 0.5, 'lowpass');
    [55, 82.4, 110].forEach((f, i) => this.tone(f, 2.5, 'sawtooth', 0.06, 1.5, 0.2 + i * 0.1));
    this.burst(1.2, 3000, 2, 0.08, 'bandpass', 0.3);
  }
  zPap(): void {
    for (let i = 0; i < 8; i++) this.burst(0.15, 400 + i * 120, 4, 0.12, 'bandpass', i * 0.32);
    this.tone(220, 2.2, 'square', 0.03, 2, 0.3);
  }
  zPowerup(spawn: boolean): void {
    if (spawn) [880, 1108, 1318].forEach((f, i) => this.tone(f, 0.4, 'sine', 0.06, 1, i * 0.07));
    else [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.08, 1, i * 0.06));
  }
  zMonkey(dist: number, pan: Pan): void {
    const o = this.out(pan, 0.15);
    if (!o) return;
    const v = Math.max(0.05, 1 / (1 + dist * 0.1));
    this.burst(0.12, 7000, 2, 0.25 * v, 'highpass', 0, 0, o);
  }
  zThunder(): void {
    this.burst(1.4, 80, 0.7, 0.9, 'lowpass', 0, 0.4);
    this.burst(0.5, 1800, 1, 0.3, 'bandpass', 0, 0.2);
  }
  zRay(dist: number, pan: Pan): void {
    const o = this.out(pan, 0.2);
    if (!o) return;
    this.tone(1800, 0.25, 'sawtooth', 0.08 * Math.max(0.1, 1 / (1 + dist * 0.08)), 0.25, 0, o);
  }
  /** Downed: your heart and a low drone. */
  zDown(): void {
    this.tone(70, 2.5, 'sine', 0.2, 0.8);
    this.burst(1.5, 300, 1, 0.15, 'lowpass', 0, 0.3);
  }
}

