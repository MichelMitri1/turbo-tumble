/**
 * Projectiles are flown, not teleported: each has a position and a velocity and sweeps the stretch it covers
 * in a physics step, so nothing is skipped however fast it goes. People are found by their collision hulls
 * first, then the exact spot comes from the skin that is actually drawn.
 *
 * What a hit is worth (severity) is a gameplay scale: energy against a reference, times what the path
 * crosses in the coarse internal volumes. It is not a wound model.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import type { Actor } from './actor';
import { P, PARTS, isArm, isLeg, regionOf } from './body';
import { partOfJoint } from './cut';
import type { Hit } from './condition';
import { charBit, groups, LAYER, SURFACE, type Level, type Prop, type Surface } from './level';
import { clamp, clamp01 } from './math';
import type { HitSkin, SkinHit } from './rig';

export interface Round {
  /** kg, m/s, drag per metre. */
  mass: number;
  v: number;
  drag: number;
  pellets: number;
  spread: number;
  /** Fraction of energy kept after going right through a limb / a trunk. */
  through: number;
  /** N·s the body is made to feel per projectile. Far more than its real momentum: this is the cinema's shotgun. */
  punch: number;
  /** 0…1, how hard it knocks someone about. */
  jolt: number;
  /** Radius of the hole going in and coming out (m), and how much of a forearm's worth of flesh and bone it takes. */
  hole: number;
  out: number;
  tear: number;
}
export const ROUNDS = {
  pistol: { mass: 0.008, v: 360, drag: 0.0022, pellets: 1, spread: 0.004, through: 0.35, punch: 10, jolt: 0.16, hole: 0.0055, out: 0.009, tear: 0.13 },
  heavy: { mass: 0.0194, v: 450, drag: 0.0024, pellets: 1, spread: 0.004, through: 0.5, punch: 34, jolt: 0.55, hole: 0.0095, out: 0.027, tear: 0.46 },
  smg: { mass: 0.008, v: 390, drag: 0.0022, pellets: 1, spread: 0.009, through: 0.35, punch: 9, jolt: 0.14, hole: 0.0055, out: 0.009, tear: 0.12 },
  shot: { mass: 0.0035, v: 390, drag: 0.006, pellets: 9, spread: 0.034, through: 0.1, punch: 30, jolt: 0.16, hole: 0.0062, out: 0.0085, tear: 0.15 },
  rifle: { mass: 0.008, v: 715, drag: 0.0013, pellets: 1, spread: 0.005, through: 0.6, punch: 20, jolt: 0.36, hole: 0.0062, out: 0.021, tear: 0.32 },
  long: { mass: 0.0097, v: 820, drag: 0.0009, pellets: 1, spread: 0.001, through: 0.7, punch: 42, jolt: 0.7, hole: 0.008, out: 0.04, tear: 0.72 },
} satisfies Record<string, Round>;

interface Shot {
  pos: Vector3;
  vel: Vector3;
  round: Round;
  life: number;
  pierced: number;
  skip: Set<Actor>;
  /** Which trigger pull it belongs to, and how far it has come. */
  salvo: number;
  flown: number;
}
export type Impact =
  | { t: 'world'; point: Vector3; normal: Vector3; dir: Vector3; surface: Surface; prop: Prop | null; energy: number }
  | { t: 'person'; who: Actor; skin: SkinHit; hit: Hit }
  | { t: 'spatter'; point: Vector3; normal: Vector3; surface: Surface; amount: number; dir: Vector3; prop: Prop | null };

export class Ballistics {
  readonly shots: Shot[] = [];
  /** Seconds between shot and impact are real, so counters belong here. */
  fired = 0;
  landed = 0;
  private salvo = 0;
  constructor(readonly level: Level, readonly people: () => readonly Actor[], readonly skinOf: (a: Actor) => HitSkin, readonly onHit: (a: Actor, h: Hit, skin: SkinHit) => void, readonly emit: (i: Impact) => void) {}

  fire(from: Vector3, dir: Vector3, r: Round, rand: () => number, spreadK = 1): void {
    const right = _a.crossVectors(dir, UP).normalize().clone(), up = _b.crossVectors(right, dir).normalize().clone();
    this.salvo++;
    for (let k = 0; k < r.pellets; k++) {
      const a = rand() * Math.PI * 2, s = Math.sqrt(rand()) * r.spread * spreadK;
      const d = dir.clone().addScaledVector(right, Math.cos(a) * s).addScaledVector(up, Math.sin(a) * s).normalize();
      this.shots.push({ pos: from.clone(), vel: d.multiplyScalar(r.v), round: r, life: 1.2, pierced: 0, skip: new Set(), salvo: this.salvo, flown: 0 });
      this.fired++;
    }
  }

  step(dt: number): void {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]!;
      s.life -= dt;
      if (s.life <= 0 || !this.fly(s, dt)) this.shots.splice(i, 1);
    }
  }
  private fly(s: Shot, dt: number): boolean {
    s.vel.y -= 9.81 * dt;
    let left = s.vel.length() * dt;
    for (let guard = 0; left > 1e-3 && guard < 8; guard++) {
      const speed = s.vel.length(), d = _d.copy(s.vel).divideScalar(speed);
      const h = this.level.world.castRayAndGetNormal(new RAPIER.Ray(s.pos, d), left, true, undefined, MASK);
      // People are tested against the skin that is drawn, not against their collision hulls: those have seams.
      let who: Actor | null = null, skin: SkinHit | null = null;
      for (const a of this.people()) {
        if (s.skip.has(a) || !near(a, s.pos, d, left)) continue;
        a.refreshRig();
        const k = this.skinOf(a).cast(a.rig, s.pos, d, Math.min(left, h?.timeOfImpact ?? left));
        if (k && k.t < (skin?.t ?? 1e9)) (who = a), (skin = k);
      }
      if (!h && !skin) {
        s.pos.addScaledVector(d, left);
        s.flown += left;
        s.vel.multiplyScalar(Math.exp(-s.round.drag * left));
        return true;
      }
      const energy = 0.5 * s.round.mass * speed * speed;
      if (who && skin) {
        s.skip.add(who);
        const hit = this.wound(who, skin, d.clone(), s, speed, energy);
        const travelled = skin.t;
        s.pos.addScaledVector(d, travelled + 0.005);
        left -= travelled;
        this.landed++;
        this.emit({ t: 'person', who, skin, hit });
        this.onHit(who, hit, skin);
        const keep = skin.exit && energy > 250 ? s.round.through * (isArm(hit.part) || isLeg(hit.part) || hit.part === 3 ? 1.2 : 0.8) : 0;
        if (skin.exit && energy > 250) this.behind(skin.exit.point, d, hit);
        if (keep < 0.15 || ++s.pierced > 2) return false;
        s.pos.copy(skin.exit!.point).addScaledVector(d, 0.01);
        s.vel.multiplyScalar(Math.sqrt(Math.min(0.85, keep)));
        left = Math.min(left, s.vel.length() * dt);
        continue;
      }
      if (!h) return true;
      const n = new Vector3(h.normal.x, h.normal.y, h.normal.z), p = s.pos.clone().addScaledVector(d, h.timeOfImpact);
      const surface = this.level.surface.get(h.collider.handle) ?? 'concrete', prop = this.level.propOf.get(h.collider.handle) ?? null;
      if (prop) prop.body.applyImpulseAtPoint(_a.copy(d).multiplyScalar(s.round.mass * speed * 0.9), p, true);
      this.emit({ t: 'world', point: p, normal: n, dir: d.clone(), surface, prop, energy });
      // Thin or soft enough to go through?
      const depth = SURFACE[surface].pierce * Math.sqrt(energy / 2000);
      const back = this.level.ray(_a.copy(p).addScaledVector(d, depth + 0.02), _b.copy(d).negate(), depth + 0.02);
      if (!back || back.t < 0.005 || ++s.pierced > 2) return false;
      const thick = depth + 0.02 - back.t;
      s.pos.copy(back.point).addScaledVector(d, 0.01);
      s.vel.multiplyScalar(Math.sqrt(clamp(1 - thick / depth, 0.05, 0.9)));
      left = Math.min(Math.max(0, left - h.timeOfImpact - thick), s.vel.length() * dt);
      if (s.vel.length() < 90) return false;
    }
    return true;
  }
  /** A little of what comes out goes onto whatever is close behind — and only what a straight line can reach. */
  private behind(at: Vector3, d: Vector3, hit: Hit): void {
    const h = this.level.ray(at, _c.copy(d).setY(d.y - 0.1).normalize(), 3.4);
    if (h) this.emit({ t: 'spatter', point: h.point, normal: h.normal, surface: h.surface, amount: (0.35 + 0.65 * hit.jolt) * (1 - h.t / 4), dir: d.clone(), prop: h.prop });
  }

  /** Turn a skin hit into a Hit: which part, what lies on the path, how bad. */
  private wound(who: Actor, skin: SkinHit, dir: Vector3, s: Shot, speed: number, energy: number): Hit {
    const r = s.round;
    const part = partOf(who, skin.joint);
    const { rag, cond } = who;
    const a = rag.toLocal(part, skin.point, new Vector3()), out = skin.exit?.point ?? skin.point.clone().addScaledVector(dir, 0.16);
    const b = rag.toLocal(part, out, new Vector3());
    const region = regionOf(part, a, who.body);
    // From up close a load of shot arrives as one mass.
    const near = r.pellets > 1 ? clamp01((3.2 - s.flown - skin.t) / 2.2) : 0, v = speed / r.v, big = r.hole * (1 + 0.9 * near);
    const through = cond.trace(part, a, b, r.out);
    // A path through one part often crosses its neighbour (arm into chest).
    for (let i = 0; i < PARTS.length; i++) if (i !== part && !isArm(i) && !isLeg(i)) for (const v of cond.trace(i, rag.toLocal(i, skin.point, _a.clone()), rag.toLocal(i, out, _b.clone()), r.out)) if (!through.includes(v)) through.push(v);
    const path = skin.exit ? skin.exit.point.distanceTo(skin.point) : 0.18;
    const graze = clamp01((path - 0.015) / 0.055);
    const deep = through.includes('heart') || through.includes('skull') ? 1.6 : through.includes('lung') || through.includes('spine') || through.includes('longbone') ? 1.25 : through.includes('joint') || through.includes('gut') || through.includes('pelvis') ? 1.1 : 0.7;
    const severity = clamp01(0.62 * Math.pow(energy / 520, 0.36) * deep * (0.25 + 0.75 * graze) * (region === 'head' ? 1.35 : 1));
    return { kind: 'shot', part, region, point: skin.point.clone(), dir, momentum: r.punch * v * (r.pellets > 1 ? 1 / (1 + (s.flown + skin.t) / 4.5) : 1), energy, severity, through, jolt: r.jolt * v * (1 + 0.4 * near), hole: big * (0.7 + 0.3 * graze), out: energy > 120 ? r.out * v * (1 + 0.5 * near) : 0, outPart: skin.exit ? partOf(who, skin.exit.joint) : part, tear: r.tear * v * v * (0.3 + 0.7 * graze) * (1 + 0.75 * near), salvo: s.salvo };
  }
}
/** Physical part that carries a rig joint. */
export const partOf = (who: Actor, joint: number): number => partOfJoint(who.rig.names[joint]!);
/** Ragdoll → actor, kept by the simulation. */
export const ACTOR = new WeakMap<object, Actor>();
const MASK = groups(0xffff, LAYER.WORLD | LAYER.PROP);
/** Does the path come within a hand's breadth or two of any body part? (Cheap test before the skin is posed.) */
function near(a: Actor, o: Vector3, d: Vector3, len: number): boolean {
  const p = a.rag.p;
  _n.subVectors(p[0]!, o);
  const t0 = clamp(_n.dot(d), 0, len);
  if (_n.addScaledVector(d, -t0).lengthSq() > 2.1) return false;
  for (let i = 0; i < PARTS.length; i++) {
    _n.copy(a.body.dir[i]!).multiplyScalar(a.body.len[i]! * 0.5).applyQuaternion(a.rag.q[i]!).add(p[i]!).sub(o);
    const t = clamp(_n.dot(d), 0, len), r = 0.26 + a.body.len[i]! * 0.5;
    if (_n.addScaledVector(d, -t).lengthSq() < r * r) return true;
  }
  return false;
}
const _n = new Vector3();
const UP = new Vector3(0, 1, 0);
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _d = new Vector3();
void charBit;
void P;
