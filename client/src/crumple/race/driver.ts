/**
 * Race AI. Follows the racing line with a speed profile worked out for its own car, brakes for
 * corners, looks for room to pass, gives way side by side, steers round wrecks, and gets itself
 * out of trouble (reverse, then a recovery).
 */
import type { Vehicle } from '../sim/vehicle';
import { gripAt } from '../sim/vehicle';
import { brakeBack, lateral, nearest, speedProfile, type Circuit } from './circuits';
import type { RacerState } from './rules';

/** How firmly the driver corrects the difference between the turn asked for and the one the car makes. */
const TURN_GAIN = 1.2;
/** Seconds without getting any further before a driver asks to be put back on the road. */
const PATIENCE = 9;

const wrapS = (c: Circuit, d: number): number => (d > c.length / 2 ? d - c.length : d < -c.length / 2 ? d + c.length : d);

export class RaceDriver {
  readonly v: Vehicle;
  readonly c: Circuit;
  /** 0.8 = easy … 1 = quick. */
  readonly skill: number;
  readonly profile: Float32Array;
  /** The driver asks to be put back on the road. */
  wantsRecovery = false;
  near = -1;
  lat = 0;
  /** Lateral offset asked for on top of the racing line, and the spot being held while passing. */
  private side = 0;
  private stuck = 0;
  private lastErr = 0;
  private drift = 0;
  private reversing = 0;
  private tries = 0;
  private lost = 0;
  private furthest = -1e9;
  private idle = 0;
  private react: number;
  private seed: number;
  private lapse = 0;
  private lapseIn = 8;
  /** Why the car is doing what it does (tests, debug). */
  mood: 'line' | 'pass' | 'follow' | 'reverse' = 'line';

  constructor(v: Vehicle, c: Circuit, skill: number, seed: number) {
    this.v = v;
    this.c = c;
    this.skill = skill;
    this.seed = (seed * 7919 + 17) >>> 0;
    this.react = 0.12 + this.rnd() * 0.3;
    const dirt = c.def.surface !== 'asphalt';
    // Packed snow holds a little over half of what dirt does.
    const slick = c.def.surface === 'snow' ? 0.56 : 1;
    const mu = v.spec.grip * v.spec.bite * (dirt ? 0.49 : 0.83) * slick * (0.62 + 0.38 * skill);
    this.profile = speedProfile(c, mu, (dirt ? 0.34 * slick : 0.7) * (0.6 + 0.4 * skill), (v.spec.vmax / 3.6) * 0.985, gripAt);
    // Crests and dips: slow enough to stay on the wheels, or, on a tabletop, to land on the far slope.
    if (dirt) {
      const p = this.profile;
      const at = (i: number) => c.y[(i + c.n * 2) % c.n]!;
      for (let i = 0; i < c.n; i++) {
        const lip = (at(i) - (at(i - 3) + at(i + 3)) / 2) / 18;
        const wide = (at(i) - (at(i - 7) + at(i + 7)) / 2) / 98;
        let cap = 1e9;
        if (lip > 0.0045) cap = 22 + 5 * skill;
        else if (wide > 0) cap = Math.sqrt(10 / wide);
        else cap = Math.sqrt(16 / Math.max(1e-6, -wide));
        for (let k = 0; k < 8; k++) p[(i + c.n - k) % c.n] = Math.min(p[(i + c.n - k) % c.n]!, cap);
      }
      brakeBack(c, p, 0.34 * slick * 9.81, mu * 9.81, gripAt);
    }
    v.autoReverse = false;
    v.tcs = v.abs = v.esc = true;
  }

  private rnd(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /** After a recovery or a restart. */
  reset(): void {
    this.near = -1;
    this.side = 0;
    this.stuck = this.reversing = this.tries = this.lost = this.idle = 0;
    this.furthest = -1e9;
    this.wantsRecovery = false;
    this.v.steerAngle = 0;
    if (this.v.gear < 1) this.v.gear = 1;
  }

  update(dt: number, me: RacerState, others: readonly Vehicle[], live: boolean): void {
    const v = this.v,
      c = this.c,
      f = v.frame,
      k = v.ctl;
    k.handbrake = 0;
    this.near = nearest(c, f.ox, f.oz, this.near);
    this.lat = lateral(c, this.near, f.ox, f.oz);
    if (!live) {
      k.throttle = 0;
      k.brake = 1;
      v.steerAngle = 0;
      return;
    }
    if (this.react > 0) {
      this.react -= dt;
      k.brake = 1;
      return;
    }
    if (me.finish !== null) return this.coolDown();
    const speed = Math.max(0, v.fwdSpeed);
    const dirt = c.def.surface !== 'asphalt';
    const i = this.near;
    const lim = c.halfW - 1.25;

    // Small lapses: now and then a driver runs a little wide or brakes a touch late.
    this.lapseIn -= dt;
    if (this.lapseIn < 0) {
      this.lapseIn = 6 + this.rnd() * 14;
      this.lapse = (1 - this.skill) * (this.rnd() - 0.35) * 3;
    }
    this.lapse *= 1 - dt * 0.4;

    const line = c.line[i]!;
    let want = this.lapse;
    let cap = 1e9;
    this.mood = 'line';
    for (const o of others) {
      if (o === v) continue;
      const q = o.frame;
      if (Math.abs(q.ox - f.ox) + Math.abs(q.oz - f.oz) > 140) continue;
      const oi = nearest(c, q.ox, q.oz, i);
      const ds = wrapS(c, c.s[oi]! - c.s[i]!);
      if (ds < -7 || ds > 90) continue;
      const olat = lateral(c, oi, q.ox, q.oz);
      if (Math.abs(olat) > c.halfW + 3) continue;
      const ov = q.fx * c.tx[oi]! + q.fz * c.tz[oi]! > 0 ? o.fwdSpeed : -o.fwdSpeed;
      const closing = speed - ov;
      const need = (v.spec.track + o.spec.track) / 2 + 0.95;
      const gap = olat - this.lat;
      if (Math.abs(ds) < 5.4) {
        // Side by side: keep to our half.
        if (Math.abs(gap) < need + 0.4) {
          const away = gap > 0 ? olat - need - 0.25 : olat + need + 0.25;
          want = Math.max(-lim, Math.min(lim, away)) - line;
          this.mood = 'pass';
        }
        continue;
      }
      if (ds < 0) continue;
      const ttc = ds / Math.max(0.5, closing);
      const mine = Math.max(-lim, Math.min(lim, c.line[oi]! + this.side));
      const inWay = Math.abs(olat - mine) < need;
      if (!inWay || (ttc > 3.2 && ds > 16)) continue;
      // Pass on the side with room, preferring the way we already lean and the inside of the bend.
      const right = olat + need + 0.3,
        left = olat - need - 0.3;
      const canR = right <= lim,
        canL = left >= -lim;
      const inside = c.curv[(oi + 12) % c.n]! * 60;
      const costR = Math.abs(right - this.lat) - inside - (this.side > 0.5 ? 1.5 : 0);
      const costL = Math.abs(left - this.lat) + inside - (this.side < -0.5 ? 1.5 : 0);
      if (canR && (!canL || costR < costL)) want = right - c.line[oi]!;
      else if (canL) want = left - c.line[oi]!;
      this.mood = canR || canL ? 'pass' : 'follow';
      const settled = Math.abs(this.lat - (line + want)) < 1;
      // Don't drive into the back of it while there is no way round yet.
      if ((!canR && !canL) || !settled) {
        const room = Math.max(0, ds - 5.6);
        cap = Math.min(cap, Math.max(0, ov) + Math.sqrt(2 * 5.5 * room) * 0.85);
        if (!canR && !canL) this.mood = 'follow';
      }
    }
    this.side += Math.max(-dt * 4.2, Math.min(dt * 4.2, want - this.side));

    // Aim at a point on the (shifted) line some way ahead.
    const look = 5.5 + speed * 0.42;
    let j = i;
    while (wrapS(c, c.s[j]! - c.s[i]!) < look) {
      j = (j + 1) % c.n;
      if (j === i) break;
    }
    const tl = Math.max(-lim, Math.min(lim, c.line[j]! + this.side));
    const gx = c.x[j]! - c.tz[j]! * tl - f.ox,
      gz = c.z[j]! + c.tx[j]! * tl - f.oz;
    const ahead = gx * f.fx + gz * f.fz,
      right = gx * f.rx + gz * f.rz;
    const dist = Math.max(3, Math.hypot(ahead, right));
    const alpha = Math.atan2(right, ahead);
    const wb = v.spec.rearAxle - v.spec.frontAxle;
    // Ask for a rate of turn, and steer by how far the car is from it: quick to answer, no weaving.
    const vq = Math.max(6, speed);
    const turn = (2 * speed * Math.sin(alpha)) / dist;
    const fq = v.st.refs.front[1]! * 3,
      rq = v.st.refs.rear[1]! * 3;
    const yaw = ((v.vel[fq]! - v.vel[rq]!) * f.rx + (v.vel[fq + 1]! - v.vel[rq + 1]!) * f.ry + (v.vel[fq + 2]! - v.vel[rq + 2]!) * f.rz) / wb;
    let steer = Math.atan((wb * turn) / vq) * (1 + (speed * speed) / 4200) + (Math.max(-0.5, Math.min(0.5, turn - yaw)) * wb * TURN_GAIN) / vq;
    // Catch slides: turn toward where the car is actually going.
    const cx = v.vel;
    const r0 = v.st.refs.rear[1]! * 3;
    const slip = speed > 5 ? Math.atan2(cx[r0]! * f.rx + cx[r0 + 2]! * f.rz, Math.max(2, cx[r0]! * f.fx + cx[r0 + 2]! * f.fz)) : 0;
    if (Math.abs(slip) > 0.05) steer += (slip - Math.sign(slip) * 0.05) * 0.8;
    const lock = (v.spec.steerLock * Math.PI) / 180;
    // More lock than the front tires can use only scrubs speed off and runs wide.
    if (speed > 9) {
      const f0 = v.st.refs.front[1]! * 3;
      const beta = Math.atan2(cx[f0]! * f.rx + cx[f0 + 2]! * f.rz, Math.max(2, cx[f0]! * f.fx + cx[f0 + 2]! * f.fz));
      const most = dirt ? 0.24 : 0.17;
      steer = Math.max(beta - most, Math.min(beta + most, steer));
    }
    steer = Math.max(-lock, Math.min(lock, steer));

    // Speed: the profile a moment ahead, less when off line or sliding.
    let target = 1e9;
    const horizon = speed * 0.14;
    for (let q = i, d = 0; d <= horizon + 0.1; q = (q + 1) % c.n, d += 2) target = Math.min(target, this.profile[q]!);
    const offLine = Math.abs(this.lat - (line + this.side));
    if (Math.abs(this.lat) > c.halfW + 0.5) target = Math.min(target, 15);
    else target *= 1 - Math.min(0.12, Math.max(0, offLine - 1.2) * 0.03);
    // Running wide: the tires are past their best, so lift until the car comes back.
    const err = this.lat - (line + this.side);
    const drift = ((Math.abs(err) - Math.abs(this.lastErr)) / dt) * 0.25 + this.drift * 0.75;
    this.drift = drift;
    this.lastErr = err;
    const wide = Math.max(0, Math.min(1, (Math.abs(err) - 0.5) * 0.8)) * Math.max(0, Math.min(1, (drift - 0.4) / 2));
    if (Math.abs(this.lat) > c.halfW * 0.45 && Math.sign(err) === Math.sign(this.lat)) target = Math.min(target, speed * (1 - 0.07 * wide) + (1 - wide) * 40);
    target = Math.min(target, cap);
    if (Math.abs(alpha) > 0.9) target = Math.min(target, 7);
    if (Math.abs(slip) > 0.3) target = Math.min(target, speed * 0.9);
    const e = target - v.fwdSpeed;
    k.throttle = e > 0 ? Math.min(1, 0.25 + e * 0.6) : e > -0.6 ? 0.2 : 0;
    k.brake = e < -0.8 ? Math.min(1, (-e - 0.8) * 0.22) : 0;
    // Smooth power out of corners.
    k.throttle *= 1 - Math.min(0.6, Math.max(0, Math.abs(v.steer) * 1.1 - 0.35)) * (v.spec.drive === 'fwd' ? 0.4 : 0.8);

    // Still rolling backwards out of a spin: stop first.
    if (this.reversing <= 0 && v.fwdSpeed < -2.5) {
      k.throttle = 0;
      k.brake = 1;
    }

    // Trouble.
    if (me.progress > this.furthest + 4) {
      this.furthest = me.progress;
      this.idle = 0;
    } else this.idle += dt;
    if (this.reversing > 0) {
      this.reversing -= dt;
      this.mood = 'reverse';
      v.gear = -1;
      // Reverse gear swaps the pedals in the automatic box.
      k.brake = 0.75;
      k.throttle = 0;
      steer = -Math.sign(alpha || 1) * lock * 0.8;
      if (this.reversing <= 0) {
        v.gear = 1;
        k.brake = 1;
      }
    } else {
      if (v.gear === -1) v.gear = 1;
      const blocked = Math.abs(v.fwdSpeed) < 1.2 && target > 3;
      this.stuck = blocked ? this.stuck + dt : Math.max(0, this.stuck - dt * 2);
      if (speed > 8) this.tries = 0;
      if (this.stuck > 1.6) {
        this.stuck = 0;
        this.tries++;
        this.reversing = 1.5;
      }
    }
    const flipped = f.uy < 0.25;
    const away = Math.abs(this.lat) > c.halfW + 14;
    this.lost = flipped || away ? this.lost + dt : 0;
    if (this.tries >= 3 || this.lost > 2.2 || this.idle > PATIENCE || v.wheels.filter((w) => w.detached).length > 1) this.wantsRecovery = true;
    v.steerAngle = steer;
    // The same turn-in help a player gets.
    v.steerYaw = turn;
  }

  /** Home: ease off and keep to the side. */
  private coolDown(): void {
    const v = this.v;
    const c = this.c,
      f = v.frame;
    const lim = c.halfW - 1.4;
    let j = this.near;
    const look = 8 + Math.max(0, v.fwdSpeed) * 0.5;
    while (wrapS(c, c.s[j]! - c.s[this.near]!) < look) j = (j + 1) % c.n;
    const gx = c.x[j]! - c.tz[j]! * lim - f.ox,
      gz = c.z[j]! + c.tx[j]! * lim - f.oz;
    v.steerAngle = Math.max(-0.4, Math.min(0.4, Math.atan2(gx * f.rx + gz * f.rz, gx * f.fx + gz * f.fz)));
    const t = Math.min(16, this.profile[this.near]! * 0.7);
    v.ctl.throttle = v.fwdSpeed < t - 1 ? 0.4 : 0;
    v.ctl.brake = v.fwdSpeed > t + 2 ? 0.35 : 0;
  }
}
