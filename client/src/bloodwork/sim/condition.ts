/**
 * How a person is doing: a few plain numbers that decide what they can still do and how they react.
 *
 * This is game bookkeeping. A hit's path is tested against the coarse internal volumes in body.ts to tell a
 * graze from something serious; the result changes leg / arm use, wind, wakefulness and stamina. Nothing
 * here is a medical model, and none of it is shown to the player beyond a one-word summary.
 */
import { Vector3 } from 'three';
import { LEGS, PARTS, isArm, isLeg, regionOf, type Body, type Region, type Volume } from './body';
import { clamp01, damp } from './math';

export interface Hit {
  kind: 'shot' | 'blunt' | 'blast' | 'blade';
  part: number;
  region: Region;
  /** World point and travel direction. */
  point: Vector3;
  dir: Vector3;
  /** N·s and joules delivered. */
  momentum: number;
  energy: number;
  /** 0…1: how serious, after looking at what the path crosses. */
  severity: number;
  through: Volume['id'][];
  /** 0…1: how hard it knocks them about, whatever it damages. */
  jolt: number;
  /** Radius of the hole made going in and coming out (m; 0 = none), where it comes out, and how much it tears away. */
  hole: number;
  out: number;
  outPart: number;
  tear: number;
  /** Projectiles of one trigger pull share a number. */
  salvo: number;
}
export type Status = 'steady' | 'shaken' | 'hurt' | 'badly hurt' | 'unresponsive';

export class Condition {
  /** What each leg / arm can do, 1 = everything. */
  readonly leg: [number, number] = [1, 1];
  readonly arm: [number, number] = [1, 1];
  /** Awake 1 … out 0. */
  awake = 1;
  /** Breath and core strength. */
  wind = 1;
  pain = 0;
  /** Blood on its way out (share per second, from the wounds) and what that does to them. */
  drain = 0;
  stamina = 1;
  /** Down for good unless treated. */
  gone = false;
  knocked = 0;
  hits = 0;
  /** Limbs that are no longer there: legs, arms. */
  readonly lostLeg: [boolean, boolean] = [false, false];
  readonly lostArm: [boolean, boolean] = [false, false];
  headless = false;
  /** With one leg gone: willing and able to try the other one. */
  hops = false;
  /** Everything that has gone into the head so far: many small hits add up. */
  private brain = 0;

  constructor(readonly body: Body) {}

  /** Work out what a straight path through a part crosses. */
  trace(part: number, a: Vector3, b: Vector3, reach = 0): Volume['id'][] {
    const out: Volume['id'][] = [];
    for (const v of this.body.volumes) if (v.part === part && !out.includes(v.id) && gap(a, b, v.a, v.b) < v.r + (v.id === 'vessel' ? reach : v.id === 'heart' ? reach * 0.4 : 0)) out.push(v.id);
    return out;
  }
  region(part: number, local: Vector3): Region {
    return regionOf(part, local, this.body);
  }

  take(h: Hit, resist = 1): void {
    this.hits++;
    const s = h.severity / resist;
    this.pain = clamp01(this.pain + s * 0.55);
    const p = PARTS[h.part]!;
    const has = (id: Volume['id']): boolean => h.through.includes(id);
    if (isLeg(h.part)) {
      const k = p.side === 1 ? 0 : 1;
      this.leg[k] = clamp01(this.leg[k] - s * (has('longbone') || has('joint') ? 0.95 : 0.42) * (h.part === LEGS[k][2] ? 0.7 : 1));
    } else if (isArm(h.part)) {
      const k = p.side === 1 ? 0 : 1;
      this.arm[k] = clamp01(this.arm[k] - s * (has('longbone') || has('joint') ? 0.95 : 0.45));
    } else if (h.region === 'head' || h.region === 'neck') {
      if (h.kind === 'shot' || h.kind === 'blade') {
        this.brain += s;
        if (has('skull') || has('spine') || s > 0.8 || this.brain > 0.7) (this.awake = 0), (this.gone = true);
        else this.knocked = Math.max(this.knocked, 6 * s);
      } else if (s > 0.62) this.knocked = Math.max(this.knocked, 4 + 14 * (s - 0.62));
    } else {
      this.wind = clamp01(this.wind - s * (h.region === 'chest' ? 0.5 : 0.38));
      if (has('spine') && h.kind === 'shot') for (const k of [0, 1] as const) this.leg[k] *= 1 - 0.6 * s;
      if (h.region === 'hip' && has('pelvis')) {
        const k = h.point.x === 0 ? 0 : this.side(h);
        this.leg[k] = clamp01(this.leg[k] - s * 0.6);
      }
    }
  }
  private side(h: Hit): 0 | 1 {
    return h.part >= 0 && h.dir.x > 0 ? 0 : 1;
  }

  step(dt: number): void {
    if (this.gone) {
      this.awake = Math.max(0, this.awake - dt * 0.8);
      return;
    }
    this.stamina = clamp01(this.stamina - this.drain * dt * 1.7);
    this.knocked = Math.max(0, this.knocked - dt);
    this.pain += (0.12 * (1 - Math.min(...this.leg, ...this.arm, this.wind)) - this.pain) * damp(0.09, dt);
    if (this.drain < 0.004) this.wind += (Math.max(this.wind, 0.75) - this.wind) * damp(0.12, dt);
    const want = this.knocked > 0 ? 0 : clamp01((this.stamina - 0.12) / 0.38);
    this.awake += (want - this.awake) * damp(want < this.awake ? 4 : 0.7, dt);
    if (this.stamina <= 0.12) this.gone = true;
  }

  /** Dressed wounds: no further loss, some strength back; `full` = as new. */
  treat(full: boolean): void {
    this.drain = 0;
    if (this.headless) return;
    if (full) {
      this.leg[0] = this.leg[1] = this.arm[0] = this.arm[1] = this.wind = this.stamina = 1;
      this.pain = 0;
      this.hits = 0;
      this.gone = false;
      this.knocked = this.brain = 0;
    } else {
      this.pain *= 0.4;
      this.wind = Math.max(this.wind, 0.7);
      for (const l of [this.leg, this.arm]) for (const k of [0, 1] as const) l[k] = Math.max(l[k], 0.45);
      if (this.gone && this.stamina > 0) this.gone = false;
      this.stamina = Math.max(this.stamina, 0.6);
    }
    for (const k of [0, 1] as const) {
      if (this.lostLeg[k]) this.leg[k] = 0;
      if (this.lostArm[k]) this.arm[k] = 0;
    }
  }
  get canStand(): boolean {
    if (this.oneLeg) return this.hops && this.awake > 0.5 && Math.max(this.leg[0], this.leg[1]) > 0.5 && this.wind > 0.3 && this.stamina > 0.37;
    return this.awake > 0.45 && !this.lostLeg[0] && Math.max(this.leg[0], this.leg[1]) > 0.3 && this.wind > 0.12 && this.stamina > 0.38;
  }
  /** Exactly one leg is (partly) gone. */
  get oneLeg(): boolean {
    return this.lostLeg[0] !== this.lostLeg[1];
  }
  get status(): Status {
    if (this.awake < 0.25) return 'unresponsive';
    const worst = Math.min(this.leg[0], this.leg[1], this.arm[0], this.arm[1], this.wind, this.stamina);
    return worst < 0.4 ? 'badly hurt' : worst < 0.85 ? 'hurt' : this.pain > 0.15 || this.hits ? 'shaken' : 'steady';
  }
}

/** Distance between two segments. */
function gap(p0: Vector3, p1: Vector3, q0: Vector3, q1: Vector3): number {
  const u = p1.clone().sub(p0), v = q1.clone().sub(q0), w = p0.clone().sub(q0);
  const a = u.dot(u), b = u.dot(v), c = v.dot(v), d = u.dot(w), e = v.dot(w), D = a * c - b * b;
  let s = D < 1e-9 ? 0 : clamp01((b * e - c * d) / D);
  const t = c < 1e-9 ? 0 : clamp01((b * s + e) / c);
  s = a < 1e-9 ? 0 : clamp01((b * t - d) / a);
  return w.addScaledVector(u, s).addScaledVector(v, -t).length();
}
