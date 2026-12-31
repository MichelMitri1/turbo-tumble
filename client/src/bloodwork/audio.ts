/**
 * Everything you hear except the player's own weapon mechanics (those come from Zero Hour's weapon audio).
 * Sounds sit in space (head-related panning), get duller with distance and behind walls, share one reverb that
 * matches the location, vary by take, pitch and level, and are rationed: per source, per kind and overall.
 */
import type { Vector3 } from 'three';
import type { Level, Surface } from './sim/level';

const BASE = '/assets/bloodwork/sound/';
export type Bank =
  | 'step_tile' | 'step_concrete' | 'step_wood' | 'step_metal' | 'scuff' | 'cloth' | 'body' | 'limb' | 'shot_person' | 'prop_wood' | 'prop_pallet' | 'prop_drum' | 'prop_metal' | 'prop_bottle' | 'prop_sack' | 'hit_stone' | 'hit_wood' | 'hit_metal' | 'ricochet' | 'hit_soft'
  | 'squish' | 'splat' | 'bone' | 'rip' | 'squirt' | 'pour' | 'm_scream' | 'f_scream' | 'm_groan' | 'f_groan' | 'gurgle'
  | 'm_hit' | 'm_gasp' | 'm_breath' | 'm_winded' | 'f_hit' | 'f_gasp' | 'f_breath' | 'f_winded' | 'growl' | 'drip' | 'amb_hall' | 'amb_yard';
export const STEP: Record<Surface, Bank> = { tile: 'step_tile', concrete: 'step_concrete', wood: 'step_wood', metal: 'step_metal', brick: 'step_concrete', mat: 'step_concrete', earth: 'step_concrete', glass: 'step_tile', body: 'cloth' };
export const SHOT: Record<Surface, Bank> = { tile: 'hit_stone', concrete: 'hit_stone', wood: 'hit_wood', metal: 'hit_metal', brick: 'hit_stone', mat: 'hit_soft', earth: 'hit_soft', glass: 'hit_stone', body: 'shot_person' };
export const KNOCK: Record<string, Bank> = { crate: 'prop_wood', box: 'prop_wood', drum: 'prop_drum', pallet: 'prop_pallet', sack: 'prop_sack', chair: 'prop_wood', stool: 'prop_wood', bucket: 'prop_metal', bottle: 'prop_bottle', plank: 'prop_wood' };
const MAX_VOICES = 30;

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private bus!: Record<'world' | 'voice' | 'amb', GainNode>;
  private verb!: GainNode;
  private conv!: ConvolverNode;
  private buf = new Map<string, AudioBuffer>();
  private cuts: Record<string, [number, number][]> = {};
  private last = new Map<string, number>();
  private ready = new Map<string, number>();
  private playing = 0;
  private amb: { src: AudioBufferSourceNode; g: GainNode } | null = null;
  private ear: Vector3 | null = null;
  private slow: BiquadFilterNode | null = null;
  private dripAt = 4;
  level: Level | null = null;
  volume = 0.8;
  voices = 0.8;
  ambience = 0.7;
  /** Counters for tests: sounds started, sounds refused. */
  started = 0;
  refused = 0;

  get context(): AudioContext | null {
    return this.ctx;
  }
  /** Peak level right now (0…1), for checks. */
  meter: AnalyserNode | null = null;

  unlock(): void {
    if (this.ctx) return void this.ctx.resume();
    const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    const comp = c.createDynamicsCompressor();
    Object.assign(comp.threshold, { value: -12 });
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.16;
    this.slow = c.createBiquadFilter();
    this.slow.type = 'lowpass';
    this.slow.frequency.value = 20000;
    this.meter = c.createAnalyser();
    this.master.connect(this.slow).connect(comp).connect(this.meter).connect(c.destination);
    const bus = (v: number): GainNode => {
      const g = c.createGain();
      g.gain.value = v;
      g.connect(this.master);
      return g;
    };
    this.bus = { world: bus(1), voice: bus(this.voices), amb: bus(this.ambience) };
    this.conv = c.createConvolver();
    this.verb = c.createGain();
    this.verb.connect(this.conv).connect(this.bus.world);
    void this.load();
  }
  private async load(): Promise<void> {
    const c = this.ctx!;
    this.cuts = (await (await fetch(`${BASE}bank.json`)).json()) as typeof this.cuts;
    await Promise.all(Object.keys(this.cuts).map(async (k) => this.buf.set(k, await c.decodeAudioData(await (await fetch(`${BASE}${k}.m4a`)).arrayBuffer()))));
    if (this.want) this.room(this.want);
    // The recordings of the first Bloodwork (all CC0), still used by Hillbreaker as well.
    const old = '/assets/bloodwork/sfx/', all = (await (await fetch(`${old}sfx.json`)).json()) as Record<string, number[][]>;
    await Promise.all((['squish', 'splat', 'bone', 'rip', 'squirt', 'pour', 'm_scream', 'f_scream', 'm_groan', 'f_groan', 'gurgle'] as const).map(async (k) => {
      this.cuts[k] = all[k]!.map((t) => [t[0]!, Math.min(t[1]!, k === 'pour' ? 1.6 : 2.6)]);
      this.buf.set(k, await c.decodeAudioData(await (await fetch(`${old}${k}.m4a`)).arrayBuffer()));
    }));
  }
  private want: 'hall' | 'yard' | null = null;
  /** Switch the space: reverb and background. */
  room(id: 'hall' | 'yard' | null): void {
    this.want = id;
    const c = this.ctx;
    if (!c) return;
    if (this.amb) {
      const a = this.amb;
      a.g.gain.setTargetAtTime(0, c.currentTime, 0.3);
      a.src.stop(c.currentTime + 1.5);
      this.amb = null;
    }
    if (!id) return;
    // Built, not recorded: a few early echoes and a tail that darkens. Tiled hall: 1.7 s. Walled yard: a short slap.
    const T = id === 'hall' ? 1.7 : 0.55, n = Math.floor(c.sampleRate * T * 1.1), ir = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const x = ir.getChannelData(ch);
      let lp = 0, s = 7919 + ch;
      for (let i = 0; i < n; i++) {
        const t = i / c.sampleRate;
        s = (s * 16807) % 2147483647;
        const k = 0.62 - 0.5 * Math.min(1, t / (T * 0.6));
        lp += (s / 1073741823.5 - 1 - lp) * k;
        x[i] = lp * Math.exp((-6.9 * t) / T) * Math.min(1, t / 0.02) * (id === 'hall' ? 0.5 : 0.28);
      }
      for (const [d, a] of id === 'hall' ? [[0.013, 0.42], [0.021, 0.36], [0.034, -0.3], [0.05, 0.24], [0.071, -0.18]] : [[0.035, 0.3], [0.062, -0.24], [0.09, 0.16]]) x[Math.floor((d! + ch * 0.0023) * c.sampleRate)]! += a!;
    }
    this.conv.buffer = ir;
    this.verb.gain.value = id === 'hall' ? 0.42 : 0.22;
    const b = this.buf.get(`amb_${id}`);
    if (!b) return;
    const src = c.createBufferSource(), g = c.createGain();
    src.buffer = b;
    src.loop = true;
    // (AAC pads a loop's ends by a few milliseconds.)
    src.loopStart = 0.05;
    src.loopEnd = b.duration - 0.05;
    g.gain.value = 0;
    g.gain.setTargetAtTime(id === 'hall' ? 0.075 : 0.13, c.currentTime, 0.8);
    src.connect(g).connect(this.bus.amb);
    src.start();
    this.amb = { src, g };
  }
  setVolumes(master: number, voice: number, amb: number): void {
    this.volume = master;
    this.voices = voice;
    this.ambience = amb;
    if (!this.ctx) return;
    this.master.gain.value = master;
    this.bus.voice.gain.value = voice;
    this.bus.amb.gain.value = amb;
  }
  /** Slow motion pulls the highs down, as if heard through water. */
  time(scale: number): void {
    if (this.ctx && this.slow) this.slow.frequency.setTargetAtTime(scale < 0.9 ? 1400 : 20000, this.ctx.currentTime, 0.08);
  }
  pause(on: boolean): void {
    if (this.ctx) void (on ? this.ctx.suspend() : this.ctx.resume());
  }

  listen(p: Vector3, f: Vector3): void {
    this.ear = p;
    const c = this.ctx;
    if (!c) return;
    const l = c.listener, t = c.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(p.x, t, 0.01);
      l.positionY.setTargetAtTime(p.y, t, 0.01);
      l.positionZ.setTargetAtTime(p.z, t, 0.01);
      l.forwardX.setTargetAtTime(f.x, t, 0.01);
      l.forwardY.setTargetAtTime(f.y, t, 0.01);
      l.forwardZ.setTargetAtTime(f.z, t, 0.01);
    } else {
      (l as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(p.x, p.y, p.z);
      (l as unknown as { setOrientation(...v: number[]): void }).setOrientation(f.x, f.y, f.z, 0, 1, 0);
    }
  }
  /** Occasional drips in the hall. */
  update(dt: number): void {
    if (this.want !== 'hall' || !this.ear) return;
    this.dripAt -= dt;
    if (this.dripAt < 0) {
      this.dripAt = 3 + Math.random() * 9;
      this.play('drip', { x: -8 + Math.random() * 5, y: 0.2, z: -2 + Math.random() * 7 }, 0.7);
    }
  }

  /**
   * Play one take. `at` null = at the listener. `key` + `gap`: the same source may not repeat the sound sooner than
   * that (seconds). Returns false when it was refused.
   */
  play(b: Bank, at: { x: number; y: number; z: number } | null, vol = 1, o: { rate?: number; key?: string; gap?: number; voice?: boolean; dry?: boolean } = {}): boolean {
    const c = this.ctx, buf = this.buf.get(b), cuts = this.cuts[b];
    if (!c || c.state !== 'running' || !buf || !cuts?.length || vol < 0.01) return false;
    const now = c.currentTime, key = o.key ?? b, gap = o.gap ?? 0.03;
    if ((this.ready.get(key) ?? 0) > now || this.playing >= MAX_VOICES) {
      this.refused++;
      return false;
    }
    let dist = 0, muffle = 0;
    if (at && this.ear) {
      const dx = at.x - this.ear.x, dy = at.y - this.ear.y, dz = at.z - this.ear.z;
      dist = Math.hypot(dx, dy, dz);
      if (dist > 45) return false;
      if (this.level && dist > 1.5 && this.level.free(this.ear, { x: dx / dist, y: dy / dist, z: dz / dist } as Vector3, dist) < dist - 0.6) muffle = 1;
    }
    this.ready.set(key, now + gap);
    // Never the same take twice running.
    let i = Math.floor(Math.random() * cuts.length);
    if (cuts.length > 1 && i === this.last.get(b)) i = (i + 1) % cuts.length;
    this.last.set(b, i);
    const [st, len] = cuts[i]!, src = c.createBufferSource(), g = c.createGain();
    src.buffer = buf;
    const r = (o.rate ?? 1) * (0.95 + Math.random() * 0.1);
    src.playbackRate.value = r;
    g.gain.value = vol * (0.88 + Math.random() * 0.24) * (muffle ? 0.55 : 1);
    let tail: AudioNode = src.connect(g);
    if (dist > 4 || muffle) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = muffle ? 900 : 18000 / (1 + (dist - 4) * 0.09);
      tail = tail.connect(f);
    }
    if (at) {
      const p = c.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = 2.2;
      p.rolloffFactor = 1.15;
      p.positionX.value = at.x;
      p.positionY.value = at.y;
      p.positionZ.value = at.z;
      tail = tail.connect(p);
    }
    tail.connect(o.voice ? this.bus.voice : this.bus.world);
    if (!o.dry) {
      // The room gets louder relative to the source as it moves away.
      const s = c.createGain();
      s.gain.value = Math.min(1, 0.35 + dist * 0.05);
      g.connect(s).connect(this.verb);
    }
    this.playing++;
    this.started++;
    src.onended = (): void => {
      this.playing--;
      src.disconnect();
      g.disconnect();
    };
    src.start(now, st, len);
    return true;
  }
  get active(): number {
    return this.playing;
  }
}
