/**
 * Crumple Zone — a soft-body driving sandbox and contact racing game. Every vehicle is a
 * node-and-beam structure stepped at 2 kHz: suspension, chassis flex, crumple zones, torn-off
 * wheels. This file runs the show: menus, free drive, races, split screen, and the frame loop.
 */
import * as THREE from 'three';
import './styles.css';
import { AIDriver } from './ai';
import { Audio } from './audio';
import { CAM_MODES, CarCamera } from './camera';
import { Input, type Device } from './input';
import { CZ_MAX_PLAYERS, SKILLS, type ResultRow } from './net/protocol';
import { buildCircuit, circuitById, type Circuit } from './race/circuits';
import type { RaceEvent } from './race/rules';
import { RaceSession, rivals, structureOf, type Entry, type RaceLike } from './race/session';
import { loadCar } from './render/carModel';
import { CarView } from './render/carView';
import { Effects } from './render/effects';
import { LIGHTS, Stage, type SkyName } from './render/stage';
import { plantsReady, seeCar } from './render/flora';
import { signFonts } from './render/signs';
import { WorldView } from './render/worldView';
import { loadSettings, QUALITY, saveSettings, type Settings } from './settings';
import { CARS, carById, groupOf, type CarSpec } from './sim/specs';
import { Vehicle } from './sim/vehicle';
import { PhysicsWorld } from './sim/world';
import { Hud } from './ui/hud';
import { Screens, type Host, type Mode } from './ui/screens';
import { Showroom } from './ui/showroom';
import { buildMap, slopeAt, spawnPose, surfaceY, type BuiltMap, type Lane } from './world/mapgen';
import { MAPS } from './world/maps';
import type { OnlineGame } from './net/online';
import type { OnlineRace } from './net/race';

export interface Car {
  v: Vehicle;
  view: CarView;
  spec: CarSpec;
  paint: string;
  name: string;
  /** Race number, 0 in free drive. */
  id: number;
  ai?: AIDriver;
  wreckAt?: number;
}

/** A player at this screen. */
interface Seat {
  car: Car;
  device: Device;
  cam: CarCamera;
  hud: Hud;
  rect: { x: number; y: number; w: number; h: number };
}

const params = new URLSearchParams(location.search);
const shuffle = <T,>(a: T[]): T[] => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Position colours, used on the map and the standings. */
const MARKS = ['#ff6a13', '#4aa8ff', '#63c98b', '#e9b91c', '#d071e0', '#f0f0ea', '#ff8f8f', '#7fd6d0'];

class Game implements Host {
  readonly settings: Settings = loadSettings();
  readonly renderer: THREE.WebGLRenderer;
  readonly stage: Stage;
  readonly input: Input;
  readonly audio = new Audio();
  readonly screens: Screens;
  readonly showroom: Showroom;
  map: BuiltMap | null = null;
  worldView: WorldView | null = null;
  effects: Effects | null = null;
  physics: PhysicsWorld | null = null;
  race: RaceLike | null = null;
  online: OnlineGame | null = null;
  seats: Seat[] = [];
  traffic: Car[] = [];
  parked: Car[] = [];
  /** Everyone else in the race. */
  others: Car[] = [];
  mode: Mode = 'free';
  playing = false;
  paused = false;
  debug = false;
  private readonly huds: HTMLDivElement;
  private readonly debugEl: HTMLPreElement;
  private readonly lamps: THREE.SpotLight[] = [];
  private beams = false;
  private spawnIdx = 0;
  private circuit: Circuit | null = null;
  private last = performance.now();
  private frameMs = 16.7;
  private endTimer = -1;
  private resultsOpen = false;
  private startToken = 0;

  constructor(root: HTMLElement) {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.domElement.className = 'cz-canvas';
    root.appendChild(r.domElement);
    this.stage = new Stage(r, QUALITY[this.settings.quality]);
    this.input = new Input(r.domElement);
    this.showroom = new Showroom(r);
    this.huds = document.createElement('div');
    this.huds.className = 'huds';
    this.debugEl = document.createElement('pre');
    this.debugEl.className = 'debug cz-hidden';
    root.append(this.huds, this.debugEl);
    for (const k of ['map', 'car', 'sky', 'circuit'] as const) if (params.get(k)) this.settings[k] = params.get(k)!;
    for (const k of ['traffic', 'laps', 'rivals', 'level'] as const) if (params.get(k)) this.settings[k] = Number(params.get(k));
    for (const k of ['repairs', 'freeRepairs'] as const) if (params.get(k)) this.settings[k] = params.get(k) === '1';
    if (!CARS.some((c) => c.id === this.settings.car)) this.settings.car = CARS[0]!.id;
    this.screens = new Screens(root, this);
    this.showroom.onError = (m) => this.screens.fail('The vehicle could not be loaded', m, () => location.reload());
    this.applySettings();
    addEventListener('resize', () => this.stage.resize());
    this.input.onPads = () => {
      this.screens.checkSeats();
      this.padLost();
    };
    r.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.playing = false;
      this.screens.fail('The graphics driver reset', 'The picture was lost. Reload to carry on.', () => location.reload());
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.playing && !this.paused && !this.online) this.pause();
    });
    (window as unknown as { __cz: Game }).__cz = this;
    requestAnimationFrame(() => this.frame());
    const auto = params.get('autostart');
    const room = params.get('room');
    if (auto) void this.start((params.get('mode') as Mode) ?? 'free');
    else {
      if (room) {
        this.screens.mode = 'online';
        this.screens.joinCode = room.toUpperCase().slice(0, 4);
      }
      this.screens.show('menu');
    }
  }

  get pads(): Device[] {
    return this.input.pads().map((p): Device => `pad${p.index}`);
  }
  /** The first player's car (free drive, debugging, tests). */
  get player(): Car | null {
    return this.seats[0]?.car ?? null;
  }

  // ------------------------------------------------------------------ settings
  save(): void {
    saveSettings(this.settings);
  }
  applySettings(): void {
    const s = this.settings;
    this.stage.quality(QUALITY[s.quality]);
    this.worldView?.setQuality(QUALITY[s.quality]);
    this.audio.volumes(s);
    for (const seat of this.seats) {
      seat.cam.fov = s.fov;
      seat.cam.shake = s.shake;
    }
  }
  preview(car: string, paint: string): void {
    void this.showroom.show(car, paint);
  }

  // ------------------------------------------------------------------ starting
  start(mode: Mode): void {
    if (mode === 'online') return;
    void this.begin(mode);
  }

  /** Load the map, models and sky for a session, showing progress; returns false if it was abandoned. */
  async prepare(mapId: string, cars: string[], light = 'auto'): Promise<boolean> {
    const token = ++this.startToken;
    this.playing = false;
    this.paused = false;
    this.audio.start();
    this.screens.loading('Building the map', 0.05);
    await wait(30);
    this.clearCars();
    const def = MAPS.find((m) => m.id === mapId) ?? MAPS[0]!;
    if (this.map?.def.id !== def.id) {
      this.dropWorld();
      this.map = buildMap(def);
      this.screens.loading('Raising the town and the trees', 0.4);
      await Promise.all([plantsReady(), signFonts(), wait(0)]);
      if (token !== this.startToken) return false;
      this.worldView = new WorldView(this.stage.scene, this.map, this.renderer);
      this.worldView.setQuality(QUALITY[this.settings.quality]);
      this.effects = new Effects(this.stage.scene, this.map, QUALITY[this.settings.quality].particles);
    }
    this.effects!.clearMarks();
    this.worldView!.knock.reset();
    this.screens.loading('Rolling out the cars', 0.6);
    const ids = [...new Set(cars)];
    this.templates.clear();
    let n = 0;
    await Promise.all([this.stage.setSky(this.skyOf(light), this.map), ...ids.map((id) => loadCar(carById(id)).then((t) => {
        this.templates.set(id, t);
        this.screens.loading('Rolling out the cars', 0.6 + (0.3 * ++n) / ids.length);
      }))]);
    return token === this.startToken;
  }

  /** The light asked for, or the one the map was made for. */
  private skyOf(light: string): SkyName {
    return light === 'auto' || !LIGHTS.some((l) => l[0] === light) ? (this.map?.def.sky ?? 'day') : (light as SkyName);
  }

  private async begin(mode: Mode): Promise<void> {
    const s = this.settings;
    this.mode = mode;
    this.resultsOpen = false;
    this.endTimer = -1;
    try {
      if (mode === 'free') {
        // Everyday cars and a few exotic ones share the roads; more models than that is a long wait.
        this.locals = [...shuffle(CARS.filter((c) => groupOf(c) === 'own')).slice(0, 3), ...shuffle(CARS.filter((c) => groupOf(c) !== 'own')).slice(0, 3)].map((c) => c.id);
        if (!(await this.prepare(s.map, [s.car, ...this.locals], s.sky))) return;
        this.beginFree();
      } else {
        const def = circuitById(s.circuit);
        const skill = SKILLS[s.level] ?? SKILLS[1];
        const people = mode === 'split' ? 2 : 1;
        const ai = mode === 'trial' ? [] : rivals(Math.min(CZ_MAX_PLAYERS - people, s.rivals), s.car, skill, 3, Math.floor(Math.random() * 97), def.id);
        const car2 = carById(s.car2);
        const entries: Entry[] = [...ai, { id: 1, name: mode === 'split' ? 'Player 1' : s.name || 'You', car: s.car, paint: this.paintOf(s.car), skill: null }];
        if (mode === 'split') entries.push({ id: 2, name: 'Player 2', car: car2.id, paint: car2.paints[1 % car2.paints.length]!, skill: null });
        if (!(await this.prepare(def.map, entries.map((e) => e.car)))) return;
        this.circuit = buildCircuit(this.map!, def);
        const session = new RaceSession(this.map!, this.circuit, entries, { mode: mode === 'trial' ? 'trial' : 'race', laps: s.laps, countdown: mode === 'trial' ? 0.4 : 5, repairs: s.repairs });
        this.race = session;
        this.physics = session.physics;
        const cars = session.racers.map((r) => this.dress(r.v, r.paint, r.name, r.id));
        this.others = cars.filter((c) => c.id > 2);
        const mine = cars.filter((c) => c.id <= 2).sort((a, b) => a.id - b.id);
        for (const c of mine) this.assists(c.v);
        const auto = params.get('autodrive');
        if (auto) for (const r of session.racers) if (r.id <= 2) session.takeOver(r.id, Number(auto));
        this.seat(mine, mode === 'split' ? this.screens.seats.map((d) => d ?? 'keys') : ['any']);
        session.start();
      }
      await this.go();
    } catch (e) {
      console.error(e);
      this.playing = false;
      this.screens.fail('That could not be started', e instanceof Error ? e.message : String(e), () => void this.begin(mode));
    }
  }

  /** Last step of loading: compile shaders for what is in view, then show the world. */
  async go(): Promise<void> {
    this.screens.loading('Warming up', 0.95);
    const scene = this.stage.scene;
    for (const s of this.seats) s.cam.cut(this.headingOf(s.car.v));
    this.worldView!.update(this.seats.map((s) => new THREE.Vector3(s.car.v.frame.ox, s.car.v.frame.oy, s.car.v.frame.oz)), 0, true);
    for (const s of this.seats) s.hud.setTrack(this.race?.circuit ?? null, this.map!);
    await this.renderer.compileAsync(scene, this.seats[0]!.cam.cam).catch(() => undefined);
    this.screens.hide();
    this.playing = true;
    this.audio.mute(false);
    this.last = performance.now();
    (document.activeElement as HTMLElement | null)?.blur();
  }

  private paintOf(id: string): string {
    const c = carById(id);
    return c.paints.includes(this.settings.paint) ? this.settings.paint : c.paints[0]!;
  }

  private assists(v: Vehicle): void {
    const s = this.settings;
    v.abs = s.abs;
    v.tcs = s.tcs;
    v.esc = s.esc;
    v.steerAssist = s.steerAssist;
    v.autoGearbox = s.autoGearbox;
  }

  /** A body for a simulated vehicle (its model must be loaded). */
  dress(v: Vehicle, paint: string, name: string, id: number, tpl = this.templates.get(v.spec.id)): Car {
    if (!tpl) throw new Error(`${v.spec.name} is not loaded`);
    const view = new CarView(this.stage.scene, v, tpl, paint, QUALITY[this.settings.quality].lod);
    view.setLights(this.stage.lamps > 0.5);
    if (this.beams) view.setDebug(true);
    return { v, view, spec: v.spec, paint, name, id };
  }
  /** Cars that make up the traffic of this free drive; their models are loaded. */
  private locals: string[] = [];
  private readonly templates = new Map<string, Awaited<ReturnType<typeof loadCar>>>();

  /** Give the players their part of the window. */
  seat(cars: Car[], devices: Device[]): void {
    for (const s of this.seats) s.hud.dispose();
    const two = cars.length > 1;
    const side = two && innerWidth / innerHeight > 1.9;
    this.seats = cars.map((car, i) => {
      const cam = new CarCamera();
      cam.fov = this.settings.fov;
      cam.shake = this.settings.shake;
      cam.mode = i === 0 ? Number(params.get('cam') ?? 0) : 0;
      const hud = new Hud(this.huds);
      const rect = !two ? { x: 0, y: 0, w: 1, h: 1 } : side ? { x: i / 2, y: 0, w: 0.5, h: 1 } : { x: 0, y: i / 2, w: 1, h: 0.5 };
      hud.place(rect.x, rect.y, rect.w, rect.h);
      car.view.enableDash();
      return { car, device: devices[i] ?? 'any', cam, hud, rect };
    });
    this.huds.querySelector('.split-line')?.remove();
    if (two) {
      const l = document.createElement('div');
      l.className = 'split-line';
      l.style.cssText = side ? 'left:calc(50% - 2px);width:4px;top:0;bottom:0' : 'top:calc(50% - 2px);height:4px;left:0;right:0';
      this.huds.appendChild(l);
    }
  }

  private headingOf(v: Vehicle): number {
    return Math.atan2(-v.frame.fx, -v.frame.fz);
  }

  // ------------------------------------------------------------------ free drive
  private beginFree(): void {
    const map = this.map!;
    this.physics = new PhysicsWorld(map.hf, map.statics);
    this.race = null;
    this.circuit = null;
    const pose = spawnPose(map, this.spawnIdx);
    const car = this.spawnCar(this.settings.car, this.paintOf(this.settings.car), pose.x, pose.y, pose.z, pose.yaw);
    this.assists(car.v);
    this.seat([car], ['any']);
    for (let i = 0; i < this.settings.traffic; i++) this.addTraffic();
    this.seats[0]!.hud.toast(`${map.def.name}, ${pose.name.toLowerCase()}`, 3200);
  }

  spawnCar(id: string, paint: string, x: number, y: number, z: number, yaw: number): Car {
    const spec = carById(id);
    const v = new Vehicle(spec, structureOf(spec));
    v.place(x, y + 0.08, z, yaw);
    this.physics!.add(v);
    return this.dress(v, paint, spec.name, 0);
  }

  removeCar(c: Car): void {
    this.physics?.remove(c.v);
    c.view.dispose();
  }

  private laneStart(lane: Lane, minDistPlayer: number): { x: number; y: number; z: number; yaw: number; idx: number } | null {
    const P = this.player?.v.frame;
    for (let attempt = 0; attempt < 30; attempt++) {
      const idx = lane.closed ? Math.floor(Math.random() * lane.n) : 12 + Math.floor(Math.random() * Math.max(1, lane.n - 60));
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

  addTraffic(): void {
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
    const spec = carById(this.locals[Math.floor(Math.random() * this.locals.length)]!);
    const car = this.spawnCar(spec.id, spec.paints[Math.floor(Math.random() * spec.paints.length)]!, at.x, at.y, at.z, at.yaw);
    car.v.launch(lane.speed * 0.6);
    car.v.autoReverse = false;
    car.ai = new AIDriver(car.v, lane, at.idx, this.map!.lanes);
    this.traffic.push(car);
  }

  private relocate(c: Car): void {
    const lanes = this.map!.lanes;
    const lane = lanes[Math.floor(Math.random() * lanes.length)];
    const at = lane && this.laneStart(lane, 220);
    if (!lane || !at) return;
    c.v.repair();
    c.v.place(at.x, at.y + 0.08, at.z, at.yaw);
    c.v.launch(lane.speed * 0.6);
    c.ai = new AIDriver(c.v, lane, at.idx, lanes);
    c.wreckAt = undefined;
  }

  spawnParked(): void {
    const p = this.player;
    if (!p) return;
    const f = p.v.frame;
    const x = f.ox + f.fx * 14,
      z = f.oz + f.fz * 14;
    const spec = carById(this.locals[Math.floor(Math.random() * this.locals.length)]!);
    const car = this.spawnCar(spec.id, spec.paints[Math.floor(Math.random() * spec.paints.length)]!, x, surfaceY(this.map!, x, z) + 0.2, z, Math.atan2(-f.fx, -f.fz) + Math.PI / 2);
    this.parked.push(car);
    if (this.parked.length > 6) this.removeCar(this.parked.shift()!);
    this.say(`${spec.name} parked ahead`);
  }

  /** Another car for the player, on the spot. Its model may have to be fetched first. */
  async swapPlayerCar(id: string, paint?: string): Promise<void> {
    if (!this.templates.has(id)) {
      const token = this.startToken;
      const spec = carById(id);
      this.say(`Bringing the ${spec.name}`);
      try {
        const t = await loadCar(spec);
        if (token !== this.startToken) return;
        this.templates.set(id, t);
      } catch {
        return this.say(`The ${spec.name} could not be loaded`);
      }
    }
    const seat = this.seats[0];
    if (!seat || !this.map || this.race) return;
    const f = seat.car.v.frame;
    const yaw = this.headingOf(seat.car.v);
    const old = seat.car.v;
    this.removeCar(seat.car);
    this.settings.car = id;
    this.settings.paint = paint ?? carById(id).paints[0]!;
    this.save();
    const c = this.spawnCar(id, this.settings.paint, f.ox, surfaceY(this.map, f.ox, f.oz) + 0.3, f.oz, yaw);
    for (const k of ['abs', 'tcs', 'esc', 'steerAssist', 'autoGearbox'] as const) c.v[k] = old[k];
    c.view.enableDash();
    seat.car = c;
    seat.cam.cut(yaw);
  }

  /** Free drive: on its wheels again (repaired on the spot, or on the nearest road as it is), or at a spawn point. */
  resetPlayer(toSpawn: boolean): void {
    const seat = this.seats[0];
    if (!seat || !this.map) return;
    const v = seat.car.v,
      f = v.frame;
    let { x, y, z, yaw, name } = spawnPose(this.map, this.spawnIdx);
    if (!toSpawn && Number.isFinite(f.ox)) {
      x = f.ox;
      z = f.oz;
      yaw = this.headingOf(v);
      y = Math.max(this.map.hf.height(x, z), this.map.statics.topAt(x, z, f.oy + 2.5));
      name = 'Repaired';
    }
    if (this.settings.freeRepairs || v.broken()) {
      v.repair();
      v.place(x, y + 0.25, z, yaw);
    } else {
      if (!toSpawn) {
        const road = this.roadBy(x, z, yaw);
        name = road ? 'Back on the road' : 'Back on its wheels';
        if (road) ({ x, y, z, yaw } = road);
      }
      v.setDown(x, y + 0.12, z, yaw, slopeAt(this.map, x, z));
    }
    seat.cam.cut(yaw);
    this.say(name);
  }

  /** The nearest road within reach, facing the way the car does. */
  private roadBy(x: number, z: number, yaw: number): { x: number; y: number; z: number; yaw: number } | null {
    let best = 90 ** 2,
      at: { x: number; y: number; z: number; yaw: number } | null = null;
    for (const r of this.map!.roads)
      for (let i = 0; i < r.n; i++) {
        const d = (r.x[i]! - x) ** 2 + (r.z[i]! - z) ** 2;
        if (d >= best) continue;
        best = d;
        const along = -Math.sin(yaw) * r.tx[i]! - Math.cos(yaw) * r.tz[i]! >= 0 ? 1 : -1;
        at = { x: r.x[i]!, y: 0, z: r.z[i]!, yaw: Math.atan2(-r.tx[i]! * along, -r.tz[i]! * along) };
      }
    if (at) at.y = surfaceY(this.map!, at.x, at.z);
    return at;
  }

  say(t: string): void {
    this.seats[0]?.hud.toast(t);
  }

  // ------------------------------------------------------------------ frame
  private frame(): void {
    requestAnimationFrame(() => this.frame());
    const now = performance.now();
    const raw = now - this.last;
    const dt = Math.min(0.05, raw / 1000);
    this.last = now;
    this.frameMs += (Math.min(200, raw) - this.frameMs) * 0.05;
    this.input.poll();
    this.screens.pad(this.input.padHits());
    const open = this.screens.open;
    if (this.playing) this.tick(dt);
    const r = this.renderer;
    r.info.reset();
    if (this.playing && this.seats.length) {
      this.drawWorld();
      this.stage.guard(raw, this.settings.autoScale && !document.hidden && open === 'none');
    } else if (open === 'menu' || open === 'lobby' || open === 'settings' || open === 'help' || open === 'garage' || open === 'results') {
      if (this.input.hit('Enter') || this.input.hit('NumpadEnter')) this.screens.claim('keys');
      const pad = this.input.padPressing(0);
      if (pad !== null && !(document.activeElement instanceof HTMLButtonElement && document.activeElement.closest('.scr'))) this.screens.claim(`pad${pad}`);
      const d = this.input.drag;
      if (d.active && d.dx) this.showroom.nudge(d.dx);
      d.dx = d.dy = d.wheel = 0;
      this.showroom.inset = innerWidth > 860 ? Math.min(520, innerWidth * 0.44) / innerWidth : 0;
      this.showroom.update(dt, innerWidth, innerHeight);
      r.setScissorTest(false);
      r.setViewport(0, 0, innerWidth, innerHeight);
      r.toneMappingExposure = 1;
      r.render(this.showroom.scene, this.showroom.cam);
    }
    if (open === 'settings' || open === 'help' || open === 'garage') {
      if (this.input.hit('Escape')) (this.screens.root.querySelector('[data-act="done"]') as HTMLElement | null)?.click();
    } else if (open === 'pause' && this.input.hit('Escape')) this.resume();
    this.input.endFrame();
  }

  private everyCar(): Car[] {
    return [...this.seats.map((s) => s.car), ...this.others, ...this.traffic, ...this.parked];
  }

  private tick(dt: number): void {
    const physics = this.physics!;
    const map = this.map!;
    if (!this.paused && this.screens.open === 'none') this.keys();
    if (!this.playing) return;
    const still = this.paused && !this.online;
    const reads = this.seats.map((s) => this.input.read(this.paused ? 'pad99' : s.device, dt));
    if (this.online) this.online.step(dt, reads[0]!);
    else if (!still) {
      if (this.race) {
        const S = this.race as RaceSession;
        this.seats.forEach((s, i) => Object.assign(S.racer(s.car.id)!.input, { ...reads[i], look: undefined }));
      } else {
        const c = this.seats[0]!.car.v.ctl;
        const { look: _look, ...drive } = reads[0]!;
        Object.assign(c, drive);
        const all = physics.vehicles;
        for (const t of this.traffic) {
          t.ai?.update(dt, all);
          if (t.ai?.wrecked && t.wreckAt === undefined) t.wreckAt = performance.now();
        }
      }
      physics.step(dt);
      if (!this.race) this.upkeep();
    }
    const cars = this.everyCar();
    if (this.race) this.raceEvents(dt);
    if (!this.playing) return;
    if (!still) for (const c of cars) c.view.update(dt);
    this.seats.forEach((s, i) => {
      s.cam.lookBack = this.lookingBack(s.device);
      s.cam.update(still ? 0 : dt, s.car.view, reads[i]!.look, i === 0 ? this.input.drag : null, map.statics, map.hf);
    });
    this.lampRig();
    if (!still) {
      for (const c of cars) {
        let near = 1e9;
        for (const s of this.seats) near = Math.min(near, s.cam.cam.position.distanceTo(V.set(c.v.frame.ox, c.v.frame.oy, c.v.frame.oz)));
        if (c.view.breaks.length) this.audio.glass(Math.max(0, 1 - near / 60));
        const v = c.v;
        const sh = v.spec.shape;
        v.centre(CENTRE);
        const hit = this.worldView!.knock.car(v.frame, sh.halfW + 0.12, Math.max(-sh.zF, sh.zR) + 0.12, CENTRE[3]!, CENTRE[4]!, CENTRE[5]!);
        if (hit) this.audio.knock(Math.min(1, Math.abs(hit) / 20) * Math.max(0, 1 - near / 70), hit < 0);
        this.effects!.car(c.view, dt, near);
      }
      this.effects!.update(dt, this.renderer.domElement.height * this.seats[0]!.rect.h);
    }
    this.worldView!.update(this.seats.map((s) => s.cam.cam.position), dt);
    this.audio.mute(still);
    if (!still) {
      this.audio.update(
        this.seats.map((s) => {
          const p = s.cam.cam.position;
          V.set(1, 0, 0).applyQuaternion(s.cam.cam.quaternion);
          return { v: s.car.v, x: p.x, y: p.y, z: p.z, rx: V.x, rz: V.z, inside: s.cam.mode === 3 };
        }),
        cars.map((c) => ({ v: c.v, x: c.v.frame.ox, y: c.v.frame.oy, z: c.v.frame.oz })),
      );
      this.audio.horn(this.input.down('KeyH') && !this.paused, this.player?.v.totalMass);
    }
    this.drawHuds(dt);
  }

  private lookingBack(d: Device): boolean {
    if ((d === 'any' || d === 'keys') && this.input.down('KeyV')) return true;
    return this.input.pads().some((p) => (d === 'any' || d === `pad${p.index}`) && !!p.buttons[10]?.pressed);
  }

  /** Free drive: bring back broken, wrecked and far-off cars. */
  private upkeep(): void {
    const p = this.player!;
    const pf = p.v.frame;
    if (p.v.broken()) this.resetPlayer(!Number.isFinite(pf.ox));
    for (const c of this.parked) if (c.v.broken()) c.v.repair();
    for (const t of this.traffic) {
      if (t.v.broken()) {
        this.relocate(t);
        continue;
      }
      const dist = Math.hypot(t.v.frame.ox - pf.ox, t.v.frame.oz - pf.oz);
      if ((t.wreckAt !== undefined && performance.now() - t.wreckAt > (t.ai?.ended ? 1500 : 12000) && dist > 120) || dist > 1100) this.relocate(t);
    }
  }

  // ------------------------------------------------------------------ race
  private raceEvents(dt: number): void {
    const R = this.race!;
    for (const id of R.recovered.splice(0)) for (const s of this.seats) if (s.car.id === id) s.cam.cut(this.headingOf(s.car.v));
    for (const e of R.events.splice(0)) this.onRace(e);
    // Wrecks of AI drivers that were towed away.
    if (!this.online) for (const r of (R as RaceSession).racers) if (r.gone) this.dropCar(r.id);
    if (R.mode !== 'race' || this.resultsOpen || this.online) return;
    // Everyone at this screen is home: let the rest finish quickly, then show the results.
    const home = this.seats.every((s) => R.state(s.car.id)!.finish !== null || R.state(s.car.id)!.dnf);
    if (home || R.phase === 'done') this.endTimer = this.endTimer < 0 ? 4 : this.endTimer - dt;
    if (this.endTimer < 0) return;
    if (this.endTimer < 3 && R.phase === 'green') {
      const t0 = performance.now();
      while (R.phase === 'green' && performance.now() - t0 < 7) (R as RaceSession).run(1);
    }
    if (this.endTimer <= 0.05) this.showResults();
  }

  private onRace(e: RaceEvent): void {
    const R = this.race!;
    if (e.type === 'count' || e.type === 'go') {
      for (const s of this.seats) e.type === 'go' ? s.hud.shout(R.mode === 'trial' ? '' : 'GO', 0.9) : s.hud.shout(String(e.n), 0.8);
      if (R.mode === 'race') this.audio.beep(e.type === 'go' ? 880 : 440, e.type === 'go' ? 0.4 : 0.14);
      return;
    }
    if (e.type === 'done') return;
    const s = this.seats.find((q) => q.car.id === e.id);
    if (!s) return;
    if (e.type === 'split') {
      if (R.mode === 'trial') s.hud.delta(e.time, e.delta, `Sector ${e.third}`);
    } else if (e.type === 'lap') {
      const b = this.settings.bests[R.circuit.def.id];
      const record = e.valid && (!b || e.time < b.time);
      if (record) {
        this.settings.bests[R.circuit.def.id] = { time: e.time, car: s.car.spec.id };
        this.save();
      }
      s.hud.delta(e.time, b && e.valid ? e.time - b.time : null, !e.valid ? 'Lap not counted' : record ? 'New best lap' : `Lap ${e.lap}`);
      this.audio.beep(record ? 990 : 660, 0.1, 0.1);
    } else if (e.type === 'finalLap') s.hud.shout('Final lap', 1.6, 'word');
    else if (e.type === 'finish') {
      s.hud.shout(ordinal(e.place), 3.4);
      this.audio.beep(e.place === 1 ? 1100 : 780, 0.5);
    }
  }

  resultRows(): ResultRow[] {
    const cars = new Map((this.race as RaceSession).racers.map((r) => [r.id, r]));
    return this.race!.standings().map((p) => {
      const c = cars.get(p.id)!;
      return { id: p.id, name: p.name, car: c.spec.id, paint: c.paint, place: p.place, finish: p.finish, best: Number.isFinite(p.best) ? p.best : null, gap: p.gap, dnf: p.dnf, ai: !this.seats.some((s) => s.car.id === p.id) };
    });
  }

  private showResults(): void {
    this.resultsOpen = true;
    this.paused = true;
    const rows = this.resultRows();
    const mine = rows.find((r) => r.id === this.seats[0]!.car.id)!;
    const two = this.seats.length > 1;
    const winner = rows.find((r) => this.seats.some((s) => s.car.id === r.id));
    const title = two ? `${winner?.name ?? 'Nobody'} beats ${rows.filter((r) => this.seats.some((s) => s.car.id === r.id))[1]?.name ?? ''}` : mine.dnf ? 'Did not finish' : mine.place === 1 ? 'You won' : `You finished ${ordinal(mine.place)}`;
    this.screens.finish(rows, title, this.seats.map((s) => s.car.id));
  }

  // ------------------------------------------------------------------ keys
  private keys(): void {
    const i = this.input;
    this.seats.forEach((s, n) => {
      const v = s.car.v;
      if (i.action(s.device, 'pause')) return this.pause();
      if (i.action(s.device, 'recover')) {
        if (this.online) this.online.recover();
        else if (this.race) {
          if (this.race.phase === 'green' && this.race.held(s.car.id) <= 0) (this.race as RaceSession).recover(s.car.id);
        } else this.resetPlayer(i.down('ShiftLeft') || i.down('ShiftRight'));
      }
      if (i.action(s.device, 'camera')) s.hud.toast(`${s.cam.next()} camera`, 1200);
      if (i.action(s.device, 'lights')) {
        s.car.view.setLights(!s.car.view.lightsOn);
        s.hud.toast(s.car.view.lightsOn ? 'Headlights on' : 'Headlights off', 1200);
      }
      if (n > 0 || (s.device !== 'any' && s.device !== 'keys')) return;
      if (i.hit('KeyM')) {
        v.autoGearbox = !v.autoGearbox;
        if (!v.autoGearbox && v.gear < 1) v.gear = 1;
        s.hud.toast(v.autoGearbox ? 'Automatic gearbox' : 'Manual gearbox: Q and E');
      }
      if (i.hit('KeyT')) s.hud.toast((v.tcs = !v.tcs) ? 'Traction control on' : 'Traction control off');
      if (i.hit('KeyY')) s.hud.toast((v.abs = !v.abs) ? 'ABS on' : 'ABS off');
      if (i.hit('KeyN')) s.hud.toast((v.engineOn = !v.engineOn) ? 'Engine started' : 'Engine off');
    });
    if (i.hit('KeyU')) {
      this.settings.mph = !this.settings.mph;
      this.save();
    }
    if (i.hit('KeyB')) {
      this.beams = !this.beams;
      for (const c of this.everyCar()) c.view.setDebug(this.beams);
      this.say(this.beams ? 'Beam view: blue is squeezed, red is stretched, yellow is bent' : 'Beam view off');
    }
    if (i.hit('F3')) {
      this.debug = !this.debug;
      this.debugEl.classList.toggle('cz-hidden', !this.debug);
    }
    if (i.hit('F1')) {
      this.pause();
      this.screens.show('help');
    }
    if (this.race) return;
    if (i.hit('Backspace')) {
      this.spawnIdx = (this.spawnIdx + 1) % this.map!.def.spawns.length;
      this.resetPlayer(true);
    }
    if (i.hit('KeyJ')) {
      this.physics!.paused = !this.physics!.paused;
      this.say(this.physics!.paused ? 'Physics frozen' : 'Physics running');
    }
    const slower = i.hit('BracketLeft'),
      faster = i.hit('BracketRight');
    if (slower || faster) {
      const scales = [1, 0.5, 0.25, 0.1, 0.03];
      const k = Math.max(0, Math.min(scales.length - 1, Math.max(0, scales.indexOf(this.physics!.timeScale)) + (slower ? 1 : -1)));
      this.physics!.timeScale = scales[k]!;
      this.say(k ? `Slow motion ×${scales[k]}` : 'Normal speed');
    }
    if (i.hit('KeyP')) this.spawnParked();
  }

  private padLost(): void {
    if (this.playing && !this.paused && this.seats.some((s) => !this.input.connected(s.device))) {
      this.pause();
      this.say('A gamepad was unplugged');
    }
  }

  // ------------------------------------------------------------------ screens' callbacks
  pause(): void {
    const p = this.player;
    if (!p || this.resultsOpen) return;
    this.paused = true;
    const st = this.race?.state(p.id);
    this.screens.pause({ free: !this.race, repairs: this.online ? this.online.lobby.settings.repairs : this.race ? this.settings.repairs : this.settings.freeRepairs, out: !!st && (st.dnf || st.finish !== null), online: !!this.online, host: !!this.online?.isHost, trial: this.race?.mode === 'trial', v: { abs: p.v.abs, tcs: p.v.tcs, esc: p.v.esc, auto: p.v.autoGearbox }, traffic: this.traffic.length, car: p.spec.id, paint: p.paint });
  }
  resume(): void {
    this.paused = false;
    this.screens.hide();
    (document.activeElement as HTMLElement | null)?.blur();
  }
  restart(): void {
    if (this.online) return this.online.restart();
    void this.begin(this.mode);
  }
  quit(): void {
    this.startToken++;
    this.playing = this.paused = false;
    this.audio.mute(true);
    this.clearCars();
    this.screens.show('menu');
  }

  act(what: string, arg = ''): void {
    const p = this.player;
    if (!p) return;
    const v = p.v;
    const close = ['recover', 'giveup', 'repair', 'spawn', 'park'];
    if (what === 'recover') {
      if (this.online) this.online.recover();
      else if (this.race!.phase === 'green') (this.race as RaceSession).recover(p.id);
    } else if (what === 'giveup') {
      if (this.online) this.online.giveUp();
      else if (this.race!.phase === 'green') for (const s of this.seats) (this.race as RaceSession).rules.giveUp(s.car.id);
    } else if (what === 'repairs') {
      this.settings.freeRepairs = !this.settings.freeRepairs;
      this.save();
    } else if (what === 'repair') this.resetPlayer(false);
    else if (what === 'spawn') {
      this.spawnIdx = (this.spawnIdx + 1) % this.map!.def.spawns.length;
      this.resetPlayer(true);
    } else if (what === 'park') this.spawnParked();
    else if (what === 'traffic+') this.addTraffic();
    else if (what === 'traffic-') {
      const t = this.traffic.pop();
      if (t) this.removeCar(t);
    } else if (what === 'car') {
      void this.swapPlayerCar(arg).then(() => this.paused && this.screens.open === 'pause' && this.pause());
      return;
    }
    else if (what === 'paint') {
      p.paint = this.settings.paint = arg;
      p.view.setPaint(arg);
      this.save();
    } else if (what === 'sky') {
      this.settings.sky = arg;
      this.save();
      void this.stage.setSky(this.skyOf(arg), this.map).then(() => {
        for (const c of this.everyCar()) c.view.setLights(this.stage.lamps > 0.5);
      });
    } else if (what === 'abs') v.abs = !v.abs;
    else if (what === 'tcs') v.tcs = !v.tcs;
    else if (what === 'esc') v.esc = !v.esc;
    else if (what === 'gear') {
      v.autoGearbox = !v.autoGearbox;
      if (!v.autoGearbox && v.gear < 1) v.gear = 1;
    }
    if (close.includes(what)) this.resume();
    else this.pause();
  }

  // ------------------------------------------------------------------ online
  private async net(run: (o: typeof import('./net/online')) => Promise<OnlineGame>): Promise<void> {
    const s = this.screens;
    s.busy = true;
    s.netNote = '';
    s.render();
    try {
      this.online = await run(await import('./net/online'));
      s.setLobby(this.online.lobby, this.online.key);
      s.show('lobby');
    } catch (e) {
      s.netNote = e instanceof Error ? e.message : 'The server could not be reached.';
    } finally {
      s.busy = false;
      if (s.open === 'menu') s.render();
    }
  }
  private get me(): { name: string; car: string; paint: string } {
    return { name: this.settings.name || 'Driver', car: this.settings.car, paint: this.paintOf(this.settings.car) };
  }
  createRoom(): void {
    void this.net((o) => o.OnlineGame.create(this, this.me, { circuit: this.settings.circuit, laps: this.settings.laps, ai: 0, level: this.settings.level, repairs: this.settings.repairs }));
  }
  joinRoom(code: string): void {
    void this.net((o) => o.OnlineGame.join(this, code, this.me));
  }
  leaveRoom(): void {
    const o = this.online;
    this.online = null;
    o?.leave();
    this.race = null;
    this.screens.setLobby(null, '');
    this.screens.mode = 'online';
    this.quit();
  }
  lobbySet(p: Record<string, unknown>): void {
    this.online?.set(p);
  }
  lobbySettings(p: Record<string, unknown>): void {
    this.online?.setRace(p);
  }
  lobbyStart(): void {
    this.online?.start();
  }
  lobbyBack(): void {
    this.online?.back();
  }

  // ------------------------------------------------------------------ drawing
  /** Two real headlight beams per player, made on first use; other cars only have lit lamps. */
  private lampRig(): void {
    const any = this.seats.some((s) => s.car.view.lightsOn);
    if (any && !this.lamps.length)
      for (let i = 0; i < 4; i++) {
        const l = new THREE.SpotLight('#fff0d8', 0, 75, 0.52, 0.5, 1.35);
        this.stage.scene.add(l, l.target);
        this.lamps.push(l);
      }
    this.lamps.forEach((l, i) => {
      const s = this.seats[i >> 1];
      const side = i % 2 ? 1 : -1;
      const ok = s && s.car.view.lightsOn && s.car.view.uniforms.uLampOk.value.getComponent(i % 2) > 0 && s.car.v.submerged < 0.5;
      l.intensity = ok ? 95 : 0;
      if (!ok) return;
      const f = s.car.v.frame,
        z = s.car.spec.shape.zF;
      const at = (o: THREE.Vector3, x: number, y: number, q: number) => o.set(f.ox + f.rx * x + f.ux * y - f.fx * q, f.oy + f.ry * x + f.uy * y - f.fy * q, f.oz + f.rz * x + f.uz * y - f.fz * q);
      at(l.position, side * 0.62, 0.68, z + 0.05);
      at(l.target.position, side * 1.1, 0.05, z - 22);
    });
  }

  private drawWorld(): void {
    const r = this.renderer;
    const W = innerWidth,
      H = innerHeight;
    for (const s of this.seats) {
      const q = s.rect;
      const w = Math.round(q.w * W),
        h = Math.round(q.h * H);
      if (this.seats.length > 1) {
        r.setScissorTest(true);
        r.setScissor(q.x * W, H - (q.y + q.h) * H, w, h);
      } else r.setScissorTest(false);
      r.setViewport(q.x * W, H - (q.y + q.h) * H, w, h);
      if (Math.abs(s.cam.cam.aspect - w / h) > 0.001) {
        s.cam.cam.aspect = w / h;
        s.cam.cam.updateProjectionMatrix();
      }
      const f = s.car.v.frame;
      this.stage.aim(f.ox, f.oy, f.oz, s.cam.cam);
      seeCar(f.ox, f.oy + 0.3, f.oz, s.cam.cam);
      this.stage.freshen((on) => this.worldView?.bake(on), () => r.render(this.stage.scene, s.cam.cam));
    }
  }

  private drawHuds(dt: number): void {
    const R = this.race;
    const cars = this.everyCar();
    const list = R?.standings() ?? [];
    const colors = new Map([...this.seats.map((s) => s.car), ...this.others].map((c) => [c.id, MARKS[(c.id - 1) % MARKS.length]!]));
    for (const s of this.seats) {
      const st = R?.state(s.car.id);
      const dots = cars.map((c) => ({ x: c.v.frame.ox, z: c.v.frame.oz, color: R ? colors.get(c.id)! : c === s.car ? '#ff6a13' : '#a9aeb4', me: c === s.car }));
      s.hud.update(dt, s.car.v, this.settings.mph, s.car.view.lightsOn, R && st ? { mode: R.mode, state: st, time: R.time, laps: R.laps, standings: list, held: R.held(s.car.id), colors } : null, dots);
    }
    if (this.debug) {
      const v = this.player!.v,
        ph = this.physics!,
        i = this.renderer.info;
      const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
      this.debugEl.textContent = [
        `${(1000 / this.frameMs).toFixed(0)} fps  ${this.frameMs.toFixed(1)} ms   physics ${ph.stepMs.toFixed(2)} ms, ${ph.vehicles.length} cars at 2 kHz${ph.timeScale !== 1 ? `   time ×${ph.timeScale}` : ''}`,
        `draw calls ${i.render.calls}   triangles ${(i.render.triangles / 1e6).toFixed(2)} M   resolution ×${this.renderer.getPixelRatio().toFixed(2)}${heap ? `   heap ${(heap / 1e6).toFixed(0)} MB` : ''}`,
        `absorbed ${(v.damage / 1000).toFixed(1)} kJ   beams torn ${v.brokenBeams}   engine ${(v.engineHealth * 100).toFixed(0)}%   rpm ${v.rpm.toFixed(0)}   yaw ${v.yawRate().toFixed(2)}`,
        `wheels ${v.wheels.map((w) => (w.detached ? 'off' : `${(w.load / 1000).toFixed(1)}kN/${w.slip.toFixed(2)}`)).join('  ')}   camera ${CAM_MODES[this.seats[0]!.cam.mode]}`,
        ...(this.online ? [this.online.debugLine()] : []),
      ].join('\n');
    }
  }

  // ------------------------------------------------------------------ teardown
  clearCars(): void {
    for (const c of this.everyCar()) c.view.dispose();
    for (const s of this.seats) s.hud.dispose();
    this.huds.querySelector('.split-line')?.remove();
    this.seats = [];
    this.others = [];
    this.traffic = [];
    this.parked = [];
    this.physics = null;
    this.race = null;
    for (const l of this.lamps) l.intensity = 0;
  }

  private dropWorld(): void {
    this.effects?.dispose(this.stage.scene);
    this.worldView?.dispose();
    this.worldView = null;
    this.effects = null;
    this.map = null;
  }
  /** Results of an online race. */
  onlineResults(rows: ResultRow[], me: number, host: boolean): void {
    this.resultsOpen = true;
    this.paused = true;
    const mine = rows.find((r) => r.id === me);
    this.screens.finish(rows, !mine || mine.dnf ? 'Race over' : mine.place === 1 ? 'You won' : `You finished ${ordinal(mine.place)}`, [me], true, host);
  }
  beginOnline(): void {
    this.mode = 'online';
    this.resultsOpen = false;
    this.paused = false;
    this.endTimer = -1;
  }
  /** The cars of an online race, ours in the driver's seat. */
  enterRace(race: OnlineRace, grid: { v: Vehicle; id: number; name: string; paint: string }[], me: number): void {
    this.race = race;
    this.physics = race.physics;
    this.circuit = race.circuit;
    const cars = grid.map((g) => this.dress(g.v, g.paint, g.name, g.id));
    const mine = cars.find((c) => c.id === me)!;
    this.others = cars.filter((c) => c !== mine);
    this.assists(mine.v);
    this.seat([mine], ['any']);
  }
  /** Somebody left, or their wreck was towed away: the car goes. */
  dropCar(id: number): void {
    const k = this.others.findIndex((c) => c.id === id);
    if (k < 0) return;
    this.say(`${this.others[k]!.name} is out of the race`);
    this.others.splice(k, 1)[0]!.view.dispose();
  }
  setLights(id: number, on: boolean): void {
    const c = this.others.find((q) => q.id === id);
    if (c && c.view.lightsOn !== on) c.view.setLights(on);
  }
  lightsOn(id: number): boolean {
    return !!this.seats.find((s) => s.car.id === id)?.car.view.lightsOn;
  }
  /** The host went back to the lobby. */
  toLobby(): void {
    this.startToken++;
    this.playing = this.paused = this.resultsOpen = false;
    this.audio.mute(true);
    this.clearCars();
    this.screens.show('lobby');
  }
  /** The room is gone for us. */
  lostRoom(text: string): void {
    this.online?.leave();
    this.online = null;
    this.startToken++;
    this.playing = this.paused = this.resultsOpen = false;
    this.audio.mute(true);
    this.clearCars();
    this.screens.setLobby(null, '');
    this.screens.mode = 'online';
    this.screens.fail('Out of the room', text);
  }
  /** A line that stays up until it is cleared (connection trouble). */
  notice(text: string): void {
    let el = this.huds.querySelector<HTMLElement>('.cz-notice');
    if (!text) return el?.remove();
    if (!el) {
      el = document.createElement('div');
      el.className = 'cz-notice';
      el.setAttribute('role', 'status');
      this.huds.appendChild(el);
    }
    el.textContent = text;
  }
}

const V = new THREE.Vector3();
const CENTRE = new Float64Array(6);
const ordinal = (n: number): string => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

export type { Game };
new Game(document.getElementById('game')!);
