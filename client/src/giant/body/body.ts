/**
 * The subject's body, built procedurally: a smooth, untextured, normally proportioned adult in
 * 14 rigid pieces that ride the ragdoll bodies. Every piece is a lofted surface around its part's
 * long axis — a cross-section radius R(s, φ) at each distance s along the axis and angle φ around
 * it — so any point on the skin has exact (φ, s) coordinates. Those double as texture coordinates
 * into a per-subject "blood skin" atlas (one tile per part, see skin.ts), which is what lets blood
 * run down the skin, soak around wounds, smear and drip.
 *
 * The trunk is one continuous torso cut at the joints; the head has a face (nose, brow, eye
 * sockets, lips, chin, ears); forearms end in a flattened hand with a thumb; feet have a flat sole.
 */
import * as THREE from 'three';
import { PARTS, type BodyPlan } from './anatomy';
import { anatomyGeometry } from './anatomy-visual';
import { skinnedMeshes, bonesOf, PROXY_MATS, HUMAN_TEX, type HumanSkin } from './assets';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildDetailRig, DetailState, type DetailRig, type HandPose } from './hands';
import type { Wound } from './physiology';

export const ATLAS = 1024;
const COLS = 4;
const TILE = 1 / COLS;
/** Texture-space rectangle of a part's tile (with a small inset against bleeding). */
export function tileRect(part: number): { x: number; y: number; w: number; h: number } {
  const pad = 2 / ATLAS;
  return { x: (part % COLS) * TILE + pad, y: Math.floor(part / COLS) * TILE + pad, w: TILE - 2 * pad, h: TILE - 2 * pad };
}

const TAU = Math.PI * 2;
const g = (x: number, c: number, w: number): number => Math.exp(-(((x - c) / w) ** 2));
const sstep = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const wrapA = (a: number): number => {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
};
/** Superellipse radius in direction φ with semi-axes a (along ax) and b (along az). */
const se = (phi: number, a: number, b: number, n: number): number => {
  const c = Math.abs(Math.cos(phi)) / a,
    s = Math.abs(Math.sin(phi)) / b;
  return 1 / Math.pow(Math.pow(c, n) + Math.pow(s, n), 1 / n);
};
/** Piecewise-smooth curve through keys [x, y]. */
const curve = (keys: [number, number][], x: number): number => {
  if (x <= keys[0]![0]) return keys[0]![1];
  for (let i = 1; i < keys.length; i++) {
    const [x1, y1] = keys[i]!;
    if (x <= x1) {
      const [x0, y0] = keys[i - 1]!;
      return y0 + (y1 - y0) * sstep(x0, x1, x);
    }
  }
  return keys[keys.length - 1]![1];
};
/** Rounded end caps: 1 in the middle, closing like a sphere over `cap` beyond each end. */
const dome = (s: number, a: number, b: number, capA: number, capB: number): number => {
  if (s < a) return Math.sqrt(Math.max(0, 1 - ((a - s) / capA) ** 2));
  if (s > b) return Math.sqrt(Math.max(0, 1 - ((s - b) / capB) ** 2));
  return 1;
};

interface PartShape {
  sMin: number;
  sMax: number;
  /** Cross-section centre offset (along ax, along az) at s. */
  cx(s: number): number;
  cz(s: number): number;
  R(s: number, phi: number): number;
  nv: number;
}

const _a = new THREE.Vector3(),
  _b = new THREE.Vector3(),
  _c = new THREE.Vector3(),
  _d = new THREE.Vector3();

export class BodyShape {
  readonly parts: PartShape[];
  /** A MakeHuman body: the part shapes are fitted to its mesh rather than modelled. */
  readonly human: boolean;
  constructor(readonly plan: BodyPlan, readonly female = false) {
    this.human = plan.template.human;
    if (this.human) {
      this.parts = fitHuman(plan, humanData(plan));
      return;
    }
    const k = plan.height / 1.78;
    const fits = plan.fits;
    const idx = (id: string): number => PARTS.findIndex((p) => p.id === id);
    const F = (id: string) => fits[idx(id)]!;
    // ── Torso, as one surface over world height, cut into pelvis / abdomen / chest.
    const pel = F('pelvis'),
      abd = F('abdomen'),
      che = F('chest'),
      head = F('head');
    const yb = pel.origin.y + pel.t0 - 0.005,
      yt = head.origin.y;
    const tau = (y: number): number => (y - yb) / (yt - yb);
    const fem = female ? 1 : 0;
    const HW: [number, number][] = [
      [0, 0.16 + fem * 0.02],
      [0.08, 0.182 + fem * 0.02],
      [0.2, 0.178 + fem * 0.02],
      [0.32, 0.15 - fem * 0.005],
      [0.42, 0.14 - fem * 0.012],
      [0.55, 0.146 - fem * 0.01],
      [0.7, 0.158 - fem * 0.012],
      [0.84, 0.168 - fem * 0.015],
      [0.92, 0.176 - fem * 0.02],
      [0.965, 0.155 - fem * 0.015],
      [1, 0.115],
      [1.035, 0.072],
      [1.07, 0.06],
    ];
    const FR: [number, number][] = [
      [0, 0.085],
      [0.15, 0.095],
      [0.35, 0.1],
      [0.55, 0.104],
      [0.72, 0.114 + fem * 0.03],
      [0.86, 0.1],
      [0.95, 0.075],
      [1.02, 0.058],
      [1.1, 0.054],
    ];
    const BK: [number, number][] = [
      [0, 0.095],
      [0.12, 0.122 + fem * 0.01],
      [0.25, 0.11],
      [0.4, 0.085],
      [0.6, 0.095],
      [0.8, 0.1],
      [0.92, 0.092],
      [1, 0.065],
      [1.04, 0.05],
      [1.1, 0.05],
    ];
    // Centre line (forward offset) from the fitted boxes.
    const zAt: [number, number][] = [
      [0, pel.origin.z + (pel.box?.center.z ?? 0)],
      [tau(abd.origin.y + (abd.box?.center.y ?? 0)), abd.origin.z + (abd.box?.center.z ?? 0)],
      [tau(che.origin.y + (che.box?.center.y ?? 0)), che.origin.z + (che.box?.center.z ?? 0)],
      [1, head.origin.z - 0.004 * k],
      [1.1, head.origin.z - 0.004 * k],
    ];
    const xMid = (pel.origin.x + che.origin.x) / 2;
    const torso = (o: THREE.Vector3, s0: number, s1: number, bottom: boolean): PartShape => ({
      sMin: bottom ? s0 - 0.055 * k : s0,
      sMax: s1,
      nv: 28,
      cx: () => xMid - o.x,
      cz: (s) => curve(zAt, tau(o.y + s)) - o.z,
      R: (s, phi) => {
        const t = tau(o.y + s);
        const hw = curve(HW, t) * k,
          dep = (Math.sin(phi) > 0 ? curve(FR, t) : curve(BK, t)) * k;
        let r = se(phi, hw, dep, 2.3 + 0.5 * sstep(0.7, 0.95, t));
        if (bottom) r *= dome(s, s0 + 0.0001, 1e9, 0.055 * k, 1);
        // Chest / breasts, shoulder blades, navel and the groove of the spine.
        const a = wrapA(phi - Math.PI / 2);
        r += (0.008 + fem * 0.03) * k * (g(a, 0.55, 0.32) + g(a, -0.55, 0.32)) * g(t, 0.74 - fem * 0.03, 0.07);
        r -= 0.004 * k * g(a, 0, 0.06) * g(t, 0.42, 0.02);
        const back = wrapA(phi + Math.PI / 2);
        r -= 0.006 * k * g(back, 0, 0.1) * sstep(0.2, 0.4, t) * (1 - sstep(0.9, 0.98, t));
        r += 0.006 * k * (g(back, 0.7, 0.3) + g(back, -0.7, 0.3)) * g(t, 0.82, 0.07);
        return r;
      },
    });
    const ov = 0.014 * k;
    /** Where a limb's child joint sits along its axis (the far end's ball). */
    const jointS = (i: number): number => {
      const child = PARTS.findIndex((q) => q.parent === PARTS[i]!.id);
      const f = fits[i]!;
      return child >= 0 ? _a.subVectors(fits[child]!.origin, f.origin).dot(f.axis) : f.t1;
    };
    const shapes: PartShape[] = [];
    PARTS.forEach((p, i) => {
      const f = fits[i]!;
      const o = f.origin;
      const key = p.id.replace(/[LR]$/, '');
      if (p.id === 'pelvis') shapes[i] = torso(o, yb - o.y, abd.origin.y - o.y + ov, true);
      else if (p.id === 'abdomen') shapes[i] = torso(o, -ov, che.origin.y - o.y + ov, false);
      else if (p.id === 'chest') shapes[i] = torso(o, -ov, yt - o.y + 0.04 * k, false);
      else if (p.id === 'head') shapes[i] = headShape(k);
      else if (key === 'thigh') shapes[i] = limb(f, jointS(i), (u, phi) => {
          const a = wrapA(phi - Math.PI / 2);
          return (curve([[0, 0.076], [0.18, 0.083], [0.6, 0.069], [0.93, 0.057], [1, 0.057]], u) + 0.008 * g(a, 0, 0.9) * g(u, 0.5, 0.25) + fem * 0.008 * (1 - u)) * k;
        });
      else if (key === 'shin') shapes[i] = limb(f, jointS(i), (u, phi) => {
          const back = wrapA(phi + Math.PI / 2);
          return (curve([[0, 0.054], [0.2, 0.05], [0.72, 0.038], [0.93, 0.034], [1, 0.034]], u) + 0.018 * g(back, 0, 0.9) * g(u, 0.27, 0.16)) * k;
        });
      else if (key === 'uarm') shapes[i] = limb(f, jointS(i), (u, phi) => {
          const out = wrapA(phi - Math.PI);
          return (curve([[0, 0.05], [0.35, 0.047], [1, 0.042]], u) + 0.008 * g(out, 0, 1) * g(u, 0.2, 0.2)) * k;
        });
      else if (key === 'farm') shapes[i] = forearm(f, k, fem);
      else if (key === 'foot') shapes[i] = foot(f, k);
    });
    this.parts = shapes;
  }

  /** Body-frame point and outward normal of a face opening (nostrils, mouth, ears, inner eye corners). */
  landmark(id: 'nose' | 'mouth' | 'earL' | 'earR' | 'eyeL' | 'eyeR'): { local: THREE.Vector3; normal: THREE.Vector3; phi: number; v: number } {
    const head = PARTS.findIndex((p) => p.id === 'head');
    if (this.human) return this.humanLandmark(head, id);
    const hp = this.parts[head]!;
    const k = this.plan.height / 1.78;
    const F = Math.PI / 2;
    const [phi, z] = {
      nose: [F + (Math.random() - 0.5) * 0.1, 0.161],
      mouth: [F + (Math.random() - 0.5) * 0.3, 0.139],
      earL: [0.03, 0.19],
      earR: [Math.PI - 0.03, 0.19],
      eyeL: [F - 0.3, 0.197],
      eyeR: [F + 0.3, 0.197],
    }[id] as [number, number];
    const v = (z * k - hp.sMin) / (hp.sMax - hp.sMin);
    return { local: this.surf(head, phi, v), normal: this.normal(head, phi, v), phi, v };
  }

  private humanLandmark(head: number, id: 'nose' | 'mouth' | 'earL' | 'earR' | 'eyeL' | 'eyeR'): { local: THREE.Vector3; normal: THREE.Vector3; phi: number; v: number } {
    const L = this.plan.template.landmarks!;
    const r = (a: number): number => (Math.random() - 0.5) * a;
    const p = new THREE.Vector3(),
      n = new THREE.Vector3(0, 0, 1);
    if (id === 'nose') {
      // Nostrils: just under and behind the tip.
      p.copy(L.nose!).add(new THREE.Vector3(r(0.012), -0.011, -0.009));
      n.set(0, -0.6, 1).normalize();
    } else if (id === 'mouth') p.copy(L.mouth!).add(new THREE.Vector3(r(0.026), -0.002, -0.002));
    else if (id === 'earL' || id === 'earR') {
      p.copy(L[id]!);
      n.set(id === 'earL' ? 1 : -1, 0, 0);
    } else {
      // Inner corner of the eye (the tear duct).
      const c = L[id]!;
      const R = this.plan.template.eyeRadius ?? 0.012;
      p.copy(c).add(new THREE.Vector3(-Math.sign(c.x) * R * 0.75, -R * 0.15, R * 0.6));
    }
    const local = p.sub(this.plan.fits[head]!.origin);
    const q = this.param(head, local);
    return { local, normal: n, phi: q.phi, v: Math.max(0, Math.min(1, q.v)) };
  }

  /** Body-frame point on the skin of a part at (φ, v ∈ 0..1). */
  surf(i: number, phi: number, v: number, out = new THREE.Vector3()): THREE.Vector3 {
    const ps = this.parts[i]!;
    const f = this.plan.fits[i]!;
    const s = ps.sMin + v * (ps.sMax - ps.sMin);
    const r = ps.R(s, phi);
    return out
      .copy(f.axis)
      .multiplyScalar(s)
      .addScaledVector(f.ax, ps.cx(s) + Math.cos(phi) * r)
      .addScaledVector(f.az, ps.cz(s) + Math.sin(phi) * r);
  }

  /** Outward skin normal (body frame) at (φ, v). */
  normal(i: number, phi: number, v: number, out = new THREE.Vector3()): THREE.Vector3 {
    const e = 0.004,
      ev = 0.004;
    const pa = this.surf(i, phi + e, v, _a),
      pb = this.surf(i, phi - e, v, _b);
    const du = pa.sub(pb);
    const pc = this.surf(i, phi, Math.min(1, v + ev), _c),
      pd = this.surf(i, phi, Math.max(0, v - ev), _d);
    const dv = pc.sub(pd);
    out.crossVectors(dv, du);
    if (out.lengthSq() < 1e-14) {
      const f = this.plan.fits[i]!;
      return out.copy(f.axis).multiplyScalar(v < 0.5 ? -1 : 1);
    }
    out.normalize();
    // Outward: away from the axis line.
    const f = this.plan.fits[i]!;
    const ps = this.parts[i]!;
    const s = ps.sMin + v * (ps.sMax - ps.sMin);
    const p = this.surf(i, phi, v, _a);
    const radial = p.sub(_b.copy(f.axis).multiplyScalar(s).addScaledVector(f.ax, ps.cx(s)).addScaledVector(f.az, ps.cz(s)));
    if (radial.lengthSq() > 1e-10 ? out.dot(radial) < 0 : out.dot(f.axis) * (v - 0.5) < 0) out.negate();
    return out;
  }

  /** Surface coordinates of a body-frame point (nearest skin point along its radial line). */
  param(i: number, local: THREE.Vector3): { phi: number; v: number; rad: number; R: number } {
    const ps = this.parts[i]!;
    const f = this.plan.fits[i]!;
    const s = local.dot(f.axis);
    const sc = Math.max(ps.sMin, Math.min(ps.sMax, s));
    const x = local.dot(f.ax) - ps.cx(sc),
      z = local.dot(f.az) - ps.cz(sc);
    let phi = Math.atan2(z, x);
    if (phi < 0) phi += TAU;
    const v = (s - ps.sMin) / (ps.sMax - ps.sMin);
    return { phi, v, rad: Math.hypot(x, z), R: ps.R(sc, phi) };
  }

  /** Atlas UV of (φ, v) on a part. */
  uv(i: number, phi: number, v: number): [number, number] {
    const t = tileRect(i);
    const u = (((phi / TAU) % 1) + 1) % 1;
    return [t.x + u * t.w, t.y + Math.max(0, Math.min(1, v)) * t.h];
  }

  /** Metres of skin per unit of (φ, v) at a point, for sizing brush stamps. */
  scale(i: number, phi: number, v: number): { du: number; dv: number } {
    const ps = this.parts[i]!;
    const s = ps.sMin + v * (ps.sMax - ps.sMin);
    const r = Math.max(0.004, ps.R(s, phi));
    return { du: TAU * r, dv: ps.sMax - ps.sMin };
  }

  geometry(i: number): THREE.BufferGeometry {
    const ps = this.parts[i]!;
    const NP = 40,
      NV = ps.nv;
    const pos: number[] = [],
      nrm: number[] = [],
      uv: number[] = [],
      index: number[] = [];
    const p = new THREE.Vector3(),
      n = new THREE.Vector3();
    for (let j = 0; j <= NV; j++) {
      const v = j / NV;
      for (let k = 0; k <= NP; k++) {
        const phi = (k / NP) * TAU;
        this.surf(i, phi, v, p);
        this.normal(i, phi, Math.min(0.999, Math.max(0.001, v)), n);
        pos.push(p.x, p.y, p.z);
        nrm.push(n.x, n.y, n.z);
        const [a, b] = this.uv(i, phi, v);
        uv.push(k === NP ? tileRect(i).x + tileRect(i).w : a, b);
      }
    }
    for (let j = 0; j < NV; j++)
      for (let k = 0; k < NP; k++) {
        const a = j * (NP + 1) + k,
          b = a + 1,
          c = a + NP + 1,
          d = c + 1;
        index.push(a, c, b, b, c, d);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(index);
    // Winding: make the triangles face outwards.
    const t0 = new THREE.Vector3().fromArray(pos, index[0]! * 3),
      t1 = new THREE.Vector3().fromArray(pos, index[1]! * 3),
      t2 = new THREE.Vector3().fromArray(pos, index[2]! * 3);
    const fn = t1.clone().sub(t0).cross(t2.clone().sub(t0));
    const vn = new THREE.Vector3().fromArray(nrm, index[0]! * 3);
    if (fn.dot(vn) < 0) {
      for (let q = 0; q < index.length; q += 3) [index[q + 1], index[q + 2]] = [index[q + 2]!, index[q + 1]!];
      geo.setIndex(index);
    }
    geo.computeBoundingSphere();
    return geo;
  }
}

// ───────────────────────────── part shapes ─────────────────────────────

/**
 * A limb from its own joint (s = 0) to the next joint (s = b), ending in a ball at each joint centred
 * on the joint itself — so whichever way the joint bends, the two parts' balls stay sealed together.
 */
function limb(f: { t0: number; t1: number }, b: number, r: (u: number, phi: number) => number): PartShape {
  void f;
  return {
    sMin: -r(0, 0) * 1.0,
    sMax: b + r(1, 0) * 1.0,
    nv: 36,
    cx: () => 0,
    cz: () => 0,
    R: (s, phi) => {
      if (s < 0) {
        const rA = r(0, phi);
        return Math.sqrt(Math.max(0, rA * rA - s * s));
      }
      if (s > b) {
        const rB = r(1, phi);
        return Math.sqrt(Math.max(0, rB * rB - (s - b) ** 2));
      }
      return r(s / b, phi);
    },
  };
}

function forearm(f: { t0: number; t1: number; cx: number; cz: number }, k: number, fem: number): PartShape {
  const L = f.t1;
  const tip = L + 0.012 * k;
  const r0 = 0.043 * k * (1 - fem * 0.12);
  return {
    sMin: -r0,
    sMax: tip,
    nv: 60,
    cx: () => 0,
    cz: () => 0,
    R: (s, phi) => {
      const u = s / L;
      const sl = 1 - fem * 0.12;
      // Round forearm → wrist → flat hand (thin across the palm) → fingers.
      if (s < 0) return Math.sqrt(Math.max(0, r0 * r0 - s * s));
      const round = curve([[0, 0.043], [0.3, 0.041], [0.55, 0.029], [0.62, 0.026]], u) * k * sl;
      const thin = curve([[0.6, 0.026], [0.68, 0.015], [0.86, 0.014], [0.96, 0.009], [1, 0.008]], u) * k * sl;
      const wide = curve([[0.6, 0.026], [0.68, 0.041], [0.86, 0.042], [0.96, 0.03], [1, 0.022]], u) * k * sl;
      const h = sstep(0.6, 0.68, u);
      let r = round * (1 - h) + se(phi, thin, wide, 2.2) * h;
      // Thumb, on the forward edge of the hand.
      r += 0.014 * k * g(wrapA(phi - Math.PI / 2), 0, 0.45) * g(u, 0.72, 0.06);
      return r * dome(s, 0, tip - 0.012 * k, 1, 0.012 * k);
    },
  };
}

function foot(f: { t0: number; t1: number; ax: THREE.Vector3; az: THREE.Vector3; box?: { center: THREE.Vector3; half: THREE.Vector3 } }, k: number): PartShape {
  const b = f.box!;
  const upIsX = Math.abs(f.ax.y) > Math.abs(f.az.y);
  const upSign = upIsX ? Math.sign(f.ax.y) : Math.sign(f.az.y);
  const halfUp = upIsX ? b.half.x : b.half.z;
  const sole = b.center.y - halfUp * 0.95;
  const a = f.t0 - 0.025 * k,
    e = f.t1 + 0.01 * k;
  const hh = (u: number): number => curve([[0, 0.04], [0.25, 0.05], [0.55, 0.036], [0.85, 0.022], [1, 0.018]], u) * k;
  const hw = (u: number): number => curve([[0, 0.032], [0.3, 0.038], [0.75, 0.047], [1, 0.04]], u) * k;
  const u = (s: number): number => Math.max(0, Math.min(1, (s - a) / (e - a)));
  return {
    sMin: a - 0.02 * k,
    sMax: e + 0.02 * k,
    nv: 24,
    cx: (s) => (upIsX ? (sole + hh(u(s))) * upSign : b.center.dot(f.ax)),
    cz: (s) => (upIsX ? b.center.dot(f.az) : (sole + hh(u(s))) * upSign),
    R: (s, phi) => se(phi, upIsX ? hh(u(s)) : hw(u(s)), upIsX ? hw(u(s)) : hh(u(s)), 3) * dome(s, a, e, 0.02 * k, 0.02 * k),
  };
}

function headShape(k: number): PartShape {
  // s measured from the base of the neck; front of the face is +az (φ = π/2), +ax is the left ear.
  const q = (s: number): number => s / k;
  return {
    sMin: -0.015 * k,
    sMax: 0.318 * k,
    nv: 64,
    cx: () => 0,
    cz: (s) => (-0.008 + 0.02 * sstep(0.08, 0.17, q(s))) * k,
    R: (s, phi) => {
      const z = q(s);
      const a = wrapA(phi - Math.PI / 2); // 0 = straight ahead
      const front = Math.sin(phi) > 0;
      // Neck.
      const rn = se(phi, 0.052, front ? 0.056 : 0.05, 2.1) * (1 - sstep(0.12, 0.2, z));
      // Skull: an egg, narrower at the jaw.
      const e = 1 - ((z - 0.2) / 0.118) ** 2;
      let rh = 0;
      if (e > 0) {
        const lat = 0.077 * (0.74 + 0.26 * sstep(0.1, 0.19, z));
        rh = Math.sqrt(e) * se(phi, lat, front ? 0.098 : 0.094, 2.15);
      }
      let r = Math.pow(Math.pow(rn, 6) + Math.pow(rh, 6), 1 / 6);
      // Face.
      r += 0.023 * g(a, 0, 0.11) * g(z, 0.172, 0.018) * (1 + 0.4 * sstep(0.16, 0.175, z)); // nose
      r += 0.01 * g(a, 0, 0.09) * g(z, 0.197, 0.014); // bridge
      r -= 0.007 * (g(a, 0.38, 0.14) + g(a, -0.38, 0.14)) * g(z, 0.201, 0.012); // eye sockets
      r += 0.005 * (g(a, 0.36, 0.3) + g(a, -0.36, 0.3)) * g(z, 0.218, 0.009); // brow
      r += 0.004 * (g(a, 0.62, 0.25) + g(a, -0.62, 0.25)) * g(z, 0.183, 0.018); // cheekbones
      r += 0.006 * g(a, 0, 0.27) * g(z, 0.143, 0.008) - 0.002 * g(a, 0, 0.3) * g(z, 0.137, 0.003); // lips
      r += 0.008 * g(a, 0, 0.33) * g(z, 0.112, 0.014); // chin
      r += 0.016 * (g(wrapA(phi), 0, 0.13) + g(wrapA(phi - Math.PI), 0, 0.13)) * g(z, 0.197, 0.022); // ears
      return r * k;
    },
  };
}

// ───────────────────────────── skin tones & base texture ─────────────────────────────

export interface Look {
  skin: string;
  shorts: string;
  zombie: boolean;
  female: boolean;
  /** Which skin texture (MakeHuman bodies): 'light' (default) or 'dark'. */
  tone?: string;
  hair?: string;
  /** Haircut (MakeHuman bodies): 0 = 'hair', 1 = 'hair2'… */
  cut?: number;
}

export const LOOKS: Record<string, Look> = {
  casual: { skin: '#e2b896', shorts: '#3a3f47', zombie: false, female: false, hair: '#3b2416', cut: 0 },
  hoodie: { skin: '#8d5a3b', shorts: '#2c2c30', zombie: false, female: false, tone: 'dark', hair: '#120d0a', cut: 2 },
  business: { skin: '#f0cfae', shorts: '#2b3a55', zombie: false, female: false, hair: '#8c6b44', cut: 3 },
  worker: { skin: '#c98e6a', shorts: '#4a3a28', zombie: false, female: false, hair: '#2a1b12', cut: 0 },
  farmer: { skin: '#f3d6c2', shorts: '#3c4a35', zombie: false, female: false, hair: '#a4572a', cut: 3 },
  punk: { skin: '#e8c0a0', shorts: '#1c1c1c', zombie: false, female: false, hair: '#a01c2c', cut: 2 },
  woman: { skin: '#e6bf9e', shorts: '#4a3550', zombie: false, female: true, hair: '#3a2214', cut: 0 },
  'zombie-male': { skin: '#8f9c80', shorts: '#2f2a24', zombie: true, female: false, hair: '#3c3631', cut: 1 },
  'zombie-female': { skin: '#9aa48a', shorts: '#352a2a', zombie: true, female: true, hair: '#2e2a26', cut: 1 },
};

const baseCache = new Map<string, THREE.CanvasTexture>();

/** Skin colour with gentle variation, plus the face (eyes, brows, lips), nipples, nails and shorts. */
export function baseTexture(shape: BodyShape, id: string): THREE.CanvasTexture {
  const key = `${shape.plan.template.id}:${id}`;
  const hit = baseCache.get(key);
  if (hit) return hit;
  const look = LOOKS[id] ?? LOOKS.casual!;
  const W = ATLAS;
  const cv = document.createElement('canvas');
  cv.width = cv.height = W;
  const c = cv.getContext('2d')!;
  const skin = new THREE.Color(look.skin);
  c.fillStyle = look.skin;
  c.fillRect(0, 0, W, W);
  // Mottling.
  for (let i = 0; i < 9000; i++) {
    const t = skin.clone().offsetHSL((Math.random() - 0.5) * 0.015, (Math.random() - 0.5) * 0.05, (Math.random() - 0.5) * 0.035);
    c.fillStyle = `rgba(${(t.r * 255) | 0},${(t.g * 255) | 0},${(t.b * 255) | 0},0.12)`;
    c.beginPath();
    c.arc(Math.random() * W, Math.random() * W, 0.6 + Math.random() * 2.2, 0, 7);
    c.fill();
  }
  const P = (part: number, phi: number, v: number): [number, number] => {
    const [u, w] = shape.uv(part, phi, v);
    return [u * W, (1 - w) * W];
  };
  const head = PARTS.findIndex((p) => p.id === 'head');
  const hp = shape.parts[head]!;
  const k = shape.plan.height / 1.78;
  const vOf = (z: number): number => (z * k - hp.sMin) / (hp.sMax - hp.sMin);
  const tile = tileRect(head);
  const pxPerRad = (tile.w * W) / TAU;
  const pxPerV = tile.h * W;
  const ell = (part: number, phi: number, v: number, rx: number, ry: number, fill: string): void => {
    const [x, y] = P(part, phi, v);
    c.fillStyle = fill;
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, 7);
    c.fill();
  };
  const F = Math.PI / 2;
  const zr = (dz: number): number => (dz * k * pxPerV) / (hp.sMax - hp.sMin);
  for (const side of [1, -1]) {
    const eye = F + side * 0.38;
    ell(head, eye, vOf(0.2), 0.16 * pxPerRad, zr(0.006), look.zombie ? '#d8d0a8' : '#f4f0ea');
    ell(head, eye, vOf(0.2), 0.065 * pxPerRad, zr(0.0055), look.zombie ? '#7a1010' : '#4b3a2a');
    ell(head, eye, vOf(0.2), 0.03 * pxPerRad, zr(0.003), '#0a0a0a');
    ell(head, F + side * 0.36, vOf(0.214), 0.2 * pxPerRad, zr(0.0025), look.zombie ? '#3a3a2c' : '#4a3020');
  }
  ell(head, F, vOf(0.143), 0.2 * pxPerRad, zr(0.005), look.zombie ? '#5a4848' : `#${skin.clone().lerp(new THREE.Color('#a0484a'), 0.45).getHexString()}`);
  ell(head, F, vOf(0.1375), 0.2 * pxPerRad, zr(0.0012), '#5a2a28');
  for (const side of [1, -1]) ell(head, F + side * 0.045, vOf(0.162), 0.028 * pxPerRad, zr(0.003), '#3a2018');
  // Hair stubble / buzz cut on top (men), longer darker cap for women.
  if (!look.zombie) {
    const hairV0 = vOf(look.female ? 0.19 : 0.225);
    const [x0, y0] = P(head, 0, 1);
    const [x1, y1] = P(head, TAU - 0.0001, hairV0);
    c.fillStyle = look.female ? 'rgba(60,35,20,0.95)' : 'rgba(55,40,30,0.55)';
    c.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    // Keep the face clear of hair.
    const [fx0, fy0] = P(head, F - 0.9, vOf(0.23));
    const [fx1] = P(head, F + 0.9, vOf(0.23));
    c.fillStyle = look.skin;
    c.fillRect(Math.min(fx0, fx1), fy0, Math.abs(fx1 - fx0), (vOf(0.23) - hairV0) * pxPerV + 1);
  } else {
    for (let i = 0; i < 40; i++) ell(head, Math.random() * TAU, Math.random(), 6 + Math.random() * 14, 4 + Math.random() * 10, 'rgba(70,40,40,0.35)');
  }
  // Chest: nipples.
  const chest = PARTS.findIndex((p) => p.id === 'chest');
  for (const side of [1, -1]) ell(chest, F + side * 0.55, 0.42, 4, 4, `#${skin.clone().lerp(new THREE.Color('#7a3a30'), 0.4).getHexString()}`);
  // Nails.
  for (const id of ['farmL', 'farmR']) {
    const i = PARTS.findIndex((p) => p.id === id);
    for (let a = 0; a < 6; a++) ell(i, Math.PI + (Math.random() - 0.5) * 0.4, 0.96, 10, 4, 'rgba(240,210,200,0.6)');
  }
  // Shorts: pelvis and the tops of the thighs.
  const pel = PARTS.findIndex((p) => p.id === 'pelvis');
  const tp = tileRect(pel);
  c.fillStyle = look.shorts;
  c.fillRect(tp.x * W - 2, (1 - tp.y - tp.h) * W - 2, tp.w * W + 4, tp.h * W + 4);
  const abd = PARTS.findIndex((p) => p.id === 'abdomen');
  const ta = tileRect(abd);
  c.fillRect(ta.x * W - 2, (1 - ta.y - ta.h * 0.22) * W, ta.w * W + 4, ta.h * 0.22 * W + 2);
  for (const id of ['thighL', 'thighR']) {
    const i = PARTS.findIndex((p) => p.id === id);
    const t = tileRect(i);
    c.fillRect(t.x * W - 2, (1 - t.y - t.h * 0.3) * W, t.w * W + 4, t.h * 0.3 * W + 2);
  }
  // Zombies: dark veins and rot.
  if (look.zombie)
    for (let i = 0; i < 300; i++) {
      c.strokeStyle = `rgba(${40 + Math.random() * 40},${30 + Math.random() * 30},${50 + Math.random() * 30},0.35)`;
      c.lineWidth = 1 + Math.random() * 1.5;
      c.beginPath();
      let x = Math.random() * W,
        y = Math.random() * W;
      c.moveTo(x, y);
      for (let s = 0; s < 6; s++) c.lineTo((x += (Math.random() - 0.5) * 30), (y += (Math.random() - 0.5) * 30));
      c.stroke();
    }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  baseCache.set(key, tex);
  return tex;
}

const shapeCache = new Map<string, BodyShape>();
export function shapeOf(plan: BodyPlan, female: boolean): BodyShape {
  const key = plan.template.id;
  let s = shapeCache.get(key);
  if (!s) shapeCache.set(key, (s = new BodyShape(plan, female)));
  return s;
}

// ───────────────────────────── MakeHuman bodies ─────────────────────────────

/** A MakeHuman template's skin, read once: rest (bind world) vertices and their weights on the 14 parts. */
/**
 * Skin-only joints the 14-part ragdoll doesn't have (driven from the parts around them every frame):
 * the collarbones — the shoulder girdle lifts and swings forward as the arm rises or reaches, and
 * shrugs with fear — and the neck, which takes half the head's turn so it bends instead of the whole
 * neck pivoting at its base like a stick. `owner`: the part whose piece the skin goes with on a sever.
 */
const HELPERS = [
  { name: 'ShoulderL', owner: 2 },
  { name: 'ShoulderR', owner: 2 },
  { name: 'Neck', owner: 3 },
] as const;
const HELPER_INDEX = new Map<string, number>(HELPERS.map((h, i) => [h.name, i]));

interface HumanData {
  /** Rest pivots of the HELPERS joints. */
  helpers: THREE.Vector3[];
  pos: Float32Array;
  nrm: Float32Array;
  /** Four part influences per vertex. */
  pi: Uint8Array;
  pw: Float32Array;
  /** Strongest part per vertex. */
  main: Uint8Array;
  /** 1 for eyeball vertices. */
  eye: Uint8Array;
  /** MakeHuman UVs (skin textures). */
  uv: Float32Array;
  /** Skin under each haircut's cards (0…1, four cuts). */
  scalp: Float32Array;
  /** MakeHuman toe (ball) weight within the foot. */
  toe: Float32Array;
  /** Skinning: four bones per vertex — parts (0…13), then the hands' / feet's detail joints. */
  si: Uint16Array;
  sw: Float32Array;
  rig: DetailRig;
  tris: Uint32Array;
}
const humanCache = new Map<string, HumanData>();

function humanData(plan: BodyPlan): HumanData {
  const hit = humanCache.get(plan.template.id);
  if (hit) return hit;
  const meshes = skinnedMeshes(plan.template.scene).filter((m) => !PROXY_MATS.has((m.material as THREE.Material).name));
  plan.template.scene.updateMatrixWorld(true);
  const n = meshes.reduce((a, m) => a + m.geometry.getAttribute('position').count, 0);
  const nt = meshes.reduce((a, m) => a + (m.geometry.index?.count ?? m.geometry.getAttribute('position').count), 0);
  const d: HumanData = { pos: new Float32Array(n * 3), nrm: new Float32Array(n * 3), pi: new Uint8Array(n * 4), pw: new Float32Array(n * 4), main: new Uint8Array(n), eye: new Uint8Array(n), uv: new Float32Array(n * 2), scalp: new Float32Array(n * 4), toe: new Float32Array(n), si: new Uint16Array(n * 4), sw: new Float32Array(n * 4), rig: null as unknown as DetailRig, tris: new Uint32Array(nt), helpers: [] };
  const v = new THREE.Vector3();
  const acc = new Float32Array(PARTS.length);
  const raw: [string, number][][] = new Array(n);
  let o = 0,
    t = 0;
  for (const m of meshes) {
    const g = m.geometry;
    const pos = g.getAttribute('position'),
      nrm = g.getAttribute('normal'),
      si = g.getAttribute('skinIndex'),
      sw = g.getAttribute('skinWeight'),
      uv = g.getAttribute('uv'),
      scalp = g.getAttribute('_scalp'),
      toeA = g.getAttribute('_toe');
    const isEye = (m.material as THREE.Material).name === 'eyes';
    const head = PARTS.findIndex((p) => p.id === 'head');
    for (let i = 0; i < pos.count; i++) {
      const k = o + i;
      m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld);
      v.toArray(d.pos, k * 3);
      v.fromBufferAttribute(nrm, i).transformDirection(m.matrixWorld).toArray(d.nrm, k * 3);
      if (uv) (d.uv[k * 2] = uv.getX(i)), (d.uv[k * 2 + 1] = uv.getY(i));
      if (scalp) for (let c = 0; c < 4; c++) d.scalp[k * 4 + c] = scalp.getComponent(i, c);
      if (toeA) d.toe[k] = toeA.getX(i);
      const inf: [string, number][] = [];
      if (!isEye) for (let c = 0; c < 4; c++) {
        const w = sw.getComponent(i, c);
        const b = m.skeleton.bones[si.getComponent(i, c)];
        if (w > 0 && b) inf.push([b.name, w]);
      }
      raw[k] = inf;
      acc.fill(0);
      if (isEye) acc[head] = 1;
      else
        for (let c = 0; c < 4; c++) {
          const w = sw.getComponent(i, c);
          if (w <= 0) continue;
          const b = m.skeleton.bones[si.getComponent(i, c)];
          acc[(b && plan.partOfBone.get(b.name)) ?? 0]! += w;
        }
      // Keep the four strongest parts.
      const order = [...acc.keys()].sort((a, b) => acc[b]! - acc[a]!).slice(0, 4);
      const sum = order.reduce((a, p) => a + acc[p]!, 0) || 1;
      order.forEach((p, c) => {
        d.pi[k * 4 + c] = p;
        d.pw[k * 4 + c] = acc[p]! / sum;
      });
      d.main[k] = order[0]!;
      d.eye[k] = isEye ? 1 : 0;
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) d.tris[t++] = o + g.index.getX(i);
    else for (let i = 0; i < pos.count; i++) d.tris[t++] = o + i;
    o += pos.count;
  }
  // The Blender mesh is stored in armature bind space. Reconstruct normals on the posed
  // template surface, just as positions above are reconstructed by getVertexPosition.
  // Merely transforming imported bind normals by matrixWorld leaves muscle insets pointing
  // out of the skin. Weld UV duplicates for seamless lighting around the whole body.
  const welded = new Map<string, number>(), ids = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const key = `${d.pos[i * 3]!.toFixed(6)},${d.pos[i * 3 + 1]!.toFixed(6)},${d.pos[i * 3 + 2]!.toFixed(6)}`;
    let id = welded.get(key);
    if (id === undefined) { id = welded.size; welded.set(key, id); }
    ids[i] = id;
  }
  const normals = new Float32Array(welded.size * 3);
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
  for (let i = 0; i < d.tris.length; i += 3) {
    const a = d.tris[i]!, b = d.tris[i + 1]!, c = d.tris[i + 2]!;
    va.fromArray(d.pos, a * 3); vb.fromArray(d.pos, b * 3); vc.fromArray(d.pos, c * 3);
    vb.sub(va).cross(vc.sub(va));
    for (const j of [a, b, c]) { const w = ids[j]! * 3; normals[w]! += vb.x; normals[w + 1]! += vb.y; normals[w + 2]! += vb.z; }
  }
  for (let i = 0; i < n; i++) va.fromArray(normals, ids[i]! * 3).normalize().toArray(d.nrm, i * 3);
  // Fine skinning: fingers / wrists on their own joints, toes split off the foot by the ball weight.
  d.rig = buildDetailRig(plan, d.pos, d.toe, d.main);
  const tb = bonesOf(plan.template.scene);
  d.helpers = HELPERS.map((h) => {
    const b = tb.get(h.name);
    return b ? new THREE.Vector3().setFromMatrixPosition(b.matrixWorld) : plan.fits[h.owner]!.origin.clone();
  });
  const helper0 = PARTS.length + d.rig.joints.length;
  const head = PARTS.findIndex((p) => p.id === 'head');
  const accB = new Map<number, number>();
  for (let k = 0; k < n; k++) {
    accB.clear();
    const inf = raw[k] ?? [];
    if (d.eye[k] || !inf.length) accB.set(d.eye[k] ? head : d.main[k]!, 1);
    for (const [name, w] of inf) {
      const dj = d.rig.boneOf.get(name);
      const hj = HELPER_INDEX.get(name);
      let b = dj !== undefined ? PARTS.length + dj : hj !== undefined ? helper0 + hj : (plan.partOfBone.get(name) ?? 0);
      const tj = dj === undefined ? d.rig.toeOf.get(b) : undefined;
      if (tj !== undefined && d.toe[k]! > 0) {
        accB.set(PARTS.length + tj, (accB.get(PARTS.length + tj) ?? 0) + w * d.toe[k]!);
        accB.set(b, (accB.get(b) ?? 0) + w * (1 - d.toe[k]!));
        continue;
      }
      accB.set(b, (accB.get(b) ?? 0) + w);
    }
    const top = [...accB].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((a, [, w]) => a + w, 0) || 1;
    for (let c = 0; c < 4; c++) {
      d.si[k * 4 + c] = top[c]?.[0] ?? 0;
      d.sw[k * 4 + c] = (top[c]?.[1] ?? 0) / sum;
    }
  }
  humanCache.set(plan.template.id, d);
  return d;
}

/** Ragdoll part a skinning bone rides on. */
function ownerPart(d: HumanData, b: number): number {
  if (b < PARTS.length) return b;
  const k = b - PARTS.length;
  return k < d.rig.joints.length ? d.rig.joints[k]!.part : HELPERS[k - d.rig.joints.length]!.owner;
}

/**
 * Part shapes fitted to a MakeHuman mesh: along each part's axis, the centre line of its vertices and
 * a table of their furthest reach in every direction around it. The lofted-surface interface stays
 * the same, so wounds, blood paint, colliders and drips all keep working off (φ, v).
 */
function fitHuman(plan: BodyPlan, d: HumanData): PartShape[] {
  const NS = 40,
    NP = 48;
  const n = d.main.length;
  const q = new THREE.Vector3();
  return PARTS.map((_, i) => {
    const f = plan.fits[i]!;
    const S: number[] = [],
      X: number[] = [],
      Z: number[] = [];
    for (let k = 0; k < n; k++) {
      if (d.main[k] !== i || d.eye[k]) continue;
      q.fromArray(d.pos, k * 3).sub(f.origin);
      S.push(q.dot(f.axis));
      X.push(q.dot(f.ax));
      Z.push(q.dot(f.az));
    }
    if (!S.length) {
      S.push(f.t0, f.t1);
      X.push(0, 0);
      Z.push(0, 0);
    }
    const sMin = Math.min(...S),
      sMax = Math.max(...S) + 1e-4;
    const bin = (s: number): number => Math.max(0, Math.min(NS - 1, Math.floor(((s - sMin) / (sMax - sMin)) * NS)));
    // Centre line: middle of each slice's extent, gaps filled, smoothed.
    const lo = new Float32Array(NS * 2).fill(Infinity),
      hi = new Float32Array(NS * 2).fill(-Infinity);
    S.forEach((s, k) => {
      const b = bin(s);
      lo[b * 2] = Math.min(lo[b * 2]!, X[k]!);
      hi[b * 2] = Math.max(hi[b * 2]!, X[k]!);
      lo[b * 2 + 1] = Math.min(lo[b * 2 + 1]!, Z[k]!);
      hi[b * 2 + 1] = Math.max(hi[b * 2 + 1]!, Z[k]!);
    });
    const cxA = new Float32Array(NS),
      czA = new Float32Array(NS);
    const has = new Uint8Array(NS);
    for (let b = 0; b < NS; b++)
      if (lo[b * 2]! <= hi[b * 2]!) {
        has[b] = 1;
        cxA[b] = (lo[b * 2]! + hi[b * 2]!) / 2;
        czA[b] = (lo[b * 2 + 1]! + hi[b * 2 + 1]!) / 2;
      }
    fill1(cxA, has);
    fill1(czA, has);
    for (let pass = 0; pass < 3; pass++) {
      smooth1(cxA);
      smooth1(czA);
    }
    const ds = (sMax - sMin) / NS;
    const lin = (a: Float32Array, s: number): number => {
      const x = Math.max(0, Math.min(NS - 1, (s - sMin) / ds - 0.5));
      const b0 = Math.floor(x),
        b1 = Math.min(NS - 1, b0 + 1);
      return a[b0]! + (a[b1]! - a[b0]!) * (x - b0);
    };
    // Reach table.
    const R = new Float32Array(NS * NP).fill(-1);
    S.forEach((s, k) => {
      const x = X[k]! - lin(cxA, s),
        z = Z[k]! - lin(czA, s);
      let phi = Math.atan2(z, x);
      if (phi < 0) phi += TAU;
      const c = Math.min(NP - 1, Math.floor((phi / TAU) * NP));
      const b = bin(s);
      R[b * NP + c] = Math.max(R[b * NP + c]!, Math.hypot(x, z));
    });
    // Fill gaps around each ring, then empty rings from their neighbours.
    const ringOk = new Uint8Array(NS);
    for (let b = 0; b < NS; b++) {
      const row = R.subarray(b * NP, b * NP + NP);
      const got = [...row.keys()].filter((c) => row[c]! >= 0);
      if (!got.length) continue;
      ringOk[b] = 1;
      for (let c = 0; c < NP; c++) {
        if (row[c]! >= 0) continue;
        let a = c,
          e = c,
          da = 0,
          de = 0;
        while (row[(a + NP) % NP]! < 0 && da < NP) (a--, da++);
        while (row[e % NP]! < 0 && de < NP) (e++, de++);
        const ra = row[(a + NP) % NP]!,
          re = row[e % NP]!;
        row[c] = ra + ((re - ra) * da) / Math.max(1, da + de);
      }
    }
    for (let b = 0; b < NS; b++)
      if (!ringOk[b]) {
        let a = b,
          e = b;
        while (a >= 0 && !ringOk[a]) a--;
        while (e < NS && !ringOk[e]) e++;
        for (let c = 0; c < NP; c++) {
          const ra = a >= 0 ? R[a * NP + c]! : e < NS ? R[e * NP + c]! : 0.05;
          const re = e < NS ? R[e * NP + c]! : ra;
          R[b * NP + c] = a >= 0 && e < NS ? ra + ((re - ra) * (b - a)) / (e - a) : a >= 0 ? ra : re;
        }
      }
    // Soften (keeps the reach — only lifts dents between sampled vertices).
    const R2 = new Float32Array(R);
    for (let b = 0; b < NS; b++)
      for (let c = 0; c < NP; c++) {
        const at = (bb: number, cc: number): number => R[Math.max(0, Math.min(NS - 1, bb)) * NP + ((cc + NP) % NP)]!;
        const avg = (at(b - 1, c) + at(b + 1, c) + at(b, c - 1) + at(b, c + 1) + 2 * at(b, c)) / 6;
        R2[b * NP + c] = Math.max(avg, at(b, c) * 0.97);
      }
    return {
      sMin,
      sMax,
      nv: 36,
      cx: (s: number) => lin(cxA, s),
      cz: (s: number) => lin(czA, s),
      R: (s: number, phi: number) => {
        const x = Math.max(0, Math.min(NS - 1, (s - sMin) / ds - 0.5));
        const b0 = Math.floor(x),
          b1 = Math.min(NS - 1, b0 + 1),
          fb = x - b0;
        let y = (((phi / TAU) % 1) + 1) % 1;
        y = y * NP - 0.5;
        const c0 = Math.floor(y),
          fc = y - c0;
        const a0 = (c0 + NP) % NP,
          a1 = (c0 + 1) % NP;
        const r0 = R2[b0 * NP + a0]! + (R2[b0 * NP + a1]! - R2[b0 * NP + a0]!) * fc;
        const r1 = R2[b1 * NP + a0]! + (R2[b1 * NP + a1]! - R2[b1 * NP + a0]!) * fc;
        return Math.max(0.002, r0 + (r1 - r0) * fb);
      },
    };
  });
}

function fill1(a: Float32Array, has: Uint8Array): void {
  const n = a.length;
  for (let b = 0; b < n; b++) {
    if (has[b]) continue;
    let l = b,
      r = b;
    while (l >= 0 && !has[l]) l--;
    while (r < n && !has[r]) r++;
    a[b] = l >= 0 && r < n ? a[l]! + ((a[r]! - a[l]!) * (b - l)) / (r - l) : l >= 0 ? a[l]! : r < n ? a[r]! : 0;
  }
}
function smooth1(a: Float32Array): void {
  const c = new Float32Array(a);
  for (let b = 0; b < a.length; b++) a[b] = (c[Math.max(0, b - 1)]! + 2 * c[b]! + c[Math.min(a.length - 1, b + 1)]!) / 4;
}

/**
 * How thick the body is under each vertex: the distance straight in (against the normal) to the
 * skin on the far side. Sets how deep the muscle layer sits under the skin (thin on the fingers,
 * ~1 cm on the trunk) so it never pokes out of the other side.
 */
function thickness(d: HumanData): Float32Array {
  const n = d.main.length;
  const C = 0.02;
  const grid = new Map<string, number[]>();
  const key = (x: number, y: number, z: number): string => `${Math.floor(x / C)},${Math.floor(y / C)},${Math.floor(z / C)}`;
  for (let v = 0; v < n; v++) {
    if (d.eye[v]) continue;
    const k = key(d.pos[v * 3]!, d.pos[v * 3 + 1]!, d.pos[v * 3 + 2]!);
    let c = grid.get(k);
    if (!c) grid.set(k, (c = []));
    c.push(v);
  }
  const out = new Float32Array(n).fill(0.05);
  for (let v = 0; v < n; v++) {
    if (d.eye[v]) continue;
    const px = d.pos[v * 3]!,
      py = d.pos[v * 3 + 1]!,
      pz = d.pos[v * 3 + 2]!;
    const nx = -d.nrm[v * 3]!,
      ny = -d.nrm[v * 3 + 1]!,
      nz = -d.nrm[v * 3 + 2]!;
    const cx = Math.floor(px / C),
      cy = Math.floor(py / C),
      cz = Math.floor(pz / C);
    let best = 0.05;
    for (let a = -2; a <= 2; a++)
      for (let b = -2; b <= 2; b++)
        for (let e = -2; e <= 2; e++) {
          const cell = grid.get(`${cx + a},${cy + b},${cz + e}`);
          if (!cell) continue;
          for (const u of cell) {
            if (u === v) continue;
            // The far wall faces the other way.
            if (d.nrm[u * 3]! * nx + d.nrm[u * 3 + 1]! * ny + d.nrm[u * 3 + 2]! * nz < 0.2) continue;
            const dx = d.pos[u * 3]! - px,
              dy = d.pos[u * 3 + 1]! - py,
              dz = d.pos[u * 3 + 2]! - pz;
            const t = dx * nx + dy * ny + dz * nz;
            if (t < 0.002 || t >= best) continue;
            const lat = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - t * t));
            if (lat < Math.max(0.006, t * 0.35)) best = t;
          }
        }
    out[v] = best;
  }
  return out;
}

/** The skinned geometry of a MakeHuman template, split so every triangle reads one part's blood tile. */
interface HumanGeo {
  geo: THREE.BufferGeometry;
  /** Source vertex and triangle part of every split vertex. */
  src: Uint32Array;
  part: Uint8Array;
}
const humanGeoCache = new Map<string, HumanGeo>();

function humanGeo(shape: BodyShape): HumanGeo {
  const plan = shape.plan;
  const hit = humanGeoCache.get(plan.template.id);
  if (hit) return hit;
  const d = humanData(plan);
  const key = new Map<number, number>();
  const src: number[] = [],
    part: number[] = [],
    pv: number[] = [],
    index: number[] = [];
  const P = new THREE.Vector3();
  const phis = [0, 0, 0],
    vs = [0, 0, 0];
  const acc = new Float32Array(PARTS.length);
  for (let t = 0; t < d.tris.length; t += 3) {
    acc.fill(0);
    for (let c = 0; c < 3; c++) {
      const k = d.tris[t + c]!;
      for (let j = 0; j < 4; j++) acc[d.pi[k * 4 + j]!]! += d.pw[k * 4 + j]!;
    }
    let tp = 0;
    for (let j = 1; j < PARTS.length; j++) if (acc[j]! > acc[tp]!) tp = j;
    const o = plan.fits[tp]!.origin;
    for (let c = 0; c < 3; c++) {
      const r = shape.param(tp, P.fromArray(d.pos, d.tris[t + c]! * 3).sub(o));
      phis[c] = r.phi;
      vs[c] = r.v;
    }
    // Unwrap across the φ seam so the triangle doesn't smear the whole tile.
    const wrap = Math.max(...phis) - Math.min(...phis) > Math.PI;
    for (let c = 0; c < 3; c++) {
      const k = d.tris[t + c]!;
      const w = wrap && phis[c]! < Math.PI ? 1 : 0;
      const id = (k * PARTS.length + tp) * 2 + w;
      let ni = key.get(id);
      if (ni === undefined) {
        ni = src.length;
        key.set(id, ni);
        src.push(k);
        part.push(tp);
        pv.push((phis[c]! + w * TAU) / TAU, vs[c]!, tp);
      }
      index.push(ni);
    }
  }
  const N = src.length;
  const pos = new Float32Array(N * 3),
    nrm = new Float32Array(N * 3),
    si = new Uint16Array(N * 4),
    sw = new Float32Array(N * 4);
  for (let j = 0; j < N; j++) {
    const k = src[j]!;
    for (let c = 0; c < 3; c++) {
      pos[j * 3 + c] = d.pos[k * 3 + c]!;
      nrm[j * 3 + c] = d.nrm[k * 3 + c]!;
    }
    for (let c = 0; c < 4; c++) {
      si[j * 4 + c] = d.si[k * 4 + c]!;
      sw[j * 4 + c] = d.sw[k * 4 + c]!;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('pv', new THREE.Float32BufferAttribute(pv, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from({ length: N * 2 }, (_, j) => d.uv[src[j >> 1]! * 2 + (j & 1)]!), 2));
  geo.setAttribute('feat', new THREE.BufferAttribute(Float32Array.from(src, (k) => d.eye[k]!), 1));
  geo.setAttribute('scalp', new THREE.BufferAttribute(Float32Array.from({ length: N * 4 }, (_, j) => d.scalp[src[j >> 2]! * 4 + (j & 3)]!), 4));
  const th = thickness(d);
  geo.setAttribute('inset', new THREE.BufferAttribute(Float32Array.from(src, (k) => Math.max(0.0015, Math.min(0.011, th[k]! * 0.28))), 1));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  geo.setIndex(index);
  geo.computeBoundingSphere();
  const out = { geo, src: Uint32Array.from(src), part: Uint8Array.from(part) };
  humanGeoCache.set(plan.template.id, out);
  return out;
}

const texCache = new Map<string, THREE.Texture>();
/** A MakeHuman skin / hair texture (shared by every subject; glTF UV convention, so no flip). */
function humanTex(file: string, srgb: boolean, repeat = 1): THREE.Texture {
  const key = `${file}:${repeat}`;
  let t = texCache.get(key);
  if (t) return t;
  t = new THREE.TextureLoader().load(HUMAN_TEX + file);
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (repeat !== 1) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
  }
  texCache.set(key, t);
  return t;
}
interface SkinTex {
  map: string;
  normal?: string;
  repeat: number;
  avg: [number, number, number];
}
function skinTexOf(sk: HumanSkin | undefined, look: Look): SkinTex | null {
  if (!sk) return null;
  const tone = look.tone && sk.albedo[look.tone] ? look.tone : 'light';
  const map = sk.albedo[tone] ?? Object.values(sk.albedo)[0];
  const avg = sk.avg[tone] ?? Object.values(sk.avg)[0];
  if (!map || !avg) return null;
  return { map, normal: sk.normal[tone], repeat: sk.normalRepeat?.[tone] ?? 1, avg };
}

const colorCache = new Map<string, THREE.BufferAttribute>();

/** Per-vertex base colour of a MakeHuman body: the skin tone with mottling (and rot on zombies). Details are drawn per pixel (see humanMaterial). */
function humanColors(shape: BodyShape, hg: HumanGeo, lookId: string): THREE.BufferAttribute {
  const plan = shape.plan;
  const key = `${plan.template.id}:${lookId}`;
  const hit = colorCache.get(key);
  if (hit) return hit;
  const look = LOOKS[lookId] ?? LOOKS.casual!;
  const d = humanData(plan);
  const skin = new THREE.Color(look.skin);
  // A textured skin is tinted (vertex colour × texture) from its own average colour to this tone.
  const tx = skinTexOf(plan.template.skin, look);
  // (A touch darker and richer than the flat tone: lit skin with a texture reads paler than a flat colour.)
  const rich = skin.clone().offsetHSL(0, 0.06, -0.02);
  const tint = tx ? new THREE.Color(Math.min(3, (rich.r / tx.avg[0]) * 0.9), Math.min(3, (rich.g / tx.avg[1]) * 0.9), Math.min(3, (rich.b / tx.avg[2]) * 0.9)) : null;
  const rot = new THREE.Color('#4a3a3c');
  const n = d.main.length;
  const out = new Float32Array(n * 3);
  const c = new THREE.Color();
  for (let v = 0; v < n; v++) {
    const x = d.pos[v * 3]!,
      y = d.pos[v * 3 + 1]!,
      z = d.pos[v * 3 + 2]!;
    if (d.eye[v]) {
      c.setRGB(1, 1, 1);
      c.toArray(out, v * 3);
      continue;
    }
    const m = Math.sin(x * 37 + y * 11) * Math.sin(y * 29 - z * 17) * Math.sin(z * 41 + x * 23);
    if (tint) c.copy(tint);
    else c.copy(skin).offsetHSL(0, 0.02 * m, 0.025 * m);
    // Palms and soles a shade lighter, knuckles / knees / elbows a touch redder.
    if (look.zombie) {
      const blot = Math.sin(x * 19 - y * 7) * Math.sin(y * 13 + z * 21) * Math.sin(z * 17 + x * 11);
      c.lerp(rot, sstep(0.25, 0.6, blot) * 0.6);
    }
    c.toArray(out, v * 3);
  }
  const col = new Float32Array(hg.src.length * 3);
  for (let j = 0; j < hg.src.length; j++) for (let q = 0; q < 3; q++) col[j * 3 + q] = out[hg.src[j]! * 3 + q]!;
  const attr = new THREE.BufferAttribute(col, 3);
  colorCache.set(key, attr);
  return attr;
}

/** Uniforms for the per-pixel details of a MakeHuman body (rest-pose positions, template space). */
function humanFeatures(plan: BodyPlan, lookId: string): Record<string, { value: unknown }> {
  const look = LOOKS[lookId] ?? LOOKS.casual!;
  const d = humanData(plan);
  const L = plan.template.landmarks!;
  const k = plan.height / 1.78;
  const CHEST = PARTS.findIndex((p) => p.id === 'chest');
  const nip: THREE.Vector3[] = [];
  for (const side of [1, -1]) {
    let best = -1,
      bz = -Infinity;
    for (let v = 0; v < d.main.length; v++) {
      if (d.main[v] !== CHEST) continue;
      const x = d.pos[v * 3]! * side;
      if (x < 0.05 * k || x > 0.15 * k) continue;
      if (d.pos[v * 3 + 2]! > bz) (bz = d.pos[v * 3 + 2]!), (best = v);
    }
    nip.push(best >= 0 ? new THREE.Vector3().fromArray(d.pos, best * 3) : new THREE.Vector3(side * 0.1, 1.3 * k, 0.1));
  }
  const skin = new THREE.Color(look.skin);
  const irises = ['#5a3c22', '#3f6276', '#556035', '#2e2018'];
  const col = (h: string): THREE.Color => new THREE.Color(h);
  return {
    uEyeL: { value: L.eyeL!.clone() },
    uEyeR: { value: L.eyeR!.clone() },
    uMouth: { value: L.mouth!.clone() },
    uEarL: { value: L.earL!.clone() },
    uEarR: { value: L.earR!.clone() },
    uNipL: { value: nip[0]! },
    uNipR: { value: nip[1]! },
    uEyeRad: { value: plan.template.eyeRadius ?? 0.012 },
    uHipY: { value: plan.fits[PARTS.findIndex((p) => p.id === 'thighL')]!.origin.y },
    uBustY: { value: (nip[0]!.y + nip[1]!.y) / 2 },
    uEyeY: { value: (L.eyeL!.y + L.eyeR!.y) / 2 },
    uK: { value: k },
    uFem: { value: look.female ? 1 : 0 },
    uZom: { value: look.zombie ? 1 : 0 },
    uHair: { value: col(look.hair ?? (look.zombie ? '#3a3030' : look.female ? '#2a1a10' : '#2a1e16')) },
    uCloth: { value: col(look.shorts) },
    uLip: { value: skin.clone().lerp(col(look.zombie ? '#3e3036' : '#a04a4c'), look.female ? 0.55 : 0.38) },
    uBrow: { value: col(look.zombie ? '#2e2e24' : '#2c1e14') },
    uIris: { value: col(look.zombie ? '#7a1a10' : irises[(lookId.length * 7 + lookId.charCodeAt(0)) % irises.length]!) },
    uSclera: { value: col(look.zombie ? '#c8bc8a' : '#e9e4dc') },
    uAreola: { value: skin.clone().lerp(col('#7a4034'), 0.42) },
    uSkinC: { value: skin.clone() },
    // Textured skin with hair / brow / lash cards: the texture has the lips and nipples, the cards the brows.
    uTex: { value: plan.template.skin ? 1 : 0 },
    uHairC: { value: col(look.hair ?? '#2a1e16') },
    // Which haircut's scalp to paint (one-hot).
    uCut: { value: new THREE.Vector4(...[0, 1, 2, 3].map((i) => (i === Math.min(3, look.cut ?? 0) ? 1 : 0))) },
    // Expression: (brow raise, inner brows up, eyes open, mouth open), (mouth corners up, —, —, —).
    uExpr: { value: new THREE.Vector4(0, 0, 1, 0) },
    uExpr2: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
}

/** Rest-space jaw drop (vertex shader): the chin and lower lip move down when the mouth opens. */
const JAW_GLSL = `
uniform vec3 uMouth;
uniform float uK;
uniform vec4 uExpr;
vec3 bwJaw(vec3 p, float part) {
  if (abs(part - 3.0) > 0.5 || uExpr.w < 0.01) return p;
  float below = smoothstep(uMouth.y + 0.001 * uK, uMouth.y - 0.012 * uK, p.y) * (1.0 - smoothstep(uMouth.y - 0.075 * uK, uMouth.y - 0.11 * uK, p.y));
  float frontW = smoothstep(uMouth.z - 0.1 * uK, uMouth.z - 0.03 * uK, p.z);
  float side = 1.0 - smoothstep(0.035 * uK, 0.065 * uK, abs(p.x - uMouth.x));
  p.y -= uExpr.w * 0.013 * uK * below * frontW * mix(0.35, 1.0, side);
  return p;
}
`;

const FEATURES_GLSL = `
uniform vec3 uEyeL, uEyeR, uMouth, uEarL, uEarR, uNipL, uNipR, uHair, uCloth, uLip, uBrow, uIris, uSclera, uAreola, uSkinC;
uniform float uEyeRad, uHipY, uBustY, uEyeY, uK, uFem, uZom, uTex;
uniform vec4 uExpr, uExpr2;
varying vec3 vRest;
varying vec3 vRestN;
varying float vFeat;
varying float vScalp;
float bwHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
vec3 bwFeatures(vec3 c, float part) {
  vec3 p = vRest;
  vec3 n = normalize(vRestN);
  if (vFeat > 0.5) {
    // Eyeball: sclera, iris with a dark rim and radial grain, pupil.
    vec3 ec = p.x > 0.0 ? uEyeL : uEyeR;
    vec3 d = normalize(p - ec);
    float fz = d.z;
    float ang = atan(d.y, d.x);
    vec3 iris = uIris * (0.75 + 0.5 * bwHash(vec3(floor(ang * 24.0), 0.0, 0.0)));
    vec3 e = mix(uSclera, iris, smoothstep(0.928, 0.936, fz));
    e = mix(e, uIris * 0.35, smoothstep(0.928, 0.934, fz) * (1.0 - smoothstep(0.936, 0.945, fz)));
    e = mix(e, vec3(0.015), smoothstep(0.984, 0.988, fz));
    // Eyelids: wide with fear, narrowed with anger or pain, shut when out cold (and on a blink).
    float op = uExpr.z;
    float lidU = -0.3 + 0.62 * op;
    float lidL = -0.42 + 0.12 * clamp(1.0 - op, 0.0, 1.0);
    float lid = max(smoothstep(lidU - 0.02, lidU + 0.02, d.y), 1.0 - smoothstep(lidL - 0.02, lidL + 0.02, d.y));
    float lash = (1.0 - smoothstep(0.0, 0.05, abs(d.y - lidU))) * step(0.0, d.z);
    e = mix(e, vec3(0.04, 0.03, 0.03), lash * 0.8);
    e = mix(e, uSkinC * 0.88, lid);
    return e;
  }
  if (part == 3.0) {
    // Lips.
    vec2 m = vec2((p.x - uMouth.x) / (0.025 * uK), (p.y - uMouth.y + 0.0015 * uK) / (0.0115 * uK));
    // Corners up (relief) or down (grief, pain).
    m.y -= uExpr2.x * 0.45 * m.x * m.x;
    float lr = m.x * m.x + (m.y * m.y) / max(0.12, 1.0 - 0.75 * m.x * m.x);
    float front = step(uMouth.z - 0.03, p.z) * step(0.0, n.z);
    c = mix(c, uLip, (1.0 - smoothstep(0.7, 1.0, lr)) * front * (1.0 - (0.75 + 0.25 * uFem) * uTex));
    // Open mouth (screaming, sobbing, slack): a dark opening between the lips, upper teeth showing.
    float mo = uExpr.w;
    if (mo > 0.02) {
      float hw = 0.78 - 0.1 * mo;
      float half_ = mo * 0.62 * max(0.0, 1.0 - (m.x * m.x) / (hw * hw));
      float inMouth = (1.0 - smoothstep(half_ * 0.8, half_, abs(m.y + 0.05))) * step(abs(m.x), hw) * front;
      vec3 inside = vec3(0.09, 0.02, 0.02);
      float teeth = smoothstep(half_ - 0.32, half_ - 0.22, m.y + 0.05) * step(0.3, mo);
      inside = mix(inside, vec3(0.82, 0.78, 0.7), teeth * 0.9);
      c = mix(c, inside, inMouth);
    }
    // Brows (painted unless there are brow cards).
    for (int s = 0; s < 2; s++) {
      if (uTex > 0.5) break;
      vec3 ec = s == 0 ? uEyeL : uEyeR;
      float u = ((p.x - ec.x) * sign(ec.x) - 0.002 * uK) / (0.026 * uK);
      float yb = ec.y + uEyeRad * 1.45 + 0.004 * uK * (1.0 - u * u) - 0.0015 * uK * u;
      // Raised (fear, surprise) or lowered (anger); the inner ends up (grief, pain) or down (rage).
      yb += uK * (0.0042 * uExpr.x + 0.0038 * uExpr.y * clamp(0.5 - 0.5 * u, 0.0, 1.0));
      float th = 0.0045 * uK * (1.0 - 0.5 * max(u, 0.0));
      float b = (1.0 - smoothstep(0.75, 1.0, abs(u))) * (1.0 - smoothstep(0.55, 1.0, abs(p.y - yb) / th)) * step(0.25, n.z) * step(ec.z, p.z);
      b *= 0.65 + 0.35 * bwHash(floor(p * 1400.0));
      c = mix(c, uBrow, b * 0.92);
    }
    // Hair: a buzz cut on the men, a longer dark cap on the women; the ears stay clear.
    if (uTex > 0.5) {
      // Under the hair cards: the scalp seen between them, in the hair's (shaded) colour.
      c = mix(c, uHair * 0.75 * (0.8 + 0.2 * bwHash(floor(p * 1500.0))), smoothstep(0.05, 0.6, vScalp));
    } else if (uZom < 0.5) {
      float nz = n.z;
      float line = nz > 0.0 ? uEyeY + (0.032 + 0.05 * nz) * uK : uEyeY + 0.032 * uK + (uFem > 0.5 ? 0.14 : 0.08) * uK * nz;
      float ear = min(distance(p, uEarL), distance(p, uEarR));
      float h = smoothstep(line - 0.003, line + 0.003, p.y + 0.004 * (bwHash(floor(p * 500.0)) - 0.5)) * smoothstep(0.024, 0.036, ear);
      float grain = 0.75 + 0.25 * bwHash(floor(p * 1500.0));
      c = mix(c, uHair * grain, h * (uFem > 0.5 ? 0.97 : 0.8));
    }
  }
  if (part == 1.0 || part == 2.0) {
    float r = min(length((p - uNipL).xy), length((p - uNipR).xy));
    c = mix(c, uAreola, (1.0 - smoothstep(0.009 * uK, 0.0125 * uK, r)) * step(0.0, n.z) * (1.0 - uTex));
  }
  // Underwear (and a sports top on the women).
  float w = 0.0;
  float band = 0.0;
  if (part == 0.0 || part == 1.0 || part == 8.0 || part == 11.0) {
    float waist = uHipY + (uFem > 0.5 ? 0.075 : 0.1) * uK;
    float leg = uHipY - (uFem > 0.5 ? 0.06 : 0.13) * uK + (uFem > 0.5 ? 0.05 * uK * abs(n.x) : 0.0);
    w = (1.0 - smoothstep(waist - 0.0012, waist + 0.0012, p.y)) * smoothstep(leg - 0.0012, leg + 0.0012, p.y);
    band = smoothstep(waist - 0.03 * uK, waist - 0.028 * uK, p.y);
  }
  if (uFem > 0.5 && part == 2.0) {
    float fr = smoothstep(-0.4, 0.4, n.z);
    float y0 = uBustY - mix(0.05, 0.075, fr) * uK, y1 = uBustY + mix(-0.005, 0.05, fr) * uK;
    w = max(w, smoothstep(y0 - 0.0012, y0 + 0.0012, p.y) * (1.0 - smoothstep(y1 - 0.0012, y1 + 0.0012, p.y)));
    float strap = (1.0 - smoothstep(0.011 * uK, 0.013 * uK, abs(abs(p.x) - 0.092 * uK))) * step(uBustY, p.y) * step(p.y, uBustY + 0.16 * uK);
    w = max(w, strap);
    band = max(band * 0.0, smoothstep(y0 + 0.012 * uK, y0 + 0.010 * uK, p.y));
  }
  vec3 cl = uCloth * (0.92 + 0.08 * bwHash(floor(p * 900.0))) * (1.0 - 0.25 * band);
  return mix(c, cl, w);
}
`;

/** Max wounds drawn on one body (the texture is WOUND_TEXELS × MAX_WOUNDS). */
export const MAX_WOUNDS = 64;
const WOUND_TEXELS = 3;

/**
 * Wounds are cut into the skin by the shader, in rest-pose space (so they ride the skin exactly
 * however it bends). Each wound is three texels:
 *   0: rest position, hole radius        1: crater radius, depth, type (0 hole / 1 plane cut), part
 *   2: normal (plane normal), seed
 * The skin is removed inside the hole/crater (ragged edge, torn red rim, bruised collar); the muscle
 * layer underneath is removed only where the crater goes deeper than it, so you see skin → muscle →
 * bone / organs → the far wall.
 */
const WOUND_GLSL = `
uniform highp sampler2D uWound;
uniform int uWn;
float bwH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
// x = torn rim, y = bruised collar, z = bullet track (dark)
vec3 bwWounds(vec3 p, float part, float layer, float inset) {
  vec3 o = vec3(0.0);
  for (int i = 0; i < ${MAX_WOUNDS}; i++) {
    if (i >= uWn) break;
    vec4 a = texelFetch(uWound, ivec2(0, i), 0);
    vec4 b = texelFetch(uWound, ivec2(1, i), 0);
    if (b.z > 0.5) {
      if (abs(b.w - part) > 0.5) continue;
      vec4 c = texelFetch(uWound, ivec2(2, i), 0);
      vec3 q = p - a.xyz;
      float sd = dot(q, c.xyz) + (bwH(floor(q * 260.0)) - 0.5) * 0.012;
      if (sd > 0.0) discard;
      o.x = max(o.x, 1.0 - smoothstep(0.0, 0.025, -sd));
      continue;
    }
    vec3 q = p - a.xyz;
    float d = length(q);
    float hole = a.w, cr = b.x, dep = b.y;
    if (d > max(hole, cr) * 2.6 + 0.012) continue;
    float rag = 0.78 + 0.44 * bwH(floor(q * 380.0) + vec3(float(i) * 7.0));
    float core;
    if (layer < 0.5) core = max(cr, hole * 0.42);
    else core = dep > inset * 1.6 ? cr * mix(0.5, 0.85, clamp(dep / 0.06, 0.0, 1.0)) : 0.0;
    core *= rag;
    if (d < core) discard;
    if (layer < 0.5) {
      o.x = max(o.x, 1.0 - smoothstep(core, core + 0.0025 + cr * 0.35, d));
      o.y = max(o.y, 1.0 - smoothstep(core, core + hole * 0.55 + 0.0015, d));
    } else {
      o.x = max(o.x, 1.0 - smoothstep(core, core + 0.004 + cr * 0.3, d));
      o.z = max(o.z, 1.0 - smoothstep(hole * 0.25, hole * 0.5, d));
    }
  }
  return o;
}
`;

function woundUniforms(): { uWound: { value: THREE.DataTexture }; uWn: { value: number } } {
  const tex = new THREE.DataTexture(new Float32Array(WOUND_TEXELS * MAX_WOUNDS * 4), WOUND_TEXELS, MAX_WOUNDS, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return { uWound: { value: tex }, uWn: { value: 0 } };
}

/** The muscle layer under the skin: the same skinned mesh pushed in by `inset`, only seen through wounds. */
function muscleMaterial(wu: ReturnType<typeof woundUniforms>, feats: Record<string, { value: unknown }>): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.32, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, wu);
    sh.uniforms.uMouth = feats.uMouth!;
    sh.uniforms.uK = feats.uK!;
    sh.uniforms.uExpr = feats.uExpr!;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 pv;\nattribute float inset;\nvarying vec3 vRest;\nvarying float vPart;\nvarying float vInset;' + JAW_GLSL)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;\nvPart = pv.z;\nvInset = inset;\ntransformed = bwJaw(transformed, floor(pv.z + 0.5)) - normal * inset;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;\nvarying float vPart;\nvarying float vInset;\n' + WOUND_GLSL)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 bwW = bwWounds(vRest, floor(vPart + 0.5), 1.0, vInset);
        // Muscle: dark red, fibrous, with flecks of fat; the bullet track a black-red pit.
        float fib = 0.82 + 0.18 * sin(dot(vRest, vec3(410.0, 95.0, 160.0)) + 6.0 * bwH(floor(vRest * 160.0)));
        vec3 meat = vec3(0.36, 0.045, 0.04) * fib;
        meat = mix(meat, vec3(0.72, 0.55, 0.32), step(0.93, bwH(floor(vRest * 330.0))) * 0.7);
        meat = mix(meat, vec3(0.05, 0.005, 0.005), bwW.z);
        // Deeper towards the hole: darker (no light gets down there).
        meat *= 1.0 - 0.55 * bwW.x;
        diffuseColor.rgb = meat;`,
      );
  };
  mat.customProgramCacheKey = () => 'bw-muscle-2';
  return mat;
}

const cardCache = new Map<string, THREE.BufferGeometry | null>();
/** A head card mesh of a MakeHuman template (template space, all on the head part). */
function cardGeo(plan: BodyPlan, kind: string): THREE.BufferGeometry | null {
  const key = `${plan.template.id}:${kind}`;
  if (cardCache.has(key)) return cardCache.get(key)!;
  const src = skinnedMeshes(plan.template.scene).find((m) => (m.material as THREE.Material).name === kind);
  let geo: THREE.BufferGeometry | null = null;
  if (src) {
    plan.template.scene.updateMatrixWorld(true);
    const g = src.geometry;
    const n = g.getAttribute('position').count;
    const pos = new Float32Array(n * 3),
      nrm = new Float32Array(n * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      src.getVertexPosition(i, v).applyMatrix4(src.matrixWorld).toArray(pos, i * 3);
      v.fromBufferAttribute(g.getAttribute('normal'), i).transformDirection(src.matrixWorld).toArray(nrm, i * 3);
    }
    const head = PARTS.findIndex((p) => p.id === 'head');
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    geo.setAttribute('uv', g.getAttribute('uv'));
    const col = g.getAttribute('color');
    geo.setAttribute('color', col ? new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, j) => col.getComponent(Math.floor(j / 3), j % 3)), 3) : new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4).map((_, j) => (j % 4 ? 0 : head)), 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(n * 4).map((_, j) => (j % 4 ? 0 : 1)), 4));
    geo.setIndex(g.index);
    geo.computeBoundingSphere();
  }
  cardCache.set(key, geo);
  return geo;
}

/**
 * Hair / brow / lash cards: the texture's luminance (its strands) coloured with the subject's hair
 * colour, alpha-tested (with alpha-to-coverage under MSAA for soft edges). Brows ride the brow
 * expression, the upper lashes follow the upper eyelid.
 */
function cardMaterial(kind: 'hair' | 'brows' | 'lashes', map: THREE.Texture, feats: Record<string, { value: unknown }> | null, look: Look, avgLum: number): THREE.MeshPhysicalMaterial {
  const hair = new THREE.Color(look.hair ?? '#2a1e16');
  const base = kind === 'lashes' ? hair.clone().multiplyScalar(0.35) : kind === 'brows' ? hair.clone().multiplyScalar(0.8) : hair;
  const mat = new THREE.MeshPhysicalMaterial({ map, vertexColors: true, roughness: kind === 'hair' ? 0.62 : 0.8, metalness: 0, side: THREE.DoubleSide, alphaTest: kind === 'hair' ? 0.45 : 0.3 });
  // Hair: a soft sheen rather than a plastic highlight.
  mat.specularIntensity = 0.35;
  if (kind === 'hair') {
    mat.sheen = 0.6;
    mat.sheenRoughness = 0.45;
    mat.sheenColor = hair.clone().lerp(new THREE.Color(1, 1, 1), 0.35);
  }
  mat.alphaToCoverage = true;
  const uC = { value: base };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uCardC = uC;
    if (feats) for (const k of ['uEyeL', 'uEyeR', 'uK', 'uExpr', 'uEyeRad']) sh.uniforms[k] = feats[k]!;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uEyeL, uEyeR;
        uniform float uK, uEyeRad;
        uniform vec4 uExpr;`,
      )
      .replace(
        '#include <begin_vertex>',
        kind === 'brows'
          ? `#include <begin_vertex>
          {
            vec3 ec = transformed.x > 0.0 ? uEyeL : uEyeR;
            float u = ((transformed.x - ec.x) * sign(ec.x) - 0.002 * uK) / (0.026 * uK);
            transformed.y += uK * (0.0042 * uExpr.x + 0.0038 * uExpr.y * clamp(0.5 - 0.5 * u, 0.0, 1.0));
          }`
          : kind === 'lashes'
            ? `#include <begin_vertex>
          {
            // Upper lashes swing down with the lid (same lid line as the eye shader).
            vec3 ec = transformed.x > 0.0 ? uEyeL : uEyeR;
            vec3 q = transformed - ec;
            if (q.y > -0.15 * uEyeRad) {
              float th = asin(0.32) - asin(clamp(-0.3 + 0.62 * uExpr.z, -0.95, 0.95));
              float c = cos(th), s = sin(th);
              q = vec3(q.x, q.y * c - q.z * s, q.y * s + q.z * c);
              transformed = ec + q;
            }
          }`
            : '#include <begin_vertex>',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uCardC;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // Strand brightness from the texture, colour from the subject's hair.
        float bwL = dot(sampledDiffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        diffuseColor.rgb = uCardC * clamp(bwL / ${Math.max(0.02, avgLum).toFixed(4)}, 0.0, 2.5);`,
      );
  };
  mat.customProgramCacheKey = () => `bw-card-${kind}-${avgLum.toFixed(4)}`;
  return mat;
}

/** Blood paint on a MakeHuman skin: pv = (φ/2π unwrapped, v, part) → the part's atlas tile. */
function humanMaterial(blood: THREE.Texture, feats: Record<string, { value: unknown }>, wu?: ReturnType<typeof woundUniforms>, tex?: SkinTex | null): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: tex ? 0.6 : 0.58, metalness: 0, side: THREE.DoubleSide });
  if (tex) {
    // Skin reflects less than the default dielectric (F0 ≈ 0.028).
    mat.specularIntensity = 0.7;
    mat.map = humanTex(tex.map, true);
    if (tex.normal) {
      mat.normalMap = humanTex(tex.normal, false, tex.repeat);
      // A layout normal map (wrinkles, muscle detail) at a moderate strength; the tiled pore map softly.
      mat.normalScale.setScalar(tex.repeat === 1 ? 0.55 : 0.35);
    }
  }
  const uBlood = { value: blood };
  const PAD = (2 / ATLAS).toFixed(6);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tBlood = uBlood;
    Object.assign(sh.uniforms, feats);
    if (wu) Object.assign(sh.uniforms, wu);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 pv;\nattribute float feat;\nattribute vec4 scalp;\nuniform vec4 uCut;\nvarying vec3 vPv;\nvarying vec3 vRest;\nvarying vec3 vRestN;\nvarying float vFeat;\nvarying float vScalp;' + JAW_GLSL)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPv = pv;\nvRest = position;\nvRestN = normal;\nvFeat = feat;\nvScalp = dot(scalp, uCut);\ntransformed = bwJaw(transformed, floor(pv.z + 0.5));');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tBlood;\nvarying vec3 vPv;\n' + FEATURES_GLSL + WOUND_GLSL)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float bwPart = floor(vPv.z + 0.5);
        vec3 bwWd = bwWounds(vRest, bwPart, 0.0, 0.0);
        {
          // Blood loss: the skin goes waxy and grey (vessels clamp down), the lips blue (low oxygen).
          float bwL = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
          vec3 wax = vec3(bwL) * vec3(1.02, 1.0, 0.93) * 1.08;
          diffuseColor.rgb = mix(diffuseColor.rgb, wax, uExpr2.y * 0.5);
          float bwLip = (1.0 - smoothstep(0.012 * uK, 0.026 * uK, length((vRest - uMouth) * vec3(0.55, 1.1, 1.0)))) * step(abs(bwPart - 3.0), 0.5);
          vec3 cy = vec3(0.32, 0.3, 0.42) * (0.6 + bwL);
          diffuseColor.rgb = mix(diffuseColor.rgb, cy, clamp(uExpr2.z * (0.25 + 0.75 * bwLip), 0.0, 0.85));
        }
        diffuseColor.rgb = bwFeatures(diffuseColor.rgb, bwPart);
        // Bruised, abraded collar round a bullet hole; raw torn edge round a crater.
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22, 0.05, 0.045), bwWd.y * 0.85);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.06, 0.05), bwWd.x);
        float bwW = 0.25 - 2.0 * ${PAD};
        vec2 bwUv = vec2(mod(bwPart, 4.0), floor(bwPart / 4.0)) * 0.25 + ${PAD} + vec2(fract(vPv.x), clamp(vPv.y, 0.0, 1.0)) * bwW;
        vec4 bl = textureGrad(tBlood, bwUv, dFdx(vPv.xy) * bwW, dFdy(vPv.xy) * bwW);
        vec3 bc = bl.a > 0.002 ? bl.rgb / bl.a : vec3(0.0);
        if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.13, 0.014, 0.012) * (0.8 + 0.2 * sin(dot(vRest, vec3(380.0, 90.0, 150.0))));
        diffuseColor.rgb = diffuseColor.rgb * (1.0 - bl.a) + pow(bc, vec3(2.2)) * bl.a;
        float wet = bl.a * clamp((bc.r - 0.22) * 4.0, 0.0, 1.0);
        if (!gl_FrontFacing) wet = max(wet, 0.7);
        if (vFeat > 0.5) wet = max(wet, 0.85);
        wet = max(wet, max(bwWd.x, bwWd.y) * 0.8);`,
      )
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        // Skin is not uniformly matte: the face has a slightly oilier T-zone, lips are softer
        // and glossier, and the body has faint broad variation under the pore normal map.
        float faceSkin = 1.0 - step(0.5, abs(bwPart - 3.0));
        float frontSkin = smoothstep(0.15, 0.65, normalize(vRestN).z);
        float tZone = exp(-pow((vRest.x - uMouth.x) / (0.028 * uK), 2.0)) * faceSkin * frontSkin;
        float lipGloss = exp(-dot((vRest - uMouth) / (vec3(0.027, 0.009, 0.015) * uK), (vRest - uMouth) / (vec3(0.027, 0.009, 0.015) * uK))) * faceSkin;
        roughnessFactor = clamp(roughnessFactor - 0.1 * tZone - 0.13 * lipGloss + 0.025 * sin(vRest.y * 137.0) * sin(vRest.x * 219.0 + vRest.z * 91.0), 0.3, 0.8);
        roughnessFactor = mix(roughnessFactor, 0.16, wet);`);
  };
  mat.customProgramCacheKey = () => (wu ? 'bw-human-6w' : 'bw-human-6');
  return mat;
}

const innardsCache = new Map<string, THREE.BufferGeometry | null>();

/** Detailed bones/organs/vessels under the continuous skin, sharing X-ray's render surfaces. */
function innardsGeo(shape: BodyShape): THREE.BufferGeometry | null {
  const plan = shape.plan;
  if (innardsCache.has(plan.template.id)) return innardsCache.get(plan.template.id)!;
  const geos: THREE.BufferGeometry[] = [];
  const q = new THREE.Vector3(), center = new THREE.Vector3(), radial = new THREE.Vector3();
  plan.structures.forEach((list, i) => {
    const f = plan.fits[i]!, ps = shape.parts[i]!;
    for (const st of list) {
      // Eyes are already part of the visible head; facial surface vessels aren't exposed innards.
      // Finger/toe flesh has its own animated detail rig; its rigid X-ray bones must not be
      // drawn under that moving skin, where they could break through during a finger curl.
      if (['hand', 'handVeins', 'palmArch', 'footBones', 'heel', 'jaw', 'eyeL', 'eyeR', 'nose', 'mouth', 'facialArtL', 'facialArtR', 'temporalL', 'temporalR'].includes(st.id)) continue;
      const g = anatomyGeometry(st, plan);
      const a = g.getAttribute('position');
      // Keep surfaces under the fitted skin even on different builds/sexes. The render shape can
      // be richer than the coarse injury volume without ever poking through an intact body.
      for (let v = 0; v < a.count; v++) {
        q.fromBufferAttribute(a, v);
        const pr = shape.param(i, q);
        const along = THREE.MathUtils.clamp(q.dot(f.axis), ps.sMin + .002, ps.sMax - .002);
        center.copy(f.axis).multiplyScalar(along).addScaledVector(f.ax, ps.cx(along)).addScaledVector(f.az, ps.cz(along));
        radial.copy(q).sub(center);
        radial.addScaledVector(f.axis, -radial.dot(f.axis));
        if (pr.rad > pr.R * .9) radial.multiplyScalar(Math.max(.001, pr.R * .9) / Math.max(.001, pr.rad));
        q.copy(center).add(radial).add(f.origin);
        a.setXYZ(v, q.x, q.y, q.z);
      }
      g.computeVertexNormals();
      const n = a.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let v = 0; v < n; v++) { si[v * 4] = i; sw[v * 4] = 1; }
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      geos.push(g);
    }
  });
  const out = geos.length ? mergeGeometries(geos) : null;
  for (const g of geos) g.dispose();
  innardsCache.set(plan.template.id, out);
  return out;
}

/**
 * Dual-quaternion skinning (in place of three's linear blend): each vertex is moved by a blend of its
 * bones' rigid motions rather than an average of their matrices, so a bent elbow or knee, a raised
 * shoulder or a twisted forearm keeps its volume — it reads as flesh over bone instead of a rubber
 * tube pinching at every joint. Breathing is a small offset of the chest / belly before skinning.
 */
const DQS_PARS = /* glsl */ `
uniform float uBwBreath;
uniform vec3 uBwOC, uBwOA;
vec4 bwQuat(mat4 m) {
  float t = m[0][0] + m[1][1] + m[2][2];
  vec4 q;
  if (t > 0.0) {
    float s = sqrt(t + 1.0) * 2.0;
    q = vec4((m[1][2] - m[2][1]) / s, (m[2][0] - m[0][2]) / s, (m[0][1] - m[1][0]) / s, 0.25 * s);
  } else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
    float s = sqrt(1.0 + m[0][0] - m[1][1] - m[2][2]) * 2.0;
    q = vec4(0.25 * s, (m[1][0] + m[0][1]) / s, (m[2][0] + m[0][2]) / s, (m[1][2] - m[2][1]) / s);
  } else if (m[1][1] > m[2][2]) {
    float s = sqrt(1.0 + m[1][1] - m[0][0] - m[2][2]) * 2.0;
    q = vec4((m[1][0] + m[0][1]) / s, 0.25 * s, (m[2][1] + m[1][2]) / s, (m[2][0] - m[0][2]) / s);
  } else {
    float s = sqrt(1.0 + m[2][2] - m[0][0] - m[1][1]) * 2.0;
    q = vec4((m[2][0] + m[0][2]) / s, (m[2][1] + m[1][2]) / s, 0.25 * s, (m[0][1] - m[1][0]) / s);
  }
  return q;
}
vec4 bwDual(mat4 m, vec4 q) {
  vec3 t = m[3].xyz;
  return 0.5 * vec4(q.w * t + cross(t, q.xyz), -dot(t, q.xyz));
}
vec3 bwRotQ(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`;
const DQS_NORMAL = /* glsl */ `
#ifdef USE_SKINNING
  vec4 bwQ0 = bwQuat(boneMatX), bwQ1 = bwQuat(boneMatY), bwQ2 = bwQuat(boneMatZ), bwQ3 = bwQuat(boneMatW);
  // (Same hemisphere as the first: the short way round.)
  if (dot(bwQ1, bwQ0) < 0.0) bwQ1 = -bwQ1;
  if (dot(bwQ2, bwQ0) < 0.0) bwQ2 = -bwQ2;
  if (dot(bwQ3, bwQ0) < 0.0) bwQ3 = -bwQ3;
  vec4 bwR = skinWeight.x * bwQ0 + skinWeight.y * bwQ1 + skinWeight.z * bwQ2 + skinWeight.w * bwQ3;
  vec4 bwE = skinWeight.x * bwDual(boneMatX, bwQ0) + skinWeight.y * bwDual(boneMatY, bwQ1) + skinWeight.z * bwDual(boneMatZ, bwQ2) + skinWeight.w * bwDual(boneMatW, bwQ3);
  float bwL = max(length(bwR), 1e-6);
  bwR /= bwL;
  bwE /= bwL;
  objectNormal = bwRotQ(bwR, objectNormal);
  #ifdef USE_TANGENT
  objectTangent = bwRotQ(bwR, objectTangent);
  #endif
#endif
`;
const DQS_VERTEX = /* glsl */ `
#ifdef USE_SKINNING
  {
    vec3 bwP = (bindMatrix * vec4(transformed, 1.0)).xyz;
    // Breath: chest and belly swell (rest space, before the skinning).
    float bwWC = 0.0, bwWA = 0.0;
    for (int c = 0; c < 4; c++) {
      if (abs(skinIndex[c] - 2.0) < 0.5) bwWC += skinWeight[c];
      else if (abs(skinIndex[c] - 1.0) < 0.5) bwWA += skinWeight[c];
    }
    bwP += ((bwP - uBwOC) * vec3(0.012, 0.01, 0.035) * bwWC + (bwP - uBwOA) * vec3(0.008, 0.0, 0.05) * bwWA) * uBwBreath;
    bwP = bwRotQ(bwR, bwP) + 2.0 * (bwR.w * bwE.xyz - bwE.w * bwR.xyz + cross(bwR.xyz, bwE.xyz));
    transformed = (bindMatrixInverse * vec4(bwP, 1.0)).xyz;
  }
#endif
`;
type DqsUniforms = { uBwBreath: { value: number }; uBwOC: { value: THREE.Vector3 }; uBwOA: { value: THREE.Vector3 } };
/** Switch a skinned material to dual-quaternion skinning (keeps any onBeforeCompile it has). */
function useDqs(mat: THREE.Material, u: DqsUniforms): void {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + DQS_PARS)
      .replace('#include <skinnormal_vertex>', DQS_NORMAL)
      .replace('#include <skinning_vertex>', DQS_VERTEX);
  };
  const key = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => (key ? key() : '') + '|dqs';
  mat.needsUpdate = true;
}

/** Severed pieces: the "island" (the nearest severed ancestor, or the trunk) each part hangs off. */
function islandOf(severed: ArrayLike<number>, i: number): number {
  let k = i;
  while (k > 0) {
    if (severed[k]) return k;
    k = PART_PARENT[k]!;
  }
  return 0;
}
const PART_PARENT = PARTS.map((p) => (p.parent ? PARTS.findIndex((q) => q.id === p.parent) : -1));
const _dp = new THREE.Vector3(),
  _ds = new THREE.Vector3(),
  _dm = new THREE.Matrix4(),
  _gm = new THREE.Matrix4(),
  _gm2 = new THREE.Matrix4(),
  _gq = new THREE.Quaternion(),
  _gq2 = new THREE.Quaternion(),
  _gq3 = new THREE.Quaternion(),
  _gq4 = new THREE.Quaternion(),
  _ga = new THREE.Vector3(),
  _gb = new THREE.Vector3(),
  _dq = PARTS.map(() => new THREE.Quaternion()),
  _dpp = PARTS.map(() => new THREE.Vector3());

const geoCache = new Map<string, THREE.BufferGeometry[]>();
let bodyRenderOrder = 100;

/** The visible body of one subject: one mesh per part (or one skinned MakeHuman mesh), painted with that subject's blood atlas. */
export class BodyMesh {
  readonly group = new THREE.Group();
  /** Rigid per-part meshes (empty for a skinned body). */
  readonly meshes: THREE.Mesh[] = [];
  readonly material: THREE.MeshStandardMaterial;
  readonly shape: BodyShape;
  private skinned: { mesh: THREE.SkinnedMesh; bones: THREE.Bone[]; hg: HumanGeo; severed: Uint8Array; own: boolean } | null = null;
  private wu: ReturnType<typeof woundUniforms> | null = null;
  private extra: THREE.Material[] = [];
  private envelope: THREE.SkinnedMesh | null = null;
  private intactMask: THREE.SkinnedMesh | null = null;
  private interiors: THREE.SkinnedMesh[] = [];
  /** Wounds cut into the skin (rest-pose space). */
  private cuts: { p: THREE.Vector3; n: THREE.Vector3; hole: number; crater: number; depth: number; plane: boolean; part: number }[] = [];
  private plan: BodyPlan;
  private feats: Record<string, { value: unknown }> | null = null;
  /** Fingers, wrists and toes (MakeHuman bodies). */
  private detail: DetailState | null = null;
  private lastSync = 0;
  /** Floor height under the body (for the toes). */
  ground = 0;

  /** The hands' targets (left, right) — set by the subject every frame. */
  /** Breath (−0.3 out … 1 full in), drawn as chest / belly swell. */
  breath = 0;
  /** Rest-pose palm normal of a hand (side 1 = left), riding on its forearm. */
  palmRest(side: 1 | -1): THREE.Vector3 | null {
    return this.detail?.rig.hands.find((h) => h.side === side)?.palm ?? null;
  }
  get hands(): HandPose[] | null {
    return this.detail ? this.detail.pose : null;
  }

  /** X-ray gets its own silhouette pass, sharing the exact animated skin and skeleton. */
  createXrayEnvelope(): THREE.SkinnedMesh | null {
    if (!this.envelope || !this.skinned) return null;
    const source = this.envelope.material as THREE.MeshBasicMaterial;
    const material = source.clone();
    material.onBeforeCompile = source.onBeforeCompile;
    material.customProgramCacheKey = source.customProgramCacheKey;
    material.transparent = true;
    material.forceSinglePass = true;
    material.depthTest = false;
    const mesh = new THREE.SkinnedMesh(this.skinned.mesh.geometry, material);
    mesh.name = 'xray-skin-envelope';
    mesh.bind(this.skinned.mesh.skeleton, new THREE.Matrix4());
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    mesh.onBeforeRender = (r) => r.clearStencil();
    return mesh;
  }

  /**
   * Facial expression (MakeHuman bodies): brows raised (+) / lowered (−), inner brows up (+) / down
   * (−), eyes open (0 shut, 1 normal, 1.3 wide), mouth open (0…1), mouth corners up (+) / down (−).
   */
  setExpression(brow: number, inner: number, eyes: number, mouth: number, corners: number): void {
    if (!this.feats) return;
    (this.feats.uExpr!.value as THREE.Vector4).set(brow, inner, eyes, mouth);
    (this.feats.uExpr2!.value as THREE.Vector4).x = corners;
  }
  /** Blood loss look: pallor (0…1, grey waxy skin) and cyanosis (0…1, blue lips / dusky skin). */
  setPallor(pale: number, blue: number): void {
    if (!this.feats) return;
    const v = this.feats.uExpr2!.value as THREE.Vector4;
    v.y = pale;
    v.z = blue;
  }
  get expression(): THREE.Vector4 | null {
    return this.feats ? (this.feats.uExpr!.value as THREE.Vector4) : null;
  }

  static shapeFor(plan: BodyPlan, lookId: string): BodyShape {
    return shapeOf(plan, (LOOKS[lookId] ?? LOOKS.casual!).female);
  }

  constructor(plan: BodyPlan, lookId: string, blood: THREE.Texture, scene: THREE.Object3D) {
    const look = LOOKS[lookId] ?? LOOKS.casual!;
    this.plan = plan;
    this.shape = shapeOf(plan, look.female);
    if (this.shape.human) {
      // Keep each body's mask, skin and innards together in the opaque render queue. Clear
      // stencil per body so a wound on one person cannot reveal another person's organs.
      this.group.renderOrder = bodyRenderOrder++;
      const hg = humanGeo(this.shape);
      const geo = new THREE.BufferGeometry();
      for (const a of ['position', 'normal', 'uv', 'pv', 'feat', 'scalp', 'inset', 'skinIndex', 'skinWeight']) geo.setAttribute(a, hg.geo.getAttribute(a));
      geo.setAttribute('color', humanColors(this.shape, hg, lookId));
      geo.setIndex(hg.geo.index);
      geo.boundingSphere = hg.geo.boundingSphere;
      this.wu = woundUniforms();
      this.feats = humanFeatures(plan, lookId);
      this.material = humanMaterial(blood, this.feats, this.wu, skinTexOf(plan.template.skin, look));
      this.dqs.uBwOC.value.copy(plan.fits[2]!.origin);
      this.dqs.uBwOA.value.copy(plan.fits[1]!.origin);
      useDqs(this.material, this.dqs);
      // Bones: the 14 parts, then the fingers / wrists / toes (detail joints, bind = identity: their
      // matrices are built in rest space on top of their part's).
      const rig = humanData(plan).rig;
      this.detail = new DetailState(rig);
      const bones = [...PARTS, ...rig.joints, ...HELPERS].map(() => {
        const b = new THREE.Bone();
        b.matrixAutoUpdate = false;
        return b;
      });
      const inv = [...plan.fits.map((f) => new THREE.Matrix4().makeTranslation(-f.origin.x, -f.origin.y, -f.origin.z)), ...rig.joints.map(() => new THREE.Matrix4()), ...HELPERS.map(() => new THREE.Matrix4())];
      const mesh = new THREE.SkinnedMesh(geo, this.material);
      mesh.bind(new THREE.Skeleton(bones, inv), new THREE.Matrix4());
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.name = 'skin-surface';
      this.skinned = { mesh, bones, hg, severed: new Uint8Array(PARTS.length), own: false };
      this.group.add(mesh);
      // The full animated skin (without wound discards) stamps its silhouette into stencil.
      // The visible skin clears intact pixels again, leaving only genuine openings marked.
      // This contains internals even when their rigid geometry crosses the blended skin.
      const maskMaterial = new THREE.MeshBasicMaterial({
        colorWrite: false, depthWrite: false, side: THREE.DoubleSide,
        stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc,
        stencilZPass: THREE.ReplaceStencilOp,
      });
      maskMaterial.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, this.feats);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec3 pv;\n' + JAW_GLSL)
          .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = bwJaw(transformed, floor(pv.z + 0.5));');
      };
      maskMaterial.customProgramCacheKey = () => 'bw-skin-envelope';
      useDqs(maskMaterial, this.dqs);
      const envelope = new THREE.SkinnedMesh(geo, maskMaterial);
      envelope.name = 'skin-envelope-mask';
      envelope.bind(mesh.skeleton, new THREE.Matrix4());
      envelope.matrixAutoUpdate = false;
      envelope.frustumCulled = false;
      envelope.renderOrder = -2;
      envelope.onBeforeRender = (r) => r.clearStencil();
      this.envelope = envelope;
      this.extra.push(maskMaterial);
      this.group.add(envelope);
      // Only front-facing intact skin blocks an opening. Letting the double-sided visible
      // skin clear stencil would also block the wound with the intact far wall behind it.
      const intactMaterial = this.material.clone();
      intactMaterial.onBeforeCompile = this.material.onBeforeCompile;
      intactMaterial.customProgramCacheKey = this.material.customProgramCacheKey;
      intactMaterial.side = THREE.FrontSide;
      intactMaterial.colorWrite = false;
      intactMaterial.depthWrite = false;
      intactMaterial.stencilWrite = true;
      intactMaterial.stencilRef = 0;
      intactMaterial.stencilFunc = THREE.AlwaysStencilFunc;
      intactMaterial.stencilZPass = THREE.ReplaceStencilOp;
      const intact = new THREE.SkinnedMesh(geo, intactMaterial);
      intact.name = 'intact-skin-mask';
      intact.bind(mesh.skeleton, new THREE.Matrix4());
      intact.matrixAutoUpdate = false;
      intact.frustumCulled = false;
      intact.renderOrder = -1;
      this.intactMask = intact;
      this.extra.push(intactMaterial);
      this.group.add(intact);
      // Under the skin: the muscle layer, then bones and organs. Same skeleton, drawn after the skin.
      const mm = muscleMaterial(this.wu, this.feats);
      const muscle = new THREE.SkinnedMesh(geo, mm);
      muscle.name = 'muscle-layer';
      muscle.bind(mesh.skeleton, new THREE.Matrix4());
      const ig = innardsGeo(this.shape);
      const im = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0 });
      this.extra.push(mm, im);
      useDqs(mm, this.dqs);
      useDqs(im, this.dqs);
      const inner: THREE.SkinnedMesh[] = [muscle];
      if (ig) {
        const innards = new THREE.SkinnedMesh(ig, im);
        innards.name = 'internal-anatomy';
        innards.bind(mesh.skeleton, new THREE.Matrix4());
        inner.push(innards);
      }
      inner.forEach((m, k) => {
        const material = m.material as THREE.Material;
        material.stencilWrite = true;
        material.stencilWriteMask = 0;
        material.stencilRef = 1;
        material.stencilFunc = THREE.EqualStencilFunc;
        m.frustumCulled = false;
        m.matrixAutoUpdate = false;
        m.renderOrder = 1 + k;
        this.group.add(m);
      });
      this.interiors = inner;
      // Hair, brows and lashes: alpha-tested cards riding on the head.
      const sk = plan.template.skin;
      const cut = look.cut ? `hair${Math.min(4, look.cut + 1)}` : 'hair';
      if (sk) for (const [kind, name] of [['hair', sk[cut] ? cut : 'hair'], ['brows', 'brows'], ['lashes', 'lashes']] as const) {
        const file = sk[name] as string | undefined;
        const cg = file ? cardGeo(plan, name) : null;
        if (!file || !cg) continue;
        const cm = cardMaterial(kind, humanTex(file, true), this.feats, look, (sk[`${name}Lum`] as number | undefined) ?? 0.2);
        useDqs(cm, this.dqs);
        const card = new THREE.SkinnedMesh(cg, cm);
        card.bind(mesh.skeleton, new THREE.Matrix4());
        card.frustumCulled = false;
        card.matrixAutoUpdate = false;
        card.castShadow = kind === 'hair';
        card.receiveShadow = true;
        this.extra.push(cm);
        this.group.add(card);
      }
      scene.add(this.group);
      return;
    }
    let geos = geoCache.get(plan.template.id);
    if (!geos) geoCache.set(plan.template.id, (geos = PARTS.map((_, i) => this.shape.geometry(i))));
    this.material = new THREE.MeshStandardMaterial({ map: baseTexture(this.shape, lookId), roughness: 0.62, metalness: 0 });
    const uBlood = { value: blood };
    this.material.onBeforeCompile = (sh) => {
      sh.uniforms.tBlood = uBlood;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D tBlood;')
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          vec4 bl = texture2D(tBlood, vMapUv);
          vec3 bc = bl.a > 0.002 ? bl.rgb / bl.a : vec3(0.0);
          diffuseColor.rgb = diffuseColor.rgb * (1.0 - bl.a) + pow(bc, vec3(2.2)) * bl.a;
          float wet = bl.a * clamp((bc.r - 0.22) * 4.0, 0.0, 1.0);`,
        )
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.16, wet);');
    };
    this.material.customProgramCacheKey = () => 'bw-skin-1';
    PARTS.forEach((_, i) => {
      const m = new THREE.Mesh(geos![i]!, this.material);
      m.matrixAutoUpdate = false;
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.part = i;
      this.meshes.push(m);
      this.group.add(m);
    });
    scene.add(this.group);
  }

  /** Follow the physics bodies (and tear the skin where a part has been severed). */
  sync(partMatrix: (i: number, out: THREE.Matrix4) => THREE.Matrix4, severed?: ArrayLike<number>): void {
    const sk = this.skinned;
    if (sk) {
      const open = this.cuts.length > 0 || !!severed && Array.from(severed).some(Boolean);
      if (this.envelope) this.envelope.visible = open;
      if (this.intactMask) this.intactMask.visible = open;
      for (const m of this.interiors) m.visible = open;
      for (let i = 0; i < PARTS.length; i++) partMatrix(i, sk.bones[i]!.matrixWorld);
      // Breathing: the chest and belly swell forward with each breath (a vertex offset in the skinning
      // shader — bone matrices stay rigid for the dual-quaternion skinning).
      this.dqs.uBwBreath.value = this.breath;
      const now = performance.now() / 1000;
      const dt = this.lastSync ? Math.min(0.05, now - this.lastSync) : 0.016;
      this.lastSync = now;
      this.girdle(sk, dt, severed);
      const det = this.detail;
      if (det) {
        det.update(
          dt,
          (i) => sk.bones[i]!.matrixWorld.decompose(_dp, _dq[i]!, _ds) && _dq[i]!,
          (i) => _dpp[i]!.setFromMatrixPosition(sk.bones[i]!.matrixWorld),
          this.ground,
        );
        const rig = det.rig;
        for (let k = 0; k < rig.joints.length; k++) {
          const j = rig.joints[k]!;
          const o = rig.origins[j.part]!;
          sk.bones[PARTS.length + k]!.matrixWorld
            .copy(sk.bones[j.part]!.matrixWorld)
            .multiply(_dm.makeTranslation(-o.x, -o.y, -o.z))
            .multiply(det.chain[k]!);
        }
      }
      if (this.helperW.length) for (let h = 0; h < HELPERS.length; h++) sk.bones[sk.bones.length - HELPERS.length + h]!.matrixWorld.copy(this.helperW[h]!);
      if (severed) for (let i = 0; i < sk.severed.length; i++) if (!!severed[i] !== !!sk.severed[i]) {
        sk.severed.set(Array.from(severed, (x) => (x ? 1 : 0)));
        this.tear();
        break;
      }
      return;
    }
    for (const m of this.meshes) {
      partMatrix(m.userData.part as number, m.matrix);
      m.matrixWorld.copy(m.matrix);
    }
  }

  /** How much the shoulders are hunched up (fear, cold, bracing), 0…1 — set by the subject. */
  shrug = 0;
  private helperW: THREE.Matrix4[] = [];
  private dqs: DqsUniforms = { uBwBreath: { value: 0 }, uBwOC: { value: new THREE.Vector3() }, uBwOA: { value: new THREE.Vector3() } };
  private clav = [
    { lift: 0, prot: 0 },
    { lift: 0, prot: 0 },
  ];

  /**
   * The collarbones and neck (skin-only joints): set their matrices, and carry each arm along with
   * its collarbone (the shoulder joint rides on the end of the clavicle — a few cm at most).
   */
  private girdle(sk: NonNullable<BodyMesh['skinned']>, dt: number, severed?: ArrayLike<number>): void {
    const d = humanData(this.plan);
    const fits = this.plan.fits;
    if (!this.helperW.length) this.helperW = HELPERS.map(() => new THREE.Matrix4());
    const o2 = fits[2]!.origin;
    const Mc = _gm.copy(sk.bones[2]!.matrixWorld).multiply(_dm.makeTranslation(-o2.x, -o2.y, -o2.z));
    const qc = _gq.setFromRotationMatrix(sk.bones[2]!.matrixWorld);
    const qci = _gq2.copy(qc).invert();
    const isl = (i: number): number => (severed ? islandOf(severed, i) : 0);
    for (let s = 0; s < 2; s++) {
      const sd = s === 0 ? 1 : -1;
      const u = s === 0 ? 4 : 6,
        f = u + 1;
      const piv = d.helpers[s]!;
      const W = this.helperW[s]!;
      const attached = isl(u) === isl(2);
      const c = this.clav[s]!;
      let lift = 0,
        prot = 0;
      if (attached) {
        // The arm's direction in the chest's (rest) frame.
        const a = _ga.copy(fits[u]!.axis).applyQuaternion(_gq3.setFromRotationMatrix(sk.bones[u]!.matrixWorld)).applyQuaternion(qci);
        const elev = Math.acos(Math.max(-1, Math.min(1, -a.y)));
        const e0 = Math.max(0.45, Math.acos(Math.max(-1, Math.min(1, -fits[u]!.axis.y))));
        // Scapulohumeral rhythm: past the first ~30°, a third of the arm's rise is the shoulder girdle.
        lift = Math.max(-0.05, Math.min(0.62, (elev - e0) * 0.3)) + this.shrug * 0.2;
        const horiz = Math.hypot(a.x, a.z);
        prot = Math.max(-0.22, Math.min(0.3, 0.24 * Math.atan2(a.z, sd * a.x) * Math.min(1, horiz * 1.6)));
      }
      const k = Math.min(1, dt * 14);
      c.lift += (lift - c.lift) * k;
      c.prot += (prot - c.prot) * k;
      _gq3.setFromAxisAngle(_ga.set(0, 0, sd), c.lift).multiply(_gq4.setFromAxisAngle(_gb.set(0, -sd, 0), c.prot));
      W.copy(Mc).multiply(_dm.makeTranslation(piv.x, piv.y, piv.z)).multiply(_gm2.makeRotationFromQuaternion(_gq3)).multiply(_dm.makeTranslation(-piv.x, -piv.y, -piv.z));
      if (attached) {
        // Shoulder joint: where the collarbone has carried it, minus where the physics has it.
        const ou = fits[u]!.origin;
        const delta = _ga.copy(ou).applyMatrix4(W).sub(_gb.copy(ou).applyMatrix4(Mc));
        for (const i of [u, f]) if (isl(i) === isl(2)) sk.bones[i]!.matrixWorld.premultiply(_dm.makeTranslation(delta.x, delta.y, delta.z));
      }
    }
    // Neck: half the head's turn, about the neck's base (the head's own pivot).
    const Wn = this.helperW[2]!;
    const o3 = fits[3]!.origin;
    if (isl(3) !== isl(2)) Wn.copy(sk.bones[3]!.matrixWorld).multiply(_dm.makeTranslation(-o3.x, -o3.y, -o3.z));
    else {
      const qh = _gq3.setFromRotationMatrix(sk.bones[3]!.matrixWorld);
      const half = _gq4.identity().slerp(_gq2.copy(qci).multiply(qh), 0.5);
      const pn = d.helpers[2]!;
      Wn.copy(Mc).multiply(_dm.makeTranslation(pn.x, pn.y, pn.z)).multiply(_gm2.makeRotationFromQuaternion(half)).multiply(_dm.makeTranslation(-pn.x, -pn.y, -pn.z));
    }
  }

  /** Is this a skinned body (wounds drawn in the skin rather than as decals)? */
  get skinnedBody(): boolean {
    return !!this.skinned;
  }

  /** Nearest rest-pose skin point to a body-frame point on a part (facing roughly along n). */
  private snap(part: number, local: THREE.Vector3, n: THREE.Vector3): THREE.Vector3 {
    const d = humanData(this.plan);
    const o = this.plan.fits[part]!.origin;
    const px = local.x + o.x,
      py = local.y + o.y,
      pz = local.z + o.z;
    let best = -1,
      bd = 0.08 * 0.08;
    for (let v = 0; v < d.main.length; v++) {
      if (d.eye[v]) continue;
      const dx = d.pos[v * 3]! - px,
        dy = d.pos[v * 3 + 1]! - py,
        dz = d.pos[v * 3 + 2]! - pz;
      const dd = dx * dx + dy * dy + dz * dz;
      if (dd >= bd) continue;
      if (d.nrm[v * 3]! * n.x + d.nrm[v * 3 + 1]! * n.y + d.nrm[v * 3 + 2]! * n.z < -0.1) continue;
      bd = dd;
      best = v;
    }
    return best >= 0 ? new THREE.Vector3().fromArray(d.pos, best * 3) : new THREE.Vector3(px, py, pz);
  }

  /** A new wound: cut it into the skin (and move it onto the visible skin). */
  addWound(w: Wound): void {
    if (!this.skinned || w.kind === 'orifice' || w.kind === 'bruise') return;
    // Stumps: the torn skin (or the cut plane) is the visual.
    if (w.kind === 'stump') {
      w.onSkin = true;
      return;
    }
    const p = this.snap(w.part, w.local, w.normal);
    w.local.copy(p).sub(this.plan.fits[w.part]!.origin);
    w.onSkin = true;
    const cr = (w.crater ?? 0) > 0.007 ? w.crater! : 0;
    const hole = w.kind === 'cut' ? w.size * 0.12 : w.kind === 'stab' ? w.size * 0.25 : w.size * 0.4;
    this.push({ p, n: w.normal.clone(), hole, crater: cr, depth: w.depth ?? cr, plane: false, part: w.part });
  }

  /** Tissue blown away: a crater of radius r and depth `depth` at a body-frame point. */
  gouge(part: number, local: THREE.Vector3, n: THREE.Vector3, r: number, depth: number): void {
    if (!this.skinned) return;
    this.push({ p: this.snap(part, local, n), n: n.clone(), hole: 0, crater: r, depth, plane: false, part });
  }

  /** Everything of a part beyond a plane (body frame point + outward normal) is gone (a hand blown off). */
  cutPlane(part: number, local: THREE.Vector3, n: THREE.Vector3): void {
    if (!this.skinned) return;
    this.push({ p: local.clone().add(this.plan.fits[part]!.origin), n: n.clone().normalize(), hole: 0, crater: 0, depth: 0, plane: true, part });
  }

  clearWounds(): void {
    // Lost hands don't grow back.
    this.cuts = this.cuts.filter((c) => c.plane);
    this.writeWounds();
  }

  private push(c: (typeof this.cuts)[number]): void {
    this.cuts.push(c);
    if (this.cuts.length > MAX_WOUNDS) {
      // Drop the smallest plain hole (craters and cuts stay).
      let k = -1,
        best = Infinity;
      this.cuts.forEach((x, i) => {
        const size = x.plane ? Infinity : x.crater * 4 + x.hole;
        if (size < best) (best = size), (k = i);
      });
      this.cuts.splice(k, 1);
    }
    this.writeWounds();
  }

  private writeWounds(): void {
    if (!this.wu) return;
    const tex = this.wu.uWound.value;
    const a = tex.image.data as Float32Array;
    a.fill(0);
    this.cuts.forEach((c, i) => {
      const o = i * WOUND_TEXELS * 4;
      a.set([c.p.x, c.p.y, c.p.z, c.hole, c.crater, c.depth, c.plane ? 1 : 0, c.part, c.n.x, c.n.y, c.n.z, Math.random()], o);
    });
    tex.needsUpdate = true;
    this.wu.uWn.value = this.cuts.length;
  }

  /**
   * Re-weight the skin after a sever: every vertex keeps only the influences on its own side of the
   * cut, so the skin parts at the wound instead of stretching between the pieces.
   */
  private tear(): void {
    const sk = this.skinned!;
    const geo = sk.mesh.geometry;
    const d = humanData(this.shape.plan);
    if (!sk.own) {
      geo.setAttribute('skinIndex', geo.getAttribute('skinIndex').clone());
      geo.setAttribute('skinWeight', geo.getAttribute('skinWeight').clone());
      sk.own = true;
    }
    const si = geo.getAttribute('skinIndex') as THREE.BufferAttribute,
      sw = geo.getAttribute('skinWeight') as THREE.BufferAttribute;
    const isl = PARTS.map((_, i) => islandOf(sk.severed, i));
    const { src, part } = sk.hg;
    for (let j = 0; j < src.length; j++) {
      const k = src[j]!;
      const home = isl[part[j]!]!;
      let sum = 0;
      for (let c = 0; c < 4; c++) {
        const b = d.si[k * 4 + c]!;
        const w = isl[ownerPart(d, b)] === home ? d.sw[k * 4 + c]! : 0;
        (si.array as Uint16Array)[j * 4 + c] = b;
        (sw.array as Float32Array)[j * 4 + c] = w;
        sum += w;
      }
      if (sum < 1e-4) {
        (si.array as Uint16Array)[j * 4] = part[j]!;
        (sw.array as Float32Array).fill(0, j * 4, j * 4 + 4);
        (sw.array as Float32Array)[j * 4] = 1;
      } else for (let c = 0; c < 4; c++) (sw.array as Float32Array)[j * 4 + c]! /= sum;
    }
    si.needsUpdate = true;
    sw.needsUpdate = true;
  }

  dispose(scene: THREE.Object3D): void {
    scene.remove(this.group);
    this.material.dispose();
    if (this.skinned) {
      // The geometry shares the template's buffers with the other subjects: leave them alone.
      this.skinned.mesh.skeleton.dispose();
      for (const m of this.extra) m.dispose();
      this.wu?.uWound.value.dispose();
    }
  }
}
