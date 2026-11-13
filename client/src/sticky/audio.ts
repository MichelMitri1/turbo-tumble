/**
 * Sticky Jack sound, all synthesised: the rubbery "thwop" of a cup sealing (and its little squeak),
 * the slap and skitter of a dart that didn't, the bonk of a stem hit, the pock of a cup peeling off,
 * a toss whoosh, a quiet room / garden / city bed — plus friends' cheers and groans (Matchday's CC0
 * crowd clips) and an announcer for the big moments, in the browser's own voice.
 */
export class StickyAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private bed: AudioBufferSourceNode | null = null;
  private voice: SpeechSynthesisVoice | null = null;
  volume = 0.8;
  announcer = true;

  async init(): Promise<void> {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);
    const n = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = n;
    await Promise.all(
      ['cheer', 'ooh'].map(async (f) => {
        try {
          const res = await fetch(`/assets/football/sfx/${f}.m4a`);
          this.buffers.set(f, await ctx.decodeAudioData(await res.arrayBuffer()));
        } catch {
          /* stay quiet */
        }
      }),
    );
    const pick = () => {
      const vs = typeof speechSynthesis !== 'undefined' ? speechSynthesis.getVoices() : [];
      const en = vs.filter((v) => v.lang.startsWith('en'));
      this.voice = en.find((v) => /samantha|aria|jenny|google us english|zira/i.test(v.name)) ?? en.find((v) => /en-US/.test(v.lang)) ?? en[0] ?? null;
    };
    pick();
    speechSynthesis?.addEventListener?.('voiceschanged', pick);
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  /** The background: a fridge-hum room, an evening garden breeze, the city below. */
  ambience(kind: 'kitchen' | 'patio' | 'rooftop' | null): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    this.bed?.stop();
    this.bed = null;
    if (!kind) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = kind === 'kitchen' ? 180 : kind === 'patio' ? 900 : 420;
    const g = ctx.createGain();
    g.gain.value = kind === 'kitchen' ? 0.05 : kind === 'patio' ? 0.035 : 0.07;
    src.connect(f).connect(g).connect(this.master);
    src.start();
    this.bed = src;
  }

  private burst(freq: number, q: number, vol: number, decay: number, type: BiquadFilterType = 'bandpass', at = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random(), decay + 0.05);
  }

  private tone(f0: number, f1: number, vol: number, decay: number, type: OscillatorType = 'sine', at = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + decay + 0.02);
  }

  /** The cup sealing: a soft, deep thwop and a tiny squeak of silicone. `glass` rings a touch. */
  thwop(hard = 1, glass = false): void {
    this.burst(520, 0.9, 0.5 * hard, 0.07, 'lowpass');
    this.tone(150, 70, 0.55 * hard, 0.11);
    this.tone(1100, 1650, 0.05, 0.05, 'triangle', 0.03);
    if (glass) this.tone(2400, 2300, 0.05, 0.25, 'sine', 0.005);
  }
  /** Didn't seal: a rubbery slap, then it skitters. */
  slap(): void {
    this.burst(1500, 1.4, 0.35, 0.05);
    this.tone(220, 140, 0.25, 0.06);
    this.burst(1900, 2, 0.12, 0.04, 'bandpass', 0.14);
    this.burst(2200, 2, 0.07, 0.03, 'bandpass', 0.24);
  }
  /** Into a stem: a hollow bonk. */
  bonk(): void {
    this.tone(330, 210, 0.45, 0.14, 'triangle');
    this.burst(900, 2, 0.2, 0.06);
  }
  /** A cup letting go. */
  pock(): void {
    this.burst(2600, 1.5, 0.2, 0.04, 'highpass');
    this.tone(700, 400, 0.18, 0.05);
  }
  /** Falling flat. */
  flop(): void {
    this.burst(700, 1, 0.22, 0.08, 'lowpass');
    this.tone(120, 80, 0.2, 0.08);
  }
  whoosh(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.6;
    f.frequency.setValueAtTime(500, t);
    f.frequency.exponentialRampToValueAtTime(1500, t + 0.15);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.08, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random(), 0.25);
  }
  /** A happy two-note blip (points). */
  ding(up = true): void {
    this.tone(up ? 660 : 520, up ? 990 : 330, 0.12, 0.18, 'triangle');
  }

  private play(name: string, vol: number): void {
    const ctx = this.ctx;
    const b = this.buffers.get(name);
    if (!ctx || !b || !this.master) return;
    const src = ctx.createBufferSource();
    src.buffer = b;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(g).connect(this.master);
    src.start();
  }
  cheer(big = false): void {
    this.play('cheer', big ? 0.5 : 0.22);
  }
  groan(): void {
    this.play('ooh', 0.28);
  }

  say(text: string, excited = false): void {
    if (!this.announcer || typeof speechSynthesis === 'undefined') return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    if (this.voice) u.voice = this.voice;
    u.rate = excited ? 1.08 : 1;
    u.pitch = excited ? 1.25 : 1.05;
    u.volume = Math.min(1, this.volume * 1.2);
    speechSynthesis.speak(u);
  }
}
