import * as THREE from 'three';
import GRIPS from './grips.json';

/**
 * Two-bone arm IK and hand poses for the Zero Hour rig (first-person arms and third-person soldiers share it).
 * All positions and directions are in the rig root's space, metres. A hand is aimed with three directions:
 * `fingers` (wrist → knuckles), `palm` (out of the palm) and the point it holds.
 */
const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'] as const;
export type Side = 'R' | 'L';
/** Degrees of flexion per finger [knuckle, middle, tip], then the thumb [base swing in, middle, tip]. */
export interface HandPose {
  Index: [number, number, number];
  Middle: [number, number, number];
  Ring: [number, number, number];
  Pinky: [number, number, number];
  Thumb: [number, number, number];
  /** Thumb brought round in front of the palm (deg). */
  oppose: number;
}
/** What a hand holds: where (in the hand: along the fingers, out of the palm, towards the thumb) touches the target point. */
export interface HandTarget {
  at: THREE.Vector3;
  fingers: THREE.Vector3;
  palm: THREE.Vector3;
  grip: readonly [number, number, number];
}

/** A hand fitted to one weapon (grips.json, made by tools/zh-grips.mjs): wrist position and directions in gun space, and finger flexions. */
export interface Fit {
  w: number[];
  f: number[];
  n: number[];
  p: number[];
}
/** Both hands on a weapon; `rest` is the right hand with the finger off the trigger. */
export interface GunFit {
  R: Fit;
  L: Fit;
  rest: Fit;
}
const FITS = GRIPS as Record<string, GunFit>;
/** The fitted hold for a weapon model (`vgrip`: with a vertical grip attached). */
export const gunFit = (model: string, vgrip = false): GunFit | null => (vgrip && FITS[`${model}+grip`]) || FITS[model] || null;
const poses = new WeakMap<Fit, HandPose>();
export function fitPose(x: Fit): HandPose {
  let h = poses.get(x);
  if (!h) {
    const k = (i: number): [number, number, number] => [x.p[i]!, x.p[i + 1]!, x.p[i + 2]!];
    poses.set(x, (h = { Index: k(0), Middle: k(3), Ring: k(6), Pinky: k(9), Thumb: k(12), oppose: x.p[15]! }));
  }
  return h;
}

export const POSES: Record<'pistol' | 'trigger' | 'under' | 'vgrip' | 'support' | 'mag' | 'pinch' | 'open' | 'fist', HandPose> = {
  pistol: { Index: [8, 14, 8], Middle: [58, 78, 34], Ring: [62, 80, 36], Pinky: [66, 78, 36], Thumb: [24, 40, 34], oppose: 40 },
  trigger: { Index: [26, 46, 22], Middle: [58, 78, 34], Ring: [62, 80, 36], Pinky: [66, 78, 36], Thumb: [24, 40, 34], oppose: 40 },
  under: { Index: [30, 52, 26], Middle: [36, 54, 28], Ring: [40, 56, 28], Pinky: [44, 56, 28], Thumb: [16, 16, 14], oppose: 46 },
  vgrip: { Index: [54, 74, 34], Middle: [58, 78, 34], Ring: [60, 78, 36], Pinky: [62, 76, 36], Thumb: [14, 30, 22], oppose: 38 },
  support: { Index: [46, 58, 28], Middle: [50, 60, 28], Ring: [52, 60, 28], Pinky: [54, 58, 28], Thumb: [4, 10, 8], oppose: 14 },
  mag: { Index: [34, 50, 24], Middle: [38, 54, 26], Ring: [42, 54, 26], Pinky: [46, 54, 26], Thumb: [8, 18, 12], oppose: 26 },
  pinch: { Index: [50, 52, 24], Middle: [50, 58, 26], Ring: [60, 70, 30], Pinky: [64, 72, 32], Thumb: [10, 14, 10], oppose: 30 },
  open: { Index: [10, 16, 10], Middle: [12, 18, 10], Ring: [14, 20, 12], Pinky: [16, 22, 12], Thumb: [4, 8, 6], oppose: 6 },
  fist: { Index: [70, 88, 44], Middle: [72, 88, 44], Ring: [74, 88, 44], Pinky: [76, 86, 44], Thumb: [22, 38, 26], oppose: 44 },
};

/** One finger joint: local rotation = pre · turn(axis, flexion) · post. Zero flexion is a straight finger lying in the palm's plane. */
interface Joint {
  bone: THREE.Bone;
  pre: THREE.Quaternion;
  post: THREE.Quaternion;
  axis: THREE.Vector3;
}
/** Fingers of a closed hand lie almost side by side (degrees towards the thumb). */
const SPLAY: Record<string, number> = { Index: 5, Middle: 0, Ring: -3, Pinky: -7 };
/** A relaxed thumb's two bones (along the fingers, out of the palm, towards the thumb side). */
const THUMB = [[12, 24, 22], [29, 20, 22]] as const;
interface ArmData {
  upper: THREE.Bone;
  lower: THREE.Bone;
  wrist: THREE.Bone;
  parent: THREE.Object3D;
  /** Rest orientations in root space. */
  qu: THREE.Quaternion;
  ql: THREE.Quaternion;
  qw: THREE.Quaternion;
  du: THREE.Vector3;
  dl: THREE.Vector3;
  a: number;
  b: number;
  upperPos: THREE.Vector3;
  /** Rest hand frame (columns fingers, palm, thumb side), transposed: rest → hand axes. */
  inv: THREE.Matrix4;
  joints: Map<string, Joint>;
  /** Swings the whole thumb round in front of the palm. */
  opposeAxis: THREE.Vector3;
  frame: { o: THREE.Vector3; f: THREE.Vector3; n: THREE.Vector3; t: THREE.Vector3 };
  sign: number;
}

const m1 = new THREE.Matrix4();
const m2 = new THREE.Matrix4();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const q3 = new THREE.Quaternion();
const qp = new THREE.Quaternion();
const vs = new THREE.Vector3();
const vw = new THREE.Vector3();
const ve = new THREE.Vector3();
const vd = new THREE.Vector3();
const vh = new THREE.Vector3();
const vf = new THREE.Vector3();
const vn = new THREE.Vector3();
const vt = new THREE.Vector3();
const vx = new THREE.Vector3();
const RAD = Math.PI / 180;

export class ArmRig {
  private readonly arms: Record<Side, ArmData>;
  private readonly inv = new THREE.Matrix4();

  /** `root` must be in its bind pose. `bones` by sanitized name (dots removed). */
  constructor(private readonly root: THREE.Object3D, bones: Record<string, THREE.Bone>) {
    root.updateMatrixWorld(true);
    this.inv.copy(root.matrixWorld).invert();
    this.arms = { R: this.read(bones, 'R'), L: this.read(bones, 'L') };
  }

  private rest(o: THREE.Object3D): [THREE.Vector3, THREE.Quaternion] {
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    m1.multiplyMatrices(this.inv, o.matrixWorld).decompose(p, q, vx);
    return [p, q];
  }

  private read(bones: Record<string, THREE.Bone>, s: Side): ArmData {
    const b = (n: string) => bones[n + s]!;
    const upper = b('UpperArm');
    const lower = b('LowerArm');
    const wrist = b('Wrist');
    const [pu, qu] = this.rest(upper);
    const [pl, ql] = this.rest(lower);
    const [pw, qw] = this.rest(wrist);
    const [pm] = this.rest(b('Middle1'));
    // Bind pose is a T-pose: palms down, thumbs forward (the way the rig faces).
    const f = pm.clone().sub(pw).normalize();
    const n = new THREE.Vector3(0, -1, 0).addScaledVector(f, f.y).normalize();
    const sign = s === 'R' ? 1 : -1;
    const t = new THREE.Vector3().crossVectors(f, n).multiplyScalar(sign);
    const joints = new Map<string, Joint>();
    // Every rig bends its fingers and thumbs its own way at rest (often differently left and right), so each segment is
    // first turned to a standard direction: a pose then looks the same on any body. A last joint without an end bone
    // turns with the one before it.
    const chain = (g: string, axis: THREE.Vector3, dir: (i: number) => THREE.Vector3) => {
      const [, qParent] = this.rest(b(`${g}1`).parent!);
      const pre = qParent.invert();
      const turn = new THREE.Quaternion();
      for (let i = 1; i <= 3; i++) {
        const bone = b(`${g}${i}`);
        const [p0, q0] = this.rest(bone);
        if (bones[`${g}${i + 1}${s}`]) turn.setFromUnitVectors(this.rest(b(`${g}${i + 1}`))[0].sub(p0).normalize(), dir(i));
        const post = q0.clone().premultiply(turn);
        joints.set(`${g}${i}`, { bone, pre: pre.clone(), post, axis });
        pre.copy(post).invert();
      }
    };
    const hand = (x: readonly [number, number, number]) => f.clone().multiplyScalar(x[0]).addScaledVector(n, x[1]).addScaledVector(t, x[2]).normalize();
    for (const g of FINGERS) {
      const a = SPLAY[g]! * RAD;
      const d = hand([Math.cos(a), 0, Math.sin(a)]);
      chain(g, d.clone().cross(n).normalize(), () => d);
    }
    // The thumb closes across the palm: towards the little finger, a little out of the palm.
    chain('Thumb', hand(THUMB[1]).cross(hand([0, 0.55, -1])).normalize(), (i) => hand(THUMB[i - 1] ?? THUMB[1]));
    const opposeAxis = t.clone().cross(n).normalize();
    m1.makeBasis(f, n, t.clone().multiplyScalar(sign));
    return { upper, lower, wrist, parent: upper.parent!, qu, ql, qw, du: pl.clone().sub(pu).normalize(), dl: pw.clone().sub(pl).normalize(), a: pl.distanceTo(pu), b: pw.distanceTo(pl), upperPos: upper.position.clone(), inv: m1.clone().transpose(), joints, opposeAxis, frame: { o: pw.clone(), f, n, t }, sign };
  }

  /** Finger flexion, blended from pose `a` to `b` by `k`. */
  pose(side: Side, a: HandPose, b: HandPose = a, k = 0): void {
    const d = this.arms[side];
    const mix = (x: number, y: number) => (x + (y - x) * k) * RAD;
    for (const g of FINGERS)
      for (let i = 0; i < 3; i++) {
        const j = d.joints.get(`${g}${i + 1}`)!;
        j.bone.quaternion.copy(j.pre).multiply(q1.setFromAxisAngle(j.axis, mix(a[g][i]!, b[g][i]!))).multiply(j.post);
      }
    for (let i = 0; i < 3; i++) {
      const j = d.joints.get(`Thumb${i + 1}`)!;
      j.bone.quaternion.copy(j.pre);
      if (i === 0) j.bone.quaternion.multiply(q2.setFromAxisAngle(d.opposeAxis, mix(a.oppose, b.oppose)));
      j.bone.quaternion.multiply(q1.setFromAxisAngle(j.axis, mix(a.Thumb[i]!, b.Thumb[i]!))).multiply(j.post);
    }
  }

  /** The hand's own frame in the bind pose (wrist, fingers, out of the palm, towards the thumb): for fitting grips (graspfit.ts). */
  frame(side: Side): ArmData['frame'] {
    return this.arms[side].frame;
  }

  /**
   * Put a hand on its target. `pole` = the way the elbow points. `free`: the shoulder may move to reach
   * (first person, where it's off screen); otherwise the arm stretches out towards the target.
   * `parentQ` / `shoulder` default to where the animated skeleton has them (matrices must be current).
   */
  solve(side: Side, target: HandTarget, pole: THREE.Vector3, shoulder?: THREE.Vector3): void {
    const d = this.arms[side];
    // Hand frame.
    vf.copy(target.fingers).normalize();
    vn.copy(target.palm).addScaledVector(vf, -target.palm.dot(vf)).normalize();
    vt.crossVectors(vf, vn).multiplyScalar(d.sign);
    vw.copy(target.at).addScaledVector(vf, -target.grip[0]).addScaledVector(vn, -target.grip[1]).addScaledVector(vt, -target.grip[2]);
    m2.makeBasis(vf, vn, vt.multiplyScalar(d.sign)).multiply(d.inv);
    const rh = q3.setFromRotationMatrix(m2);
    // Shoulder.
    m1.copy(this.root.matrixWorld).invert().multiply(d.parent.matrixWorld);
    m1.decompose(ve, qp, vx);
    if (shoulder) {
      vs.copy(shoulder);
      const far = vd.copy(vw).sub(vs).length() - (d.a + d.b) * 0.985;
      if (far > 0) vs.addScaledVector(vd.normalize(), far);
      d.upper.position.copy(vs).applyMatrix4(m1.invert());
    } else vs.copy(d.upper.position).applyMatrix4(m1);
    vd.copy(vw).sub(vs);
    const dist = Math.min(vd.length(), (d.a + d.b) * 0.998);
    vd.normalize();
    // Elbow: law of cosines, out along the pole.
    const x = (d.a * d.a - d.b * d.b + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, d.a * d.a - x * x));
    vh.copy(pole).addScaledVector(vd, -pole.dot(vd)).normalize();
    ve.copy(vs).addScaledVector(vd, x).addScaledVector(vh, h);
    // Forearm: carries the hand's twist (as a real radius and ulna do). Upper arm: swings from rest and takes up half
    // of that twist, so the sleeve doesn't wring at the elbow.
    vh.copy(ve).sub(vs).normalize();
    q1.setFromUnitVectors(d.du, vh);
    vx.copy(d.du).applyQuaternion(rh);
    q2.setFromUnitVectors(vx, vh).multiply(rh);
    q1.slerp(q2, 0.5).multiply(d.qu);
    d.upper.quaternion.copy(qp.invert()).multiply(q1);
    qp.copy(q1).invert();
    vh.copy(vw).sub(ve).normalize();
    vx.copy(d.dl).applyQuaternion(rh);
    q1.setFromUnitVectors(vx, vh).multiply(rh).multiply(d.ql);
    d.lower.quaternion.copy(qp).multiply(q1);
    d.wrist.quaternion.copy(q1.invert()).multiply(q2.copy(rh).multiply(d.qw));
  }
}

/** Where each hold touches the hand: along the fingers from the wrist, out of the palm, towards the thumb. */
export const GRIP = {
  /** Web of the thumb on the top of a pistol grip's backstrap. */
  web: [0.083, 0.02, 0.036],
  /** Middle of the palm. */
  palm: [0.092, 0.03, 0.004],
  /** Between the thumb and the fingertips. */
  tips: [0.135, 0.05, 0.03],
} as const;
