/**
 * Darts sound: the thud of a dart into sisal, the clink off a wire, the swish of the throw — and the
 * referee's call ("ONE HUNDRED AND EIGHTY!", "Game shot, and the leg", "you require 32") in the
 * browser's own voice, with the crowd (Matchday's CC0 recordings) on the big stage.
 */
const FILES = ['crowd', 'cheer', 'ooh'] as const;

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
/** 140 → "one hundred and forty" (the caller's way). */
export function words(n: number): string {
  if (n === 0) return 'no score';
  const h = Math.floor(n / 100);
  const r = n % 100;
  const rest = r < 20 ? ONES[r]! : `${TENS[Math.floor(r / 10)]!}${r % 10 ? `-${ONES[r % 10]!}` : ''}`;
  if (!h) return rest;
  return `${ONES[h]} hundred${r ? ` and ${rest}` : ''}`;
}
const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth'];
export const ordinal = (n: number) => ORD[n] ?? `${n}th`;

export class DartsAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private crowd: AudioBufferSourceNode | null = null;
  private voice: SpeechSynthesisVoice | null = null;
  volume = 0.8;
  caller = true;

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
    const n = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = n;
    await Promise.all(
      FILES.map(async (f) => {
        try {
          const res = await fetch(`/assets/football/sfx/${f}.m4a`);
          this.buffers.set(f, await ctx.decodeAudioData(await res.arrayBuffer()));
        } catch {
          /* no file: stay quiet */
        }
      }),
    );
    this.pickVoice();
    speechSynthesis?.addEventListener?.('voiceschanged', () => this.pickVoice());
  }

  /** A deep British voice if the system has one (the darts referee's), else any English one. */
  private pickVoice(): void {
    const vs = typeof speechSynthesis !== 'undefined' ? speechSynthesis.getVoices() : [];
    const en = vs.filter((v) => v.lang.startsWith('en'));
    this.voice = en.find((v) => /en-GB/.test(v.lang) && /daniel|arthur|george|male|oliver/i.test(v.name)) ?? en.find((v) => /en-GB/.test(v.lang)) ?? en[0] ?? null;
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  crowdOn(level: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    this.crowd?.stop();
    this.crowd = null;
    const b = this.buffers.get('crowd');
    if (!b || level <= 0) return;
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = level;
    src.connect(g).connect(this.master);
    src.start();
    this.crowd = src;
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

  private burst(freq: number, q: number, vol: number, decay: number, tone = 0, toneVol = 0.5, type: 'bandpass' | 'lowpass' | 'highpass' = 'bandpass'): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const t = ctx.currentTime;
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
    src.start(t, Math.random() * 0.5, decay + 0.05);
    if (tone) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(tone, t);
      o.frequency.exponentialRampToValueAtTime(tone * 0.6, t + decay);
      const og = ctx.createGain();
      og.gain.setValueAtTime(vol * toneVol, t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(og).connect(this.master);
      o.start(t);
      o.stop(t + decay + 0.02);
    }
  }

  /** The dart going in: a dull thock (sisal) with a little ring of the barrel. */
  thud(): void {
    this.burst(900, 1.1, 0.55, 0.06, 180, 0.9, 'lowpass');
    this.burst(3200, 6, 0.08, 0.05);
  }
  /** Off the wire. */
  clink(): void {
    this.burst(5200, 14, 0.25, 0.18, 2600, 0.25);
  }
  /** Bounce-out landing on the floor. */
  clatter(): void {
    this.burst(2400, 3, 0.25, 0.15);
  }
  swish(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 2;
    f.frequency.setValueAtTime(900, t);
    f.frequency.exponentialRampToValueAtTime(2600, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, 0, 0.18);
  }
  cheer(big: boolean): void {
    this.play('cheer', big ? 0.7 : 0.3);
  }
  groan(): void {
    this.play('ooh', 0.3);
  }

  /** The referee. `drawn` stretches the call (the famous one-hundred-and-eight-eeee!). */
  call(text: string, drawn = false): void {
    if (!this.caller || typeof speechSynthesis === 'undefined') return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    if (this.voice) u.voice = this.voice;
    u.rate = drawn ? 0.72 : 0.95;
    u.pitch = drawn ? 0.75 : 0.85;
    u.volume = Math.min(1, this.volume * 1.2);
    speechSynthesis.speak(u);
  }
}
