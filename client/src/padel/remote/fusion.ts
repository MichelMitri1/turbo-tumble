import type { V3 } from '../sim/arm';

/**
 * Where your hand really is — 6DOF, the way VR headsets track controllers: the camera says where the
 * hand is (accurate, but ~30 times a second and ~70 ms late); the phone's accelerometer says how it's
 * moving right now (60 times a second, instantly, but it drifts if trusted alone). This filter runs on
 * the phone's acceleration and keeps pulling itself onto the camera's positions — each one compared
 * with where the filter thought the hand was *when that camera frame was taken* (its history), so the
 * camera's lag never drags the hand back.
 *
 * Positions are the wrist relative to the shoulder, body frame (right, up, towards the net), metres.
 */
interface Snap {
  t: number;
  p: V3;
}

export class HandFusion {
  p: V3 = [0, 0, 0];
  v: V3 = [0, 0, 0];
  /** Our clock (ms) of the state. */
  t = 0;
  live = false;
  /** When the camera last corrected us (ms): without it, the accelerometer alone isn't trusted long. */
  lastFix = 0;
  private readonly hist: Snap[] = [];
  /** Correction still to feed in. */
  private pend: V3 = [0, 0, 0];
  /** Camera blend: how hard a camera position pulls (per frame), and its velocity share. */
  alpha = 0.15;
  beta = 0.02;

  /** Phone acceleration (body frame, m/s², gravity removed) at our time `t` (ms). */
  accel(a: V3, t: number, measured = true): void {
    if (measured) this.lastAccel = t;
    if (!this.live) return;
    const dt = Math.max(0, Math.min(0.05, (t - this.t) / 1000));
    if (dt <= 0) return;
    // A little damping bleeds off accelerometer drift between camera fixes (more if the camera's gone).
    const damp = Math.exp(-dt * (t - this.lastFix > 250 ? 6 : 1.2));
    // Camera corrections are fed in gradually (~0.1 s), never as a step.
    const kf = 1 - Math.exp(-dt / 0.1);
    for (let k = 0; k < 3; k++) {
      const c = this.pend[k]! * kf;
      this.pend[k]! -= c;
      this.p[k]! += this.v[k]! * dt + 0.5 * a[k]! * dt * dt + c;
      this.v[k] = (this.v[k]! + a[k]! * dt) * damp;
    }
    this.t = t;
    this.remember();
  }

  /** A camera position of the wrist, taken at our time `t` (ms). */
  camera(m: V3, t: number): void {
    if (!this.live || t - this.lastFix > 600) {
      this.p = [...m];
      this.v = [0, 0, 0];
      this.t = Math.max(this.t, t);
      this.live = true;
      this.lastFix = t;
      this.hist.length = 0;
      this.remember();
      return;
    }
    // Where we thought the hand was when the camera saw it: correct the state *at that moment*, then
    // carry the correction forward (the motion is linear, so that's exact — the camera's lag can't
    // make the loop overshoot).
    const then = this.at(t);
    const e: V3 = [m[0] - then[0], m[1] - then[1], m[2] - then[2]];
    const dtc = Math.max(0.02, Math.min(0.1, (t - this.lastFix) / 1000));
    const dv: V3 = [(this.beta * e[0]) / dtc, (this.beta * e[1]) / dtc, (this.beta * e[2]) / dtc];
    const shift = (at: number, p: V3) => {
      const dt = Math.max(0, (at - t) / 1000);
      for (let k = 0; k < 3; k++) p[k]! += this.alpha * e[k]! + dv[k]! * dt;
    };
    // The present takes the correction gradually (see accel); the history takes it at once, so the
    // next camera frame compares against where we're heading.
    const now: V3 = [0, 0, 0];
    shift(this.t, now);
    for (let k = 0; k < 3; k++) this.pend[k]! += now[k]!;
    for (const h of this.hist) if (h.t >= t) shift(h.t, h.p);
    for (let k = 0; k < 3; k++) this.v[k]! += dv[k]!;
    this.lastFix = t;
  }

  /** No accelerometer (or between its samples): carry the state forward on its velocity. */
  coast(t: number): void {
    if (!this.live || t <= this.t) return;
    this.accel([0, 0, 0], t, false);
  }

  /** Every frame: if the phone isn't sending acceleration, move on by ourselves (velocity + corrections). */
  tick(t: number): void {
    if (t - this.lastAccel > 60) this.coast(t);
  }
  private lastAccel = -1e9;

  /** The hand at our time `t` (ms): from history if it's past, carried forward if it's ahead. */
  at(t: number): V3 {
    if (t >= this.t || this.hist.length === 0) {
      const dt = Math.max(0, Math.min(0.06, (t - this.t) / 1000));
      return [this.p[0] + this.v[0] * dt, this.p[1] + this.v[1] * dt, this.p[2] + this.v[2] * dt];
    }
    const h = this.hist;
    if (t <= h[0]!.t) return [...h[0]!.p];
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1]!;
      const b = h[i]!;
      if (a.t <= t && t <= b.t) {
        const u = (t - a.t) / Math.max(1e-6, b.t - a.t);
        return [a.p[0] + (b.p[0] - a.p[0]) * u, a.p[1] + (b.p[1] - a.p[1]) * u, a.p[2] + (b.p[2] - a.p[2]) * u];
      }
    }
    return [...this.p];
  }

  private remember(): void {
    this.hist.push({ t: this.t, p: [...this.p] });
    while (this.hist.length > 2 && this.t - this.hist[0]!.t > 400) this.hist.shift();
  }

  reset(): void {
    this.live = false;
    this.pend = [0, 0, 0];
    this.hist.length = 0;
    this.v = [0, 0, 0];
  }
}
