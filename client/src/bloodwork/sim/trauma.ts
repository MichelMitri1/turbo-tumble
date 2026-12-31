/**
 * Damage to flesh: holes and what runs out of them, how much of a limb is left, and when it comes off.
 *
 * Film rules, not medicine. Every hole has a size, a depth and a flow; holes that meet become one bigger hole; a hole
 * through one of the coarse "vessel" volumes in body.ts spurts with the pulse. What a round tears adds up per part until
 * the part gives way. Blood lost feeds back into Condition, which decides who can still stand.
 */
import { Vector3 } from 'three';
import { isArm, isLeg, N, P, PARTS, type Body } from './body';
import type { Hit } from './condition';
import { clamp, clamp01, smooth } from './math';
import type { Cut } from './cut';
import type { SkinHit } from './rig';

export type HoleKind = 'in' | 'out' | 'slit' | 'stump';
export interface Hole {
  id: number;
  part: number;
  /** Rig joint that carries the spot. */
  joint: number;
  /** Bind-pose position and outward normal (world axes of the bind pose). */
  rest: Vector3;
  normal: Vector3;
  /** Long axis of a slit, bind pose. */
  along: Vector3 | null;
  r: number;
  deep: number;
  kind: HoleKind;
  /** Share of all blood lost per second at full pressure. */
  flow: number;
  /** 0…1: how strongly it spurts. */
  art: number;
  age: number;
  /** Someone's hand is on it. */
  held: boolean;
  dressed: boolean;
}
export const MAX_HOLES = 20;
/** Widest a hole gets (m), by region. */
const WIDEST = (i: number): number => (i === P.head ? 0.052 : i <= P.chest ? 0.088 : PARTS[i]!.id.startsWith('thigh') ? 0.05 : isLeg(i) ? 0.038 : 0.03);
/** How much tearing a part takes before it comes off. The trunk never does. */
const TOUGH: Record<string, number> = { head: 1.15, uarm: 1, farm: 0.8, hand: 0.55, thigh: 1.55, shin: 1.1, foot: 0.75 };
export const toughness = (i: number): number => TOUGH[PARTS[i]!.id.replace(/[LR]$/, '')] ?? Infinity;

/** 0, 1 arms, 2, 3 legs, −1 anything else. */
const limb = (part: number): number => (isLeg(part) || isArm(part) ? (isLeg(part) ? 2 : 0) + (PARTS[part]!.side > 0 ? 0 : 1) : -1);
const UPPER = new Set<number>([P.thighL, P.thighR, P.uarmL, P.uarmR]), _sum = [0, 0, 0, 0], _most = [0, 0, 0, 0], _off = [0, 0, 0, 0];

export class Trauma {
  readonly holes: Hole[] = [];
  readonly cuts: Cut[] = [];
  readonly torn = new Float32Array(N);
  /** 1 = all of it, and how hard the heart still pushes. */
  blood = 1;
  pump = 1;
  /** Where in the heartbeat they are, 0…1, and the push at this instant. */
  phase = 0;
  pulse = 0;
  rate = 70;
  /** Bumped whenever a hole appears or changes size. */
  version = 0;
  private id = 1;
  /** No limb loss, smaller wounds (the "reduced" setting). */
  mild = false;

  constructor(readonly body: Body) {}

  private put(part: number, joint: number, rest: Vector3, normal: Vector3, r: number, kind: HoleKind, flow: number, art: number, along: Vector3 | null = null): Hole {
    this.version++;
    const most = WIDEST(part);
    if (kind === 'in' || kind === 'out') {
      // Holes that meet run into each other.
      for (const o of this.holes) {
        if (o.part !== part || o.kind === 'slit' || o.kind === 'stump' || o.normal.dot(normal) < 0.1) continue;
        if (o.rest.distanceTo(rest) > (o.r + r) * 1.25 + 0.007) continue;
        const a = o.r * o.r, b = r * r;
        o.rest.multiplyScalar(a / (a + b)).addScaledVector(rest, b / (a + b));
        o.normal.multiplyScalar(a).addScaledVector(normal, b).normalize();
        o.r = Math.min(most, Math.sqrt(a + b) * 1.16);
        o.deep = Math.min(most * 0.9, Math.max(o.deep, o.r * 0.85));
        o.flow = Math.min(0.12, o.flow + flow * 1.2);
        o.art = Math.max(o.art, art);
        o.age = Math.min(o.age, 0.5);
        o.dressed = false;
        return o;
      }
    }
    const h: Hole = { id: this.id++, part, joint, rest: rest.clone(), normal: normal.clone(), along: along?.clone() ?? null, r: Math.min(most, r), deep: Math.min(most, r) * (r > 0.012 ? 0.8 : 1), kind, flow, art, age: 0, held: false, dressed: false };
    if (this.holes.length >= MAX_HOLES) {
      // The least of them makes room.
      let w = 0;
      for (let k = 1; k < this.holes.length; k++) if (score(this.holes[k]!) < score(this.holes[w]!)) w = k;
      this.holes.splice(w, 1);
    }
    this.holes.push(h);
    return h;
  }

  /** A projectile, blade or splinter. Returns whether the part has had all it can take. */
  add(h: Hit, skin: SkinHit): { gives: boolean; vessel: boolean } {
    const k = this.mild ? 0.55 : 1, vessel = h.through.includes('vessel'), heart = h.through.includes('heart');
    const limb = isArm(h.part) || isLeg(h.part), neck = h.region === 'neck';
    const flow = (r: number): number => 0.0034 * Math.pow(r / 0.0055, 1.35) * (limb ? 0.8 : 1);
    const art = heart ? 0.75 : vessel ? (neck ? 1 : isLeg(h.part) ? 0.9 : h.part <= P.chest ? 0.6 : 0.7) : 0;
    const lost = heart ? 0.16 : vessel ? (neck ? 0.05 : 0.026) : 0;
    const r = h.hole * k;
    if (h.kind === 'blade') {
      const along = new Vector3(0.35, 1, 0.2).addScaledVector(skin.restNormal, -skin.restNormal.y).normalize();
      along.applyAxisAngle(skin.restNormal, h.point.x * 40 + this.id);
      this.put(h.part, skin.joint, skin.rest, skin.restNormal, r, 'slit', flow(r) * 0.8 + lost, art, along);
    } else {
      this.put(h.part, skin.joint, skin.rest, skin.restNormal, r, 'in', flow(r) * 0.6 + lost * 0.5, art * 0.8);
      if (skin.exit && h.out > 0) this.put(h.outPart, skin.exit.joint, skin.exit.rest, skin.exit.restNormal, h.out * k, 'out', flow(h.out * k) * 0.8 + lost * 0.5, art);
    }
    if (this.mild) return { gives: false, vessel };
    const bone = h.through.includes('longbone') || h.through.includes('joint') || h.through.includes('skull') ? 1.25 : 0.9;
    const i = h.part;
    this.torn[i]! += h.tear * bone;
    return { gives: this.torn[i]! >= toughness(i), vessel };
  }
  /** What is left where something came off. */
  stump(c: Cut, joint: number): Hole {
    for (let k = this.holes.length - 1; k >= 0; k--) {
      const o = this.holes[k]!;
      // Holes that went with the piece, or were where the cut is now.
      if (o.part === c.part && Math.abs(_a.subVectors(o.rest, c.at).dot(c.n)) < o.r + 0.03) this.holes.splice(k, 1);
    }
    const leg = isLeg(c.part), head = c.part === P.head;
    return this.put(c.holds, joint, c.at, c.n, 0.03, 'stump', head ? 0.11 : leg ? 0.055 : 0.036, head ? 1 : leg ? 0.95 : 0.8);
  }

  step(dt: number, gone: boolean, pain: number): number {
    const low = smooth(0.42, 0.85, this.blood);
    if (gone) this.pump *= Math.exp(-dt / 3.2);
    else this.pump += (0.35 + 0.65 * low - this.pump) * Math.min(1, dt * 2);
    this.rate = 72 + 62 * clamp01(pain) + 45 * (1 - low);
    this.phase = (this.phase + (dt * this.rate) / 60) % 1;
    // A sharp push, then a run-off.
    const x = this.phase;
    this.pulse = this.pump < 0.03 ? 0 : this.pump * (x < 0.12 ? smooth(0, 0.12, x) : Math.exp(-(x - 0.12) * 4.6));
    let out = 0;
    _sum.fill(0);
    _most.fill(0);
    _off.fill(0);
    for (const h of this.holes) {
      h.age += dt;
      // Small ones close up by themselves.
      if (h.art < 0.1 && h.r < 0.012) h.flow *= Math.exp(-dt / 45);
      // Torn-through vessels of a limb draw back and clamp down: a flood at first, then a steady loss.
      if (h.kind === 'stump' && h.part !== P.head && h.part !== P.chest) h.flow += (Math.min(h.flow, 0.009) - h.flow) * (1 - Math.exp(-dt / 3));
      const l = limb(h.part);
      if (l < 0 || h.dressed) continue;
      if (h.kind === 'stump') _off[l] = 1;
      else (_sum[l]! += h.flow), (_most[l] = Math.max(_most[l]!, UPPER.has(h.part) ? 0.02 : 0.011));
    }
    // What weakens them: the same for an open arm or leg, however many holes (next to a stump they hardly matter). It goes on looking as bad as it did.
    for (const h of this.holes) {
      if (h.dressed) continue;
      const l = h.kind === 'stump' ? -1 : limb(h.part), k = l < 0 ? 1 : Math.min(1, (_off[l] ? 0.003 : _most[l]!) / Math.max(1e-6, _sum[l]!));
      out += h.flow * (h.held ? 0.45 : 1) * (k + (1 - k) * Math.exp(-h.age / 0.8));
    }
    out *= gone ? this.pump : 0.35 + 0.65 * this.pump;
    this.blood = clamp(this.blood - out * dt, 0, 1);
    return out;
  }
  dress(full: boolean): void {
    this.version++;
    if (!full) {
      for (const h of this.holes) (h.dressed = true), (h.flow *= 0.02), (h.art = 0);
      return;
    }
    for (let i = this.holes.length - 1; i >= 0; i--) if (this.holes[i]!.kind !== 'stump') this.holes.splice(i, 1);
      else (this.holes[i]!.dressed = true), (this.holes[i]!.flow = 0), (this.holes[i]!.art = 0);
    this.torn.fill(0);
    this.blood = 1;
    this.pump = 1;
  }
}
const score = (h: Hole): number => h.r * 40 + h.art * 2 + (h.kind === 'stump' ? 50 : 0) - h.age * 0.01;
const _a = new Vector3();
