/**
 * Traffic drivers: follow a lane polyline with pure-pursuit steering, slow for curves and for the
 * car ahead, give way where roads meet, and give up when wrecked. The traffic manager respawns wrecks and stragglers out of
 * the player's sight.
 */
import type { Lane } from './world/mapgen';
import type { Vehicle } from './sim/vehicle';

const G = 9.81;

export class AIDriver {
  readonly v: Vehicle;
  lane: Lane;
  idx = 0;
  wrecked = false;
  /** Reached the end of a dead-end lane with nowhere to turn: parked, waiting to be respawned. */
  ended = false;
  why = '';
  private stuck = 0;
  private blocked = 0;
  private overtake = 0;
  /** Seconds spent waiting for a gap, and how long this driver puts up with it. */
  private waited = 0;
  /** Seconds left to get onto a lane just turned into. */
  private turning = 0;
  private patience = 6 + Math.random() * 5;
  private offset = 0;
  private lanes: Lane[];
  private cruise: number;
  private integ = 0;

  constructor(v: Vehicle, lane: Lane, idx: number, lanes: Lane[] = []) {
    this.v = v;
    this.lane = lane;
    this.lanes = lanes;
    this.idx = idx;
    this.cruise = lane.speed * (0.88 + Math.random() * 0.2);
  }

  private pt(i: number, o: number): number {
    const L = this.lane;
    const k = L.closed ? ((i % L.n) + L.n) % L.n : Math.max(0, Math.min(L.n - 1, i));
    return L.pts[k * 3 + o]!;
  }

  update(dt: number, others: Vehicle[]): void {
    const v = this.v;
    const f = v.frame;
    const c = v.ctl;
    if (this.wrecked) {
      c.throttle = 0;
      c.brake = 0.3;
      c.handbrake = 1;
      c.steer = 0;
      return;
    }
    // Track the nearest lane point (search forward a little).
    const px = f.ox,
      pz = f.oz;
    let best = 1e18,
      bi = this.idx;
    for (let k = -4; k < 30; k++) {
      const i = this.idx + k;
      const dx = this.pt(i, 0) - px,
        dz = this.pt(i, 2) - pz;
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        bi = i;
      }
    }
    this.idx = this.lane.closed ? ((bi % this.lane.n) + this.lane.n) % this.lane.n : Math.max(0, Math.min(this.lane.n - 1, bi));
    const speed = Math.max(0, v.fwdSpeed);
    // Lost or flipped → wrecked.
    this.turning = Math.max(0, this.turning - dt);
    const far = this.turning > 0 ? 34 : 15;
    if (best > far * far || f.uy < 0.4 || v.submerged > 0.3 || !v.engineOn) {
      this.why = best > far * far ? 'lost' : f.uy < 0.4 ? 'flipped' : v.submerged > 0.3 ? 'water' : 'stalled';
      this.wrecked = true;
      return;
    }
    if (!this.lane.closed && this.idx >= this.lane.n - 8 && !this.switchLane()) {
      this.wrecked = this.ended = true;
      return;
    }
    // Pure pursuit.
    const look = Math.max(8, Math.min(42, 5 + speed * 0.85));
    const ti = this.idx + Math.round(look / 2);
    this.offset += ((this.overtake > 0 ? -3.6 : 0) - this.offset) * Math.min(1, dt * 0.8);
    const ddx = this.pt(ti + 1, 0) - this.pt(ti - 1, 0),
      ddz = this.pt(ti + 1, 2) - this.pt(ti - 1, 2);
    const dl = Math.hypot(ddx, ddz) || 1;
    // Lane right-normal is (-dz, dx); negative offset steers left (into the oncoming lane).
    const tx = this.pt(ti, 0) - (ddz / dl) * this.offset - px,
      tz = this.pt(ti, 2) + (ddx / dl) * this.offset - pz;
    const lx = tx * f.rx + tz * f.rz;
    const lf = tx * f.fx + tz * f.fz;
    const L2 = lx * lx + lf * lf;
    const wb = v.spec.rearAxle - v.spec.frontAxle;
    const delta = Math.atan((2 * lx * wb) / Math.max(1, L2));
    const lock = (v.spec.steerLock * Math.PI) / 180;
    const lockF = Math.max(0.2, 1 / (1 + (speed * speed) / 700));
    c.steer = Math.max(-1, Math.min(1, delta / (lock * lockF)));
    // Curve speed: heading change over the next ~80 m.
    let vMax = this.cruise;
    for (let k = 4; k < 44; k += 4) {
      const i0 = this.idx + k,
        i1 = i0 + 6;
      const ax = this.pt(i0, 0) - this.pt(i0 - 2, 0),
        az = this.pt(i0, 2) - this.pt(i0 - 2, 2);
      const bx = this.pt(i1, 0) - this.pt(i1 - 2, 0),
        bz = this.pt(i1, 2) - this.pt(i1 - 2, 2);
      const ang = Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
      const kappa = ang / 12;
      if (kappa > 1e-4) {
        const vc = Math.sqrt((0.42 * G) / kappa);
        // Room to brake down to it.
        const dist = k * 2;
        vMax = Math.min(vMax, Math.sqrt(vc * vc + 2 * 4 * dist));
      }
    }
    vMax = Math.min(vMax, this.junction(dt, others));
    // Finish the turn before speeding up.
    if (this.turning > 0 && (best > 4 || dl * 0.95 > ddx * f.fx + ddz * f.fz)) vMax = Math.min(vMax, 7);
    // Car ahead.
    let stalledAhead = false;
    this.overtake = Math.max(0, this.overtake - dt);
    for (const o of others) {
      if (o === v) continue;
      const dx = o.frame.ox - px,
        dz = o.frame.oz - pz;
      const ahead = dx * f.fx + dz * f.fz;
      if (ahead < 0 || ahead > 70) continue;
      const side = dx * f.rx + dz * f.rz;
      if (Math.abs(side) > 2.3) continue;
      const gap = ahead - 5;
      const lead = Math.max(0, o.fwdSpeed * (o.frame.fx * f.fx + o.frame.fz * f.fz));
      if (lead < 1 && ahead < 40) stalledAhead = true;
      // Passing a stopped car: ignore it once we're beside its lane.
      if (this.overtake > 0 && lead < 1 && Math.abs(side - this.offset) > 1.6) continue;
      const safe = lead + (gap - Math.max(8, speed * 1.4)) * 0.6;
      vMax = Math.min(vMax, Math.max(0, safe));
    }
    if (stalledAhead && speed < 2 && this.overtake <= 0) {
      this.blocked += dt;
      if (this.blocked > 3.5) {
        this.overtake = 9;
        this.blocked = 0;
      }
    } else if (!stalledAhead) this.blocked = 0;
    if (this.overtake > 0) vMax = Math.min(vMax, 9);
    const err = vMax - speed;
    this.integ = Math.max(-2, Math.min(2, this.integ + err * dt * 0.1));
    if (err > -0.5) {
      c.throttle = Math.max(0, Math.min(1, err * 0.18 + 0.12 + this.integ));
      c.brake = 0;
    } else {
      c.throttle = 0;
      c.brake = Math.max(0, Math.min(1, -err * 0.12));
    }
    c.handbrake = 0;
    if (vMax > 2 && speed < 0.6) this.stuck += dt;
    else this.stuck = 0;
    if (this.stuck > 7) {
      this.wrecked = true;
      this.why = 'stuck';
    }
  }

  /** Speed for the junctions coming up: slow down for the end of a side road, wait there for a gap, and let crossing cars from the right go first. */
  private junction(dt: number, others: Vehicle[]): number {
    const v = this.v,
      f = v.frame,
      L = this.lane;
    const vx = v.vel[0]!,
      vz = v.vel[2]!;
    let vMax = 1e9;
    const left = L.closed ? 1e9 : (L.n - 8 - this.idx) * 2;
    let wait = false;
    if (left < 90) {
      vMax = Math.sqrt(5.5 * 5.5 + 2 * 2 * Math.max(0, left - 4));
      if (left < 34 && this.waited < this.patience) {
        // Anyone who will be at the mouth of this road in the next seconds, other than cars in our own queue.
        const ex = this.pt(L.n - 4, 0),
          ez = this.pt(L.n - 4, 2);
        for (const o of others) {
          if (o === v) continue;
          const ox = o.vel[0]!,
            oz = o.vel[2]!,
            s2 = ox * ox + oz * oz;
          if (s2 < 2.5) continue;
          const rx = ex - o.frame.ox,
            rz = ez - o.frame.oz;
          if ((o.frame.fx * f.fx + o.frame.fz * f.fz) > 0.75 && Math.abs((o.frame.ox - f.ox) * f.rx + (o.frame.oz - f.oz) * f.rz) < 3) continue;
          const t = Math.max(0, Math.min(5, (rx * ox + rz * oz) / s2));
          if (Math.hypot(rx - ox * t, rz - oz * t) < 9) wait = true;
        }
      }
    }
    if (wait) {
      vMax = Math.min(vMax, Math.sqrt(2 * 2.4 * Math.max(0, left - 6)));
      if (v.fwdSpeed < 1.5) this.waited += dt;
    } else if (left > 90) this.waited = 0;
    // Crossing paths: whoever has the other on the right gives way.
    for (const o of others) {
      if (o === v) continue;
      const rx = o.frame.ox - f.ox,
        rz = o.frame.oz - f.oz;
      const d = Math.hypot(rx, rz);
      if (d > 60 || Math.abs(o.frame.oy - f.oy) > 3) continue;
      const along = o.frame.fx * f.fx + o.frame.fz * f.fz;
      if (along > 0.8 || along < -0.8 || rx * f.rx + rz * f.rz < 0) continue;
      const wx = o.vel[0]! - vx,
        wz = o.vel[2]! - vz,
        w2 = wx * wx + wz * wz;
      if (w2 < 4) continue;
      const t = -(rx * wx + rz * wz) / w2;
      if (t > 0 && t < 4 && Math.hypot(rx + wx * t, rz + wz * t) < 4.5) vMax = Math.min(vMax, Math.max(0, d - 11) * 0.5);
    }
    return vMax;
  }

  /** At the end of an open lane, continue onto a lane that starts nearby heading roughly our way. */
  private switchLane(): boolean {
    const f = this.v.frame;
    let best: Lane | null = null,
      bi = 0,
      bs = 1e9;
    for (const L of this.lanes) {
      if (L === this.lane) continue;
      for (let i = 0; i < L.n - 20; i += 2) {
        const dx = L.pts[i * 3]! - f.ox,
          dz = L.pts[i * 3 + 2]! - f.oz;
        const d = Math.hypot(dx, dz);
        if (d > 30 || d < 4 || Math.abs(L.pts[i * 3 + 1]! - f.oy) > 3.5) continue;
        const ahead = (dx * f.fx + dz * f.fz) / d;
        if (ahead < 0.3) continue;
        const j = Math.min(L.n - 1, i + 3);
        const hx = L.pts[j * 3]! - L.pts[i * 3]!,
          hz = L.pts[j * 3 + 2]! - L.pts[i * 3 + 2]!;
        const hl = Math.hypot(hx, hz) || 1;
        const align = (hx * f.fx + hz * f.fz) / hl;
        // The lane must carry on away from us (no joining a lane that runs back towards the car).
        const away = (hx * dx + hz * dz) / (hl * d);
        if (align < -0.3 || away < 0.25) continue;
        const score = d * (2 - align);
        if (score < bs) {
          bs = score;
          best = L;
          bi = i;
        }
      }
    }
    if (!best) return false;
    this.lane = best;
    this.idx = bi;
    this.turning = 7;
    this.waited = 0;
    this.cruise = best.speed * (0.88 + Math.random() * 0.2);
    return true;
  }
}
