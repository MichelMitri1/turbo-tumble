import * as THREE from 'three';
import { ViewModel, type VMState } from '../fps/render/viewmodel';
import { SoldierView } from '../fps/render/soldiers';
import { cloneModel, load } from '../fps/render/assets';
import { NO_ATTACHMENTS, WEAPONS, type WeaponDef } from '../fps/sim/weapons';
import { EYE } from './protocol';

/**
 * The AR layer, drawn over the camera picture. The phone sits at the origin; the gyro turns the
 * camera; the real floor is assumed to be EYE metres below. Bots stand on that floor and cast
 * shadows onto it; grenades fly real arcs and burst on it; the first-person gun (Zero Hour's
 * viewmodel) is drawn last, on top of everything.
 */
const FLOOR = -EYE;
const GRAV = 9.8;
const THROW_SPEED = 12.5;
const THROW_LIFT = 0.22;
const tv = new THREE.Vector3();
const tv2 = new THREE.Vector3();
const ray = new THREE.Ray();
const ARC_DOTS = 28;

interface Fx { obj: THREE.Object3D; t: number; life: number; tick(k: number, dt: number): void; dispose?(): void }
export interface NadeFlight { land: THREE.Vector3; flight: number; dist: number }

export async function loadModels(onProgress?: (f: number) => void): Promise<void> {
  const names = ['soldier', 'item-grenade', 'item-knife-1', 'acc-scope-3', 'acc-silencer-1', 'acc-grip', 'acc-flashlight', ...new Set(WEAPONS.map((w) => w.model))];
  let done = 0;
  await Promise.all(names.map((n) => load(n).catch(() => undefined).finally(() => onProgress?.(++done / names.length))));
}

function radial(stops: Array<[number, string]>): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [o, col] of stops) grd.addColorStop(o, col);
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class ArWorld {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 200);
  vm: ViewModel | null = null;
  showGun = true;
  private fx: Fx[] = [];
  private readonly sun: THREE.DirectionalLight;
  private readonly fireTex = radial([[0, 'rgba(255,255,220,1)'], [0.2, 'rgba(255,200,80,0.95)'], [0.55, 'rgba(255,90,20,0.6)'], [1, 'rgba(120,20,0,0)']]);
  private readonly smokeTex = radial([[0, 'rgba(90,90,90,0.8)'], [0.6, 'rgba(70,70,70,0.4)'], [1, 'rgba(60,60,60,0)']]);
  private readonly flashTex = radial([[0, 'rgba(255,255,255,1)'], [0.4, 'rgba(255,255,255,0.7)'], [1, 'rgba(255,255,255,0)']]);
  private readonly arc: THREE.InstancedMesh;
  private readonly ring: THREE.Mesh;
  private zoom = 1;
  private baseFov = 50;
  private sizeW = 0;
  private sizeH = 0;
  private readonly boom = new THREE.PointLight('#ffae50', 0, 18, 2);

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    // Phones: 1.5× is sharp enough over a camera picture and far cheaper than 3×.
    this.renderer.setPixelRatio(Math.min(matchMedia('(pointer: coarse)').matches ? 1.5 : 2, devicePixelRatio));
    this.renderer.autoClear = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.add(new THREE.HemisphereLight('#f2f4ff', '#5a5246', 1.25));
    this.sun = new THREE.DirectionalLight('#fff4e4', 1.6);
    this.sun.position.set(4, 12, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, near: 1, far: 60 });
    this.scene.add(this.sun, this.sun.target);
    // One explosion light, always in the scene: adding a light recompiles every material (a stall).
    this.boom.position.set(0, -50, 0);
    this.scene.add(this.boom);
    // The real floor catches the bots' shadows.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.ShadowMaterial({ opacity: 0.32 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.scene.add(this.camera);
    // Grenade aim: the arc and where it lands.
    this.arc = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffe36b', transparent: true, opacity: 0.9, depthTest: false }), ARC_DOTS);
    this.arc.visible = false;
    this.arc.frustumCulled = false;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), new THREE.MeshBasicMaterial({ color: '#ff4a2a', transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthTest: false }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.scene.add(this.arc, this.ring);
  }

  setTeam(team: 0 | 1): void {
    this.vm?.dispose();
    this.vm = new ViewModel(team);
    this.fitGun();
  }

  setWeapon(def: WeaponDef): void {
    this.vm?.setWeapon(def, NO_ATTACHMENTS, 'none');
  }

  /** `vfov` = the vertical field of view the camera picture covers on screen (deg). */
  resize(vfov = this.baseFov): void {
    // Called every frame: only touch the canvas when the size really changes (setting a canvas's
    // size reallocates its drawing buffer, even to the same value).
    const w = innerWidth, h = innerHeight;
    if (w === this.sizeW && h === this.sizeH && Math.abs(vfov - this.baseFov) < 1e-4) return;
    if (w !== this.sizeW || h !== this.sizeH) { this.renderer.setSize(w, h, false); this.sizeW = w; this.sizeH = h; }
    this.baseFov = vfov;
    this.camera.aspect = w / h;
    this.applyFov();
    this.fitGun();
  }

  /**
   * The first-person gun's camera. Held upright the screen is narrow: widen its view so the gun
   * (which sits right of centre) stays on screen at a sensible size.
   */
  private fitGun(): void {
    if (!this.vm) return;
    const a = (this.sizeW || innerWidth) / (this.sizeH || innerHeight);
    this.vm.resize(a);
    const cam = this.vm.camera;
    cam.fov = a >= 1 ? 58 : THREE.MathUtils.radToDeg(2 * Math.atan((Math.tan(THREE.MathUtils.degToRad(29)) * 1.5) / a));
    cam.updateProjectionMatrix();
  }

  setZoom(z: number): void {
    if (Math.abs(z - this.zoom) < 1e-3) return;
    this.zoom = z;
    this.applyFov();
  }

  private applyFov(): void {
    const t = Math.tan(THREE.MathUtils.degToRad(this.baseFov) / 2) / this.zoom;
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(t));
    this.camera.updateProjectionMatrix();
  }

  /** A world point for a bearing (rad) and distance (m), on the floor. */
  static ground(yaw: number, dist: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-Math.sin(yaw) * dist, FLOOR, -Math.cos(yaw) * dist);
  }

  /** A ray from the eye through a screen offset (ndc), for bullets. */
  rayAt(ndcX: number, ndcY: number): THREE.Ray {
    this.camera.updateMatrixWorld();
    ray.origin.setFromMatrixPosition(this.camera.matrixWorld);
    ray.direction.set(ndcX, ndcY, 0.5).unproject(this.camera).sub(ray.origin).normalize();
    return ray;
  }

  // ------------------------------------------------------------------ grenades

  /** Where a grenade thrown now would land. */
  flight(): NadeFlight {
    this.camera.updateMatrixWorld();
    const f = tv.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const pitch = Math.asin(Math.max(-1, Math.min(1, f.y))) + THROW_LIFT;
    const yaw = Math.atan2(-f.x, -f.z);
    const vh = Math.cos(pitch) * THROW_SPEED, vy = Math.sin(pitch) * THROW_SPEED;
    const sy = -0.15;
    // y(t) = sy + vy t − g t²/2 = FLOOR
    const a = -GRAV / 2, b = vy, c = sy - FLOOR;
    const t = (-b - Math.sqrt(b * b - 4 * a * c)) / (2 * a);
    const dist = Math.min(30, vh * t);
    return { land: ArWorld.ground(yaw, dist), flight: t, dist };
  }

  private arcPoint(k: number, fl: NadeFlight, out: THREE.Vector3): THREE.Vector3 {
    const t = fl.flight * k;
    const dir = tv2.set(fl.land.x, 0, fl.land.z);
    const d = dir.length() || 1;
    dir.divideScalar(d);
    const vh = d / fl.flight;
    const vy = (FLOOR + 0.15 + (GRAV / 2) * fl.flight * fl.flight) / fl.flight;
    return out.set(dir.x * vh * t, -0.15 + vy * t - (GRAV / 2) * t * t, dir.z * vh * t);
  }

  aimNade(on: boolean, radius = 5): NadeFlight | null {
    this.arc.visible = this.ring.visible = on;
    if (!on) return null;
    const fl = this.flight();
    const m = new THREE.Matrix4();
    // Dots along the arc, bigger as they go out (so they read the same size), skipping the first metre.
    for (let i = 0; i < ARC_DOTS; i++) {
      const k = 0.12 + (0.88 * i) / (ARC_DOTS - 1);
      this.arcPoint(k, fl, tv);
      const r = 0.018 + tv.length() * 0.0045;
      this.arc.setMatrixAt(i, m.makeScale(r, r, r).setPosition(tv));
    }
    this.arc.instanceMatrix.needsUpdate = true;
    this.ring.position.copy(fl.land).setY(FLOOR + 0.02);
    this.ring.scale.setScalar(radius);
    return fl;
  }

  /** Throw: the grenade flies the arc, rolls, and bursts at `fuse` (ms from now). */
  throwNade(kind: 'frag' | 'flash', fuse: number, onBurst?: (at: THREE.Vector3) => void): NadeFlight {
    const fl = this.flight();
    const g = cloneModel('item-grenade');
    const box = new THREE.Box3().setFromObject(g);
    const size = box.getSize(tv).length() || 1;
    g.scale.setScalar(0.12 / size);
    if (kind === 'flash') g.traverse((n) => { const m = n as THREE.Mesh; if (m.isMesh) m.material = new THREE.MeshStandardMaterial({ color: '#c9ccd2', metalness: 0.6, roughness: 0.4 }); });
    g.traverse((n) => { if ((n as THREE.Mesh).isMesh) n.castShadow = true; });
    this.scene.add(g);
    const life = fuse / 1000;
    const roll = tv2.set(fl.land.x, 0, fl.land.z).normalize().multiplyScalar(0.7).clone();
    this.fx.push({
      obj: g, t: 0, life,
      tick: (k, dt) => {
        const t = k * life;
        if (t < fl.flight) this.arcPoint(t / fl.flight, fl, g.position);
        else {
          const r = Math.min(1, (t - fl.flight) / 0.6);
          g.position.copy(fl.land).addScaledVector(roll, 1 - (1 - r) * (1 - r)).setY(FLOOR + 0.04);
        }
        g.rotation.x += dt * (t < fl.flight ? 12 : 3);
        if (k >= 1) {
          const at = g.position.clone();
          if (kind === 'frag') this.explode(at); else this.flashBurst(at);
          onBurst?.(at);
        }
      },
      dispose: () => g.removeFromParent(),
    });
    return fl;
  }

  explode(at: THREE.Vector3, scale = 1): void {
    const fire = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fireTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    fire.position.copy(at).setY(FLOOR + 0.8 * scale);
    this.scene.add(fire);
    const light = this.boom;
    light.position.copy(fire.position);
    this.fx.push({
      obj: fire, t: 0, life: 0.7,
      tick: (k) => {
        fire.scale.setScalar((1.2 + k * 4) * scale);
        fire.material.opacity = 1 - k;
        light.intensity = 40 * (1 - k) * (1 - k);
      },
      dispose: () => { fire.removeFromParent(); if (light.position.equals(fire.position)) light.intensity = 0; fire.material.dispose(); },
    });
    // Shock ring on the floor.
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40), new THREE.MeshBasicMaterial({ color: '#ffd9a0', transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(at).setY(FLOOR + 0.03);
    this.scene.add(ring);
    this.fx.push({ obj: ring, t: 0, life: 0.5, tick: (k) => { ring.scale.setScalar((0.5 + k * 6) * scale); (ring.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k); }, dispose: () => { ring.removeFromParent(); ring.geometry.dispose(); (ring.material as THREE.Material).dispose(); } });
    // Smoke and debris.
    for (let i = 0; i < 9; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, transparent: true, depthWrite: false }));
      const v = new THREE.Vector3((Math.random() - 0.5) * 2.4, 1 + Math.random() * 2, (Math.random() - 0.5) * 2.4);
      s.position.copy(at).setY(FLOOR + 0.4);
      this.scene.add(s);
      const life = 1.6 + Math.random() * 1.4;
      this.fx.push({ obj: s, t: 0, life, tick: (k, dt) => { s.position.addScaledVector(v, dt * (1 - k)); s.scale.setScalar((0.8 + k * 3) * scale); s.material.opacity = 0.75 * (1 - k); }, dispose: () => { s.removeFromParent(); s.material.dispose(); } });
    }
  }

  flashBurst(at: THREE.Vector3): void {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    s.position.copy(at).setY(FLOOR + 0.3);
    this.scene.add(s);
    this.fx.push({ obj: s, t: 0, life: 0.45, tick: (k) => { s.scale.setScalar(1 + k * 7); s.material.opacity = 1 - k; }, dispose: () => { s.removeFromParent(); s.material.dispose(); } });
  }

  /** A bullet streak (world points). */
  tracer(from: THREE.Vector3, to: THREE.Vector3, color = '#ffd27a'): void {
    const geo = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }));
    line.frustumCulled = false;
    this.scene.add(line);
    this.fx.push({ obj: line, t: 0, life: 0.07, tick: (k) => { (line.material as THREE.LineBasicMaterial).opacity = 0.9 * (1 - k); }, dispose: () => { line.removeFromParent(); geo.dispose(); (line.material as THREE.Material).dispose(); } });
  }

  /** Our own shot: a tracer from the gun's muzzle out along the aim ray. */
  shotTracer(r: THREE.Ray, dist: number): void {
    if (!this.vm) return;
    const from = this.vm.muzzleWorld(new THREE.Vector3(), this.camera);
    this.tracer(from, r.at(Math.min(60, dist), new THREE.Vector3()));
  }

  /** A puff where a bullet met something (a bot). */
  impact(at: THREE.Vector3, blood = true): void {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, color: blood ? '#a01818' : '#bbbbbb', transparent: true, depthWrite: false }));
    s.position.copy(at);
    this.scene.add(s);
    this.fx.push({ obj: s, t: 0, life: 0.35, tick: (k) => { s.scale.setScalar(0.15 + k * 0.5); s.material.opacity = 0.9 * (1 - k); }, dispose: () => { s.removeFromParent(); s.material.dispose(); } });
  }

  // ------------------------------------------------------------------ frame

  render(dt: number, q: THREE.Quaternion, vms: VMState | null): void {
    this.camera.quaternion.copy(q);
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]!;
      f.t += dt;
      const k = Math.min(1, f.t / f.life);
      f.tick(k, dt);
      if (k >= 1) { f.dispose?.(); this.fx.splice(i, 1); }
    }
    this.sun.position.set(4, 12, 3);
    this.sun.target.position.set(0, FLOOR, 0);
    const r = this.renderer;
    r.clear();
    r.render(this.scene, this.camera);
    if (this.vm && vms && this.showGun) {
      this.vm.update(dt, vms);
      r.clearDepth();
      r.render(this.vm.scene, this.vm.camera);
    }
  }
}

// ------------------------------------------------------------------ bots

export interface BotShot { dmg: number; hit: boolean }

/**
 * A bot hunting this phone's player: it walks in from somewhere out of sight, then holds, strafes
 * and fires bursts. It lives only in this phone's AR world (its health and kills are the server's).
 */
export class BotSim {
  readonly view: SoldierView;
  yaw = 0;
  dist = 14;
  private want = 7;
  private mode: 'advance' | 'hold' | 'strafe' | 'dead' = 'advance';
  private modeT = 0;
  private dir = 1;
  private holdFor = 2.5;
  private nextBurst = 2.5;
  private burstLeft = 0;
  private burstT = 0;
  private vx = 0;
  private vz = 0;
  private deadT = 0;
  alive = true;
  readonly pos = new THREE.Vector3();

  constructor(readonly id: string, readonly name: string, readonly team: 0 | 1, public weapon: string, scene: THREE.Scene, playerYaw: number) {
    this.view = new SoldierView(team);
    this.view.root.traverse((n) => { if ((n as THREE.Mesh).isMesh) n.castShadow = true; });
    scene.add(this.view.root);
    this.spawn(playerYaw);
  }

  /** Somewhere you aren't looking. */
  spawn(playerYaw: number): void {
    const side = Math.random() < 0.5 ? -1 : 1;
    this.yaw = playerYaw + side * (1.2 + Math.random() * 1.9);
    this.dist = 11 + Math.random() * 5;
    this.want = 4.5 + Math.random() * 4;
    this.mode = 'advance';
    this.modeT = 0;
    this.nextBurst = 2.2 + Math.random() * 1.5;
    this.alive = true;
    this.view.root.visible = true;
    this.deadT = 0;
  }

  die(): void {
    this.alive = false;
    this.mode = 'dead';
    this.deadT = 0;
  }

  /** Step the bot; returns the shots it fired at you this frame. */
  update(dt: number, ctx: { playerYaw: number; moving: number; canShoot: boolean; seen: boolean }, onShot: (s: BotShot) => void): void {
    const prev = this.pos.clone();
    if (this.mode === 'dead') {
      this.deadT += dt;
      if (this.deadT > 3.2) this.view.root.visible = false;
    } else {
      this.modeT += dt;
      if (this.mode === 'advance') {
        this.dist = Math.max(this.want, this.dist - dt * 1.7);
        this.yaw += this.dir * dt * 0.05;
        if (this.dist <= this.want + 0.01) { this.mode = 'hold'; this.modeT = 0; }
      } else if (this.mode === 'hold') {
        if (this.modeT > this.holdFor) { this.mode = 'strafe'; this.modeT = 0; this.dir = Math.random() < 0.5 ? -1 : 1; }
      } else if (this.mode === 'strafe') {
        this.yaw += (this.dir * dt * 1.9) / Math.max(2, this.dist);
        this.dist = Math.max(3, Math.min(14, this.dist + (Math.random() - 0.5) * dt * 2));
        if (this.modeT > 1.6) { this.mode = 'hold'; this.modeT = 0; this.holdFor = 1.5 + Math.random() * 2.5; }
      }
      // Shooting: bursts of three.
      this.nextBurst -= dt;
      if (this.nextBurst <= 0 && ctx.canShoot && this.mode !== 'advance') {
        this.burstLeft = 3;
        this.burstT = 0;
        this.nextBurst = 2.2 + Math.random() * 1.8;
      }
      if (this.burstLeft > 0) {
        this.burstT -= dt;
        if (this.burstT <= 0) {
          this.burstLeft--;
          this.burstT = 0.11;
          this.view.fired();
          // Harder to hit someone on the move; and a bot you haven't turned to face yet is less sure of you.
          const p = Math.max(0.12, Math.min(0.4, 0.46 - this.dist * 0.025)) * (ctx.moving > 0.35 ? 0.55 : 1) * (ctx.seen ? 1 : 0.5);
          const hit = Math.random() < p;
          onShot({ dmg: hit ? 12 + Math.round(Math.random() * 4) : 0, hit });
        }
      }
    }
    ArWorld.ground(this.yaw, this.dist, this.pos);
    if (dt > 0) { this.vx = (this.pos.x - prev.x) / dt; this.vz = (this.pos.z - prev.z) / dt; }
    this.view.update({
      x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw + Math.PI, pitch: 0.05, vx: this.vx, vz: this.vz,
      crouch: false, sprint: this.mode === 'advance', slide: false, ads: false, alive: this.alive, weapon: this.weapon, camo: 'none', reloading: false,
    }, dt);
  }

  /** Did this ray hit the bot? Head sphere, torso and legs capsules. */
  hit(r: THREE.Ray): { region: 'head' | 'body' | 'limb'; dist: number; at: THREE.Vector3 } | null {
    if (!this.alive || !this.view.root.visible) return null;
    const head = this.view.head;
    if (r.distanceSqToPoint(head) < 0.15 * 0.15) return { region: 'head', dist: r.origin.distanceTo(head), at: head.clone() };
    const base = this.pos;
    const segs: Array<['body' | 'limb', number, number, number]> = [['body', 0.85, 1.5, 0.25], ['limb', 0.05, 0.85, 0.17]];
    for (const [region, y0, y1, rad] of segs) {
      const a = tv.set(base.x, base.y + y0, base.z), b = tv2.set(base.x, base.y + y1, base.z);
      const at = new THREE.Vector3();
      const d2 = r.distanceSqToSegment(a, b, undefined, at);
      if (d2 < rad * rad) return { region, dist: r.origin.distanceTo(at), at };
    }
    return null;
  }

  muzzle(): THREE.Vector3 {
    return this.view.muzzle;
  }

  dispose(): void {
    this.view.dispose();
  }
}
