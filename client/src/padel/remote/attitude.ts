/**
 * The racket's angle, from the phone's gyro. The gyroscope is integrated every sample (silky, no
 * singularities, nothing to lag), and held honest by the phone's own fused attitude:
 *   - tilt is pulled onto where gravity is — but only while the phone turns slowly. Mid-swing the
 *     attitude stream is a sample behind the gyro; following it there would drag the racket back, and
 *     "correcting" a big difference would snap it. So a swing is the gyro's alone.
 *   - heading is the gyro's, tied loosely to the attitude's so a lost sample can't leave it off for
 *     good; a sudden jump in the attitude's heading (phones re-reference it now and then) is ignored.
 *   - the sample clock is steadied: sensor samples are taken at an even rate but handed to the page
 *     with a few ms of jitter, and a turn integrated over a jittery interval is a jittery racket.
 *
 * Quaternions are x, y, z, w (device → world, z up). Rates are rad/s about the device's own axes.
 */
export type Q = [number, number, number, number];
export type V = [number, number, number];

export function mul(a: Q, b: Q): Q {
  return [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
}
export const conj = (a: Q): Q => [-a[0], -a[1], -a[2], a[3]];
export function norm(a: Q): Q {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l, a[3] / l];
}
export function rot(q: Q, v: V): V {
  const p = mul(mul(q, [v[0], v[1], v[2], 0]), conj(q));
  return [p[0], p[1], p[2]];
}
/** Turn q by the body-fixed angular velocity w (rad/s) for dt seconds. */
export function integrate(q: Q, w: V, dt: number): Q {
  const a = Math.hypot(...w) * dt;
  if (a < 1e-9) return q;
  const s = Math.sin(a / 2) / (a / dt);
  return norm(mul(q, [w[0] * s, w[1] * s, w[2] * s, Math.cos(a / 2)]));
}
export function slerp(a: Q, b0: Q, k: number): Q {
  let b = b0;
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) {
    b = [-b[0], -b[1], -b[2], -b[3]];
    d = -d;
  }
  if (d > 0.9995) return norm([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k]);
  const th = Math.acos(d);
  const s0 = Math.sin((1 - k) * th) / Math.sin(th);
  const s1 = Math.sin(k * th) / Math.sin(th);
  return [a[0] * s0 + b[0] * s1, a[1] * s0 + b[1] * s1, a[2] * s0 + b[2] * s1, a[3] * s0 + b[3] * s1];
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Below this turning rate (rad/s) the attitude stream is trusted to correct the gyro. */
const SLOW = 1.5;

export class Attitude {
  /** The estimate (null until the first attitude sample). */
  q: Q | null = null;
  /** The phone's own fused attitude: the absolute reference. */
  ref: Q | null = null;
  /** Gyro integration healthy (else: the attitude itself, smoothed). */
  ok = true;
  /** The time of `q` on the steadied sample clock (ms, the events' own time base). */
  t = 0;
  private started = false;
  private period = 1000 / 60;
  private gaps = 0;
  private lastEv = 0;
  private credit = 0;
  private hitch = false;
  /** Before a step that covered samples thought lost: to take it back if they weren't. */
  private undo: { q: Q; w: V } | null = null;
  private wasSlow = false;
  private wPrev: V = [0, 0, 0];
  private snaps: number[] = [];
  private offSince = -1;
  private prevTwist = 0;
  private headOff = 0;

  /** A fused-attitude sample (deviceorientation). */
  reference(q: Q): void {
    this.ref = q;
    if (!this.q) this.q = q;
  }

  /** Start clean from the attitude (what was integrated on wrong gyro axes is worthless). */
  restart(): void {
    this.q = this.ref;
    this.ok = true;
    this.snaps = [];
    this.offSince = -1;
    this.undo = null;
    this.wasSlow = false;
    this.prevTwist = 0;
    this.headOff = 0;
  }

  /** One gyro sample (rad/s, device axes), with its event's time (ms). */
  gyro(w: V, tEv: number): void {
    const dt = this.clock(tEv) / 1000;
    const wPrev = this.wPrev;
    this.wPrev = w;
    if (!this.q) return;
    // The last step covered samples that weren't lost, only late (they're arriving now): redo it as
    // the single sample it was, and carry on with these.
    if (this.hitch && this.undo && this.ok) this.q = integrate(this.undo.q, this.undo.w, this.period / 1000);
    const mean: V = [(w[0] + wPrev[0]) / 2, (w[1] + wPrev[1]) / 2, (w[2] + wPrev[2]) / 2];
    this.undo = this.credit > 0 ? { q: this.q, w: mean } : null;
    if (dt <= 0) return;
    const ref = this.ref;
    if (!this.ok) {
      if (ref) this.q = slerp(this.q, ref, 1 - Math.exp(-dt / 0.03));
      return;
    }
    // Trapezoid: the average of the last two rates over the gap.
    let q = integrate(this.q, mean, dt);
    if (ref) {
      const wm = Math.hypot(...w);
      const slow = wm < SLOW;
      // Tilt: towards where gravity is, by the attitude.
      const gE = rot(conj(q), [0, 0, 1]);
      const gR = rot(conj(ref), [0, 0, 1]);
      const ax: V = [gE[1] * gR[2] - gE[2] * gR[1], gE[2] * gR[0] - gE[0] * gR[2], gE[0] * gR[1] - gE[1] * gR[0]];
      const sn = Math.hypot(...ax);
      const ang = Math.atan2(sn, gE[0] * gR[0] + gE[1] * gR[1] + gE[2] * gR[2]);
      // Far off and staying there with the phone nearly still: that's a real error (not a swing's
      // lag) — take the attitude's tilt outright. If it keeps happening the gyro's axes aren't what
      // we think on this phone.
      let snap = false;
      if (ang > 0.6) {
        if (slow && this.offSince < 0) this.offSince = this.t;
        snap = slow && this.offSince >= 0 && this.t - this.offSince > 250;
      } else this.offSince = -1;
      if (snap) {
        this.offSince = -1;
        this.snaps = this.snaps.filter((x) => this.t - x < 10000);
        this.snaps.push(this.t);
        if (this.snaps.length > 4) this.ok = false;
      }
      if (sn > 1e-9) {
        const th = snap ? ang : (ang * (1 - Math.exp(-dt / 0.5))) / (1 + (wm / SLOW) ** 2);
        const h = -th / 2;
        const s = Math.sin(h) / sn;
        q = norm(mul(q, [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(h)]));
      }
      // Heading: the twist about the vertical between the two, wherever the phone points.
      const d = mul(ref, conj(q));
      const tw = wrap(2 * Math.atan2(d[2], d[3]));
      if (slow) {
        // A jump between two quiet samples is the attitude re-referencing — not ours to follow. (Coming
        // out of a swing the two streams are still a sample apart: that's no jump, and whatever the
        // swing cost us in heading is exactly what the tie below is there to put right.)
        const jump = this.wasSlow ? wrap(tw - this.prevTwist) : 0;
        if (Math.abs(jump) > 0.06) this.headOff = wrap(this.headOff + jump);
        const corr = wrap(tw - this.headOff) * (1 - Math.exp(-dt / 1.5));
        q = norm(mul([0, 0, Math.sin(corr / 2), Math.cos(corr / 2)], q));
      }
      this.prevTwist = tw;
      this.wasSlow = slow;
    }
    this.q = q;
  }

  /**
   * The steadied sample clock: how long this sample covers (ms). Each sample moves the clock on by
   * the sensor's own period (learnt), plus a tenth of how far the clock is from the event's time — so
   * the jitter is smoothed away, a hitch that delivers samples in a bunch sorts itself out, and a lost
   * sample's time is covered by the next. The total always adds up to the real time gone by.
   */
  private clock(tEv: number): number {
    if (!this.started) {
      this.started = true;
      this.t = this.lastEv = tEv;
      return 0;
    }
    const gap = tEv - this.lastEv;
    this.lastEv = tEv;
    if (gap > this.period * 0.3 && gap < this.period * 1.7) {
      this.period += (gap - this.period) * Math.max(0.02, 1 / ++this.gaps);
      this.period = Math.max(4, Math.min(40, this.period));
    }
    const err = tEv - (this.t + this.period);
    // A real break (the page slept, the clock jumped): take the event's time as it is.
    if (Math.abs(err) > this.period * 4) {
      const dt = Math.max(0, Math.min(200, tEv - this.t));
      this.t = tEv;
      return dt;
    }
    // A gap of a whole number of periods, with the clock in step before it, looks like lost samples
    // (they aren't sent late): this one covers their time too. If the "lost" ones then turn up in a
    // bunch right behind it, it was a hitch after all — that step is taken back (see gyro).
    const n = Math.round(gap / this.period);
    const lost = n >= 2 && err > this.period * 0.5 && Math.abs(gap - n * this.period) < this.period * 0.3 ? n - 1 : 0;
    this.hitch = !lost && this.credit > 0 && gap < this.period * 0.3;
    if (this.hitch) this.t -= this.credit * this.period;
    this.credit = lost;
    const dt = Math.max(0, lost ? this.period * (1 + lost) + (err - lost * this.period) * 0.1 : this.period + (tEv - (this.t + this.period)) * 0.1);
    this.t += dt;
    return dt;
  }
}
