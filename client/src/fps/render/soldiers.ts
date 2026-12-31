import * as THREE from 'three';
import { WEAPON } from '../sim/weapons';
import { ArmRig, GRIP, POSES, fitPose, gunFit, type GunFit, type HandTarget } from './arms';
import { loaded, lodGun, soldierRig, type SoldierRig } from './assets';
import { applyCamo } from './camo';
import { gunSockets, type GunSockets } from './gunmodel';

/** What the renderer needs to pose another player. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vz: number;
  crouch: boolean;
  sprint: boolean;
  slide: boolean;
  ads: boolean;
  alive: boolean;
  weapon: string;
  camo: string;
  reloading: boolean;
}

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const tq = new THREE.Quaternion();
const tq2 = new THREE.Quaternion();
const tv = new THREE.Vector3();
const inv = new THREE.Matrix4();
const m4 = new THREE.Matrix4();
/** At most this many bones get a hand tweak per frame (torso, chest, head, four leg bones). */
const MAX_TWEAKS = 7;
/** Stride length per clip cycle (m), so feet land where the ground is. */
const STRIDE: Record<string, number> = { Run: 3.9, Run_Shoot: 3.5, Run_Back: 3.0, Run_Left: 3.2, Run_Right: 3.2, Walk: 1.7 };
const POLE = { R: new THREE.Vector3(-0.8, -1, -0.25), L: new THREE.Vector3(0.6, -1, -0.1) };
/** Past this the light body is drawn (squared metres). */
const LOD2 = 20 * 20;

/**
 * A third-person soldier. The legs and spine come from the animation clips; the weapon is carried on the shoulder
 * along the line of aim and both arms are solved onto it, so what you see the barrel point at is what it shoots at.
 */
const ZERO = [0, 0, 0] as const;
const MAG_WRIST = new THREE.Vector3(-0.07, -0.05, 0.05);

export class SoldierView {
  readonly root = new THREE.Group();
  private rig: SoldierRig;
  private arms: ArmRig;
  private actions = new Map<string, THREE.AnimationAction>();
  private current = '';
  private readonly gun = new THREE.Group();
  private sock: GunSockets | null = null;
  private fit: GunFit | null = null;
  private gunWeapon = '';
  private gunCamo = '';
  private wasAlive = true;
  private fireT = 0;
  private kick = 0;
  private low = 0;
  private aim = 0;
  private reload = -1;
  private lean = 0;
  readonly head = new THREE.Vector3();
  readonly muzzle = new THREE.Vector3();
  private readonly right: HandTarget = { at: new THREE.Vector3(), fingers: new THREE.Vector3(), palm: new THREE.Vector3(), grip: GRIP.web };
  private readonly left: HandTarget = { at: new THREE.Vector3(), fingers: new THREE.Vector3(), palm: new THREE.Vector3(), grip: GRIP.palm };

  constructor(readonly team: 0 | 1) {
    this.rig = soldierRig(team);
    this.rig.root.scale.setScalar(1.8 / this.rig.height);
    this.root.add(this.rig.root, this.gun);
    this.arms = new ArmRig(this.root, this.rig.bones);
    for (const [name, clip] of this.rig.clips) {
      const a = this.rig.mixer.clipAction(clip);
      if (name === 'Death') {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      this.actions.set(name, a);
    }
    this.play('Idle_Gun_Pointing', 0);
    if (this.rig.low) this.rig.low.visible = false;
  }

  private play(name: string, fade = 0.18): void {
    if (name === this.current) return;
    const next = this.actions.get(name);
    if (!next) return;
    const prev = this.actions.get(this.current);
    // Runs share a phase: changing direction doesn't restart the stride.
    const t = prev && STRIDE[name] && STRIDE[this.current] ? prev.time / prev.getClip().duration : 0;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    next.time = t * next.getClip().duration;
    if (prev) prev.fadeOut(fade);
    this.current = name;
  }

  fired(): void {
    this.fireT = 0.08;
    this.kick = 1;
  }

  /** Choose the detail level for the nearest camera (squared distance). */
  setDistance(d2: number): void {
    if (!this.rig.low) return;
    const far = d2 > LOD2;
    this.rig.low.visible = far;
    this.rig.body.visible = !far;
  }

  private setGun(weapon: string, camo: string): void {
    if (weapon === this.gunWeapon && camo === this.gunCamo) return;
    const def = WEAPON[weapon];
    if (!def) return;
    this.gunWeapon = weapon;
    this.gunCamo = camo;
    this.gun.clear();
    this.sock = gunSockets(def.model, loaded(def.model)?.scene.userData);
    const g = lodGun(def.model);
    applyCamo(g, camo);
    g.rotation.y = Math.PI / 2;
    this.gun.add(g);
    this.fit = gunFit(def.model);
    this.arms.pose('R', this.fit ? fitPose(this.fit.R) : POSES.pistol);
    this.arms.pose('L', this.fit ? fitPose(this.fit.L) : POSES[this.sock.hold === 'pistol' ? 'support' : this.sock.hold]);
  }

  /** Bones we tweak by hand get their animated pose back before each mixer update (preallocated: no garbage per frame). */
  private savedBones: THREE.Bone[] = [];
  private savedQ = Array.from({ length: MAX_TWEAKS }, () => new THREE.Quaternion());
  private tweak(bone: THREE.Bone | undefined, axis: THREE.Vector3, angle: number): void {
    if (!bone || !angle || this.savedBones.length >= MAX_TWEAKS) return;
    this.savedQ[this.savedBones.length]!.copy(bone.quaternion);
    this.savedBones.push(bone);
    bone.quaternion.multiply(tq.setFromAxisAngle(axis, angle));
  }

  update(p: Pose, dt: number): void {
    this.savedBones.forEach((bone, i) => bone.quaternion.copy(this.savedQ[i]!));
    this.savedBones.length = 0;
    this.root.position.set(p.x, p.y, p.z);
    this.root.rotation.y = p.yaw + Math.PI;
    const b = this.rig.bones;
    if (!p.alive) {
      if (this.wasAlive) {
        this.play('Death', 0.12);
        // The weapon stays in the right hand as the body goes down.
        this.root.updateMatrixWorld(true);
        b.WristR?.attach(this.gun);
      }
      this.wasAlive = false;
      this.rig.root.position.y = 0;
      this.rig.mixer.update(dt);
      return;
    }
    if (!this.wasAlive) {
      this.root.add(this.gun);
      this.gun.scale.setScalar(1);
      this.wasAlive = true;
    }
    const speed = Math.hypot(p.vx, p.vz);
    // Local velocity (forward = −z rotated by yaw).
    const sy = Math.sin(p.yaw);
    const cy = Math.cos(p.yaw);
    const fwd = -sy * p.vx - cy * p.vz;
    const right = cy * p.vx - sy * p.vz;
    this.fireT -= dt;
    let anim = 'Idle_Gun_Pointing';
    if (speed > 0.6) {
      if (p.sprint) anim = 'Run';
      else if (Math.abs(right) > Math.abs(fwd) * 1.2) anim = right > 0 ? 'Run_Right' : 'Run_Left';
      else if (fwd < -0.3) anim = 'Run_Back';
      else anim = speed > 3.2 ? 'Run_Shoot' : 'Walk';
    }
    this.play(anim);
    const a = this.actions.get(this.current);
    // Play back at the speed the ground passes underneath.
    if (a && STRIDE[anim]) a.timeScale = Math.min(2.2, Math.max(0.45, (speed * a.getClip().duration) / STRIDE[anim]!));
    this.rig.mixer.update(dt);
    this.setGun(p.weapon, p.camo);
    const ease = (r: number) => 1 - Math.exp(-dt * r);
    this.low += ((p.sprint && speed > 1 ? 1 : 0) - this.low) * ease(9);
    this.aim += ((p.ads ? 1 : 0) - this.aim) * ease(12);
    this.lean += ((p.crouch || p.slide ? 1 : 0) - this.lean) * ease(12);
    this.kick *= Math.exp(-dt * 16);
    this.reload = p.reloading ? (this.reload < 0 ? 0 : this.reload + dt) : -1;
    // Aim pitch through the upper body; crouch by bending the legs.
    this.tweak(b.Torso, X, -p.pitch * 0.4 + 0.06);
    this.tweak(b.Chest, X, -p.pitch * 0.3 + 0.05);
    this.tweak(b.Head, X, -p.pitch * 0.25 - 0.1);
    const k = this.lean * (p.slide ? 1.2 : 1);
    if (k > 0.01) {
      this.tweak(b.UpperLegL, X, -1.2 * k);
      this.tweak(b.UpperLegR, X, -0.7 * k);
      this.tweak(b.LowerLegL, X, 1.5 * k);
      this.tweak(b.LowerLegR, X, 1.9 * k);
    }
    this.rig.root.position.y = -0.42 * k;
    this.root.updateMatrixWorld(true);
    if (b.Head) b.Head.getWorldPosition(this.head);
    this.hold(p);
  }

  /** Shoulder the weapon along the aim and put both hands on it (everything in the root's space: +z forward, −x right). */
  private hold(p: Pose): void {
    const s = this.sock;
    const b = this.rig.bones;
    if (!s || !b.UpperArmR) return;
    inv.copy(this.root.matrixWorld).invert();
    const g = this.gun;
    const pistol = s.hold === 'pistol';
    // The gun's own axes: −z muzzle. Facing +z means a half turn, then pitch up by the aim.
    const dip = this.low * 0.75 + (1 - this.aim) * (1 - this.low) * 0.07;
    tq.setFromAxisAngle(X, -(p.pitch - dip) - this.kick * 0.05);
    tq2.setFromAxisAngle(Y, Math.PI + this.low * 0.95);
    g.quaternion.copy(tq).multiply(tq2);
    const sh = tv.setFromMatrixPosition(b.UpperArmR.matrixWorld).applyMatrix4(inv);
    const reach = pistol ? 0.46 : 0.27;
    const pit = p.pitch - dip;
    g.position.set(sh.x + (pistol ? 0.13 : 0.055) + this.low * 0.07, sh.y + (pistol ? 0.05 : -0.035) + this.aim * 0.035 + Math.sin(pit) * reach - this.low * 0.1, sh.z + Math.cos(pit) * reach - this.kick * 0.03 - this.low * 0.04);
    g.updateMatrix();
    m4.copy(g.matrix);
    const R = this.right;
    const L = this.left;
    const fit = this.fit;
    if (fit) {
      R.grip = L.grip = ZERO;
      R.at.fromArray(fit.R.w);
      R.fingers.fromArray(fit.R.f);
      R.palm.fromArray(fit.R.n);
      L.at.fromArray(fit.L.w);
      L.fingers.fromArray(fit.L.f);
      L.palm.fromArray(fit.L.n);
    } else {
      R.at.set(0, 0, 0.004);
      R.fingers.set(-0.2, -0.3, -0.94);
      R.palm.set(-0.96, 0.05, 0.2);
      L.at.copy(s.fore);
      L.fingers.set(0.62, 0.08, -0.78);
      L.palm.set(-0.1, 1, 0.12);
    }
    R.at.applyMatrix4(m4);
    R.fingers.applyQuaternion(g.quaternion);
    R.palm.applyQuaternion(g.quaternion);
    if (this.reload >= 0) {
      // Hand to the magazine, down to the pouch, back up.
      const w = 0.5 - 0.5 * Math.cos(Math.min(1, this.reload / 0.25) * Math.PI);
      const cyc = (this.reload % 1.5) / 1.5;
      // (The fit's target is the wrist: keep it a palm's length behind and below what the hand takes hold of.)
      tv.copy(s.mag);
      if (fit) tv.add(MAG_WRIST);
      else tv.x -= 0.02;
      L.at.lerp(tv, w);
      L.at.y -= Math.max(0, Math.sin(cyc * Math.PI * 2 - 0.6)) * 0.22 * w;
    }
    L.at.applyMatrix4(m4);
    L.fingers.applyQuaternion(g.quaternion);
    L.palm.applyQuaternion(g.quaternion);
    this.arms.solve('R', R, POLE.R);
    this.arms.solve('L', L, POLE.L);
    this.muzzle.copy(s.muzzle).applyMatrix4(m4).applyMatrix4(this.root.matrixWorld);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.rig.mixer.stopAllAction();
    // Skeletons (bone textures) and camo clones are per soldier; geometry and body materials are shared.
    this.gun.traverse((n) => {
      const m = (n as THREE.Mesh).material as THREE.Material | undefined;
      if (m?.userData.orig) m.dispose();
    });
    this.rig.root.traverse((n) => (n as THREE.SkinnedMesh).skeleton?.dispose());
  }
}
