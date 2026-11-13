/**
 * Body sounds from real recordings (CC0, see /assets/bloodwork/sfx/CREDITS.md, cut by tools/bw-sfx/build.py):
 * voices (screams, grunts, groans, sobbing, gasps, breaths, coughing, choking, dying), flesh, bone, blood.
 * Every category is one AAC sprite; a take is a slice of it. People have a voice of their own (a favourite
 * actor per category and a pitch), never talk over themselves, and are heard through the room: distance
 * rolls off the highs and brings up the reverb.
 */
export type VoiceKind = 'scream' | 'groan' | 'cry' | 'snarl' | 'gasp' | 'sob' | 'shout' | 'sigh' | 'whimper' | 'cough' | 'choke' | 'death' | 'breath' | 'grunt';

const BASE = '/assets/bloodwork/sfx/';
type Take = [start: number, dur: number, src: number, hz: number];

interface Person {
  seed: number;
  /** Playback rate (pitch) of this person's voice. */
  rate: number;
  female: boolean;
  /** Current vocalisation (not breaths): cut off by the next one. */
  cur: { g: GainNode; end: number; pri: number } | null;
  home: Map<string, number>;
  last: Map<string, number>;
}

/** How loud / how urgent each kind of vocalisation is (a higher priority cuts a lower one off). */
const PRI: Record<VoiceKind, number> = { death: 6, scream: 5, choke: 4, cough: 4, shout: 4, cry: 3, grunt: 3, snarl: 3, groan: 2, sob: 2, gasp: 2, whimper: 1, sigh: 1, breath: 0 };

export class GoreAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private wet: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private banks = new Map<string, { buf: AudioBuffer; takes: Take[] }>();
  private people = new WeakMap<object, Person>();
  private anon: Person = { seed: 1, rate: 1, female: false, cur: null, home: new Map(), last: new Map() };
  private live = 0;
  private lastAt = new Map<string, number>();
  private room: GainNode | null = null;
  volume = 0.8;
  /** Room reverb amount (0 outdoors … 1 a tiled hall). */
  reverb = 0.7;
  ready = false;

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
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    this.master.connect(comp).connect(c.destination);
    const len = c.sampleRate * 2;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // The room: early slap + a diffuse tail, built rather than recorded.
    const irLen = Math.floor(c.sampleRate * 1.5);
    const ir = c.createBuffer(2, irLen, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const x = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < irLen; i++) {
        const t = i / c.sampleRate;
        const env = Math.exp(-t / 0.33) * (t < 0.012 ? t / 0.012 : 1);
        // The tail darkens as it decays.
        const k = 0.55 - 0.4 * Math.min(1, t / 0.8);
        lp += ((Math.random() * 2 - 1) - lp) * k;
        x[i] = lp * env;
      }
      for (const [tt, a] of [[0.011, 0.5], [0.019, -0.35], [0.031, 0.28], [0.047, -0.2]] as const) x[Math.floor((tt + ch * 0.0017) * c.sampleRate)]! += a;
    }
    const conv = c.createConvolver();
    conv.buffer = ir;
    this.wet = c.createGain();
    this.wet.gain.value = 0.55;
    this.wet.connect(conv).connect(this.master);
    void this.load();
  }

  private async load(): Promise<void> {
    const c = this.ctx!;
    try {
      const man = (await (await fetch(BASE + 'sfx.json')).json()) as Record<string, Take[]>;
      await Promise.all(
        Object.entries(man).map(async ([cat, takes]) => {
          try {
            const ab = await (await fetch(`${BASE}${cat}.m4a`)).arrayBuffer();
            const buf = await c.decodeAudioData(ab);
            this.banks.set(cat, { buf, takes });
          } catch {
            /* that category falls back to the synth */
          }
        }),
      );
      this.ready = true;
    } catch {
      /* no samples: synth only */
    }
  }

  /** Register someone's voice. `pitch` < 1 deeper, > 1 higher (kept small: it's the same throat). */
  person(who: object, female: boolean, pitch = 1): void {
    this.people.set(who, { seed: (Math.random() * 1e9) | 0, rate: pitch, female, cur: null, home: new Map(), last: new Map() });
  }

  /** A quiet room tone, so silence isn't digital silence. */
  ambience(on: boolean): void {
    const c = this.ctx;
    if (!c || !this.master) return;
    if (!on) {
      this.room?.gain.setTargetAtTime(0, c.currentTime, 0.3);
      return;
    }
    if (!this.room) {
      const g = (this.room = c.createGain());
      g.gain.value = 0;
      const s = c.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 240;
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 45;
      s.connect(lp).connect(hp).connect(g).connect(this.master);
      s.start();
      // Mains hum from the lights.
      for (const [f, a] of [[100, 0.012], [200, 0.004]] as const) {
        const o = c.createOscillator();
        o.frequency.value = f;
        const og = c.createGain();
        og.gain.value = a;
        o.connect(og).connect(g);
        o.start();
      }
    }
    this.room.gain.setTargetAtTime(0.05 * this.reverb + 0.012, c.currentTime, 0.8);
  }

  // ───────────── plumbing ─────────────

  private att(dist: number): number {
    return 1 / (1 + dist * 0.16 + dist * dist * 0.006);
  }

  /** An output placed in the room: gain, pan, distance low-pass, reverb send. */
  private out(vol: number, dist: number, pan = 0, dry = 1): GainNode | null {
    const c = this.ctx;
    if (!c || !this.master || !this.wet) return null;
    const g = c.createGain();
    g.gain.value = vol * this.att(dist) * dry;
    const p = c.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan * Math.min(1, 0.35 + dist * 0.2)));
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.max(1400, 17000 / (1 + dist * 0.11));
    g.connect(lp).connect(p).connect(this.master);
    if (this.reverb > 0.01) {
      // The reverberant field falls off much more slowly than the direct sound.
      const s = c.createGain();
      s.gain.value = (this.reverb * 0.4 * this.att(dist * 0.3)) / this.att(dist);
      lp.connect(s).connect(this.wet);
    }
    return g;
  }

  private pick(cat: string, who: Person | null, want?: (t: Take) => number): { buf: AudioBuffer; t: Take } | null {
    const b = this.banks.get(cat);
    if (!b || !b.takes.length) return null;
    const n = b.takes.length;
    let best = -1,
      bestS = -1e9;
    const last = who?.last.get(cat) ?? -1;
    let home = who?.home.get(cat);
    if (who && home === undefined) {
      home = b.takes[who.seed % n]![2];
      who.home.set(cat, home);
    }
    for (let i = 0; i < n; i++) {
      const t = b.takes[i]!;
      let s = Math.random();
      if (i === last) s -= 2;
      if (home !== undefined && t[2] === home) s += 0.55;
      if (want) s += want(t);
      if (s > bestS) (bestS = s), (best = i);
    }
    who?.last.set(cat, best);
    return { buf: b.buf, t: b.takes[best]! };
  }

  /** Play a slice. Returns its length in seconds (0 if nothing played). */
  private play(dest: AudioNode, s: { buf: AudioBuffer; t: Take }, rate = 1, delay = 0, maxDur = 99, fadeOut = 0.05): number {
    const c = this.ctx!;
    if (this.live > 56) return 0;
    const src = c.createBufferSource();
    src.buffer = s.buf;
    src.playbackRate.value = rate;
    const t0 = c.currentTime + delay;
    const dur = Math.min(s.t[1], maxDur * rate);
    if (dur < s.t[1] - 0.01) {
      const g = c.createGain();
      g.gain.setValueAtTime(1, t0 + (dur - fadeOut) / rate);
      g.gain.linearRampToValueAtTime(0, t0 + dur / rate);
      src.connect(g).connect(dest);
    } else src.connect(dest);
    src.start(t0, s.t[0], dur);
    this.live++;
    src.onended = () => this.live--;
    return dur / rate;
  }

  private sfx(cat: string, vol: number, dist: number, pan: number, rate = 1, delay = 0, want?: (t: Take) => number, maxDur = 99): boolean {
    const s = this.pick(cat, null, want);
    if (!s) return false;
    const o = this.out(vol, dist, pan);
    if (!o) return false;
    this.play(o, s, rate * (0.94 + Math.random() * 0.12), delay, maxDur);
    return true;
  }

  /** At most one of `key` every `gap` seconds. */
  private limit(key: string, gap: number): boolean {
    const c = this.ctx;
    if (!c) return false;
    const t = c.currentTime;
    if (t - (this.lastAt.get(key) ?? -9) < gap) return false;
    this.lastAt.set(key, t);
    return true;
  }

  private burst(dest: AudioNode, dur: number, f: number, q: number, type: BiquadFilterType, vol: number, delay = 0, sweep = 1): void {
    const c = this.ctx!;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const fl = c.createBiquadFilter();
    fl.type = type;
    fl.frequency.value = f;
    fl.Q.value = q;
    const t = c.currentTime + delay;
    if (sweep !== 1) fl.frequency.exponentialRampToValueAtTime(Math.max(30, f * sweep), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl).connect(g).connect(dest);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
  }
  private tone(dest: AudioNode, f: number, dur: number, type: OscillatorType, vol: number, slide = 1, delay = 0): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    const t = c.currentTime + delay;
    o.frequency.setValueAtTime(f, t);
    if (slide !== 1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  // ───────────── flesh, bone, blood ─────────────

  /** Bullet into flesh: a wet slap with weight behind it, and a crack when it hits bone. */
  flesh(energy: number, bone: boolean, dist: number, pan: number): void {
    const k = Math.min(1, energy / 2500);
    const got = this.sfx('hit', 0.75 + k * 0.45, dist, pan, 1.08 - k * 0.2);
    this.sfx('squish', 0.35 + k * 0.4, dist, pan, 1, 0.03 + Math.random() * 0.04, undefined, 0.6);
    const o = this.out(1, dist, pan);
    if (o) {
      // The thump you feel more than hear.
      this.tone(o, 95 - k * 25, 0.11 + k * 0.06, 'sine', 0.45 + k * 0.4, 0.5);
      if (!got) {
        this.burst(o, 0.09 + k * 0.08, 900 - k * 300, 1.2, 'lowpass', 0.6 + k * 0.4);
        this.burst(o, 0.12, 600, 4, 'bandpass', 0.25, 0.05, 0.5);
      }
    }
    if (bone) this.crack(dist, pan, 0.75);
  }
  crack(dist: number, pan: number, vol = 1): void {
    if (this.sfx('bone', 0.8 * vol, dist, pan, 1, 0.01, (t) => (t[1] < 0.5 ? 0.4 : 0))) return;
    const o = this.out(vol, dist, pan);
    if (!o) return;
    this.burst(o, 0.035, 3200, 2.5, 'bandpass', 0.9);
    this.burst(o, 0.06, 1500, 1.5, 'bandpass', 0.6, 0.012);
  }
  /** Body hitting something. */
  thud(dv: number, dist: number, pan: number): void {
    const k = Math.min(1.25, dv / 9);
    const o = this.out(k, dist, pan);
    if (!o) return;
    this.tone(o, 78, 0.16, 'sine', 0.55, 0.45);
    if (!this.sfx('fall', 0.85 * k, dist, pan, 1.12 - 0.2 * Math.min(1, dv / 12), 0, undefined, 1.2)) this.burst(o, 0.12, 380, 0.8, 'lowpass', 0.8);
  }
  splat(dist: number, pan: number, vol = 0.5): void {
    if (this.sfx(Math.random() < 0.5 ? 'splat' : 'squish', vol * 1.2, dist, pan, 1, 0, undefined, 0.8)) return;
    const o = this.out(vol, dist, pan);
    if (o) this.burst(o, 0.08, 1100, 2, 'bandpass', 0.6, 0, 0.4);
  }
  /** Limb torn off. */
  rip(dist: number, pan: number): void {
    const got = this.sfx('rip', 1, dist, pan, 1, 0, undefined, 1.6);
    this.crack(dist, pan, 1);
    this.sfx('squish', 0.7, dist, pan, 0.9, 0.12, undefined, 0.9);
    this.sfx('splat', 0.6, dist, pan, 1, 0.3);
    if (!got) {
      const o = this.out(1, dist, pan);
      if (o) this.burst(o, 0.35, 700, 1, 'lowpass', 0.9, 0, 0.3);
    }
  }
  /** A blade going in. */
  stab(dist: number, pan: number): void {
    if (!this.sfx('stab', 0.9, dist, pan)) this.splat(dist, pan, 0.7);
    this.sfx('squish', 0.4, dist, pan, 1.1, 0.05, undefined, 0.5);
  }
  /** An arterial spurt leaving the wound. */
  squirt(dist: number, pan: number, vol = 0.5): void {
    if (!this.limit('squirt', 0.16)) return;
    this.sfx('squirt', vol, dist, pan, 0.9 + Math.random() * 0.3, 0, undefined, 0.7);
  }
  /** Drops landing: `vol` ~ how much. Rate limited, so call it for every landing. */
  drip(dist: number, pan: number, vol = 0.3): void {
    if (dist > 14 || !this.limit('drip', 0.045)) return;
    if (vol > 0.55 && this.limit('dripBig', 0.12)) this.sfx('splat', vol * 0.5, dist, pan, 1.15 + Math.random() * 0.3, 0, undefined, 0.45);
    else this.sfx('drip', vol * 0.9, dist, pan, 0.75 + Math.random() * 0.5);
  }
  /** Blood pouring onto the floor (a gush from a big wound). */
  pour(dist: number, pan: number, vol = 0.5): void {
    if (!this.limit('pour', 2.2)) return;
    this.sfx('pour', vol, dist, pan, 0.85, 0, undefined, 2.6);
  }
  /** A bare foot on the floor. */
  step(dist: number, pan: number, vol = 0.4, wet = false): void {
    if (dist > 22) return;
    this.sfx('step', vol, dist, pan, 0.95 + Math.random() * 0.15);
    if (wet) this.sfx('squish', vol * 0.5, dist, pan, 1.4, 0.01, undefined, 0.25);
  }
  surface(prop: boolean, dist: number, pan: number): void {
    const o = this.out(0.5, dist, pan);
    if (!o) return;
    if (prop) this.burst(o, 0.08, 700, 2, 'bandpass', 0.7);
    else {
      this.burst(o, 0.05, 3000, 1.2, 'highpass', 0.6);
      this.tone(o, 1800 + Math.random() * 1500, 0.08, 'triangle', 0.08, 0.5);
    }
  }
  /** Blood in the airway: a wet, bubbling cough. */
  gurgle(dist: number, pan: number, who?: object): void {
    this.sfx('gurgle', 0.45, dist, pan, 1.15, 0.05, (t) => (t[1] < 1.6 ? 0.5 : 0), 1.4);
    this.voice(Math.random() < 0.5 ? 'cough' : 'choke', 0.6, dist, pan, 1, who);
  }
  heartbeat(vol: number): void {
    const c = this.ctx;
    if (!c || !this.master) return;
    const g = c.createGain();
    g.gain.value = vol;
    g.connect(this.master);
    this.tone(g, 55, 0.12, 'sine', 0.9, 0.6);
    this.tone(g, 50, 0.1, 'sine', 0.6, 0.6, 0.16);
  }
  syringe(): void {
    const o = this.out(0.5, 0, 0);
    if (!o) return;
    this.burst(o, 0.25, 5000, 2, 'bandpass', 0.15, 0, 0.6);
    this.tone(o, 880, 0.05, 'sine', 0.08, 1);
  }

  // ───────────── voices ─────────────

  /**
   * Someone makes a sound. `who` (anything registered with person()) gives them their own voice and stops
   * them talking over themselves; without it, `pitch` > 1.3 means a woman.
   * Returns how long it lasts (s), 0 if it was not played.
   */
  voice(kind: VoiceKind, intensity: number, dist: number, pan: number, pitch = 1, who?: object): number {
    const c = this.ctx;
    if (!c) return 0;
    let P = who ? this.people.get(who) : undefined;
    if (!P) {
      P = this.anon;
      P.female = pitch > 1.3;
      P.rate = P.female ? pitch / 1.45 : 0.94 + (pitch - 0.9) * 0.5;
      P.cur = null;
    }
    const pri = PRI[kind];
    const now = c.currentTime;
    if (P.cur && P.cur.end > now + 0.05) {
      // Mid-scream: only something more urgent interrupts (the breath just doesn't happen).
      if (pri < P.cur.pri || (pri === P.cur.pri && P.cur.end - now > 0.5)) return 0;
      P.cur.g.gain.cancelScheduledValues(now);
      P.cur.g.gain.setTargetAtTime(0, now, 0.03);
    }
    const sx = P.female ? 'f_' : 'm_';
    let cat: string;
    let rate = P.rate;
    let vol = 0.5 + intensity * 0.6;
    let maxDur = 99;
    let want: ((t: Take) => number) | undefined;
    switch (kind) {
      case 'scream':
        cat = 'scream';
        // The worse it is the longer and the higher.
        want = (t) => (intensity > 0.75 ? Math.min(0.5, t[1] * 0.2) : -Math.max(0, t[1] - 1.6) * 0.3);
        vol = 0.75 + intensity * 0.5;
        break;
      case 'shout':
        cat = Math.random() < 0.6 ? 'grunt' : 'scream';
        maxDur = 0.9;
        vol = 0.9;
        break;
      case 'cry':
      case 'grunt':
        cat = intensity > 0.45 && Math.random() < 0.5 ? 'groan' : 'grunt';
        maxDur = 1.6;
        break;
      case 'groan':
        cat = 'groan';
        vol = 0.4 + intensity * 0.6;
        break;
      case 'sob':
        cat = 'sob';
        vol = 0.45 + intensity * 0.5;
        break;
      case 'whimper':
        cat = Math.random() < 0.6 ? 'sob' : 'groan';
        maxDur = 1.3;
        vol = 0.3 + intensity * 0.3;
        rate *= 1.04;
        break;
      case 'gasp':
        cat = 'gasp';
        vol = 0.45 + intensity * 0.5;
        break;
      case 'sigh':
        cat = 'breath';
        want = (t) => t[1] * 0.5;
        vol = 0.3;
        rate *= 0.85;
        break;
      case 'breath':
        cat = 'breath';
        // Hard breathing uses the longer, rougher takes.
        want = (t) => (intensity > 0.6 ? t[1] * 0.4 : -t[1] * 0.4);
        vol = 0.1 + intensity * 0.45;
        maxDur = 1.1;
        break;
      case 'cough':
        cat = 'cough';
        maxDur = 1.5;
        vol = 0.6 + intensity * 0.4;
        break;
      case 'choke':
        cat = P.female ? 'f_cough' : 'm_choke';
        maxDur = 2.2;
        vol = 0.6 + intensity * 0.4;
        break;
      case 'death':
        cat = P.female && Math.random() < 0.5 ? 'f_groan' : 'death';
        want = (t) => Math.min(0.6, t[1] * 0.2);
        vol = 0.5 + intensity * 0.4;
        rate *= 0.94;
        break;
      case 'snarl':
        cat = Math.random() < 0.5 ? 'm_choke' : 'm_groan';
        rate = 0.68 + Math.random() * 0.1;
        maxDur = 1.6;
        vol = 0.8;
        break;
    }
    let s = this.pick(cat.includes('_') ? cat : sx + cat, P, want);
    // Thin banks: borrow the other sex's take and shift it.
    if (!s) {
      s = this.pick((P.female ? 'm_' : 'f_') + cat.replace(/^._/, ''), P, want);
      rate *= P.female ? 1.3 : 0.78;
    }
    if (!s) return 0;
    const o = this.out(vol, dist, pan);
    if (!o) return 0;
    const len = this.play(o, s, rate * (0.98 + Math.random() * 0.04), 0, maxDur, 0.12);
    if (len > 0 && kind !== 'breath') P.cur = { g: o, end: now + len, pri };
    return len;
  }

  /** Is this person in the middle of saying something (so a breath sound would be wrong)? */
  speaking(who: object): boolean {
    const P = this.people.get(who);
    return !!(P?.cur && this.ctx && P.cur.end > this.ctx.currentTime + 0.05);
  }

  /** Cut someone off (they died, lost their airway). */
  hush(who: object): void {
    const P = this.people.get(who);
    if (P?.cur && this.ctx) P.cur.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.06);
  }
}
