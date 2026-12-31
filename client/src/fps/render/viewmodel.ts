import * as THREE from 'three';
import type { WeaponDef, Attachments } from '../sim/weapons';
import { armsRig } from './assets';
import { ArmRig, GRIP, POSES, fitPose, gunFit, type GunFit, type HandPose, type HandTarget } from './arms';
import { assembleGun, makeItem, type GunBuild } from './gunmodel';

/**
 * First-person weapon + arms, drawn in their own scene with their own camera (so the gun never clips into walls).
 * The arms are a real skinned rig: both hands are solved onto the weapon's sockets every frame, and a reload is
 * staged (tilt → strip the magazine → fresh one from the pouch → seat it → work the action) over exactly the
 * simulation's reload time, so the gun is ready the moment the animation says so.
 */
export interface VMState {
  adsT: number;
  speed: number;
  sprint: boolean;
  grounded: boolean;
  crouch: boolean;
  slide: boolean;
  reload: number; // 0..1 progress, -1 none
  swap: number; // 0..1 (1 = fully lowered)
  melee: number; // 0..1 progress, -1 none
  cooking: boolean;
  lookDX: number;
  lookDY: number;
  /** Reloading from empty: the action is worked at the end. */
  empty?: boolean;
  /** No rounds left (the slide locks back). */
  dry?: boolean;
}

/** Where a reload is, so its sounds land on the hand's contacts (fractions of the reload). */
export const RELOAD_CUES = { out: 0.2, in: 0.62, rack: 0.79 } as const;

const V = THREE.Vector3;
const hipFor = (def: WeaponDef): THREE.Vector3 => (def.cls === 'pistol' ? new V(0.088, -0.108, -0.42) : def.cls === 'smg' ? new V(0.1, -0.128, -0.31) : new V(0.108, -0.134, -0.3));
const SHOULDER = { R: new V(0.2, -0.3, 0.14), L: new V(-0.17, -0.32, 0.1) };
const POLE = { R: new V(0.55, -1, 0.15), L: new V(-0.5, -1, 0.1) };
const POUCH = new V(-0.13, -0.42, -0.12);

interface Casing {
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: THREE.Euler;
  w: THREE.Vector3;
  t: number;
}
const CASES = 14;
const m4 = new THREE.Matrix4();
const q4 = new THREE.Quaternion();
const one = new V();
const tv = new V();
const tv2 = new V();
const invQ = new THREE.Quaternion();
const invM = new THREE.Matrix4();

type Grip = [number, number, number];
const lerpGrip = (g: Grip, to: HandTarget['grip'], w: number) => { for (let i = 0; i < 3; i++) g[i]! += (to[i]! - g[i]!) * w; };

export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly holder = new THREE.Group();
  private readonly kick = new THREE.Group();
  /** Built weapons by weapon / attachments / camo: swapping back and forth rebuilds nothing. */
  private builds = new Map<string, GunBuild>();
  private build: GunBuild | null = null;
  private readonly arms: THREE.Group;
  private readonly rig: ArmRig | null;
  private readonly knife: THREE.Object3D;
  private readonly grenade: THREE.Object3D;
  private readonly flash = new THREE.Group();
  private readonly flashTex: THREE.Texture;
  private readonly flashMat: THREE.MeshBasicMaterial;
  private readonly flashGeo = new THREE.PlaneGeometry(1, 1);
  private readonly flashLight = new THREE.PointLight('#ffb060', 0, 4, 2);
  private readonly key = new THREE.DirectionalLight('#fff2e0', 1.7);
  private readonly hemi = new THREE.HemisphereLight('#e6eeff', '#4a4236', 1.05);
  private readonly cases: THREE.InstancedMesh;
  private readonly casings: Casing[] = [];
  private caseN = 0;
  private def: WeaponDef | null = null;
  private suppressed = false;
  private readonly hip = new V();
  private readonly ads = new V();
  private bob = 0;
  private breath = 0;
  private recoilZ = 0;
  private recoilVZ = 0;
  private recoilR = 0;
  private recoilVR = 0;
  private recoilY = 0;
  private recoilVY = 0;
  private shots = 0;
  private swayX = 0;
  private swayY = 0;
  private sprintT = 0;
  private crouchT = 0;
  private slideT = 0;
  private flashT = 0;
  private cycleT = 9;
  private land = 0;
  private landV = 0;
  private wasGrounded = true;
  private lit = 1;
  /** Hand targets, reused every frame. */
  private readonly right = { at: new V(), fingers: new V(), palm: new V(), grip: [0, 0, 0] as Grip };
  private readonly left = { at: new V(), fingers: new V(), palm: new V(), grip: [0, 0, 0] as Grip };
  private fit: GunFit | null = null;
  /** Full-screen optic overlay while aiming: sniper scope or ACOG. */
  scope: '' | 'sniper' | 'acog' = '';
  /** How this weapon is loaded (the audio follows the same families). */
  get reloadKind(): 'mag' | 'pump' | 'clip' | 'revolver' | 'hinge' {
    return this.build?.sock.kind ?? 'mag';
  }
  /** Does a shot throw a case out? (Revolvers and break-actions keep theirs.) */
  get ejects(): boolean {
    return this.reloadKind !== 'revolver' && this.reloadKind !== 'hinge';
  }
  get scoped(): boolean {
    return this.scope !== '';
  }
  private acog = false;

  constructor(readonly team: 0 | 1) {
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
    this.key.position.set(0.4, 1, 0.6);
    this.scene.add(this.hemi, this.key, this.flashLight, this.camera);
    this.camera.add(this.holder);
    this.holder.add(this.kick);
    const a = armsRig(team);
    this.arms = a?.root ?? new THREE.Group();
    this.rig = a ? new ArmRig(a.root, a.bones) : null;
    this.camera.add(this.arms);
    this.knife = makeItem('knife');
    this.grenade = makeItem('frag');
    this.knife.visible = this.grenade.visible = false;
    this.camera.add(this.knife, this.grenade);
    this.flashTex = flashTexture();
    this.flashMat = new THREE.MeshBasicMaterial({ map: this.flashTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    // Two crossed side-on planes and one facing the eye: a volume, not a sprite.
    const front = new THREE.Mesh(this.flashGeo, this.flashMat);
    front.scale.setScalar(0.17);
    const side = new THREE.Mesh(this.flashGeo, this.flashMat);
    side.scale.set(0.3, 0.1, 1);
    side.rotation.y = Math.PI / 2;
    side.position.z = -0.1;
    const up = side.clone();
    up.rotation.set(0, Math.PI / 2, Math.PI / 2, 'ZYX');
    this.flash.add(front, side, up);
    this.flash.visible = false;
    this.kick.add(this.flash);
    this.cases = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0046, 0.0048, 0.036, 8), new THREE.MeshStandardMaterial({ color: '#c79a4a', metalness: 0.95, roughness: 0.28 }), CASES);
    this.cases.frustumCulled = false;
    this.cases.count = CASES;
    for (let i = 0; i < CASES; i++) {
      this.casings.push({ p: new V(), v: new V(), r: new THREE.Euler(), w: new V(), t: 0 });
      this.cases.setMatrixAt(i, m4.makeScale(0, 0, 0));
    }
    this.camera.add(this.cases);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Light the weapon like the place it's in: the sun's direction in camera space, how much of it reaches the player
   * (0 in shade or indoors) and its colour.
   */
  setLight(sunCam: THREE.Vector3, lit: number, color?: THREE.ColorRepresentation, sky = 1): void {
    this.lit += (lit - this.lit) * 0.14;
    this.key.position.copy(sunCam);
    this.key.intensity = 0.35 + 2.1 * this.lit;
    this.hemi.intensity = (0.55 + 0.45 * this.lit) * sky;
    if (color) this.key.color.set(color);
  }

  setWeapon(def: WeaponDef, att: Attachments, camo: string): void {
    this.def = def;
    this.acog = att.optic === 'acog' && !def.scoped;
    this.suppressed = att.muzzle === 'suppressor';
    const key = `${def.id}:${att.optic}${att.muzzle}${att.under}:${camo}`;
    let b = this.builds.get(key);
    if (!b) this.builds.set(key, (b = assembleGun(def, att, camo)));
    if (this.build) this.kick.remove(this.build.gun);
    this.build = b;
    this.kick.add(b.gun);
    this.fit = gunFit(def.model, att.under === 'grip');
    this.hip.copy(hipFor(def));
    // Aim: the sight line runs through the middle of the screen, the sight at its eye relief.
    this.ads.set(-b.sock.sight.x, -b.sock.sight.y, -b.relief - b.sock.sight.z);
    this.flash.position.copy(b.muzzle);
    this.flash.scale.setScalar((def.cls === 'shotgun' || def.cls === 'sniper' ? 1.5 : def.cls === 'pistol' ? 0.75 : 1) * (this.suppressed ? 0.25 : 1));
    this.cycleT = 9;
  }

  dispose(): void {
    const seen = new Set<{ dispose(): void }>([this.flashTex, this.flashMat, this.flashGeo, this.cases.geometry, this.cases.material as THREE.Material, this.cases]);
    const sweep = (o: THREE.Object3D) =>
      o.traverse((n) => {
        const m = n as THREE.SkinnedMesh;
        if (!m.isMesh) return;
        if (!m.geometry.userData.cached) seen.add(m.geometry);
        for (const x of Array.isArray(m.material) ? m.material : [m.material]) if (x.userData.orig) seen.add(x);
        if (m.isSkinnedMesh) seen.add(m.skeleton);
      });
    for (const b of this.builds.values()) sweep(b.gun);
    sweep(this.arms);
    for (const o of seen) o.dispose();
    this.builds.clear();
  }

  /** A shot was fired: recoil, flash, the action cycles and a case flies. */
  fire(): void {
    const d = this.def;
    if (!d || !this.build) return;
    const k = d.cls === 'shotgun' || d.cls === 'sniper' ? 2.3 : d.cls === 'pistol' ? 1.5 : d.cls === 'lmg' ? 1.15 : d.cls === 'smg' ? 0.8 : 1;
    this.recoilVZ += 1.0 * k;
    this.recoilVR += 1.25 * k;
    // A steady left-right rhythm rather than noise: readable, and it settles between shots.
    this.recoilVY += [0.35, -0.5, 0.2, 0.45, -0.3, -0.2][this.shots++ % 6]! * k;
    this.flashT = 0.04;
    this.flash.rotation.z = (this.shots * 2.4) % 6.28;
    this.cycleT = 0;
    if (d.mode !== 'bolt' && d.mode !== 'pump' && this.build.sock.kind === 'mag') this.eject(0);
  }

  private ejectAt = -1;
  private eject(delay: number): void {
    if (delay > 0) {
      this.ejectAt = delay;
      return;
    }
    const b = this.build!;
    const c = this.casings[this.caseN++ % CASES]!;
    this.kick.updateWorldMatrix(true, false);
    c.p.copy(b.sock.eject);
    c.p.x += 0.012;
    c.p.applyMatrix4(this.kick.matrixWorld);
    const j = Math.sin(this.caseN * 12.9);
    c.v.set(1.5 + j * 0.3, 1.0 - j * 0.25, 0.35 + j * 0.2);
    c.r.set(j, 0, Math.PI / 2);
    c.w.set(9 + j * 6, 22 + j * 8, 14);
    c.t = 0.55;
  }

  /** Shader warm-up: show every piece (flash, knife, grenade) for one render so each gets compiled and its pipeline built. */
  warm(on: boolean): void {
    for (const o of [this.flash, this.knife, this.grenade]) o.visible = on;
  }

  /** Muzzle position in world space (for tracers). */
  muzzleWorld(out: THREE.Vector3, worldCam: THREE.PerspectiveCamera): THREE.Vector3 {
    // The gun is drawn with its own field of view: keep the same spot on screen in the world's.
    this.kick.updateWorldMatrix(true, false);
    out.copy(this.build?.muzzle ?? tv.set(0, 0, -0.5)).applyMatrix4(this.kick.matrixWorld).applyMatrix4(this.camera.matrixWorldInverse);
    const k = Math.tan((worldCam.fov * Math.PI) / 360) / Math.tan((this.camera.fov * Math.PI) / 360);
    out.x *= k;
    out.y *= k;
    return out.applyMatrix4(worldCam.matrixWorld);
  }

  update(dt: number, s: VMState): void {
    const d = this.def;
    const b = this.build;
    if (!d || !b) return;
    dt = Math.min(dt, 0.05);
    const ease = (r: number) => 1 - Math.exp(-dt * r);
    this.sprintT += ((s.sprint && s.reload < 0 ? 1 : 0) - this.sprintT) * ease(11);
    this.crouchT += ((s.crouch ? 1 : 0) - this.crouchT) * ease(10);
    this.slideT += ((s.slide ? 1 : 0) - this.slideT) * ease(12);
    // Walk bob: a figure of eight in step with the feet, all but gone down the sights.
    const moving = s.grounded ? Math.min(1, s.speed / 5) : 0;
    this.bob += dt * (s.sprint ? 12.5 : 9.2) * moving;
    this.breath += dt;
    const amt = moving * (1 - s.adsT * 0.88) * (s.sprint ? 1.7 : 1);
    const bx = Math.sin(this.bob) * 0.0055 * amt;
    const by = -Math.abs(Math.cos(this.bob)) * 0.006 * amt + Math.sin(this.breath * 1.6) * 0.0009 * (1 - s.adsT * 0.7);
    // The gun trails the view a touch, and catches up quickly.
    this.swayX += (clamp(-s.lookDX * 0.012, 0.022) - this.swayX) * ease(12);
    this.swayY += (clamp(s.lookDY * 0.012, 0.018) - this.swayY) * ease(12);
    // Landing: a damped dip.
    if (s.grounded && !this.wasGrounded) this.landV -= 0.42;
    this.wasGrounded = s.grounded;
    for (let left = dt; left > 0; left -= 1 / 240) {
      const h = Math.min(left, 1 / 240);
      this.landV += (-170 * this.land - 19 * this.landV) * h;
      this.land += this.landV * h;
      this.recoilVZ += (-330 * this.recoilZ - 26 * this.recoilVZ) * h;
      this.recoilZ += this.recoilVZ * h;
      this.recoilVR += (-250 * this.recoilR - 21 * this.recoilVR) * h;
      this.recoilR += this.recoilVR * h;
      this.recoilVY += (-220 * this.recoilY - 20 * this.recoilVY) * h;
      this.recoilY += this.recoilVY * h;
    }
    const a = easeInOut(s.adsT);
    const pos = this.holder.position.copy(this.hip).lerp(this.ads, a);
    pos.x += bx + this.swayX * (1 - a * 0.75);
    pos.y += by + this.swayY * (1 - a * 0.75) + this.land * (1 - a * 0.6) - this.crouchT * 0.006 * (1 - a);
    // Sprint: gun across the body, muzzle down and left.
    const sp = easeInOut(Math.min(1, this.sprintT));
    const pistol = b.sock.hold === 'pistol';
    pos.x += sp * (pistol ? 0.0 : 0.02) - this.slideT * 0.015;
    pos.y += sp * (pistol ? -0.035 : -0.012);
    pos.z += sp * 0.05;
    let rx = 0.02 * (1 - a) - sp * (pistol ? 0.55 : 0.32);
    let ry = 0.03 * (1 - a) + sp * (pistol ? 0.25 : 0.72);
    let rz = sp * 0.22 + this.slideT * 0.16 - this.swayX * 2.2 * (1 - a);
    // Reload: cant the weapon so the magazine well faces the left hand.
    const r = s.reload >= 0 ? Math.min(1, s.reload) : -1;
    if (r >= 0) {
      const tilt = smooth(0, 0.14, r) * (1 - smooth(0.86, 1, r));
      const jolt = bump(r, RELOAD_CUES.in, 0.03) - 0.6 * bump(r, RELOAD_CUES.out + 0.02, 0.025);
      const long = b.sock.kind === 'mag' ? 1 : 0.6;
      pos.x -= tilt * 0.035;
      pos.y += tilt * (pistol ? 0.045 : 0.062) + jolt * 0.007;
      pos.z += tilt * (pistol ? 0.03 : 0.0);
      rx += tilt * (pistol ? 0.28 : 0.24) + jolt * 0.035;
      ry += tilt * 0.1;
      rz -= tilt * (pistol ? 0.3 : 0.42) * long * (b.sock.kind === 'pump' || b.sock.kind === 'clip' ? -0.9 : 1);
    }
    // Swap: straight down out of view.
    pos.y -= s.swap * 0.34;
    rx -= s.swap * 0.7;
    const away = s.cooking || s.melee >= 0;
    this.awayT += ((away ? 1 : 0) - this.awayT) * ease(18);
    pos.y -= this.awayT * 0.1;
    pos.x += this.awayT * 0.045;
    rx -= this.awayT * 0.25;
    rz -= this.awayT * 0.25;
    this.holder.rotation.set(rx + this.swayY * 1.6, ry + this.swayX * 1.6, rz);
    this.kick.position.set(0, 0, this.recoilZ * 0.42 * (1 - a * 0.45));
    this.kick.rotation.set(this.recoilR * 0.5 * (1 - a * 0.72), this.recoilY * 0.16 * (1 - a * 0.7), 0);
    this.action(dt, s, r);
    this.holder.updateWorldMatrix(true, true);
    this.hands(s, r);
    // Muzzle flash.
    this.flashT -= dt;
    this.flash.visible = this.flashT > 0 && s.melee < 0;
    this.flashLight.intensity = this.flashT > 0 && !this.suppressed ? 1.1 : 0;
    if (this.flash.visible) this.flashLight.position.copy(b.muzzle).applyMatrix4(this.kick.matrixWorld);
    this.fly(dt);
    // Snipers and the ACOG: look through the optic (HUD overlay) once it's up.
    this.scope = s.adsT > 0.85 && r < 0 ? (d.scoped ? 'sniper' : this.acog ? 'acog' : '') : '';
    this.holder.visible = !this.scoped;
    this.arms.visible = !this.scoped;
  }
  private awayT = 0;

  /** The moving parts: bolt / slide / pump / cylinder / barrels and the magazine. */
  private action(dt: number, s: VMState, r: number): void {
    const b = this.build!;
    const d = this.def!;
    const k = b.sock;
    this.cycleT += dt;
    if (this.ejectAt > 0 && (this.ejectAt -= dt) <= 0) this.eject(0);
    let back = 0;
    if (d.mode === 'bolt' || d.mode === 'pump') {
      // Worked by hand between shots: after the recoil, inside the weapon's own cycle time.
      const T = Math.min(0.75, (60 / d.rpm) * 0.8);
      const p = (this.cycleT - 0.2) / (T - 0.2);
      if (p > 0 && p < 1) back = smooth(0, 0.42, p) * (1 - smooth(0.52, 0.95, p));
      if (this.cycleT > 0.2 + (T - 0.2) * 0.4 && this.cycleT - dt <= 0.2 + (T - 0.2) * 0.4) this.eject(0);
    } else if (this.cycleT < 0.09) back = Math.sin((this.cycleT / 0.09) * Math.PI);
    if (k.hold === 'pistol' && s.dry && r < 0) back = Math.max(back, 0.9);
    if (r >= 0) {
      if (k.kind === 'pump') back = Math.max(back, bump(r, 0.92, 0.03));
      else if (k.kind === 'clip') back = Math.max(back, smooth(0.05, 0.14, r) * (1 - smooth(0.84, 0.93, r)));
      else if (k.kind === 'mag' && s.empty) back = Math.max(back, k.hold === 'pistol' ? 0.9 * (1 - smooth(RELOAD_CUES.rack, RELOAD_CUES.rack + 0.03, r)) : smooth(RELOAD_CUES.rack - 0.07, RELOAD_CUES.rack, r) * (1 - smooth(RELOAD_CUES.rack + 0.01, RELOAD_CUES.rack + 0.04, r)));
    }
    this.back = back;
    // Parts live in model space: +x towards the muzzle.
    b.bolt.position.set(-back * k.stroke, 0, 0);
    if (d.mode === 'bolt') b.bolt.rotation.x = 0;
    const m = b.mag;
    m.visible = true;
    m.position.set(0, 0, 0);
    m.rotation.set(0, 0, 0);
    if (r < 0) return;
    if (k.kind === 'mag') {
      const out = smooth(RELOAD_CUES.out - 0.04, 0.32, r) * (1 - smooth(0.46, RELOAD_CUES.in, r));
      // Down along the well first, then away with the hand.
      const slide = Math.min(1, out * 4) * 0.1;
      const far = Math.max(0, out - 0.25) / 0.75;
      m.position.set(-k.magDir.z * slide - far * 0.1, k.magDir.y * slide - far * 0.2, k.magDir.x * slide - far * 0.13);
      m.rotation.set(far * -0.3, 0, far * 0.5);
      m.visible = out < 0.97;
    } else if (k.kind === 'revolver') {
      // The cylinder swings out to the left.
      const o = smooth(0.08, 0.2, r) * (1 - smooth(0.78, 0.88, r));
      m.position.set(0, -o * 0.012, -o * 0.034);
      m.rotation.x = o * 0.7;
    } else if (k.kind === 'hinge') {
      const o = smooth(0.06, 0.2, r) * (1 - smooth(0.78, 0.9, r));
      m.visible = r < 0.3 || r > 0.52;
      b.bolt.rotation.z = m.rotation.z = -o * 0.62;
      // Turn about the pin rather than the grip.
      const px = k.hinge, py = k.fore.y + 0.012, c = Math.cos(-o * 0.62), n = Math.sin(-o * 0.62);
      b.bolt.position.set(px - (px * c - py * n), py - (px * n + py * c), 0);
      m.position.copy(b.bolt.position);
    }
  }
  private back = 0;

  /** Solve both arms onto the weapon (or the knife / grenade). */
  private hands(s: VMState, r: number): void {
    const rig = this.rig;
    if (!rig) return;
    const b = this.build!;
    const k = b.sock;
    invM.copy(this.camera.matrixWorld).invert();
    // Gun space → camera space (the arms hang off the camera).
    const G = m4.multiplyMatrices(invM, this.kick.matrixWorld);
    invQ.setFromRotationMatrix(G);
    const R = this.right;
    const fit = this.fit;
    const firing = this.flashT > 0 || this.cycleT < 0.1;
    let rp: HandPose;
    if (fit) {
      // Trigger finger along the frame until it fires.
      const x = firing ? fit.R : fit.rest;
      R.at.fromArray(x.w).applyMatrix4(G);
      R.fingers.fromArray(x.f).applyQuaternion(invQ);
      R.palm.fromArray(x.n).applyQuaternion(invQ);
      R.grip.fill(0);
      rp = fitPose(x);
    } else {
      lerpGrip(R.grip, GRIP.web, 1);
      // A straight stock is held round its wrist, a little lower than a pistol grip.
      R.at.set(0.002, k.kind === 'mag' || k.kind === 'revolver' ? 0.004 : -0.01, 0.004).applyMatrix4(G);
      R.fingers.set(-0.2, -0.3, -0.94).applyQuaternion(invQ);
      R.palm.set(-0.96, 0.05, 0.2).applyQuaternion(invQ);
      rp = firing ? POSES.trigger : POSES.pistol;
    }
    let rq = rp;
    let rk = 0;
    if (this.def!.mode === 'bolt' && this.back > 0.001) {
      // The right hand leaves the grip to run the bolt.
      const w = Math.min(1, this.back * 3);
      tv.copy(k.bolt);
      tv.z += this.back * k.stroke;
      tv.x = Math.abs(tv.x) < 0.02 ? 0.045 : Math.abs(tv.x);
      R.at.lerp(tv.applyMatrix4(G), w);
      lerpGrip(R.grip, GRIP.tips, w);
      R.fingers.lerp(tv2.set(-0.36, 0.34, -0.87).applyQuaternion(invQ), w);
      R.palm.lerp(tv2.set(-0.72, -0.66, 0.05).applyQuaternion(invQ), w);
      rq = POSES.pinch;
      rk = w;
    }
    // ---- left hand on the weapon
    const L = this.left;
    let lp: HandPose;
    lerpGrip(L.grip, GRIP.palm, 1);
    if (fit) {
      L.at.fromArray(fit.L.w);
      L.fingers.fromArray(fit.L.f);
      L.palm.fromArray(fit.L.n);
      L.grip.fill(0);
      lp = fitPose(fit.L);
    } else if (k.hold === 'pistol') {
      L.at.set(-0.02, -0.058, -0.022);
      L.fingers.set(0.55, -0.5, -0.67);
      L.palm.set(0.8, 0.12, 0.58);
      lp = POSES.support;
    } else if (k.hold === 'vgrip') {
      L.at.copy(k.fore);
      L.at.x -= k.foreR * 0.8;
      L.at.z += 0.012;
      L.fingers.set(0.42, 0.0, -0.9);
      L.palm.set(0.9, 0, 0.42);
      lp = POSES.vgrip;
    } else {
      L.at.copy(k.fore);
      L.at.y += 0.002;
      L.fingers.set(0.62, 0.08, -0.78);
      L.palm.set(-0.1, 1, 0.12);
      lp = POSES.under;
    }
    if (k.kind === 'pump') L.at.z += this.back * k.stroke;
    let lq = lp;
    let lk = 0;
    const to = (at: THREE.Vector3, f: [number, number, number], p: [number, number, number], w: number, pose: HandPose, grip: HandTarget['grip'] = GRIP.palm) => {
      L.at.lerp(at, w);
      L.fingers.lerp(tv2.set(...f), w);
      L.palm.lerp(tv2.set(...p), w);
      lerpGrip(L.grip, grip, w);
      if (w >= lk) {
        lq = pose;
        lk = w;
      }
    };
    if (r >= 0) {
      const leave = smooth(0.03, 0.13, r) * (1 - smooth(0.88, 0.99, r));
      if (k.kind === 'mag') {
        // Follow the magazine as it moves (same path as action()).
        tv.set(b.mag.position.z, b.mag.position.y, -b.mag.position.x).add(k.mag);
        const rack = s.empty && k.hold !== 'pistol' ? smooth(0.66, 0.72, r) * (1 - smooth(0.85, 0.92, r)) : 0;
        to(tv, [0.72, 0.35, -0.6], [0.45, 0.75, 0.45], leave, POSES.mag);
        if (rack > 0) {
          if (k.bolt.z > -0.06) {
            // Rear charging handle: hit the bolt release on the left of the receiver instead, with the thumb side.
            tv.set(-0.03, k.eject.y - 0.012, k.eject.z + 0.01);
            tv.x -= 0.02 * (1 - bump(r, RELOAD_CUES.rack, 0.03));
            to(tv, [0.55, 0.35, -0.75], [0.85, 0.05, 0.5], rack, POSES.support, GRIP.palm);
          } else if (k.bolt.x > 0.02) {
            // Handle on the right: reach under the receiver.
            tv.copy(k.bolt);
            tv.z += this.back * k.stroke;
            to(tv, [0.5, 0.75, -0.4], [-0.35, 0.6, 0.7], rack, POSES.mag, GRIP.tips);
          } else {
            tv.copy(k.bolt);
            tv.z += this.back * k.stroke;
            tv.x = -Math.max(0.018, Math.abs(tv.x));
            to(tv, [0.6, 0.3, -0.72], [0.75, -0.25, 0.6], rack, POSES.pinch, GRIP.tips);
          }
        }
      } else if (k.kind === 'revolver') {
        const load = bump(r, 0.5, 0.18);
        tv.copy(k.mag).add(tv2.set(-0.05, -0.012 - (1 - load) * 0.09 * smooth(0.2, 0.3, r) * (1 - smooth(0.7, 0.8, r)), 0.02));
        to(tv, [0.75, 0.2, -0.6], [0.5, 0.6, 0.6], leave, POSES.pinch, GRIP.tips);
      } else {
        // Shells, one after another from the pouch to the gate (or both barrels, or a stripper clip from the top).
        const n = k.kind === 'pump' ? 4 : 1;
        const u = clamp01((r - 0.12) / 0.74) * n;
        const f = u - Math.floor(u);
        const near = r < 0.86 ? smooth(0.25, 0.62, f) * (1 - smooth(0.82, 1, f)) : 1;
        tv.copy(k.kind === 'pump' ? k.mag : k.eject);
        if (k.kind === 'pump') tv.y -= 0.02;
        else tv.y += 0.03;
        tv.lerp(tv2.copy(POUCH).applyMatrix4(one2.copy(G).invert()), 1 - near);
        if (k.kind === 'pump') to(tv, [0.55, 0.5, -0.66], [0.2, 0.85, 0.3], leave, POSES.pinch, GRIP.tips);
        else to(tv, [0.8, -0.3, -0.5], [0.2, -0.9, 0.3], leave, POSES.pinch, GRIP.tips);
      }
    }
    L.at.applyMatrix4(G);
    L.fingers.applyQuaternion(invQ);
    L.palm.applyQuaternion(invQ);
    // ---- knife and grenade: the left hand comes off the gun
    this.knife.visible = s.melee >= 0;
    this.grenade.visible = s.cooking;
    if (s.melee >= 0) {
      const t = Math.min(1, s.melee);
      const slash = smooth(0.08, 0.32, t);
      const back = smooth(0.55, 1, t);
      // A backhand slash, left to right across the view.
      L.at.set(-0.2 + slash * 0.24 - back * 0.12, -0.05 - slash * 0.03 - back * 0.3, -0.34 - bump(t, 0.25, 0.14) * 0.14);
      L.fingers.set(0.7 - slash * 0.45, 0.35, -0.7);
      L.palm.set(0.45, -0.75 + slash * 0.2, 0.4);
      lerpGrip(L.grip, GRIP.palm, 1);
      lp = lq = POSES.fist;
      this.holdItem(this.knife, L, 0.02);
      this.knife.rotateX(-0.15);
    } else if (s.cooking) {
      L.at.set(-0.115, -0.085 + Math.sin(this.breath * 5) * 0.0015, -0.33);
      L.fingers.set(0.45, 0.62, -0.62);
      L.palm.set(0.55, 0.3, 0.72);
      lerpGrip(L.grip, GRIP.palm, 1);
      lp = lq = POSES.vgrip;
      this.grenade.position.copy(L.at).addScaledVector(tv.copy(L.palm).normalize(), 0.012);
      this.grenade.rotation.set(0.2, 0.4, 0.3);
    }
    rig.pose('R', rp, rq, rk);
    rig.pose('L', lp, lq, lk);
    this.arms.updateMatrixWorld(true);
    rig.solve('R', R, POLE.R, SHOULDER.R);
    rig.solve('L', L, POLE.L, SHOULDER.L);
  }

  /** Lay an item (blade along its −z) across a closed hand: out past the thumb. */
  private holdItem(o: THREE.Object3D, h: HandTarget, up: number): void {
    const f = tv.copy(h.fingers).normalize();
    const n = tv2.copy(h.palm).addScaledVector(f, -h.palm.dot(f)).normalize();
    const t = one.crossVectors(n, f).normalize(); // left hand: thumb side
    o.position.copy(h.at).addScaledVector(n, 0.012).addScaledVector(t, up);
    const z = t.clone().negate();
    const x = new V().crossVectors(f, z).normalize();
    o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, new V().crossVectors(z, x), z));
  }

  private fly(dt: number): void {
    let any = false;
    for (let i = 0; i < CASES; i++) {
      const c = this.casings[i]!;
      if (c.t <= 0) continue;
      any = true;
      c.t -= dt;
      c.v.y -= 7 * dt;
      c.p.addScaledVector(c.v, dt);
      c.r.x += c.w.x * dt;
      c.r.z += c.w.y * dt;
      const k = c.t > 0 ? 1 : 0;
      this.cases.setMatrixAt(i, m4.compose(c.p, q4.setFromEuler(c.r), one.setScalar(k)));
    }
    if (any) this.cases.instanceMatrix.needsUpdate = true;
  }
}
const one2 = new THREE.Matrix4();

/** A muzzle flash: a hot core with uneven petals. */
function flashTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.translate(128, 128);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + Math.sin(i * 7.3) * 0.25;
    const len = 60 + 60 * Math.abs(Math.sin(i * 3.7));
    g.save();
    g.rotate(a);
    const grd = g.createLinearGradient(0, 0, len, 0);
    grd.addColorStop(0, 'rgba(255,226,160,0.8)');
    grd.addColorStop(0.5, 'rgba(255,150,50,0.35)');
    grd.addColorStop(1, 'rgba(255,90,10,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(0, -9);
    g.quadraticCurveTo(len * 0.5, -13, len, 0);
    g.quadraticCurveTo(len * 0.5, 13, 0, 9);
    g.fill();
    g.restore();
  }
  const core = g.createRadialGradient(0, 0, 0, 0, 0, 70);
  core.addColorStop(0, 'rgba(255,252,235,1)');
  core.addColorStop(0.3, 'rgba(255,205,110,0.75)');
  core.addColorStop(1, 'rgba(255,110,20,0)');
  g.fillStyle = core;
  g.fillRect(-128, -128, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function clamp(x: number, m: number): number {
  return Math.max(-m, Math.min(m, x));
}
function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}
function smooth(a: number, b: number, t: number): number {
  const x = clamp01((t - a) / (b - a));
  return x * x * (3 - 2 * x);
}
function bump(t: number, at: number, w: number): number {
  return Math.exp(-(((t - at) / w) ** 2));
}
function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}
