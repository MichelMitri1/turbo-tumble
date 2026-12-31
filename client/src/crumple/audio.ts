/**
 * Sound. Every engine is a bank of loops simulated from its layout (tools/crumple-sfx/engines.py):
 * steps of 13 % in revs, on and off the throttle, all starting at the same crank angle. The game
 * runs the two steps either side of the present revs and keeps them in step to the sample, so a
 * pull through the gears is one engine rather than a chord of recordings.
 * Tires, road, wind, crashes and gears come from tools/crumple-sfx/foley.py.
 * What you hear tells you what the car does: tires sing at the limit, howl beyond it; the road
 * changes with the surface; a hurt engine misfires.
 */
import type { Vehicle } from './sim/vehicle';

const DIR = '/assets/crumple/sfx/';

/** How each engine behaves around its loops. */
/** `bank`: borrows another engine's loops. `blower`: supercharger whine tied to the crank. `silent`: no idle. */
const NATURE: Record<string, { pops: number; turbo: number; level: number; bank?: string; blower?: number; silent?: boolean }> = {
  v8gt: { pops: 0.7, turbo: 0, level: 1 },
  v8truck: { pops: 0.2, turbo: 0, level: 1 },
  v10: { pops: 0.6, turbo: 0, level: 1.05 },
  i4turbo: { pops: 1, turbo: 1, level: 0.95 },
  i4: { pops: 0, turbo: 0, level: 0.8 },
  v6: { pops: 0.1, turbo: 0.5, level: 0.85 },
  diesel: { pops: 0, turbo: 0.7, level: 0.95 },
  v8flat: { pops: 0.9, turbo: 0.35, level: 1.05 },
  v8bi: { pops: 0.9, turbo: 0.6, level: 1, bank: 'v8gt' },
  v8super: { pops: 0.8, turbo: 0, level: 1.05, bank: 'v8gt', blower: 1 },
  v12: { pops: 0.7, turbo: 0, level: 1.05 },
  w16: { pops: 0.3, turbo: 1, level: 1.05 },
  v6turbo: { pops: 0.9, turbo: 0.9, level: 1 },
  flat6: { pops: 0.6, turbo: 0, level: 1.05 },
  i6turbo: { pops: 0.9, turbo: 0.9, level: 1 },
  electric: { pops: 0, turbo: 0, level: 0.5, silent: true },
};

interface Step {
  rpm: number;
  start: number;
  len: number;
}
interface Bank {
  buf: AudioBuffer;
  on: Step[];
  off: Step[];
  pops: [number, number][];
}
interface Foley {
  buf: AudioBuffer;
  loops: Record<string, [number, number]>;
  shots: Record<string, [number, number][]>;
}
interface Slot {
  src: AudioBufferSourceNode;
  gain: GainNode;
  rpm: number;
  idle: number;
}
interface Loop {
  src: AudioBufferSourceNode;
  g: GainNode;
}
interface Voice {
  bank: Bank;
  key: string;
  slots: Map<number, Slot>;
  bus: GainNode;
  tone: BiquadFilterNode;
  body: BiquadFilterNode;
  out: GainNode;
  pan: StereoPannerNode;
  whistle: OscillatorNode;
  whistleG: GainNode;
  /** Engine cycles run so far, and revs, at the moment `at` up to which playback is scheduled. */
  phase: number;
  revs: number;
  at: number;
  load: number;
  boost: number;
  gear: number;
  crackle: number;
  nextPop: number;
  dist: number;
  seen: number;
  doppler: number;
  /** Sliding and rolling of somebody else's car. */
  skid: Loop | null;
  roll: Loop | null;
}
/** Everything continuous that belongs to one player's car besides its engine. */
interface Cabin {
  tone: BiquadFilterNode;
  loops: Record<'squeal1' | 'squeal2' | 'squeal3' | 'gravel' | 'dirt' | 'slide' | 'scrape' | 'road' | 'wind', Loop>;
  whine: OscillatorNode;
  whineG: GainNode;
  loads: number[];
  thump: number;
}
interface Hit {
  sum: number;
  at: number;
  level: number;
}
export interface Heard {
  v: Vehicle;
  x: number;
  y: number;
  z: number;
}
export interface Ear {
  v: Vehicle;
  /** Camera position and right vector. */
  x: number;
  y: number;
  z: number;
  rx: number;
  rz: number;
  inside: boolean;
}

const VOICES = 6;
/** Playback is scheduled this far ahead (s), so an uneven frame rate never reaches the pitch. */
const AHEAD = 0.04;
const clamp = (x: number, a = 0, b = 1): number => (x < a ? a : x > b ? b : x);
const ramp = (x: number, a: number, b: number): number => clamp((x - a) / (b - a));

export class Audio {
  private ctx: BaseAudioContext | null = null;
  private master!: GainNode;
  private engines!: GainNode;
  private fx!: GainNode;
  private air!: GainNode;
  private room!: GainNode;
  private banks = new Map<string, Bank | null>();
  private foley: Foley | null = null;
  private voices = new Map<Vehicle, Voice>();
  private cabins: Cabin[] = [];
  private hits = new Map<Vehicle, Hit>();
  private hornLoop: Loop | null = null;
  private vol = { master: 0.8, engine: 0.8, effects: 0.9, ambience: 0.6 };
  private quiet = true;

  start(ctx?: BaseAudioContext): void {
    if (this.ctx) {
      void (this.ctx as AudioContext).resume();
      return;
    }
    const c = (this.ctx = ctx ?? new AudioContext());
    this.master = c.createGain();
    this.master.gain.value = 0;
    const glue = c.createDynamicsCompressor();
    glue.threshold.value = -15;
    glue.knee.value = 12;
    glue.ratio.value = 3;
    glue.attack.value = 0.008;
    glue.release.value = 0.18;
    const wall = c.createDynamicsCompressor();
    wall.threshold.value = -3;
    wall.knee.value = 0;
    wall.ratio.value = 20;
    wall.attack.value = 0.001;
    wall.release.value = 0.08;
    this.master.connect(glue).connect(wall).connect(c.destination);
    const bus = () => {
      const g = c.createGain();
      g.connect(this.master);
      return g;
    };
    this.engines = bus();
    this.fx = bus();
    this.air = bus();
    // Open country answering back: a short, dark tail for bangs and passing cars.
    const n = Math.floor(c.sampleRate * 1.3);
    const ir = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let y = 0;
      for (let i = 0; i < n; i++) {
        const s = i / c.sampleRate;
        y += (Math.random() * 2 - 1 - y) * (0.5 * Math.exp(-s * 2.2) + 0.05);
        d[i] = s < 0.018 ? 0 : y * Math.exp(-s * 4.6);
      }
    }
    const conv = c.createConvolver();
    conv.buffer = ir;
    this.room = c.createGain();
    this.room.gain.value = 0.5;
    this.room.connect(conv).connect(this.master);
    this.volumes(this.vol);
    void this.sheet('foley').then((s) => (this.foley = s && { buf: s.buf, loops: s.man.loops, shots: s.man.shots }));
  }

  /** A sound sheet and its table of contents. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async sheet(name: string): Promise<{ buf: AudioBuffer; man: any } | null> {
    try {
      const [man, data] = await Promise.all([
        fetch(`${DIR}${name}.json`).then((r) => r.json()),
        fetch(`${DIR}${name}.m4a`).then((r) => r.arrayBuffer()),
      ]);
      // Decoding at the sheet's own rate saves a third of the memory.
      const buf = await new OfflineAudioContext(1, 1, man.rate).decodeAudioData(data);
      // Decoders disagree about the encoder's lead-in: find the marker click and count from there.
      const d = buf.getChannelData(0);
      let peak = 0;
      const end = Math.floor(buf.sampleRate * 0.19);
      for (let i = 1; i < end; i++) if (Math.abs(d[i]!) > Math.abs(d[peak]!)) peak = i;
      const shift = Math.abs(d[peak]!) > 0.1 ? peak - man.mark : 0;
      const sec = (r: [number, number]): [number, number] => [(r[0] + shift) / man.rate, r[1] / man.rate];
      if (Array.isArray(man.loops)) {
        man.loops = man.loops.map((l: number[]) => ({ on: l[0], rpm: l[1], start: (l[2]! + shift) / man.rate, len: l[3]! / man.rate }));
        man.pops = man.pops.map(sec);
      } else {
        for (const k in man.loops) man.loops[k] = sec(man.loops[k]);
        for (const k in man.shots) man.shots[k] = man.shots[k].map(sec);
      }
      return { buf, man };
    } catch {
      return null;
    }
  }

  private bank(engine: string): Bank | null {
    const key = NATURE[engine]?.bank ?? engine;
    const have = this.banks.get(key);
    if (have !== undefined) return have;
    this.banks.set(key, null);
    void this.sheet(key).then((s) => {
      if (!s) return;
      const all = s.man.loops as (Step & { on: number })[];
      this.banks.set(key, { buf: s.buf, on: all.filter((l) => l.on), off: all.filter((l) => !l.on), pops: s.man.pops });
    });
    return null;
  }

  /** True once the shared sounds and this car's engine are in memory. */
  ready(key: string): boolean {
    return !!this.foley && !!this.bank(key);
  }

  volumes(v: { master: number; engine: number; effects: number; ambience: number }): void {
    this.vol = { master: v.master, engine: v.engine, effects: v.effects, ambience: v.ambience };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.quiet ? 0 : v.master, t, 0.08);
    this.engines.gain.setTargetAtTime(v.engine, t, 0.05);
    this.fx.gain.setTargetAtTime(v.effects, t, 0.05);
    this.air.gain.setTargetAtTime(v.ambience, t, 0.05);
  }

  /** Fade everything out (menus, pause) or back in. */
  mute(on: boolean): void {
    if (this.quiet === on) return;
    this.quiet = on;
    this.volumes(this.vol);
  }

  // ------------------------------------------------------------------ building blocks

  private loop(name: string, out: AudioNode): Loop {
    const c = this.ctx!;
    const [s, len] = this.foley!.loops[name]!;
    const src = c.createBufferSource();
    src.buffer = this.foley!.buf;
    src.loop = true;
    src.loopStart = s;
    src.loopEnd = s + len;
    const g = c.createGain();
    g.gain.value = 0;
    src.connect(g).connect(out);
    src.start(0, s + Math.random() * len);
    return { src, g };
  }

  private set(l: Loop, gain: number, rate: number, t: number, tau = 0.05): void {
    l.g.gain.setTargetAtTime(gain, t, tau);
    l.src.playbackRate.setTargetAtTime(rate, t, tau);
  }

  private shot(name: string, gain: number, opt: { pan?: number; rate?: number; out?: AudioNode; room?: number; dull?: number; delay?: number } = {}): void {
    const c = this.ctx;
    if (!c || !this.foley || gain < 0.01) return;
    const takes = this.foley.shots[name]!;
    const [s, len] = takes[Math.floor(Math.random() * takes.length)]!;
    this.play(this.foley.buf, s, len, gain, opt);
  }

  private play(buf: AudioBuffer, s: number, len: number, gain: number, opt: { pan?: number; rate?: number; out?: AudioNode; room?: number; dull?: number; delay?: number }): void {
    const c = this.ctx!;
    const t = c.currentTime + (opt.delay ?? 0);
    const src = c.createBufferSource();
    src.buffer = buf;
    const rate = (opt.rate ?? 1) * (0.95 + Math.random() * 0.1);
    src.playbackRate.value = rate;
    const g = c.createGain();
    g.gain.value = gain;
    let end: AudioNode = src;
    if (opt.dull) {
      const f = c.createBiquadFilter();
      f.frequency.value = opt.dull;
      end = end.connect(f);
    }
    end = end.connect(g);
    if (opt.pan) {
      const p = c.createStereoPanner();
      p.pan.value = clamp(opt.pan, -1, 1);
      end = end.connect(p);
    }
    end.connect(opt.out ?? this.fx);
    if (opt.room) {
      const r = c.createGain();
      r.gain.value = opt.room;
      end.connect(r).connect(this.room);
    }
    src.start(t, s, len);
  }

  // ------------------------------------------------------------------ each frame

  /** Once a frame: whose ears, and every car that could be heard. */
  update(ears: Ear[], cars: Heard[]): void {
    const c = this.ctx;
    if (!c || !this.foley) return;
    const t = c.currentTime;
    const near = cars
      .map((h) => {
        let d = 1e9,
          pan = 0,
          ear = ears[0]!;
        for (const e of ears) {
          const dx = h.x - e.x,
            dy = h.y - e.y,
            dz = h.z - e.z;
          const q = Math.hypot(dx, dy, dz);
          if (q < d) {
            d = q;
            ear = e;
            pan = ears.length > 1 ? 0 : (dx * e.rx + dz * e.rz) / Math.max(4, q);
          }
        }
        return { v: h.v, d, pan, ear, own: ears.some((e) => e.v === h.v) };
      })
      .sort((a, b) => Number(b.own) - Number(a.own) || a.d - b.d)
      .filter((h, i) => i < VOICES && h.d < 260);
    for (const v of [...this.voices.keys()]) if (!near.some((h) => h.v === v)) this.drop(v);
    for (const h of near) {
      const level = h.own ? (ears.length > 1 ? 0.72 : 1) : 1.15 / (1 + (h.d / 11) ** 1.35);
      this.engine(h.v, level, h.own, h.own ? 0 : h.pan * 0.85, h.d, h.ear.inside, t);
      this.impact(h.v, h.own ? level : level * 1.3, h.own ? 0 : h.pan, h.own ? 0 : h.d, t);
    }
    ears.forEach((e, i) => this.cabin(i, e, t, ears.length));
    for (let i = ears.length; i < this.cabins.length; i++) {
      for (const l of Object.values(this.cabins[i]!.loops)) l.g.gain.setTargetAtTime(0, t, 0.05);
      this.cabins[i]!.whineG.gain.setTargetAtTime(0, t, 0.05);
    }
  }

  // ------------------------------------------------------------------ engines

  private voice(v: Vehicle, own: boolean, t: number): Voice | null {
    const old = this.voices.get(v);
    if (old) return old;
    const c = this.ctx!;
    const key = v.spec.engine.sound;
    const bank = this.bank(key);
    if (!bank) return null;
    const bus = c.createGain();
    const tone = c.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 6000;
    tone.Q.value = 0.4;
    const body = c.createBiquadFilter();
    body.type = 'lowshelf';
    body.frequency.value = 190;
    const out = c.createGain();
    out.gain.value = 0;
    const pan = c.createStereoPanner();
    bus.connect(tone).connect(body).connect(out).connect(pan).connect(this.engines);
    if (!own) {
      const send = c.createGain();
      send.gain.value = 0.22;
      pan.connect(send).connect(this.room);
    }
    const whistle = c.createOscillator();
    const whistleG = c.createGain();
    whistleG.gain.value = 0;
    whistle.connect(whistleG).connect(out);
    whistle.start();
    const vo: Voice = {
      bank,
      key,
      slots: new Map(),
      bus,
      tone,
      body,
      out,
      pan,
      whistle,
      whistleG,
      phase: Math.random(),
      revs: Math.max(200, v.rpm),
      at: t + 0.01,
      load: 0,
      boost: 0,
      gear: v.gear,
      crackle: 0,
      nextPop: 0,
      dist: -1,
      seen: t,
      doppler: 1,
      skid: own ? null : this.loop('squeal2', pan),
      roll: own ? null : this.loop('road', pan),
    };
    this.voices.set(v, vo);
    return vo;
  }

  private drop(v: Vehicle): void {
    const vo = this.voices.get(v);
    if (!vo) return;
    this.voices.delete(v);
    this.hits.delete(v);
    const t = this.ctx!.currentTime;
    vo.out.gain.setTargetAtTime(0, t, 0.06);
    for (const l of [vo.skid, vo.roll]) l?.g.gain.setTargetAtTime(0, t, 0.06);
    for (const s of vo.slots.values()) s.src.stop(t + 0.4);
    for (const l of [vo.skid, vo.roll]) l?.src.stop(t + 0.4);
    vo.whistle.stop(t + 0.4);
    setTimeout(() => vo.pan.disconnect(), 700);
  }

  private engine(v: Vehicle, level: number, own: boolean, pan: number, dist: number, inside: boolean, t: number): void {
    const vo = this.voice(v, own, t);
    if (!vo) return;
    const e = v.spec.engine;
    const nat = NATURE[vo.key] ?? NATURE.i4!;
    const dt = clamp(t - vo.seen, 0.001, 0.1);
    vo.seen = t;
    const pedal = v.engineOn ? Math.max(v.ctl.throttle, v.gear === -1 ? v.ctl.brake : 0) : 0;
    const rev = clamp(v.rpm / e.redline, 0, 1.1);

    // How hard the engine is really working.
    let load = pedal;
    if (v.shiftTimer > 0) load *= 0.12;
    if (!nat.silent && v.rpm > e.redline * 0.985 && pedal > 0.5) load *= Math.floor(t * 19) % 2 ? 0.15 : 1; // the limiter
    let power = 1;
    if (v.engineHealth < 0.95) {
      const miss = Math.sin(t * 31) * Math.sin(t * 47.3) > 0.55 - 0.5 * (1 - v.engineHealth);
      if (miss) {
        load *= 0.1;
        power = 0.55 + 0.45 * v.engineHealth;
      }
    }
    vo.load += (load - vo.load) * (1 - Math.exp(-dt / (load > vo.load ? 0.045 : 0.03)));
    const L = vo.load;

    // Moving towards or away from the ear.
    if (!own) {
      const speed = vo.dist < 0 ? 0 : clamp((dist - vo.dist) / dt, -90, 90);
      vo.dist = dist;
      vo.doppler += (343 / (343 + speed) - vo.doppler) * Math.min(1, dt * 8);
    }

    // Idle hunts a little.
    const hunt = nat.silent ? 1 : 1 + 0.012 * Math.sin(t * 2.1) * Math.sin(t * 3.7 + v.id) * ramp(e.idle * 1.6, v.rpm, v.rpm + 400);
    this.turn(vo, Math.max(60, v.rpm * hunt * vo.doppler), L, t);

    // Louder with revs and with load; gone when it stops turning.
    const turning = nat.silent ? ramp(v.rpm, e.idle * 0.4, e.idle * 4) : clamp(v.rpm / (e.idle * 0.6));
    vo.bus.gain.setTargetAtTime((0.42 + 0.58 * rev ** 1.1) * (0.5 + 0.5 * L) * nat.level * turning * power * 1.5, t, 0.025);
    vo.out.gain.setTargetAtTime(level * (inside && own ? 0.8 : 1), t, 0.05);
    vo.pan.pan.setTargetAtTime(clamp(pan, -1, 1), t, 0.05);
    // Off the throttle the top closes up; indoors only the body gets through; far off the air eats it.
    let top = 2600 + 9500 * L * (0.35 + 0.65 * rev) + 2500 * rev;
    if (own && inside) top = 620 + 1500 * L * (0.4 + 0.6 * rev);
    else if (!own) top = Math.min(top, 14000 / (1 + dist / 28)) * (inside ? 0.4 : 1);
    vo.tone.frequency.setTargetAtTime(top, t, 0.04);
    vo.body.gain.setTargetAtTime(own && inside ? 5 : 1.5, t, 0.1);

    if (nat.blower) {
      vo.whistle.frequency.setTargetAtTime(v.rpm * 0.31, t, 0.03);
      vo.whistleG.gain.setTargetAtTime(0.05 * nat.blower * L * ramp(rev, 0.12, 0.8), t, 0.05);
    }
    // Turbo: spools with load, sings, and lets go when you lift.
    if (nat.turbo) {
      const want = L * ramp(rev, 0.2, 0.55);
      const was = vo.boost;
      vo.boost += (want - vo.boost) * (1 - Math.exp(-dt / (want > vo.boost ? 0.45 : 0.16)));
      vo.whistle.frequency.setTargetAtTime(2400 + 6200 * vo.boost, t, 0.05);
      vo.whistleG.gain.setTargetAtTime(0.013 * nat.turbo * vo.boost ** 1.6, t, 0.05);
      if (vo.crackle === 0 && was > 0.45 && pedal < 0.2 && L < 0.5) this.shot('valve', 0.34 * nat.turbo * was * level, { pan, dull: inside ? 2600 : 0 });
    }
    // Unburnt fuel in a hot pipe.
    if (pedal < 0.2 && vo.crackle === 0 && L < 0.5) vo.crackle = own ? nat.pops * ramp(rev, 0.45, 0.85) : 0.0001;
    else if (pedal > 0.4) vo.crackle = 0;
    if (vo.crackle > 0.05 && t > vo.nextPop) {
      vo.nextPop = t + 0.07 + Math.random() * 0.3;
      if (Math.random() < 0.75) this.pop(vo, vo.crackle * (0.35 + Math.random() * 0.65) * 0.55);
      vo.crackle = Math.max(0.0001, vo.crackle - 0.09);
    }
    if (vo.gear !== v.gear) {
      if (own && v.gear !== 0) this.shot('gear', (inside ? 0.3 : 0.16) * level);
      if (own && v.gear > vo.gear && vo.gear > 0 && rev > 0.6 && nat.pops > 0.4 && pedal > 0.6) this.pop(vo, 0.5 * nat.pops);
      vo.gear = v.gear;
    }
    if (vo.skid) {
      let s = 0;
      for (const w of v.wheels) if (w.contact && (w.surf === 4 || w.surf === 6)) s = Math.max(s, ramp(w.slip, 0.9, 1.7) * ramp(w.slipSpeed, 1.2, 5));
      this.set(vo.skid, s * 0.55 * level, vo.doppler, t);
      this.set(vo.roll!, ramp(v.speed, 3, 45) * 1.1 * level, (0.75 + v.speed / 80) * vo.doppler, t);
    }
  }

  private pop(vo: Voice, gain: number): void {
    const [s, len] = vo.bank.pops[Math.floor(Math.random() * vo.bank.pops.length)]!;
    this.play(vo.bank.buf, s, len, gain, { out: vo.out, room: 0.1 });
  }

  /**
   * Turn the crank: schedule the running loops up to a moment ahead, bring in the ones the new revs
   * need at the crank angle the others have reached, and blend them.
   */
  private turn(vo: Voice, revs: number, load: number, t: number): void {
    const c = this.ctx!;
    const quantum = 128 / c.sampleRate;
    if (vo.at < t + 0.004) {
      // A long frame: everything held its last speed meanwhile.
      const at = t + 0.008;
      vo.phase += (vo.revs * (at - vo.at)) / 120;
      vo.at = at;
      for (const s of vo.slots.values()) s.src.playbackRate.setValueAtTime(vo.revs / s.rpm, at);
    }
    const steps = vo.bank.on;
    const n = steps.length;
    const x = clamp(Math.log(revs / steps[0]!.rpm) / Math.log(steps[n - 1]!.rpm / steps[0]!.rpm)) * (n - 1);
    const i = Math.min(n - 2, Math.floor(x));
    const f = x - i;
    for (const k of [i, i + 1])
      for (const on of [0, 1]) {
        const id = k * 2 + on;
        if (vo.slots.has(id)) continue;
        const l = (on ? vo.bank.on : vo.bank.off)[k]!;
        const src = c.createBufferSource();
        src.buffer = vo.bank.buf;
        src.loop = true;
        src.loopStart = l.start;
        src.loopEnd = l.start + l.len;
        src.playbackRate.setValueAtTime(vo.revs / l.rpm, vo.at);
        const gain = c.createGain();
        gain.gain.value = 0;
        src.connect(gain).connect(vo.bus);
        // Loops hold different numbers of cycles; what must match is the angle within one.
        const cycles = Math.round((l.len * l.rpm) / 120);
        const turn = (((vo.phase % cycles) + cycles) % cycles) / cycles;
        src.start(vo.at, l.start + turn * l.len);
        vo.slots.set(id, { src, gain, rpm: l.rpm, idle: 0 });
      }
    const end = t + AHEAD;
    if (end > vo.at + 0.001) {
      for (const s of vo.slots.values()) s.src.playbackRate.linearRampToValueAtTime(revs / s.rpm, end);
      // The browser samples the ramp at the start of each block of 128, hence the half-block term.
      vo.phase += (((vo.revs + revs) / 2) * (end - vo.at) - ((revs - vo.revs) / 2) * quantum) / 120;
      vo.at = end;
      vo.revs = revs;
    }
    const blend = 0.72; // between linear (loops in step) and equal power (their noise is not)
    for (const [id, s] of vo.slots) {
      const k = id >> 1,
        on = id & 1;
      const a = k === i ? 1 - f : k === i + 1 ? f : 0;
      const w = a ** blend * (on ? load : 1 - load) ** blend;
      s.gain.gain.setTargetAtTime(w, t, 0.018);
      if (a > 0) s.idle = 0;
      else if (!s.idle) s.idle = t;
      else if (t - s.idle > 0.2) {
        s.src.stop();
        s.gain.disconnect();
        vo.slots.delete(id);
      }
    }
  }

  // ------------------------------------------------------------------ the player's car

  private cabin(i: number, e: Ear, t: number, seats: number): void {
    const c = this.ctx!;
    let C = this.cabins[i];
    if (!C) {
      const tone = c.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 16000;
      tone.Q.value = 0.3;
      tone.connect(this.fx);
      const whine = c.createOscillator();
      whine.type = 'triangle';
      const whineG = c.createGain();
      whineG.gain.value = 0;
      whine.connect(whineG).connect(this.fx);
      whine.start();
      const L = (n: string, out: AudioNode = tone) => this.loop(n, out);
      C = this.cabins[i] = {
        tone,
        loops: {
          squeal1: L('squeal1'),
          squeal2: L('squeal2'),
          squeal3: L('squeal3'),
          gravel: L('gravel'),
          dirt: L('dirt'),
          slide: L('slide'),
          scrape: L('scrape'),
          // Rolling and wind go to their own volume control.
          road: L('road', this.air),
          wind: L('wind', this.air),
        },
        whine,
        whineG,
        loads: [],
        thump: 0,
      };
    }
    const v = e.v;
    const k = seats > 1 ? 0.7 : 1;
    const S = C.loops;
    const sp = v.speed;
    const rest = (v.totalMass * 9.81) / 4;
    let sing = 0,
      slide = 0,
      howl = 0,
      gravel = 0,
      soft = 0,
      spray = 0,
      paved = 0,
      heavy = 0;
    v.wheels.forEach((w, j) => {
      const was = C.loads[j] ?? w.load;
      C.loads[j] = w.load;
      if (!w.contact) return;
      const press = clamp(w.load / rest, 0, 1.8);
      // Suspension taking a hit.
      const jolt = (w.load - was) / rest;
      if (jolt > 0.9 && t > C.thump) {
        C.thump = t + 0.12;
        this.shot(w.load > rest * 3.4 ? 'stop' : 'thump', clamp((jolt - 0.6) * 0.3, 0, 0.7) * k, { rate: 0.9 + Math.random() * 0.25 });
      }
      if (w.surf === 4 || w.surf === 6) {
        paved++;
        const go = press ** 0.7 * ramp(w.slipSpeed, 0.6, 2.4);
        sing += ramp(w.slip, 0.72, 1.05) * (1 - ramp(w.slip, 1.35, 2.1)) * go;
        slide += ramp(w.slip, 1.1, 1.7) * go * (1 - 0.6 * ramp(w.slipSpeed, 9, 16));
        howl += ramp(w.slip, 1.6, 2.6) * go * ramp(w.slipSpeed, 5, 13);
        heavy = Math.max(heavy, press);
      } else {
        const roll = ramp(sp, 0.5, 22) * 0.25;
        if (w.surf === 5 || w.surf === 1 || w.surf === 2) gravel += roll;
        else soft += roll;
        spray += ramp(w.slipSpeed, 1, 9) * (w.surf === 0 || w.surf === 7 ? 0.14 : 0.25);
      }
    });
    C.tone.frequency.setTargetAtTime(e.inside ? 1900 : 15000, t, 0.08);
    const sq = (x: number): number => clamp(x / 1.7) ** 0.75;
    // A loaded tire sings lower; a fast slide drags the note down with it.
    const note = 1.06 - 0.09 * clamp(heavy - 0.8, 0, 1) - 0.05 * ramp(sp, 15, 50);
    this.set(S.squeal1, sq(sing) * 0.42 * k, note, t);
    this.set(S.squeal2, sq(slide) * 0.6 * k, note, t);
    this.set(S.squeal3, sq(howl) * 0.62 * k, note, t);
    this.set(S.gravel, gravel * 1.0 * k, 0.72 + sp / 45, t, 0.08);
    this.set(S.dirt, soft * 1.1 * k, 0.7 + sp / 50, t, 0.08);
    this.set(S.slide, clamp(spray) * 0.75 * k, 0.8 + sp / 90, t, 0.06);
    this.set(S.road, (paved / 4) * ramp(sp, 1, 48) ** 1.15 * (e.inside ? 1.15 : 0.9) * k, 0.72 + sp / 75, t, 0.1);
    this.set(S.wind, ramp(sp, 8, 80) ** 1.8 * (e.inside ? 0.8 : 1.05) * k, 0.8 + sp / 110, t, 0.15);
    this.set(S.scrape, clamp(v.scrape * 0.07) ** 0.8 * ramp(sp, 0.3, 4) * k, 0.85 + clamp(sp / 60, 0, 0.35), t, 0.04);
    // Straight-cut reverse gear.
    const shaft = (Math.abs(v.fwdSpeed) / v.spec.wheelR / (2 * Math.PI)) * v.spec.final;
    C.whine.frequency.setTargetAtTime(40 + shaft * 41, t, 0.03);
    C.whineG.gain.setTargetAtTime((v.gear === -1 ? 0.035 : 0.003) * ramp(Math.abs(v.fwdSpeed), 0.5, 5) * k, t, 0.05);
  }

  /** Bodywork: small knocks at once, and a bigger sound on top as the energy of the crash piles up. */
  private impact(v: Vehicle, gain: number, pan: number, dist: number, t: number): void {
    let h = this.hits.get(v);
    if (!h) this.hits.set(v, (h = { sum: 0, at: t, level: 0 }));
    h.sum = h.sum * Math.exp(-(t - h.at) / 0.28) + v.crashEnergy;
    h.at = t;
    if (h.sum < 250) h.level = 0;
    const E = h.sum;
    const level = E > 60000 ? 3 : E > 7000 ? 2 : E > 600 ? 1 : 0;
    if (level <= h.level) return;
    h.level = level;
    const name = ['', 'light', 'mid', 'heavy'][level]!;
    const [a, b] = [
      [0, 1],
      [600, 7000],
      [7000, 60000],
      [60000, 330000],
    ][level] as [number, number];
    const size = clamp(Math.log(E / a) / Math.log(b / a));
    this.shot(name, (0.45 + 0.55 * size) * [0, 0.8, 1.35, 2][level]! * gain, {
      pan,
      rate: 1.08 - 0.14 * size,
      room: 0.12 + 0.1 * level,
      dull: dist > 25 ? 16000 / (1 + dist / 25) : 0,
    });
  }

  // ------------------------------------------------------------------ single events

  /** A cone, post or board sent flying. */
  knock(k: number, wood = false): void {
    if (k >= 0.03) this.shot(wood ? 'board' : 'cone', 0.25 + 0.6 * k, { rate: 0.85 + Math.random() * 0.35, room: 0.08 });
  }

  glass(k: number): void {
    if (k >= 0.05) this.shot('glass', 0.55 * k, { rate: 0.9 + Math.random() * 0.25, room: 0.1 });
  }

  /** Start lights, checkpoints, finish. */
  beep(freq: number, dur = 0.16, vol = 0.18): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.setValueAtTime(vol, t + dur);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur + 0.12);
    o.connect(g).connect(this.fx);
    o.start(t);
    o.stop(t + dur + 0.15);
  }

  horn(on: boolean, mass = 1500): void {
    if (!this.ctx || !this.foley) return;
    const t = this.ctx.currentTime;
    if (on && !this.hornLoop) {
      this.hornLoop = this.loop('horn', this.fx);
      this.hornLoop.src.playbackRate.value = clamp(1.12 - (mass - 1200) / 5000, 0.78, 1.12);
      this.hornLoop.g.gain.setTargetAtTime(0.75, t, 0.012);
    } else if (!on && this.hornLoop) {
      this.hornLoop.g.gain.setTargetAtTime(0, t, 0.02);
      this.hornLoop.src.stop(t + 0.2);
      this.hornLoop = null;
    }
  }
}
