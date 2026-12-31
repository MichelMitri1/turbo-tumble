import * as THREE from 'three';
import { ArmRig, type Fit, type HandPose, type Side } from './arms';
import { armsRig } from './assets';

/**
 * Fits the first-person hands to a weapon by contact, offline (tools/zh-grips.mjs → grips.json; not in the game bundle).
 * The gun becomes a voxel distance field; the palm slides on until it touches, each finger closes joint by joint until
 * it touches, and the thumb is searched for the spot that lies along the weapon without sinking into it.
 */
const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'] as const;
const CELL = 0.0025;
const V = THREE.Vector3;

/** Distance (m) to the nearest solid voxel; hollow parts count as solid. */
class Field {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  private solid: Uint8Array;
  private dist: Float32Array | null = null;
  constructor(readonly min: THREE.Vector3, max: THREE.Vector3) {
    this.nx = Math.ceil((max.x - min.x) / CELL);
    this.ny = Math.ceil((max.y - min.y) / CELL);
    this.nz = Math.ceil((max.z - min.z) / CELL);
    this.solid = new Uint8Array(this.nx * this.ny * this.nz);
  }
  private at(i: number, j: number, k: number): number {
    return (k * this.ny + j) * this.nx + i;
  }
  private idx(p: THREE.Vector3): number {
    const i = Math.floor((p.x - this.min.x) / CELL);
    const j = Math.floor((p.y - this.min.y) / CELL);
    const k = Math.floor((p.z - this.min.z) / CELL);
    return i < 0 || j < 0 || k < 0 || i >= this.nx || j >= this.ny || k >= this.nz ? -1 : this.at(i, j, k);
  }
  mark(p: THREE.Vector3): void {
    const i = this.idx(p);
    if (i >= 0) this.solid[i] = 1;
    this.dist = null;
  }
  isSolid(p: THREE.Vector3): boolean {
    const i = this.idx(p);
    return i >= 0 && this.solid[i] === 1;
  }
  /** Fill whatever can't be reached from the two sides of the box (the gun's inside). */
  fill(): void {
    const { nx, ny, nz, solid } = this;
    const out = new Uint8Array(solid.length);
    const q: number[] = [];
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (const i of [0, nx - 1]) if (!solid[this.at(i, j, k)]) { out[this.at(i, j, k)] = 1; q.push(this.at(i, j, k)); }
    while (q.length) {
      const c = q.pop()!;
      const i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / (nx * ny));
      for (const [a, b, d] of [[i - 1, j, k], [i + 1, j, k], [i, j - 1, k], [i, j + 1, k], [i, j, k - 1], [i, j, k + 1]] as const) {
        if (a < 0 || b < 0 || d < 0 || a >= nx || b >= ny || d >= nz) continue;
        const n = this.at(a, b, d);
        if (!out[n] && !solid[n]) { out[n] = 1; q.push(n); }
      }
    }
    for (let c = 0; c < solid.length; c++) if (!out[c]) solid[c] = 1;
    this.dist = null;
  }
  /** Exact Euclidean distance transform (Felzenszwalb), one axis at a time. */
  private build(): Float32Array {
    const { nx, ny, nz } = this;
    const g = new Float32Array(this.solid.length);
    for (let c = 0; c < g.length; c++) g[c] = this.solid[c] ? 0 : 1e6;
    const line = (n: number, start: number, step: number) => {
      const f = new Float32Array(n), v = new Int32Array(n), z = new Float32Array(n + 1);
      for (let q = 0; q < n; q++) f[q] = g[start + q * step]!;
      let k = 0;
      z[0] = -Infinity;
      z[1] = Infinity;
      for (let q = 1; q < n; q++) {
        let s: number;
        while ((s = (f[q]! + q * q - f[v[k]!]! - v[k]! * v[k]!) / (2 * q - 2 * v[k]!)) <= z[k]!) k--;
        v[++k] = q;
        z[k] = s;
        z[k + 1] = Infinity;
      }
      k = 0;
      for (let q = 0; q < n; q++) {
        while (z[k + 1]! < q) k++;
        g[start + q * step] = (q - v[k]!) ** 2 + f[v[k]!]!;
      }
    };
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) line(nx, this.at(0, j, k), 1);
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) line(ny, this.at(i, 0, k), nx);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) line(nz, this.at(i, j, 0), nx * ny);
    for (let c = 0; c < g.length; c++) g[c] = Math.sqrt(g[c]!) * CELL;
    return (this.dist = g);
  }
  d(p: THREE.Vector3): number {
    const i = this.idx(p);
    return i < 0 ? 0.05 : (this.dist ?? this.build())[i]!;
  }
}

/** Mesh → surface points no more than `step` apart, in `space`'s coordinates. */
function samplePoints(o: THREE.Object3D, space: THREE.Object3D, step: number, each: (p: THREE.Vector3) => void): void {
  o.updateWorldMatrix(true, true);
  space.updateWorldMatrix(true, false);
  const inv = space.matrixWorld.clone().invert();
  o.traverse((n) => {
    const m = n as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    const g = m.geometry, pos = g.attributes.position!, ix = g.index;
    const mat = inv.clone().multiply(m.matrixWorld);
    const [a, b, c, p] = [new V(), new V(), new V(), new V()];
    const tris = (ix ? ix.count : pos.count) / 3;
    for (let t = 0; t < tris; t++) {
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(pos, ix ? ix.getX(t * 3 + k) : t * 3 + k).applyMatrix4(mat));
      const n1 = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), a.distanceTo(c), b.distanceTo(c)) / step));
      for (let i = 0; i <= n1; i++) for (let j = 0; j <= n1 - i; j++) each(p.copy(a).multiplyScalar(1 - (i + j) / n1).addScaledVector(b, i / n1).addScaledVector(c, j / n1));
    }
  });
}

type P3 = [number, number, number];
/** The hand's geometry in its own frame (along the fingers, out of the palm, towards the thumb). */
class Hand {
  private readonly rig: ArmRig;
  private readonly root: THREE.Object3D;
  private readonly bones: Record<string, THREE.Bone>;
  readonly palm: P3[] = [];
  readonly radius: Record<string, number> = {};
  constructor(readonly side: Side) {
    const r = armsRig(0)!;
    this.root = r.root;
    this.bones = r.bones;
    this.rig = new ArmRig(r.root, r.bones);
    // Which vertices belong to which segment, and how thick each one is.
    let mesh!: THREE.SkinnedMesh;
    r.root.traverse((n) => { if ((n as THREE.SkinnedMesh).isSkinnedMesh) mesh = n as THREE.SkinnedMesh; });
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const names = mesh.skeleton.bones.map((b) => b.name);
    const by: Record<string, P3[]> = {};
    const v = new V();
    const joints = this.joints();
    for (let i = 0; i < position!.count; i++) {
      let bi = 0, bw = 0;
      for (let k = 0; k < 4; k++) if (skinWeight!.getComponent(i, k) > bw) { bw = skinWeight!.getComponent(i, k); bi = skinIndex!.getComponent(i, k); }
      if (!names[bi]!.endsWith(side)) continue;
      mesh.getVertexPosition(i, v);
      const q = this.local(v.applyMatrix4(mesh.matrixWorld));
      (by[names[bi]!.slice(0, -1)] ??= []).push(q);
      if (/^(Wrist|Index1|Middle1|Ring1|Pinky1)/.test(names[bi]!) && q[0] > 0.02 && q[0] < 0.112 && q[1] > 0.004) {
        // Flesh gives: a few millimetres in the palm, more at the ball of the thumb (it moves aside with the thumb).
        const ball = Math.min(1, Math.max(0, (q[2] - 0.006) / 0.02)) * (q[0] < 0.088 ? 1 : 0.3);
        this.palm.push([q[0], q[1] - 0.003 - 0.011 * ball, q[2]]);
      }
    }
    for (const g of [...FINGERS, 'Thumb'])
      for (let i = 2; i <= 3; i++) {
        const [a, b] = [new V(...joints[g]![i - 1]!), new V(...joints[g]![i]!)];
        const axis = b.clone().sub(a).normalize();
        const ds = (by[`${g}${i}`] ?? []).map((q) => { const w = new V(...q).sub(a); return Math.sqrt(Math.max(0, w.lengthSq() - w.dot(axis) ** 2)); }).sort((x, y) => x - y);
        this.radius[g] = Math.max(this.radius[g] ?? 0, ds[Math.floor(ds.length * 0.6)] ?? 0.009);
      }
  }
  private local(p: THREE.Vector3): P3 {
    const fr = this.rig.frame(this.side);
    const w = p.clone().sub(fr.o);
    return [w.dot(fr.f), w.dot(fr.n), w.dot(fr.t)];
  }
  /** Joint positions of every finger for a pose: [knuckle, middle, last joint, pad]. */
  joints(pose?: HandPose): Record<string, P3[]> {
    if (pose) this.rig.pose(this.side, pose);
    this.root.updateMatrixWorld(true);
    const out: Record<string, P3[]> = {};
    for (const g of [...FINGERS, 'Thumb']) {
      const p = [1, 2, 3].map((i) => new V().setFromMatrixPosition(this.bones[`${g}${i}${this.side}`]!.matrixWorld));
      const last = this.bones[`${g}4${this.side}`];
      if (last) p.push(new V().setFromMatrixPosition(last.matrixWorld));
      else {
        // No bone at the end of the thumb: carry on from the last joint, turning with it.
        const b = this.bones[`${g}3${this.side}`]!;
        const q = b.getWorldQuaternion(new THREE.Quaternion());
        this.thumbTip ??= p[2]!.clone().sub(p[1]!).normalize().applyQuaternion(q.clone().invert());
        p.push(p[2]!.clone().addScaledVector(this.thumbTip.clone().applyQuaternion(q), 0.027));
      }
      out[g] = p.map((x) => this.local(x));
    }
    return out;
  }
  private thumbTip: THREE.Vector3 | null = null;
}

const hands = new Map<Side, Hand>();
const hand = (s: Side): Hand => hands.get(s) ?? (hands.set(s, new Hand(s)), hands.get(s)!);
let thumbs: Partial<Record<Side, Array<{ p: number[]; j: P3[] }>>> = {};

const flat = (): HandPose => ({ Index: [6, 10, 6], Middle: [6, 10, 6], Ring: [6, 10, 6], Pinky: [6, 10, 6], Thumb: [0, 0, 0], oppose: 0 });

class Placed {
  readonly t: THREE.Vector3;
  constructor(readonly h: Hand, readonly w: THREE.Vector3, readonly f: THREE.Vector3, readonly n: THREE.Vector3) {
    f.normalize();
    n.addScaledVector(f, -n.dot(f)).normalize();
    this.t = new V().crossVectors(f, n).multiplyScalar(h.side === 'R' ? 1 : -1);
  }
  world(p: P3, out = new V()): THREE.Vector3 {
    return out.copy(this.w).addScaledVector(this.f, p[0]).addScaledVector(this.n, p[1]).addScaledVector(this.t, p[2]);
  }
}
const tmp = new V();

/** Slide the hand along its palm direction, from `from` metres out, until the palm rests on the gun. Returns how far out it stopped. */
function press(fd: Field, pl: Placed, base: THREE.Vector3, from: number): number {
  for (let k = from; k > -0.04; k -= 0.0015) {
    pl.w.copy(base).addScaledVector(pl.n, -k);
    let hit = 0;
    for (const q of pl.h.palm) if (fd.d(pl.world(q, tmp)) < 0.0012 && ++hit > 5) return k;
  }
  return -0.04;
}

/** Clearance of a segment (radius r) from the gun: negative = inside. */
function clear(fd: Field, pl: Placed, a: P3, b: P3, r: number): number {
  let m = Infinity;
  for (let i = 0; i <= 5; i++) m = Math.min(m, fd.d(pl.world([a[0] + ((b[0] - a[0]) * i) / 5, a[1] + ((b[1] - a[1]) * i) / 5, a[2] + ((b[2] - a[2]) * i) / 5], tmp)) - r);
  return m;
}

function closeFingers(fd: Field, pl: Placed, pose: HandPose, limits: Partial<Record<string, P3>> = {}): void {
  // The glove gives a little.
  const soft = 0.0018;
  for (const g of FINGERS) {
    const max = limits[g] ?? [82, 98, 58];
    const r = pl.h.radius[g]! - soft;
    // A finger already lying on the weapon may go on closing as long as it doesn't sink deeper.
    const q0 = pl.h.joints(pose)[g]!;
    const floor = [0, 1, 2].map((k) => Math.min(0, clear(fd, pl, q0[k]!, q0[k + 1]!, r)) - 0.0005);
    // All three joints close together, as tendons make them; once a segment touches, the joints behind it stop and the rest go on.
    let from = 0;
    for (let guard = 0; guard < 400 && from < 3; guard++) {
      const was = [...pose[g]] as P3;
      let moved = false;
      for (let j = from; j < 3; j++) if (pose[g][j]! < max[j]!) { pose[g][j] = Math.min(max[j]!, pose[g][j]! + [1, 1.15, 0.7][j]!); moved = true; }
      if (!moved) break;
      const q = pl.h.joints(pose)[g]!;
      let hit = -1;
      for (let k = from; k < 3; k++) if (clear(fd, pl, q[k]!, q[k + 1]!, r) < floor[k]!) hit = k;
      if (hit >= 0) {
        pose[g] = was;
        from = hit + 1;
      }
    }
  }
  // Nothing to hold (a short grip): that finger tucks in beside its neighbour instead of making a fist on its own.
  for (const [g, n] of [['Index', 'Middle'], ['Ring', 'Middle'], ['Pinky', 'Ring']] as const) for (let j = 0; j < 3; j++) pose[g][j] = Math.min(pose[g][j]!, pose[n][j]! + 12);
}

/** Search the thumb: along `dir`, resting on the gun, on the side where `side`·x is positive. */
function placeThumb(fd: Field, pl: Placed, pose: HandPose, dir: THREE.Vector3, side: number, reach = 0.004, top = Infinity, hug = 1.8): number {
  const h = pl.h;
  const list = (thumbs[h.side] ??= (() => {
    const out: Array<{ p: number[]; j: P3[] }> = [];
    for (let o = -50; o <= 85; o += 5) for (let a = -40; a <= 50; a += 5) for (let b = -15; b <= 55; b += 10) for (let c = -10; c <= 50; c += 15) out.push({ p: [a, b, c, o], j: h.joints({ ...flat(), Thumb: [a, b, c], oppose: o }).Thumb! });
    return out;
  })());
  const r = h.radius.Thumb! - 0.001;
  const [a, b] = [new V(), new V()];
  let best = Infinity;
  let pick = list[0]!;
  for (const c of list) {
    const c1 = clear(fd, pl, c.j[1]!, c.j[2]!, r) * 1000;
    const c2 = clear(fd, pl, c.j[2]!, c.j[3]!, r) * 1000;
    pl.world(c.j[2]!, a);
    pl.world(c.j[3]!, b);
    const point = b.clone().sub(a).normalize().dot(dir);
    let cost = 4 * Math.max(0, -c1) + 4 * Math.max(0, -c2) + 0.5 * Math.max(0, c1) + hug * Math.max(0, c2) + 110 * (1 - point) + 1.5 * Math.max(0, -clear(fd, pl, c.j[0]!, c.j[1]!, r - 0.004) * 1000);
    cost += 4 * Math.max(0, (reach - b.x * side) * 1000);
    cost += 3 * Math.max(0, (b.y - top) * 1000);
    cost += 0.03 * (Math.abs(c.p[0]!) + Math.abs(c.p[1]! - 10) + Math.abs(c.p[2]! - 8)) + 0.025 * Math.abs(c.p[3]!);
    if (cost < best) { best = cost; pick = c; }
  }
  pose.Thumb = [pick.p[0]!, pick.p[1]!, pick.p[2]!];
  pose.oppose = pick.p[3]!;
  return best;
}

const round = (x: number, k = 1e4) => Math.round(x * k) / k;
function toFit(pl: Placed, p: HandPose): Fit {
  return { w: pl.w.toArray().map((x) => round(x)), f: pl.f.toArray().map((x) => round(x, 1e3)), n: pl.n.toArray().map((x) => round(x, 1e3)), p: [...p.Index, ...p.Middle, ...p.Ring, ...p.Pinky, ...p.Thumb, p.oppose].map((x) => round(x, 1)) };
}
/** Make a placed hand part of the solid (so the other hand closes over it). */
function solidify(fd: Field, pl: Placed, pose: HandPose): void {
  const q = pl.h.joints(pose);
  const ball = (c: THREE.Vector3, r: number) => { for (let x = -r; x <= r; x += CELL) for (let y = -r; y <= r; y += CELL) for (let z = -r; z <= r; z += CELL) if (x * x + y * y + z * z <= r * r) fd.mark(new V(c.x + x, c.y + y, c.z + z)); };
  for (const g of [...FINGERS, 'Thumb']) for (let k = 0; k < 3; k++) for (let i = 0; i <= 8; i++) { const [a, b] = [q[g]![k]!, q[g]![k + 1]!]; ball(pl.world([a[0] + ((b[0] - a[0]) * i) / 8, a[1] + ((b[1] - a[1]) * i) / 8, a[2] + ((b[2] - a[2]) * i) / 8]), pl.h.radius[g]! - 0.002); }
  for (const v of pl.h.palm) fd.mark(pl.world(v));
}

export interface GunShape {
  gun: THREE.Object3D;
  space: THREE.Object3D;
  hold: string;
  fore: THREE.Vector3;
}

/** Height of the web of the thumb on the gun, and where it is in the hand (towards the thumb). */
const WEB_Y = -0.004;
const WEB_T = 0.027;

export function fitGun(s: GunShape): { R: Fit; rest: Fit; L: Fit; lean: number } {
  const fd = new Field(new V(-0.11, -0.2, -0.24), new V(0.11, 0.12, 0.13));
  const near = new Field(fd.min, new V(0.11, 0.12, 0.13)); // the grip alone, without the magazine or ammo box ahead of the fingers
  samplePoints(s.gun, s.space, 0.002, (p) => (fd.mark(p), p.z > -0.062 && near.mark(p)));
  fd.fill();
  near.fill();
  // ---- the grip's lean: the line of its backstrap (a straight stock has none: hold it at a slant).
  const pts: Array<[number, number]> = [];
  for (let y = -0.078; y <= -0.03; y += CELL) {
    let run = 0, rear = NaN;
    for (let z = -0.07; z < 0.07; z += CELL) {
      if (fd.isSolid(tmp.set(0, y, z))) { run += CELL; rear = z; } else if (run > 0.02) break; else run = 0;
    }
    if (run > 0.02 && run < 0.085 && rear < 0.06) pts.push([y, rear]);
  }
  let lean = 0.95;
  if (pts.length >= 9) {
    // Median slope: finger grooves and beavertails don't tip it.
    const sl: number[] = [];
    for (let a = 0; a < pts.length; a++) for (let b = a + 4; b < pts.length; b++) sl.push(-(pts[b]![1] - pts[a]![1]) / (pts[b]![0] - pts[a]![0]));
    sl.sort((a, b) => a - b);
    lean = Math.max(-0.1, Math.min(0.7, sl[sl.length >> 1]!));
  }
  // ---- right hand
  const tilt = lean * 0.4; // the wrist takes up the rest of the grip's rake
  const up = new V(0, 1, -tilt).normalize();
  const fwd = new V(0, 0, -1).addScaledVector(up, up.z).normalize();
  let best = { score: -Infinity, pl: null as Placed | null, pose: flat() };
  // The backstrap runs from the web of the thumb down the heel of the hand: the palm faces left and a little forward,
  // the wrist sits behind the gun, and the fingers come round the front.
  for (const yaw of [0.25, 0.35, 0.45, 0.55])
    for (const along of [0.066, 0.074, 0.082]) {
      const f = fwd.clone().multiplyScalar(Math.cos(yaw)).add(new V(Math.sin(yaw), 0, 0));
      const pl = new Placed(hand('R'), new V(), f, new V().crossVectors(up, f));
      const base = new V(0, WEB_Y, 0).addScaledVector(pl.f, -along).addScaledVector(pl.t, -WEB_T);
      const out = press(near, pl, base, 0.09);
      pl.w.copy(base).addScaledVector(pl.n, -out);
      const pose = flat();
      closeFingers(near, pl, pose, { Index: [20, 46, 24] });
      const q = pl.h.joints(pose);
      let score = -Math.abs(pl.w.x + 0.002) * 1500;
      for (const g of ['Middle', 'Ring', 'Pinky']) for (let j = 0; j < 3; j++) score -= Math.max(0, clear(near, pl, q[g]![j]!, q[g]![j + 1]!, pl.h.radius[g]!)) * 1000;
      if (score > best.score) best = { score, pl, pose };
    }
  const R = best.pl!;
  // Over the left side below the slide or receiver; over the top of a straight stock.
  placeThumb(fd, R, best.pose, new V(-0.12, -0.1, -1).normalize(), -1, 0.012, lean < 0.9 ? 0.002 : Infinity);
  // ---- left hand
  let L!: Placed;
  let lp = flat();
  if (s.hold === 'pistol') {
    solidify(fd, R, best.pose);
    // Wraps the right hand's fingers from the left, heel of the palm in the gap on the grip, thumb forward under the slide.
    L = new Placed(hand('L'), new V(), new V(0.42, -0.58, -0.7), new V(0.84, 0.1, 0.5));
    const base = new V(0, -0.052, -0.028).addScaledVector(L.f, -0.08).addScaledVector(L.t, -0.004);
    const out = press(fd, L, base, 0.12);
    L.w.copy(base).addScaledVector(L.n, -out);
    closeFingers(fd, L, lp);
    placeThumb(fd, L, lp, new V(0.06, 0.02, -1).normalize(), -1, 0.01);
  } else {
    const fo = s.fore;
    const g2 = new Field(new V(-0.12, fo.y - 0.16, fo.z - 0.18), new V(0.12, fo.y + 0.12, fo.z + 0.2));
    // Under a fore-end, a magazine or hand guard close behind doesn't hold the palm off.
    samplePoints(s.gun, s.space, 0.002, (p) => (s.hold === 'vgrip' || p.y > fo.y - 0.022) && g2.mark(p));
    g2.fill();
    // Vertical grip: a fist round it. Fore-end: cradled from below left, fingers up the far side, thumb along the near side.
    const aims: Array<[THREE.Vector3, THREE.Vector3]> =
      s.hold === 'vgrip'
        ? [[new V(0.42, 0.02, -0.9), new V(0.9, 0, 0.42)], [new V(0.3, 0.02, -0.95), new V(0.95, 0, 0.3)], [new V(0.15, 0.02, -0.98), new V(0.98, 0, 0.15)]]
        : [0.1, 0.25, 0.4, 0.55].flatMap((roll) => [0.4, 0.56].map((x): [THREE.Vector3, THREE.Vector3] => [new V(x, 0, -Math.sqrt(1 - x * x)), new V(roll, Math.sqrt(1 - roll * roll), 0.15)]));
    let low = Infinity;
    for (const [f, n] of aims) {
      const pl = new Placed(hand('L'), new V(), f, n);
      const base = fo.clone().addScaledVector(pl.f, -0.086);
      const out = press(g2, pl, base, 0.1);
      pl.w.copy(base).addScaledVector(pl.n, -out);
      const pose = flat();
      closeFingers(g2, pl, pose);
      let cost = placeThumb(g2, pl, pose, new V(0.1, 0.35, -1).normalize(), -1, 0.012, fo.y + 0.024, 5);
      const q = pl.h.joints(pose);
      for (const g of FINGERS) for (let j = 1; j < 3; j++) cost += Math.max(0, clear(g2, pl, q[g]![j]!, q[g]![j + 1]!, pl.h.radius[g]!)) * 500;
      if (cost < low) { low = cost; L = pl; lp = pose; }
    }
  }
  // Off the trigger: the first finger straightens along the frame.
  const [i0, i1, i2] = best.pose.Index;
  const rest: HandPose = { ...best.pose, Index: [Math.max(2, i0 - 6), i1 * 0.4, i2 * 0.4] };
  return { R: toFit(R, best.pose), rest: toFit(R, rest), L: toFit(L, lp), lean: round(lean, 100) };
}
/** Tables depend on the arms model: call after reloading it. */
export function resetFits(): void {
  hands.clear();
  thumbs = {};
}
