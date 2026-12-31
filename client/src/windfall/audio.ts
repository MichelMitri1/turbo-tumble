import { GUNS } from './sim/config';

/** Recorded banks (all CC0): takes cut from one file each. The first list is shared with Zero Hour, the second is Windfall's own (tools/wf-sfx.mjs). */
const SHARED = ['stepHard', 'stepSoft', 'stepGravel', 'stepMetal', 'stepWood', 'stepSnow', 'cloth', 'whoosh', 'fall', 'hitFlesh', 'hitDirt', 'blast', 'blastFar', 'glass', 'magout', 'magin', 'slide', 'ricochet'] as const;
const OWN = ['chop', 'stone', 'metal', 'smash', 'rubble', 'creak', 'latch', 'chime', 'ping', 'leaves', 'gull', 'sheep', 'hen', 'flag', 'birds', 'boughs', 'surf', 'steam', 'saw', 'open', 'shut'] as const;
const SOLO = ['hammer1', 'hammer2', 'hammer3', 'board1', 'board2', 'board3'] as const;
type Bank = (typeof SHARED)[number] | (typeof OWN)[number] | 'hammer' | 'board';
export type Bed = 'birds' | 'boughs' | 'surf' | 'steam' | 'flag';
export type Ground = 'soft' | 'gravel' | 'snow' | 'wood' | 'hard' | 'metal';
const STEP: Record<Ground, Bank> = { soft: 'stepSoft', gravel: 'stepGravel', snow: 'stepSnow', wood: 'stepWood', hard: 'stepHard', metal: 'stepMetal' };
export type Cue = 'beat' | 'help' | 'up' | 'swing' | 'chop' | 'brick' | 'metal' | 'build' | 'break' | 'hit' | 'head' | 'ward' | 'hurt' | 'pick' | 'latch' | 'rattle' | 'lid' | 'land' | 'fell' | 'drink' | 'boom' | 'horn' | 'win' | 'lose' | 'reload' | 'reloaded' | 'plan' | 'saw' | 'chalk' | 'toss' | 'open' | 'shut' | 'whistle' | 'puff' | 'gull' | 'sheep' | 'hen' | 'thud' | 'jump' | 'leaves'
  | 'honk' | 'click' | 'thorns' | 'gust' | 'spring' | 'slide' | 'kite' | 'magout' | 'magin' | 'rack' | 'pump' | 'draw' | 'case' | 'crash' | 'board' | 'dry' | 'knock' | 'whizz' | 'emote' | 'splash';
/** An engine to be heard: how far, where, how fast it goes, and whether it is being pushed. */
export interface Engine { id: number; kind: number; d: number; pan: number; v: number; push: number }

interface Take { b: AudioBuffer; at: number; len: number; /** Evens it out with the others in its bank. */ gain?: number }
/** Recordings differ far more in loudness than their peaks suggest, so match each take to the middle one of its bank. */
function level(l: Take[]): Take[] {
  const loud = l.map((t) => {
    const x = t.b.getChannelData(0), sr = t.b.sampleRate, n = Math.floor(sr * 0.05), a = Math.floor(t.at * sr), z = Math.min(x.length, a + Math.floor(t.len * sr));
    // The loudest fifth of a second, which is about how long the ear adds up for: a clink then counts for less than a ring.
    // Deep rumble counts for less and crispness for more, as they do to the ear.
    const e: number[] = [], kl = 1 - Math.exp(-2 * Math.PI * 90 / sr), kh = 1 - Math.exp(-2 * Math.PI * 1500 / sr);
    let deep = 0, dull = 0;
    for (let i = a; i < z; i += n) {
      let q = 0;
      for (let j = i; j < Math.min(z, i + n); j++) { const v = x[j]!; deep += (v - deep) * kl; dull += (v - dull) * kh; q += (v - deep + 0.58 * (v - dull)) ** 2; }
      e.push(q / n);
    }
    let best = 0;
    for (let i = 0; i < e.length; i++) best = Math.max(best, (e[i]! + (e[i + 1] ?? 0) + (e[i + 2] ?? 0) + (e[i + 3] ?? 0)) / 4);
    return Math.sqrt(best) || 1e-4;
  }), mid = [...loud].sort((a, b) => a - b)[l.length >> 1] ?? 1;
  l.forEach((t, i) => (t.gain = Math.max(0.3, Math.min(3.2, mid / loud[i]!))));
  return l;
}

/** Kinds of sound with a level of their own. Whatever is not named here belongs with steps and building. */
export type Group = 'guns' | 'steps' | 'motors' | 'nature' | 'cues';
const KIND: Partial<Record<Cue, Group>> = {
  boom: 'guns', reload: 'guns', reloaded: 'guns', magout: 'guns', magin: 'guns', rack: 'guns', pump: 'guns', case: 'guns', dry: 'guns', whizz: 'guns', toss: 'guns',
  honk: 'motors', crash: 'motors', whistle: 'nature', puff: 'nature', gull: 'nature', sheep: 'nature', hen: 'nature', leaves: 'nature', splash: 'nature',
  hit: 'cues', head: 'cues', ward: 'cues', hurt: 'cues', pick: 'cues', click: 'cues', plan: 'cues', knock: 'cues', beat: 'cues', up: 'cues', horn: 'cues', win: 'cues', lose: 'cues',
};

export class Sound {
  private levels: Record<Group, number> = { guns: 1, steps: 1, motors: 1, nature: 1, cues: 1 };
  private groups = {} as Record<Group, GainNode>;
  /** Which group whatever is being made right now goes to. */
  private to: Group = 'steps';
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private noise!: AudioBuffer;
  private wind!: GainNode;
  private shots = new Map<string, AudioBuffer>();
  private banks = new Map<string, Take[]>();
  private last = new Map<string, number>();
  private beds = new Map<Bed, GainNode>();
  private voices = 0;
  private loud = 1;
  private motors = new Map<number, { o: OscillatorNode; o2: OscillatorNode; lfo: OscillatorNode; g: GainNode; hum: GainNode; f: BiquadFilterNode; p: StereoPannerNode; all: AudioScheduledSourceNode[] }>();
  /** What has loaded, for the tests. */
  get ready(): string[] { return [...this.banks.keys()]; }
  unlock(): void {
    if (this.ctx) return void this.ctx.resume();
    const c = (this.ctx = new AudioContext());
    // A safety net for busy moments only. The stock settings squash everything, sharp clinks most of all.
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -9; comp.knee.value = 6; comp.ratio.value = 14; comp.attack.value = 0.001; comp.release.value = 0.12;
    this.out = c.createGain();
    this.out.gain.value = 0.68 * this.loud;
    this.out.connect(comp).connect(c.destination);
    for (const k of Object.keys(this.levels) as Group[]) { const g = (this.groups[k] = c.createGain()); g.gain.value = this.levels[k]; g.connect(this.out); }
    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const w = c.createBufferSource(), f = c.createBiquadFilter();
    w.buffer = this.noise; w.loop = true;
    f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.6;
    this.wind = c.createGain();
    this.wind.gain.value = 0;
    w.connect(f).connect(this.wind).connect(this.groups.nature);
    w.start();
    const grab = (url: string) => fetch(url).then((r) => r.arrayBuffer()).then((b) => c.decodeAudioData(b));
    for (const s of new Set(Object.values(GUNS).map((g) => g.sfx))) for (const t of ['near', 'far']) void grab(`/assets/fps/sfx/${s}-${t}.wav`).then((b) => this.shots.set(`${s}-${t}`, b)).catch(() => undefined);
    for (const [dir, names] of [['/assets/fps/foley/', SHARED], ['/assets/windfall/sfx/', OWN]] as const) void fetch(`${dir}foley.json`).then((r) => r.json() as Promise<Record<string, Array<[number, number]>>>).then((cuts) => { for (const n of names) void grab(`${dir}${n}.m4a`).then((b) => { this.banks.set(n, level((cuts[n] ?? []).map(([at, len]) => ({ b, at, len })))); if (this.beds.size < 5 && ['birds', 'boughs', 'surf', 'steam', 'flag'].includes(n)) this.lay(n as Bed, b); }).catch(() => undefined); }).catch(() => undefined);
    for (const n of SOLO) void grab(`/assets/fps/zsfx/${n}.m4a`).then((b) => { const k = n.slice(0, -1), l = this.banks.get(k) ?? []; l.push({ b, at: 0, len: b.duration }); this.banks.set(k, level(l)); }).catch(() => undefined);
  }
  setVolume(v: number): void { this.loud = v; if (this.ctx) this.out.gain.setTargetAtTime(0.68 * v, this.ctx.currentTime, 0.05); }
  /** Set outright: a glide is left half done on a group that has gone quiet, and the next shot would start loud. */
  setLevel(k: Group, v: number): void { this.levels[k] = v; if (this.ctx) this.groups[k].gain.value = v; }
  /** Something typical of each kind, to set its level by. */
  sample(k: string): void {
    if (k === 'guns' || k === 'volume') this.shot('drover', 6, 0);
    if (k === 'steps') { for (let i = 0; i < 3; i++) setTimeout(() => this.step('soft', 1), i * 260); }
    if (k === 'motors') this.play('honk', 4);
    if (k === 'nature') this.play('gull', 4);
    if (k === 'cues') this.play('head');
  }
  /** Steam engines: a chuff that quickens with the road, over a low hum. The three nearest are heard. */
  engines(list: Engine[]): void {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, near = list.filter((e) => e.d < 120).sort((a, b) => a.d - b.d).slice(0, 3);
    for (const [id, m] of this.motors) if (!near.some((e) => e.id === id)) { m.g.gain.setTargetAtTime(0, t, 0.12); for (const s of m.all) s.stop(t + 0.6); this.motors.delete(id); }
    for (const e of near) {
      let m = this.motors.get(e.id);
      if (!m) {
        const o = c.createOscillator(), o2 = c.createOscillator(), n = c.createBufferSource(), lfo = c.createOscillator(), f = c.createBiquadFilter(), lp = c.createBiquadFilter(), am = c.createGain(), deep = c.createGain(), hum = c.createGain(), g = c.createGain(), p = c.createStereoPanner();
        o.type = 'sawtooth'; o2.type = 'square'; n.buffer = this.noise; n.loop = true; lfo.type = 'sine';
        f.type = 'bandpass'; f.Q.value = 0.8; lp.type = 'lowpass'; lp.frequency.value = 320;
        am.gain.value = 0.5; deep.gain.value = 0.55; hum.gain.value = 0; g.gain.value = 0;
        lfo.connect(deep).connect(am.gain); n.connect(f).connect(am).connect(g); o.connect(lp); o2.connect(lp); lp.connect(hum).connect(g); g.connect(p).connect(this.groups.motors);
        for (const s of [o, o2, n, lfo]) s.start();
        this.motors.set(e.id, (m = { o, o2, lfo, g, hum, f, p, all: [o, o2, n, lfo] }));
      }
      const size = [1, 0.72, 1.45][e.kind] ?? 1, v = Math.min(1.3, e.v / 24);
      m.lfo.frequency.setTargetAtTime((3.2 + e.v * 0.62) * size, t, 0.08);
      m.o.frequency.setTargetAtTime((38 + v * 66) * size, t, 0.10); m.o2.frequency.setTargetAtTime((38 + v * 66) * size * 0.503, t, 0.10);
      m.f.frequency.setTargetAtTime((330 + v * 620 + e.push * 220) * Math.sqrt(size), t, 0.08);
      m.hum.gain.setTargetAtTime(0.30 + 0.35 * e.push, t, 0.1);
      m.g.gain.setTargetAtTime(((0.16 + v * 0.20 + e.push * 0.12) * 1.1) / (1 + e.d * 0.085), t, 0.1);
      m.p.pan.setTargetAtTime(Math.max(-1, Math.min(1, e.pan * Math.min(1, e.d / 5))), t, 0.05);
    }
  }
  private lay(k: Bed, b: AudioBuffer): void {
    const c = this.ctx!, s = c.createBufferSource(), g = c.createGain();
    s.buffer = b; s.loop = true; s.loopEnd = b.duration - 0.03;
    g.gain.value = 0;
    s.connect(g).connect(this.groups.nature);
    s.start(0, Math.random() * b.duration);
    this.beds.set(k, g);
  }
  setWind(v: number): void { if (this.ctx) this.wind.gain.setTargetAtTime(v, this.ctx.currentTime, 0.2); }
  /** Background beds: birdsong, trees, surf, steam and flapping cloth, each 0..1. */
  setBed(k: Bed, v: number): void { const g = this.beds.get(k); if (g) g.gain.setTargetAtTime(v, this.ctx!.currentTime, 0.7); }
  private bus(vol: number, pan: number): AudioNode {
    const c = this.ctx!, g = c.createGain(), p = c.createStereoPanner();
    g.gain.value = vol;
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p).connect(this.groups[this.to]);
    return g;
  }
  /** One take from a bank, never the same one twice running. False if it has not loaded. */
  private take(k: Bank, vol: number, pan = 0, rate = 1, low = 0, at = 0, spread = 0.07): boolean {
    const l = this.banks.get(k);
    if (!l?.length) return false;
    if (vol < 0.008 || this.voices > 30) return true;
    let i = Math.floor(Math.random() * l.length);
    if (l.length > 1 && i === this.last.get(k)) i = (i + 1) % l.length;
    this.last.set(k, i);
    const c = this.ctx!, t = l[i]!, s = c.createBufferSource();
    s.buffer = t.b;
    s.playbackRate.value = rate * (1 - spread + Math.random() * spread * 2);
    let end: AudioNode = this.bus(vol * (t.gain ?? 1), pan);
    if (low) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = low; f.connect(end); end = f; }
    s.connect(end);
    this.voices++;
    s.onended = () => this.voices--;
    s.start(c.currentTime + at, t.at, t.len);
    return true;
  }
  shot(gun: string, dist: number, pan: number): void {
    if (!this.ctx || dist > 260 || this.voices > 22) return;
    this.to = 'guns';
    const b = this.shots.get(`${GUNS[gun]!.sfx}-${dist > 25 ? 'far' : 'near'}`);
    if (!b) return;
    const s = this.ctx.createBufferSource();
    s.buffer = b;
    s.playbackRate.value = 0.97 + Math.random() * 0.06;
    s.connect(this.bus(dist < 2 ? 0.75 : 0.8 / (1 + dist * 0.045), pan * 0.8));
    this.voices++;
    s.onended = () => this.voices--;
    s.start();
  }
  private burst(freq: number, len: number, vol: number, pan: number, type: BiquadFilterType = 'bandpass'): void {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    f.type = type; f.frequency.value = freq; f.Q.value = 1.2;
    g.gain.setValueAtTime(1, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + len);
    s.connect(f).connect(g).connect(this.bus(vol, pan));
    s.start(0, Math.random() * 0.5, len);
  }
  private tone(f0: number, f1: number, len: number, vol: number, type: OscillatorType = 'sine', at = 0, pan = 0): void {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(1, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(this.bus(vol, pan));
    o.start(t);
    o.stop(t + len);
  }
  /** A footfall: what is underfoot, and how hard it lands. */
  step(on: Ground, force: number, dist = 0, pan = 0): void {
    if (!this.ctx || dist > 34) return;
    this.to = 'steps';
    const v = force / (1 + dist * 0.16);
    if (!this.take(STEP[on], 0.42 * v, pan, 1, dist > 12 ? 1800 : 0)) this.burst(330, 0.06, 0.32 * v, pan);
    if (Math.random() < 0.3) this.take('cloth', 0.09 * v, pan);
  }
  /** A clean strike on the seam: a bright knock that climbs with every one in a row. */
  seam(streak: number, dist = 0, pan = 0): void {
    if (!this.ctx || dist > 30) return;
    this.to = 'cues';
    const v = 1 / (1 + dist * 0.2), n = [0, 2, 4, 7, 9, 12, 14, 16][Math.min(7, streak - 1)]!, r = 2 ** (n / 12);
    this.take('ping', 0.26 * v, pan, 0.8 * r, 0, 0, 0);
    this.tone(392 * r, 390 * r, 0.24, 0.17 * v, 'triangle', 0, pan);
    this.tone(784 * r, 780 * r, 0.16, 0.07 * v, 'sine', 0.02, pan);
  }
  play(what: Cue, dist = 0, pan = 0): void {
    if (!this.ctx || dist > (what === 'whistle' ? 700 : what === 'puff' ? 160 : 90)) return;
    this.to = KIND[what] ?? 'steps';
    const v = 1 / (1 + dist * 0.09), low = dist > 30 ? 1400 : dist > 14 ? 3800 : 0;
    switch (what) {
      case 'swing': if (!this.take('whoosh', 0.5 * v, pan, 1.1)) this.burst(900, 0.14, 0.22 * v, pan); return;
      case 'chop': this.take('whoosh', 0.10 * v, pan, 1.2); if (!this.take('chop', 0.8 * v, pan, 0.95, low)) this.burst(1500, 0.07, 0.5 * v, pan); this.tone(150, 80, 0.09, 0.3 * v, 'triangle', 0, pan); return;
      case 'brick': this.take('whoosh', 0.10 * v, pan, 1.2); if (!this.take('stone', 1.45 * v, pan, 1, low)) this.burst(2600, 0.09, 0.7 * v, pan); this.take('hitDirt', 0.22 * v, pan, 1.1, low, 0.03); return;
      case 'metal': this.take('whoosh', 0.10 * v, pan, 1.2); if (!this.take('metal', 0.72 * v, pan, 1, low)) this.burst(3800, 0.05, 0.4 * v, pan); return;
      case 'build': this.take('board', 0.42 * v, pan, 1.12, low); if (!this.take('hammer', 0.42 * v, pan, 1.1, low, 0.07)) this.burst(1100, 0.08, 0.5 * v, pan); return;
      case 'break': if (!this.take('smash', 0.75 * v, pan, 0.95, low)) this.burst(620, 0.32, 0.9 * v, pan); this.take('rubble', 0.45 * v, pan, 1, low, 0.05); return;
      case 'fell': this.take('smash', 0.6 * v, pan, 0.7, low); this.take('leaves', 0.8 * v, pan, 0.85, low); this.take('fall', 0.5 * v, pan, 0.9, low, 0.25); return;
      case 'leaves': this.take('leaves', 0.3 * v, pan, 1.05, low); return;
      case 'hit': this.take('hitFlesh', 0.4, 0); return this.tone(760, 520, 0.07, 0.17, 'square');
      case 'head': this.take('hitFlesh', 0.5, 0, 1.2); this.tone(1240, 1180, 0.12, 0.3, 'triangle'); return this.tone(1860, 1800, 0.16, 0.18, 'triangle', 0.03);
      case 'ward': this.take('glass', 0.24, 0, 1.6); this.tone(1500, 700, 0.12, 0.38, 'sine'); return this.tone(2250, 1400, 0.09, 0.14, 'triangle', 0.02);
      case 'hurt': if (!this.take('hitFlesh', 0.8, 0, 0.8)) this.burst(240, 0.16, 0.8, 0); return this.burst(180, 0.16, 0.5, 0, 'lowpass');
      case 'pick': this.take('cloth', 0.32, 0, 1.15); this.tone(520, 540, 0.07, 0.15, 'triangle'); return this.tone(780, 800, 0.09, 0.15, 'triangle', 0.05);
      case 'latch': if (!this.take('latch', 0.8 * v, pan, 0.9)) this.burst(3000, 0.04, 0.5 * v, pan); this.take('metal', 0.12 * v, pan, 1.5); return;
      case 'rattle': for (let i = 0; i < 4; i++) this.take('chop', (0.10 + i * 0.05) * v, pan, 1.5 + i * 0.08, 0, i * 0.075); return this.tone(150, 330, 0.36, 0.14 * v, 'triangle', 0, pan);
      case 'lid':
        this.take('creak', 0.5 * v, pan, 1.25); this.take('chop', 0.55 * v, pan, 0.7, 0, 0.09); this.take('chime', 0.34 * v, pan, 1, 0, 0.02, 0);
        [294, 440, 554, 740, 880].forEach((f, i) => this.tone(f, f, 0.75 - i * 0.05, 0.11 * v, 'triangle', 0.02 + i * 0.055, pan));
        return;
      case 'land': this.take('board', 0.3 * v, pan, 1.9); return this.tone(620 + Math.random() * 260, 420, 0.07, 0.24 * v, 'sine', 0, pan);
      case 'drink': this.take('cloth', 0.2, 0); return this.tone(300, 620, 0.3, 0.24, 'sine');
      case 'boom': if (!this.take(dist > 22 ? 'blastFar' : 'blast', 1.0 * v, pan)) this.burst(300, 0.6, 1.3 * v, pan, 'lowpass'); return this.tone(110, 32, 0.6, 0.75 * v, 'sine', 0, pan);
      case 'reload': this.take('magout', 0.42, 0.1); return;
      case 'reloaded': this.take('magin', 0.45, 0.1); this.take('slide', 0.4, 0.1, 1, 0, 0.16); return;
      case 'saw': if (!this.take('saw', 0.5 * v, pan, 1.22, low)) this.burst(2400, 0.2, 0.3 * v, pan); this.take('saw', 0.55 * v, pan, 1.3, low, 0.24); this.take('board', 0.36 * v, pan, 0.95, low, 0.5); return;
      case 'open': if (!this.take('open', 0.5 * v, pan, 1.05, low)) this.burst(700, 0.16, 0.4 * v, pan); this.take('latch', 0.16 * v, pan, 1.1, low); return;
      case 'shut': if (!this.take('shut', 0.95 * v, pan, 1, low, 0.14)) this.burst(260, 0.12, 0.5 * v, pan, 'lowpass'); return;
      case 'chalk': this.burst(2900 + Math.random() * 600, 0.10, 0.5, 0); return this.burst(5200, 0.07, 0.3, 0);
      case 'toss': this.take('whoosh', 0.14 * v, pan, 1.2); this.take('cloth', 0.26 * v, pan, 1); return;
      case 'plan': this.take('cloth', 0.2, 0, 1.5); return this.tone(440, 460, 0.04, 0.08, 'triangle');
      case 'thud': if (!this.take('fall', 0.45 * v, pan)) this.burst(200, 0.12, 0.5 * v, pan); return;
      case 'jump': this.take('cloth', 0.24 * v, pan, 0.9); return;
      case 'whistle': { const f = 1 / (1 + dist * 0.010); for (const [q, a] of [[466, 0.10], [554, 0.10], [698, 0.07], [932, 0.03]] as const) { this.tone(q * 0.985, q, 0.45, a * f, 'triangle', 0, pan); this.tone(q * 0.985, q * 0.97, 1.5, a * f, 'triangle', 0.62, pan); } return; }
      case 'puff': { const f = 1 / (1 + dist * 0.05); this.burst(520 + Math.random() * 90, 0.2, 1.3 * f, pan); return this.burst(170, 0.16, 1.2 * f, pan, 'lowpass'); }
      case 'gull': this.take('gull', 0.2 / (1 + dist * 0.03), pan, 1, dist > 50 ? 3000 : 0); return;
      case 'sheep': this.take('sheep', 0.3 / (1 + dist * 0.06), pan, 1, low); return;
      case 'hen': this.take('hen', 0.24 / (1 + dist * 0.12), pan, 1.05); return;
      case 'honk': { const f = 1 / (1 + dist * 0.03); for (const [q, a] of [[311, 0.16], [392, 0.14], [622, 0.05]] as const) this.tone(q * 0.97, q, 0.42, a * f, 'sawtooth', 0, pan); return this.burst(1200, 0.3, 0.12 * f, pan); }
      case 'click': this.take('latch', 0.9 * v, pan, 1.5); return this.tone(1900, 1500, 0.04, 0.4 * v, 'square', 0, pan);
      case 'thorns': this.take('whoosh', 0.7 * v, pan, 1.5); this.take('metal', 0.6 * v, pan, 1.35, low); if (!this.take('smash', 0.4 * v, pan, 1.4, low)) this.burst(3000, 0.12, 0.8 * v, pan); return this.tone(240, 90, 0.16, 0.5 * v, 'sawtooth', 0, pan);
      case 'gust': { const f = 1 / (1 + dist * 0.05); this.burst(520, 0.9, 1.1 * f, pan); this.burst(1500, 0.5, 0.5 * f, pan); return this.tone(130, 520, 0.6, 0.22 * f, 'sine', 0, pan); }
      case 'spring': this.take('board', 0.55 * v, pan, 0.8, low); this.tone(170, 520, 0.16, 0.4 * v, 'triangle', 0, pan); return this.tone(440, 190, 0.34, 0.22 * v, 'triangle', 0.12, pan);
      case 'slide': this.take('hitDirt', 0.3 * v, pan, 0.8, low); this.burst(700, 0.55, 0.38 * v, pan); return void this.take('cloth', 0.4 * v, pan, 0.8);
      case 'kite': this.take('whoosh', 0.8 * v, pan, 0.8); this.take('cloth', 0.9 * v, pan, 0.7); return this.burst(300, 0.24, 0.9 * v, pan, 'lowpass');
      case 'magout': this.take('magout', 0.44 * v, pan); return;
      case 'magin': this.take('magin', 0.48 * v, pan); return;
      case 'rack': this.take('slide', 0.46 * v, pan); return;
      case 'pump': this.take('slide', 0.5 * v, pan, 0.82); this.take('magin', 0.24 * v, pan, 1.3, 0, 0.17); return;
      case 'draw': this.take('cloth', 0.26 * v, pan, 1.2); this.take('latch', 0.10 * v, pan, 1.5, 0, 0.12); return;
      case 'case': return this.tone(3900 + Math.random() * 1500, 3400, 0.05, 0.07 * v, 'triangle', 0, pan);
      case 'crash': this.take('metal', 0.9 * v, pan, 0.72, low); if (!this.take('smash', 0.8 * v, pan, 0.8, low)) this.burst(420, 0.3, 1 * v, pan); this.take('glass', 0.2 * v, pan, 1, low, 0.04); return this.tone(90, 45, 0.2, 0.6 * v, 'sine', 0, pan);
      case 'board': this.take('board', 0.45 * v, pan, 0.9, low); this.take('creak', 0.3 * v, pan, 1.5, low, 0.06); return void this.take('shut', 0.4 * v, pan, 1.25, low, 0.2);
      case 'dry': this.take('latch', 0.34, 0, 1.9); return this.tone(900, 700, 0.03, 0.14, 'square');
      case 'knock': this.tone(523, 520, 0.16, 0.26, 'triangle'); this.tone(784, 780, 0.22, 0.26, 'triangle', 0.07); return this.tone(1046, 1040, 0.30, 0.20, 'triangle', 0.14);
      case 'whizz': this.burst(2600 + Math.random() * 1400, 0.10, 0.5, pan); return this.tone(1500, 620, 0.12, 0.05, 'sawtooth', 0, pan);
      case 'emote': this.take('cloth', 0.3 * v, pan, 1.1); return;
      case 'beat': this.tone(66, 42, 0.13, 0.55, 'sine'); return this.tone(58, 38, 0.16, 0.42, 'sine', 0.19);
      case 'help': this.take('cloth', 0.5 * v, pan, 0.9); return void this.take('latch', 0.2 * v, pan, 0.8, low, 0.12);
      case 'up': this.take('cloth', 0.5 * v, pan, 1.1); [392, 494, 587, 784].forEach((f, i) => this.tone(f, f, 0.34, 0.15 * v, 'triangle', i * 0.075, pan)); return;
      case 'splash': this.burst(900, 0.28, 0.4 * v, pan); return this.burst(300, 0.2, 0.3 * v, pan, 'lowpass');
      case 'horn': this.tone(146, 146, 1.1, 0.22, 'sawtooth'); return this.tone(110, 110, 1.3, 0.24, 'sawtooth', 0.35);
      case 'win': [294, 370, 440, 587, 740].forEach((f, i) => this.tone(f, f, 0.6, 0.25, 'triangle', i * 0.13)); return;
      case 'lose': [330, 277, 220].forEach((f, i) => this.tone(f, f, 0.5, 0.22, 'triangle', i * 0.18)); return;
    }
  }
}
