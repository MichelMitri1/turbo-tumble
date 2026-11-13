/**
 * Sound: recorded engine loops (CC BY-SA, assets/audio/engines) crossfaded and pitched with the
 * revs; synthesized tire squeal, wind, metal scrape and crash crunches from noise.
 */
import type { Vehicle } from './sim/vehicle';

const ENGINES: Record<string, [string, number][]> = {
  'svr-v8': [['italia-v8-3000', 3000], ['svr-v8-5550', 5550]],
  'lfa-v10': [['lfa-v10-1550', 1550], ['lfa-v10-4450', 4450]],
  'gt3-flat6': [['italia-v8-3000', 3000], ['gt3-flat6-3300', 3300]],
  'italia-v8': [['italia-v8-3000', 3000], ['italia-v8-4400', 4400]],
  'aventador-v12': [['aventador-v12-1700', 1700], ['aventador-v12-7550', 7550]],
};

interface Loop {
  src: AudioBufferSourceNode;
  gain: GainNode;
  base: number;
}

export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private buffers = new Map<string, AudioBuffer>();
  private loading = new Set<string>();
  private engine: Loop[] = [];
  private engineKey = '';
  private noise!: AudioBuffer;
  private squeal!: { g: GainNode; f: BiquadFilterNode };
  private wind!: { g: GainNode; f: BiquadFilterNode };
  private scrape!: { g: GainNode; f: BiquadFilterNode };
  private lastCrash = 0;
  volume = 0.8;

  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const c = (this.ctx = new AudioContext());
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    const comp = c.createDynamicsCompressor();
    this.master.connect(comp).connect(c.destination);
    const len = c.sampleRate * 2;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const loopNoise = (type: BiquadFilterType, freq: number, q: number) => {
      const s = c.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = c.createGain();
      g.gain.value = 0;
      s.connect(f).connect(g).connect(this.master);
      s.start();
      return { g, f };
    };
    this.squeal = loopNoise('bandpass', 1100, 6);
    this.wind = loopNoise('lowpass', 500, 0.5);
    this.scrape = loopNoise('highpass', 2400, 0.8);
  }

  private load(name: string): void {
    if (!this.ctx || this.buffers.has(name) || this.loading.has(name)) return;
    this.loading.add(name);
    void fetch(`/assets/audio/engines/${name}.wav`)
      .then((r) => r.arrayBuffer())
      .then((b) => this.ctx!.decodeAudioData(b))
      .then((buf) => this.buffers.set(name, buf))
      .catch(() => undefined);
  }

  update(v: Vehicle | null, camDist: number): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    if (!v) {
      for (const l of this.engine) l.gain.gain.setTargetAtTime(0, t, 0.1);
      return;
    }
    const key = v.spec.engine.sound;
    const set = ENGINES[key] ?? ENGINES['italia-v8']!;
    for (const [n] of set) this.load(n);
    if (this.engineKey !== key && set.every(([n]) => this.buffers.has(n))) {
      for (const l of this.engine) l.src.stop();
      this.engine = set.map(([n, base]) => {
        const src = c.createBufferSource();
        src.buffer = this.buffers.get(n)!;
        src.loop = true;
        const gain = c.createGain();
        gain.gain.value = 0;
        src.connect(gain).connect(this.master);
        src.start();
        return { src, gain, base };
      });
      this.engineKey = key;
    }
    const far = Math.max(0.25, 1 - camDist / 40);
    const rpm = Math.max(300, v.rpm) * v.spec.engine.pitch;
    const thr = v.engineOn ? Math.max(v.ctl.throttle, v.gear === -1 ? v.ctl.brake : 0) : 0;
    if (this.engine.length === 2) {
      const [lo, hi] = this.engine as [Loop, Loop];
      const x = Math.max(0, Math.min(1, (Math.log(rpm) - Math.log(lo.base)) / (Math.log(hi.base) - Math.log(lo.base))));
      const vol = v.engineOn ? (0.22 + 0.3 * thr) * far : 0;
      lo.gain.gain.setTargetAtTime(vol * Math.cos((x * Math.PI) / 2), t, 0.05);
      hi.gain.gain.setTargetAtTime(vol * Math.sin((x * Math.PI) / 2), t, 0.05);
      lo.src.playbackRate.setTargetAtTime(Math.max(0.3, Math.min(2.6, rpm / lo.base)), t, 0.03);
      hi.src.playbackRate.setTargetAtTime(Math.max(0.3, Math.min(2.6, rpm / hi.base)), t, 0.03);
    }
    // Tires.
    let slip = 0;
    for (const w of v.wheels) if (w.contact && (w.surf === 4 || w.surf === 6)) slip = Math.max(slip, Math.min(1, (w.slipSpeed - 2.5) / 8));
    this.squeal.g.gain.setTargetAtTime(Math.max(0, slip) * 0.32 * far, t, 0.05);
    this.squeal.f.frequency.setTargetAtTime(900 + slip * 500, t, 0.1);
    const sp = v.speed;
    this.wind.g.gain.setTargetAtTime(Math.min(0.25, (sp / 60) ** 2 * 0.3), t, 0.2);
    this.wind.f.frequency.setTargetAtTime(300 + sp * 12, t, 0.2);
    this.scrape.g.gain.setTargetAtTime(Math.min(0.35, v.scrape * 0.04) * far, t, 0.04);
    // Crash crunches.
    const e = v.crashEnergy;
    if (e > 1500 && t - this.lastCrash > 0.08) {
      this.lastCrash = t;
      this.crunch(Math.min(1, Math.log10(e / 1000) / 2.2) * far);
    }
  }

  /** A crash hit somewhere else (AI cars), scaled by distance. */
  remoteCrash(energy: number, dist: number): void {
    if (!this.ctx || energy < 3000) return;
    this.crunch(Math.min(1, Math.log10(energy / 1000) / 2.2) * Math.max(0, 1 - dist / 120) * 0.8);
  }

  private crunch(k: number): void {
    const c = this.ctx!;
    if (k <= 0.02) return;
    const t = c.currentTime;
    for (const [type, freq, dur, vol] of [
      ['lowpass', 260, 0.35, 1.0],
      ['bandpass', 1800, 0.18, 0.55],
      ['highpass', 4200, 0.12, 0.3],
    ] as [BiquadFilterType, number, number, number][]) {
      const s = c.createBufferSource();
      s.buffer = this.noise;
      s.playbackRate.value = 0.6 + Math.random() * 0.8;
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq * (0.7 + Math.random() * 0.6);
      f.Q.value = 1.2;
      const g = c.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol * k, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur * (0.6 + k));
      s.connect(f).connect(g).connect(this.master);
      s.start(t, Math.random());
      s.stop(t + dur * 2 + 0.1);
    }
    // Metal ring.
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.value = 180 + Math.random() * 260;
    const g = c.createGain();
    g.gain.setValueAtTime(0.12 * k, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.45);
  }

  horn(on: boolean): void {
    const c = this.ctx;
    if (!c) return;
    const self = this as unknown as { hornNodes?: OscillatorNode[] };
    if (on && !self.hornNodes) {
      const g = c.createGain();
      g.gain.value = 0.12;
      g.connect(this.master);
      self.hornNodes = [370, 466].map((f) => {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        const lp = c.createBiquadFilter();
        lp.frequency.value = 1800;
        o.connect(lp).connect(g);
        o.start();
        return o;
      });
    } else if (!on && self.hornNodes) {
      for (const o of self.hornNodes) o.stop();
      self.hornNodes = undefined;
    }
  }
}
