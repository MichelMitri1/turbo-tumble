/**
 * All sound is synthesised (noise bursts + a few oscillators), positioned relative to the
 * listener, with per-material dig/step voices and a sparse generative piano for ambience.
 */
type Env = { ctx: AudioContext; out: AudioNode; t: number; pitch: number };
type Voice = (e: Env) => void;

let noiseBuf: AudioBuffer | null = null;
function noise(e: Env, type: BiquadFilterType, freq: number, q: number, dur: number, gain: number, delay = 0, attack = 0.004, sweep = 0): void {
  const { ctx } = e, t = e.t + delay;
  if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true; src.loopStart = Math.random() * 0.5;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq * e.pitch, t); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(30, sweep * e.pitch), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(e.out); src.start(t, Math.random()); src.stop(t + dur + 0.02);
}
function tone(e: Env, type: OscillatorType, f0: number, f1: number, dur: number, gain: number, delay = 0, attack = 0.004): void {
  const { ctx } = e, t = e.t + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0 * e.pitch, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * e.pitch), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(e.out); o.start(t); o.stop(t + dur + 0.02);
}
/** Oscillator through a band-pass "mouth" for animal voices. */
function voice(e: Env, type: OscillatorType, f0: number, f1: number, dur: number, gain: number, formant: number, delay = 0, trem = 0): void {
  const { ctx } = e, t = e.t + delay, o = ctx.createOscillator(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0 * e.pitch, t); o.frequency.linearRampToValueAtTime(f1 * e.pitch, t + dur);
  bp.type = 'bandpass'; bp.frequency.value = formant * e.pitch; bp.Q.value = 2.2;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + Math.min(0.05, dur * 0.3)); g.gain.setValueAtTime(gain, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  if (trem) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = trem; lg.gain.value = gain * 0.6; l.connect(lg).connect(g.gain); l.start(t); l.stop(t + dur); }
  o.connect(bp).connect(g).connect(e.out); o.start(t); o.stop(t + dur + 0.02);
}

const DIG: Record<string, Voice> = {
  stone: (e) => { noise(e, 'bandpass', 950, 1.1, 0.1, 0.9); tone(e, 'sine', 210, 105, 0.05, 0.35); },
  wood: (e) => { noise(e, 'lowpass', 750, 0.7, 0.09, 0.8); tone(e, 'sine', 170, 92, 0.1, 0.5); },
  grass: (e) => { noise(e, 'bandpass', 2600, 0.6, 0.11, 0.42, 0, 0.012); noise(e, 'bandpass', 1500, 0.8, 0.09, 0.3, 0.04, 0.01); },
  gravel: (e) => { for (let i = 0; i < 4; i++) noise(e, 'bandpass', 500 + Math.random() * 1300, 1.4, 0.05, 0.55, i * 0.028); },
  sand: (e) => { noise(e, 'bandpass', 2300, 0.45, 0.16, 0.38, 0, 0.02); },
  glass: (e) => { tone(e, 'triangle', 1900, 1700, 0.05, 0.3); noise(e, 'highpass', 4200, 0.7, 0.05, 0.25); },
  cloth: (e) => { noise(e, 'lowpass', 520, 0.6, 0.11, 0.7, 0, 0.012); },
  snow: (e) => { noise(e, 'bandpass', 1250, 0.5, 0.15, 0.5, 0, 0.03); noise(e, 'bandpass', 3000, 0.9, 0.06, 0.2, 0.05); },
};
const SFX: Record<string, Voice> = {
  pop: (e) => tone(e, 'sine', 620, 1250, 0.07, 0.4),
  click: (e) => { tone(e, 'square', 1150, 900, 0.018, 0.16); noise(e, 'highpass', 2500, 0.7, 0.02, 0.2); },
  hurt: (e) => { tone(e, 'sawtooth', 300, 130, 0.2, 0.36); noise(e, 'lowpass', 600, 0.7, 0.12, 0.5); },
  fall: (e) => { noise(e, 'lowpass', 260, 0.7, 0.16, 1); tone(e, 'sine', 110, 50, 0.14, 0.6); },
  eat: (e) => { for (let i = 0; i < 2; i++) noise(e, 'bandpass', 1100 + Math.random() * 500, 1.6, 0.06, 0.5, i * 0.07); },
  burp: (e) => voice(e, 'sawtooth', 130, 62, 0.28, 0.5, 420),
  splash: (e) => { noise(e, 'bandpass', 1400, 0.6, 0.45, 0.55, 0, 0.02, 380); noise(e, 'highpass', 3500, 0.6, 0.2, 0.2, 0.03); },
  swim: (e) => noise(e, 'bandpass', 800, 0.7, 0.25, 0.25, 0, 0.05, 400),
  fizz: (e) => noise(e, 'highpass', 3000, 0.6, 0.5, 0.35, 0, 0.01),
  explode: (e) => { noise(e, 'lowpass', 900, 0.5, 1.4, 1.6, 0, 0.005, 50); tone(e, 'sine', 70, 28, 0.9, 1.1); noise(e, 'bandpass', 2400, 0.5, 0.25, 0.5); },
  fuse: (e) => noise(e, 'highpass', 2600, 0.8, 1.5, 0.32, 0, 0.25),
  door: (e) => { noise(e, 'lowpass', 600, 0.8, 0.07, 0.8); tone(e, 'sine', 150, 100, 0.07, 0.4); noise(e, 'lowpass', 900, 0.8, 0.05, 0.5, 0.09); },
  chest: (e) => { voice(e, 'sawtooth', 85, 150, 0.22, 0.3, 700); noise(e, 'lowpass', 500, 0.8, 0.08, 0.6, 0.18); },
  glass_break: (e) => { for (let i = 0; i < 7; i++) tone(e, 'triangle', 1800 + Math.random() * 3800, 1500 + Math.random() * 2000, 0.09 + Math.random() * 0.12, 0.2, Math.random() * 0.09); noise(e, 'highpass', 4500, 0.6, 0.2, 0.5); },
  tool_break: (e) => { noise(e, 'bandpass', 1800, 1.2, 0.12, 0.7); tone(e, 'square', 700, 220, 0.12, 0.2); },
  crit: (e) => { tone(e, 'square', 950, 1500, 0.05, 0.12); noise(e, 'highpass', 5000, 0.6, 0.08, 0.3); },
  swing: (e) => noise(e, 'bandpass', 900, 0.5, 0.14, 0.16, 0, 0.05, 2200),
  hit: (e) => { noise(e, 'lowpass', 900, 0.7, 0.09, 0.9); tone(e, 'sine', 170, 80, 0.07, 0.5); },
  ignite: (e) => { noise(e, 'bandpass', 3000, 0.9, 0.05, 0.5); noise(e, 'highpass', 2000, 0.6, 0.35, 0.25, 0.04, 0.05); },
  bucket: (e) => { noise(e, 'bandpass', 900, 0.8, 0.3, 0.5, 0, 0.03, 1600); tone(e, 'sine', 300, 520, 0.2, 0.15, 0.05); },
  pig: (e) => { voice(e, 'sawtooth', 190, 240, 0.12, 0.42, 950); voice(e, 'sawtooth', 230, 170, 0.16, 0.42, 850, 0.14); },
  cow: (e) => voice(e, 'sawtooth', 118, 96, 0.8, 0.45, 520, 0, 5),
  sheep: (e) => voice(e, 'sawtooth', 320, 290, 0.55, 0.4, 1250, 0, 24),
  chicken: (e) => { voice(e, 'square', 950, 620, 0.07, 0.22, 1900); voice(e, 'square', 880, 560, 0.09, 0.22, 1800, 0.12); },
  equip:(e)=>{noise(e,'highpass',1200,.7,.12,.25);tone(e,'triangle',350,220,.1,.12);},
  shield_block:(e)=>{noise(e,'bandpass',600,1.5,.18,.7);tone(e,'triangle',180,80,.13,.3);},
  arrow_shoot:(e)=>{noise(e,'highpass',1700,.6,.16,.4);tone(e,'sine',500,190,.08,.1);},
  arrow_hit:(e)=>{noise(e,'bandpass',1400,1.3,.08,.35);tone(e,'triangle',220,120,.06,.16);},
  skeleton:(e)=>{for(let i=0;i<3;i++)tone(e,'triangle',550-i*100,270,.05,.16,i*.065);},
  skeleton_hurt:(e)=>{noise(e,'bandpass',1700,2,.16,.5);tone(e,'triangle',650,260,.12,.2);},
  spider:(e)=>noise(e,'bandpass',2800,3,.35,.23,0,.02,1500),
  spider_hurt:(e)=>noise(e,'bandpass',3500,2,.2,.45,0,.01,1800),
  zombie: (e) => { voice(e, 'sawtooth', 74, 56, 0.9, 0.5, 420, 0, 7); noise(e, 'bandpass', 500, 2, 0.8, 0.14, 0, 0.2); },
  zombie_hurt: (e) => voice(e, 'sawtooth', 110, 70, 0.35, 0.55, 520),
  creeper_hurt: (e) => noise(e, 'bandpass', 1500, 2.5, 0.3, 0.6, 0, 0.02, 900),
  death: (e) => voice(e, 'sawtooth', 160, 60, 0.5, 0.5, 600),
  thunder: (e) => { noise(e, 'lowpass', 220, 0.5, 3.2, 1.6, 0, 0.05, 40); noise(e, 'lowpass', 700, 0.5, 0.5, 0.9, 0.02); },
};

export class Sound {
  ctx: AudioContext | null = null;
  private sfx: GainNode | null = null; private music: GainNode | null = null; private rainGain: GainNode | null = null;
  private lx = 0; private ly = 0; private lz = 0; private yaw = 0;
  private musicTimer = 12 + Math.random() * 20; volume = 0.8; musicVolume = 0.5;

  /** Must be called from a user gesture at least once. */
  unlock(): void {
    if (!this.ctx) {
      try { this.ctx = new AudioContext(); } catch { return; }
      const comp = this.ctx.createDynamicsCompressor(); comp.connect(this.ctx.destination);
      this.sfx = this.ctx.createGain(); this.sfx.connect(comp);
      this.music = this.ctx.createGain(); this.music.connect(comp);
      // A feedback delay gives the piano some room.
      const d = this.ctx.createDelay(1), fb = this.ctx.createGain(), lp = this.ctx.createBiquadFilter();
      d.delayTime.value = 0.37; fb.gain.value = 0.42; lp.type = 'lowpass'; lp.frequency.value = 1800;
      this.music.connect(d); d.connect(lp).connect(fb).connect(d); fb.connect(comp);
      this.setVolumes(this.volume, this.musicVolume);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }
  setVolumes(v: number, m: number): void { this.volume = v; this.musicVolume = m; if (this.sfx) this.sfx.gain.value = v * 0.55; if (this.music) this.music.gain.value = m * 0.22; }
  listener(x: number, y: number, z: number, yaw: number): void { this.lx = x; this.ly = y; this.lz = z; this.yaw = yaw; }

  private env(x?: number, y?: number, z?: number, vol = 1, pitch = 1): Env | null {
    const ctx = this.ctx;
    if (!ctx || !this.sfx || ctx.state !== 'running') return null;
    let gain = vol, pan = 0;
    if (x !== undefined && y !== undefined && z !== undefined) {
      const dx = x - this.lx, dy = y - this.ly, dz = z - this.lz, d = Math.hypot(dx, dy, dz);
      if (d > 24) return null;
      gain *= Math.max(0, 1 - d / 24) ** 1.6;
      if (d > 0.5) pan = Math.max(-1, Math.min(1, (dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw)) / d)) * 0.8;
    }
    const g = ctx.createGain(); g.gain.value = gain;
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    g.connect(p).connect(this.sfx);
    return { ctx, out: g, t: ctx.currentTime + 0.005, pitch };
  }
  play(name: string, x?: number, y?: number, z?: number, vol = 1, pitch = 1): void {
    const v = SFX[name]; if (!v) return;
    const e = this.env(x, y, z, vol, pitch * (0.94 + Math.random() * 0.12));
    if (e) v(e);
  }
  /** Material sound. `mode`: step (quiet), hit (mining tick), break / place (full). */
  block(kind: string, mode: 'step' | 'hit' | 'break' | 'place', x?: number, y?: number, z?: number): void {
    if (mode === 'break' && kind === 'glass') { this.play('glass_break', x, y, z); return; }
    const vol = mode === 'step' ? 0.22 : mode === 'hit' ? 0.3 : 1, pitch = mode === 'step' ? 1.1 : mode === 'hit' ? 0.62 : mode === 'place' ? 0.82 : 0.8;
    const e = this.env(x, y, z, vol, pitch * (0.9 + Math.random() * 0.2));
    if (!e) return;
    (DIG[kind] ?? DIG.stone)(e);
    if (mode === 'break') { e.t += 0.05; e.pitch *= 0.85; (DIG[kind] ?? DIG.stone)(e); }
  }
  rain(amount: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx) return;
    if (!this.rainGain) {
      if (amount <= 0) return;
      const e: Env = { ctx, out: ctx.createGain(), t: ctx.currentTime, pitch: 1 };
      this.rainGain = e.out as GainNode; this.rainGain.gain.value = 0; this.rainGain.connect(this.sfx);
      if (!noiseBuf) noise(e, 'lowpass', 100, 1, 0.01, 0.0001);
      const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 0.35;
      src.connect(bp).connect(this.rainGain); src.start();
    }
    this.rainGain.gain.setTargetAtTime(amount * 0.16, ctx.currentTime, 0.5);
  }
  /** Sparse, slow pentatonic phrases in the spirit of the calm overworld music. */
  tickMusic(dt: number, night: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.music || ctx.state !== 'running' || this.musicVolume <= 0) return;
    this.musicTimer -= dt;
    if (this.musicTimer > 0) return;
    const scale = night ? [0, 3, 5, 7, 10, 12, 15] : [0, 2, 4, 7, 9, 12, 14, 16], root = 48 + [0, 5, 7, 3][Math.floor(Math.random() * 4)];
    let t = ctx.currentTime + 0.2, idx = 2 + Math.floor(Math.random() * 3);
    const notes = 7 + Math.floor(Math.random() * 8);
    for (let i = 0; i < notes; i++) {
      idx = Math.max(0, Math.min(scale.length - 1, idx + Math.floor(Math.random() * 5) - 2));
      const chord = Math.random() < 0.3 ? [idx, Math.max(0, idx - 2)] : [idx];
      for (const k of chord) {
        const f = 440 * 2 ** ((root + scale[k] - 57) / 12);
        for (const [mult, type, gain] of [[1, 'triangle', 0.5], [2, 'sine', 0.16], [0.5, 'sine', 0.2]] as const) {
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.type = type; o.frequency.value = f * mult; o.detune.value = (Math.random() - 0.5) * 8;
          g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
          o.connect(g).connect(this.music); o.start(t); o.stop(t + 3.5);
        }
      }
      t += [0.55, 0.8, 1.1, 1.6, 2.2][Math.floor(Math.random() * 5)];
    }
    this.musicTimer = t - ctx.currentTime + 25 + Math.random() * 70;
  }
}
