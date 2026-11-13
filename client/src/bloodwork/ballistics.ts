/**
 * Terminal ballistics. A round has energy, mass, how fast tissue slows it (λ) and how wide its
 * temporary cavity tears (rifle rounds yaw and fragment after ~8 cm). A hit walks the real path
 * through the part's collider (entry → exit), damages every structure the channel passes close to,
 * loses energy to tissue and bone, makes entry and exit wounds, pushes the body, and carries on out
 * the far side into whatever is behind (another limb, another person, a wall).
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PARTS, segSegDist } from './anatomy';
import { bonesOf } from './assets';
import type { Gore } from './blood';
import type { Wound } from './physiology';
import { GROUP, groups } from './ragdoll';
import type { Subject } from './subject';
import type { World } from './world';

export interface Ammo {
  name: string;
  /** Muzzle energy (J). */
  energy: number;
  /** Bullet mass (kg). */
  mass: number;
  /** Tissue decay length (m): energy falls as e^(−depth/λ). */
  lambda: number;
  /** Temporary-cavity radius at 1 kJ (m). */
  cav: number;
  /** Rifle rounds tumble: cavity only opens up past ~8 cm. */
  yaw?: boolean;
  /** Energy dumped into one limb (J) that can tear it off when the bone breaks. */
  sever: number;
  /** Visual size of the entry hole (m). */
  hole: number;
  /** Expanding bullet (hollow / soft point): mushrooms on impact — wide channel from the start, big crater, rarely exits. */
  expand?: boolean;
  /** How much meat it blows out (craters and flying chunks), 0..2. */
  flesh: number;
}

export const AMMO = {
  p9: { name: '9 mm FMJ', energy: 520, mass: 0.008, lambda: 0.32, cav: 0.007, sever: 1e9, hole: 0.012, flesh: 0.35 },
  p9hp: { name: '9 mm hollow point', energy: 540, mass: 0.0080, lambda: 0.2, cav: 0.012, expand: true, sever: 1e9, hole: 0.015, flesh: 0.7 },
  ae50: { name: '.50 AE hollow point', energy: 1950, mass: 0.019, lambda: 0.42, cav: 0.016, expand: true, sever: 1300, hole: 0.018, flesh: 1.1 },
  ae50fmj: { name: '.50 AE FMJ', energy: 1950, mass: 0.019, lambda: 0.7, cav: 0.011, sever: 1600, hole: 0.014, flesh: 0.7 },
  buck: { name: '00 buckshot pellet', energy: 190, mass: 0.0035, lambda: 0.16, cav: 0.005, sever: 1250, hole: 0.009, flesh: 0.6 },
  slug: { name: '12 ga slug', energy: 3300, mass: 0.028, lambda: 0.3, cav: 0.026, expand: true, sever: 1300, hole: 0.022, flesh: 1.8 },
  bird: { name: 'Birdshot pellet', energy: 22, mass: 0.00025, lambda: 0.05, cav: 0.002, sever: 1e9, hole: 0.005, flesh: 0.4 },
  r762: { name: '7.62×39 FMJ', energy: 2050, mass: 0.008, lambda: 0.65, cav: 0.024, yaw: true, sever: 1800, hole: 0.011, flesh: 1 },
  r762sp: { name: '7.62×39 soft point', energy: 2050, mass: 0.008, lambda: 0.38, cav: 0.03, expand: true, sever: 1500, hole: 0.013, flesh: 1.4 },
  r308: { name: '.308 FMJ', energy: 3500, mass: 0.0097, lambda: 0.95, cav: 0.032, yaw: true, sever: 1500, hole: 0.012, flesh: 1.3 },
  r308sp: { name: '.308 soft point', energy: 3500, mass: 0.0097, lambda: 0.5, cav: 0.04, expand: true, sever: 1200, hole: 0.014, flesh: 2 },
  r308ap: { name: '.308 armour-piercing', energy: 3400, mass: 0.0097, lambda: 2.4, cav: 0.012, sever: 1e9, hole: 0.009, flesh: 0.45 },
  frag: { name: 'Grenade fragment', energy: 260, mass: 0.002, lambda: 0.12, cav: 0.006, sever: 1e9, hole: 0.01, flesh: 0.6 },
} satisfies Record<string, Ammo>;
export type AmmoId = keyof typeof AMMO;

export interface ShotCtx {
  world: World;
  gore: Gore;
  scene: THREE.Scene;
  subjectOf(handle: number): Subject | undefined;
  /** Per-shot energy dumped per subject part (shotgun pellets add up). */
  dump?: Map<string, number>;
  onFlesh?(p: THREE.Vector3, energy: number, bone: boolean): void;
  onSurface?(p: THREE.Vector3, prop: boolean): void;
  onSever?(s: Subject, part: number): void;
}

const LIMB_CHILD: Record<string, string> = { thighL: 'shinL', shinL: 'footL', thighR: 'shinR', shinR: 'footR', uarmL: 'farmL', uarmR: 'farmR' };

/**
 * Where a hit on a part could tear something off: near a joint (knee, elbow, ankle, hip, shoulder)
 * the joint itself gives way — ligaments and capsule, no fracture needed — at much less energy than
 * it takes to blow through the middle of a bone.
 */
function cutAt(s: Subject, part: number, hp: THREE.Vector3): { cut: number; k: number; needBone: boolean } {
  const id = PARTS[part]!.id;
  const f = s.rag.plan.fits[part]!;
  const loc = s.rag.toLocal(part, hp, _v3);
  const t = (loc.dot(f.axis) - f.t0) / Math.max(1e-3, f.t1 - f.t0);
  const child = LIMB_CHILD[id];
  if (child && t > 0.8) return { cut: PARTS.findIndex((q) => q.id === child), k: 0.4, needBone: false };
  if (id.startsWith('foot') && t < 0.35) return { cut: part, k: 0.45, needBone: false };
  if (child && t < 0.12) return { cut: part, k: id.startsWith('thigh') ? 0.85 : 0.6, needBone: false };
  return { cut: part, k: 1, needBone: true };
}

/** Joint capsule radius (m) by the part the joint drives: hip, knee, ankle, shoulder, elbow. */
const JOINT_R: Record<string, number> = { thigh: 0.07, shin: 0.055, foot: 0.045, uarm: 0.06, farm: 0.045 };

/**
 * A wound channel a→b (world) through or past a joint wrecks it: cartilage, capsule and ligaments,
 * the ends of the bones. A shattered knee or elbow can't hold or move what's below it.
 */
function jointHits(s: Subject, part: number, a: THREE.Vector3, b: THREE.Vector3, dumped: number, ammo: Ammo): void {
  const cands = [part, ...PARTS.map((q, i) => (q.parent === PARTS[part]!.id ? i : -1)).filter((i) => i >= 0)];
  for (const j of cands) {
    const key = PARTS[j]!.id.replace(/[LR]$/, '');
    const R = JOINT_R[key];
    if (!R || s.rag.severed[j]) continue;
    const c = s.rag.toWorld(j, _v3.set(0, 0, 0));
    const ab = _v2.subVectors(b, a);
    const t = Math.max(0, Math.min(1, _v.subVectors(c, a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
    const d = a.clone().addScaledVector(ab, t).distanceTo(c);
    if (d > R) continue;
    const amt = (dumped / 260) * (1 - (d / R) ** 2) * (ammo.expand ? 1.35 : 1) * (ammo.yaw ? 1.2 : 1);
    s.phys.hitJoint(j, amt);
  }
}

/** Where the hand starts (wrist) and the fingers start (knuckles), along a forearm part's axis. */
const handCache = new WeakMap<object, { wrist: number; knuckle: number }[]>();
function handFrame(s: Subject, part: number): { wrist: number; knuckle: number } {
  const plan = s.rag.plan;
  let c = handCache.get(plan);
  if (!c) {
    const bones = bonesOf(plan.template.scene);
    plan.template.scene.updateMatrixWorld(true);
    c = PARTS.map((p, i) => {
      const f = plan.fits[i]!;
      const sd = p.id.endsWith('L') ? 'L' : 'R';
      const at = (n: string, dflt: number): number => {
        const b = bones.get(n);
        return b ? new THREE.Vector3().setFromMatrixPosition(b.matrixWorld).sub(f.origin).dot(f.axis) : dflt;
      };
      const L = f.t1 - f.t0;
      return { wrist: at(`Wrist${sd}`, f.t0 + L * 0.62), knuckle: at(`Middle1${sd}`, f.t0 + L * 0.8) };
    });
    handCache.set(plan, c);
  }
  return c[part]!;
}

/**
 * Hands are thin and full of small bones: a load of shot or a big round doesn't make a neat hole,
 * it takes fingers or the whole hand off. `E` is the energy that arrived at the hand (per shot,
 * shotgun pellets add up).
 */
function handHit(ctx: ShotCtx, s: Subject, part: number, hp: THREE.Vector3, dir: THREE.Vector3, E: number): void {
  if (!PARTS[part]!.id.startsWith('farm') || s.rag.severed[part]) return;
  const f = s.rag.plan.fits[part]!;
  const hf = handFrame(s, part);
  const loc = s.rag.toLocal(part, hp, new THREE.Vector3());
  const along = loc.dot(f.axis);
  if (along < hf.wrist - 0.01) return;
  const key = `${s.id}:hand${part}`;
  const before = ctx.dump?.get(key) ?? 0;
  const tot = before + Math.min(E, 600);
  ctx.dump?.set(key, tot);
  const lost = s.phys.handLoss[part] ?? 0;
  const side = PARTS[part]!.side === 1 ? 'Left' : 'Right';
  const nW = _v.copy(dir).negate();
  // Every heavy hit tears a chunk out.
  if (E > 120) s.body.gouge(part, loc, s.rag.dirToLocal(part, nW), Math.min(0.03, 0.01 + E / 40000), 0.03);
  let level = lost;
  if (tot > 1300) level = 2;
  else if (tot > 520) level = Math.max(level, 1);
  if (level <= lost) return;
  s.phys.handLoss[part] = level;
  const cutS = level === 2 ? hf.wrist + 0.012 : hf.knuckle - 0.004;
  s.body.cutPlane(part, f.axis.clone().multiplyScalar(cutS), f.axis);
  const at = s.rag.toWorld(part, f.axis.clone().multiplyScalar(cutS));
  const w: Wound = { part, local: f.axis.clone().multiplyScalar(cutS), normal: f.axis.clone(), kind: 'stump', size: 0.05, bleed: level === 2 ? 0.7 : 0.35, arterial: level === 2, clot: 0, soaked: 0 };
  s.phys.addWound(w);
  ctx.gore.addWound(w);
  s.phys.note(level === 2 ? `${side} hand blown off` : `${side} hand mangled — fingers blown off`, level === 2 ? 3 : 2);
  s.phys.painTarget += level === 2 ? 0.5 : 0.35;
  const out = _v2.copy(f.axis).applyQuaternion(s.rag.rot(part)).add(dir).normalize();
  ctx.gore.chunks(at, out, level === 2 ? 9 : 6, 3, 0.7);
  ctx.gore.chunks(at, out, level === 2 ? 5 : 3, 3.5, 0.55, 'bone');
  ctx.gore.spray(at, out, 30, 3.5, 0.5, 1.1);
  ctx.gore.mist(at, out, 1.4);
}

export interface HitInfo {
  subject: Subject;
  part: number;
  point: THREE.Vector3;
}

const _v = new THREE.Vector3(),
  _v2 = new THREE.Vector3(),
  _v3 = new THREE.Vector3();
const ray = new THREE.Raycaster();

/** Snap a physics hit onto the visible skin (the skinned mesh), for the wound decal. */
function skinPoint(s: Subject, from: THREE.Vector3, dir: THREE.Vector3, near: THREE.Vector3): THREE.Vector3 {
  ray.set(from, dir);
  ray.far = 1.2;
  const hits = ray.intersectObjects(s.body.meshes, false);
  for (const h of hits) if (h.point.distanceTo(near) < 0.12) return h.point.clone();
  return near.clone();
}

function ammoWound(kind: Wound['kind'], part: number, s: Subject, p: THREE.Vector3, n: THREE.Vector3, size: number, bleed: number, arterial: boolean): Wound {
  return { part, local: s.rag.toLocal(part, p), normal: s.rag.dirToLocal(part, n).normalize(), kind, size, bleed, arterial, clot: 0, soaked: 0 };
}

/** Fire one round. Returns what it hit (people only). */
export function fire(ctx: ShotCtx, origin: THREE.Vector3, dirIn: THREE.Vector3, ammo: Ammo, maxRange = 400): HitInfo[] {
  const world = ctx.world.world;
  const dir = dirIn.clone().normalize();
  let E = ammo.energy;
  const pos = origin.clone();
  const skip = new Set<number>();
  const out: HitInfo[] = [];
  let travelled = 0;
  for (let hop = 0; hop < 8 && E > 12 && travelled < maxRange; hop++) {
    const hit = world.castRayAndGetNormal(new RAPIER.Ray(pos, dir), maxRange - travelled, true, undefined, groups(0xffff, 0xffff & ~GROUP.PLAYER), undefined, undefined, (c) => !skip.has(c.handle));
    if (!hit) break;
    const col = hit.collider;
    const hp = pos.clone().addScaledVector(dir, hit.timeOfImpact);
    travelled += hit.timeOfImpact;
    const subj = ctx.subjectOf(col.handle);
    if (!subj) {
      // Wall, floor or prop: stop here.
      const n = new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
      const prop = ctx.world.propOf(col.handle);
      if (prop) {
        const p = Math.sqrt(2 * E * ammo.mass) * 4;
        prop.body.applyImpulseAtPoint({ x: dir.x * p, y: dir.y * p, z: dir.z * p }, hp, true);
      } else ctx.gore.bulletHole(hp, n);
      ctx.onSurface?.(hp, !!prop);
      break;
    }
    const part = subj.rag.partOfCollider(col.handle)!;
    // Exit: cast back from beyond the far side of this collider.
    const far = 1.2;
    const back = col.castRay(new RAPIER.Ray(_v.copy(hp).addScaledVector(dir, far), _v2.copy(dir).negate()), far, true);
    const L = back > 0 ? Math.max(0.005, far - back) : 0.05;
    const exitP = hp.clone().addScaledVector(dir, L);
    const nIn = new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
    const res = resolvePath(ctx, subj, part, hp, exitP, dir, E, ammo, false);
    const Eout = res.Eout;
    // Wounds.
    const entryVis = skinPoint(subj, hp.clone().addScaledVector(dir, -0.3), dir, hp);
    const dumpedHere = E - Eout;
    const sizeIn = ammo.hole * (0.8 + Math.random() * 0.4) * (PARTS[part]!.id === 'head' ? 1.1 : 1) * (ammo.expand ? 1.25 : 1);
    const exits = Eout > 25;
    const extBleed = res.extBleed;
    // Torn muscle and skin: more energy into the part = more tissue destroyed (and more oozing).
    const mus = dumpedHere / (320 * subj.rag.mass[part]!);
    subj.phys.muscle[part] = Math.min(1, subj.phys.muscle[part]! + mus * (ammo.expand ? 1.3 : 1));
    const tissue = (PARTS[part]!.id === 'head' ? 0.12 : 0.035) + Math.min(0.25, mus * 0.12) * (ammo.expand ? 1.5 : 1);
    const entry = ammoWound('entry', part, subj, entryVis, nIn, sizeIn, tissue + (exits ? 0 : extBleed), !exits && res.artBleed > 0.12);
    entry.range = travelled;
    // Entry crater: none for ball ammo, a cup for hollow points, a fist-sized pit for a slug.
    entry.crater = ammo.hole * 0.5 * (0.9 + ammo.flesh * 0.5) + (ammo.expand ? Math.min(0.025, dumpedHere / 120000) : 0);
    // Shot at close range is still one mass: the pellets punch one ragged "rat hole" together.
    if (ammo === AMMO.buck && travelled < 3) entry.crater = Math.max(entry.crater, 0.017 * (1 - travelled / 3.5));
    entry.depth = Math.min(0.06, entry.crater * 1.3 + 0.008);
    subj.phys.addWound(entry);
    ctx.gore.addWound(entry);
    // Flesh blown out at the entry (small for ball ammo, a crater for expanding rounds and slugs).
    const fl = ammo.flesh;
    const rIn = entry.crater * 2.2;
    subj.carve(part, entryVis, nIn, rIn, 0.003 + Math.min(0.015, dumpedHere / 150000) * fl, ammo.expand && dumpedHere > 1500 ? rIn * 0.45 : 0);
    // Back-spatter from the entry.
    ctx.gore.spray(hp, _v.copy(dir).negate().addScaledVector(nIn, 0.5).normalize(), 3 + E / 400, 1.5 + E / 1500, 0.35, 0.8);
    ctx.gore.mist(hp, _v.copy(nIn), 0.25 + Math.min(1, dumpedHere / 2500));
    if (ammo.expand && dumpedHere > 600) ctx.gore.chunks(hp, _v.copy(dir).negate().addScaledVector(nIn, 0.6).normalize(), Math.round(Math.min(5, (dumpedHere / 900) * fl)), 2.5, 0.8);
    if (exits) {
      const exitVis = skinPoint(subj, exitP.clone().addScaledVector(dir, 0.3), dir.clone().negate(), exitP);
      const tumbles = ammo.yaw || ammo.expand;
      const big = tumbles ? Math.min(0.075, 0.016 + (dumpedHere / 70000) * (0.6 + fl)) : ammo.hole * 1.4;
      const ex = ammoWound('exit', part, subj, exitVis, dir, big, tissue * 1.6 + extBleed + (tumbles ? 0.08 * fl : 0), res.artBleed > 0.12);
      ex.crater = tumbles ? big * (0.42 + fl * 0.08) : ammo.hole * 0.45;
      ex.depth = Math.min(0.08, ex.crater * 1.5 + 0.01);
      subj.phys.addWound(ex);
      ctx.gore.addWound(ex);
      // Exit crater: rifles yaw and fragment, expanding rounds carry a plug of tissue out with them.
      const rOut = ex.crater * 2.2;
      subj.carve(part, exitVis, dir, rOut, 0.006 + Math.min(0.05, dumpedHere / 60000) * fl, rOut > 0.04 ? rOut * 0.5 : 0);
      // Exit spray: a cone of droplets and mist flung out the back, painting what's behind.
      const k = Math.min(1.6, Eout / 900 + dumpedHere / 2000);
      ctx.gore.spray(exitP, dir, 10 + 30 * k, 4 + Eout / 120, 0.22, 1 + k * 0.5);
      ctx.gore.mist(exitP, dir, 0.6 + k);
      const nChunks = Math.round(Math.min(14, (dumpedHere / 450) * fl * (tumbles ? 1.4 : 0.5)));
      if (nChunks > 0) ctx.gore.chunks(exitP, dir, nChunks, 3 + Eout / 300, 0.7 + fl * 0.35);
      // Through the skull: brain and bone come out the back.
      const brain = (res.hit.get('brain') ?? 0) + (res.hit.get('cerebellum') ?? 0);
      if (brain > 0.2) {
        ctx.gore.chunks(exitP, dir, Math.round(4 + brain * 6 * (0.5 + fl)), 2.5 + Eout / 400, 0.8, 'brain');
        ctx.gore.chunks(exitP, dir, Math.round(3 + fl * 4), 3 + Eout / 300, 1, 'bone');
        ctx.gore.mist(exitP, dir, 1.4 + fl);
      }
    }
    if (PARTS[part]!.id === 'head') faceHit(ctx, subj, res.hit, dumpedHere);
    jointHits(subj, part, hp, exitP, dumpedHere + (ammo.yaw || ammo.expand ? 0 : 0), ammo);
    handHit(ctx, subj, part, hp, dir, E);
    // Push: bullet momentum (exaggerated a little, like every game) into the part.
    const mom = Math.sqrt(2 * dumpedHere * ammo.mass) * 5;
    subj.rag.applyImpulse(part, _v.copy(dir).multiplyScalar(mom), hp);
    subj.onHit(part, dumpedHere);
    ctx.onFlesh?.(hp, E, res.bone);
    // Dismemberment: enough energy dumped at a joint (shotgun pellets add up), or through a limb
    // whose bone gave way.
    const c = cutAt(subj, part, hp);
    if (c.cut >= 0 && (!c.needBone || res.bone) && canSever(part, subj, hp)) {
      const key = `${subj.id}:${c.cut}`;
      const dumped = (ctx.dump?.get(key) ?? 0) + dumpedHere;
      ctx.dump?.set(key, dumped);
      const thr = ammo.sever * c.k;
      if (dumped > thr && Math.random() < 0.35 + (dumped - thr) / thr) sever(ctx, subj, c.cut === 0 ? -1 : c.cut);
    }
    out.push({ subject: subj, part, point: hp });
    E = Eout;
    skip.add(col.handle);
    pos.copy(exitP).addScaledVector(dir, 0.002);
    travelled += L;
  }
  return out;
}

/** Bleeding from a face opening (adds to an existing one). */
export function orifice(ctx: ShotCtx, s: Subject, hole: NonNullable<Wound['hole']>, bleed: number): void {
  const old = s.phys.wounds.find((w) => w.kind === 'orifice' && w.hole === hole);
  if (old) {
    old.bleed = Math.min(1, old.bleed + bleed);
    old.clot = 0;
    return;
  }
  const lm = s.body.shape.landmark(hole);
  const head = PARTS.findIndex((p) => p.id === 'head');
  const w: Wound = { part: head, local: lm.local, normal: lm.normal, kind: 'orifice', hole, size: 0.008, bleed, arterial: false, clot: 0, soaked: 0 };
  s.phys.addWound(w);
  ctx.gore.addWound(w);
}

/**
 * What a shot to the head does on the outside, by what it went through: a broken nose pours from
 * both nostrils, the mouth fills and spills over the lips (and spits teeth), a burst eye weeps blood
 * down the cheek, a fractured skull base bleeds from the ears and nose, and a cut facial or temporal
 * artery squirts with every beat (that's the wound's arterial flag — see Gore.jet).
 */
function faceHit(ctx: ShotCtx, s: Subject, hit: Map<string, number>, E: number): void {
  const head = PARTS.findIndex((p) => p.id === 'head');
  const at = (hole: NonNullable<Wound['hole']>): { p: THREE.Vector3; n: THREE.Vector3 } => {
    const lm = s.body.shape.landmark(hole);
    return { p: s.rag.toWorld(head, lm.local), n: lm.normal.clone().applyQuaternion(s.rag.rot(head)) };
  };
  const nose = hit.get('nose') ?? 0;
  if (nose > 0.05) {
    orifice(ctx, s, 'nose', 0.06 + 0.22 * nose);
    const o = at('nose');
    ctx.gore.spray(o.p, o.n.clone().add(new THREE.Vector3(0, -0.6, 0)).normalize(), 10 + 20 * nose, 1.2 + E / 1500, 0.3, 0.7, 4, s.rag.slotBit);
  }
  const mouth = hit.get('mouth') ?? 0;
  const jaw = hit.get('jaw') ?? 0;
  if (mouth > 0.05 || jaw > 0.2) {
    orifice(ctx, s, 'mouth', 0.08 + 0.3 * mouth + 0.1 * jaw);
    const o = at('mouth');
    ctx.gore.spray(o.p, o.n, 14 + 26 * mouth, 1.5 + E / 1200, 0.35, 0.8, 6, s.rag.slotBit);
    ctx.gore.chunks(o.p, o.n, Math.round(1 + 3 * (mouth + jaw)), 2, 0.4, 'bone');
  }
  for (const e of ['eyeL', 'eyeR'] as const)
    if ((hit.get(e) ?? 0) > 0.1) {
      orifice(ctx, s, e, 0.05);
      const o = at(e);
      ctx.gore.spray(o.p, o.n, 8, 1, 0.4, 0.6, 1.5, s.rag.slotBit);
    }
  const brain = (hit.get('brain') ?? 0) + (hit.get('cerebellum') ?? 0) + (hit.get('brainstem') ?? 0);
  const skull = (hit.get('skull') ?? 0) > 0;
  if (brain > 0.15 || (skull && E > 400)) {
    orifice(ctx, s, 'earL', 0.03 + 0.05 * Math.min(1, brain));
    orifice(ctx, s, 'earR', 0.03 + 0.05 * Math.min(1, brain));
    orifice(ctx, s, 'nose', 0.05 + 0.08 * Math.min(1, brain));
  }
}

function canSever(part: number, s: Subject, hp: THREE.Vector3): boolean {
  const id = PARTS[part]!.id;
  if (id === 'pelvis' || id === 'abdomen' || id === 'chest') return false;
  if (id === 'head') {
    // Only through the neck.
    const loc = s.rag.toLocal(part, hp);
    const f = s.rag.plan.fits[part]!;
    const t = (loc.dot(f.axis) - f.t0) / (f.t1 - f.t0);
    return t < 0.35;
  }
  return true;
}

/** Tear a part off at its joint, with stumps on both sides. */
export function sever(ctx: ShotCtx, s: Subject, part: number): void {
  if (part <= 0 || s.rag.severed[part]) return;
  if (!s.rag.sever(part)) return;
  s.phys.severed[part] = 1;
  const p = PARTS[part]!;
  const par = PARTS.findIndex((q) => q.id === p.parent);
  const fit = s.rag.plan.fits[part]!;
  const joint = s.rag.toWorld(part, new THREE.Vector3());
  // Stump on the body: big arterial bleed (the main vessel to that limb).
  const big = p.id === 'head' ? 6 : p.id.startsWith('thigh') ? 2.6 : p.id.startsWith('uarm') ? 1.6 : p.id.startsWith('shin') ? 1.2 : p.id.startsWith('farm') ? 0.8 : 0.5;
  const outDir = fit.axis.clone();
  const st: Wound = { part: par, local: s.rag.toLocal(par, joint), normal: outDir.clone(), kind: 'stump', size: Math.max(0.05, fit.hx * 2.2), bleed: big, arterial: true, clot: 0, soaked: 0, crater: Math.max(0.025, fit.hx * 0.9), depth: 0.03 };
  s.phys.addWound(st);
  ctx.gore.addWound(st);
  const st2: Wound = { part, local: new THREE.Vector3(), normal: outDir.clone().negate(), kind: 'stump', size: Math.max(0.05, fit.hx * 2.2), bleed: 0.4, arterial: false, clot: 0, soaked: 0, crater: Math.max(0.025, fit.hx * 0.9), depth: 0.03 };
  s.phys.addWound(st2);
  ctx.gore.addWound(st2);
  // Raw meat on both sides of the tear.
  const rr = Math.max(0.05, fit.hx * 1.4);
  s.carve(par, joint, outDir, rr, 0.015);
  s.carve(part, joint, outDir, rr, 0.015);
  ctx.gore.chunks(joint, _v.copy(outDir).applyQuaternion(s.rag.rot(par)), 6, 2.5, 1.2);
  ctx.gore.spray(joint, _v.set(0, 1, 0), 40, 3, 0.8, 1.3);
  ctx.gore.mist(joint, _v.set(0, 0.5, 0), 2);
  s.phys.note(p.id === 'head' ? 'Decapitated' : `${p.name} torn off`, 3);
  if (p.id === 'head') s.phys.die('Decapitated');
  ctx.onSever?.(s, part);
}

/**
 * Damage along a wound channel a→b (world) inside one part. `sharp` = a blade: no cavity, no
 * energy loss, cuts whatever it touches.
 */
export function resolvePath(ctx: ShotCtx, s: Subject, part: number, aW: THREE.Vector3, bW: THREE.Vector3, dir: THREE.Vector3, E0: number, ammo: Ammo | null, sharp: boolean): { Eout: number; extBleed: number; artBleed: number; bone: boolean; hit: Map<string, number> } {
  const a = s.rag.toLocal(part, aW);
  const b = s.rag.toLocal(part, bW);
  const L = a.distanceTo(b);
  const structs = s.rag.plan.structures[part]!;
  let extBleed = 0;
  let artBleed = 0;
  const hitIds = new Map<string, number>();
  let boneLoss = 0;
  let bone = false;
  const hits: { st: (typeof structs)[number]; amount: number; Es: number; sPar: number }[] = [];
  for (const st of structs) {
    const r = segSegDist(a, b, st.a, st.b);
    const depth = r.s * L;
    const Es = sharp ? E0 : E0 * Math.exp(-depth / ammo!.lambda);
    let cav = sharp ? 0.002 : ammo!.cav * Math.sqrt(Math.max(0, Es) / 1000);
    if (!sharp && ammo!.yaw) cav *= Math.min(1, 0.25 + depth / 0.08);
    if (!sharp && ammo!.expand) cav *= 1.35 - Math.min(0.35, depth * 2);
    let amount: number;
    if (st.shell) {
      // Shells (skull, ribcage, pelvis) are hit when the channel crosses into them.
      if (r.d > st.r) continue;
      // The ribcage is a lattice: a round slips between ribs about half the time.
      if (st.id === 'ribs' && !sharp && Math.random() < 0.45) continue;
      amount = 1;
    } else {
      const cord = st.kind === 'nerve' && st.id.endsWith('cord');
      // The cord sits inside the spinal canal: bone all round it, so the stretch cavity doesn't reach it —
      // only the bullet itself (or bone driven in by it) does.
      const reach = st.r + (cord ? 0.0045 : cav);
      if (r.d >= reach) continue;
      amount = Math.min(1, ((reach - r.d) / Math.max(st.r, 0.004)) * 0.6);
      if (r.d < st.r) amount = Math.max(amount, 0.6 + 0.4 * (1 - r.d / st.r));
      if (st.kind === 'organ' && !sharp && st.r > 0.025) {
        // A big organ isn't "destroyed" by a hole through it: what's lost is the channel (bullet + cavity)
        // out of the whole organ. A pistol round perforates a liver; a soft-point rifle round pulps it.
        const ch = (0.0045 + cav * (st.id === 'liver' || st.id === 'spleen' || st.id.startsWith('kidney') ? 1.7 : 1.15)) / st.r;
        amount = Math.min(amount, Math.max(0.12, Math.min(1, ch * 2.1)));
      }
      if (cord && !sharp) {
        // A vertebra in front of it: a pistol round is often stopped or turned by the bone.
        const slow = Es < 420;
        if (slow && Math.random() < 0.45) continue;
        if (slow) amount = Math.min(amount, 0.3 + Math.random() * 0.5);
      }
      if (sharp) {
        // A blade nicks bone, perforates organs and cleanly opens vessels it touches.
        if (st.kind === 'bone') amount *= 0.3;
        else if (st.kind === 'organ' || st.kind === 'brain') amount = Math.min(0.45, amount);
        else if (st.kind === 'vessel') amount = Math.max(amount, 0.7);
      }
      else amount *= Math.min(1, 0.35 + Es / 700);
    }
    hits.push({ st, amount, Es, sPar: r.s });
  }
  hits.sort((x, y) => x.sPar - y.sPar);
  for (const h of hits) {
    const Es = sharp && h.st.kind === 'bone' ? 0 : Math.max(0, h.Es - boneLoss);
    s.phys.hit(h.st, h.amount, Es);
    if (h.st.kind === 'bone' && !h.st.shell) {
      bone = true;
      boneLoss += Math.min(Es * 0.35, 120);
    } else if (h.st.kind === 'bone') boneLoss += Math.min(Es * 0.1, 40);
    hitIds.set(h.st.id, h.amount);
    // Nose and mouth bleed out of the openings (see faceHit), not the bullet hole.
    if (h.st.kind === 'vessel' && h.st.external && !h.st.emit) {
      extBleed += (h.st.bleed ?? 0) * h.amount;
      if (h.st.art) artBleed += (h.st.bleed ?? 0) * h.amount;
    }
    // A holed heart or aorta also pumps out through the wound channel.
    if (h.st.id === 'heart' || h.st.id === 'aorta') {
      extBleed += (h.st.bleed ?? 0) * h.amount * 0.3;
      artBleed += (h.st.bleed ?? 0) * h.amount * 0.3;
    } else if (!h.st.external && h.st.bleed && (h.st.kind === 'organ' || h.st.kind === 'vessel')) {
      // What bleeds inside finds the hole too: a share of it runs out of the wound.
      extBleed += h.st.bleed * h.amount * 0.08;
      if (h.st.art) artBleed += h.st.bleed * h.amount * 0.1;
    }
    if (h.st.kind === 'bone' && h.st.id !== 'ribs' && s.phys.state(h.st).broken) bone = true;
  }
  const Eout = sharp ? 0 : Math.max(0, E0 * Math.exp(-L / ammo!.lambda) - boneLoss);
  void ctx;
  void dir;
  return { Eout, extBleed, artBleed, bone, hit: hitIds };
}

/** A knife stab: a short sharp channel from the surface. */
export function stab(ctx: ShotCtx, origin: THREE.Vector3, dir: THREE.Vector3, reach = 1.7): HitInfo | null {
  const world = ctx.world.world;
  const hit = world.castRayAndGetNormal(new RAPIER.Ray(origin, dir), reach, true, undefined, groups(0xffff, 0xffff & ~GROUP.PLAYER));
  if (!hit) return null;
  const s = ctx.subjectOf(hit.collider.handle);
  const hp = origin.clone().addScaledVector(dir, hit.timeOfImpact);
  if (!s) {
    ctx.onSurface?.(hp, !!ctx.world.propOf(hit.collider.handle));
    return null;
  }
  const part = s.rag.partOfCollider(hit.collider.handle)!;
  const blade = 0.13;
  const end = hp.clone().addScaledVector(dir, blade);
  const res = resolvePath(ctx, s, part, hp, end, dir, 200, null, true);
  const n = new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
  const vis = skinPoint(s, hp.clone().addScaledVector(dir, -0.3), dir, hp);
  const w = ammoWound('stab', part, s, vis, n, 0.02, 0.09 + res.extBleed, res.artBleed > 0.12);
  if (PARTS[part]!.id === 'head') faceHit(ctx, s, res.hit, 150);
  s.carve(part, vis, n, 0.018, 0.008);
  s.phys.muscle[part] = Math.min(1, s.phys.muscle[part]! + 0.5 / s.rag.mass[part]!);
  s.phys.addWound(w);
  ctx.gore.addWound(w);
  ctx.gore.spray(hp, n, 6, 1.2, 0.4, 0.8);
  s.rag.applyImpulse(part, _v.copy(dir).multiplyScalar(18), hp);
  s.onHit(part, 300);
  ctx.onFlesh?.(hp, 200, res.bone);
  return { subject: s, part, point: hp };
}

/** Blast: shock wave + fragments + tearing off nearby limbs. */
export function explode(ctx: ShotCtx, at: THREE.Vector3, subjects: Subject[], power = 1): void {
  // Fragments.
  for (let i = 0; i < 70 * power; i++) {
    const d = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 - 0.15, Math.random() - 0.5).normalize();
    fire(ctx, at.clone().addScaledVector(d, 0.05), d, AMMO.frag, 30);
  }
  for (const s of subjects) {
    let closest = 1e9;
    for (let i = 0; i < PARTS.length; i++) {
      const p = s.rag.pos(i);
      const r = Math.max(0.35, p.distanceTo(at));
      closest = Math.min(closest, r);
      if (r > 9) continue;
      const imp = (power * 5 * s.rag.mass[i]!) / (r * r + 0.5);
      const d = p.clone().sub(at).normalize();
      d.y += 0.35;
      s.rag.applyImpulse(i, d.multiplyScalar(imp), p);
      // Overpressure: limbs torn off close to the blast.
      if (r < 1.3 * power && i > 0 && Math.random() < (1.3 * power - r) * 0.9 && !['abdomen', 'chest'].includes(PARTS[i]!.id)) sever(ctx, s, i);
    }
    if (closest < 6) {
      s.phys.concussion = Math.min(1, s.phys.concussion + (6 - closest) * 0.18 * power);
      // Blast lung and ruptured organs up close.
      if (closest < 2.5)
        for (const id of ['lungL', 'lungR', 'bowel', 'spleen', 'liver']) {
          const st = s.rag.plan.structures.flat().find((x) => x.id === id);
          if (st && Math.random() < 0.6) s.phys.hit(st, 0.3 + Math.random() * 0.4, 500, true);
        }
      s.onHit(0, 1200);
    }
  }
  for (const pr of ctx.world.props) {
    const t = pr.body.translation();
    const d = new THREE.Vector3(t.x - at.x, t.y - at.y + 0.3, t.z - at.z);
    const r = Math.max(0.5, d.length());
    if (r > 10) continue;
    const imp = (power * 900) / (r * r + 1) / 4;
    pr.body.applyImpulse({ x: (d.x / r) * imp, y: (d.y / r) * imp, z: (d.z / r) * imp }, true);
  }
}
