import * as THREE from 'three';
import { VENT, type Gadget } from '../sim/gadgets';
import type { Game } from '../sim/game';
import { ground } from '../sim/island';
import { RIDES, type Ride } from '../sim/rides';
import { kit, nature } from './library';
import { M, Movers } from './life';
import { GEAR, WHEEL } from './people';
import { SURFACES } from './surface';

/** What people drive, set down, shoot and knock over: everything that moves because somebody did something. */
export type Puff = (x: number, y: number, z: number, o: { v?: [number, number, number]; life?: number; size?: number; grow?: number; g?: number; color: THREE.ColorRepresentation; glow?: number; a?: number }) => void;
const P = new THREE.Vector3(), V = new THREE.Vector3(), W = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), BODY = new THREE.Matrix4(), N = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1);
const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n)), any = (k: number) => (Math.random() - 0.5) * k;
const paint = (hex: number) => { const c = new THREE.Color(hex); c.r = Math.min(1, c.r) + 2; return c; };
const PLAIN = new THREE.Color(1, 1, 1), CHAR = new THREE.Color(0.10, 0.085, 0.08), RIBBONS = [paint(0xd2452f), paint(0xf0e2c0), paint(0x1f7a86), paint(0xe0a03a)];
const WHEELS = ['wheelr', 'wheeld', 'wheelm'], LOOSE = 0.14;
/** Where each of them smokes: left, up, ahead. */
const FUNNEL: Array<Array<[number, number, number]>> = [[[0.30, 1.30, 0.92]], [[-0.42, 2.46, 2.0]], [[0.48, 0.44, -1.5], [-0.48, 0.44, -1.5]]];

interface Springs { spin: number; bob: number; bobV: number; lean: number; leanV: number; nod: number; nodV: number; was: { x: number; z: number; vy: number; yaw: number; v: number }; smoke: number; dust: number; burnt: number; paint: THREE.Color }
export type Stand = { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; steer: number };

/** Vehicles: bodies on springs, four turning wheels, a steering wheel, smoke, dust, and what is left when they burn. */
export class Fleet {
  /** Where each one is drawn this frame, springs and all: seats, hands and the camera go by these. */
  readonly posed: Ride[] = [];
  private springs: Springs[] = [];
  constructor(private game: Game, private mv: Movers, private puff: Puff) {
    for (const [i, d] of RIDES.entries()) { mv.kind(d.id, 60, 60, 1500); mv.kind(WHEELS[i]!, 240, 45, 420); }
    mv.kind('steerwheel', 60, 70, 70);
  }
  honk(id: number): void { const s = this.springs[id]; if (s) s.bobV += 0.5; }
  ram(id: number, v: number): void { const s = this.springs[id]; if (s) { s.nodV -= Math.min(2.2, v * 0.10); s.bobV += Math.min(1.2, v * 0.05); } }
  /** Between two ticks: `k` of the way from `from` to where it is now. */
  pose(from: Stand[], k: number, dt: number, time: number): void {
    const h = Math.min(dt, 0.033);
    this.game.world.rides.forEach((r, i) => {
      const f = from[i], jump = !f || Math.hypot(r.x - f.x, r.z - f.z) > 9, u = jump ? 1 : k, a = f ?? r;
      const q = (this.posed[i] ??= { ...r }), s = (this.springs[i] ??= { spin: i * 1.7, bob: 0, bobV: 0, lean: 0, leanV: 0, nod: 0, nodV: 0, was: { x: r.x, z: r.z, vy: 0, yaw: r.yaw, v: 0 }, smoke: 0, dust: 0, burnt: -1, paint: paint(r.tint) });
      Object.assign(q, r);
      q.x = a.x + (r.x - a.x) * u; q.y = a.y + (r.y - a.y) * u; q.z = a.z + (r.z - a.z) * u;
      q.yaw = a.yaw + Math.atan2(Math.sin(r.yaw - a.yaw), Math.cos(r.yaw - a.yaw)) * u;
      q.pitch = a.pitch + (r.pitch - a.pitch) * u; q.roll = a.roll + (r.roll - a.roll) * u; q.steer = a.steer + (r.steer - a.steer) * u;
      if (!r.moved || dt <= 0) return;
      // ---- springs: the tub squats, dives, leans out of turns and lands heavily
      const w = s.was, fx = -Math.sin(q.yaw), fz = -Math.cos(q.yaw), v = r.vx * fx + r.vz * fz, far = jump ? 0 : (q.x - w.x) * fx + (q.z - w.z) * fz, rate = Math.atan2(Math.sin(q.yaw - w.yaw), Math.cos(q.yaw - w.yaw)) / dt, acc = clamp((v - w.v) / dt, -30, 30);
      s.spin += far / RIDES[r.kind]!.r;
      s.bobV += -clamp(r.vy - w.vy, -9, 9) * (r.floor ? 0.16 : 0.03);
      s.bobV += (-s.bob * 130 - s.bobV * 9) * h; s.bob = clamp(s.bob + s.bobV * h, -0.13, 0.12);
      s.leanV += ((clamp(rate * v * 0.011, -0.16, 0.16) - s.lean) * 95 - s.leanV * 8) * h; s.lean += s.leanV * h;
      s.nodV += ((clamp(acc * 0.007, -0.10, 0.08) - s.nod) * 90 - s.nodV * 8) * h; s.nod = clamp(s.nod + s.nodV * h, -0.2, 0.2);
      s.was = { x: q.x, z: q.z, vy: r.vy, yaw: q.yaw, v: w.v + (v - w.v) * Math.min(1, dt * 12) };
      const driven = (r.seats[0] ?? -1) >= 0 && r.hp > 0;
      q.y += s.bob + (driven ? Math.sin(time * 41 + i) * 0.0035 : 0); q.pitch += s.nod; q.roll += s.lean;
    });
  }
  draw(dt: number, eye: THREE.Vector3, time: number): void {
    this.game.world.rides.forEach((r, i) => {
      const q = this.posed[i], s = this.springs[i];
      if (!q || !s) return;
      const d = RIDES[r.kind]!, off = Math.hypot(q.x - eye.x, q.z - eye.z);
      if (off > 1500) return;
      const dead = r.hp <= 0, tint = dead ? CHAR : s.paint;
      BODY.compose(P.set(q.x, q.y - (dead ? LOOSE : 0), q.z), Q.setFromEuler(E.set(-q.pitch, q.yaw + Math.PI, q.roll + (dead ? 0.05 : 0))), S.setScalar(1));
      M.copy(BODY); this.mv.put(d.id, tint);
      if (off < 420) {
        // Wheels keep to the ground while the body moves on its springs.
        N.compose(P.set(q.x, q.y - s.bob, q.z), Q.setFromEuler(E.set(-(q.pitch - s.nod), q.yaw + Math.PI, q.roll - s.lean)), S);
        for (const [x, z, front] of [[d.track, -d.front, 1], [-d.track, -d.front, 1], [d.track, -d.rear, 0], [-d.track, -d.rear, 0]] as const) {
          if (dead && x > 0 && !front) continue;
          M.compose(P.set(x, d.r - (dead ? 0.1 : 0), z), Q.setFromEuler(E.set(s.spin * (x < 0 ? -1 : 1), (front ? q.steer : 0) + (x < 0 ? Math.PI : 0), dead ? 0.22 : 0)), S).premultiply(N);
          this.mv.put(WHEELS[r.kind]!, dead ? CHAR : PLAIN);
        }
      }
      if (off < 70 && !dead) {
        const a = d.seats[0]!, w = WHEEL[r.kind]!;
        M.compose(P.set(-a[0], a[1] + w[1], -a[2] + w[2]), Q.setFromEuler(E.set(Math.atan2(-w[3], w[4]), 0, 0)).multiply(Q2.setFromAxisAngle(UP, clamp(q.steer * 2.6, -1.25, 1.25))), S).premultiply(BODY);
        this.mv.put('steerwheel');
      }
      if (off > 190) return;
      const v = Math.hypot(r.vx, r.vz), driven = (r.seats[0] ?? -1) >= 0 && !dead, burning = dead && (s.burnt < 0 ? ((s.burnt = time), true) : time - s.burnt < 16);
      // ---- smoke from the funnel in time with the engine, more of it when it is hurt
      s.smoke -= dt * (driven ? 5 + v * 0.7 + (r.steam < 0.98 ? 6 : 0) : dead ? 5 : r.hp < d.hp * 0.35 ? 4 : 0);
      if (s.smoke < 0) {
        s.smoke = 1;
        const hurt = dead ? 1 : clamp(1.4 - (r.hp / d.hp) * 3), shade = 0.62 - hurt * 0.5, list = FUNNEL[r.kind]!, at = dead ? [any(0.8), 0.9, any(1.4) + 0.6] as const : list[Math.floor(Math.random() * list.length)]!;
        W.set(at[0], at[1], at[2]).applyMatrix4(BODY);
        const back = !dead && at[2] < 0;
        this.puff(W.x, W.y, W.z, { v: [r.vx * 0.35 + any(0.5) + (back ? Math.sin(q.yaw) * 2 : 0), back ? 0.4 : 1.5 + hurt, r.vz * 0.35 + any(0.5) + (back ? Math.cos(q.yaw) * 2 : 0)], life: 0.9 + hurt * 1.3, size: 0.09 + hurt * 0.12, grow: 0.42 + hurt * 0.9, g: -0.4, color: new THREE.Color(shade, shade * 0.97, shade * 0.92), a: 0.34 + hurt * 0.2 });
      }
      if (burning && Math.random() < dt * 34) { W.set(any(1.2), 0.7 + Math.random() * 0.3, any(2.6)).applyMatrix4(BODY); this.puff(W.x, W.y, W.z, { v: [any(0.5), 2.2, any(0.5)], life: 0.4 + Math.random() * 0.2, size: 0.24, grow: 0.12, color: Math.random() < 0.6 ? 0xff7a22 : 0xffc060, glow: 5 }); }
      // ---- dust and turf behind the back wheels
      if (r.floor && v > 5 && r.moved && off < 110) {
        s.dust -= dt * (v * 0.9 + Math.abs(-Math.sin(q.yaw + Math.PI / 2) * r.vx - Math.cos(q.yaw + Math.PI / 2) * r.vz) * 5);
        if (s.dust < 0) { s.dust = 1; for (const x of [d.track, -d.track]) { W.set(x, 0.1, -d.rear).applyMatrix4(N); if (r.y < -0.3) this.puff(W.x, 0.05, W.z, { v: [r.vx * 0.3 + any(3), 3 + Math.random() * 2, r.vz * 0.3 + any(3)], life: 0.5, size: 0.12, grow: 0.3, g: 9, color: 0xe6f0f0, a: 0.6 }); else this.puff(W.x, W.y, W.z, { v: [r.vx * 0.12 + any(1.2), 0.9, r.vz * 0.12 + any(1.2)], life: 1.0, size: 0.16, grow: 0.85, color: 0xb59a74, a: 0.22 }); } }
      }
    });
  }
}

/** Plates, pads, springboards and braziers, and the vents the island breathes through. */
export class Contraptions {
  private acts = new Map<number, { born: number; k: number; at: number }>();
  private mist = 0;
  constructor(private game: Game, private mv: Movers, private puff: Puff) {
    for (const [n, near, end] of [['bramble', 30, 170], ['thorns', 45, 120], ['gust', 34, 260], ['gustfan', 34, 120], ['spring', 30, 200], ['coil', 30, 90], ['springtop', 34, 260], ['brazier', 26, 200], ['blowhole', 45, 620]] as const) mv.kind(n, 140, near, end);
    mv.kind('ribbon', 140, 200, 200);
  }
  set(id: number, time: number): void { this.acts.set(id, { born: time, k: -1, at: -9 }); }
  spring(id: number, k: number, time: number): void { const a = this.acts.get(id) ?? { born: -9, k: 0, at: 0 }; a.k = k; a.at = time; this.acts.set(id, a); }
  unset(g: Gadget): void { this.acts.delete(g.id); for (let i = 0; i < 12; i++) this.puff(g.x, g.y + 0.2, g.z, { v: [any(4), 1.5 + Math.random() * 3, any(4)], life: 0.5 + Math.random() * 0.4, size: 0.035, g: 10, color: g.kind === 3 && i % 2 ? 0xff9a4a : 0x7a5a40, ...(g.kind === 3 && i % 2 ? { glow: 5 } : {}) }); }
  draw(dt: number, eye: THREE.Vector3, time: number): void {
    this.mist += dt;
    const beat = this.mist > 0.05; if (beat) this.mist = 0;
    for (const g of this.game.world.gadgets.values()) {
      const off = Math.hypot(g.x - eye.x, g.y - eye.y, g.z - eye.z);
      if (off > 620) continue;
      const a = this.acts.get(g.id), age = a ? time - a.born : 9, t = a ? time - a.at : 9, pop = age < 0.45 ? 1 - Math.exp(-age * 15) * Math.cos(age * 19) : 1;
      if (g.id >= VENT) {
        this.mv.at('blowhole', g.x, g.y, g.z, g.id * 1.3);
        if (off < 200) for (let i = 0; i < 4; i++) { const b = i * Math.PI / 2 + 0.4 + g.id * 1.3, w = time * 9 + i * 1.9; this.mv.at('ribbon', g.x + Math.cos(b) * 1.55, g.y + 1.84, g.z - Math.sin(b) * 1.55, b - Math.PI / 2 + Math.sin(w * 0.7) * 0.22, 0.85 + Math.sin(w) * 0.24, Math.sin(w * 1.3) * 0.3, 1.25, RIBBONS[(i + g.id) % 4]); }
        const burst = a && t < 0.5;
        if (beat && off < 170) for (let i = burst ? 5 : 1; i > 0; i--) { const b = Math.random() * 6.283, r = Math.random() * 0.75; this.puff(g.x + Math.cos(b) * r, g.y + 0.25, g.z + Math.sin(b) * r, { v: [Math.cos(b) * 0.4, 9 + Math.random() * 8, Math.sin(b) * 0.4], life: 0.9 + Math.random() * 0.5, size: 0.10, grow: 0.7, g: 3, color: 0xeef4f2, a: 0.20 }); }
        continue;
      }
      const shake = a && a.k === 0 && t < 0.3 ? Math.sin(t * 90) * 0.02 : 0;
      BODY.compose(P.set(g.x + shake, g.y, g.z), g.nx || g.nz ? Q.setFromUnitVectors(UP, V.set(g.nx, 0, g.nz)) : Q.setFromAxisAngle(UP, g.yaw), S.setScalar(Math.max(0.01, pop)));
      const put = (n: string, y = 0, sy = 1, turn = 0) => { M.compose(P.set(0, y, 0), Q.setFromAxisAngle(UP, turn), S.set(1, sy, 1)).premultiply(BODY); this.mv.put(n); };
      if (g.kind === 0) {
        put('bramble');
        const up = a && a.k === 1 ? (t < 0.07 ? t / 0.07 : t < 1.1 ? 1 + 0.12 * Math.exp(-t * 8) * Math.cos(t * 30) : 1 - (t - 1.1) / 0.6) : 0;
        if (up > 0.02) put('thorns', 0.06, up);
      } else if (g.kind === 1) {
        const whirl = a && a.k === 2 ? 34 * Math.exp(-t * 1.6) : 0;
        put('gust'); put('gustfan', 0, 1, time * 5 + (whirl ? (34 / 1.6) * (1 - Math.exp(-t * 1.6)) : 0));
        if (beat && off < 90) this.puff(g.x + any(0.8), g.y + 0.2, g.z + any(0.8), { v: [any(0.4), whirl > 6 ? 16 : 3.2, any(0.4)], life: 0.7, size: 0.06, grow: whirl > 6 ? 0.8 : 0.3, g: 1, color: 0xeef4f2, a: 0.24 });
      } else if (g.kind === 2) {
        const h = Math.max(0.13, 0.24 + (a && a.k === 2 ? 0.66 * Math.exp(-t * 3.6) * Math.cos(t * 17) : 0));
        put('spring'); put('coil', 0.07, h / 0.92); put('springtop', 0.10 + h);
      } else {
        put('brazier');
        if (off < 90 && Math.random() < dt * 30 * Math.min(1, g.left / 4)) this.puff(g.x + any(0.34), g.y + 0.62, g.z + any(0.34), { v: [any(0.3), 1.5 + Math.random(), any(0.3)], life: 0.36 + Math.random() * 0.2, size: 0.15, color: Math.random() < 0.6 ? 0xff7a22 : 0xffc060, glow: 4.5 });
        if (off < 90 && Math.random() < dt * 7) this.puff(g.x + any(0.4), g.y + 0.7, g.z + any(0.4), { v: [any(0.8), 1.6 + Math.random() * 1.4, any(0.8)], life: 1.4, size: 0.014, g: -0.5, color: 0xffa040, glow: 6 });
      }
    }
  }
}

/** Shots you can see go by: a short bright streak travelling down the line of fire. */
export class Streaks {
  readonly mesh: THREE.InstancedMesh;
  private list: Array<{ a: THREE.Vector3; d: THREE.Vector3; len: number; at: number; w: number; v: number }> = [];
  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.18, 1, 5, 1, true).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(5.5, 3.7, 1.5), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), 220);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
  }
  add(a: THREE.Vector3, b: readonly [number, number, number], w: number, v = 330): void {
    const d = new THREE.Vector3(b[0] - a.x, b[1] - a.y, b[2] - a.z), len = d.length();
    if (len < 3 || this.list.length >= 220) return;
    this.list.push({ a: a.clone(), d: d.divideScalar(len), len, at: 1.5 + Math.random() * 2, w, v });
  }
  update(dt: number, eye: THREE.Vector3): void {
    let n = 0;
    this.list = this.list.filter((s) => (s.at += dt * s.v) - 11 < s.len);
    for (const s of this.list) {
      const h = Math.min(s.len, s.at), t = Math.max(0, s.at - 11), l = h - t;
      if (l < 0.05) continue;
      P.copy(s.a).addScaledVector(s.d, (h + t) / 2);
      const w = s.w * Math.max(1, P.distanceTo(eye) * 0.055);
      this.mesh.setMatrixAt(n++, N.compose(P, Q.setFromUnitVectors(FWD, s.d), S.set(w, w, l)));
    }
    this.mesh.count = n; this.mesh.visible = n > 0; this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Small hard things: empty cases, splintered boards, bricks, bent sheet. They fly, bounce, settle and are gone. */
type BitKind = 'casing' | 'shell' | 'board' | 'brick' | 'sheet';
export class Bits {
  readonly group = new THREE.Group();
  private kinds = new Map<BitKind, { m: THREE.InstancedMesh; l: Array<{ p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; ax: THREE.Vector3; w: number; t: number; life: number; floor: number; s: number; lie: number; hit: boolean }> }>();
  onLand: ((k: BitKind, x: number, z: number) => void) | null = null;
  constructor(mat: THREE.Material) {
    const lump = (x: number, y: number, z: number, hex: number, surf: (typeof SURFACES)[number]) => { const g = new THREE.BoxGeometry(x, y, z), c = new THREE.Color(hex), n = g.getAttribute('position').count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b, (SURFACES.indexOf(surf) + 0.5) / 32], i * 4); g.setAttribute('color', new THREE.BufferAttribute(a, 4)); return g; };
    const geo: Record<BitKind, [THREE.BufferGeometry, number]> = { casing: [kit.get('casing')![0]!, 90], shell: [kit.get('shell')![0]!, 40], board: [lump(0.17, 0.045, 0.85, 0xc79a5b, 'boards'), 130], brick: [lump(0.24, 0.10, 0.13, 0xb4614a, 'brick'), 130], sheet: [lump(0.42, 0.025, 0.34, 0xd08a52, 'steel'), 90] };
    for (const [k, [g, cap]] of Object.entries(geo) as Array<[BitKind, [THREE.BufferGeometry, number]]>) { const m = new THREE.InstancedMesh(g, mat, cap); m.count = 0; m.frustumCulled = false; m.castShadow = k.length > 4 && k !== 'casing' && k !== 'shell'; m.receiveShadow = true; m.setColorAt(0, PLAIN); this.group.add(m); this.kinds.set(k, { m, l: [] }); }
  }
  add(k: BitKind, x: number, y: number, z: number, v: [number, number, number], floor: number, s = 1, life = 1.6, tint?: number): void {
    const o = this.kinds.get(k)!;
    if (o.l.length >= o.m.instanceMatrix.count) o.l.shift();
    o.l.push({ p: new THREE.Vector3(x, y, z), v: new THREE.Vector3(...v), q: new THREE.Quaternion().setFromAxisAngle(V.set(any(1), any(1), any(1)).normalize(), Math.random() * 6), ax: new THREE.Vector3(any(1), any(1), any(1)).normalize(), w: 6 + Math.random() * 12, t: 0, life: life * (0.8 + Math.random() * 0.4), floor, s, lie: tint ?? 0xffffff, hit: false });
  }
  update(dt: number): void {
    const h = Math.min(dt, 0.05), c = V;
    for (const [k, o] of this.kinds) {
      if (!o.l.length && !o.m.count) continue;
      o.l = o.l.filter((b) => (b.t += h) < b.life);
      const low = k === 'casing' || k === 'shell' ? 0.012 : 0.05;
      o.l.forEach((b, i) => {
        b.v.y -= 15 * h; b.p.addScaledVector(b.v, h);
        if (b.p.y < b.floor + low) { b.p.y = b.floor + low; if (b.v.y < -1 && !b.hit) { b.hit = true; this.onLand?.(k, b.p.x, b.p.z); } b.v.y = b.v.y < -1.2 ? -b.v.y * 0.32 : 0; b.v.x *= 0.62; b.v.z *= 0.62; b.w *= 0.5; }
        b.q.premultiply(Q.setFromAxisAngle(b.ax, b.w * h));
        const s = b.s * clamp((b.life - b.t) * 4);
        o.m.setMatrixAt(i, N.compose(b.p, b.q, c.setScalar(s)));
        o.m.setColorAt(i, TINT.set(b.lie));
      });
      o.m.count = o.l.length; o.m.visible = o.m.count > 0; o.m.instanceMatrix.needsUpdate = true; if (o.m.instanceColor) o.m.instanceColor.needsUpdate = true;
    }
  }
}
const TINT = new THREE.Color();

/** Trees do not blink out: they creak over, away from whatever felled them, crash down and sink into the grass. */
export class Timber {
  readonly group = new THREE.Group();
  private list: Array<{ meshes: THREE.InstancedMesh[]; base: THREE.Matrix4; x: number; y: number; z: number; ax: THREE.Vector3; a: number; v: number; t: number; down: number; rest: number; r: number }> = [];
  onDown: ((x: number, y: number, z: number, r: number) => void) | null = null;
  constructor(private bark: THREE.Material, private leaf: THREE.Material, private depth: THREE.Material) {}
  fell(kind: string, m: THREE.Matrix4, tint: THREE.Color | undefined, dx: number, dz: number, hard: boolean): void {
    if (this.list.length > 7) return;
    const e = nature.get(kind)?.[0], l = Math.hypot(dx, dz) || 1;
    if (!e) return;
    const meshes = ([[e.bark, this.bark], [e.leaf, this.leaf]] as const).flatMap(([g, mat]) => { if (!g) return []; const q = new THREE.InstancedMesh(g, mat, 1); q.setMatrixAt(0, m); q.setColorAt(0, tint ?? PLAIN); q.castShadow = q.receiveShadow = true; q.frustumCulled = false; if (mat === this.leaf) q.customDepthMaterial = this.depth; this.group.add(q); return [q]; });
    P.setFromMatrixPosition(m); S.setFromMatrixScale(m);
    const x = P.x, y = P.y, z = P.z, r = S.x, ahead = ground(x + (dx / l) * r * 0.7, z + (dz / l) * r * 0.7);
    this.list.push({ meshes, base: m.clone(), x, y, z, ax: new THREE.Vector3(dz / l, 0, -dx / l), a: 0.02, v: hard ? 1.1 : 0.12, t: 0, down: 0, rest: clamp(Math.PI / 2 - 0.10 - Math.atan2(ahead - y, r * 0.7), 0.9, 1.9), r });
  }
  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const f = this.list[i]!;
      f.t += dt;
      if (!f.down) { f.v += Math.sin(f.a) * 4.4 * dt; f.a += f.v * dt; if (f.a >= f.rest) { f.a = f.rest; if (f.v > 0.5) { f.v *= -0.20; const q = f.r * 0.6; this.onDown?.(f.x - f.ax.z * q, f.y, f.z + f.ax.x * q, f.r); } else f.v = 0; if (f.v === 0 || f.t > 5) f.down = 0.001; if (Math.abs(f.v) < 0.14) f.down = 0.001; } } else f.down += dt;
      const sink = clamp((f.down - 0.7) / 1.4);
      N.makeTranslation(f.x, f.y - sink * f.r * 0.32, f.z).multiply(BODY.makeRotationAxis(f.ax, f.a)).multiply(M.makeTranslation(-f.x, -f.y, -f.z)).multiply(f.base);
      for (const m of f.meshes) { m.setMatrixAt(0, N); m.instanceMatrix.needsUpdate = true; }
      if (sink >= 1) { for (const m of f.meshes) { m.removeFromParent(); m.dispose(); } this.list.splice(i, 1); }
    }
  }
}

/** Thin lines of cloud off the wing tips. */
const LINKS = 18, WINGS = 28;
export class Trails {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private lines = new Map<string, { p: number[]; seen: number; k: number; slot: number }>();
  private free = Array.from({ length: WINGS }, (_, i) => i);
  private next = 0;
  constructor() {
    const g = new THREE.BufferGeometry(), idx: number[] = [], side = new Float32Array(WINGS * LINKS * 2);
    for (let w = 0; w < WINGS; w++) for (let i = 0; i < LINKS; i++) { const b = (w * LINKS + i) * 2; side[b] = -1; side[b + 1] = 1; if (i < LINKS - 1) idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(WINGS * LINKS * 6), 3)); g.setAttribute('aDir', new THREE.BufferAttribute(new Float32Array(WINGS * LINKS * 6), 3)); g.setAttribute('aS', new THREE.BufferAttribute(side, 1)); g.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(WINGS * LINKS * 2), 1)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'attribute vec3 aDir; attribute float aS, aK; varying float k; void main(){ vec3 v = position - cameraPosition; k = aK * smoothstep(2.0, 11.0, length(v)); vec3 n = cross(aDir, v); float l = length(n); vec3 p = position + (l > 1e-5 ? n / l : vec3(0.0)) * aS * (0.025 + 0.035 * (1.0 - aK)); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }',
      fragmentShader: 'varying float k; void main(){ gl_FragColor = vec4(vec3(0.95, 0.97, 1.0), k * k * 0.42); }' }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3;
  }
  /** One wing tip, this frame; `k` how strongly it shows. */
  tip(id: string, x: number, y: number, z: number, k: number): void {
    let l = this.lines.get(id);
    if (!l) { const slot = this.free.pop(); if (slot === undefined) return; l = { p: [], seen: 0, k: 0, slot }; this.lines.set(id, l); for (let i = 0; i < LINKS; i++) l.p.push(x, y, z); }
    l.p[0] = x; l.p[1] = y; l.p[2] = z; l.seen = 0; l.k += (k - l.k) * 0.12;
  }
  update(dt: number): void {
    const g = this.mesh.geometry, pos = g.getAttribute('position') as THREE.BufferAttribute, dir = g.getAttribute('aDir') as THREE.BufferAttribute, ak = g.getAttribute('aK') as THREE.BufferAttribute;
    this.next += dt;
    const step = this.next > 0.045; if (step) this.next = 0;
    for (const [id, l] of this.lines) {
      l.seen += dt;
      if (l.seen > 0.1) l.k *= Math.exp(-dt * 5);
      if (step) for (let i = LINKS - 1; i > 0; i--) for (let c = 0; c < 3; c++) l.p[i * 3 + c] = l.p[(i - 1) * 3 + c]!;
      const dead = l.seen > 1;
      for (let i = 0; i < LINKS; i++) { const b = (l.slot * LINKS + i) * 2, a = Math.max(0, i - 1) * 3, z = Math.min(LINKS - 1, i + 1) * 3, p = i * 3; for (const v of [b, b + 1]) { pos.setXYZ(v, l.p[p]!, l.p[p + 1]!, l.p[p + 2]!); dir.setXYZ(v, l.p[z]! - l.p[a]!, l.p[z + 1]! - l.p[a + 1]!, l.p[z + 2]! - l.p[a + 2]!); ak.setX(v, dead ? 0 : l.k * (1 - i / (LINKS - 1))); } }
      if (dead) { this.free.push(l.slot); this.lines.delete(id); }
    }
    this.mesh.visible = this.lines.size > 0;
    pos.needsUpdate = dir.needsUpdate = ak.needsUpdate = true;
  }
}
/** The pale shape of a contraption where it would go. */
export class GearGhost {
  readonly group = new THREE.Group();
  private kind = -1;
  private mat = new THREE.MeshBasicMaterial({ color: 0x6fd6c9, transparent: true, opacity: 0.45, depthWrite: false });
  show(g: { kind: number; x: number; y: number; z: number; yaw: number; nx: number; nz: number } | null): void {
    this.group.visible = !!g;
    if (!g) return;
    if (g.kind !== this.kind) { this.kind = g.kind; this.group.clear(); for (const n of GEAR[g.kind]!) { const m = new THREE.Mesh(kit.get(n)![0]!, this.mat); if (n === 'springtop') m.position.y = 0.34; this.group.add(m); } }
    this.group.position.set(g.x, g.y, g.z);
    if (g.nx || g.nz) this.group.quaternion.setFromUnitVectors(UP, V.set(g.nx, 0, g.nz)); else this.group.quaternion.setFromAxisAngle(UP, g.yaw);
  }
}
