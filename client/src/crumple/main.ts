/**
 * Crumple Zone — soft-body driving sandbox. Every vehicle is a node-and-beam structure stepped at
 * 2 kHz: suspension, chassis flex, crumple zones, torn-off wheels. Three maps, seven cars, AI
 * traffic, chase / orbit / hood / driver cameras, slow motion and a beam-stress view.
 */
import * as THREE from 'three';
import './styles.css';
import { CARS, carById, type CarSpec } from './sim/specs';
import { buildStructure } from './sim/structure';
import { Vehicle } from './sim/vehicle';
import { PhysicsWorld } from './sim/world';
import { MAPS } from './world/maps';
import { buildMap, spawnPose, surfaceY, type BuiltMap, type Lane } from './world/mapgen';
import { WorldView } from './render/worldView';
import { CarView } from './render/carView';
import { buildProcCar, type CarModel } from './render/procCar';
import { buildConceptCar, loadConceptTemplate } from './render/conceptCar';
import { makeCarMaterials } from './render/materials';
import { AIDriver } from './ai';
import { Input } from './input';
import { Audio } from './audio';

type SkyName = 'day' | 'dusk' | 'overcast';
const SKY: Record<SkyName, { sunAz: number; sunEl: number; horizon: string; sun: string; sunI: number; hemi: number }> = {
  day: { sunAz: 3.7368, sunEl: 0.8376, horizon: '#bec1cc', sun: '#fff4e2', sunI: 3.2, hemi: 0.5 },
  dusk: { sunAz: 3.7981, sunEl: 0.16, horizon: '#c49a7c', sun: '#ffb27a', sunI: 2.4, hemi: 0.35 },
  overcast: { sunAz: 3.657, sunEl: 0.6, horizon: '#9ea2a8', sun: '#e8ecf0', sunI: 1.1, hemi: 0.75 },
};

interface Car {
  v: Vehicle;
  view: CarView;
  spec: CarSpec;
  paint: string;
  ai?: AIDriver;
  wreckAt?: number;
}

const params = new URLSearchParams(location.search);
const CAM_MODES = ['Chase', 'Orbit', 'Hood', 'Driver'] as const;

class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.08, 6000);
  readonly sun = new THREE.DirectionalLight('#fff', 3);
  readonly hemi = new THREE.HemisphereLight('#cfe3ff', '#5a5040', 0.5);
  readonly input: Input;
  readonly audio = new Audio();
  map: BuiltMap | null = null;
  worldView: WorldView | null = null;
  physics: PhysicsWorld | null = null;
  player: Car | null = null;
  traffic: Car[] = [];
  parked: Car[] = [];
  settings = {
    map: params.get('map') ?? 'proving',
    car: params.get('car') ?? 'aurelia',
    paint: '',
    traffic: Number(params.get('traffic') ?? 6),
    sky: (params.get('sky') as SkyName) ?? 'day',
    mph: false,
  };
  camMode = Number(params.get('cam') ?? 0);
  private camYaw = 0;
  private camPitch = 0.22;
  private camDist = 0;
  private orbitYaw = 0;
  private orbitTimer = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private camPos = new THREE.Vector3();
  private sunDir = new THREE.Vector3();
  private spawnIdx = 0;
  private hud!: HTMLDivElement;
  private gauge!: HTMLCanvasElement;
  private menu!: HTMLDivElement;
  private pauseMenu!: HTMLDivElement;
  private toastEl!: HTMLDivElement;
  private infoEl!: HTMLDivElement;
  private helpEl!: HTMLDivElement;
  private loadingEl!: HTMLDivElement;
  private last = performance.now();
  private fps = 60;
  private debugBeams = false;
  playing = false;
  private conceptTpl: THREE.Group | null = null;
  private envCache = new Map<SkyName, { bg: THREE.Texture; env: THREE.Texture }>();

  constructor(root: HTMLElement) {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(window.devicePixelRatio);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.domElement.className = 'cz-canvas';
    root.appendChild(r.domElement);
    this.input = new Input(r.domElement);
    this.scene.add(this.sun, this.sun.target, this.hemi);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -60;
    sc.right = sc.top = 60;
    sc.near = 1;
    sc.far = 600;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.buildUI(root);
    addEventListener('resize', () => this.resize());
    this.resize();
    requestAnimationFrame(() => this.frame());
    (window as unknown as { __cz: Game }).__cz = this;
    if (params.get('autostart')) void this.start();
  }

  private resize(): void {
    const w = innerWidth,
      h = innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ sky
  private async setSky(name: SkyName): Promise<void> {
    let e = this.envCache.get(name);
    if (!e) {
      const bg = await new THREE.TextureLoader().loadAsync(`/assets/fps/sky/${name}.webp`);
      bg.mapping = THREE.EquirectangularReflectionMapping;
      bg.colorSpace = THREE.SRGBColorSpace;
      const pm = new THREE.PMREMGenerator(this.renderer);
      const env = pm.fromEquirectangular(bg).texture;
      pm.dispose();
      e = { bg, env };
      this.envCache.set(name, e);
    }
    const s = SKY[name];
    this.scene.background = e.bg;
    this.scene.environment = e.env;
    this.scene.environmentIntensity = name === 'overcast' ? 1.1 : 0.9;
    const az = s.sunAz - Math.PI;
    this.sunDir.set(Math.cos(az) * Math.cos(s.sunEl), Math.sin(s.sunEl), Math.sin(az) * Math.cos(s.sunEl)).normalize();
    this.sun.color.set(s.sun);
    this.sun.intensity = s.sunI;
    this.hemi.intensity = s.hemi;
    const fog = this.map?.def.fog;
    this.scene.fog = new THREE.Fog(s.horizon, fog?.[1] ?? 400, fog?.[2] ?? 2500);
  }

  // ------------------------------------------------------------------ session
  async start(): Promise<void> {
    this.menu.classList.add('cz-hidden');
    this.loadingEl.classList.remove('cz-hidden');
    this.loadingEl.textContent = 'Generating terrain…';
    this.audio.start();
    await new Promise((r) => setTimeout(r, 30));
    this.teardown();
    const def = MAPS.find((m) => m.id === this.settings.map) ?? MAPS[0]!;
    const t0 = performance.now();
    this.map = buildMap(def);
    this.physics = new PhysicsWorld(this.map.hf, this.map.statics);
    this.worldView = new WorldView(this.scene, this.map);
    console.log(`map ${def.id} built in ${(performance.now() - t0).toFixed(0)} ms`);
    this.loadingEl.textContent = 'Preparing vehicles…';
    await new Promise((r) => setTimeout(r, 10));
    await this.setSky(this.settings.sky);
    try {
      this.conceptTpl ??= await loadConceptTemplate(this.renderer);
    } catch (e) {
      console.warn('concept car failed to load', e);
    }
    const pose = spawnPose(this.map, this.spawnIdx);
    this.player = await this.spawnCar(this.settings.car, this.settings.paint || carById(this.settings.car).paints[0]!, pose.x, pose.y, pose.z, pose.yaw);
    this.camYaw = pose.yaw;
    this.worldView.update(new THREE.Vector3(pose.x, pose.y, pose.z), true);
    for (let i = 0; i < this.settings.traffic; i++) await this.addTraffic();
    this.loadingEl.classList.add('cz-hidden');
    this.hud.classList.remove('cz-hidden');
    this.playing = true;
    this.toast(`${def.name} — ${pose.name}`);
  }

  private teardown(): void {
    for (const c of [...this.traffic, ...this.parked, ...(this.player ? [this.player] : [])]) c.view.dispose();
    this.traffic = [];
    this.parked = [];
    this.player = null;
    if (this.worldView) {
      this.scene.remove(this.worldView.group);
      this.worldView.group.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
      });
    }
    this.worldView = null;
    this.physics = null;
  }

  async spawnCar(id: string, paint: string, x: number, y: number, z: number, yaw: number): Promise<Car> {
    const spec = carById(id);
    let model: CarModel;
    let mats = null;
    if (spec.visual === 'concept' && this.conceptTpl) {
      model = buildConceptCar(spec, this.conceptTpl, paint);
    } else {
      const s = spec.visual === 'concept' ? carById('meridian') : spec;
      mats = makeCarMaterials(paint);
      model = buildProcCar(s, mats);
      if (s !== spec) return this.spawnCar('meridian', paint, x, y, z, yaw);
    }
    const st = buildStructure(spec, model.shape);
    const v = new Vehicle(spec, st);
    v.place(x, y + 0.08, z, yaw);
    this.physics!.add(v);
    const view = new CarView(this.scene, v, model, mats, spec.visual !== 'concept');
    view.update();
    return { v, view, spec, paint };
  }

  removeCar(c: Car): void {
    this.physics?.remove(c.v);
    c.view.dispose();
  }

  private laneStart(lane: Lane, minDistPlayer: number): { x: number; y: number; z: number; yaw: number; idx: number } | null {
    const P = this.player?.v.frame;
    for (let attempt = 0; attempt < 30; attempt++) {
      const idx = Math.floor(Math.random() * (lane.closed ? lane.n : lane.n - 40));
      const x = lane.pts[idx * 3]!,
        z = lane.pts[idx * 3 + 2]!;
      const j = Math.min(lane.n - 1, idx + 2);
      const dx = lane.pts[j * 3]! - x,
        dz = lane.pts[j * 3 + 2]! - z;
      if (P && Math.hypot(P.ox - x, P.oz - z) < minDistPlayer) continue;
      if ([...this.traffic, ...this.parked].some((c) => Math.hypot(c.v.frame.ox - x, c.v.frame.oz - z) < 30)) continue;
      return { x, y: Math.max(lane.pts[idx * 3 + 1]!, surfaceY(this.map!, x, z)), z, yaw: Math.atan2(-dx, -dz), idx };
    }
    return null;
  }

  async addTraffic(): Promise<void> {
    const lanes = this.map?.lanes ?? [];
    if (!lanes.length) return;
    const total = lanes.reduce((a, l) => a + l.n, 0);
    let pick = Math.random() * total;
    let lane = lanes[0]!;
    for (const l of lanes) {
      pick -= l.n;
      if (pick <= 0) {
        lane = l;
        break;
      }
    }
    const at = this.laneStart(lane, 70);
    if (!at) return;
    const pool = CARS.filter((c) => c.visual === 'proc');
    const spec = pool[Math.floor(Math.random() * pool.length)]!;
    const car = await this.spawnCar(spec.id, spec.paints[Math.floor(Math.random() * spec.paints.length)]!, at.x, at.y, at.z, at.yaw);
    car.v.launch(lane.speed * 0.6);
    car.v.tcs = true;
    car.ai = new AIDriver(car.v, lane, at.idx, this.map!.lanes);
    this.traffic.push(car);
  }

  private relocate(c: Car): void {
    const lanes = this.map!.lanes;
    const lane = lanes[Math.floor(Math.random() * lanes.length)]!;
    const at = this.laneStart(lane, 220);
    if (!at) return;
    c.v.repair();
    c.v.place(at.x, at.y + 0.08, at.z, at.yaw);
    c.v.launch(lane.speed * 0.6);
    c.ai = new AIDriver(c.v, lane, at.idx, lanes);
    c.wreckAt = undefined;
  }

  async spawnParked(): Promise<void> {
    if (!this.player) return;
    const f = this.player.v.frame;
    const x = f.ox + f.fx * 14,
      z = f.oz + f.fz * 14;
    const pool = CARS.filter((c) => c.visual === 'proc');
    const spec = pool[Math.floor(Math.random() * pool.length)]!;
    const yaw = Math.atan2(-f.fx, -f.fz) + Math.PI / 2;
    const car = await this.spawnCar(spec.id, spec.paints[Math.floor(Math.random() * spec.paints.length)]!, x, surfaceY(this.map!, x, z) + 0.2, z, yaw);
    this.parked.push(car);
    if (this.parked.length > 6) this.removeCar(this.parked.shift()!);
    this.toast(`Parked ${spec.name} ahead`);
  }

  async swapPlayerCar(id: string, paint?: string): Promise<void> {
    if (!this.player || !this.map) return;
    const f = this.player.v.frame;
    const yaw = Math.atan2(-f.fx, -f.fz);
    const x = f.ox,
      z = f.oz;
    this.removeCar(this.player);
    this.settings.car = id;
    this.settings.paint = paint ?? carById(id).paints[0]!;
    this.player = await this.spawnCar(id, this.settings.paint, x, surfaceY(this.map, x, z) + 0.3, z, yaw);
  }

  /** Repair in place (R) or back at a spawn point (Shift+R / next spawn). */
  resetPlayer(toSpawn: boolean): void {
    const p = this.player;
    if (!p || !this.map) return;
    let x: number, y: number, z: number, yaw: number;
    if (toSpawn) {
      const s = spawnPose(this.map, this.spawnIdx);
      ({ x, y, z, yaw } = s);
      this.toast(s.name);
    } else {
      const f = p.v.frame;
      x = f.ox;
      z = f.oz;
      yaw = Math.atan2(-f.fx, -f.fz);
      if (!Number.isFinite(x)) {
        const s = spawnPose(this.map, this.spawnIdx);
        ({ x, z, yaw } = s);
      }
      y = surfaceY(this.map, x, z);
    }
    p.v.repair();
    p.v.place(x, y + 0.25, z, yaw);
    this.camYaw = yaw;
  }

  // ------------------------------------------------------------------ frame
  private frame(): void {
    requestAnimationFrame(() => this.frame());
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.fps += (1 / Math.max(1e-3, dt) - this.fps) * 0.05;
    if (this.playing && this.player && this.physics && this.map) this.tick(dt);
    else this.idleCamera(dt);
    this.renderer.render(this.scene, this.camera);
    this.input.endFrame();
  }

  private idleCamera(dt: number): void {
    if (!this.scene.background) void this.setSky('day');
    const t = performance.now() / 1000;
    this.camera.position.set(Math.sin(t * 0.05) * 30, 8, Math.cos(t * 0.05) * 30);
    this.camera.lookAt(0, 2, 0);
    void dt;
  }

  private tick(dt: number): void {
    const inp = this.input;
    const p = this.player!;
    const physics = this.physics!;
    this.handleKeys();
    const d = inp.read(dt);
    const c = p.v.ctl;
    c.throttle = d.throttle;
    c.brake = d.brake;
    c.steer = d.steer;
    c.handbrake = d.handbrake;
    c.shiftUp = d.shiftUp;
    c.shiftDown = d.shiftDown;
    this.audio.horn(inp.down('KeyH'));
    // AI.
    const all = physics.vehicles;
    for (const t of this.traffic) {
      t.ai?.update(dt, all);
      if (t.ai?.wrecked && t.wreckAt === undefined) t.wreckAt = performance.now();
    }
    physics.step(dt);
    // NaN guard.
    for (const car of [p, ...this.traffic, ...this.parked]) if (car.v.broken()) car === p ? this.resetPlayer(false) : this.relocate(car);
    // Traffic upkeep.
    const pf = p.v.frame;
    for (const t of this.traffic) {
      const dist = Math.hypot(t.v.frame.ox - pf.ox, t.v.frame.oz - pf.oz);
      if ((t.wreckAt !== undefined && performance.now() - t.wreckAt > (t.ai?.ended ? 1500 : 12000) && dist > 120) || dist > 1100) this.relocate(t);
      if (t.v.crashEnergy > 0) this.audio.remoteCrash(t.v.crashEnergy, dist);
    }
    for (const car of [p, ...this.traffic, ...this.parked]) car.view.update();
    this.updateCamera(dt, d.look);
    this.worldView!.update(this.camera.position);
    // Shadows follow the player.
    const focus = new THREE.Vector3(pf.ox, pf.oy, pf.oz);
    this.sun.position.copy(focus).addScaledVector(this.sunDir, 250);
    this.sun.target.position.copy(focus);
    this.audio.update(p.v, this.camera.position.distanceTo(focus));
    this.drawHud();
  }

  private handleKeys(): void {
    const i = this.input;
    const p = this.player!;
    if (i.hit('Escape') || i.hit('Pad9')) this.togglePause();
    if (i.hit('KeyR') || i.hit('Pad3')) this.resetPlayer(i.down('ShiftLeft') || i.down('ShiftRight'));
    if (i.hit('Backspace')) {
      this.spawnIdx = (this.spawnIdx + 1) % this.map!.def.spawns.length;
      this.resetPlayer(true);
    }
    if (i.hit('KeyC') || i.hit('Pad8')) {
      this.camMode = (this.camMode + 1) % CAM_MODES.length;
      this.lookYaw = this.lookPitch = 0;
      this.toast(`Camera: ${CAM_MODES[this.camMode]}`);
    }
    if (i.hit('KeyL')) {
      p.view.setLights(!p.view.lightsOn);
      this.toast(p.view.lightsOn ? 'Headlights on' : 'Headlights off');
    }
    if (i.hit('KeyM')) {
      p.v.autoGearbox = !p.v.autoGearbox;
      if (!p.v.autoGearbox && p.v.gear < 1) p.v.gear = 1;
      this.toast(p.v.autoGearbox ? 'Automatic gearbox' : 'Manual gearbox (Q / E)');
    }
    if (i.hit('KeyB')) {
      this.debugBeams = !this.debugBeams;
      for (const c of [p, ...this.traffic, ...this.parked]) c.view.setDebug(this.debugBeams);
      this.toast(this.debugBeams ? 'Node / beam view' : 'Normal view');
    }
    if (i.hit('KeyJ')) {
      this.physics!.paused = !this.physics!.paused;
      this.toast(this.physics!.paused ? 'Physics paused' : 'Physics running');
    }
    const scales = [1, 0.5, 0.25, 0.1, 0.03];
    if (i.hit('BracketLeft') || i.hit('BracketRight')) {
      let k = scales.indexOf(this.physics!.timeScale);
      if (k < 0) k = 0;
      k = this.input.down('BracketLeft') || k < 0 ? Math.min(scales.length - 1, k + 1) : Math.max(0, k - 1);
      this.physics!.timeScale = scales[k]!;
      this.toast(`Time ×${scales[k]}`);
    }
    if (i.hit('KeyP')) void this.spawnParked();
    if (i.hit('KeyU')) this.settings.mph = !this.settings.mph;
    if (i.hit('KeyT')) {
      p.v.tcs = !p.v.tcs;
      this.toast(p.v.tcs ? 'Traction control on' : 'Traction control off');
    }
    if (i.hit('KeyY')) {
      p.v.abs = !p.v.abs;
      this.toast(p.v.abs ? 'ABS on' : 'ABS off');
    }
    if (i.hit('F1') || i.hit('Slash')) this.helpEl.classList.toggle('cz-hidden');
    if (i.hit('KeyN')) {
      p.v.engineOn = !p.v.engineOn;
      this.toast(p.v.engineOn ? 'Engine started' : 'Engine off');
    }
  }

  private updateCamera(dt: number, look: { x: number; y: number }): void {
    const v = this.player!.v;
    const f = v.frame;
    const cam = this.camera;
    const drag = this.input.drag;
    const heading = Math.atan2(-f.fx, -f.fz);
    const mode = CAM_MODES[this.camMode]!;
    const len = v.spec.shape ? v.spec.shape.zR - v.spec.shape.zF : 4.4;
    const mdx = drag.dx + look.x * dt * 600;
    const mdy = drag.dy + look.y * dt * 400;
    drag.dx = drag.dy = 0;
    if (mode === 'Chase' || mode === 'Orbit') {
      if (!this.camDist) this.camDist = len + 2.2;
      this.camDist = Math.max(3, Math.min(40, this.camDist * (1 + drag.wheel * 0.1)));
      drag.wheel = 0;
      if (Math.abs(mdx) + Math.abs(mdy) > 0) {
        this.orbitYaw -= mdx * 0.005;
        this.camPitch = Math.max(-0.2, Math.min(1.35, this.camPitch + mdy * 0.004));
        this.orbitTimer = 2.5;
      }
      const target = new THREE.Vector3(f.ox, f.oy, f.oz).addScaledVector(new THREE.Vector3(f.ux, f.uy, f.uz), 0.8);
      if (mode === 'Chase') {
        // Follow the car's heading (or the direction of travel when reversing fast).
        let want = heading;
        if (v.fwdSpeed < -3) want = heading;
        const diff = Math.atan2(Math.sin(want - this.camYaw), Math.cos(want - this.camYaw));
        this.camYaw += diff * Math.min(1, dt * 3.5);
        if (this.orbitTimer > 0) this.orbitTimer -= dt;
        else {
          this.orbitYaw *= Math.max(0, 1 - dt * 2);
          this.camPitch += (0.22 - this.camPitch) * Math.min(1, dt * 1.5);
        }
      } else this.camYaw = 0;
      const yaw = this.camYaw + this.orbitYaw;
      const dist = this.camDist;
      const desired = new THREE.Vector3(target.x + Math.sin(yaw) * Math.cos(this.camPitch) * dist, target.y + Math.sin(this.camPitch) * dist + 0.4, target.z + Math.cos(yaw) * Math.cos(this.camPitch) * dist);
      // Keep the camera on this side of walls, buildings and bridge decks.
      const st = this.map!.statics;
      const hitT = st.segment(target.x, target.y, target.z, desired.x - target.x, desired.y - target.y, desired.z - target.z);
      if (hitT < 1) desired.lerpVectors(target, desired, Math.max(0.15, hitT - 0.35 / dist));
      const gy = this.map!.hf.height(desired.x, desired.z) + 0.6;
      if (desired.y < gy) desired.y = gy;
      if (this.camPos.lengthSq() === 0 || this.camPos.distanceTo(desired) > 60 || hitT < 1) this.camPos.copy(desired);
      else this.camPos.lerp(desired, Math.min(1, dt * 12));
      cam.position.copy(this.camPos);
      cam.up.set(0, 1, 0);
      cam.lookAt(target);
      cam.fov = 58 + Math.min(14, v.speed * 0.18);
    } else {
      // Attached cameras: hood or driver's eye.
      this.lookYaw = Math.max(-2.4, Math.min(2.4, this.lookYaw - mdx * 0.004));
      this.lookPitch = Math.max(-0.9, Math.min(0.9, this.lookPitch - mdy * 0.004));
      if (!drag.active && !look.x && !look.y) {
        this.lookYaw *= Math.max(0, 1 - dt * 3);
        this.lookPitch *= Math.max(0, 1 - dt * 3);
      }
      const s = v.spec;
      let local: THREE.Vector3;
      if (mode === 'Hood') local = new THREE.Vector3(0, (s.wheelR * 2 + 0.5) * 1.05, s.frontAxle + 0.55);
      else local = new THREE.Vector3(...this.player!.view.head);
      const R = new THREE.Matrix4().set(f.rx, f.ux, -f.fx, 0, f.ry, f.uy, -f.fy, 0, f.rz, f.uz, -f.fz, 0, 0, 0, 0, 1);
      const pos = local.clone().applyMatrix4(R).add(new THREE.Vector3(f.ox, f.oy, f.oz));
      cam.position.copy(pos);
      const q = new THREE.Quaternion().setFromRotationMatrix(R);
      q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(this.lookPitch - 0.06, this.lookYaw, 0, 'YXZ')));
      cam.quaternion.copy(q);
      cam.fov = mode === 'Driver' ? 68 : 64;
    }
    cam.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ UI
  private buildUI(root: HTMLElement): void {
    const ui = document.createElement('div');
    ui.className = 'cz-ui';
    root.appendChild(ui);
    ui.innerHTML = `
      <div class="cz-hud cz-hidden">
        <div class="cz-info"></div>
        <canvas class="cz-gauge" width="440" height="240"></canvas>
        <div class="cz-toast"></div>
        <div class="cz-hint">Esc menu · R reset · C camera · B beams · [ ] slow-mo · F1 help</div>
      </div>
      <div class="cz-loading cz-hidden"></div>
      <div class="cz-help cz-hidden">
        <h3>Controls</h3>
        <table>
          <tr><td>W / ↑</td><td>Throttle</td><td>S / ↓</td><td>Brake · reverse when stopped</td></tr>
          <tr><td>A D / ← →</td><td>Steer</td><td>Space</td><td>Handbrake</td></tr>
          <tr><td>R</td><td>Repair &amp; reset here</td><td>Shift+R</td><td>Back to spawn</td></tr>
          <tr><td>Backspace</td><td>Next spawn point</td><td>P</td><td>Park a car ahead (crash test)</td></tr>
          <tr><td>C</td><td>Camera: chase / orbit / hood / driver</td><td>Mouse drag · wheel</td><td>Look / orbit · zoom</td></tr>
          <tr><td>[ / ]</td><td>Slow motion / faster</td><td>J</td><td>Pause physics</td></tr>
          <tr><td>B</td><td>Node &amp; beam stress view</td><td>M</td><td>Auto / manual gearbox (Q E)</td></tr>
          <tr><td>T / Y</td><td>Traction control / ABS</td><td>L · H · N</td><td>Lights · horn · engine</td></tr>
          <tr><td>U</td><td>km/h ⇄ mph</td><td>Gamepad</td><td>RT/LT pedals · stick · A handbrake · Y reset · Start menu</td></tr>
        </table>
        <p>Press F1 to close.</p>
      </div>
      <div class="cz-menu"></div>
      <div class="cz-pause cz-hidden"></div>`;
    this.hud = ui.querySelector('.cz-hud')!;
    this.gauge = ui.querySelector('.cz-gauge')!;
    this.toastEl = ui.querySelector('.cz-toast')!;
    this.infoEl = ui.querySelector('.cz-info')!;
    this.helpEl = ui.querySelector('.cz-help')!;
    this.loadingEl = ui.querySelector('.cz-loading')!;
    this.menu = ui.querySelector('.cz-menu')!;
    this.pauseMenu = ui.querySelector('.cz-pause')!;
    this.renderMenu();
    if (params.get('autostart')) this.menu.classList.add('cz-hidden');
  }

  private renderMenu(): void {
    const s = this.settings;
    const carCard = (c: CarSpec) => `
      <button class="cz-card ${c.id === s.car ? 'on' : ''}" data-car="${c.id}">
        <span class="cz-swatch" style="background:${c.id === s.car && s.paint ? s.paint : c.paints[0]}"></span>
        <b>${c.name}</b><i>${c.klass} · ${c.drive.toUpperCase()} · ${Math.round(c.mass)} kg</i><small>${c.blurb}</small>
      </button>`;
    const spec = carById(s.car);
    this.menu.innerHTML = `
      <div class="cz-menu-in">
        <a class="cz-back" href="/">← Arcade</a>
        <h1>CRUMPLE<span>ZONE</span></h1>
        <p class="cz-sub">Soft-body driving sandbox · every car is a node-and-beam structure simulated at 2000 Hz</p>
        <h2>Map</h2>
        <div class="cz-row">${MAPS.map((m) => `<button class="cz-card map ${m.id === s.map ? 'on' : ''}" data-map="${m.id}"><b>${m.name}</b><small>${m.blurb}</small></button>`).join('')}</div>
        <h2>Vehicle</h2>
        <div class="cz-row cars">${CARS.map(carCard).join('')}</div>
        <div class="cz-opts">
          <label>Paint <span class="cz-paints">${spec.paints.map((p) => `<button class="cz-dot ${p === (s.paint || spec.paints[0]) ? 'on' : ''}" data-paint="${p}" style="background:${p}"></button>`).join('')}</span></label>
          <label>Traffic <input type="range" min="0" max="12" value="${s.traffic}" data-traffic /> <b>${s.traffic}</b></label>
          <label>Sky <select data-sky>${(['day', 'dusk', 'overcast'] as SkyName[]).map((k) => `<option ${k === s.sky ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
        </div>
        <button class="cz-go">DRIVE</button>
        <p class="cz-credit">Hero car: “Car Concept” by Khronos Group (CC BY 4.0), from a CC0 model by Unity Fan · textures &amp; skies: Poly Haven (CC0) · engine recordings: Wikimedia Commons (CC BY-SA)</p>
      </div>`;
    this.menu.querySelectorAll<HTMLButtonElement>('[data-map]').forEach((b) => (b.onclick = () => ((s.map = b.dataset.map!), this.renderMenu())));
    this.menu.querySelectorAll<HTMLButtonElement>('[data-car]').forEach((b) => (b.onclick = () => ((s.car = b.dataset.car!), (s.paint = ''), this.renderMenu())));
    this.menu.querySelectorAll<HTMLButtonElement>('[data-paint]').forEach((b) => (b.onclick = () => ((s.paint = b.dataset.paint!), this.renderMenu())));
    const tr = this.menu.querySelector<HTMLInputElement>('[data-traffic]')!;
    tr.oninput = () => {
      s.traffic = Number(tr.value);
      tr.nextElementSibling!.textContent = tr.value;
    };
    const sk = this.menu.querySelector<HTMLSelectElement>('[data-sky]')!;
    sk.onchange = () => (s.sky = sk.value as SkyName);
    this.menu.querySelector<HTMLButtonElement>('.cz-go')!.onclick = () => {
      this.spawnIdx = 0;
      void this.start();
    };
  }

  private togglePause(): void {
    const open = this.pauseMenu.classList.toggle('cz-hidden') === false;
    if (this.physics) this.physics.paused = open;
    if (!open) return;
    const p = this.player!;
    this.pauseMenu.innerHTML = `
      <div class="cz-pause-in">
        <h2>Paused</h2>
        <button data-a="resume">Resume</button>
        <h3>Change vehicle</h3>
        <div class="cz-mini">${CARS.map((c) => `<button data-car="${c.id}" class="${c.id === p.spec.id ? 'on' : ''}">${c.name}</button>`).join('')}</div>
        <div class="cz-paints">${p.spec.paints.map((c) => `<button class="cz-dot" data-paint="${c}" style="background:${c}"></button>`).join('')}</div>
        <h3>World</h3>
        <div class="cz-mini">
          <button data-a="park">Park a car ahead</button>
          <button data-a="traffic+">+ Traffic (${this.traffic.length})</button>
          <button data-a="traffic-">− Traffic</button>
          <button data-a="spawn">Next spawn point</button>
          ${(['day', 'dusk', 'overcast'] as SkyName[]).map((k) => `<button data-sky="${k}">${k}</button>`).join('')}
        </div>
        <h3>Assists</h3>
        <div class="cz-mini">
          <button data-a="abs">ABS: ${p.v.abs ? 'on' : 'off'}</button>
          <button data-a="tcs">Traction control: ${p.v.tcs ? 'on' : 'off'}</button>
          <button data-a="gear">Gearbox: ${p.v.autoGearbox ? 'auto' : 'manual'}</button>
          <button data-a="help">Controls</button>
        </div>
        <button data-a="menu" class="cz-quit">Main menu</button>
      </div>`;
    const act = async (a: string) => {
      if (a === 'resume') this.togglePause();
      if (a === 'park') {
        this.togglePause();
        await this.spawnParked();
      }
      if (a === 'traffic+') await this.addTraffic();
      if (a === 'traffic-') {
        const t = this.traffic.pop();
        if (t) this.removeCar(t);
      }
      if (a === 'spawn') {
        this.spawnIdx = (this.spawnIdx + 1) % this.map!.def.spawns.length;
        this.resetPlayer(true);
        this.togglePause();
        return;
      }
      if (a === 'abs') p.v.abs = !p.v.abs;
      if (a === 'tcs') p.v.tcs = !p.v.tcs;
      if (a === 'gear') p.v.autoGearbox = !p.v.autoGearbox;
      if (a === 'help') this.helpEl.classList.remove('cz-hidden');
      if (a === 'menu') {
        this.pauseMenu.classList.add('cz-hidden');
        this.playing = false;
        this.teardown();
        this.hud.classList.add('cz-hidden');
        this.menu.classList.remove('cz-hidden');
        this.renderMenu();
        return;
      }
      if (a !== 'resume' && a !== 'park') {
        this.togglePause();
        this.togglePause();
      }
    };
    this.pauseMenu.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((b) => (b.onclick = () => void act(b.dataset.a!)));
    this.pauseMenu.querySelectorAll<HTMLButtonElement>('[data-car]').forEach(
      (b) =>
        (b.onclick = async () => {
          await this.swapPlayerCar(b.dataset.car!);
          this.togglePause();
        }),
    );
    this.pauseMenu.querySelectorAll<HTMLButtonElement>('[data-paint]').forEach(
      (b) =>
        (b.onclick = async () => {
          await this.swapPlayerCar(p.spec.id, b.dataset.paint!);
          this.togglePause();
        }),
    );
    this.pauseMenu.querySelectorAll<HTMLButtonElement>('[data-sky]').forEach((b) => (b.onclick = () => void this.setSky((this.settings.sky = b.dataset.sky as SkyName))));
  }

  private toastTimer = 0;
  toast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('on'), 2200);
  }

  private drawHud(): void {
    const v = this.player!.v;
    const g = this.gauge.getContext('2d')!;
    const W = this.gauge.width,
      H = this.gauge.height;
    g.clearRect(0, 0, W, H);
    const cx = 300,
      cy = 150,
      R = 82;
    const red = v.spec.engine.redline;
    const maxR = Math.ceil((red * 1.1) / 1000) * 1000;
    const a0 = Math.PI * 0.8,
      a1 = Math.PI * 2.2;
    g.lineWidth = 10;
    g.strokeStyle = 'rgba(0,0,0,0.45)';
    g.beginPath();
    g.arc(cx, cy, R, a0, a1);
    g.stroke();
    const ar = (rpm: number) => a0 + (a1 - a0) * Math.min(1, rpm / maxR);
    g.strokeStyle = 'rgba(255,60,40,0.85)';
    g.beginPath();
    g.arc(cx, cy, R, ar(red), a1);
    g.stroke();
    g.strokeStyle = v.rpm > red * 0.95 ? '#ff5a3c' : '#f2f5f8';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(cx, cy, R, a0, ar(v.rpm));
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.font = '600 13px "Barlow Condensed", sans-serif';
    g.textAlign = 'center';
    for (let k = 0; k <= maxR; k += 1000) {
      const a = ar(k);
      g.fillText(String(k / 1000), cx + Math.cos(a) * (R - 22), cy + Math.sin(a) * (R - 22) + 4);
    }
    const kmh = Math.abs(v.fwdSpeed) * 3.6;
    const spd = this.settings.mph ? kmh / 1.609 : kmh;
    g.fillStyle = '#fff';
    g.font = '700 46px "Russo One", sans-serif';
    g.fillText(String(Math.round(spd)), cx, cy + 10);
    g.font = '600 14px "Barlow Condensed", sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.fillText(this.settings.mph ? 'MPH' : 'KM/H', cx, cy + 30);
    const gear = v.gear === -1 ? 'R' : v.gear === 0 ? 'N' : String(v.gear);
    g.font = '700 30px "Russo One", sans-serif';
    g.fillStyle = v.autoGearbox ? '#7fd7ff' : '#ffd84a';
    g.fillText(gear, cx, cy + 70);
    // Left column: damage + assists.
    const dmgKJ = v.damage / 1000;
    g.textAlign = 'left';
    g.font = '600 15px "Barlow Condensed", sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.fillText('DAMAGE', 16, 120);
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(16, 128, 160, 10);
    const k = Math.min(1, dmgKJ / 300);
    g.fillStyle = k < 0.3 ? '#9be36a' : k < 0.65 ? '#ffc23d' : '#ff4b3a';
    g.fillRect(16, 128, 160 * k, 10);
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.fillText(`${dmgKJ.toFixed(1)} kJ absorbed · ${v.brokenBeams} beams torn`, 16, 156);
    const detached = v.wheels.filter((w) => w.detached).length;
    if (detached) {
      g.fillStyle = '#ff6a4a';
      g.fillText(`${detached} wheel${detached > 1 ? 's' : ''} detached`, 16, 176);
    }
    const tags: [string, boolean][] = [
      ['ABS', v.abs],
      ['TCS', v.tcs],
      [v.autoGearbox ? 'AUTO' : 'MAN', true],
      ['LIGHTS', this.player!.view.lightsOn],
      ['ENGINE', v.engineOn],
    ];
    tags.forEach(([t, on], i) => {
      g.fillStyle = on ? (t === 'ENGINE' ? 'rgba(120,230,140,0.9)' : 'rgba(127,215,255,0.9)') : 'rgba(255,255,255,0.25)';
      g.fillText(t, 16 + i * 54, 206);
    });
    const ph = this.physics!;
    this.infoEl.textContent = `${this.player!.spec.name}  ·  ${CAM_MODES[this.camMode]} cam  ·  ${Math.round(this.fps)} fps  ·  physics ${ph.stepMs.toFixed(1)} ms (${ph.vehicles.length} cars @ 2 kHz)${ph.timeScale !== 1 ? `  ·  time ×${ph.timeScale}` : ''}${ph.paused ? '  ·  PAUSED' : ''}`;
  }
}

new Game(document.getElementById('game')!);
