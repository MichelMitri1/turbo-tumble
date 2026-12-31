/**
 * From sixteen physical parts to the 81 visible joints, and a hit test against the visible skin.
 * Every joint is a plain rotation about its bind position: x' = q·(x − bind) + p.
 */
import { Quaternion, Vector3 } from 'three';
import { P, type Body } from './body';
import { clamp, clamp01 } from './math';
import { splitSkin, type Cut } from './cut';

export interface Limbs {
  q: readonly Quaternion[];
  p: readonly Vector3[];
}
/** Face and hands, all 0…1 (or −1…1 for looks). */
export interface Face {
  jaw: number;
  /** Eyelids closed. */
  lids: number;
  brow: number;
  grimace: number;
  lookX: number;
  lookY: number;
  curl: [number, number];
}
export const newFace = (): Face => ({ jaw: 0, lids: 0.08, brow: 0, grimace: 0, lookX: 0, lookY: 0, curl: [0.3, 0.3] });

const DIRECT: Record<string, number> = { Pelvis: P.pelvis, Spine: P.abdomen, Spine1: P.chest, Spine2: P.chest };
for (const [s, L] of [['L', 'L'], ['R', 'R']] as const)
  Object.assign(DIRECT, { [`${s} UpperArm`]: P[`uarm${L}`], [`${s} Forearm`]: P[`farm${L}`], [`${s} Hand`]: P[`hand${L}`], [`${s} Thigh`]: P[`thigh${L}`], [`${s} Calf`]: P[`shin${L}`], [`${s} Foot`]: P[`foot${L}`] });

export class Rig {
  readonly names: string[];
  readonly index: Map<string, number>;
  readonly bind: Vector3[];
  readonly parent: number[];
  readonly q: Quaternion[];
  readonly p: Vector3[];
  private readonly direct: number[];
  private readonly curlAxis: (Vector3 | null)[];
  private readonly side: number[];
  readonly scale: number;

  constructor(readonly body: Body) {
    const j = body.data.joints, par = body.data.parent;
    // Parents before children, so one pass suffices.
    const depth = (n: string | null | undefined): number => (n ? 1 + depth(par[n]) : 0);
    this.names = Object.keys(j).sort((a, b) => depth(a) - depth(b));
    this.index = new Map(this.names.map((n, i) => [n, i]));
    this.bind = this.names.map((n) => new Vector3(...j[n]!));
    this.parent = this.names.map((n) => (par[n] ? (this.index.get(par[n]!) ?? -1) : -1));
    this.q = this.names.map(() => new Quaternion());
    this.p = this.bind.map((b) => b.clone());
    this.direct = this.names.map((n) => DIRECT[n] ?? -1);
    this.side = this.names.map((n) => (n.startsWith('L ') ? 0 : n.startsWith('R ') ? 1 : -1));
    this.scale = body.height / 1.8;
    this.curlAxis = this.names.map((n, i) => {
      const m = /^([LR]) Finger(\d)/.exec(n);
      if (!m) return null;
      // Fingers curl about the line across the knuckles; the thumb closes across the palm.
      const at = (k: string): Vector3 => this.bind[this.index.get(k)!]!;
      const across = at(`${m[1]} Finger1`).clone().sub(at(`${m[1]} Finger4`)).normalize();
      const along = at(`${m[1]} Finger2`).clone().sub(at(`${m[1]} Hand`)).normalize();
      const palm = new Vector3().crossVectors(across, along).multiplyScalar(m[1] === 'L' ? 1 : -1);
      void i;
      return m[2] === '0' ? along.clone().multiplyScalar(m[1] === 'L' ? 0.8 : -0.8).addScaledVector(across, 0.45).normalize() : new Vector3().crossVectors(along, palm).normalize().multiplyScalar(1);
    });
  }

  /** Counts updates, so a posed skin can be kept until the body has moved. */
  version = 0;
  update(b: Limbs, f: Face): void {
    this.version++;
    const { q, p } = this;
    for (let i = 0; i < q.length; i++) {
      const d = this.direct[i]!, pa = this.parent[i]!, n = this.names[i]!;
      if (d >= 0 && n !== 'Spine2') {
        q[i]!.copy(b.q[d]!);
        p[i]!.copy(b.p[d]!);
        continue;
      }
      // Hangs from its parent.
      if (pa >= 0) {
        p[i]!.copy(this.bind[i]!).sub(this.bind[pa]!).applyQuaternion(q[pa]!).add(p[pa]!);
        q[i]!.copy(q[pa]!);
      }
      if (n === 'Neck') {
        p[i]!.copy(b.p[P.head]!);
        q[i]!.copy(b.q[P.chest]!).slerp(b.q[P.head]!, 0.55);
      } else if (n === 'Head') q[i]!.copy(b.q[P.head]!);
      else if (n.endsWith('Clavicle')) {
        // Shoulder blade follows a raised arm part of the way.
        q[i]!.copy(b.q[P.chest]!);
        p[i]!.copy(this.bind[i]!).sub(this.bind[this.index.get('Spine1')!]!).applyQuaternion(b.q[P.chest]!).add(b.p[P.chest]!);
      } else if (this.curlAxis[i]) {
        const c = f.curl[this.side[i] as 0 | 1]!;
        const k = /Finger(\d)(\d?)/.exec(n)!;
        const joint = k[2] === '' ? 0 : Number(k[2]);
        const finger = Number(k[1]);
        const a = finger === 0 ? (joint === 0 ? 0.25 : 0.45) * c : [1.25, 1.55, 1.0][joint]! * clamp01(c * (0.9 + finger * 0.05));
        q[i]!.multiply(_q.setFromAxisAngle(this.curlAxis[i]!, a - (finger === 0 ? 0 : 0.12)));
      } else if (n === 'MJaw') q[i]!.multiply(_q.setFromAxisAngle(X, 0.34 * f.jaw));
      else if (n.endsWith('EyeBlinkTop')) p[i]!.add(_v.set(0, -0.0092 * f.lids * this.scale, 0.0006 * f.lids).applyQuaternion(q[i]!));
      else if (n.endsWith('EyeBlinkBottom')) p[i]!.add(_v.set(0, 0.0014 * f.lids + 0.0012 * f.grimace, 0).applyQuaternion(q[i]!));
      else if (n === 'LEye' || n === 'REye') q[i]!.multiply(_q.setFromAxisAngle(Y, clamp(f.lookX, -0.6, 0.6))).multiply(_q.setFromAxisAngle(X, clamp(f.lookY, -0.4, 0.4)));
      else if (n.endsWith('InnerEyebrow') || n === 'MMiddleEyebrow') p[i]!.add(_v.set(0, 0.004 * f.brow - 0.0045 * f.grimace, 0).applyQuaternion(q[i]!));
      else if (n.endsWith('OuterEyebrow')) p[i]!.add(_v.set(0, 0.003 * f.brow - 0.002 * f.grimace, 0).applyQuaternion(q[i]!));
      else if (n.endsWith('MouthCorner')) p[i]!.add(_v.set((n[0] === 'L' ? 1 : -1) * 0.004 * f.grimace, 0.002 * f.grimace, -0.002 * f.grimace).applyQuaternion(q[i]!));
      else if (n.endsWith('Cheek')) p[i]!.add(_v.set(0, 0.003 * f.grimace, 0).applyQuaternion(q[i]!));
      else if (n.endsWith('Toe0')) {
        // Toes bend against the ground when the heel is up and the foot is loaded.
        const pitch = Math.asin(clamp(_v.set(0, 0, 1).applyQuaternion(q[i]!).y, -1, 1));
        if (pitch < -0.12) q[i]!.multiply(_q.setFromAxisAngle(X, clamp((pitch + 0.12) * 0.8, -0.7, 0)));
      }
    }
  }
  /** A bind-space point carried by one joint. */
  carry(j: number, rest: Vector3, out: Vector3): Vector3 {
    return out.copy(rest).sub(this.bind[j]!).applyQuaternion(this.q[j]!).add(this.p[j]!);
  }
}
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), _v = new Vector3(), _q = new Quaternion();

/** The visible skin, reduced: used to land hits exactly where the character is drawn. */
export interface SkinData {
  /** Bind positions, four joints and weights per vertex (joints index the rig), triangles. */
  pos: Float32Array;
  joint: Uint16Array;
  weight: Float32Array;
  index: Uint32Array;
}
export interface SkinHit {
  t: number;
  point: Vector3;
  normal: Vector3;
  /** Same spot on the bind pose: this is what stains are attached to. */
  rest: Vector3;
  restNormal: Vector3;
  /** Joint that carries most of it. */
  joint: number;
  /** Where the line leaves again, if it does. */
  exit: { point: Vector3; rest: Vector3; normal: Vector3; restNormal: Vector3; joint: number } | null;
}
export class HitSkin {
  private out: Float32Array;
  constructor(readonly s: SkinData) {
    this.out = new Float32Array(s.pos.length);
  }
  /** The same skin after something has come off. */
  after(c: Cut, names: readonly string[]): HitSkin {
    return new HitSkin({ pos: this.s.pos, ...splitSkin(this.s, names, c) });
  }
  private of: Rig | null = null;
  private at0 = -1;
  /** Skin all vertices to the rig's current joints (once per pose, however many pellets fly). */
  private pose(r: Rig): void {
    if (this.of === r && this.at0 === r.version) return;
    this.of = r;
    this.at0 = r.version;
    const { pos, joint, weight } = this.s, o = this.out;
    for (let i = 0; i < pos.length / 3; i++) {
      let x = 0, y = 0, z = 0;
      for (let k = 0; k < 4; k++) {
        const w = weight[i * 4 + k]!;
        if (w < 0.004) continue;
        const j = joint[i * 4 + k]!, b = r.bind[j]!, p = r.p[j]!;
        _v.set(pos[i * 3]! - b.x, pos[i * 3 + 1]! - b.y, pos[i * 3 + 2]! - b.z).applyQuaternion(r.q[j]!);
        x += w * (_v.x + p.x);
        y += w * (_v.y + p.y);
        z += w * (_v.z + p.z);
      }
      o[i * 3] = x;
      o[i * 3 + 1] = y;
      o[i * 3 + 2] = z;
    }
  }
  cast(r: Rig, o: Vector3, d: Vector3, max: number): SkinHit | null {
    this.pose(r);
    const v = this.out, ix = this.s.index;
    const all: { t: number; k: number; u: number; w: number }[] = [];
    for (let k = 0; k < ix.length; k += 3) {
      const a = ix[k]! * 3, b = ix[k + 1]! * 3, c = ix[k + 2]! * 3;
      const e1x = v[b]! - v[a]!, e1y = v[b + 1]! - v[a + 1]!, e1z = v[b + 2]! - v[a + 2]!;
      const e2x = v[c]! - v[a]!, e2y = v[c + 1]! - v[a + 1]!, e2z = v[c + 2]! - v[a + 2]!;
      const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-10) continue;
      const tx = o.x - v[a]!, ty = o.y - v[a + 1]!, tz = o.z - v[a + 2]!;
      const u = (tx * px + ty * py + tz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const w = (d.x * qx + d.y * qy + d.z * qz) / det;
      if (w < 0 || u + w > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (t > 0 && t < max) all.push({ t, k, u, w });
    }
    if (!all.length) return null;
    all.sort((a, b) => a.t - b.t);
    const f = this.at(all[0]!, o, d);
    // The way out: the last crossing within a body's thickness of the first, on the same limb or its neighbour.
    let e = all[0]!;
    for (const c of all) if (c.t - all[0]!.t < 0.42 && c.t - e.t < 0.3) e = c;
    const x = e.t - all[0]!.t > 0.012 ? this.at(e, o, d) : null;
    // (Outwards, like every other surface normal: on the far side that is along the shot.)
    if (x) (x.normal.negate(), x.restNormal.negate());
    return { ...f, t: all[0]!.t, exit: x };
  }
  private at(h: { t: number; k: number; u: number; w: number }, o: Vector3, d: Vector3): Omit<SkinHit, 't' | 'exit'> {
    const { pos, index, joint, weight } = this.s;
    const tri = (a: Float32Array): { p: Vector3; n: Vector3 } => {
      const g = (i: number): Vector3 => new Vector3().fromArray(a, index[h.k + i]! * 3);
      const A = g(0), B = g(1), C = g(2);
      return { p: A.clone().multiplyScalar(1 - h.u - h.w).addScaledVector(B, h.u).addScaledVector(C, h.w), n: B.clone().sub(A).cross(C.clone().sub(A)).normalize() };
    };
    const now = tri(this.out), rest = tri(pos);
    if (now.n.dot(d) > 0) (now.n.negate(), rest.n.negate());
    const sum = new Map<number, number>();
    [1 - h.u - h.w, h.u, h.w].forEach((b, i) => {
      const vi = index[h.k + i]! * 4;
      for (let k = 0; k < 4; k++) sum.set(joint[vi + k]!, (sum.get(joint[vi + k]!) ?? 0) + weight[vi + k]! * b);
    });
    return { point: o.clone().addScaledVector(d, h.t), normal: now.n, rest: rest.p, restNormal: rest.n, joint: [...sum].sort((a, b) => b[1] - a[1])[0]![0] };
  }
}
