/**
 * Where blood goes. It leaves a body in four ways: thrown out by the blow, spurting with the pulse, pouring, and running down
 * the body. How much, how far and for how long follow from the wound (sim/trauma.ts): its size, whether a big vessel is open,
 * how much blood is left and whether the heart still beats. What falls on the floor adds up to pools by volume.
 */
import { Vector3 } from 'three';
import type { Actor } from './sim/actor';
import { N, P } from './sim/body';
import type { Cut } from './sim/cut';
import type { Hit } from './sim/condition';
import type { Level } from './sim/level';
import type { SkinHit } from './sim/rig';
import type { Gibs, Landing, Spray } from './render/gore';
import type { Marks } from './render/marks';
import type { PersonView } from './render/person';
import type { Trail, Trails } from './render/trail';

/** Millilitres in a person, as far as this game is concerned. */
const FULL = 5000;
/** What wipes the floor as one: the trunk, the head, each arm, each leg. (Hands leave prints, shoes too.) */
const WIPES = [[P.pelvis, P.abdomen, P.chest], [P.head], [P.uarmL, P.farmL], [P.uarmR, P.farmR], [P.thighL, P.shinL], [P.thighR, P.shinR]];
const DOWN = new Vector3(0, -1, 0), _p = new Vector3(), _n = new Vector3(), _v = new Vector3(), _w = new Vector3(), _d = new Vector3();
const r01 = Math.random, rnd = (k: number): Vector3 => _w.set((r01() - 0.5) * 2 * k, (r01() - 0.5) * 2 * k, (r01() - 0.5) * 2 * k);

interface State {
  owe: Map<number, number>;
  /** Blood on the outside of each part (0…1), and the trails being drawn, one per limb and one for the trunk. */
  wet: Float32Array;
  drags: (Drag | null)[];
  bathe: number;
  print: number;
}
/** One place where a body wipes the floor. */
interface Drag {
  part: number;
  t: Trail;
  /** The spot, smoothed. */
  p: Vector3;
  n: Vector3;
  w: number;
  off: number;
  /** How fast it goes over the floor (m/s, smoothed). */
  go: number;
}
/** The end of something that came off, emptying itself. */
interface Leak {
  a: Actor;
  part: number;
  local: Vector3;
  n: Vector3;
  ml: number;
}
interface Pool {
  ml: number;
}

export class Bleed {
  /** 0 off, 0.4 reduced, 1 all of it. */
  amount = 1;
  private s = new Map<Actor, State>();
  private leaks: Leak[] = [];
  private pools = new Map<number, Pool>();
  private cells = new Map<string, number>();
  /** Steps of blood left on the player's shoes. */
  private shoes = 0;
  /** Where a jet or stream is audible right now. */
  onSound: (k: 'spurt' | 'splat' | 'squish' | 'pour', at: Vector3, v: number) => void = () => undefined;

  constructor(readonly level: Level, readonly marks: Marks, readonly trails: Trails, readonly spray: Spray, readonly gibs: Gibs, readonly views: Map<Actor, PersonView>, readonly cast: (a: Actor, from: Vector3, dir: Vector3, max: number) => SkinHit | null) {
    spray.onLand = (l): void => this.land(l);
    gibs.onLand = (l, first): void => {
      if (this.amount <= 0) return;
      const v = l.vel.length();
      if (first || v > 1.2) (this.marks.add('splat', l.point, l.normal, Math.min(0.06, 0.018 + l.r * 1.1), l.surface, { prop: l.prop, along: l.vel, stretch: 1.3 }), this.onSound('squish', l.point, Math.min(0.8, 0.15 + v * 0.12)));
    };
    gibs.onDrip = (p, v): void => this.spray.drop(p, v, 0.0022, 0.3);
  }

  /** Thrown out by the blow: some back at the shooter, more out of the far side. */
  hit(v: PersonView, a: Actor, skin: SkinHit, h: Hit): void {
    const k = this.amount;
    if (k <= 0 || h.kind === 'blunt' || h.hole <= 0) return;
    const { spray } = this, big = h.salvo && h.tear > 0.13 && h.out < 0.02 ? 0.6 : 1, n = Math.round(k * big * (7 + 36 * h.jolt + h.hole * 520)), thru = skin.exit && h.out > 0;
    for (let i = 0; i < n * (thru ? 0.45 : 1); i++) spray.drop(skin.point, _v.copy(skin.normal).multiplyScalar(0.6 + 2 * r01()).addScaledVector(h.dir, -0.5 * r01()).add(rnd(0.9)), 0.0012 + 0.0024 * r01() ** 2, 0.25);
    if (thru) {
      const e = skin.exit!, sp = 2.5 + 7 * h.jolt;
      for (let i = 0; i < n * 0.8; i++) spray.drop(e.point, _v.copy(h.dir).multiplyScalar(sp * (0.25 + r01())).addScaledVector(e.normal, r01() * 1.2).add(rnd(0.5 + sp * 0.16)), 0.0014 + 0.0032 * r01() ** 2, 0.4);
      if (k > 0.6 && h.out > 0.018) for (let i = 0; i < 1 + h.out * 60; i++) this.gibs.throw(e.point, _v.copy(h.dir).multiplyScalar(1.2 + 3.5 * r01()).add(rnd(1.1)), 0.008 + 0.013 * r01(), r01() < 0.25);
    }
    if (k > 0.6 && h.hole > 0.0095 && h.salvo && r01() < 0.55) this.gibs.throw(skin.point, _v.copy(skin.normal).multiplyScalar(1.5 * r01() + 0.6).add(rnd(1)), 0.008 + 0.012 * r01(), false);
    // Flecks on their own clothes round it.
    for (let i = 0; i < k * (3 + 12 * h.jolt); i++) v.soak(_p.copy(skin.rest).add(rnd(0.05 + 0.1 * h.jolt)), 0.012 + 0.008 * r01(), 0.35 + 0.3 * r01());
    if (skin.exit) for (let i = 0; i < k * (2 + 10 * h.jolt); i++) v.soak(_p.copy(skin.exit.rest).add(rnd(0.05 + 0.1 * h.jolt)), 0.013 + 0.01 * r01(), 0.4 + 0.3 * r01());
    if (h.jolt > 0.3) this.splash(a, skin.exit?.point ?? skin.point, h.dir, 4 + 8 * h.jolt);
  }
  /** Whoever stands close by gets some of it. */
  private splash(from: Actor, at: Vector3, dir: Vector3, n: number): void {
    for (const [a, v] of this.views) {
      if (a === from) continue;
      const c = _p.copy(a.rag.p[P.abdomen]!), d = c.distanceTo(at);
      if (d > 2.2) continue;
      if (c.sub(at).normalize().dot(dir) < 0.1 && d > 0.8) continue;
      for (let i = 0; i < n * this.amount * (1 - d / 2.6); i++) {
        const o = at.clone(), t = a.rag.p[Math.floor(r01() * N)]!.clone().add(rnd(0.12)).sub(o), k = this.cast(a, o, t.normalize(), 2.6);
        if (k) v.soak(k.rest, 0.012 + 0.02 * r01() ** 2, 0.4 + 0.5 * r01());
      }
    }
  }

  /** Something came off, or burst. */
  cut(a: Actor, c: Cut, dir: Vector3, power: number): void {
    const k = this.amount, v = this.views.get(a);
    v?.cut(c);
    if (k <= 0) return;
    const burst = c.falls < 0, part = burst ? c.part : c.holds, at = a.rag.toWorld(part, _p.copy(c.at).sub(a.body.origin[part]!), new Vector3()), up = _n.copy(c.n).applyQuaternion(a.rag.q[part]!).clone();
    if (burst) at.addScaledVector(up, 0.07);
    const n = burst ? 330 : 120, sp = burst ? 5.5 : 2.6;
    for (let i = 0; i < n * k; i++) this.spray.drop(_v.copy(at).add(rnd(burst ? 0.05 : 0.025)).clone(), _d.copy(dir).multiplyScalar(sp * power * (0.1 + 1.15 * r01())).addScaledVector(up, (burst ? 2.4 : 1.6) * r01()).add(rnd(burst ? 2.1 : 1.3)), 0.0015 + 0.0042 * r01() ** 2, 0.7);
    for (let i = 0; i < (burst ? 26 : 7); i++) this.gibs.throw(_v.copy(at).add(rnd(0.05)).clone(), _d.copy(dir).multiplyScalar((burst ? 4.2 : 2) * power * (0.2 + r01())).addScaledVector(up, (burst ? 2.6 : 1.5) * r01()).add(rnd(burst ? 1.8 : 1)), burst ? 0.011 + 0.026 * r01() ** 1.5 : 0.009 + 0.014 * r01(), r01() < (burst ? 0.42 : 0.3));
    // What is behind it gets the worst.
    for (let i = 0; i < (burst ? 9 : 3); i++) {
      const h = this.level.ray(at, _d.copy(dir).multiplyScalar(1.5).add(rnd(0.55)).normalize(), 4.5);
      if (h) this.against(h.point.clone(), h.normal.clone(), h.surface, h.prop, _d.clone(), (burst ? 1 : 0.6) * (1 - h.t / 6));
    }
    this.splash(a, at, dir, burst ? 40 : 16);
    if (v) for (let i = 0; i < (burst ? 42 : 14); i++) v.soak(_v.copy(c.at).add(rnd(burst ? 0.24 : 0.11)).addScaledVector(c.n, burst ? -0.13 : -0.03), 0.013 + 0.016 * r01() ** 2, 0.4 + 0.45 * r01());
    if (!burst) this.leaks.push({ a, part: c.falls, local: c.at.clone().sub(a.body.origin[c.falls]!), n: c.n.clone().negate(), ml: c.part === P.head ? 160 : 130 });
  }
  /** Spray on a wall or the floor: a cloud of fine specks, a few heavy spots, and runs where it is steep. */
  against(p: Vector3, n: Vector3, surface: Landing['surface'], prop: Landing['prop'], dir: Vector3, much: number): void {
    if (this.amount <= 0) return;
    const { marks } = this, st = 1 + 1.1 * (1 - Math.abs(dir.dot(n)));
    marks.add('spray', p, n, 0.16 + 0.38 * much, surface, { prop, along: dir, stretch: st });
    if (much > 0.35) marks.add('splat', p, n, 0.02 + 0.075 * much * r01(), surface, { prop, along: dir, stretch: st });
    if (Math.abs(n.y) < 0.4 && !prop)
      for (let i = 0; i < much * 5 * r01(); i++) this.run(_v.copy(p).addScaledVector(_d.set(-n.z, 0, n.x), (r01() - 0.5) * 0.2 * much).setY(p.y + (r01() - 0.5) * 0.14 * much), n, surface, 0.1 + 0.5 * r01() * much);
  }
  private run(p: Vector3, n: Vector3, surface: Landing['surface'], len: number): void {
    const g = this.level.ground(p.x + n.x * 0.05, p.y, p.z + n.z * 0.05, 3), l = Math.min(len, g === null ? len : p.y - g);
    if (l > 0.04) this.marks.add('run', p.clone(), n, 0.0055 + 0.0035 * r01(), surface, { along: DOWN, stretch: l / 0.0075 / 2, grow: 0.35 + 0.4 * r01(), from: 0.05 });
  }

  /** A drop arrives. */
  private land(l: Landing): void {
    if (this.amount <= 0) return;
    const flat = l.normal.y > 0.7, sp = l.vel.length();
    if (flat && !l.prop) {
      const i = this.marks.poolAt(l.point);
      if (i >= 0) return this.fill(i, l.ml);
      const key = `${Math.floor(l.point.x / 0.2)},${Math.floor(l.point.y / 0.3)},${Math.floor(l.point.z / 0.2)}`, ml = (this.cells.get(key) ?? 0) + l.ml;
      if (ml > 9) {
        this.cells.delete(key);
        // Close to one that is there already: it is the same pool.
        const o = this.marks.poolAt(l.point, 0.16);
        if (o >= 0) return this.fill(o, ml);
        const q = this.marks.add('pool', l.point, l.normal, width(ml), l.surface, { grow: 0.7, from: 0.35, max: 0.95 });
        if (q >= 0) this.pools.set(q, { ml });
        return;
      }
      if (this.cells.size < 4000) this.cells.set(key, ml);
    }
    if (l.r < 0.0016 && r01() < 0.4) return;
    const steep = Math.max(0.28, Math.abs(l.vel.dot(l.normal)) / (sp + 1e-3));
    this.marks.add('drop', l.point, l.normal, l.r * (2 + 0.36 * Math.min(6, sp)), l.surface, { prop: l.prop, along: l.vel, stretch: 1 / steep });
    if (!flat && !l.prop && l.r > 0.003 && r01() < 0.14) this.run(l.point, l.normal, l.surface, 0.06 + 0.3 * r01());
  }
  private fill(i: number, ml: number): void {
    const p = this.pools.get(i);
    if (!p) return;
    p.ml += ml;
    if (!this.marks.feed(i, width(p.ml) * (0.45 + 0.55 * this.amount))) this.pools.delete(i);
  }

  update(dt: number, people: readonly Actor[]): void {
    this.spray.update(dt);
    this.gibs.update(dt);
    if (this.amount <= 0 || dt <= 0) return;
    for (const a of people) this.person(a, dt);
    for (let i = this.leaks.length - 1; i >= 0; i--) {
      const l = this.leaks[i]!;
      if (l.ml < 4 || !people.includes(l.a)) {
        this.leaks.splice(i, 1);
        continue;
      }
      const go = l.ml * dt * 0.5 * this.amount;
      l.ml -= go;
      const n = go * 0.35 + r01();
      for (let k = 1; k < n; k++) this.spray.drop(l.a.rag.toWorld(l.part, l.local, _p).add(rnd(0.015)), _v.copy(l.n).applyQuaternion(l.a.rag.q[l.part]!).multiplyScalar(0.5).add(rnd(0.3)).addScaledVector(l.a.rag.v[l.part]!, 0.7), 0.003 + 0.003 * r01(), go / Math.max(1, n - 1));
    }
    for (const a of this.s.keys()) if (!people.includes(a)) this.drop(a);
  }

  private person(a: Actor, dt: number): void {
    const { trauma: T, rag } = a, view = this.views.get(a);
    if (view) view.amount = this.amount;
    if (!T.holes.length) return;
    let s = this.s.get(a);
    if (!s) this.s.set(a, (s = state()));
    const push = 0.25 + 0.75 * T.pump, left = T.blood > 0.02 ? 1 : 0;
    for (const h of T.holes) {
      if (h.dressed || h.flow < 0.0009 || !left || T.pump < 0.02) continue;
      const b = rag.toWorld(h.part, _p.copy(h.rest).sub(a.body.origin[h.part]!), _p), n = _n.copy(h.normal).applyQuaternion(rag.q[h.part]!), hold = h.held ? 0.4 : 1;
      // Pressed to the floor and moving, nearly all of it goes into the trail.
      const drag = s.drags.find((d) => d?.part === h.part), wiped = drag && b.y - drag.p.y < 0.13 ? Math.min(1, drag.go / 0.07) : 0, free = 1 - 0.93 * wiped;
      const jet = h.art > 0.2 ? h.art * T.pulse * hold * (1 - 0.8 * wiped) : 0, ml = h.flow * FULL * push * hold * this.amount * free;
      // In spurts, or as a steady stream; either way so many drops a second, each worth its share.
      const rate = (jet > 0.06 ? 40 + 115 * jet : 0) + Math.min(70, (h.r > 0.013 || h.kind === 'stump' ? 12 * free + ml * 0.55 : ml * 0.5)) * this.amount;
      let owe = (s.owe.get(h.id) ?? r01()) + rate * dt;
      const each = ml / Math.max(1, rate), wide = h.kind === 'stump' ? 0.012 : h.r * 0.5;
      const body = rag.v[h.part]!, isJet = jet > 0.06;
      while (owe >= 1) {
        owe--;
        const spurt = isJet && r01() < 0.72, sp = spurt ? (1.1 + 4 * jet) * (0.86 + 0.22 * r01()) : 0.22 + 0.4 * r01();
        const v = _v.copy(n).multiplyScalar(sp).add(rnd(spurt ? 0.06 * sp : 0.16)).add(body);
        if (spurt) v.y += 0.35 * jet;
        this.spray.drop(_d.copy(b).add(rnd(spurt ? 0.002 : wide)).addScaledVector(v, r01() * dt), v, spurt ? 0.0026 + 0.0022 * h.art * (0.6 + 0.4 * r01()) : 0.0026 + 0.0034 * r01(), each, spurt ? 0.02 : 0.014);
      }
      s.owe.set(h.id, owe);
      if (isJet && T.phase < 0.12) this.onSound('spurt', b, 0.25 + 0.5 * jet);
      else if (ml > 60) this.onSound('pour', b, Math.min(0.5, ml / 400));
    }
    // Lying in it: cloth drinks from the pool.
    if ((s.bathe -= dt) < 0) {
      s.bathe = 0.35;
      if (view && a.phase !== 'up')
        for (let i = 0; i < N; i++) {
          const m = _d.copy(a.body.dir[i]!).multiplyScalar(a.body.len[i]! * r01()), w = rag.toWorld(i, m, _p);
          const g = this.level.ground(w.x, w.y, w.z, 0.4);
          if (g === null || w.y - g > 0.2 || this.marks.poolAt(_w.set(w.x, g, w.z)) < 0) continue;
          const low = _w.set(0, -1, 0).applyQuaternion(rag.q[i]!.clone().invert());
          view.soak(m.add(a.body.origin[i]!).addScaledVector(low, Math.min(0.11, w.y - g)), 0.05, 0.3);
        }
    }
    this.wipe(a, s, dt);
  }
  /** Dragged along the floor, or dragging themselves: whatever is bloody and touches it leaves a trail. */
  private wipe(a: Actor, s: State, dt: number): void {
    const { rag, trauma: T } = a, low = a.phase !== 'up';
    if (rag.settled) return;
    WIPES.forEach((parts, c) => {
      let best = -1, most = 0.05, wide = 0;
      const spot = _d;
      if (low)
        for (const i of parts) {
          if (rag.piece[i] !== 0) continue;
          // Where it touches: the middle of all that is within two centimetres of its lowest point.
          const h = rag.body.hull[i]!, q = rag.q[i]!, o = rag.p[i]!;
          let y = 9;
          for (let k = 0; k < h.length; k += 3) y = Math.min(y, _v.set(h[k]!, h[k + 1]!, h[k + 2]!).applyQuaternion(q).y);
          const wound = T.holes.filter((w) => w.part === i && !w.dressed && w.flow > 0.0004), end = wound.find((w) => w.kind === 'stump');
          let x = 0, z = 0, n = 0, r = 0;
          for (let pass = 0; pass < 2; pass++)
            for (let k = 0; k < h.length; k += 3) {
              _v.set(h[k]!, h[k + 1]!, h[k + 2]!).applyQuaternion(q);
              if (_v.y > y + 0.02) continue;
              if (pass) r = Math.max(r, Math.hypot(_v.x - x, _v.z - z));
              else (x += _v.x), (z += _v.z), n++;
            }
          x /= n || 1;
          z /= n || 1;
          _p.set(o.x + x, o.y + y, o.z + z);
          if (end) (rag.toWorld(i, _w.copy(end.rest).sub(a.body.origin[i]!), _p), (y = _p.y - 0.045 - o.y));
          const g = this.level.ground(_p.x, _p.y + 0.25, _p.z, 0.7);
          if (g === null || o.y + y - g > (end ? 0.09 : 0.05)) continue;
          // Blood reaches the underside from a pool it lies in, or from its own wounds, sooner if they are at the floor.
          if (this.marks.poolAt(_w.set(_p.x, g, _p.z)) >= 0) s.wet[i] = 1;
          let at = 0.055;
          for (const w of wound) {
            const b = rag.toWorld(i, _w.copy(w.rest).sub(a.body.origin[i]!), _w), near = b.y - g < 0.12;
            s.wet[i] = Math.min(1, s.wet[i]! + dt * (near ? 0.25 + w.flow * 55 : w.flow * 14) * (0.3 + 0.7 * T.pump) * (T.blood > 0.02 ? 1 : 0));
            at = Math.max(at, 0.03 + w.r * 2.4);
            if (near && !end) (_p.x += (b.x - _p.x) * 0.7), (_p.z += (b.z - _p.z) * 0.7);
          }
          const now = s.drags[c]?.part === i ? 2.5 : 1;
          if (s.wet[i]! * now > most) (most = s.wet[i]! * now), (best = i), (wide = end ? 0.06 : Math.min(0.17, Math.max(0.035, Math.min(r * 0.8, at + 0.09 * s.wet[i]!)))), spot.set(_p.x, g, _p.z);
        }
      let d = s.drags[c];
      // (From one part to the next beside it: still the same wipe.)
      if (d && best >= 0 && d.part !== best && Math.hypot(spot.x - d.p.x, spot.z - d.p.z) < 0.16) d.part = best;
      const hit = best >= 0 ? this.level.ray(_v.set(spot.x, spot.y + 0.1, spot.z), DOWN, 0.2) : null;
      if (d && (!hit || hit.prop || d.part !== best || Math.abs(hit.point.y - d.p.y) > 0.05 || hit.normal.dot(d.n) < 0.96 || Math.hypot(spot.x - d.p.x, spot.z - d.p.z) > 0.28)) {
        // (Lifted for a moment between two pulls: the same trail goes on.)
        if (!hit && (d.off += dt) < 0.4) return;
        this.trails.end(d.t);
        s.drags[c] = d = null;
      }
      if (!hit || hit.prop || best < 0) return;
      if (!d) {
        s.drags[c] = { part: best, t: this.trails.begin(hit.point, hit.normal, wide, hit.surface), p: hit.point.clone(), n: hit.normal.clone(), w: wide, off: 0, go: 0 };
        return;
      }
      d.off = 0;
      const k = 1 - Math.exp(-dt * 7);
      _w.copy(d.p);
      d.p.lerp(hit.point, k);
      d.go += (_w.distanceTo(d.p) / dt - d.go) * (1 - Math.exp(-dt * 2.2));
      d.w += (wide - d.w) * (1 - Math.exp(-dt * 5));
      // Back the way it came: a ribbon cannot fold, a new one starts.
      if (d.t.t && _w.subVectors(d.p, d.t.a.p).lengthSq() > 0.0009 && _w.normalize().dot(d.t.t) < -0.2) {
        this.trails.end(d.t);
        s.drags[c] = { ...d, t: this.trails.begin(d.p, d.n, d.w, hit.surface) };
        return;
      }
      // In a pool there is nothing to see of it.
      const gone = this.trails.to(d.t, d.p, d.n, d.w, this.marks.poolAt(d.p, -0.03) >= 0 ? 0.05 : s.wet[best]!);
      if (gone > 0) s.wet[best] = s.wet[best]! * Math.exp(-gone / 1.5);
    });
  }
  /** A hand put down while crawling: red from the wound it held or the pool it went through. */
  palm(a: Actor, at: Vector3, yaw: number, hand: 0 | 1): void {
    if (this.amount <= 0) return;
    const h = this.level.ray(_p.copy(at).setY(at.y + 0.2), DOWN, 0.5);
    if (!h) return;
    if (this.marks.poolAt(h.point) >= 0) a.red[hand] = 10;
    if (a.red[hand] <= 0) return;
    a.red[hand]--;
    this.marks.add('palm', h.point, h.normal, 0.1, h.surface, { along: _v.set(Math.sin(yaw), 0, Math.cos(yaw)), seed: hand * 0.5 + 0.04 * a.red[hand] + 0.02 });
  }
  /** Shoes pick it up and put it down again. */
  step(a: Actor | null, at: Vector3, yaw: number, left: boolean): void {
    if (this.amount <= 0) return;
    const s = a ? this.s.get(a) : null, n = a ? (s?.print ?? 0) : this.shoes;
    const h = this.level.ray(_p.copy(at).setY(at.y + 0.2), DOWN, 0.5);
    if (!h) return;
    const wet = this.marks.poolAt(h.point) >= 0;
    const next = wet ? 11 : Math.max(0, n - 1);
    if (!wet && n > 0) this.marks.add('print', h.point, h.normal, 0.05, h.surface, { along: _v.set(Math.sin(yaw), 0, Math.cos(yaw)), stretch: 2.5, seed: (left ? 0.2 : 0.7) + 0.01 * n });
    if (!a) this.shoes = next;
    else if (s) s.print = next;
    else if (wet) this.s.set(a, { ...state(), print: 11 });
  }
  private drop(a: Actor): void {
    for (const d of this.s.get(a)?.drags ?? []) if (d) this.trails.end(d.t);
    this.s.delete(a);
  }
  /** After first aid or a clean-up. */
  forget(a?: Actor): void {
    if (a) {
      this.drop(a);
      this.leaks = this.leaks.filter((l) => l.a !== a);
      return;
    }
    this.s.clear();
    this.leaks.length = 0;
    this.pools.clear();
    this.cells.clear();
    this.trails.clear();
    this.shoes = 0;
    this.spray.clear();
    this.gibs.clear();
  }
}
const state = (): State => ({ owe: new Map(), wet: new Float32Array(N), drags: WIPES.map(() => null), bathe: 0.5, print: 0 });
/** A pool about a millimetre and a half deep. */
const width = (ml: number): number => 0.0155 * Math.sqrt(ml);
