import type { V3 } from '../sim/arm';

/**
 * The hand's own movement, from the phone's accelerometer — the part the racket's angle doesn't
 * already explain. The arm model places the hand from the angle; this adds whatever your hand really
 * did on top (lifting it, punching through, the body turn that carries a big swing): the measured
 * acceleration minus the arm model's own, integrated. It's leaky — it settles back onto the arm model
 * when you stop — so the accelerometer's tiny errors can never drift the hand away.
 *
 * All in the body frame (right, up, towards the net), metres, seconds.
 */
export class HandMotion {
  /** Offset from the arm model's hand, and its velocity. */
  r: V3 = [0, 0, 0];
  v: V3 = [0, 0, 0];
  /** While moving: how little the velocity and offset bleed (1/s). While still: velocity → 0 fast, the
   *  offset eases back onto the arm model. */
  vLeak = 1.2;
  rLeak = 0.6;
  stillV = 14;
  stillR = 0.8;
  /** The hand's been still since (s), or −1 while it moves. */
  private stillSince = -1;
  /** Phone turning rate (rad/s) — set by the caller each sample (a still hand doesn't turn either). */
  spin = 0;
  /**
   * Self-check of the accelerometer's direction: in a swing, what it measures and what the racket's
   * turning implies must broadly agree. If they keep disagreeing, its signs are the other way round
   * on this phone: flip them.
   */
  private sign = 1;
  private agree = 0;
  private agreeN = 0;
  /** How far the hand may stray from where the angle puts it (m). */
  maxR = 0.45;
  private m1: V3 | null = null;
  private m2: V3 | null = null;
  private t1 = 0;
  private t2 = 0;
  private am: V3 = [0, 0, 0];
  private last = 0;

  /** One phone sample: the hand's measured acceleration, where the arm model puts the hand, at time t. */
  sample(measured: V3, model: V3, t: number): void {
    const dt = this.last ? Math.max(0, Math.min(0.05, t - this.last)) : 0;
    // The arm model's own acceleration (it moves the hand as the racket turns): second difference.
    if (this.m1 && this.m2 && t > this.t1 && this.t1 > this.t2) {
      const d1 = t - this.t1;
      const d0 = this.t1 - this.t2;
      const raw = [0, 1, 2].map((k) => ((model[k]! - this.m1![k]!) / d1 - (this.m1![k]! - this.m2![k]!) / d0) / ((d1 + d0) / 2)) as V3;
      for (let k = 0; k < 3; k++) this.am[k] = this.am[k]! + (Math.max(-400, Math.min(400, raw[k]!)) - this.am[k]!) * 0.6;
    }
    this.m2 = this.m1;
    this.t2 = this.t1;
    this.m1 = [...model];
    this.t1 = t;
    this.last = t;
    if (dt <= 0) return;
    const meas: V3 = [measured[0] * this.sign, measured[1] * this.sign, measured[2] * this.sign];
    const lm = Math.hypot(...meas);
    const la = Math.hypot(...this.am);
    if (lm > 2.5 && la > 2.5) {
      const c = (meas[0] * this.am[0] + meas[1] * this.am[1] + meas[2] * this.am[2]) / (lm * la);
      this.agree += (c - this.agree) * 0.05;
      this.agreeN++;
      if (this.agreeN > 40 && this.agree < -0.35) {
        this.sign = -this.sign;
        this.agree = 0;
        this.agreeN = 0;
        this.v = [0, 0, 0];
        this.r = [0, 0, 0];
      }
    }
    measured = meas;
    // Zero-velocity updates (as in foot-mounted navigation): the moment the hand is still — barely
    // accelerating, barely turning — its velocity is zero, so drift can't build up between movements.
    // With hysteresis: still takes |a| < 0.35 and little turning; moving again needs |a| > 0.8 (or a
    // real turn), so it can't flicker on the threshold.
    const al = Math.hypot(...measured);
    const moving = al > 0.8 || this.spin > 0.9;
    const quiet = al < 0.35 && this.spin < 0.5;
    if (moving) this.stillSince = -1;
    else if (quiet && this.stillSince < 0) this.stillSince = t;
    const still = this.stillSince >= 0 && t - this.stillSince > 0.06;
    const kv = Math.exp(-dt * (still ? this.stillV : this.vLeak));
    const kr = Math.exp(-dt * (still ? this.stillR : this.rLeak));
    for (let k = 0; k < 3; k++) {
      const res = still ? 0 : measured[k]! - this.am[k]!;
      this.v[k] = (this.v[k]! + res * dt) * kv;
      this.r[k] = (this.r[k]! + this.v[k]! * dt) * kr;
    }
    const l = Math.hypot(...this.r);
    if (l > this.maxR) {
      for (let k = 0; k < 3; k++) this.r[k]! *= this.maxR / l;
    }
  }

  /** The offset `ahead` seconds after the last sample (carried by its velocity). */
  at(ahead: number): V3 {
    const a = Math.max(0, Math.min(0.06, ahead));
    return [this.r[0] + this.v[0] * a, this.r[1] + this.v[1] * a, this.r[2] + this.v[2] * a];
  }

  reset(): void {
    this.r = [0, 0, 0];
    this.v = [0, 0, 0];
    this.m1 = this.m2 = null;
    this.last = 0;
    this.am = [0, 0, 0];
  }
}
