/**
 * The giant's hands: a jointed procedural hand (palm, 3-bone fingers, thumb, forearm) built in the
 * player's own metres (×S in the world), a kinematic physics body that slaps people around, and the
 * hand's grip / held object / velocity history. Built as a right hand; the left is its mirror.
 *
 * Hand frame = WebXR grip space: −Z along the fist (fingers point forward), right palm faces −X,
 * thumb up (+Y). Desktop hands are rotated palm-down.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GROUP, groups } from '../bloodwork/ragdoll';
import type { Subject } from '../bloodwork/subject';
import { S } from './terrain';

export interface Held {
  body: RAPIER.RigidBody;
  /** Body pose in the hand's frame (world units, unscaled). */
  relP: THREE.Vector3;
  relQ: THREE.Quaternion;
  subject: Subject | null;
  part: number;
  kind: 'rock' | 'clod' | 'tree' | 'prop' | 'person';
  mass: number;
  /** Where it settles in the palm (hand frame), or null to stay where it was caught. */
  goalP: THREE.Vector3 | null;
  /** How hard it's being squeezed (0…1, held people / clods). */
  squeeze: number;
  squeezeT: number;
}

const skinMat = new THREE.MeshStandardMaterial({ color: '#c68c66', roughness: 0.62, metalness: 0 });
const nailMat = new THREE.MeshStandardMaterial({ color: '#e8c7b2', roughness: 0.35 });
const shirtMat = new THREE.MeshStandardMaterial({ color: '#5b4632', roughness: 0.95, side: THREE.DoubleSide });
const knuckleMat = new THREE.MeshStandardMaterial({ color: '#b97c58', roughness: 0.7 });

interface Finger {
  joints: THREE.Group[];
  max: number[];
}

export class GiantHand {
  /** World transform (scaled S). */
  readonly root = new THREE.Group();
  readonly model = new THREE.Group();
  /** Palm centre, where things are held (in the model, so mirrored for the left hand). */
  readonly grabPt = new THREE.Object3D();
  private cuff: THREE.Mesh;
  /** Sleeve from the forearm to the shoulder (world space; on screen only). */
  readonly arm: THREE.Mesh;
  readonly body: RAPIER.RigidBody;
  readonly colliders: RAPIER.Collider[] = [];
  private fingers: Finger[] = [];
  private thumb: Finger;
  /** Current / wanted finger curl (0 open … 1 fist). */
  curl = 0.15;
  curlTarget = 0.15;
  /** Analog grip from the controller / mouse (0…1). */
  grip = 0;
  gripDown = false;
  held: Held | null = null;
  /** Physics pose at the start and end of this frame (substeps interpolate). */
  readonly fromP = new THREE.Vector3();
  readonly fromQ = new THREE.Quaternion();
  readonly toP = new THREE.Vector3();
  readonly toQ = new THREE.Quaternion();
  /** Hand velocity (world m/s, at the palm) from recent history. */
  readonly vel = new THREE.Vector3();
  private hist: { t: number; p: THREE.Vector3 }[] = [];
  smashCd = 0;
  /** The hand went below the ground this frame (unclamped target) and how fast it was going down. */
  tracked = false;
  hapticT = 0;
  constructor(
    readonly side: 1 | -1,
    world: RAPIER.World,
  ) {
    this.root.add(this.model);
    if (side === -1) this.model.scale.x = -1;
    this.root.scale.setScalar(S);
    // ── Palm.
    const palm = new THREE.Mesh(new RoundedBoxGeometry(0.034, 0.088, 0.1, 3, 0.014), skinMat);
    palm.position.set(0, 0, -0.008);
    this.model.add(palm);
    // Heel of the hand / thenar pad.
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.026, 14, 10), skinMat);
    pad.scale.set(0.8, 1, 1.3);
    pad.position.set(-0.006, 0.022, 0.022);
    this.model.add(pad);
    // Forearm (stops at mid-forearm; fades into the sleeve).
    const fa = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.036, 0.26, 16).rotateX(Math.PI / 2), skinMat);
    fa.position.set(0.002, -0.002, 0.16);
    fa.scale.y = 0.85;
    this.model.add(fa);
    // A loose cuff (open: you look into it in VR), and on screen the rest of the arm up to the shoulder.
    this.cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.05, 0.1, 18, 1, true).rotateX(Math.PI / 2), shirtMat);
    this.cuff.position.set(0.002, -0.002, 0.3);
    this.model.add(this.cuff);
    this.arm = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.036, 1, 18, 1, true).translate(0, 0.5, 0), shirtMat);
    this.arm.castShadow = true;
    this.arm.frustumCulled = false;
    this.arm.visible = false;
    // ── Fingers: index (top) … little (bottom).
    const ys = [0.031, 0.011, -0.009, -0.029],
      lens = [1, 1.1, 1.02, 0.8],
      rads = [0.0098, 0.0102, 0.0096, 0.0086];
    for (let f = 0; f < 4; f++) {
      const L = [0.046, 0.029, 0.023].map((l) => l * lens[f]!);
      const r = rads[f]!;
      const joints: THREE.Group[] = [];
      let parent: THREE.Object3D = this.model;
      let z = -0.056;
      for (let k = 0; k < 3; k++) {
        const j = new THREE.Group();
        j.position.set(0, k === 0 ? ys[f]! : 0, k === 0 ? z : -L[k - 1]!);
        if (k === 0) j.position.x = 0.002;
        const seg = new THREE.Mesh(new THREE.CapsuleGeometry(r * (1 - k * 0.08), L[k]! - r, 4, 10).rotateX(Math.PI / 2), skinMat);
        seg.position.z = -L[k]! / 2;
        j.add(seg);
        if (k === 0) {
          const kn = new THREE.Mesh(new THREE.SphereGeometry(r * 1.15, 10, 8), knuckleMat);
          kn.position.set(0.004, 0, 0);
          j.add(kn);
        }
        if (k === 2) {
          const nail = new THREE.Mesh(new RoundedBoxGeometry(0.004, r * 1.5, L[k]! * 0.55, 2, 0.0018), nailMat);
          nail.position.set(r * 0.82, 0, -L[k]! * 0.62);
          j.add(nail);
        }
        parent.add(j);
        joints.push(j);
        parent = j;
        z = 0;
      }
      // Fingers splay a touch.
      joints[0]!.rotation.x = (ys[f]! - 0.001) * 2.2;
      this.fingers.push({ joints, max: [1.45, 1.65, 1.15] });
    }
    // ── Thumb: from the heel of the palm, up and forward, curls across the palm.
    {
      const L = [0.04, 0.032, 0.026];
      const joints: THREE.Group[] = [];
      let parent: THREE.Object3D = this.model;
      for (let k = 0; k < 3; k++) {
        const j = new THREE.Group();
        if (k === 0) {
          j.position.set(-0.008, 0.036, 0.018);
          j.rotation.set(0.95, 0.35, 0, 'YXZ');
        } else j.position.z = -L[k - 1]!;
        const r = 0.0125 - k * 0.0012;
        const seg = new THREE.Mesh(new THREE.CapsuleGeometry(r, L[k]! - r, 4, 10).rotateX(Math.PI / 2), skinMat);
        seg.position.z = -L[k]! / 2;
        j.add(seg);
        if (k === 2) {
          const nail = new THREE.Mesh(new RoundedBoxGeometry(0.004, r * 1.5, L[k]! * 0.5, 2, 0.0018), nailMat);
          nail.position.set(r * 0.8, 0, -L[k]! * 0.6);
          j.add(nail);
        }
        parent.add(j);
        joints.push(j);
        parent = j;
      }
      this.thumb = { joints, max: [0.7, 0.75, 0.9] };
    }
    this.grabPt.position.set(-0.04, 0.0, -0.045);
    this.model.add(this.grabPt);
    this.model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    // ── Physics: kinematic palm + finger block (they can't push the ground, only the little people and props).
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, 0));
    // (Only people: rocks and trees pass through — a hand whipping back from a smash would bat them away.)
    const g = groups(GROUP.PLAYER, 0xffff & ~(GROUP.WORLD | GROUP.PLAYER | GROUP.PROP));
    const add = (hx: number, hy: number, hz: number, x: number, y: number, z: number): void => {
      this.colliders.push(world.createCollider(RAPIER.ColliderDesc.cuboid(hx * S, hy * S, hz * S).setTranslation(x * S, y * S, z * S).setCollisionGroups(g).setFriction(0.8), this.body));
    };
    add(0.02, 0.046, 0.055, -0.002 * side, 0, -0.01);
    add(0.014, 0.042, 0.035, -0.006 * side, 0, -0.085);
    add(0.032, 0.034, 0.12, 0, 0, 0.17);
  }

  /** Animate the fingers towards curlTarget. `fit` = how far fingers can close around what's held. */
  pose(dt: number, fit = 1): void {
    const want = Math.min(this.curlTarget, fit);
    this.curl += (want - this.curl) * Math.min(1, dt * 16);
    const c = this.curl;
    for (let f = 0; f < 4; f++) {
      const F = this.fingers[f]!;
      // Little finger closes first, index last — a natural fist.
      const k = Math.min(1, c * (1 + (f - 1.5) * 0.08));
      for (let j = 0; j < 3; j++) F.joints[j]!.rotation.y = F.max[j]! * k * (j === 0 ? 1 : 0.15 + 0.85 * k);
    }
    // The thumb closes over whatever's held (fingers stop at its surface, the thumb wraps it).
    const ct = this.held ? Math.max(c, 0.95) : c;
    for (let j = 0; j < 3; j++) this.thumb.joints[j]!.rotation.y = (j === 0 ? 0.35 : 0) + this.thumb.max[j]! * ct;
  }

  showArm(on: boolean): void {
    if (on && !this.arm.parent && this.root.parent) this.root.parent.add(this.arm);
    this.arm.visible = on && this.root.visible;
  }

  /** Run the sleeve from the end of the forearm to `shoulder` (world). */
  placeArm(shoulder: THREE.Vector3): void {
    this.root.updateMatrixWorld(true);
    const a = _hp.set(0, 0, 0.27).applyMatrix4(this.model.matrixWorld);
    const d = _p.copy(shoulder).sub(a);
    const len = d.length();
    this.arm.position.copy(a);
    this.arm.quaternion.setFromUnitVectors(_up, d.divideScalar(len || 1));
    this.arm.scale.set(S, len, S);
  }

  /** Slide what's held into its place in the palm. */
  settle(dt: number): void {
    const h = this.held;
    if (h?.goalP) h.relP.lerp(h.goalP, Math.min(1, dt * 9));
  }

  /** Grab point in the world. */
  grabWorld(out = new THREE.Vector3()): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.grabPt.getWorldPosition(out);
  }

  /** Record this frame's hand pose for the velocity estimate. */
  track(now: number): void {
    const p = this.grabWorld();
    this.hist.push({ t: now, p });
    while (this.hist.length > 2 && now - this.hist[0]!.t > 0.09) this.hist.shift();
    const a = this.hist[0]!;
    const dt = now - a.t;
    if (dt > 1e-3) this.vel.copy(p).sub(a.p).divideScalar(dt);
    else this.vel.set(0, 0, 0);
  }

  resetHistory(): void {
    this.hist.length = 0;
    this.vel.set(0, 0, 0);
  }

  /** Begin a frame of physics: from = last frame's end pose, to = the root's pose now. */
  beginStep(): void {
    this.fromP.copy(this.toP);
    this.fromQ.copy(this.toQ);
    this.root.updateMatrixWorld(true);
    this.root.matrixWorld.decompose(this.toP, this.toQ, _s);
  }

  /** Kinematic target for substep k/n (0 < a ≤ 1). */
  step(a: number): void {
    _p.copy(this.fromP).lerp(this.toP, a);
    _q.copy(this.fromQ).slerp(this.toQ, a);
    this.body.setNextKinematicTranslation(_p);
    this.body.setNextKinematicRotation(_q);
    const h = this.held;
    if (h) {
      _hp.copy(h.relP).applyQuaternion(_q).add(_p);
      _hq.copy(_q).multiply(h.relQ);
      h.body.setNextKinematicTranslation(_hp);
      h.body.setNextKinematicRotation(_hq);
    }
  }

  /** Remember the held body's pose relative to the hand (world units). */
  attach(h: Omit<Held, 'relP' | 'relQ' | 'squeeze' | 'squeezeT' | 'goalP'>, radius = 0): Held {
    this.root.updateMatrixWorld(true);
    this.root.matrixWorld.decompose(_p, _q, _s);
    const t = h.body.translation(),
      r = h.body.rotation();
    const qi = _q.clone().invert();
    const held: Held = {
      ...h,
      relP: new THREE.Vector3(t.x - _p.x, t.y - _p.y, t.z - _p.z).applyQuaternion(qi),
      relQ: qi.multiply(new THREE.Quaternion(r.x, r.y, r.z, r.w)),
      squeeze: 0,
      squeezeT: 0,
      // Pulled into the palm: a rock sits against it, a person hangs from the fist by the part that was grabbed.
      goalP: h.kind === 'tree' ? null : new THREE.Vector3(-0.04 * this.side * S - this.side * radius * 0.8, 0, -0.045 * S),
    };
    this.held = held;
    return held;
  }

  buzz(intensity: number, ms: number, gp?: Gamepad | null): void {
    const act = (gp as (Gamepad & { hapticActuators?: { pulse(v: number, ms: number): Promise<boolean> }[] }) | null | undefined)?.hapticActuators?.[0];
    if (act) void act.pulse(Math.min(1, intensity), ms).catch(() => undefined);
    else (gp?.vibrationActuator as unknown as { playEffect?(t: string, o: object): Promise<unknown> } | undefined)?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: intensity, weakMagnitude: intensity })?.catch(() => undefined);
  }
}

const _p = new THREE.Vector3(),
  _q = new THREE.Quaternion(),
  _s = new THREE.Vector3(),
  _hp = new THREE.Vector3(),
  _hq = new THREE.Quaternion(),
  _up = new THREE.Vector3(0, 1, 0);
