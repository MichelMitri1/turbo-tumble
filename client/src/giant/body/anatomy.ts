/**
 * Body plan: the 14 rigid parts of a subject, how each is fitted to the character mesh, and the
 * internal structures (bones, organs, vessels, nerves) inside each part.
 *
 * Every rigid body uses the *bind-pose world frame* as its local frame (+X = subject's left,
 * +Y = up, +Z = forward), with its origin at the joint it hangs from. Structures are placed in
 * that frame from simple anatomical coordinates, so they line up with the fitted shape.
 */
import * as THREE from 'three';
import { bonesOf, skinnedMeshes, PROXY_MATS, type Template } from './assets';

export type PartId =
  | 'pelvis'
  | 'abdomen'
  | 'chest'
  | 'head'
  | 'uarmL'
  | 'farmL'
  | 'uarmR'
  | 'farmR'
  | 'thighL'
  | 'shinL'
  | 'footL'
  | 'thighR'
  | 'shinR'
  | 'footR';

export type Limit =
  | { kind: 'ball'; cone: number; center?: [number, number, number]; twist: number }
  | { kind: 'hinge'; flex: [number, number, number]; max: number };

export interface PartDef {
  id: PartId;
  name: string;
  bones: string[];
  /** Bone whose origin sets the far end of the part's long axis (first one that exists). */
  tip: string[];
  parent: PartId | null;
  mass: number;
  shape: 'box' | 'capsule';
  side: 0 | 1 | -1;
  limit?: Limit;
}

const D = Math.PI / 180;

export const PARTS: PartDef[] = [
  { id: 'pelvis', name: 'Pelvis', bones: ['Hips'], tip: ['Abdomen'], parent: null, mass: 0.142, shape: 'box', side: 0 },
  { id: 'abdomen', name: 'Abdomen', bones: ['Abdomen'], tip: ['Torso'], parent: 'pelvis', mass: 0.139, shape: 'box', side: 0, limit: { kind: 'ball', cone: 32 * D, twist: 25 * D } },
  { id: 'chest', name: 'Chest', bones: ['Torso', 'Chest'], tip: ['Neck'], parent: 'abdomen', mass: 0.216, shape: 'box', side: 0, limit: { kind: 'ball', cone: 28 * D, twist: 25 * D } },
  { id: 'head', name: 'Head & neck', bones: ['Neck', 'Head'], tip: ['Head_end', 'Head'], parent: 'chest', mass: 0.081, shape: 'capsule', side: 0, limit: { kind: 'ball', cone: 55 * D, center: [0, 1, 0.15], twist: 70 * D } },
  { id: 'uarmL', name: 'Left upper arm', bones: ['UpperArmL'], tip: ['LowerArmL'], parent: 'chest', mass: 0.028, shape: 'capsule', side: 1, limit: { kind: 'ball', cone: 100 * D, center: [0.55, -0.45, 0.7], twist: 70 * D } },
  { id: 'farmL', name: 'Left forearm & hand', bones: ['LowerArmL'], tip: ['Index1L', 'WristL'], parent: 'uarmL', mass: 0.022, shape: 'capsule', side: 1, limit: { kind: 'hinge', flex: [0, 0.35, 1], max: 145 * D } },
  { id: 'uarmR', name: 'Right upper arm', bones: ['UpperArmR'], tip: ['LowerArmR'], parent: 'chest', mass: 0.028, shape: 'capsule', side: -1, limit: { kind: 'ball', cone: 100 * D, center: [-0.55, -0.45, 0.7], twist: 70 * D } },
  { id: 'farmR', name: 'Right forearm & hand', bones: ['LowerArmR'], tip: ['Index1R', 'WristR'], parent: 'uarmR', mass: 0.022, shape: 'capsule', side: -1, limit: { kind: 'hinge', flex: [0, 0.35, 1], max: 145 * D } },
  { id: 'thighL', name: 'Left thigh', bones: ['UpperLegL'], tip: ['LowerLegL'], parent: 'pelvis', mass: 0.1, shape: 'capsule', side: 1, limit: { kind: 'ball', cone: 72 * D, center: [0.25, -0.75, 0.6], twist: 35 * D } },
  { id: 'shinL', name: 'Left lower leg', bones: ['LowerLegL'], tip: ['FootL'], parent: 'thighL', mass: 0.0465, shape: 'capsule', side: 1, limit: { kind: 'hinge', flex: [0, 0, -1], max: 150 * D } },
  { id: 'footL', name: 'Left foot', bones: ['FootL'], tip: ['FootL'], parent: 'shinL', mass: 0.0145, shape: 'box', side: 1, limit: { kind: 'ball', cone: 32 * D, twist: 15 * D } },
  { id: 'thighR', name: 'Right thigh', bones: ['UpperLegR'], tip: ['LowerLegR'], parent: 'pelvis', mass: 0.1, shape: 'capsule', side: -1, limit: { kind: 'ball', cone: 72 * D, center: [-0.25, -0.75, 0.6], twist: 35 * D } },
  { id: 'shinR', name: 'Right lower leg', bones: ['LowerLegR'], tip: ['FootR'], parent: 'thighR', mass: 0.0465, shape: 'capsule', side: -1, limit: { kind: 'hinge', flex: [0, 0, -1], max: 150 * D } },
  { id: 'footR', name: 'Right foot', bones: ['FootR'], tip: ['FootR'], parent: 'shinR', mass: 0.0145, shape: 'box', side: -1, limit: { kind: 'ball', cone: 32 * D, twist: 15 * D } },
];
export const PART_INDEX = new Map(PARTS.map((p, i) => [p.id, i]));

// ───────────────────────────── fitting ─────────────────────────────

export interface Fit {
  /** Joint position (bind world). */
  origin: THREE.Vector3;
  /** Long axis (bind world, unit). */
  axis: THREE.Vector3;
  /** Perpendicular axes: X lateral(+left for trunk), Z anterior. */
  ax: THREE.Vector3;
  az: THREE.Vector3;
  /** Along the axis from origin: start/end of the part. */
  t0: number;
  t1: number;
  /** Centre offset across the axis (body frame). */
  cx: number;
  cz: number;
  /** Half extents across the axis. */
  hx: number;
  hz: number;
  /** Collider (body frame). */
  box?: { center: THREE.Vector3; half: THREE.Vector3 };
  capsule?: { a: THREE.Vector3; b: THREE.Vector3; r: number };
  /** Extra capsules on the same body (the neck under the head). */
  extra?: { a: THREE.Vector3; b: THREE.Vector3; r: number }[];
  /** Bind world rotation / scale of each bone driven by this part. */
  bones: { name: string; q: THREE.Quaternion; s: THREE.Vector3 }[];
}

export interface BodyPlan {
  template: Template;
  fits: Fit[];
  /** Bind world rotation of every bone (by name), for animation retargeting. */
  bindQ: Map<string, THREE.Quaternion>;
  /** Which part each bone belongs to. */
  partOfBone: Map<string, number>;
  structures: Structure[][];
  height: number;
}

const plans = new Map<string, BodyPlan>();

function pct(a: number[], p: number): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))]!;
}

export function bodyPlan(t: Template): BodyPlan {
  const cached = plans.get(t.id);
  if (cached) return cached;
  const root = t.scene;
  root.updateMatrixWorld(true);
  const bones = bonesOf(root);
  // Bone → part (the part's own bones, then every descendant not claimed by another part).
  const partOfBone = new Map<string, number>();
  PARTS.forEach((p, i) => p.bones.forEach((b) => bones.has(b) && partOfBone.set(b, i)));
  const claim = (b: THREE.Object3D, part: number): void => {
    for (const c of b.children) {
      if (!(c as THREE.Bone).isBone) continue;
      const own = partOfBone.get(c.name);
      const next = own ?? part;
      if (own === undefined) partOfBone.set(c.name, part);
      claim(c, next);
    }
  };
  for (const [name, b] of bones) {
    const own = partOfBone.get(name);
    if (own !== undefined && (!b.parent || !(b.parent as THREE.Bone).isBone || partOfBone.get(b.parent.name) === undefined)) claim(b, own);
  }
  // Shoulders hang off the chest; anything above the hips but unclaimed falls to the pelvis.
  for (const [name] of bones) if (!partOfBone.has(name)) partOfBone.set(name, 0);
  const bindQ = new Map<string, THREE.Quaternion>();
  const wp = (n: string): THREE.Vector3 | null => {
    const b = bones.get(n);
    return b ? new THREE.Vector3().setFromMatrixPosition(b.matrixWorld) : null;
  };
  for (const [name, b] of bones) {
    const q = new THREE.Quaternion();
    b.matrixWorld.decompose(new THREE.Vector3(), q, new THREE.Vector3());
    bindQ.set(name, q);
  }
  // Skinned vertices per part (bind world).
  const pts: THREE.Vector3[][] = PARTS.map(() => []);
  const v = new THREE.Vector3();
  // (Not the hair / brow / lash cards: they'd stretch the head's fitted shape.)
  for (const m of skinnedMeshes(root).filter((m) => !PROXY_MATS.has((m.material as THREE.Material).name))) {
    const pos = m.geometry.getAttribute('position');
    const si = m.geometry.getAttribute('skinIndex');
    const sw = m.geometry.getAttribute('skinWeight');
    for (let i = 0; i < pos.count; i++) {
      let best = 0,
        bw = -1;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (w > bw) {
          bw = w;
          best = si.getComponent(i, k);
        }
      }
      const bone = m.skeleton.bones[best];
      const part = bone ? partOfBone.get(bone.name) : undefined;
      if (part === undefined) continue;
      m.getVertexPosition(i, v);
      v.applyMatrix4(m.matrixWorld);
      pts[part]!.push(v.clone());
    }
  }
  const UP = new THREE.Vector3(0, 1, 0);
  const FWD = new THREE.Vector3(0, 0, 1);
  const fits: Fit[] = PARTS.map((p, i) => {
    const origin = wp(p.bones.find((b) => bones.has(b))!) ?? new THREE.Vector3();
    const tip = p.tip.map(wp).find((x) => x && x.distanceTo(origin) > 0.02) ?? origin.clone().add(new THREE.Vector3(0, 0.2, 0));
    const P = pts[i]!.length ? pts[i]! : [origin.clone(), tip.clone()];
    const trunk = p.shape === 'box' && p.side === 0;
    let axis: THREE.Vector3;
    if (trunk || p.id === 'head') axis = UP.clone();
    else if (p.id.startsWith('foot')) {
      // Foot: horizontal, pointing where the toes are.
      const c = new THREE.Vector3();
      P.forEach((q) => c.add(q));
      c.divideScalar(P.length);
      axis = new THREE.Vector3(c.x - origin.x, 0, c.z - origin.z);
      if (axis.lengthSq() < 1e-4) axis.set(0, 0, 1);
      axis.normalize();
    } else axis = tip.clone().sub(origin).normalize();
    let az = Math.abs(axis.dot(FWD)) > 0.9 ? UP.clone() : FWD.clone().addScaledVector(axis, -axis.dot(FWD)).normalize();
    // Right-handed basis (ax, axis, az): for the trunk that is (+X left, +Y up, +Z forward).
    const ax = new THREE.Vector3().crossVectors(axis, az).normalize();
    az = new THREE.Vector3().crossVectors(ax, axis).normalize();
    const ts: number[] = [],
      xs: number[] = [],
      zs: number[] = [];
    for (const q of P) {
      const d = q.clone().sub(origin);
      ts.push(d.dot(axis));
      xs.push(d.dot(ax));
      zs.push(d.dot(az));
    }
    let t0 = pct(ts, 0.01),
      t1 = pct(ts, 0.99);
    if (!trunk && p.id !== 'head' && !p.id.startsWith('foot')) t0 = Math.min(t0, 0);
    const x0 = pct(xs, 0.04),
      x1 = pct(xs, 0.96),
      z0 = pct(zs, 0.04),
      z1 = pct(zs, 0.96);
    const cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2;
    let hx = (x1 - x0) / 2,
      hz = (z1 - z0) / 2;
    const fit: Fit = { origin, axis, ax, az, t0, t1, cx, cz, hx, hz, bones: [] };
    const toBody = (lat: number, along: number, ant: number): THREE.Vector3 => axis.clone().multiplyScalar(along).addScaledVector(ax, lat).addScaledVector(az, ant);
    if (p.shape === 'box') {
      if (trunk) {
        // Trunk boxes stack: keep them from overlapping much by trimming to the joint spacing.
        hx *= 0.92;
        hz *= 0.9;
      }
      const half = new THREE.Vector3(Math.max(0.03, hx), Math.max(0.03, (t1 - t0) / 2), Math.max(0.025, hz));
      const center = toBody(cx, (t0 + t1) / 2, cz);
      // Box axes = (ax, axis, az): store as half extents in that basis.
      fit.box = { center, half };
    } else {
      const radii: number[] = [];
      for (let k = 0; k < P.length; k++) radii.push(Math.hypot(xs[k]! - cx, zs[k]! - cz));
      let r = pct(radii, 0.72);
      if (p.id === 'head') r = Math.min(r, ((t1 - t0) / 2) * 0.95);
      r = Math.max(0.03, Math.min(r, (t1 - t0) / 2));
      fit.capsule = { a: toBody(cx, t0 + r, cz), b: toBody(cx, Math.max(t0 + r, t1 - r), cz), r };
      fit.hx = fit.hz = r;
    }
    for (const name of p.bones) {
      const b = bones.get(name);
      if (!b) continue;
      const q = new THREE.Quaternion(),
        s = new THREE.Vector3();
      b.matrixWorld.decompose(new THREE.Vector3(), q, s);
      fit.bones.push({ name, q, s });
    }
    return fit;
  });
  humanise(fits, t.height);
  const plan: BodyPlan = { template: t, fits, bindQ, partOfBone, structures: [], height: t.height };
  plan.structures = buildStructures(plan);
  plans.set(t.id, plan);
  return plan;
}

/**
 * The character models are stylised (big head and hands); the subject is drawn as an ordinary adult
 * (see body.ts), so bring the head and limb thicknesses to normal human sizes. Colliders, organs and
 * the drawn body are all built from these numbers, so they agree with each other.
 */
function humanise(fits: Fit[], height: number): void {
  const k = height / 1.78;
  const at = (f: Fit, lat: number, along: number, ant: number): THREE.Vector3 => f.axis.clone().multiplyScalar(along).addScaledVector(f.ax, lat).addScaledVector(f.az, ant);
  PARTS.forEach((p, i) => {
    const f = fits[i]!;
    if (p.id === 'head') {
      f.cx = 0;
      f.cz = 0.012 * k;
      f.hx = 0.077 * k;
      f.hz = 0.098 * k;
      const r = 0.093 * k;
      f.capsule = { a: at(f, 0, 0.19 * k, f.cz), b: at(f, 0, 0.215 * k, f.cz), r };
      f.extra = [{ a: at(f, 0, 0.0, -0.004 * k), b: at(f, 0, 0.11 * k, 0.004 * k), r: 0.05 * k }];
      return;
    }
    const want: Record<string, number> = { uarm: 0.047, farm: 0.041, thigh: 0.08, shin: 0.05 };
    const key = p.id.replace(/[LR]$/, '');
    if (want[key] && f.capsule) {
      const r = want[key]! * k;
      f.hx = f.hz = r;
      f.capsule = { a: at(f, f.cx, f.t0 + r, f.cz), b: at(f, f.cx, Math.max(f.t0 + r, f.t1 - r), f.cz), r };
    }
  });
}

// ───────────────────────────── internal structures ─────────────────────────────

export type StructKind = 'bone' | 'organ' | 'vessel' | 'nerve' | 'brain';

export interface Structure {
  id: string;
  name: string;
  kind: StructKind;
  part: number;
  /** Body-frame geometry. */
  a: THREE.Vector3;
  b: THREE.Vector3;
  r: number;
  /** Shell: only the surface counts (skull, ribcage). */
  shell?: boolean;
  /** Bleed rate when fully severed / ruptured, litres per minute at normal blood pressure. */
  bleed?: number;
  /** Bleeds out through the wound (vessels near the surface) rather than into a body cavity. */
  external?: boolean;
  /** Energy (J) needed to break a bone. */
  breakJ?: number;
  /** An artery (spurts with the pulse) rather than a vein (pours steadily). */
  art?: boolean;
  /** Bleeds out of a body opening rather than the wound: nose, mouth. */
  emit?: 'nose' | 'mouth';
}

type Coord = [number, number, number];
interface SDef {
  id: string;
  name: string;
  kind: StructKind;
  /** [lateral, along, anterior]: lateral and anterior in half-extents, along 0..1 from joint end. For limbs lateral is *medial* (towards the body midline). */
  a: Coord;
  b?: Coord;
  r: number;
  shell?: boolean;
  bleed?: number;
  external?: boolean;
  breakJ?: number;
  emit?: 'nose' | 'mouth';
}

const S = (id: string, name: string, kind: StructKind, a: Coord, r: number, extra: Partial<SDef> = {}): SDef => ({ id, name, kind, a, r, ...extra });

const TRUNK: Record<string, SDef[]> = {
  head: [
    S('skull', 'Skull', 'bone', [0, 0.68, 0.02], 0.1, { shell: true, breakJ: 120 }),
    S('brain', 'Brain', 'brain', [0, 0.7, 0.08], 0.075),
    S('cerebellum', 'Cerebellum', 'brain', [0, 0.53, -0.45], 0.035),
    S('brainstem', 'Brainstem', 'brain', [0, 0.43, -0.2], 0.02),
    S('eyeL', 'Left eye', 'organ', [0.38, 0.62, 0.9], 0.014),
    S('eyeR', 'Right eye', 'organ', [-0.38, 0.62, 0.9], 0.014),
    S('jaw', 'Jaw', 'bone', [0, 0.42, 0.65], 0.03, { breakJ: 90 }),
    S('cspine', 'Cervical spine', 'bone', [0, 0.02, -0.35], 0.02, { b: [0, 0.36, -0.3], breakJ: 160 }),
    S('ccord', 'Spinal cord (neck)', 'nerve', [0, 0.02, -0.35], 0.008, { b: [0, 0.38, -0.3] }),
    S('carotidL', 'Left carotid artery', 'vessel', [0.42, 0.0, 0.35], 0.008, { b: [0.4, 0.36, 0.25], bleed: 2.4, external: true }),
    S('carotidR', 'Right carotid artery', 'vessel', [-0.42, 0.0, 0.35], 0.008, { b: [-0.4, 0.36, 0.25], bleed: 2.4, external: true }),
    S('jugularL', 'Left jugular vein', 'vessel', [0.6, 0.0, 0.1], 0.009, { b: [0.55, 0.36, 0.05], bleed: 0.9, external: true }),
    S('jugularR', 'Right jugular vein', 'vessel', [-0.6, 0.0, 0.1], 0.009, { b: [-0.55, 0.36, 0.05], bleed: 0.9, external: true }),
    S('trachea', 'Windpipe', 'organ', [0, 0.0, 0.62], 0.012, { b: [0, 0.34, 0.55] }),
    S('nose', 'Nose', 'vessel', [0, 0.5, 0.95], 0.016, { b: [0, 0.62, 0.85], bleed: 0.22, external: true, emit: 'nose' }),
    S('mouth', 'Mouth & tongue', 'vessel', [0, 0.42, 0.75], 0.02, { b: [0, 0.4, 0.3], bleed: 0.3, external: true, emit: 'mouth' }),
    S('facialArtL', 'Left facial artery', 'vessel', [0.62, 0.36, 0.55], 0.0035, { b: [0.5, 0.56, 0.8], bleed: 0.55, external: true }),
    S('facialArtR', 'Right facial artery', 'vessel', [-0.62, 0.36, 0.55], 0.0035, { b: [-0.5, 0.56, 0.8], bleed: 0.55, external: true }),
    S('temporalL', 'Left temporal artery', 'vessel', [0.95, 0.56, 0.15], 0.003, { b: [0.85, 0.85, 0.2], bleed: 0.35, external: true }),
    S('temporalR', 'Right temporal artery', 'vessel', [-0.95, 0.56, 0.15], 0.003, { b: [-0.85, 0.85, 0.2], bleed: 0.35, external: true }),
  ],
  chest: [
    S('ribs', 'Ribcage', 'bone', [0, 0.5, 0], 0.17, { shell: true, breakJ: 45 }),
    S('sternum', 'Sternum', 'bone', [0, 0.2, 0.92], 0.014, { b: [0, 0.85, 0.92], breakJ: 120 }),
    S('heart', 'Heart', 'organ', [0.12, 0.42, 0.3], 0.055, { bleed: 6.5 }),
    S('lungL', 'Left lung', 'organ', [0.5, 0.55, 0.0], 0.075, { bleed: 0.6 }),
    S('lungR', 'Right lung', 'organ', [-0.5, 0.55, 0.0], 0.08, { bleed: 0.6 }),
    S('aorta', 'Aorta', 'vessel', [0.08, 0.5, 0.15], 0.013, { b: [0.06, 0.0, -0.55], bleed: 5.5 }),
    S('subclavL', 'Left subclavian artery', 'vessel', [0.25, 0.9, 0.2], 0.008, { b: [0.85, 0.92, 0.15], bleed: 1.6, external: true }),
    S('subclavR', 'Right subclavian artery', 'vessel', [-0.25, 0.9, 0.2], 0.008, { b: [-0.85, 0.92, 0.15], bleed: 1.6, external: true }),
    S('tspine', 'Thoracic spine', 'bone', [0, 0.0, -0.82], 0.02, { b: [0, 1.0, -0.78], breakJ: 200 }),
    S('tcord', 'Spinal cord (thoracic)', 'nerve', [0, 0.0, -0.82], 0.008, { b: [0, 1.0, -0.78] }),
    S('clavL', 'Left collarbone', 'bone', [0.15, 0.95, 0.5], 0.012, { b: [0.85, 0.97, 0.2], breakJ: 70 }),
    S('clavR', 'Right collarbone', 'bone', [-0.15, 0.95, 0.5], 0.012, { b: [-0.85, 0.97, 0.2], breakJ: 70 }),
  ],
  abdomen: [
    S('liver', 'Liver', 'organ', [-0.45, 0.78, 0.15], 0.075, { bleed: 1.2 }),
    S('stomach', 'Stomach', 'organ', [0.35, 0.72, 0.35], 0.05, { bleed: 0.25 }),
    S('spleen', 'Spleen', 'organ', [0.65, 0.78, -0.3], 0.035, { bleed: 0.9 }),
    S('kidneyL', 'Left kidney', 'organ', [0.45, 0.55, -0.55], 0.032, { bleed: 0.7 }),
    S('kidneyR', 'Right kidney', 'organ', [-0.45, 0.5, -0.55], 0.032, { bleed: 0.7 }),
    S('bowel', 'Intestines', 'organ', [0, 0.3, 0.35], 0.085, { bleed: 0.2 }),
    S('aortaAbd', 'Abdominal aorta', 'vessel', [0.08, 0.0, -0.42], 0.011, { b: [0.08, 1.0, -0.45], bleed: 4.5 }),
    S('ivc', 'Vena cava', 'vessel', [-0.12, 0.0, -0.4], 0.012, { b: [-0.12, 1.0, -0.42], bleed: 2.5 }),
    S('lspine', 'Lumbar spine', 'bone', [0, 0.0, -0.8], 0.022, { b: [0, 1.0, -0.82], breakJ: 220 }),
    S('lcord', 'Spinal cord (lower back)', 'nerve', [0, 0.0, -0.8], 0.008, { b: [0, 1.0, -0.82] }),
  ],
  pelvis: [
    S('pelvisBone', 'Pelvis', 'bone', [0, 0.55, -0.1], 0.13, { shell: true, breakJ: 200 }),
    S('sacrum', 'Sacrum', 'bone', [0, 0.6, -0.75], 0.035, { breakJ: 200 }),
    S('bladder', 'Bladder', 'organ', [0, 0.35, 0.5], 0.04, { bleed: 0.15 }),
    S('iliacL', 'Left iliac artery', 'vessel', [0.12, 0.9, -0.3], 0.009, { b: [0.55, 0.15, 0.4], bleed: 2.6 }),
    S('iliacR', 'Right iliac artery', 'vessel', [-0.12, 0.9, -0.3], 0.009, { b: [-0.55, 0.15, 0.4], bleed: 2.6 }),
    S('bowelLow', 'Lower intestines', 'organ', [0, 0.7, 0.4], 0.06, { bleed: 0.15 }),
  ],
};

const LIMB: Record<string, SDef[]> = {
  thigh: [
    S('femur', 'Femur', 'bone', [0, 0.04, 0], 0.017, { b: [0, 0.96, 0.05], breakJ: 220 }),
    S('femArt', 'Femoral artery', 'vessel', [0.4, 0.0, 0.45], 0.0065, { b: [0.35, 0.78, -0.2], bleed: 1.9, external: true }),
    S('femVein', 'Femoral vein', 'vessel', [0.55, 0.0, 0.35], 0.007, { b: [0.45, 0.78, -0.25], bleed: 0.8, external: true }),
    S('sciatic', 'Sciatic nerve', 'nerve', [0, 0.0, -0.55], 0.006, { b: [0, 0.9, -0.5] }),
    S('saphenous', 'Great saphenous vein', 'vessel', [0.85, 0.0, 0.2], 0.0045, { b: [0.8, 0.98, -0.15], bleed: 0.3, external: true }),
  ],
  shin: [
    S('tibia', 'Tibia', 'bone', [0.2, 0.03, 0.35], 0.014, { b: [0.2, 0.96, 0.3], breakJ: 160 }),
    S('fibula', 'Fibula', 'bone', [-0.55, 0.05, -0.1], 0.007, { b: [-0.55, 0.95, -0.1], breakJ: 60 }),
    S('popliteal', 'Popliteal artery', 'vessel', [0.1, 0.0, -0.45], 0.005, { b: [0.15, 0.35, -0.3], bleed: 0.9, external: true }),
    S('tibArt', 'Tibial arteries', 'vessel', [0.15, 0.35, -0.2], 0.0035, { b: [0.2, 0.95, 0.1], bleed: 0.35, external: true }),
    S('saphenousS', 'Saphenous vein (calf)', 'vessel', [0.75, 0.0, -0.1], 0.004, { b: [0.6, 0.95, 0.25], bleed: 0.2, external: true }),
  ],
  foot: [
    S('footBones', 'Foot bones', 'bone', [0, 0.45, 0], 0.03, { b: [0, 0.85, 0], breakJ: 90 }),
    S('heel', 'Heel bone', 'bone', [0, 0.08, 0], 0.025, { breakJ: 130 }),
  ],
  uarm: [
    S('humerus', 'Humerus', 'bone', [0, 0.04, 0], 0.013, { b: [0, 0.96, 0], breakJ: 140 }),
    S('brachial', 'Brachial artery', 'vessel', [0.55, 0.05, 0.15], 0.005, { b: [0.45, 0.95, 0.35], bleed: 1.0, external: true }),
    S('radialN', 'Radial nerve', 'nerve', [-0.4, 0.2, -0.4], 0.004, { b: [-0.3, 0.9, -0.2] }),
    S('cephalicU', 'Cephalic vein', 'vessel', [-0.75, 0.1, 0.35], 0.0045, { b: [-0.7, 0.95, 0.45], bleed: 0.3, external: true }),
    S('basilicU', 'Basilic vein', 'vessel', [0.7, 0.45, -0.1], 0.005, { b: [0.65, 0.98, 0.1], bleed: 0.4, external: true }),
  ],
  farm: [
    S('radius', 'Radius', 'bone', [-0.25, 0.05, 0.1], 0.009, { b: [-0.3, 0.68, 0.1], breakJ: 80 }),
    S('ulna', 'Ulna', 'bone', [0.3, 0.02, -0.1], 0.009, { b: [0.35, 0.68, -0.1], breakJ: 80 }),
    S('radArt', 'Radial artery', 'vessel', [-0.3, 0.3, 0.45], 0.0035, { b: [-0.35, 0.7, 0.5], bleed: 0.4, external: true }),
    S('ulnArt', 'Ulnar artery', 'vessel', [0.35, 0.3, 0.45], 0.0035, { b: [0.4, 0.7, 0.5], bleed: 0.35, external: true }),
    S('hand', 'Hand bones', 'bone', [0, 0.78, 0], 0.025, { b: [0, 0.92, 0], breakJ: 50 }),
    S('cephalic', 'Cephalic vein (forearm)', 'vessel', [-0.8, 0.05, 0.3], 0.0042, { b: [-0.75, 0.6, 0.35], bleed: 0.3, external: true }),
    S('basilic', 'Basilic vein (forearm)', 'vessel', [0.8, 0.05, 0.1], 0.0042, { b: [0.75, 0.6, -0.1], bleed: 0.3, external: true }),
    S('handVeins', 'Dorsal veins of the hand', 'vessel', [0, 0.64, -0.75], 0.006, { b: [0, 0.86, -0.7], bleed: 0.22, external: true }),
    S('palmArch', 'Palmar arterial arch', 'vessel', [0, 0.7, 0.6], 0.004, { b: [0, 0.82, 0.55], bleed: 0.4, external: true }),
  ],
};

function buildStructures(plan: BodyPlan): Structure[][] {
  return PARTS.map((p, i) => {
    const f = plan.fits[i]!;
    const key = p.side === 0 ? p.id : p.id.replace(/[LR]$/, '');
    const defs = (p.side === 0 ? TRUNK[key] : LIMB[key]) ?? [];
    const len = f.t1 - f.t0;
    // Limbs hang roughly down, so +ax points towards −X: medial for the left side, lateral for the right.
    const medSign = p.side === 0 ? 1 : p.side;
    const at = (c: Coord): THREE.Vector3 => {
      const lat = c[0] * medSign;
      return f.axis
        .clone()
        .multiplyScalar(f.t0 + c[1] * len)
        .addScaledVector(f.ax, f.cx + lat * f.hx)
        .addScaledVector(f.az, f.cz + c[2] * f.hz);
    };
    // Sizes are written for a 1.78 m adult.
    const k = plan.height / 1.78;
    return defs.map((d) => {
      const a = at(d.a);
      const b = d.b ? at(d.b) : a.clone();
      let r = d.r * k;
      if (d.shell) r = Math.max(r, Math.min(f.hx, f.hz, len / 2) * 0.95);
      const art = d.kind === 'vessel' && /arter|aorta|arch/i.test(d.name);
      return { id: d.id, name: d.name, kind: d.kind, part: i, a, b, r, shell: d.shell, bleed: d.bleed, external: d.external, breakJ: d.breakJ, art, emit: d.emit };
    });
  });
}

// ───────────────────────────── geometry helpers ─────────────────────────────

const _u = new THREE.Vector3(),
  _v = new THREE.Vector3(),
  _w = new THREE.Vector3();

/** Closest distance between segments p0p1 and q0q1; also returns the parameter along p (0..1). */
export function segSegDist(p0: THREE.Vector3, p1: THREE.Vector3, q0: THREE.Vector3, q1: THREE.Vector3): { d: number; s: number } {
  const u = _u.subVectors(p1, p0);
  const v = _v.subVectors(q1, q0);
  const w = _w.subVectors(p0, q0);
  const a = u.dot(u),
    b = u.dot(v),
    c = v.dot(v),
    d = u.dot(w),
    e = v.dot(w);
  if (c < 1e-12) {
    // Point structure: point-to-segment.
    const s = a < 1e-12 ? 0 : Math.max(0, Math.min(1, -d / a));
    const dx = w.x + s * u.x,
      dy = w.y + s * u.y,
      dz = w.z + s * u.z;
    return { d: Math.sqrt(dx * dx + dy * dy + dz * dz), s };
  }
  const D = a * c - b * b;
  let sN: number,
    sD = D,
    tN: number,
    tD = D;
  if (D < 1e-9) {
    sN = 0;
    sD = 1;
    tN = e;
    tD = c;
  } else {
    sN = b * e - c * d;
    tN = a * e - b * d;
    if (sN < 0) {
      sN = 0;
      tN = e;
      tD = c;
    } else if (sN > sD) {
      sN = sD;
      tN = e + b;
      tD = c;
    }
  }
  if (tN < 0) {
    tN = 0;
    if (-d < 0) sN = 0;
    else if (-d > a) sN = sD;
    else {
      sN = -d;
      sD = a;
    }
  } else if (tN > tD) {
    tN = tD;
    if (-d + b < 0) sN = 0;
    else if (-d + b > a) sN = sD;
    else {
      sN = -d + b;
      sD = a;
    }
  }
  const sc = Math.abs(sN) < 1e-9 ? 0 : sN / sD;
  const tc = Math.abs(tN) < 1e-9 ? 0 : tN / (tD || 1);
  const dx = w.x + sc * u.x - tc * v.x,
    dy = w.y + sc * u.y - tc * v.y,
    dz = w.z + sc * u.z - tc * v.z;
  return { d: Math.sqrt(dx * dx + dy * dy + dz * dz), s: sc };
}
