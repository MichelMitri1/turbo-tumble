/**
 * Hands and feet: the small joints the 14-part ragdoll doesn't have. Every finger has three joints,
 * each wrist bends and turns, each foot's toes flex at the ball. They aren't physics bodies — they're
 * a skinning layer riding on the forearm / foot bodies, driven by what the person is doing (relaxed
 * curl, fist, grip, palm flat on the floor, pressing a wound) plus the body's own dynamics: a limp hand
 * flops under gravity and swings when the arm moves, frightened or bleeding hands tremble, toes bend
 * flat when the heel lifts or the foot is tucked under a kneel.
 *
 * Everything is set up in the template's rest space (where the skin's vertices live): each joint is a
 * pivot plus hinge axes; a bone's skinning matrix is part matrix × part bind⁻¹ × (pivot rotations down
 * the chain).
 */
import * as THREE from 'three';
import { PARTS, type BodyPlan } from './anatomy';

export const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const;
const I = Object.fromEntries(PARTS.map((p, i) => [p.id, i])) as Record<string, number>;

export interface DetailJoint {
  name: string;
  /** Ragdoll part it rides on. */
  part: number;
  /** Parent detail joint (−1: the part itself). */
  parent: number;
  pivot: THREE.Vector3;
}

interface HandGeo {
  side: 1 | -1;
  wrist: number;
  /** Detail joints per finger (base → tip). */
  fingers: number[][];
  /** Curl axis per finger joint (rest space). */
  curlAx: THREE.Vector3[][];
  /** Spread axis per finger (about the base joint). */
  spreadAx: THREE.Vector3[];
  /** Wrist axes: flexion (towards the palm), deviation (thumb-wards). */
  flexAx: THREE.Vector3;
  devAx: THREE.Vector3;
  /** Hand pointing direction and palm normal (rest). */
  fwd: THREE.Vector3;
  palm: THREE.Vector3;
}
interface ToeGeo {
  side: 1 | -1;
  joint: number;
  part: number;
  axis: THREE.Vector3;
  /** Toes' pointing direction (rest). */
  fwd: THREE.Vector3;
}

export interface DetailRig {
  joints: DetailJoint[];
  /** Velora bone name (three-sanitised) → detail joint. */
  boneOf: Map<string, number>;
  /** Detail joint of each foot's toes (vertices weighted by the MakeHuman ball weight). */
  toeOf: Map<number, number>;
  hands: HandGeo[];
  toes: ToeGeo[];
  /** Rest origin of each ragdoll part (its body frame's origin in rest space). */
  origins: THREE.Vector3[];
}

/**
 * The rig of a MakeHuman template: pivots from the finger bones (rest pose), toe pivot from where the
 * ball weight changes over (vertices half on the toes).
 */
export function buildDetailRig(plan: BodyPlan, pos: Float32Array, toe: Float32Array, main: Uint8Array): DetailRig {
  const scene = plan.template.scene;
  scene.updateMatrixWorld(true);
  const bones = new Map<string, THREE.Object3D>();
  scene.traverse((n) => {
    if ((n as THREE.Bone).isBone && !bones.has(n.name)) bones.set(n.name, n);
  });
  const wp = (n: string): THREE.Vector3 | null => {
    const b = bones.get(n);
    return b ? new THREE.Vector3().setFromMatrixPosition(b.matrixWorld) : null;
  };
  const joints: DetailJoint[] = [];
  const boneOf = new Map<string, number>();
  const hands: HandGeo[] = [];
  for (const side of [1, -1] as const) {
    const S = side === 1 ? 'L' : 'R';
    const farm = I[side === 1 ? 'farmL' : 'farmR']!;
    const W = wp(`Wrist${S}`);
    const M1 = wp(`Middle1${S}`),
      I1 = wp(`Index1${S}`),
      P1 = wp(`Pinky1${S}`);
    if (!W || !M1 || !I1 || !P1) continue;
    const wrist = joints.push({ name: `Wrist${S}`, part: farm, parent: -1, pivot: W }) - 1;
    boneOf.set(`Wrist${S}`, wrist);
    const fwd = M1.clone().sub(W).normalize();
    const across = I1.clone().sub(P1).normalize();
    // Palm normal (the side the fingers curl to): for the left hand hanging with the thumb forward it
    // faces the body.
    const palm = new THREE.Vector3().crossVectors(fwd, across).multiplyScalar(side).normalize();
    const fingers: number[][] = [];
    const curlAx: THREE.Vector3[][] = [];
    const spreadAx: THREE.Vector3[] = [];
    for (const f of FINGERS) {
      const ids: number[] = [];
      const pts: THREE.Vector3[] = [];
      for (let k = 1; k <= 4; k++) {
        const p = wp(`${f}${k}${S}`);
        if (!p) break;
        pts.push(p);
        if (k <= 3) {
          const id = joints.push({ name: `${f}${k}${S}`, part: farm, parent: ids.length ? ids[ids.length - 1]! : wrist, pivot: p }) - 1;
          boneOf.set(`${f}${k}${S}`, id);
          ids.push(id);
        }
      }
      fingers.push(ids);
      // Curl: each segment turns towards the palm (the thumb across it, towards the little finger).
      const toward = f === 'Thumb' ? palm.clone().multiplyScalar(0.75).addScaledVector(across, -0.65).normalize() : palm;
      const ax: THREE.Vector3[] = [];
      for (let k = 0; k < ids.length; k++) {
        const a = pts[k]!,
          b = pts[k + 1] ?? pts[k]!.clone().add(pts[k]!.clone().sub(pts[k - 1] ?? W));
        const dir = b.clone().sub(a).normalize();
        ax.push(new THREE.Vector3().crossVectors(dir, toward).normalize());
      }
      curlAx.push(ax);
      const d0 = (pts[1] ?? pts[0]!).clone().sub(pts[0]!).normalize();
      spreadAx.push(new THREE.Vector3().crossVectors(d0, across).normalize());
    }
    hands.push({
      side,
      wrist,
      fingers,
      curlAx,
      spreadAx,
      fwd,
      palm,
      flexAx: new THREE.Vector3().crossVectors(fwd, palm).normalize(),
      devAx: palm.clone(),
    });
  }
  // Toes: pivot = the vertices half on the toes (the ball of the foot), pointing at the full-toe ones.
  const toes: ToeGeo[] = [];
  const toeOf = new Map<number, number>();
  for (const side of [1, -1] as const) {
    const foot = I[side === 1 ? 'footL' : 'footR']!;
    const piv = new THREE.Vector3(),
      tip = new THREE.Vector3();
    let np = 0,
      nt = 0;
    for (let v = 0; v < main.length; v++) {
      if (main[v] !== foot) continue;
      const t = toe[v]!;
      if (t > 0.35 && t < 0.65) (piv.x += pos[v * 3]!), (piv.y += pos[v * 3 + 1]!), (piv.z += pos[v * 3 + 2]!), np++;
      else if (t > 0.95) (tip.x += pos[v * 3]!), (tip.y += pos[v * 3 + 1]!), (tip.z += pos[v * 3 + 2]!), nt++;
    }
    if (np < 3 || nt < 3) continue;
    piv.divideScalar(np);
    tip.divideScalar(nt);
    const fwd = tip.clone().sub(piv).setY(0).normalize();
    const j = joints.push({ name: `Toes${side === 1 ? 'L' : 'R'}`, part: foot, parent: -1, pivot: piv }) - 1;
    toeOf.set(foot, j);
    // Positive angle lifts the toes.
    toes.push({ side, joint: j, part: foot, fwd, axis: new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize() });
  }
  return { joints, boneOf, toeOf, hands, toes, origins: plan.fits.map((f) => f.origin.clone()) };
}

/** What a hand is doing — targets; the rig springs towards them. */
export interface HandPose {
  /** 0 open … 1 fist. */
  curl: number;
  /** Thumb curl / opposition 0…1. */
  thumb: number;
  /** Fingers spread 0…1. */
  spread: number;
  /** Wrist flexion (rad, + towards the palm) and deviation (+ thumb-wards). */
  flex: number;
  dev: number;
  /** 0 held … 1 limp (hangs under gravity, flops). */
  limp: number;
  /** Trembling 0…1 (fear, blood loss, cold). */
  tremor: number;
}
export const RELAXED: HandPose = { curl: 0.38, thumb: 0.3, spread: 0.1, flex: 0.12, dev: 0, limp: 0, tremor: 0 };

/** Per-body state of the detail joints. */
export class DetailState {
  readonly pose: HandPose[] = [{ ...RELAXED }, { ...RELAXED }];
  /** Smoothed values: curl, thumb, spread, flex, dev (+ velocities). */
  private cur = [new Float32Array(5), new Float32Array(5)];
  private vel = [new Float32Array(5), new Float32Array(5)];
  /** Gravity droop of each wrist (flex, dev) — an underdamped spring, so a limp hand swings. */
  private droop = [new Float32Array(2), new Float32Array(2)];
  private droopV = [new Float32Array(2), new Float32Array(2)];
  private toe = new Float32Array(2);
  private toeV = new Float32Array(2);
  private t = Math.random() * 100;
  private readonly seed = Math.random() * 10;
  /** Local transform of each detail joint (rest space, pivot rotation), recomputed every frame. */
  readonly local: THREE.Matrix4[];
  readonly chain: THREE.Matrix4[];

  constructor(readonly rig: DetailRig) {
    this.local = rig.joints.map(() => new THREE.Matrix4());
    this.chain = rig.joints.map(() => new THREE.Matrix4());
    for (let s = 0; s < 2; s++) this.cur[s]!.set([RELAXED.curl, RELAXED.thumb, RELAXED.spread, RELAXED.flex, RELAXED.dev]);
  }

  /** Advance (dt) given each part's world rotation and position, and the floor height. */
  update(dt: number, partQ: (i: number) => THREE.Quaternion, partP: (i: number) => THREE.Vector3, ground: number): void {
    dt = Math.min(dt, 0.05);
    this.t += dt;
    const rig = this.rig;
    for (const m of this.local) m.identity();
    rig.hands.forEach((h, s) => {
      const P = this.pose[h.side === 1 ? 0 : 1]!;
      const c = this.cur[s]!,
        v = this.vel[s]!;
      const tgt = [P.curl, P.thumb, P.spread, P.flex, P.dev];
      // Muscles: quick (a hand closes in a tenth of a second); limp hands barely hold anything.
      for (let k = 0; k < 5; k++) {
        const hl = 0.06 + 0.25 * P.limp;
        const y = (4 * Math.LN2) / hl / 2;
        const j0 = c[k]! - tgt[k]!,
          j1 = v[k]! + j0 * y,
          e = Math.exp(-y * dt);
        c[k] = e * (j0 + j1 * dt) + tgt[k]!;
        v[k] = e * (v[k]! - j1 * y * dt);
      }
      // Gravity in the hand's rest frame (the forearm's body frame is its rest frame).
      const qf = partQ(I[h.side === 1 ? 'farmL' : 'farmR']!);
      const g = _g.set(0, -1, 0).applyQuaternion(_qi.copy(qf).invert());
      // Angle that would hang the hand straight down, about each wrist axis (limited by the joint).
      const fl = Math.atan2(_c.crossVectors(h.fwd, g).dot(h.flexAx), h.fwd.dot(g));
      const dv = Math.atan2(_c.crossVectors(h.fwd, g).dot(h.devAx), h.fwd.dot(g));
      const lim = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
      const dT = [lim(fl, -0.9, 1.25) * P.limp, lim(dv, -0.35, 0.45) * P.limp];
      const dr = this.droop[s]!,
        dvv = this.droopV[s]!;
      for (let k = 0; k < 2; k++) {
        // Underdamped: k 70, c 7 (a floppy hand overshoots a little and settles).
        const a = 70 * (dT[k]! - dr[k]!) - 7 * dvv[k]!;
        dvv[k] = dvv[k]! + a * dt;
        dr[k] = dr[k]! + dvv[k]! * dt;
      }
      const tr = P.tremor;
      const n = (f: number, ph: number): number => tr * (Math.sin(this.t * f + ph + this.seed) * 0.6 + Math.sin(this.t * f * 1.73 + ph * 2.1) * 0.4);
      const flex = c[3]! * (1 - P.limp) + dr[0]! + n(9.5, s) * 0.06;
      const dev = c[4]! * (1 - P.limp) + dr[1]! + n(8.1, s + 3) * 0.03;
      setPivot(this.local[h.wrist]!, rig.joints[h.wrist]!.pivot, _q1.setFromAxisAngle(h.flexAx, flex).multiply(_q2.setFromAxisAngle(h.devAx, dev)));
      // Limp fingers fall towards the palm or away from it with gravity.
      const gPalm = g.dot(h.palm);
      const limpCurl = 0.42 + 0.22 * gPalm;
      h.fingers.forEach((ids, f) => {
        const thumb = f === 0;
        // Natural cascade: the little finger curls most.
        const base = thumb ? c[1]! : c[0]! * (0.88 + 0.08 * f) + 0.03 * (f - 1);
        const curl = base * (1 - P.limp) + limpCurl * P.limp + n(10 + f, f) * 0.05;
        const maxA = thumb ? [0.55, 0.6, 0.75] : [1.45, 1.7, 1.15];
        const spread = (thumb ? 0.5 : [0, 0.16, 0, -0.1, -0.22][f]!) * (c[2]! - 0.1) * (1 - P.limp);
        ids.forEach((id, k) => {
          // The first joint takes the curl last (fingers close tip-first in a relaxed hand).
          const a = Math.max(-0.25, curl) * maxA[k]! * (k === 0 ? 0.85 : 1);
          _q1.setFromAxisAngle(h.curlAx[f]![k]!, a);
          if (k === 0) _q1.multiply(_q2.setFromAxisAngle(h.spreadAx[f]!, spread));
          setPivot(this.local[id]!, rig.joints[id]!.pivot, _q1);
        });
      });
    });
    // Toes: bent up to stay flat when the toes are on the floor and the heel isn't (walking push-off,
    // kneeling, tiptoe); curled a touch when the foot's in the air.
    rig.toes.forEach((t, s) => {
      const q = partQ(t.part);
      const piv = _c.copy(rig.joints[t.joint]!.pivot);
      const pW = partP(t.part);
      // (Pivot height ≈ part position + rotated offset from the part's rest origin.)
      const off = piv.sub(rig.origins[t.part]!).applyQuaternion(q);
      const h = pW.y + off.y - ground;
      const fw = _g.copy(t.fwd).applyQuaternion(q);
      const pitch = Math.asin(Math.max(-1, Math.min(1, fw.y)));
      const onFloor = 1 - Math.max(0, Math.min(1, (h - 0.035) / 0.05));
      const target = onFloor * Math.max(0, Math.min(1.25, -pitch)) - (1 - onFloor) * 0.12;
      const a = 220 * (target - this.toe[s]!) - 26 * this.toeV[s]!;
      this.toeV[s] = this.toeV[s]! + a * dt;
      this.toe[s] = this.toe[s]! + this.toeV[s]! * dt;
      setPivot(this.local[t.joint]!, rig.joints[t.joint]!.pivot, _q1.setFromAxisAngle(t.axis, this.toe[s]!));
    });
    // Chain: parents first (the joints were created in that order).
    rig.joints.forEach((j, k) => {
      if (j.parent >= 0) this.chain[k]!.multiplyMatrices(this.chain[j.parent]!, this.local[k]!);
      else this.chain[k]!.copy(this.local[k]!);
    });
  }
}

function setPivot(m: THREE.Matrix4, c: THREE.Vector3, q: THREE.Quaternion): void {
  // T(c) · R · T(−c)
  m.makeRotationFromQuaternion(q);
  const e = m.elements;
  const rx = e[0]! * c.x + e[4]! * c.y + e[8]! * c.z,
    ry = e[1]! * c.x + e[5]! * c.y + e[9]! * c.z,
    rz = e[2]! * c.x + e[6]! * c.y + e[10]! * c.z;
  e[12] = c.x - rx;
  e[13] = c.y - ry;
  e[14] = c.z - rz;
}

const _g = new THREE.Vector3(),
  _c = new THREE.Vector3(),
  _qi = new THREE.Quaternion(),
  _q1 = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion();
