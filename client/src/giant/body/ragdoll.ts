/**
 * Active ragdoll: 14 rigid bodies (Rapier) built from the fitted body plan, ball joints (hinges for
 * knees and elbows) with anatomical limits enforced here, and muscles — velocity-space PD torques
 * between each part and its parent that track a target pose (an animation sampled on an invisible
 * copy of the skeleton, or hand-made overrides). Strength per part comes from the physiology.
 *
 * Standing works like most active-ragdoll games ("pinning"): while a foot is on the ground, every
 * body is pulled towards its animated world pose, weighted by its strength. Shove it far enough off
 * that pose (or take away consciousness / a leg) and it loses balance and falls as a free ragdoll.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PARTS, PART_INDEX, type BodyPlan, type PartId } from './anatomy';
import { bonesOf } from './assets';
import type { BodyShape } from './body';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

export const GROUP = { WORLD: 1, PROP: 2, PLAYER: 4, PIECE: 8 };
export const groups = (member: number, filter: number): number => ((member & 0xffff) << 16) | (filter & 0xffff);
/** Ray / shape queries that only see the static world and props. */
export const WORLD_ONLY = groups(0xffff, GROUP.WORLD | GROUP.PROP);

/** Debug switches (window.__bw.DEBUG). */
export const DEBUG = { noSelf: false, noClear: false, noMuscle: false, noBalance: false, noLimits: false, limK: 1, only: '', upK: 0.8, react: 1, armG: 0.4, armKp: 12, armPin: 1, gComp: 1 };

const TOTAL_MASS = 75;
/** How far a relaxed, hanging upper arm sits out from the body (rad). */
const ARM_HANG = 0.2;
/** How strongly each part is pinned to the animation while standing. */
const PIN_W = PARTS.map((p) => ({ pelvis: 1, abdomen: 0.8, chest: 0.8, head: 0.5, uarm: 0.3, farm: 0.25, thigh: 0.6, shin: 0.7, foot: 1 })[p.id.replace(/[LR]$/, '')] ?? 0.5);
const H = 1 / 120;
/** Parts whose muscles also hold up their own weight (and what hangs off them): head and arms. */
const GC_SUB: (number[] | null)[] = PARTS.map((p, i) =>
  /^(head|uarm|farm)/.test(p.id) ? [i, ...PARTS.flatMap((q, k) => (q.parent === p.id ? [k] : []))] : null,
);
/** Strongest torque each joint's muscles can make (N·m). */
const TMAX: Record<string, number> = { abdomen: 260, chest: 240, head: 45, uarm: 90, farm: 60, thigh: 320, shin: 260, foot: 110 };
const tmaxOf = (id: string): number => TMAX[id] ?? TMAX[id.replace(/[LR]$/, '')] ?? 100;

const _q = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _q3 = new THREE.Quaternion(),
  _v = new THREE.Vector3(),
  _v2 = new THREE.Vector3(),
  _v3 = new THREE.Vector3(),
  _m = new THREE.Matrix4(),
  _m2 = new THREE.Matrix4(),
  _s = new THREE.Vector3();

const qOf = (r: RAPIER.Rotation, out = new THREE.Quaternion()): THREE.Quaternion => out.set(r.x, r.y, r.z, r.w);
const vOf = (r: RAPIER.Vector, out = new THREE.Vector3()): THREE.Vector3 => out.set(r.x, r.y, r.z);

let slotCounter = 0;
const _ch = new THREE.Vector3(),
  _ch2 = new THREE.Vector3(),
  _ch3 = new THREE.Vector3(),
  _ch4 = new THREE.Vector3(),
  _ch5 = new THREE.Vector3(),
  _ch6 = new THREE.Vector3(),
  _chq = new THREE.Quaternion(),
  _chq2 = new THREE.Quaternion(),
  _chq3 = new THREE.Quaternion();

const isLeg = (i: number): boolean => /^(thigh|shin|foot)/.test(PARTS[i]!.id);
/** Left-leg part against right-leg part. */
const LEG_PAIR = new Uint8Array(PARTS.length * PARTS.length).map((_, k) => {
  const a = Math.floor(k / PARTS.length),
    b = k % PARTS.length;
  return isLeg(a) && isLeg(b) && PARTS[a]!.side !== PARTS[b]!.side ? 1 : 0;
});

/** Which ragdoll and part every subject collider belongs to (for the self-collision filter). */
const OWNER = new Map<number, { rag: Ragdoll; part: number }>();

/**
 * Contact filter for the physics step: a body's own parts collide with each other (an arm can't pass
 * through the chest, legs can't cross through each other) — except pairs that share a joint or sit
 * inside each other in the rest pose (hip ball in the belly), which the joints hold together instead.
 */
export const RAG_HOOKS: RAPIER.PhysicsHooks = {
  filterContactPair(c1, c2) {
    const a = OWNER.get(c1),
      b = OWNER.get(c2);
    if (!a || !b || a.rag !== b.rag) return RAPIER.SolverFlags.COMPUTE_IMPULSE;
    return a.rag.selfCollides(a.part, b.part) ? RAPIER.SolverFlags.COMPUTE_IMPULSE : null;
  },
  filterIntersectionPair() {
    return true;
  },
};

/** Samples an animation on an invisible copy of the skeleton → target body rotations. */
export class Animator {
  readonly root: THREE.Object3D;
  readonly mixer: THREE.AnimationMixer;
  private bones: Map<string, THREE.Bone>;
  private action: THREE.AnimationAction | null = null;
  private base: THREE.Vector3;
  clip = '';
  constructor(private plan: BodyPlan) {
    this.root = cloneSkinned(plan.template.scene);
    this.root.traverse((n) => ((n as THREE.Mesh).isMesh ? (n.visible = false) : null));
    this.bones = bonesOf(this.root);
    this.mixer = new THREE.AnimationMixer(this.root);
    this.base = this.root.position.clone();
  }
  /** Stand the invisible skeleton at a world position (feet on it). */
  place(pos: THREE.Vector3): void {
    this.root.position.copy(this.base).add(pos);
  }
  play(name: string, fade = 0.3, speed = 1): void {
    const clip = this.plan.template.clips.get(name);
    if (!clip || name === this.clip) {
      if (this.action) this.action.timeScale = speed;
      return;
    }
    const a = this.mixer.clipAction(clip);
    a.reset().setEffectiveTimeScale(speed).setEffectiveWeight(1).play();
    if (this.action) a.crossFadeFrom(this.action, fade, false);
    this.action = a;
    this.clip = name;
  }
  /** Advance and write each part's target world rotation (body frame = bind world frame). */
  sample(dt: number, yaw: number, out: THREE.Quaternion[]): void {
    this.root.quaternion.setFromAxisAngle(_v.set(0, 1, 0), yaw);
    this.mixer.update(dt);
    this.root.updateMatrixWorld(true);
    this.fitLegs();
    if (!DEBUG.noClear) this.clearHips();
    PARTS.forEach((_p, i) => {
      const fit = this.plan.fits[i]!;
      const b = this.bones.get(fit.bones[0]?.name ?? '');
      if (!b) return;
      b.matrixWorld.decompose(_v, _q, _s);
      out[i]!.copy(_q).multiply(_q2.copy(fit.bones[0]!.q).invert());
    });
  }
  /**
   * The shared clips put the feet (IK bones) where the casual model's feet go. On a model with longer
   * thighs that leaves the foot ~10 cm up the shin — the ragdoll then drives its shins into the floor
   * and breaks its own ankles. Put each foot one real shin-length from the knee, along the clip's
   * shin direction, and lift the whole skeleton by the average drop so the feet stay on the ground.
   */
  private fitLegs(): void {
    let lift = 0,
      n = 0;
    for (const [sh, ft] of [['shinL', 'footL'], ['shinR', 'footR']] as const) {
      const si = PART_INDEX.get(sh)!,
        fi = PART_INDEX.get(ft)!;
      const kb = this.bones.get(this.plan.fits[si]!.bones[0]?.name ?? '');
      const fb = this.bones.get(this.plan.fits[fi]!.bones[0]?.name ?? '');
      if (!kb || !fb || !fb.parent) continue;
      const L = this.plan.fits[fi]!.origin.distanceTo(this.plan.fits[si]!.origin);
      const K = _ch.setFromMatrixPosition(kb.matrixWorld);
      const A = _ch2.setFromMatrixPosition(fb.matrixWorld);
      const d = A.distanceTo(K);
      if (d < 1e-4 || Math.abs(d - L) < 0.004) continue;
      const A2 = _ch3.copy(A).sub(K).multiplyScalar(L / d).add(K);
      lift += A.y - A2.y;
      n++;
      fb.position.add(fb.parent.worldToLocal(A2).sub(fb.parent.worldToLocal(A)));
    }
    if (!n) return;
    this.root.position.y += lift / n;
    this.root.updateMatrixWorld(true);
  }

  /**
   * Hanging arms hang: the clips were made for another skeleton, and on this one (rest pose an A-pose)
   * they leave the upper arms ~30° out from the body like a gunslinger. A relaxed arm hangs ~12° out,
   * the hand by the side of the thigh. Swing each hanging upper arm in (or out) to that in the body's
   * frontal plane, keeping its forward / back swing, and carry the forearm along.
   */
  private clearHips(): void {
    const pel = this.bones.get(this.plan.fits[0]!.bones[0]?.name ?? '');
    if (!pel) return;
    const c = _ch.setFromMatrixPosition(pel.matrixWorld);
    let moved = false;
    for (const id of ['uarmL', 'uarmR']) {
      const i = PART_INDEX.get(id as PartId)!;
      const f = this.plan.fits[i]!;
      const b = this.bones.get(f.bones[0]?.name ?? '');
      const fb = this.bones.get(this.plan.fits[PART_INDEX.get(id.replace('uarm', 'farm') as PartId)!]!.bones[0]?.name ?? '');
      if (!b || !fb || !b.parent) continue;
      const sh = _ch2.setFromMatrixPosition(b.matrixWorld);
      const d = _ch3.setFromMatrixPosition(fb.matrixWorld).sub(sh).normalize();
      if (d.y > -0.4) continue; // only arms hanging down
      const out = _ch4.subVectors(sh, c).setY(0);
      if (out.lengthSq() < 1e-6) continue;
      out.normalize();
      const fwd = _ch6.set(-out.z, 0, out.x);
      const dO = d.dot(out),
        dF = d.dot(fwd);
      const m = Math.hypot(dO, d.y);
      const side = Math.atan2(dO, -d.y);
      const k = Math.min(1, (-d.y - 0.4) / 0.35);
      const want = side + (ARM_HANG - side) * k;
      const d2 = _ch5.copy(out).multiplyScalar(m * Math.sin(want)).addScaledVector(fwd, dF);
      d2.y = -m * Math.cos(want);
      const R = _chq.setFromUnitVectors(d, d2.normalize());
      b.matrixWorld.decompose(_ch5, _chq2, _ch6);
      const pq = b.parent.getWorldQuaternion(_chq3);
      b.quaternion.copy(pq.invert().multiply(R.multiply(_chq2)));
      moved = true;
    }
    if (moved) this.root.updateMatrixWorld(true);
  }

  /** World position of a part's joint in the current animation pose. */
  jointPos(i: number, out: THREE.Vector3): THREE.Vector3 {
    const b = this.bones.get(this.plan.fits[i]!.bones[0]?.name ?? '');
    return b ? out.setFromMatrixPosition(b.matrixWorld) : out.set(0, 0, 0);
  }
}


export class Ragdoll {
  readonly plan: BodyPlan;
  readonly bodies: RAPIER.RigidBody[] = [];
  readonly colliders: RAPIER.Collider[] = [];
  readonly joints: (RAPIER.ImpulseJoint | null)[] = [];
  readonly mass: number[] = [];
  /** Arm muscle effort multiplier (1 = relaxed tracking; more while deliberately holding a pose). */
  readonly armBoost = new Float32Array(PARTS.length).fill(1);
  /** Share of each part's weight the standing pins carried last step. */
  private carry = new Float32Array(PARTS.length);
  /** Actual collider inertia, refreshed in world space before applying any control impulses. */
  private invI = PARTS.map(() => new THREE.Matrix3());
  private ownI = PARTS.map(() => new THREE.Matrix3());
  readonly slotBit: number;
  readonly collisionGroups: number;
  /** Per-part muscle strength (0..1) — set every frame by the subject. */
  readonly strength = new Float32Array(PARTS.length).fill(1);
  /** Target body rotations in world space (from the animator, then overrides). */
  readonly targetW: THREE.Quaternion[] = PARTS.map(() => new THREE.Quaternion());
  /** Optional per-part overrides of the target, world space, with blend weight. */
  readonly override: { q: THREE.Quaternion; w: number }[] = PARTS.map(() => ({ q: new THREE.Quaternion(), w: 0 }));
  private readonly eff: THREE.Quaternion[] = PARTS.map(() => new THREE.Quaternion());
  /** Standing assist (0 = pure ragdoll). */
  balance = 1;
  /** Heading for the standing assist. */
  yaw = 0;
  standHeight: number;
  /** Ground height under the subject (last query). */
  ground = 0;
  supported = false;
  /** On the floor in a posture (kneeling, all fours, sitting): any part near the floor counts as support. */
  floorPose = false;
  /** Animated world position of each part's joint (set every frame by the subject). */
  readonly targetP: THREE.Vector3[] = PARTS.map(() => new THREE.Vector3());
  /** Velocity of the animation's root (walking). */
  readonly anchorVel = new THREE.Vector3();
  readonly prevVel: THREE.Vector3[] = PARTS.map(() => new THREE.Vector3());
  /** Largest sudden speed change per part since last read (impacts). */
  readonly jolt = new Float32Array(PARTS.length);
  readonly contact = new Uint8Array(PARTS.length);
  readonly severed = new Uint8Array(PARTS.length);
  /** Wrecked joints (0..1): the limits give — a shattered knee bends the wrong way. */
  readonly loose = new Float32Array(PARTS.length);
  /**
   * How much each part's position pin is released (0 = held at targetP, 1 = free) — set by the
   * subject: a posed limb isn't where the animation has it, but a stepping leg's targetP is exact.
   */
  readonly pinFade = new Float32Array(PARTS.length);
  /** Fastest horizontal centre-of-mass velocity seen over the physics steps since last taken (shoves). */
  readonly peakV = new THREE.Vector3();
  /** Horizontal pin strength (1 normal; less while staggering, so a shove carries the body). */
  hSoft = 1;
  private world: RAPIER.World;
  private handleToPart = new Map<number, number>();
  time = 0;

  /** Pairs of own parts that collide (row-major PARTS × PARTS). */
  private self = new Uint8Array(PARTS.length * PARTS.length);

  selfCollides(a: number, b: number): boolean {
    const k = a * PARTS.length + b;
    // On his feet the walk animation keeps the legs apart; leg-on-leg contacts there only make the
    // feet catch on each other mid-stride. Once he's down they're solid again.
    if (DEBUG.noSelf || (this.balance > 0.3 && LEG_PAIR[k])) return false;
    return this.self[k] === 1;
  }

  constructor(world: RAPIER.World, plan: BodyPlan, pose: { pos: THREE.Vector3; rot: THREE.Quaternion }[], shape?: BodyShape) {
    this.world = world;
    this.plan = plan;
    this.slotBit = 1 << (4 + (slotCounter++ % 12));
    // Own slot included: self-collision is decided pair by pair in RAG_HOOKS.
    this.collisionGroups = groups(this.slotBit, 0xffff);
    if (shape) this.buildSelfPairs(shape, pose);
    this.standHeight = plan.fits[0]!.origin.y;
    // Bodies.
    PARTS.forEach((p, i) => {
      const fit = plan.fits[i]!;
      const m = TOTAL_MASS * p.mass * (plan.height / 1.78) ** 3;
      this.mass.push(m);
      const ps = pose[i]!;
      const bd = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(ps.pos.x, ps.pos.y, ps.pos.z)
        .setRotation({ x: ps.rot.x, y: ps.rot.y, z: ps.rot.z, w: ps.rot.w })
        .setLinearDamping(0.05)
        .setAngularDamping(0.8)
        // Extra passes apply to the connected skeleton, keeping joints together on hard landings.
        .setAdditionalSolverIterations(i === 0 ? 4 : 0)
        .setCcdEnabled(true);
      const body = world.createRigidBody(bd);
      let cd: RAPIER.ColliderDesc | null = shape ? hullOf(shape, i, plan) : null;
      if (cd) {
        // The visible body's own shape (a convex hull just inside the skin).
      } else if (fit.box) {
        const r = Math.min(0.02, fit.box.half.x * 0.4, fit.box.half.z * 0.4);
        cd = RAPIER.ColliderDesc.roundCuboid(fit.box.half.x - r, fit.box.half.y - r, fit.box.half.z - r, r);
        _m.makeBasis(fit.ax, fit.axis, fit.az);
        _q.setFromRotationMatrix(_m);
        cd.setTranslation(fit.box.center.x, fit.box.center.y, fit.box.center.z).setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w });
      } else {
        const c = fit.capsule!;
        const half = c.a.distanceTo(c.b) / 2;
        cd = half > 0.005 ? RAPIER.ColliderDesc.capsule(half, c.r) : RAPIER.ColliderDesc.ball(c.r);
        _v.addVectors(c.a, c.b).multiplyScalar(0.5);
        _q.setFromUnitVectors(_v2.set(0, 1, 0), _v3.subVectors(c.b, c.a).normalize().lengthSq() > 0.5 ? _v3 : fit.axis);
        cd.setTranslation(_v.x, _v.y, _v.z).setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w });
      }
      cd.setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS);
      // A few mm of contact margin: touching parts rest against each other instead of sinking in.
      if (shape) cd.setContactSkin(0.004);
      cd.setMass(m)
        .setFriction(p.id.startsWith('foot') ? 1.1 : 0.7)
        .setRestitution(0.02)
        .setCollisionGroups(this.collisionGroups)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(m * 9.81 * 2.5);
      const col = world.createCollider(cd, body);
      this.handleToPart.set(col.handle, i);
      OWNER.set(col.handle, { rag: this, part: i });
      if (!shape)
        for (const e of fit.extra ?? []) {
        const half = e.a.distanceTo(e.b) / 2;
        _v.addVectors(e.a, e.b).multiplyScalar(0.5);
        _q.setFromUnitVectors(_v2.set(0, 1, 0), _v3.subVectors(e.b, e.a).normalize());
        const xd = RAPIER.ColliderDesc.capsule(half, e.r)
          .setTranslation(_v.x, _v.y, _v.z)
          .setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w })
          .setMass(0.001)
          .setFriction(0.7)
          .setCollisionGroups(this.collisionGroups)
          .setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS);
        const xc = world.createCollider(xd, body);
        this.handleToPart.set(xc.handle, i);
        OWNER.set(xc.handle, { rag: this, part: i });
      }
      this.bodies.push(body);
      this.colliders.push(col);
    });
    // Joints (anchors in each body's bind frame — identical frames, so anchors are plain offsets).
    PARTS.forEach((p, i) => {
      if (!p.parent) {
        this.joints.push(null);
        return;
      }
      const pi = PART_INDEX.get(p.parent)!;
      const a1 = _v.subVectors(plan.fits[i]!.origin, plan.fits[pi]!.origin);
      const anchor1 = { x: a1.x, y: a1.y, z: a1.z };
      let jd: RAPIER.JointData;
      if (p.limit?.kind === 'hinge') {
        const ax = this.hingeAxis(i);
        jd = RAPIER.JointData.revolute(anchor1, { x: 0, y: 0, z: 0 }, { x: ax.x, y: ax.y, z: ax.z });
      } else jd = RAPIER.JointData.spherical(anchor1, { x: 0, y: 0, z: 0 });
      const j = world.createImpulseJoint(jd, this.bodies[pi]!, this.bodies[i]!, true);
      j.setContactsEnabled(false);
      if (p.limit?.kind === 'hinge') (j as RAPIER.RevoluteImpulseJoint).setLimits(-0.02, p.limit.max);
      this.joints.push(j);
    });
    PARTS.forEach((_, i) => this.targetW[i]!.copy(pose[i]!.rot));
  }

  /**
   * Which of the body's own parts may collide: not parts joined to each other, and not parts that
   * already overlap in the pose they're created in (hip balls inside the belly, shoulder balls inside the chest).
   */
  private buildSelfPairs(shape: BodyShape, pose: { pos: THREE.Vector3; rot: THREE.Quaternion }[]): void {
    const n = PARTS.length;
    const p = new THREE.Vector3();
    const inv = pose.map((x) => x.rot.clone().invert());
    const overlaps = (a: number, b: number): boolean => {
      for (let iv = 0; iv <= 14; iv++)
        for (let ip = 0; ip < 20; ip++) {
          shape.surf(a, (ip / 20) * Math.PI * 2, iv / 14, p).applyQuaternion(pose[a]!.rot).add(pose[a]!.pos);
          p.sub(pose[b]!.pos).applyQuaternion(inv[b]!);
          const r = shape.param(b, p);
          if (r.v >= 0 && r.v <= 1 && r.rad < r.R + 0.006) return true;
        }
      return false;
    };
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++) {
        const pa = PARTS[a]!,
          pb = PARTS[b]!;
        const joined = pa.parent === pb.id || pb.parent === pa.id;
        const ok = !joined && !overlaps(a, b) && !overlaps(b, a);
        this.self[a * n + b] = this.self[b * n + a] = ok ? 1 : 0;
      }
  }

  private hingeAxis(i: number): THREE.Vector3 {
    const p = PARTS[i]!;
    const lim = p.limit as { kind: 'hinge'; flex: [number, number, number] };
    const d = this.plan.fits[i]!.axis;
    return new THREE.Vector3().crossVectors(d, new THREE.Vector3(...lim.flex).normalize()).normalize();
  }

  partOfCollider(handle: number): number | undefined {
    return this.handleToPart.get(handle);
  }

  /** Body world transform of a part. */
  rot(i: number, out = new THREE.Quaternion()): THREE.Quaternion {
    return qOf(this.bodies[i]!.rotation(), out);
  }
  pos(i: number, out = new THREE.Vector3()): THREE.Vector3 {
    return vOf(this.bodies[i]!.translation(), out);
  }
  /** Body-frame point → world. */
  toWorld(i: number, local: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(local).applyQuaternion(this.rot(i, _q3)).add(this.pos(i, _v3));
  }
  toLocal(i: number, world: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(world).sub(this.pos(i, _v3)).applyQuaternion(this.rot(i, _q3).invert());
  }
  dirToLocal(i: number, world: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(world).applyQuaternion(this.rot(i, _q3).invert());
  }
  /** World centre of mass (approx: mass-weighted part positions). */
  com(out = new THREE.Vector3()): THREE.Vector3 {
    out.set(0, 0, 0);
    let M = 0;
    this.bodies.forEach((b, i) => {
      if (this.severed[i] && this.severedFromRoot(i)) return;
      const t = b.translation();
      out.x += t.x * this.mass[i]!;
      out.y += t.y * this.mass[i]!;
      out.z += t.z * this.mass[i]!;
      M += this.mass[i]!;
    });
    return out.divideScalar(M || 1);
  }
  comVel(out = new THREE.Vector3()): THREE.Vector3 {
    out.set(0, 0, 0);
    let M = 0;
    this.bodies.forEach((b, i) => {
      if (this.severedFromRoot(i)) return;
      const v = b.linvel();
      out.x += v.x * this.mass[i]!;
      out.y += v.y * this.mass[i]!;
      out.z += v.z * this.mass[i]!;
      M += this.mass[i]!;
    });
    return out.divideScalar(M || 1);
  }
  /** Is this part cut off from the pelvis? */
  severedFromRoot(i: number): boolean {
    let k: number | null = i;
    while (k !== null) {
      if (this.severed[k]) return true;
      const par: PartId | null = PARTS[k]!.parent;
      k = par ? PART_INDEX.get(par)! : null;
    }
    return false;
  }

  applyImpulse(i: number, imp: THREE.Vector3, at: THREE.Vector3): void {
    this.bodies[i]!.applyImpulseAtPoint({ x: imp.x, y: imp.y, z: imp.z }, { x: at.x, y: at.y, z: at.z }, true);
  }

  /** Own inertia tensor (world) applied to a vector: the impulse that changes the body's spin by `w`. */
  private ownJ(i: number, w: THREE.Vector3): THREE.Vector3 {
    return w.applyMatrix3(this.ownI[i]!);
  }
  private addInvI(i: number, e: number[]): void {
    const inv = this.invI[i]!.elements;
    for (let k = 0; k < 9; k++) e[k] += inv[k]!;
  }
  /**
   * K = I_child⁻¹ + I_parent⁻¹ (world tensors): how much the joint's relative spin changes per unit of
   * an angular impulse pair (+J child, −J parent). The muscles must solve J = K⁻¹·Δω with the full
   * tensor — a scalar inertia along Δω over-drives the thin axis (a forearm's twist inertia is ~20×
   * smaller than its bend inertia), which made the arms flail and spin.
   */
  private pairK(i: number, pi: number): THREE.Matrix3 {
    const e = _K.elements;
    e.fill(0);
    this.addInvI(i, e);
    this.addInvI(pi, e);
    return _K;
  }

  private torque(i: number, j: THREE.Vector3): void {
    this.bodies[i]!.applyTorqueImpulse({ x: j.x, y: j.y, z: j.z }, true);
  }

  /** Muscles, joint limits and balance — call before every physics step. */
  control(): void {
    this.time += H;
    for (let i = 0; i < PARTS.length; i++) {
      // Rapier's matrix is a view into scratch memory: copy it before the next physics query.
      // A capsule approximation here over-corrects the thin axes of feet and fitted convex hulls.
      const a = this.bodies[i]!.effectiveWorldInvInertia();
      this.invI[i]!.set(a.m11, a.m12, a.m13, a.m21, a.m22, a.m23, a.m31, a.m32, a.m33);
      this.ownI[i]!.copy(this.invI[i]!).invert();
      const lim = PARTS[i]!.limit;
      if (lim?.kind === 'hinge' && this.joints[i]) {
        (this.joints[i] as RAPIER.RevoluteImpulseJoint).setLimits(
          DEBUG.noLimits ? -Math.PI : -0.02 - 0.4 * this.loose[i]!,
          DEBUG.noLimits ? Math.PI : lim.max,
        );
      }
    }
    {
      // Track the shove: the standing pins brake the body within a few steps, so a per-frame look
      // at the velocity would miss it.
      let vx = 0,
        vz = 0,
        M = 0;
      for (let i = 0; i < PARTS.length; i++) {
        if (this.severed[i]) continue;
        const v = this.bodies[i]!.linvel();
        vx += v.x * this.mass[i]!;
        vz += v.z * this.mass[i]!;
        M += this.mass[i]!;
      }
      vx /= M;
      vz /= M;
      if (vx * vx + vz * vz > this.peakV.x * this.peakV.x + this.peakV.z * this.peakV.z) this.peakV.set(vx, 0, vz);
    }
    for (let i = 0; i < PARTS.length; i++) {
      const b = this.bodies[i]!;
      const v = b.linvel();
      this.prevVel[i]!.set(v.x, v.y, v.z);
    }
    const qc = _q,
      qp = _q2,
      qerr = _q3;
    // Effective targets (animation blended with overrides).
    for (let i = 0; i < PARTS.length; i++) {
      const ov = this.override[i]!;
      this.eff[i]!.copy(this.targetW[i]!);
      if (ov.w > 0) this.eff[i]!.slerp(ov.q, Math.min(1, ov.w));
      if (i && !this.severed[i] && !DEBUG.noLimits) this.constrainTarget(i);
    }
    for (let i = 1; i < PARTS.length; i++) {
      if (this.severed[i]) continue;
      const p = PARTS[i]!;
      const pi = PART_INDEX.get(p.parent!)!;
      const bc = this.bodies[i]!,
        bp = this.bodies[pi]!;
      qOf(bc.rotation(), qc);
      qOf(bp.rotation(), qp);
      const wc = bc.angvel(),
        wp = bp.angvel();
      const relW = _v.set(wc.x - wp.x, wc.y - wp.y, wc.z - wp.z);
      // ── Muscles: drive the relative rotation towards the target.
      const str = this.strength[i]!;
      if (str > 0.001 && !DEBUG.noMuscle) {
        // Target relative rotation = targetParent⁻¹ · targetChild, applied to the actual parent.
        const want = _m2Q.copy(this.eff[pi]!).invert().multiply(this.eff[i]!);
        // Error in world: (qp · want) · qc⁻¹
        qerr.copy(qp).multiply(want).multiply(_q5.copy(qc).invert());
        if (qerr.w < 0) qerr.set(-qerr.x, -qerr.y, -qerr.z, -qerr.w);
        const s = Math.sqrt(1 - Math.min(1, qerr.w * qerr.w));
        const ang = 2 * Math.acos(Math.min(1, qerr.w));
        const axis = s > 1e-5 ? _v2.set(qerr.x / s, qerr.y / s, qerr.z / s) : _v2.set(0, 0, 0);
        const arm = p.id.startsWith('uarm') || p.id.startsWith('farm');
        const bo = this.armBoost[i]!;
        const kp = arm ? DEBUG.armKp * bo : 16;
        const dw = _v3.copy(axis).multiplyScalar(ang * kp).sub(relW);
        const J = dw.applyMatrix3(_Ki.copy(this.pairK(i, pi)).invert()).multiplyScalar((arm ? Math.min(0.85, DEBUG.armG * bo) : 0.9) * str);
        const max = tmaxOf(p.id) * H * str;
        const jl = J.length();
        if (jl > max) J.multiplyScalar(max / jl);
        this.torque(i, J);
        // While balancing, the hips don't take the legs' full reaction (the assist stands in for the
        // stabilising muscles of the trunk that a 14-body ragdoll doesn't have).
        this.torque(pi, J.negate().multiplyScalar(pi === 0 && p.id.startsWith('thigh') ? 1 - (1 - DEBUG.react) * this.balance : 1));
        // Holding the limb up against gravity (what the pins don't already carry).
        const sub = GC_SUB[i];
        if (sub && DEBUG.gComp > 0) {
          const jp = bc.translation();
          const tau = _t1.set(0, 0, 0);
          for (const k of sub) {
            if (k !== i && this.severed[k]) continue;
            const c = this.bodies[k]!.worldCom();
            const mg = this.bodies[k]!.mass() * (1 - this.carry[k]!) * 9.81;
            tau.x -= (c.z - jp.z) * mg;
            tau.z += (c.x - jp.x) * mg;
          }
          tau.multiplyScalar(H * str * DEBUG.gComp);
          this.torque(i, tau);
          this.torque(pi, tau.negate());
        }
        relW.set(wc.x - wp.x, wc.y - wp.y, wc.z - wp.z);
      }
      // ── Joint limits (always on, alive or not).
      if (p.limit && !DEBUG.noLimits && (!DEBUG.only || DEBUG.only.split(',').some((k) => p.id.startsWith(k) || p.limit!.kind === k))) this.limit(i, pi, qp, qc, relW);
    }
    this.carry.fill(0);
    if (this.balance > 0.01 && !DEBUG.noBalance) this.pinStep();
  }

  /** Retargeted animations and IK must not ask muscles/pins to fight the anatomical stops. */
  private constrainTarget(i: number): void {
    const p = PARTS[i]!, lim = p.limit;
    if (!lim) return;
    const parent = this.eff[PART_INDEX.get(p.parent!)!]!;
    const rel = _q6.copy(parent).invert().multiply(this.eff[i]!);
    if (rel.w < 0) rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
    const axis = lim.kind === 'hinge' ? this.hingeAxis(i) : this.plan.fits[i]!.axis;
    const angle = 2 * Math.atan2(rel.x * axis.x + rel.y * axis.y + rel.z * axis.z, rel.w);
    if (lim.kind === 'hinge') {
      rel.setFromAxisAngle(axis, THREE.MathUtils.clamp(angle, -0.02 - 0.4 * this.loose[i]!, lim.max));
    } else {
      const twist = lim.twist + 0.8 * this.loose[i]!;
      // Remove just the excess twist on the right, preserving the bone's pointing direction.
      rel.multiply(_q5.setFromAxisAngle(axis, THREE.MathUtils.clamp(angle, -twist, twist) - angle));
      const dir = _v5.copy(axis).applyQuaternion(rel);
      const center = lim.center ? _v6.set(...lim.center).normalize() : _v6.copy(axis);
      const swing = Math.acos(THREE.MathUtils.clamp(dir.dot(center), -1, 1));
      const cone = lim.cone + 0.6 * this.loose[i]!;
      if (swing > cone) {
        const correction = _v7.crossVectors(dir, center);
        if (correction.lengthSq() > 1e-8) rel.premultiply(_q5.setFromAxisAngle(correction.normalize(), swing - cone));
      }
    }
    this.eff[i]!.copy(parent).multiply(rel).normalize();
  }

  private limit(i: number, pi: number, qp: THREE.Quaternion, qc: THREE.Quaternion, relW: THREE.Vector3): void {
    const lim = PARTS[i]!.limit!;
    const rel = _q6.copy(qp).invert().multiply(qc); // child in parent frame
    const k = 55;
    const push = (axisWorld: THREE.Vector3, err: number): void => {
      // Rotate the child about axisWorld by err (and stop it moving the wrong way).
      const w = relW.dot(axisWorld);
      const want = err * k;
      if (w >= want) return;
      const kk = _t1.copy(axisWorld).applyMatrix3(this.pairK(i, pi)).dot(axisWorld);
      const J = _v4.copy(axisWorld).multiplyScalar(((want - w) / kk) * 0.95 * DEBUG.limK);
      this.torque(i, J);
      this.torque(pi, J.negate());
    };
    if (lim.kind === 'hinge') {
      const a = this.hingeAxis(i);
      // Twist about the hinge axis = flex angle.
      let th = 2 * Math.atan2(rel.x * a.x + rel.y * a.y + rel.z * a.z, rel.w);
      if (th > Math.PI) th -= 2 * Math.PI;
      if (th < -Math.PI) th += 2 * Math.PI;
      const aw = _v5.copy(a).applyQuaternion(qp);
      const lo = -0.02 - 0.4 * this.loose[i]!;
      if (th < lo) push(aw, lo - th);
      else if (th > lim.max) push(aw.negate(), th - lim.max);
      return;
    }
    const d = this.plan.fits[i]!.axis;
    const dir = _v5.copy(d).applyQuaternion(rel);
    const c = lim.center ? _v6.set(...lim.center).normalize() : _v6.copy(d);
    const cosA = Math.min(1, Math.max(-1, dir.dot(c)));
    const ang = Math.acos(cosA);
    const cone = lim.cone + 0.6 * this.loose[i]!;
    if (ang > cone) {
      const ax = _v7.crossVectors(dir, c);
      if (ax.lengthSq() > 1e-8) push(ax.normalize().applyQuaternion(qp), ang - cone);
    }
    // Twist about the bone's own axis.
    let tw = 2 * Math.atan2(rel.x * d.x + rel.y * d.y + rel.z * d.z, rel.w);
    if (tw > Math.PI) tw -= 2 * Math.PI;
    if (tw < -Math.PI) tw += 2 * Math.PI;
    const twist = lim.twist + 0.8 * this.loose[i]!;
    if (Math.abs(tw) > twist) {
      const aw = _v7.copy(d).applyQuaternion(qc).multiplyScalar(-Math.sign(tw));
      push(aw, Math.abs(tw) - twist);
    }
  }

  private footIdx = [PART_INDEX.get('footL')!, PART_INDEX.get('footR')!];

  /** Free distance along a ray through the static world and props (up to `dist`). */
  clearAhead(from: THREE.Vector3, dir: THREE.Vector3, dist: number): number {
    const hit = this.world.castRay(new RAPIER.Ray(from, dir), dist, true, undefined, WORLD_ONLY);
    return hit ? hit.timeOfImpact : dist;
  }

  /** Probe the ground under a point (world/props only). */
  groundAt(x: number, y: number, z: number, maxDrop = 3): number | null {
    const hit = this.world.castRay(new RAPIER.Ray({ x, y, z }, { x: 0, y: -1, z: 0 }), maxDrop, true, undefined, WORLD_ONLY);
    return hit ? y - hit.timeOfImpact : null;
  }

  /**
   * Standing: every body is pulled towards its animated world pose (position of its joint and its
   * rotation), weighted per part and by its strength. Impulses use each body's own mass / inertia so
   * the solver's first response matches (stable at any weight). Hits shove parts off the pose and the
   * pins pull them back; shove the pelvis far enough off and the subject loses balance (see Subject).
   */
  private pinStep(): void {
    const k = this.balance;
    const fL = this.bodies[this.footIdx[0]!]!.translation();
    const fR = this.bodies[this.footIdx[1]!]!.translation();
    const gL = this.severed[this.footIdx[0]!] ? null : this.groundAt(fL.x, fL.y + 0.3, fL.z, 1);
    const gR = this.severed[this.footIdx[1]!] ? null : this.groundAt(fR.x, fR.y + 0.3, fR.z, 1);
    const onL = gL !== null && fL.y - gL < 0.18;
    const onR = gR !== null && fR.y - gR < 0.18;
    this.supported = onL || onR;
    // Getting up / sitting: knees, hands, backside on the floor carry the body as well as the feet.
    if (!this.supported && this.floorPose) {
      let lo = Infinity;
      for (let i = 0; i < PARTS.length; i++) if (!this.severedFromRoot(i)) lo = Math.min(lo, this.bodies[i]!.translation().y);
      this.supported = lo - this.ground < 0.32;
    }
    if (gL !== null || gR !== null) this.ground = Math.max(gL ?? -1e9, gR ?? -1e9);
    // Without a foot on the ground, the pins only hold the pose (no hand of god).
    const support = this.supported ? 1 : 0.12;
    const av = this.anchorVel;
    for (let i = 0; i < PARTS.length; i++) {
      if (this.severedFromRoot(i)) continue;
      const st = this.strength[i]!;
      // A limb with no strength (wrecked joint, cut nerve) isn't held by the animation: it hangs.
      const w = k * PIN_W[i]! * (i >= 4 && i <= 7 ? DEBUG.armPin : 1) * (st < 0.2 ? st * 2.25 : Math.min(1, 0.25 + st)) * support;
      if (w < 0.005) continue;
      this.carry[i] = w;
      const b = this.bodies[i]!;
      const p = b.translation(),
        v = b.linvel(),
        t = this.targetP[i]!;
      const m = this.mass[i]!;
      // Linear: velocity towards the target (gravity carried).
      // (A posed arm/head isn't where the animation has it: its position pin fades with the pose.)
      const wl = i >= 3 ? w * (1 - Math.min(1, this.pinFade[i]!)) : w;
      const J = _v.set(av.x + (t.x - p.x) * 12 - v.x, av.y + (t.y - p.y) * 12 - v.y, av.z + (t.z - p.z) * 12 - v.z).multiplyScalar(m * 0.3 * wl);
      // Soft sideways (a shove or a bullet moves the body), firm vertically (it carries its weight).
      const capH = m * 9 * H * w * this.hSoft,
        jh = Math.hypot(J.x, J.z);
      if (jh > capH) {
        J.x *= capH / jh;
        J.z *= capH / jh;
      }
      J.y = Math.max(-m * 20 * H * w, Math.min(m * 30 * H * w, J.y)) + m * 9.81 * H * w;
      b.applyImpulse({ x: J.x, y: J.y, z: J.z }, true);
      // Angular.
      qOf(b.rotation(), _q);
      _q3.copy(this.eff[i]!).multiply(_q2.copy(_q).invert());
      if (_q3.w < 0) _q3.set(-_q3.x, -_q3.y, -_q3.z, -_q3.w);
      const sn = Math.sqrt(1 - Math.min(1, _q3.w * _q3.w));
      const ang = 2 * Math.acos(Math.min(1, _q3.w));
      const om = b.angvel();
      const A = sn > 1e-5 ? _v2.set(_q3.x / sn, _q3.y / sn, _q3.z / sn).multiplyScalar(ang * 14) : _v2.set(0, 0, 0);
      A.x -= om.x;
      A.y -= om.y;
      A.z -= om.z;
      if (A.lengthSq() > 1e-12) this.torque(i, this.ownJ(i, A).multiplyScalar(0.5 * w));
    }
  }

  /** After the physics step: measure jolts (sudden speed changes) for impact injuries. */
  afterStep(): void {
    for (let i = 0; i < PARTS.length; i++) {
      const v = this.bodies[i]!.linvel();
      const dv = Math.hypot(v.x - this.prevVel[i]!.x, v.y + 9.81 * H - this.prevVel[i]!.y, v.z - this.prevVel[i]!.z);
      if (this.contact[i] && dv > this.jolt[i]!) this.jolt[i] = dv;
      this.contact[i] = 0;
    }
  }

  markContact(handle: number): void {
    const i = this.handleToPart.get(handle);
    if (i !== undefined) this.contact[i] = 1;
  }

  /** Cut a part (and everything below it) off at its joint. */
  sever(i: number): boolean {
    if (i === 0 || this.severed[i]) return false;
    const j = this.joints[i];
    if (j) this.world.removeImpulseJoint(j, true);
    this.joints[i] = null;
    this.severed[i] = 1;
    return true;
  }

  /** World matrix of a part's body (body frame → world). */
  partMatrix(i: number, out: THREE.Matrix4): THREE.Matrix4 {
    return out.compose(vOf(this.bodies[i]!.translation(), _v), qOf(this.bodies[i]!.rotation(), _q), _s.set(1, 1, 1));
  }

  dispose(): void {
    for (const [h, o] of OWNER) if (o.rag === this) OWNER.delete(h);
    for (const j of this.joints) if (j) this.world.removeImpulseJoint(j, false);
    for (const b of this.bodies) this.world.removeRigidBody(b);
  }
}

const _K = new THREE.Matrix3(),
  _Ki = new THREE.Matrix3(),
  _t1 = new THREE.Vector3();
const _m2Q = new THREE.Quaternion(),
  _q5 = new THREE.Quaternion(),
  _q6 = new THREE.Quaternion(),
  _v4 = new THREE.Vector3(),
  _v5 = new THREE.Vector3(),
  _v6 = new THREE.Vector3(),
  _v7 = new THREE.Vector3(),
  _v8 = new THREE.Vector3();

/** Pose for spawning: every part's world transform from an animator frame. */
export function poseFromAnimator(plan: BodyPlan, anim: Animator, pos: THREE.Vector3, yaw: number, clip = 'Idle'): { pos: THREE.Vector3; rot: THREE.Quaternion }[] {
  anim.play(clip, 0);
  const rots = PARTS.map(() => new THREE.Quaternion());
  void plan;
  anim.place(pos);
  anim.sample(0.0001, yaw, rots);
  return PARTS.map((_, i) => ({ pos: anim.jointPos(i, new THREE.Vector3()), rot: rots[i]! }));
}

void _m2;
void _v8;

/** A convex hull of a part's visible shape, on the skin (null if it can't be built). */
function hullOf(shape: BodyShape, i: number, plan: BodyPlan): RAPIER.ColliderDesc | null {
  // Feet keep their flat box: a stable sole matters more for standing than the exact shape.
  if (PARTS[i]!.id.startsWith('foot')) return null;
  // Shins stop just above the ankle: the round end below it (big in boots / heels) would reach into
  // the floor under the foot box and break the ankles at spawn.
  const shin = PARTS[i]!.id.startsWith('shin');
  const fit = plan.fits[i]!;
  const foot = PARTS.findIndex((q) => q.parent === PARTS[i]!.id);
  const ank = shin && foot >= 0 ? _ch.subVectors(plan.fits[foot]!.origin, fit.origin).dot(fit.axis) : Infinity;
  const q = new THREE.Vector3();
  const pts: number[] = [];
  const p = new THREE.Vector3(),
    n = new THREE.Vector3();
  const NV = 18,
    NP = 22;
  for (let iv = 0; iv <= NV; iv++)
    for (let ip = 0; ip < NP; ip++) {
      const phi = (ip / NP) * Math.PI * 2,
        v = iv / NV;
      shape.surf(i, phi, v, p);
      shape.normal(i, phi, Math.min(0.995, Math.max(0.005, v)), n);
      p.addScaledVector(n, 0.001);
      if (shin) {
        // Taper into an ankle-sized stub over the last 10 cm, ending 1.5 cm above the joint.
        let sa = p.dot(fit.axis);
        if (sa > ank - 0.015) {
          p.addScaledVector(fit.axis, ank - 0.015 - sa);
          sa = ank - 0.015;
        }
        const k = Math.max(0, Math.min(1, (sa - (ank - 0.1)) / 0.085));
        if (k > 0) {
          q.copy(p).addScaledVector(fit.axis, -sa);
          const r = q.length(),
            rMax = 0.075 - 0.03 * k;
          if (r > rMax) p.addScaledVector(q, rMax / r - 1);
        }
      }
      pts.push(p.x, p.y, p.z);
    }
  return RAPIER.ColliderDesc.convexHull(new Float32Array(pts));
}
