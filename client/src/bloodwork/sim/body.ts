/**
 * The body: sixteen rigid parts, their masses, joint ranges and muscle limits, plus a simplified set of
 * internal regions used only for bookkeeping (what a hit affects), never drawn.
 *
 * Conventions: every part's local frame is the character's bind pose in world axes (+X its left, +Y up,
 * +Z forward) with the origin at the joint it hangs from, so "rotation = identity" means the bind pose.
 *
 * Mass fractions: de Leva (1996) segment parameters, rounded, men and women averaged. Joint ranges are
 * ordinary active ranges of motion widened a little for passive end range. They are game tuning values
 * informed by that literature, not a clinical model.
 */
import { Quaternion, Vector3 } from 'three';

export type PartId =
  | 'pelvis' | 'abdomen' | 'chest' | 'head'
  | 'uarmL' | 'farmL' | 'handL' | 'uarmR' | 'farmR' | 'handR'
  | 'thighL' | 'shinL' | 'footL' | 'thighR' | 'shinR' | 'footR';

const D = Math.PI / 180;

/** Joint range: a swing cone about `rest` (parent frame, bone direction) and a twist range, or a hinge. */
export interface Range {
  /** Hinge: flexion only, 0…max, about an axis found from the bind pose; `slack` = side play. */
  hinge?: number;
  cone: number;
  /** Where the cone points, in the parent's frame (defaults to the bind direction). */
  rest?: [number, number, number];
  twist: number;
}
export interface PartDef {
  id: PartId;
  name: string;
  parent: number;
  side: 0 | 1 | -1;
  mass: number;
  /** Largest joint torque the muscles can make (N·m). */
  torque: number;
  range: Range;
  /** Motion-capture joint that drives this part. */
  joint: string;
  /** Friction of the part's surface. */
  friction: number;
}

const limb = (s: 'L' | 'R', base: number): PartDef[] => {
  const k = s === 'L' ? 1 : -1;
  const n = s === 'L' ? 'Left' : 'Right';
  return base === 4 || base === 7
    ? [
        { id: `uarm${s}`, name: `${n} upper arm`, parent: 2, side: k, mass: 0.0263, torque: 75, range: { cone: 105 * D, rest: [0.6 * k, -0.4, 0.7], twist: 80 * D }, joint: `arm${s}`, friction: 0.55 },
        { id: `farm${s}`, name: `${n} forearm`, parent: base, side: k, mass: 0.015, torque: 50, range: { hinge: 145 * D, cone: 0, twist: 85 * D }, joint: `fore${s}`, friction: 0.55 },
        { id: `hand${s}`, name: `${n} hand`, parent: base + 1, side: k, mass: 0.0058, torque: 9, range: { cone: 62 * D, twist: 12 * D }, joint: `hand${s}`, friction: 0.85 },
      ]
    : [
        { id: `thigh${s}`, name: `${n} thigh`, parent: 0, side: k, mass: 0.1447, torque: 260, range: { cone: 74 * D, rest: [0.22 * k, -0.78, 0.6], twist: 38 * D }, joint: `thigh${s}`, friction: 0.6 },
        { id: `shin${s}`, name: `${n} lower leg`, parent: base, side: k, mass: 0.0457, torque: 210, range: { hinge: 148 * D, cone: 0, twist: 8 * D }, joint: `shin${s}`, friction: 0.6 },
        { id: `foot${s}`, name: `${n} foot`, parent: base + 1, side: k, mass: 0.0133, torque: 130, range: { cone: 42 * D, twist: 22 * D }, joint: `foot${s}`, friction: 1.0 },
      ];
};

export const PARTS: readonly PartDef[] = [
  { id: 'pelvis', name: 'Hips', parent: -1, side: 0, mass: 0.118, torque: 0, range: { cone: 0, twist: 0 }, joint: 'hips', friction: 0.6 },
  { id: 'abdomen', name: 'Abdomen', parent: 0, side: 0, mass: 0.155, torque: 220, range: { cone: 27 * D, rest: [0, 1, 0.2], twist: 20 * D }, joint: 'spine', friction: 0.6 },
  { id: 'chest', name: 'Chest', parent: 1, side: 0, mass: 0.158, torque: 210, range: { cone: 19 * D, rest: [0, 1, 0.12], twist: 24 * D }, joint: 'chest', friction: 0.6 },
  { id: 'head', name: 'Head', parent: 2, side: 0, mass: 0.0675, torque: 32, range: { cone: 46 * D, rest: [0, 1, 0.16], twist: 62 * D }, joint: 'head', friction: 0.5 },
  ...limb('L', 4), ...limb('R', 7), ...limb('L', 10), ...limb('R', 13),
];
export const N = PARTS.length;
export const P = Object.fromEntries(PARTS.map((p, i) => [p.id, i])) as Record<PartId, number>;
export const LEGS = [[P.thighL, P.shinL, P.footL], [P.thighR, P.shinR, P.footR]] as const;
export const ARMS = [[P.uarmL, P.farmL, P.handL], [P.uarmR, P.farmR, P.handR]] as const;
export const isLeg = (i: number): boolean => i >= P.thighL;
export const isArm = (i: number): boolean => i >= P.uarmL && i < P.thighL;

/** What tools/bloodwork/build-people.py exports for each person. */
export interface PersonData {
  id: string;
  female: boolean;
  height: number;
  parts: { id: PartId; origin: [number, number, number]; hull: [number, number, number][] }[];
  joints: Record<string, [number, number, number]>;
  parent: Record<string, string | null>;
}

export type Region = 'head' | 'neck' | 'chest' | 'abdomen' | 'hip' | 'arm' | 'hand' | 'leg' | 'foot';
/** One internal volume: a capsule in a part's frame. Only a hit test; it is never shown. */
export interface Volume {
  id: 'skull' | 'spine' | 'ribs' | 'heart' | 'lung' | 'gut' | 'pelvis' | 'longbone' | 'joint' | 'vessel';
  part: number;
  a: Vector3;
  b: Vector3;
  r: number;
}

export class Body {
  readonly mass: number;
  readonly height: number;
  readonly female: boolean;
  /** Joint positions in the bind pose (metres, feet on y = 0). */
  readonly origin: Vector3[];
  /** Offset of each joint from its parent's joint (bind frame). */
  readonly offset: Vector3[];
  /** Bone direction (bind frame) and length to the next joint / the part's tip. */
  readonly dir: Vector3[] = [];
  readonly len: number[] = [];
  /** Hinge axis (bind frame) for elbows and knees: positive rotation flexes. */
  readonly hinge: (Vector3 | null)[] = [];
  /** Hinge angle already present in the bind pose (rad). */
  readonly flex0: number[] = [];
  /** Swing-cone centre in the parent's frame. */
  readonly cone: Vector3[] = [];
  /** Turns the bone from the bind pose to the middle of its cone: twist is counted from there, far from where it would flip. */
  readonly mid: Quaternion[] = [];
  /** Bind pose → the motion library's shared T-pose. */
  readonly align: Quaternion[] = [];
  readonly hull: Float32Array[];
  /** Sole outline in the foot's frame (heel, toe, inner, outer) and height of the ankle above the ground. */
  readonly sole: [Vector3[], Vector3[]];
  readonly ankle: number;
  readonly legLen: number;
  readonly volumes: Volume[] = [];

  constructor(readonly data: PersonData, massKg?: number) {
    this.height = data.height;
    this.female = data.female;
    this.mass = massKg ?? (data.female ? 63 : 79) * (data.height / (data.female ? 1.7 : 1.8)) ** 2;
    const by = new Map(data.parts.map((p) => [p.id, p]));
    this.origin = PARTS.map((p) => new Vector3(...by.get(p.id)!.origin));
    this.hull = PARTS.map((p) => new Float32Array(by.get(p.id)!.hull.flat()));
    this.offset = PARTS.map((p, i) => (p.parent < 0 ? new Vector3() : this.origin[i]!.clone().sub(this.origin[p.parent]!)));
    const child = (i: number): number => PARTS.findIndex((q, k) => q.parent === i && (i !== 0 || k === 1) && (i !== 2 || k === 3));
    PARTS.forEach((p, i) => {
      const c = child(i);
      let d: Vector3;
      if (c >= 0) d = this.origin[c]!.clone().sub(this.origin[i]!);
      else if (p.id === 'head') d = new Vector3(0, 0.24, 0.01);
      else if (p.id.startsWith('hand')) d = this.origin[i]!.clone().sub(this.origin[p.parent]!).setLength(0.17);
      else d = new Vector3(0, -this.origin[i]!.y, 0.16); // foot: ankle → ball
      this.len.push(d.length());
      this.dir.push(d.clone().normalize());
    });
    const X = new Vector3(1, 0, 0);
    PARTS.forEach((p, i) => {
      if (p.range.hinge) {
        if (p.id.startsWith('shin')) this.hinge.push(X.clone().addScaledVector(this.dir[i]!, -X.dot(this.dir[i]!)).normalize());
        // Elbow: the bind pose already has a small bend, whose plane is the joint's own.
        else this.hinge.push(new Vector3().crossVectors(this.dir[p.parent]!, this.dir[i]!).normalize());
      } else this.hinge.push(null);
      const hx = this.hinge[i];
      this.flex0.push(hx ? Math.atan2(new Vector3().crossVectors(this.dir[p.parent]!, this.dir[i]!).dot(hx), this.dir[p.parent]!.dot(this.dir[i]!)) : 0);
      this.cone.push(p.range.rest ? new Vector3(...p.range.rest).normalize() : this.dir[i]!.clone());
      this.mid.push(hx ? new Quaternion() : new Quaternion().setFromUnitVectors(this.dir[i]!, this.cone[i]!));
      const T = p.id.includes('arm') || p.id.startsWith('hand') ? new Vector3(p.side, 0, 0) : p.id.startsWith('thigh') || p.id.startsWith('shin') ? new Vector3(0, -1, 0) : null;
      this.align.push(T ? new Quaternion().setFromUnitVectors(this.dir[i]!, T) : new Quaternion());
    });
    this.ankle = this.origin[P.footL]!.y;
    this.legLen = this.len[P.thighL]! + this.len[P.shinL]!;
    this.sole = [P.footL, P.footR].map((f) => {
      const h = this.hull[f]!;
      let x0 = 9, x1 = -9, z0 = 9, z1 = -9;
      for (let k = 0; k < h.length; k += 3) if (h[k + 1]! < -this.ankle + 0.05) (x0 = Math.min(x0, h[k]!)), (x1 = Math.max(x1, h[k]!)), (z0 = Math.min(z0, h[k + 2]!)), (z1 = Math.max(z1, h[k + 2]!));
      const y = -this.ankle;
      return [new Vector3(x0 + 0.015, y, z0 + 0.02), new Vector3(x1 - 0.015, y, z0 + 0.02), new Vector3(x1 - 0.01, y, z1 - 0.03), new Vector3(x0 + 0.01, y, z1 - 0.03)];
    }) as [Vector3[], Vector3[]];
    this.buildVolumes();
  }

  /**
   * Internal regions, placed by proportion inside each part. Deliberately coarse: enough to tell "through a
   * long bone", "through the chest" and "a graze" apart, so reactions can differ. Not anatomy to learn from.
   */
  private buildVolumes(): void {
    const k = this.height / 1.78;
    const add = (id: Volume['id'], part: number, a: [number, number, number], b: [number, number, number], r: number): void => void this.volumes.push({ id, part, a: new Vector3(...a).multiplyScalar(k), b: new Vector3(...b).multiplyScalar(k), r: r * k });
    add('skull', P.head, [0, 0.15, 0.0], [0, 0.18, 0.02], 0.08);
    add('spine', P.head, [0, 0, -0.02], [0, 0.08, -0.01], 0.022);
    // Big vessels: either side of the neck, and down the middle in front of the spine.
    add('vessel', P.head, [0.03, -0.01, 0.012], [0.032, 0.08, 0.008], 0.011);
    add('vessel', P.head, [-0.03, -0.01, 0.012], [-0.032, 0.08, 0.008], 0.011);
    add('vessel', P.chest, [0.01, 0, -0.03], [0.01, 0.2, -0.03], 0.011);
    add('vessel', P.abdomen, [0.008, 0.02, -0.025], [0.008, 0.16, -0.025], 0.011);
    add('ribs', P.chest, [0, 0.06, 0.0], [0, 0.26, 0.0], 0.115);
    add('heart', P.chest, [0.015, 0.13, 0.045], [0.03, 0.17, 0.04], 0.045);
    add('lung', P.chest, [0.075, 0.1, 0], [0.065, 0.24, -0.01], 0.055);
    add('lung', P.chest, [-0.075, 0.1, 0], [-0.065, 0.24, -0.01], 0.055);
    add('spine', P.chest, [0, 0, -0.06], [0, 0.32, -0.06], 0.022);
    add('gut', P.abdomen, [-0.06, 0.03, 0.03], [0.06, 0.13, 0.03], 0.08);
    add('spine', P.abdomen, [0, 0, -0.055], [0, 0.16, -0.055], 0.024);
    add('pelvis', P.pelvis, [-0.09, 0.03, -0.01], [0.09, 0.03, -0.01], 0.07);
    for (const list of [...ARMS, ...LEGS])
      list.forEach((i, n) => {
        const L = this.len[i]!, d = this.dir[i]!;
        const at = (t: number): Vector3 => d.clone().multiplyScalar(L * t);
        const big = isLeg(i);
        if (n < 2) this.volumes.push({ id: 'longbone', part: i, a: at(0.1), b: at(0.9), r: (big ? 0.016 : 0.011) * k });
        if (n < 2) this.volumes.push({ id: 'vessel', part: i, a: at(0.05).add(new Vector3(-PARTS[i]!.side * 0.022, 0, 0)), b: at(0.9), r: (big ? 0.011 : 0.008) * k });
        this.volumes.push({ id: 'joint', part: i, a: at(0), b: at(0.02), r: (n === 2 ? 0.026 : big ? 0.042 : 0.03) * k });
      });
  }
}

export function regionOf(part: number, local: Vector3, body: Body): Region {
  const id = PARTS[part]!.id;
  if (id === 'head') return local.y < 0.07 * (body.height / 1.78) ? 'neck' : 'head';
  if (id === 'chest' || id === 'abdomen') return id;
  if (id === 'pelvis') return 'hip';
  if (id.startsWith('hand')) return 'hand';
  if (id.startsWith('foot')) return 'foot';
  return isLeg(part) ? 'leg' : 'arm';
}
