/** Hillbreaker's own sounds (synthesised): ground smashes, footsteps, throws. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  unlock(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      const n = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      let b = 0;
      for (let i = 0; i < n; i++) {
        b = 0.97 * b + 0.03 * (Math.random() * 2 - 1);
        d[i] = b * 6;
      }
    }
    void this.ctx.resume();
  }
  private burst(vol: number, f0: number, f1: number, dur: number, q = 0.7): void {
    const c = this.ctx;
    if (!c || !this.noise) return;
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.6 + Math.random() * 0.3;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = q;
    lp.frequency.setValueAtTime(f0, t);
    lp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(lp).connect(g).connect(c.destination);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }
  /** A fist into the ground (rock cracks on top of the thump). */
  boom(k: number, rock: boolean): void {
    const c = this.ctx;
    if (!c) return;
    this.burst(0.9 * k + 0.1, 260, 40, 0.9 + k * 0.8, 1.2);
    // Sub thump.
    const t = c.currentTime;
    const o = c.createOscillator();
    o.frequency.setValueAtTime(70, t);
    o.frequency.exponentialRampToValueAtTime(28, t + 0.5);
    const g = c.createGain();
    g.gain.setValueAtTime(0.7 * k + 0.1, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + 0.65);
    if (rock) this.burst(0.35 * k, 4000, 600, 0.35, 2);
  }
  whoosh(k: number): void {
    this.burst(0.25 * k, 900, 2500, 0.35, 3);
  }
}
