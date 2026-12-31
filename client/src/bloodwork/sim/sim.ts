/**
 * The whole simulation behind one door: a level, its people, its projectiles. Fixed 120 Hz physics, 60 Hz
 * minds, and the last two states of every body kept so that drawing can blend between them at any frame rate.
 * Everything random comes from one seed.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { ACTOR, Ballistics, partOf, type Impact, type Round } from './ballistics';
import { Actor, type SimEvent } from './actor';
import { isArm, isLeg, N, P, PARTS, regionOf, type Body } from './body';
import type { Hit } from './condition';
import { H, Level, type LevelData, type Prop, type PropDef } from './level';
import { clamp01, Rng } from './math';
import type { MotionLib } from './motion';
import { Nav } from './nav';
import { HOOKS, ownerOf } from './ragdoll';
import type { HitSkin, Limbs, SkinHit } from './rig';
import { planCut, type Cut } from './cut';

export type Out = SimEvent | Impact | { t: 'cut'; who: Actor; cut: Cut; at: Vector3; dir: Vector3; power: number } | { t: 'prop'; prop: Prop; at: Vector3; speed: number } | { t: 'blast'; at: Vector3 };
export interface Shape {
  body: Body;
  skin: HitSkin;
}
class Track {
  readonly a: Limbs = { q: PARTS.map(() => new Quaternion()), p: PARTS.map(() => new Vector3()) };
  readonly b: Limbs = { q: PARTS.map(() => new Quaternion()), p: PARTS.map(() => new Vector3()) };
  readonly now: Limbs = { q: PARTS.map(() => new Quaternion()), p: PARTS.map(() => new Vector3()) };
}
export const MAX_PEOPLE = 12;
/** Most speed (m/s) one blast can give a whole body. */
const BLAST = 5.2;

export class Sim {
  readonly level: Level;
  readonly nav: Nav;
  readonly people: Actor[] = [];
  readonly guns: Ballistics;
  readonly rng: Rng;
  readonly out: Out[] = [];
  threat: Vector3 | null = null;
  time = 0;
  frame = 0;
  private acc = 0;
  private tracks = new Map<Actor, Track>();
  private skins = new Map<Actor, HitSkin>();
  private propAt = new Map<Prop, { a: Vector3; b: Vector3; qa: Quaternion; qb: Quaternion; v: number }>();
  private id = 0;
  /** Milliseconds spent in the last frame's simulation. */
  cost = 0;
  grab: { who: Actor | null; part: number; prop: Prop | null; local: Vector3; to: Vector3 } | null = null;

  constructor(data: LevelData, kinds: Record<string, PropDef>, readonly lib: MotionLib, readonly seed = 1) {
    this.level = new Level(data, kinds);
    this.rng = new Rng(seed);
    const lo = new Vector3(1e9, 1e9, 1e9), hi = new Vector3(-1e9, -1e9, -1e9);
    const b = data.marks.bounds;
    if (b) (lo.set(...b[0]!), hi.set(...b[1]!));
    else (lo.set(-9, -1, -9), hi.set(9, 4, 9));
    this.nav = new Nav(this.level, lo, hi);
    this.guns = new Ballistics(this.level, () => this.people, (a) => this.skins.get(a)!, (a, h, k) => this.strike(a, h, k), (i) => this.out.push(i));
  }

  spawn(s: Shape, at: Vector3, yaw: number): Actor {
    const a = new Actor(this.id++, this.level, s.body, this.lib, at, yaw, this.seed * 31 + this.id);
    ACTOR.set(a.rag, a);
    a.trauma.mild = this.mild;
    this.people.push(a);
    this.skins.set(a, s.skin);
    this.tracks.set(a, new Track());
    this.keep(a);
    this.keep(a);
    return a;
  }
  remove(a: Actor): void {
    a.dispose();
    this.people.splice(this.people.indexOf(a), 1);
    this.tracks.delete(a);
    this.skins.delete(a);
    if (this.grab?.who === a) this.grab = null;
  }

  private strike(a: Actor, h: Hit, skin: SkinHit | null = null): void {
    // Flesh first: what comes off no longer pulls at the rest.
    const r = skin && h.hole > 0 ? a.trauma.add(h, skin) : null;
    a.hit(h, this.senses(a));
    if (r?.gives && skin) this.sever(a, h.part, skin.rest, h.point, h.dir, h.jolt, h.region === 'head' && a.trauma.torn[P.head]! > 1);
    this.noise(h.point, 0.55, a);
  }
  /** Whether anything can come off anyone ("reduced" blood says no). */
  mild = false;
  sever(a: Actor, part: number, rest: Vector3, at: Vector3, dir: Vector3, power: number, burst: boolean): void {
    if (this.mild || part <= P.chest || a.trauma.cuts.some((c) => c.part === part && c.falls < 0)) return;
    const d = dir.clone().applyQuaternion(_q.copy(a.rag.q[part]!).invert());
    // (Where the last cut went through this part there is nothing left to cut.)
    const old = a.trauma.cuts.find((c) => c.part === part);
    if (old) return;
    const cut = planCut(a.body, part, rest, d, burst, this.rng.next());
    if (cut.falls >= 0 && a.rag.cut[cut.falls]) return;
    a.lose(cut, dir, power, this.senses(a));
    const k = this.skins.get(a);
    if (k) this.skins.set(a, k.after(cut, a.rig.names));
    this.out.push({ t: 'cut', who: a, cut, at: at.clone(), dir: dir.clone(), power });
  }
  /** Where a line meets someone's skin as it is now. */
  cast(a: Actor, from: Vector3, dir: Vector3, max: number): SkinHit | null {
    a.refreshRig();
    return this.skins.get(a)?.cast(a.rig, from, dir, max) ?? null;
  }
  private senses(_: Actor): { threat: Vector3 | null; nav: Nav; others: readonly Actor[]; emit: (e: SimEvent) => void } {
    return { threat: this.threat, nav: this.nav, others: this.people, emit: this.push };
  }
  private push = (e: SimEvent): void => void this.out.push(e);
  /** A sound or sight that worries people nearby. */
  noise(at: Vector3, k: number, except?: Actor): void {
    for (const p of this.people) {
      if (p === except) continue;
      const d = p.rag.p[0]!.distanceTo(at);
      if (d < 26) p.alarm(k * clamp01(1.4 - d / 22), this.senses(p));
    }
  }
  fire(from: Vector3, dir: Vector3, r: Round, spread = 1): void {
    this.guns.fire(from, dir, r, () => this.rng.next(), spread);
    this.noise(from, 0.8);
  }
  /** Hand-to-hand: a short sweep that pushes with a hand's or a boot's momentum. */
  shove(from: Vector3, dir: Vector3, momentum: number, reach = 1.5, kind: 'blunt' | 'blade' = 'blunt'): Actor | Prop | null {
    const ball = new RAPIER.Ball(kind === 'blade' ? 0.05 : 0.14);
    const h = this.level.world.castShape(from, { x: 0, y: 0, z: 0, w: 1 }, dir, ball, 0, reach, true, undefined, 0xffff_fffb);
    if (!h) return null;
    const own = ownerOf(h.collider.handle), at = new Vector3(h.witness1.x, h.witness1.y, h.witness1.z);
    if (own) {
      const a = ACTOR.get(own.rag)!;
      const local = a.rag.toLocal(own.part, at, new Vector3()), region = regionOf(own.part, local, a.body);
      if (kind === 'blade') {
        a.refreshRig();
        const skin = this.skins.get(a)!.cast(a.rig, from, dir, reach + 0.3);
        const through = a.cond.trace(own.part, local, a.rag.toLocal(own.part, at.clone().addScaledVector(dir, 0.13), new Vector3()), 0.016);
        const hit: Hit = { kind, part: own.part, region, point: skin?.point ?? at, dir: dir.clone(), momentum, energy: 60, severity: through.length ? 0.55 : 0.35, through, jolt: 0.12, hole: 0.026, out: 0, outPart: own.part, tear: 0.2, salvo: 0 };
        const cutAt = skin ? { ...skin, exit: null } : null;
        if (cutAt) this.out.push({ t: 'person', who: a, skin: cutAt, hit });
        this.strike(a, hit, cutAt);
        return a;
      }
      // Push spread over the neighbouring part too: a palm is not a point.
      const hit: Hit = { kind, part: own.part, region, point: at, dir: dir.clone(), momentum: momentum * 0.65, energy: 40, severity: region === 'head' ? 0.4 : 0.2, through: [], jolt: clamp01(momentum / 110), hole: 0, out: 0, outPart: own.part, tear: 0, salvo: 0 };
      this.strike(a, hit);
      const near = own.part === P.chest ? P.abdomen : PARTS[own.part]!.parent;
      if (near >= 0) a.rag.push(near, dir.clone().multiplyScalar(momentum * 0.35), a.rag.p[near]!.clone());
      return a;
    }
    const prop = this.level.propOf.get(h.collider.handle) ?? null;
    prop?.body.applyImpulseAtPoint(dir.clone().multiplyScalar(momentum), at, true);
    return prop;
  }
  /** Pressure wave: falls off with distance, blocked by walls, spread over the exposed parts. */
  blast(at: Vector3, power = 1): void {
    this.out.push({ t: 'blast', at: at.clone() });
    for (const a of this.people) {
      let worst: Hit | null = null, total = 0;
      const push: { i: number; dir: Vector3; c: Vector3 }[] = [], near: { i: number; d: number; dir: Vector3 }[] = [];
      for (let i = 0; i < N; i++) {
        const c = a.rag.p[i]!, d = c.distanceTo(at);
        if (d > 7) continue;
        const dir = c.clone().sub(at).normalize();
        if (this.level.free(at, dir, d) < d - 0.12) continue;
        const area = isLeg(i) || isArm(i) ? 0.5 : 1.2;
        const j = (power * 70 * area) / (0.7 + d * d);
        push.push({ i, dir: dir.clone().multiplyScalar(j), c });
        total += j;
        const sev = clamp01((power * 2.2) / (0.6 + d * d * 0.55));
        if (sev > 0.08 && (!worst || sev > worst.severity) && !isArm(i)) worst = { kind: 'blast', part: i, region: regionOf(i, _v.set(0, 0.1, 0), a.body), point: c.clone(), dir, momentum: 0, energy: 0, severity: sev, through: [], jolt: clamp01(sev * 1.2), hole: 0, out: 0, outPart: i, tear: 0, salvo: 0 };
        near.push({ i, d, dir });
      }
      // However close: a hand-sized charge knocks someone over, it does not throw them across the yard.
      const k = Math.min(1, (BLAST * a.body.mass) / (total + 1e-6));
      for (const q of push) a.rag.push(q.i, q.dir.multiplyScalar(k), q.c);
      if (worst) this.strike(a, worst);
      // Nobody keeps their feet through that.
      if (a.phase === 'up' && (total * k) / a.body.mass > 1.7) a.fall(0.06, this.senses(a));
      // Splinters, and what is closest may not hold.
      const skin = this.skins.get(a)!;
      a.refreshRig();
      for (const q of near.sort((x, y) => x.d - y.d)) {
        const force = (power * 1.6) / (0.3 + q.d * q.d * 1.5);
        if (a.rag.piece[q.i] !== 0 || this.rng.next() > force * 1.6) continue;
        const k = skin.cast(a.rig, at, q.dir, q.d + 0.3);
        if (!k) continue;
        const part = partOf(a, k.joint), hit: Hit = { kind: 'blast', part, region: regionOf(part, _v.set(0, 0.1, 0), a.body), point: k.point, dir: q.dir, momentum: 0, energy: 0, severity: clamp01(force * 0.4), through: [], jolt: 0, hole: 0.007 + 0.02 * Math.min(1, force) * this.rng.next(), out: 0, outPart: part, tear: force * (0.6 + 0.7 * this.rng.next()), salvo: 0 };
        const r = a.trauma.add(hit, { ...k, exit: null });
        a.cond.take(hit, a.infected ? 1.7 : 1);
        this.out.push({ t: 'person', who: a, skin: { ...k, exit: null }, hit });
        if (r.gives) this.sever(a, part, k.rest, k.point, q.dir, 1, part === P.head);
      }
    }
    for (const p of this.level.props) {
      const t = p.body.translation(), c = new Vector3(t.x, t.y, t.z), d = c.distanceTo(at);
      if (d > 7) continue;
      const dir = c.sub(at).normalize();
      p.body.applyImpulse(dir.multiplyScalar((power * 60 * Math.min(1, p.mass / 12)) / (0.7 + d * d)).add(_v.set(0, 6 / (1 + d * d), 0)), true);
    }
    this.noise(at, 1);
  }

  /** Advance by real time; leftover time stays for the next frame. */
  update(dt: number): void {
    const t0 = performance.now();
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= 1 / 60) {
      this.acc -= 1 / 60;
      this.tick();
    }
    this.cost = performance.now() - t0;
    this.blend(this.acc * 60);
  }
  /** One 1/60 s tick (two physics steps). Tests call this directly. */
  tick(): void {
    const { level, people } = this;
    this.frame++;
    this.time += 1 / 60;
    for (const a of people) {
      a.held = this.grab?.who === a;
      if (!a.idleBody) a.think(1 / 60, this.senses(a));
      else a.vitals(1 / 60), a.rag.watch();
    }
    for (let k = 0; k < 2; k++) {
      for (const a of people) if (!a.idleBody) a.rag.step(a.pose);
      this.pull();
      this.guns.step(H);
      level.world.step(level.events, HOOKS);
      this.contacts();
    }
    for (const a of people) this.keep(a);
    for (const p of level.props) {
      const s = this.propAt.get(p), t = p.body.translation(), r = p.body.rotation();
      if (!s) this.propAt.set(p, { a: new Vector3().copy(t as Vector3), b: new Vector3().copy(t as Vector3), qa: new Quaternion(r.x, r.y, r.z, r.w), qb: new Quaternion(r.x, r.y, r.z, r.w), v: 0 });
      else {
        s.a.copy(s.b);
        s.qa.copy(s.qb);
        s.b.set(t.x, t.y, t.z);
        s.qb.set(r.x, r.y, r.z, r.w);
        const v = p.body.linvel();
        s.v = Math.hypot(v.x, v.y, v.z);
      }
    }
  }
  private contacts(): void {
    const hot = new Map<Prop, { at: Vector3; speed: number }>();
    this.level.events.drainContactForceEvents((e) => {
      const a = e.collider1(), b = e.collider2();
      const x = ownerOf(a), y = ownerOf(b);
      x?.rag.touch(a, b);
      y?.rag.touch(b, a);
      for (const h of [a, b]) {
        const p = this.level.propOf.get(h);
        if (!p) continue;
        const v = p.body.linvel(), s = this.propAt.get(p);
        const jolt = (e.totalForceMagnitude() * H) / p.mass;
        if (s && jolt > 0.5 && s.v > 0.4) hot.set(p, { at: new Vector3().copy(p.body.translation() as Vector3), speed: Math.min(jolt, s.v + 0.5) });
        void v;
      }
    });
    for (const a of this.people) a.rag.settle();
    for (const [prop, h] of hot) this.out.push({ t: 'prop', prop, ...h });
  }
  /** The hand tool: a spring with a person's grip strength, not a tractor beam. */
  private pull(): void {
    const g = this.grab;
    if (!g) return;
    const b = g.who ? g.who.rag.bodies[g.part]! : g.prop!.body;
    const t = b.translation(), q = b.rotation(), at = _v.copy(g.local).applyQuaternion(_q.set(q.x, q.y, q.z, q.w)).add(_w.set(t.x, t.y, t.z));
    const v = b.velocityAtPoint(at), m = g.who ? 24 : Math.min(30, g.prop!.mass);
    const f = _x.subVectors(g.to, at).multiplyScalar(m * 60).sub(_w.set(v.x, v.y, v.z).multiplyScalar(m * 12));
    if (!g.who) f.y += g.prop!.mass * 9.81;
    f.clampLength(0, g.who ? 620 : 420);
    b.applyImpulseAtPoint(f.multiplyScalar(H), at, true);
  }

  private keep(a: Actor): void {
    const t = this.tracks.get(a)!;
    for (let i = 0; i < N; i++) {
      t.a.p[i]!.copy(t.b.p[i]!);
      t.a.q[i]!.copy(t.b.q[i]!);
      const b = a.rag.bodies[i]!, p = b.translation(), q = b.rotation();
      t.b.p[i]!.set(p.x, p.y, p.z);
      t.b.q[i]!.set(q.x, q.y, q.z, q.w);
    }
  }
  private blend(k: number): void {
    for (const [a, t] of this.tracks) {
      for (let i = 0; i < N; i++) {
        t.now.p[i]!.lerpVectors(t.a.p[i]!, t.b.p[i]!, k);
        t.now.q[i]!.slerpQuaternions(t.a.q[i]!, t.b.q[i]!, k);
      }
      a.rig.update(t.now, a.face);
    }
    this.alpha = k;
  }
  private alpha = 0;
  propPose(p: Prop, at: Vector3, q: Quaternion): void {
    const s = this.propAt.get(p);
    if (!s) return;
    at.lerpVectors(s.a, s.b, this.alpha);
    q.slerpQuaternions(s.qa, s.qb, this.alpha);
  }
  drain(): Out[] {
    return this.out.splice(0);
  }
  dispose(): void {
    for (const a of [...this.people]) this.remove(a);
    this.level.dispose();
  }
}
const _v = new Vector3(), _w = new Vector3(), _x = new Vector3(), _q = new Quaternion();
