import * as THREE from 'three';
import { FERRY, GRADES, MATS } from '../sim/config';
import { DISTRICTS, ground, heath, PROPS, roadDist, type Solid } from '../sim/island';
import type { Lamp } from '../sim/place';
import type { Drop, Game, Seam } from '../sim/game';
import type { Gadget } from '../sim/gadgets';
import type { Piece } from '../sim/world';
import { treeCards } from './cards';
import { bakeLand, Land } from './land';
import { Life, Movers, sleepers } from './life';
import { Bits, Contraptions, Fleet, GearGhost, Streaks, Timber, Trails } from './moving';
import { kit, leaves, nature } from './library';
import { battens, doorways, patch, remains, type Shape } from '../sim/cuts';
import { Chalk } from './chalk';
import { block, box, slope, TURN } from './shapes';
import { Post } from './post';
import { Scatter, type Copy } from './scatter';
import { bakeSky, barkMaterial, blockDepth, blockMaterial, grassMaterial, kitMaterial, LAMPS, landMaterial, leafDepth, leafMaterial, rockMaterial, SUN, U, waterMaterial } from './surface';

/** Windfall's look: a wind-combed island in low autumn sun. Everything drawn here was modelled and painted for it. */
const PIECE_TINT = [0xc79a5b, 0xb4614a, 0xc77b45];
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);
const N = new THREE.Matrix4(), LEAN = new THREE.Quaternion(), ACROSS = new THREE.Vector3(0, 0, 1), NONE = new THREE.Matrix4().makeScale(0, 0, 0), BACK = new THREE.Matrix4(), LIFT = new THREE.Matrix4();
/** Roughly where something stood, and what it was made of. */
interface Lump { x: number; z: number; y0: number; y1: number; w: number; d: number; mat: number; tree?: boolean }
/** Haze on a clear day. */
const CLEAR = 0.00058;

/** One renderer, one sky, one picture pipeline for the whole page. */
let shared: { r: THREE.WebGLRenderer; post: Post; sky: THREE.Texture; env: THREE.Texture } | null = null;
export function studio(r: THREE.WebGLRenderer) {
  if (shared) return shared;
  const sky = bakeSky(r).texture, pm = new THREE.PMREMGenerator(r), env = pm.fromEquirectangular(sky).texture;
  pm.dispose();
  return (shared = { r, post: new Post(r), sky, env });
}
export function daylight(s: THREE.Scene, r: THREE.WebGLRenderer): THREE.DirectionalLight {
  const st = studio(r), sun = new THREE.DirectionalLight(0xffdcb4, 4.4);
  s.background = st.sky;
  s.environment = st.env;
  s.environmentIntensity = 1.2;
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 2.2;
  s.add(sun, sun.target);
  return sun;
}
const mats = () => (cache ??= { block: blockMaterial(), blockDepth: blockDepth(), kit: kitMaterial(), carried: kitMaterial(true), rock: rockMaterial(), bark: barkMaterial(), leaf: leafMaterial(leaves, null), depth: leafDepth(leaves), land: landMaterial(), water: waterMaterial() });
let cache: { block: THREE.Material; blockDepth: THREE.Material; kit: THREE.Material; carried: THREE.Material; rock: THREE.Material; bark: THREE.Material; leaf: THREE.Material; depth: THREE.Material; land: THREE.Material; water: THREE.Material } | null = null;
export const kitMesh = (name: string, moving = true): THREE.Mesh => { const m = new THREE.Mesh(kit.get(name)![0]!, moving ? mats().carried : mats().kit); m.castShadow = m.receiveShadow = true; return m; };

/** Walls, floors, roofs and gables, instanced; removing one just hides its instance. */
export class Blocks {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh;
  private where = new Map<number, number>();
  private spare: number[] = [];
  constructor(count: number, private worn: boolean, private shell = false) {
    const geo = block.clone(), m = (this.mesh = new THREE.InstancedMesh(geo, mats().block, Math.max(1, count)));
    geo.setAttribute('aBox', new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 4), 4));
    m.count = 0;
    m.castShadow = !this.shell;
    m.receiveShadow = true;
    m.frustumCulled = false;
    m.customDepthMaterial = mats().blockDepth;
    m.setColorAt(0, C.set(0xffffff));
    this.group.add(m);
  }
  add(s: Solid, color: number): void {
    const m = this.mesh, i = this.spare.pop() ?? (m.count < m.instanceMatrix.count ? m.count++ : -1);
    if (i < 0) return;
    this.where.set(s.id, i);
    const sx = s.x1 - s.x0, sz = s.z1 - s.z0, turn = TURN[s.rise]!, side = Math.abs(Math.abs(turn) - Math.PI / 2) < 0.1;
    Q.setFromAxisAngle(UP, turn);
    M.compose(P.set((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, (s.z0 + s.z1) / 2), Q, S.set(side ? sz : sx, s.y1 - s.y0, side ? sx : sz));
    m.setMatrixAt(i, M);
    m.setColorAt(i, C.set(color));
    const shape = !s.rise ? 0 : s.kind === 'wall' && !(s as Piece).slot ? 3 : s.rise > 4 ? 2 : 1, a = m.geometry.getAttribute('aBox') as THREE.InstancedBufferAttribute;
    a.setXYZW(i, s.surf + (this.worn || s.kind === 'fence' ? 32 : 0) + (this.shell ? 64 : 0), s.inn, shape | ((s.ax ?? 0) << 2) | ((s.fa ?? 0) << 4) | ((s.fb ?? 0) << 9), s.fy ?? 0);
    a.needsUpdate = m.instanceMatrix.needsUpdate = m.instanceColor!.needsUpdate = true;
  }
  /** Shows how badly something is damaged: `frac` runs from 0 (sound) to 1 (about to go). */
  hurt(s: Solid, frac: number): boolean {
    const w = this.where.get(s.id);
    if (w === undefined) return false;
    const a = this.mesh.geometry.getAttribute('aBox') as THREE.InstancedBufferAttribute;
    a.setY(w, s.inn + Math.max(0, Math.min(0.96, frac)));
    a.needsUpdate = true;
    return true;
  }
  /** Where something is drawn, and somewhere else to draw it for now. */
  grab(id: number): THREE.Matrix4 | null { const w = this.where.get(id); if (w === undefined) return null; const m = new THREE.Matrix4(); this.mesh.getMatrixAt(w, m); return m; }
  warp(id: number, m: THREE.Matrix4): void { const w = this.where.get(id); if (w === undefined) return; this.mesh.setMatrixAt(w, m); this.mesh.instanceMatrix.needsUpdate = true; }
  /** For groups that never grow: lets the camera skip them when they are out of view. */
  settle(): void { this.mesh.computeBoundingSphere(); this.mesh.frustumCulled = true; }
  remove(id: number): boolean {
    const w = this.where.get(id);
    if (w === undefined) return false;
    this.mesh.setMatrixAt(w, NONE);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.spare.push(w);
    this.where.delete(id);
    return true;
  }
}

/** The modelled carpentry, stonework and riveting on what players build. */
class Frames {
  readonly group = new THREE.Group();
  private kinds = new Map<string, { m: THREE.InstancedMesh; spare: number[] }>();
  private where = new Map<number, [string, number]>();
  add(p: Piece): void {
    const name = `${p.rise ? 'ramp' : p.piece === 'wall' ? 'wall' : 'floor'}${p.mat}`;
    let k = this.kinds.get(name);
    if (!k) {
      const m = new THREE.InstancedMesh(kit.get(name)![0]!, mats().kit, 1600);
      m.count = 0;
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      this.group.add(m);
      this.kinds.set(name, (k = { m, spare: [] }));
    }
    const i = k.spare.pop() ?? (k.m.count < 1600 ? k.m.count++ : -1);
    if (i < 0) return;
    this.where.set(p.id, [name, i]);
    const thinX = p.piece === 'wall' && p.x1 - p.x0 < 1;
    Q.setFromAxisAngle(UP, p.rise ? TURN[p.rise]! : thinX ? Math.PI / 2 : 0);
    k.m.setMatrixAt(i, M.compose(P.set((p.x0 + p.x1) / 2, p.y0, (p.z0 + p.z1) / 2), Q, S.set(1, 1, 1)));
    k.m.instanceMatrix.needsUpdate = true;
  }
  grab(id: number): THREE.Matrix4 | null { const w = this.where.get(id); if (!w) return null; const m = new THREE.Matrix4(); this.kinds.get(w[0])!.m.getMatrixAt(w[1], m); return m; }
  warp(id: number, m: THREE.Matrix4): void { const w = this.where.get(id); if (!w) return; const k = this.kinds.get(w[0])!; k.m.setMatrixAt(w[1], m); k.m.instanceMatrix.needsUpdate = true; }
  remove(id: number): void {
    const w = this.where.get(id);
    if (!w) return;
    const k = this.kinds.get(w[0])!;
    k.m.setMatrixAt(w[1], NONE);
    k.m.instanceMatrix.needsUpdate = true;
    k.spare.push(w[1]);
    this.where.delete(id);
  }
}

const MOTES = 1600;
/** Dust, sparks and smoke: soft billboards in one draw. */
class Motes {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private p: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; life: number; size: number; grow: number; g: number; c: THREE.Color; glow: number; a: number; spin: number }> = [];
  private A = new THREE.InstancedBufferAttribute(new Float32Array(MOTES * 4), 4);
  private B = new THREE.InstancedBufferAttribute(new Float32Array(MOTES * 4), 4);
  private D = new THREE.InstancedBufferAttribute(new Float32Array(MOTES * 2), 2);
  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aA', this.A); g.setAttribute('aB', this.B); g.setAttribute('aD', this.D);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'attribute vec4 aA, aB; attribute vec2 aD; varying vec4 c; varying vec2 q; varying float s; void main(){ c = aB; q = position.xy; s = aD.y; float a = aD.x, k = cos(a), n = sin(a); vec4 v = viewMatrix * vec4(aA.xyz, 1.0); v.xy += mat2(k, n, -n, k) * position.xy * aA.w; gl_Position = projectionMatrix * v; }',
      fragmentShader: 'varying vec4 c; varying vec2 q; varying float s; float h(vec2 p){return fract(sin(dot(p,vec2(12.9,78.2)))*43758.5);} float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);} void main(){ float d = length(q), k = s > 0.5 ? exp(-d * d * 5.0) * smoothstep(1.0, 0.6, d) : smoothstep(1.0, 0.15, d + n(q * 2.5 + c.rg * 40.0) * 0.55 - 0.1); float a = c.a * k; vec3 col = c.rgb * (0.75 + 0.35 * q.y * (1.0 - s)); gl_FragColor = vec4(col * a, s > 0.5 ? 0.0 : a); }' }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }
  add(x: number, y: number, z: number, o: { v?: [number, number, number]; life?: number; size?: number; grow?: number; g?: number; color: THREE.ColorRepresentation; glow?: number; a?: number }): void {
    if (this.p.length >= MOTES) return;
    const [vx, vy, vz] = o.v ?? [0, 0, 0];
    this.p.push({ x, y, z, vx, vy, vz, t: 0, life: o.life ?? 0.5, size: o.size ?? 0.1, grow: o.grow ?? 0, g: o.g ?? 0, c: new THREE.Color(o.color), glow: o.glow ?? 0, a: o.a ?? 1, spin: Math.random() * 6 });
  }
  update(dt: number): void {
    let n = 0;
    this.p = this.p.filter((e) => (e.t += dt) < e.life);
    for (const e of this.p) {
      const u = e.t / e.life;
      e.vy -= e.g * dt; const k = Math.exp(-dt * 1.8); e.vx *= k; e.vz *= k; e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt;
      this.A.setXYZW(n, e.x, e.y, e.z, e.size + e.grow * Math.sqrt(u));
      const g = e.glow ? e.glow : 1;
      this.B.setXYZW(n, e.c.r * g, e.c.g * g, e.c.b * g, e.a * (1 - u) * Math.min(1, e.t * 30));
      this.D.setXY(n++, e.spin + e.t * 0.6, e.glow ? 1 : 0);
    }
    this.mesh.geometry.instanceCount = n;
    this.A.needsUpdate = this.B.needsUpdate = this.D.needsUpdate = true;
  }
}

/** Grass tufts: three crossed cards, thousands of them in one patch that follows the camera. */
function tufts(n: number, span: number, seed: number): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry(), pos: number[] = [], uv: number[] = [], idx: number[] = [], at = new Float32Array(n * 4);
  for (let k = 0; k < 3; k++) { const a = (k * Math.PI) / 3, c = Math.cos(a) * 0.42, s = Math.sin(a) * 0.42, b = k * 4; pos.push(-c, 0, -s, c, 0, s, c, 1, s, -c, 1, -s); uv.push(0.52, 0.495, 0.98, 0.495, 0.98, 0.02, 0.52, 0.02); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  // An even, unclumped spread: the R2 sequence.
  for (let i = 0; i < n; i++) at.set([(0.5 + seed + i * 0.7548776662) % 1, (0.5 + seed + i * 0.569840291) % 1, (i * 0.6180339887) % 1, i * 2.4], i * 4);
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4));
  g.instanceCount = n;
  const m = new THREE.Mesh(g, grassMaterial(leaves, span));
  m.frustumCulled = false;
  m.receiveShadow = true;
  return m;
}
const SPECIES = [['oak', [1.10, 0.52, 0.14]], ['oak', [0.86, 0.22, 0.10]], ['oak', [0.42, 0.52, 0.17]], ['spruce', [0.30, 0.48, 0.32]], ['birch', [1.02, 0.74, 0.20]], ['thorn', [0.80, 0.50, 0.24]], ['oak', [0.62, 0.66, 0.20]]] as const;
/** How far each kind of trim is worth drawing: in full, then simplified. */
const REACH: Record<string, [number, number]> = { cornice: [500, 0], cap: [900, 0], stack: [90, 1400], silo: [70, 1100], crane: [80, 1300], mill: [80, 1300], beacon: [90, 1500], bigwheel: [95, 1500], roundabout: [60, 500], bigtop: [60, 900], headframe: [80, 1000], ferry: [900, 0], stones: [40, 420], logs: [38, 240], quoin: [45, 480], post: [240, 0], townwindow: [42, 330], window: [32, 250], towndoor: [45, 260], door: [40, 220], awning: [50, 320], walllamp: [36, 130], chimney: [45, 420], mast: [60, 260], flowers: [28, 90],
  pole: [55, 520], pylon: [100, 1300], arch: [110, 1100], watertower: [70, 900], windpump: [60, 700], wagon: [55, 700], coach: [55, 700], engine: [60, 700], shelter: [60, 600], steamshovel: [50, 500], greenhouse: [60, 420], signal: [50, 260], fountain: [60, 320], well: [40, 260], clock: [45, 260], porch: [48, 300], balcony: [42, 300], dormer: [48, 460], beams: [44, 240], shopsign: [36, 150], drain: [30, 120], ivy: [36, 170], picket: [24, 130], hedge: [60, 240], gate: [36, 200], laundry: [45, 220], veg: [24, 120], postbox: [40, 160], hive: [30, 120], scarecrow: [40, 220], pile: [40, 220], buffers: [90, 0], sleeper: [110, 0], driver: [60, 160] };
for (const k of ['win_cot', 'win_frame', 'win_lap', 'win_sash', 'win_grand', 'win_mill', 'win_adobe', 'win_shack', 'win_slot', 'win_loft', 'shopfront', 'door_cot', 'door_lap', 'door_town', 'door_grand', 'door_mill', 'door_shack', 'door_barn', 'door_adobe']) REACH[k] = [26, 290];
for (const k of ['beams_x', 'beams_v', 'beams_k', 'beams_w', 'logs_full', 'logs_win', 'logs_door', 'pier', 'corner_log', 'corner_rubble', 'corner_lap']) REACH[k] = [34, 290];
for (const k of ['ridge', 'ridge_t', 'eave', 'eave_t', 'dentil', 'corbel', 'viga', 'string']) REACH[k] = [38, 300];
for (const k of ['barge', 'finial', 'vane', 'fret', 'post_v', 'balus', 'rail_iron', 'rail_wood', 'drape']) REACH[k] = [32, 170];
for (const k of ['chim_tall', 'chim_stone', 'stovepipe', 'cupola', 'pediment', 'clockface', 'rose', 'win_lancet', 'oriel', 'marquee', 'trellis', 'escape', 'skylight', 'vent']) REACH[k] = [45, 380];
for (const k of ['kiln', 'gasometer', 'furnace', 'obelisk', 'gatearch', 'footbridge', 'gantry', 'bandstand', 'tram', 'statue', 'shipframe']) REACH[k] = [70, 900];
Object.assign(REACH, { stairs: [16, 60], stairs_i: [20, 60], tramrail: [150, 0], arch_in: [18, 40], door_in: [18, 40], tiebeam: [45, 0], joists: [22, 0] });
/** Small things kept in rooms, seen only from inside or through a window. */
const ROOMY = new Set(['picture', 'pictures', 'mirror', 'coats', 'toolwall', 'wallshelf', 'pans', 'notices', 'map', 'dartboard', 'keyrack', 'herbs', 'pipes', 'saddles', 'nightstand', 'teatable', 'gramophone', 'lectern', 'rug', 'rug_o', 'rug_r', 'schooldesk']);
/** Trim that takes its colour all over, not only where it is white. */
const DYED = new Set(['shopsign']);
/** A copy's colour, with flags in the red: +2 only its white parts take it, +4 it stands indoors (see kitMaterial). */
const dyed = (tint: number | undefined, inside: boolean, some: boolean): THREE.Color | undefined => { if (tint === undefined && !inside) return undefined; const c = new THREE.Color(tint ?? 0xffffff); c.r = Math.min(c.r, 1) + (some ? 2 : 0) + (inside ? 4 : 0); return c; };

export class SceneView {
  readonly scene = new THREE.Scene();
  readonly sun: THREE.DirectionalLight;
  private island: Blocks[] = [];
  /** Each neighbourhood in full, and as plain outlines for the distance. */
  private quarters: Array<{ near: Blocks; far: Blocks | null; x: number; z: number; r: number }> = [];
  private land: Land;
  private drops = new Map<number, Drop>();
  private look = 0;
  private placed = new Map<number, Lump>();
  /** Pieces still springing into place. */
  private rising: Array<{ id: number; t: number; a: THREE.Matrix4 | null; b: THREE.Matrix4 | null; x: number; y: number; z: number }> = [];
  /** Which way each tree was last struck, and what kind it is. */
  private struck = new Map<number, [number, number]>();
  private species = new Map<number, string>();
  readonly fleet: Fleet;
  readonly gear: Contraptions;
  readonly streaks = new Streaks();
  readonly trails = new Trails();
  readonly bits: Bits;
  private timber: Timber;
  private movers: Movers;
  private gearGhost = new GearGhost();
  private eye = new THREE.Vector3();
  private built = new Blocks(8500, true);
  private frames = new Frames();
  /** Recut pieces are drawn as several boxes under numbers of their own: this many. */
  private sawn = new Map<number, number>();
  private dented = new Set<number>();
  private chalk = new Chalk();
  /** Doors hung in sawn gaps: each leaf turns about its own hinge. */
  private doors = new Map<number, Array<{ g: THREE.Group; leaves: THREE.Object3D[]; turn: number; now: number; want: number; v: number }>>();
  private copies = new Map<number, Copy[]>();
  private scatter = new Scatter();
  private motes = new Motes();
  private dropViews = new Map<number, THREE.Object3D>();
  private chestViews: Array<{ g: THREE.Group; lid: THREE.Group; open: number; t: number; glow: THREE.Mesh; rays: THREE.Mesh | null }> = [];
  /** Loot in the air on its way out of a box: where from, and when it lands. */
  private flights = new Map<number, { x: number; y: number; z: number; t: number; up: number }>();
  private spill: { x: number; y: number; z: number; left: number; n: number } | null = null;
  private shakes = new Map<number, { t: number; x: number; z: number; list: Array<{ c: Copy; m: THREE.Matrix4 }> }>();
  private seamView: { g: THREE.Group; shards: THREE.Mesh[]; seam: Seam | null; t: number };
  readonly life: Life;
  /** Told when something in the scene makes a noise of its own accord. */
  heard: (what: 'latch' | 'rattle' | 'lid' | 'land' | 'fell' | 'case', x: number, y: number, z: number) => void = () => undefined;
  private ferry = new THREE.Group();
  private grass: THREE.Mesh[] = [];
  private wall: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  private ghost = { flat: new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: 0x6fd6c9, transparent: true, opacity: 0.3, depthWrite: false })), ramp: new THREE.Mesh(slope, new THREE.MeshBasicMaterial({ color: 0x6fd6c9, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide })) };
  private bombs: THREE.Mesh[] = [];
  private fx: Array<{ o: THREE.Object3D; t: number; life: number; grow?: number }> = [];
  private fog = new THREE.Fog(0x9db4c4, CLEAR, 0.0045);
  private flash = new THREE.PointLight(0xffb060, 0, 14, 1.6);
  dropModel: (d: Drop) => THREE.Object3D | null = () => null;

  constructor(private game: Game, private renderer: THREE.WebGLRenderer) {
    const s = this.scene, m = mats();
    s.fog = this.fog;
    this.sun = daylight(s, renderer);
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -60; c.right = c.top = 60; c.near = 10; c.far = 420;
    const list = [...game.world.solids.values()].filter((o) => !(o as Piece).slot);
    bakeLand(list);
    this.land = new Land(m.land);
    s.add(this.land.group);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(32000, 32000).rotateX(-Math.PI / 2), m.water);
    sea.position.y = -0.15;
    sea.renderOrder = 1;
    s.add(sea);
    this.boxes(list);
    this.plants(list);
    this.trims(list);
    this.grass = [tufts(15000, 34, 0), tufts(17000, 96, 0.37)];
    s.add(this.built.group, this.frames.group, this.scatter.group, this.motes.mesh, this.flash, ...this.grass);
    this.life = new Life(game, m.carried, (x, y, z, dark, k) => this.motes.add(x, y, z, { v: [0.4, 3.4 * k + 0.6, 0.2], life: 1.9 + Math.random(), size: 0.22, grow: 1.7 * k + 0.4, g: 0.5, color: C.setRGB(0.62 - dark * 0.75, 0.60 - dark * 0.75, 0.58 - dark * 0.75).clone(), a: 0.55 }));
    s.add(this.life.group);
    this.movers = new Movers(m.carried);
    const puff = this.motes.add.bind(this.motes);
    this.fleet = new Fleet(game, this.movers, puff);
    this.gear = new Contraptions(game, this.movers, puff);
    this.bits = new Bits(m.carried);
    this.bits.onLand = (k, x, z) => { if (k === 'casing' || k === 'shell') this.heard('case', x, 0, z); };
    this.timber = new Timber(m.bark, m.leaf, m.depth);
    this.timber.onDown = (x, y, z, r) => {
      this.heard('fell', x, y, z);
      for (let i = 0; i < 26; i++) this.motes.add(x + (Math.random() - 0.5) * r, y + 0.2, z + (Math.random() - 0.5) * r, { v: [(Math.random() - 0.5) * 5, 0.8 + Math.random() * 1.6, (Math.random() - 0.5) * 5], life: 0.9 + Math.random() * 0.8, size: i % 3 ? 0.09 : 0.3, grow: i % 3 ? 0 : 1.1, g: i % 3 ? 3 : 0.2, color: i % 3 ? 0x7a5a2c : 0xb8a684, a: i % 3 ? 1 : 0.3 });
    };
    s.add(this.movers.group, this.streaks.mesh, this.trails.mesh, this.bits.group, this.timber.group, this.gearGhost.group);
    this.gearGhost.group.visible = false;
    this.seamView = seamMark();
    s.add(this.seamView.g);
    this.ferry.add(kitMesh('ferry'));
    for (const x of [-4.55, 4.55]) { const w = kitMesh('paddle'); w.position.set(x, 2.6, -6.4); w.name = 'wheel'; this.ferry.add(w); }
    s.add(this.ferry);
    for (const g of [this.ghost.flat, this.ghost.ramp]) { g.visible = false; s.add(g); }
    s.add(this.chalk.group);
    this.wall = this.dust();
    for (const ch of game.chests) {
      const g = new THREE.Group(), lid = new THREE.Group(), top = kitMesh('trunklid');
      lid.position.set(0, 0.57, -0.33);
      top.position.set(0, -0.57, 0.33);
      lid.add(top);
      g.add(kitMesh('trunk'), lid);
      const glow = new THREE.Mesh(GLOW, GLOWS.clone());
      glow.position.y = 0.585;
      glow.visible = false;
      g.add(glow);
      g.position.set(ch.x, ch.y, ch.z);
      s.add(g);
      if (ch.open) lid.rotation.x = -1.9;
      this.chestViews.push({ g, lid, open: ch.open ? 1 : 0, t: ch.open ? 99 : -1, glow, rays: null });
    }
  }

  /** Walls, floors and roofs, grouped by neighbourhood so whole blocks of town can be skipped. */
  private boxes(list: Solid[]): void {
    const cells = new Map<string, Solid[]>();
    for (const o of list) if (o.kind === 'wall' || o.kind === 'slab' || o.kind === 'stair' || o.kind === 'fence') { const k = `${Math.floor(o.x0 / 96)},${Math.floor(o.z0 / 96)}`; const l = cells.get(k); if (l) l.push(o); else cells.set(k, [o]); }
    const shells = new Map<string, Solid[]>();
    this.game.world.island.shells.forEach((h, i) => { const k = `${Math.floor(h.x0 / 96)},${Math.floor(h.z0 / 96)}`, l = shells.get(k) ?? []; l.push({ ...h, id: i, mat: 0, hp: 1, max: 1, kind: h.rise ? 'stair' : 'wall', inn: 0 }); shells.set(k, l); });
    for (const k of new Set([...cells.keys(), ...shells.keys()])) {
      const l = cells.get(k) ?? [], out = shells.get(k), b = new Blocks(l.length, false), far = out ? new Blocks(out.length, false, true) : null;
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      for (const o of l) { b.add(o, o.tint); x0 = Math.min(x0, o.x0); z0 = Math.min(z0, o.z0); x1 = Math.max(x1, o.x1); z1 = Math.max(z1, o.z1); }
      if (!l.length) for (const o of out!) { x0 = Math.min(x0, o.x0); z0 = Math.min(z0, o.z0); x1 = Math.max(x1, o.x1); z1 = Math.max(z1, o.z1); }
      b.settle();
      this.island.push(b);
      this.scene.add(b.group);
      if (far) { for (const o of out!) far.add(o, o.tint); far.settle(); far.group.visible = false; this.scene.add(far.group); }
      this.quarters.push({ near: b, far, x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 });
    }
  }
  private copy(id: number, x: number, y: number, z: number, turn: number, sx: number, sy: number, sz: number, r: number, tint?: THREE.Color, tilt = 0): Copy {
    Q.setFromAxisAngle(UP, turn); if (tilt) Q.multiply(LEAN.setFromAxisAngle(ACROSS, tilt));
    const c: Copy = { m: new THREE.Matrix4().compose(P.set(x, y, z), Q, S.set(sx, sy, sz)), x, y: y + r * 0.6, z, r, ...(tint ? { tint } : {}) }, l = this.copies.get(id);
    if (l) l.push(c); else this.copies.set(id, [c]);
    return c;
  }
  private plants(list: Solid[]): void {
    const m = mats(), by = new Map<string, Copy[]>(), put = (k: string, c: Copy) => { const l = by.get(k); if (l) l.push(c); else by.set(k, [c]); };
    for (const s of list) {
      const x = (s.x0 + s.x1) / 2, z = (s.z0 + s.z1) / 2, a = (s.id * 2.399) % 6.283, v = 0.86 + ((s.id * 0.618) % 1) * 0.28;
      if (s.kind === 'tree') {
        const [n, c] = SPECIES[s.tint]!, h = (s.y1 - s.y0) * 1.22;
        this.species.set(s.id, n === 'thorn' ? 'thorn0' : `${n}${s.id % 2}`);
        put(this.species.get(s.id)!, this.copy(s.id, x, s.y0 + 0.4, z, a, h, h, h, h * 0.6, new THREE.Color(c[0] * v, c[1] * v * (0.92 + 0.16 * ((s.id * 0.37) % 1)), c[2] * v)));
      } else if (s.kind === 'rock') { const w = (s.x1 - s.x0) * 0.62; put(`rock${s.id % 4}`, this.copy(s.id, x, s.y0, z, a, w, (s.y1 - s.y0) * 1.04, w, w, new THREE.Color().setRGB(...([[1, 1, 0.95], [1.9, 0.92, 0.6], [1.02, 1.08, 1.18]][s.tint] as [number, number, number])))); }
    }
    // Undergrowth: bushes tucked beside a third of the trees, with no collision.
    for (const s of list) if (s.kind === 'tree' && s.tint !== 5 && s.id % 3 === 0) { const a = s.id * 1.7, d = 1.5 + (s.id % 5) * 0.35, x = s.x0 + Math.cos(a) * d, z = s.z0 + Math.sin(a) * d, k = 1 + (s.id % 4) * 0.28, c = SPECIES[s.tint === 3 ? 2 : s.tint]![1]; put('bush0', this.copy(s.id, x, s.y0 + 0.42, z, a, k, k, k, k, new THREE.Color(c[0] * 0.75, c[1] * 0.9, c[2]))); }
    // Heather in low cushions all over the hook.
    const h = DISTRICTS.find((d) => d.id === 'grounding')!;
    for (let i = 0; i < 5200; i++) {
      const x = h.x - 20 + (((i * 0.7548776662) % 1) - 0.5) * 680, z = h.z + 30 + (((i * 0.569840291) % 1) - 0.5) * 560, y = ground(x, z), k = 0.42 + ((i * 0.618) % 1) * 0.5;
      if (y < 2.4 || heath(x, z) < 0.35 || roadDist(x, z) < 6) continue;
      const v = 0.8 + ((i * 0.37) % 1) * 0.4;
      put('bush0', this.copy(-1 - i, x, y - 0.06 * k, z, i * 1.7, k * 1.5, k * 0.8, k * 1.5, k, new THREE.Color(0.72 * v, 0.30 * v, 0.62 * v)));
    }
    const cards = treeCards(this.renderer);
    for (const [k, l] of by) {
      const n = nature.get(k)!, card = cards.geo.get(k), rock = k.startsWith('rock'), parts = (e: (typeof n)[number]) => [...(e.bark ? [{ geo: e.bark, mat: rock ? m.rock : m.bark }] : []), ...(e.leaf ? [{ geo: e.leaf, mat: m.leaf, depth: m.depth }] : [])];
      this.scatter.add(l, [{ to: rock ? 60 : k === 'bush0' ? 40 : 62, parts: parts(n[0]!), shadow: true }, { to: rock ? 560 : k === 'bush0' ? 170 : 215, parts: parts(n[1]!), shadow: false }, ...(card ? [{ to: 2600, parts: [{ geo: card, mat: cards.mat }], shadow: false, cap: 6000 }] : [])]);
    }
  }
  /** Window frames, doors, cornices, lamps, crates and furniture. */
  private trims(list: Solid[]): void {
    const by = new Map<string, Copy[]>(), put = (k: string, c: Copy) => { const l = by.get(k); if (l) l.push(c); else by.set(k, [c]); };
    for (const d of this.game.world.island.decor) { const g = kit.get(d.k)![0]!.boundingSphere!, k = d.k === 'ivy' ? d.s : d.sy ?? 1; put(d.k, this.copy(d.on, d.x, d.y, d.z, d.rot, d.s, k, d.sy && d.sy === d.s ? d.s : 1, d.k === 'cornice' || d.k === 'cap' ? d.s : Math.max(d.in ? 1 : 2, g.radius), dyed(d.tint, !!d.in, !DYED.has(d.k)), d.tilt)); }
    sleepers().forEach(([x, y, z, a]) => put('sleeper', this.copy(-7000, x, y, z, a, 1, 1, 1, 1.2)));
    for (const s of list) if (s.kind === 'prop' && PROPS[s.tint]![0] === 'engine') for (const o of [-0.1, -1.75]) { const a = (s.inn * Math.PI) / 2; put('driver', this.copy(s.id, (s.x0 + s.x1) / 2 + Math.sin(a) * o, s.y0 + 0.77, (s.z0 + s.z1) / 2 + Math.cos(a) * o, a, 1, 1, 1, 1)); }
    for (const c of by.get('cap') ?? []) { const k = c.m.elements[0]!; c.m.scale(S.set(1, k, k)); }
    for (const s of list) {
      const x = (s.x0 + s.x1) / 2, z = (s.z0 + s.z1) / 2;
      if (s.kind === 'crate') put(s.mat ? 'coppercrate' : 'crate', this.copy(s.id, x, s.y0, z, 0, 1, 1, 1, 1));
      if (s.kind === 'prop') put(PROPS[s.tint]![0], this.copy(s.id, x, s.y0 + 0.05, z, (s.inn * Math.PI) / 2, 1, 1, 1, Math.max(s.room ? 1 : 1.6, PROPS[s.tint]![3] * 0.7), dyed(s.dye, !!s.room, true)));
    }
    const mat = mats().kit;
    for (const [k, l] of by) {
      const g = kit.get(k)!, [a, b] = REACH[k] ?? (g[1] ? [30, 210] : [ROOMY.has(k) ? 24 : 32, 0]);
      this.scatter.add(l, g[1] && b ? [{ to: a, parts: [{ geo: g[0]!, mat }], shadow: true }, { to: b, parts: [{ geo: g[1], mat }], shadow: a < 58 }] : [{ to: Math.max(a, b), parts: [{ geo: g[0]!, mat }], shadow: true }]);
    }
  }
  private dust(): THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial> {
    const mat = new THREE.ShaderMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false, uniforms: { t: { value: 0 }, r: { value: 800 }, near0: { value: 0 } },
      vertexShader: 'varying vec3 w; varying vec2 a; uniform float r; void main(){ a = vec2(uv.x * 6.2831853 * r, uv.y); vec4 p = modelMatrix*vec4(position,1.0); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }',
      fragmentShader: `varying vec3 w; varying vec2 a; uniform float t; uniform float near0; float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); } float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);} float fb(vec2 p){ float s=0.,k=.5; for(int i=0;i<5;i++){ s+=k*n(p); p=p*2.03+7.1; k*=.5; } return s; }
void main(){ float far=length(w-cameraPosition); vec2 p=vec2(a.x*0.010 - t*0.16, w.y*0.013 - t*0.03); float q=fb(p*0.8+3.0); float k=fb(p*1.5+q*0.7), k2=fb(p*1.5+q*0.7+vec2(0.10,0.14)); float top=1.0-smoothstep(18.0,mix(120.0,235.0,near0),w.y+(k-0.5)*130.0); float lit=clamp(0.5+(k-k2)*2.2,0.0,1.0); vec3 c=mix(vec3(0.20,0.10,0.058),vec3(0.62,0.36,0.20),lit*0.6+0.4*smoothstep(0.0,200.0,w.y)); c=mix(c,vec3(0.50,0.52,0.54),(1.0-exp(-far*0.0011))*0.62); float near=smoothstep(2.0,26.0,length(w-cameraPosition)); gl_FragColor=vec4(c,clamp(0.40+k*0.85,0.0,0.96)*top*near*mix(0.55,1.0,near0)); }` });
    const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 340, 128, 1, true), mat);
    m.position.y = 130;
    m.frustumCulled = false;
    m.renderOrder = 5;
    this.scene.add(m);
    return m;
  }

  /** Change the look of a piece that has been recut, with sawdust where panels came out. */
  recut(p: Piece, dust: boolean): void {
    this.lift(p.id);
    this.addPiece(p);
    // A wall still going up is short of its full strength, but it is not damaged.
    if (this.dented.has(p.id)) this.dent(p);
    if (!dust) return;
    for (const b of remains({ ...p, cut: (~p.cut) & 0xffff })) for (let i = 0; i < 9; i++) this.motes.add(b.x0 + Math.random() * (b.x1 - b.x0), b.y0 + Math.random() * (b.y1 - b.y0), b.z0 + Math.random() * (b.z1 - b.z0), { v: [(Math.random() - 0.5) * 1.8, Math.random() * 1.2, (Math.random() - 0.5) * 1.8], life: 0.5 + Math.random() * 0.6, size: i % 3 ? 0.03 : 0.10, grow: i % 3 ? 0 : 0.45, g: i % 3 ? 8 : 0.6, color: [0xd8b078, 0xb97a62, 0xc98a56][p.mat]!, a: i % 3 ? 1 : 0.35 });
  }
  private lift(id: number): boolean {
    this.frames.remove(id);
    for (const d of this.doors.get(id) ?? []) d.g.removeFromParent();
    this.doors.delete(id);
    const n = this.sawn.get(id);
    if (n === undefined) return this.built.remove(id);
    for (let i = 0; i < n; i++) this.built.remove(id + (i + 1) / 128);
    return this.sawn.delete(id);
  }
  private hang(p: Piece): void {
    const along = p.x1 - p.x0 < 1, list = doorways(p.piece, p.cut).map(([u0, u1], k) => {
      const b = patch(p, u0, 0, u1, 2), g = new THREE.Group(), wide = u1 - u0, w = wide - 0.15, pair = wide > 1, leaves: THREE.Object3D[] = [];
      // Local x runs along the wall from the first hinge.
      g.position.set(along ? (p.x0 + p.x1) / 2 : b.x0 + 0.075, b.y0, along ? b.z0 + 0.075 : (p.z0 + p.z1) / 2);
      g.rotation.y = along ? -Math.PI / 2 : 0;
      for (let i = 0; i < (pair ? 2 : 1); i++) { const m = kitMesh(`leaf${p.mat}`); m.scale.x = (pair ? w / 2 - 0.008 : w) / 0.86; m.position.x = i ? w : 0; m.rotation.y = i ? Math.PI : 0; leaves.push(m); g.add(m); }
      this.scene.add(g);
      const d = { g, leaves, turn: along ? 1 : -1, now: p.doors[k] ?? 0, want: p.doors[k] ?? 0, v: 0 };
      this.pose(d);
      return d;
    });
    if (list.length) this.doors.set(p.id, list);
  }
  private pose(d: { leaves: THREE.Object3D[]; turn: number; now: number }): void { d.leaves.forEach((m, i) => { const a = d.now * d.turn * 1.72; m.rotation.y = i ? Math.PI - a : a; }); }
  /** Swing one door open (1 or −1, for which way) or shut (0). */
  swing(id: number, k: number, way: number): void { const d = this.doors.get(id)?.[k]; if (d) d.want = way; }
  private hinges(dt: number): void {
    for (const l of this.doors.values()) for (const d of l) {
      if (d.now === d.want && !d.v) continue;
      // Flung open against its stop, or drawn to with a clap.
      d.v += ((d.want - d.now) * 150 - d.v * 15) * Math.min(dt, 0.033);
      d.now += d.v * Math.min(dt, 0.033);
      if (!d.want && Math.abs(d.now) < 0.03) { d.now = 0; d.v = 0; }
      if (Math.abs(d.want - d.now) < 0.002 && Math.abs(d.v) < 0.01) { d.now = d.want; d.v = 0; }
      this.pose(d);
    }
  }
  /** The recutting marks over a piece, or none. */
  showCut(s: Shape | null, now = { cut: 0, rise: 0 }, hot = -1, time = 0): void { this.chalk.show(s, now, hot, time); }
  addPiece(p: Piece): void {
    if (p.cut) {
      let n = 0;
      const put = (b: ReturnType<typeof patch>, color: number, rise = p.rise) => { if (n < 126) this.built.add({ ...p, ...b, rise, id: p.id + ++n / 128 }, color); }, trim = C.set(PIECE_TINT[p.mat]!).multiplyScalar([0.26, 1.5, 0.34][p.mat]!).getHex();
      for (const b of remains(p)) {
        put(b, PIECE_TINT[p.mat]!);
        if (p.piece === 'ramp') for (const far of [0, 1]) { const e = { ...b, y0: b.y0 + 0.05, y1: b.y1 + 0.05 }; if (p.rise < 3) { if (far) e.z0 = b.z1 - 0.13; else e.z1 = b.z0 + 0.13; } else if (far) e.x0 = b.x1 - 0.13; else e.x1 = b.x0 + 0.13; put(e, trim); }
      }
      for (const b of battens(p)) put(b, trim);
      this.sawn.set(p.id, n);
      this.hang(p);
    } else { this.built.add(p, PIECE_TINT[p.mat]!); this.frames.add(p); }
    this.settleAt(p);
  }
  private settleAt(p: Piece): void { this.placed.set(p.id, { x: (p.x0 + p.x1) / 2, z: (p.z0 + p.z1) / 2, y0: p.y0, y1: p.y1, w: p.x1 - p.x0, d: p.z1 - p.z0, mat: p.mat }); }
  /** A new piece springs up out of the ground it stands on. */
  raise(p: Piece): void {
    this.addPiece(p);
    const x = (p.x0 + p.x1) / 2, z = (p.z0 + p.z1) / 2;
    if (Math.hypot(x - this.eye.x, z - this.eye.z) > 110) return;
    this.rising.push({ id: p.id, t: 0, a: this.built.grab(p.id), b: this.frames.grab(p.id), x, y: p.y0, z });
    for (let i = 0; i < 10; i++) { const u = Math.random(), v = Math.random(); this.motes.add(p.x0 + u * (p.x1 - p.x0), p.y0 + 0.1 + v * 0.4, p.z0 + (1 - u) * (p.z1 - p.z0), { v: [(Math.random() - 0.5) * 1.6, 0.6, (Math.random() - 0.5) * 1.6], life: 0.5 + Math.random() * 0.3, size: 0.08, grow: 0.4, color: [0xd8b078, 0xb98a76, 0xb0a090][p.mat]!, a: 0.34 }); }
  }
  private rises(dt: number): void {
    for (let i = this.rising.length - 1; i >= 0; i--) {
      const r = this.rising[i]!; r.t += dt;
      const k = r.t > 0.34 ? 1 : 1 - Math.exp(-r.t * 17) * Math.cos(r.t * 21), w = 0.86 + 0.14 * k;
      M.makeTranslation(r.x, r.y, r.z).multiply(N.makeScale(w, Math.max(0.05, k), w)).multiply(BACK.makeTranslation(-r.x, -r.y, -r.z));
      const lift = LIFT.copy(M);
      if (r.a) this.built.warp(r.id, k === 1 ? r.a : M.multiplyMatrices(lift, r.a));
      if (r.b) this.frames.warp(r.id, k === 1 ? r.b : M.multiplyMatrices(lift, r.b));
      if (k === 1) this.rising.splice(i, 1);
    }
  }
  /** Where something that has just gone used to stand. */
  where(id: number): Lump | null { const p = this.placed.get(id); if (p) return p; const s = this.game.world.island.solids[id]; return s ? { x: (s.x0 + s.x1) / 2, z: (s.z0 + s.z1) / 2, y0: s.y0, y1: s.y1, w: s.x1 - s.x0, d: s.z1 - s.z0, mat: s.mat, tree: s.kind === 'tree' } : null; }
  /** Boards, bricks or bent sheet, thrown out of wherever something broke. */
  private wreckage(o: Lump, n: number): void {
    const floor = Math.max(ground(o.x, o.z), Math.min(o.y0, ground(o.x, o.z) + 0.4)), kind = (['board', 'brick', 'sheet'] as const)[o.mat as 0 | 1 | 2] ?? 'board', f = o.mat === 1 ? 1.5 : 1;
    for (let i = 0; i < n * f; i++) { const x = o.x + (Math.random() - 0.5) * o.w, y = o.y0 + Math.random() * (o.y1 - o.y0), z = o.z + (Math.random() - 0.5) * o.d; this.bits.add(kind, x, y, z, [(Math.random() - 0.5) * 5, 1 + Math.random() * 3.4, (Math.random() - 0.5) * 5], floor, 0.55 + Math.random() * 0.8, 1.7); if (i % 2) this.motes.add(x, y, z, { v: [(Math.random() - 0.5) * 2, 0.6, (Math.random() - 0.5) * 2], life: 0.8 + Math.random() * 0.5, size: 0.2, grow: 0.9, color: [0xcdb189, 0xb48c7a, 0xa39a90][o.mat] ?? 0xcdb189, a: 0.3 }); }
  }
  gone(ids: number[]): void {
    let left = 60;
    for (const id of ids) {
      const o = this.where(id), near = o && Math.hypot(o.x - this.eye.x, o.z - this.eye.z) < 85;
      if (o && near && !o.tree) { const n = Math.min(left, Math.round(4 + Math.min(12, o.w * o.d * 0.5 + (o.y1 - o.y0) * 1.6))); left -= n; this.wreckage(o, n); }
      if (o?.tree && Math.hypot(o.x - this.eye.x, o.z - this.eye.z) < 140) this.topple(id, o);
      this.placed.delete(id);
      this.life.gone(id);
      this.dented.delete(id);
      this.shakes.delete(id);
      if (this.seamView.seam?.id === id) this.seam(null);
      const l = this.copies.get(id);
      if (l) { for (const c of l) { c.gone = true; if (c.r > 1.2) this.leavesFall(c); } this.scatter.touch(); }
      if (!this.lift(id)) for (const b of this.island) if (b.remove(id)) break;
    }
  }
  /** Over it goes: away from the hook that felled it, or on ahead of whatever drove into it. */
  private topple(id: number, o: Lump): void {
    const c = this.copies.get(id)?.find((q) => q.r > 1.2) ?? this.copies.get(id)?.[0], kind = this.species.get(id);
    if (!c || c.gone || !kind) return;
    let d = this.struck.get(id) ?? [Math.sin(id), Math.cos(id)], hard = false;
    for (const r of this.game.world.rides) if (r.moved && Math.hypot(r.x - o.x, r.z - o.z) < 5 && Math.hypot(r.vx, r.vz) > 3) { d = [r.vx, r.vz]; hard = true; }
    this.timber.fell(kind, this.shakes.get(id)?.list.find((q) => q.c === c)?.m ?? c.m, c.tint, d[0], d[1], hard);
  }
  private leavesFall(c: Copy): void { if (c.tint) for (let i = 0; i < 14; i++) this.motes.add(c.x + (Math.random() - 0.5) * c.r, c.y + (Math.random() - 0.3) * c.r, c.z + (Math.random() - 0.5) * c.r, { v: [Math.random() * 3, Math.random() * 1.5, Math.random() * 2 - 1], life: 0.9 + Math.random(), size: 0.1, g: 2.6, color: c.tint.clone().multiplyScalar(0.5) }); }
  addDrop(d: Drop, from?: { x: number; y: number; z: number }): void {
    this.drops.set(d.id, d);
    this.look = 0;
    if (from) { this.flights.set(d.id, { x: from.x, y: from.y + 1.05, z: from.z, t: 0, up: 0.45 }); return; }
    // Straight after a box opens, whatever lands beside it came out of it.
    const o = this.spill;
    if (o && Math.hypot(d.x - o.x, d.z - o.z) < 3.4 && Math.abs(d.y - o.y) < 1.6) this.flights.set(d.id, { x: o.x, y: o.y + 0.55, z: o.z, t: -0.42 - o.n++ * 0.085, up: 1.5 + Math.random() * 0.6 });
  }
  /** Something was struck: it shudders, and sheds a little of what it is made of. */
  shake(id: number, dx: number, dz: number): void {
    this.struck.set(id, [dx, dz]);
    const l = this.copies.get(id);
    if (!l) return;
    const was = this.shakes.get(id);
    this.shakes.set(id, { t: 0, x: dz, z: -dx, list: was?.list ?? l.map((c) => ({ c, m: c.m.clone() })) });
    const tree = this.game.world.solids.get(id);
    if (tree?.kind === 'tree') for (const c of l) if (c.tint) for (let i = 0; i < 5; i++) this.motes.add(c.x + (Math.random() - 0.5) * c.r * 1.1, c.y + c.r * (0.1 + Math.random() * 0.5), c.z + (Math.random() - 0.5) * c.r * 1.1, { v: [0.6 + Math.random(), -0.2, Math.random() - 0.5], life: 1.6 + Math.random() * 1.2, size: 0.075, g: 1.1, color: c.tint.clone().multiplyScalar(0.55) });
  }
  dent(s: Solid): void {
    this.dented.add(s.id);
    const f = 1 - s.hp / s.max, n = this.sawn.get(s.id);
    if (n !== undefined) { for (let i = 0; i < n; i++) this.built.hurt({ ...s, id: s.id + (i + 1) / 128 }, f); return; }
    if (!this.built.hurt(s, f)) for (const b of this.island) if (b.hurt(s, f)) break; }
  /** Chips and dust off whatever was struck, thrown back at you. */
  chips(at: [number, number, number], from: [number, number, number], mat: number, clean: boolean): void {
    const d = [from[0] - at[0], from[1] - at[1], from[2] - at[2]], l = Math.hypot(d[0]!, d[1]!, d[2]!) || 1, n = clean ? 16 : 9;
    for (let i = 0; i < n; i++) { const k = 1.6 + Math.random() * (clean ? 4.5 : 2.8), v: [number, number, number] = [(d[0]! / l) * k + (Math.random() - 0.5) * 3, 0.8 + Math.random() * 2.6, (d[2]! / l) * k + (Math.random() - 0.5) * 3]; if (mat === 2) this.motes.add(...at, { v, life: 0.22 + Math.random() * 0.3, size: 0.022, g: 9, color: 0xffb04a, glow: 7 }); else this.motes.add(...at, { v, life: 0.4 + Math.random() * 0.4, size: 0.022 + Math.random() * 0.028, g: 11, color: mat ? (i % 3 ? 0xa85a45 : 0xc9bda6) : i % 3 ? 0xd8b078 : 0x8a6236 }); }
    this.motes.add(...at, { v: [(d[0]! / l) * 0.6, 0.4, (d[2]! / l) * 0.6], life: 0.6, size: 0.10, grow: mat === 1 ? 0.6 : 0.4, color: [0xc9ab7e, 0xb98a76, 0x9a9088][mat]!, a: 0.34 });
    if (!clean) return;
    for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.283; this.motes.add(...at, { v: [(d[0]! / l) * 2 + Math.cos(a) * 2.6, Math.sin(a) * 2.6 + 0.6, (d[2]! / l) * 2 + Math.sin(a * 2) * 1.4], life: 0.28 + Math.random() * 0.2, size: 0.03, g: 4, color: 0xffc24e, glow: 8 }); }
    this.motes.add(...at, { life: 0.12, size: 0.34, color: 0xffd98a, glow: 4 });
    this.flash.position.set(at[0] + (d[0]! / l) * 0.4, at[1], at[2] + (d[2]! / l) * 0.4); this.flash.intensity = 9;
  }
  /** Where the next clean strike is. Only you can see yours. */
  seam(s: Seam | null): void {
    const v = this.seamView;
    v.seam = s; v.t = 0; v.g.visible = !!s;
    if (!s) return;
    v.g.position.set(s.x + s.nx * 0.03, s.y + s.ny * 0.03, s.z + s.nz * 0.03);
    v.g.lookAt(s.x + s.nx, s.y + s.ny, s.z + s.nz + (s.ny ? 0.001 : 0));
  }
  /** Only loot close enough to see has a model; there are thousands across the island. */
  private showDrop(d: Drop): void {
    const g = new THREE.Group();
    const grade = d.loot.k === 'gun' ? GRADES[d.loot.g]!.color : d.loot.k === 'cure' ? '#6fc3e0' : d.loot.k === 'mat' ? `#${C.set(PIECE_TINT[d.loot.id]!).getHexString()}` : '#e8dcc0';
    const model = this.dropModel(d);
    if (model) g.add(model);
    if (d.loot.k === 'gun' || d.loot.k === 'cure') {
      const ring = new THREE.Mesh(RING, new THREE.MeshBasicMaterial({ color: new THREE.Color(grade).multiplyScalar(2.6), transparent: true, opacity: 0.8, depthWrite: false }));
      ring.position.y = 0.05;
      g.add(ring);
    }
    g.position.set(d.x, d.y, d.z);
    if (this.flights.has(d.id)) g.visible = false;
    this.scene.add(g);
    this.dropViews.set(d.id, g);
  }
  removeDrop(id: number): void { this.drops.delete(id); this.flights.delete(id); this.dropViews.get(id)?.removeFromParent(); this.dropViews.delete(id); }
  openChest(i: number, quiet = false): void {
    const c = this.chestViews[i];
    if (!c || c.t >= 0) return;
    const { x, y, z } = c.g.position;
    if (quiet || c.g.position.distanceToSquared(this.eye) > 90 * 90) { c.t = 99; c.open = 1; c.lid.rotation.x = -1.9; return; }
    c.t = 0;
    this.spill = { x, y, z, left: 0.3, n: 0 };
    this.heard('latch', x, y, z);
    for (let k = 0; k < 7; k++) this.motes.add(x, y + 0.5, z + 0.36, { v: [(Math.random() - 0.5) * 1.6, 1 + Math.random() * 1.4, 0.6 + Math.random()], life: 0.4, size: 0.02, g: 9, color: 0xffb04a, glow: 7 });
  }
  /** Latch, shudder, then the lid is thrown back on a blaze of light and the contents fly out. */
  private strongboxes(dt: number): void {
    for (const c of this.chestViews) {
      const far = c.g.position.distanceToSquared(this.eye);
      c.g.visible = far < 130 * 130;
      if (!c.g.visible) continue;
      if (c.t < 0) { if (far < 26 * 26 && Math.random() < dt * 1.5) { const a = Math.random() - 0.5; this.motes.add(c.g.position.x + a * 1.1, c.g.position.y + 0.35 + Math.random() * 0.5, c.g.position.z + 0.36, { v: [0, 0.22, 0], life: 0.9, size: 0.028, color: 0xffcf6a, glow: 4 }); } continue; }
      if (c.t > 9) continue;
      const was = c.t, t = (c.t += dt), past = (k: number) => was < k && t >= k, { x, y, z } = c.g.position;
      if (past(0.08)) this.heard('rattle', x, y, z);
      if (t < 0.40) {
        const k = t / 0.40, s = Math.sin(t * 74) * 0.045 * k;
        c.g.rotation.z = s; c.g.scale.set(1 + 0.05 * k, 1 - 0.09 * k, 1 + 0.05 * k);
        c.lid.rotation.x = -0.10 * k - Math.abs(Math.sin(t * 60)) * 0.05 * k;
      } else {
        const u = t - 0.40, ring = Math.exp(-u * 6.5);
        c.g.rotation.z = Math.sin(u * 30) * 0.05 * ring;
        c.g.scale.set(1 - 0.10 * ring * Math.cos(u * 21), 1 + 0.17 * ring * Math.cos(u * 21), 1 - 0.10 * ring * Math.cos(u * 21));
        c.lid.rotation.x = -1.9 * (1 - Math.exp(-u * 15) * Math.cos(u * 11)) - 0.10 * Math.exp(-u * 15);
      }
      if (past(0.40)) {
        this.heard('lid', x, y, z);
        this.flash.position.set(x, y + 1.1, z + 0.2); this.flash.intensity = 26;
        for (let k = 0; k < 26; k++) { const a = Math.random() * 6.283, q = Math.random(); this.motes.add(x + Math.cos(a) * 0.3 * q, y + 0.6, z + Math.sin(a) * 0.2 * q, { v: [Math.cos(a) * 1.7 * q, 2.2 + Math.random() * 3.4, Math.sin(a) * 1.7 * q], life: 0.6 + Math.random() * 0.8, size: 0.018 + Math.random() * 0.03, g: 3.2, color: k % 3 ? 0xffc24e : 0xfff0c0, glow: 7 }); }
        for (let k = 0; k < 6; k++) this.motes.add(x + (Math.random() - 0.5) * 0.9, y + 0.12, z + (Math.random() - 0.5) * 0.7, { v: [(Math.random() - 0.5) * 1.6, 0.3, (Math.random() - 0.5) * 1.6], life: 0.8, size: 0.12, grow: 0.5, color: 0xc9ab7e, a: 0.35 });
        const rays = (c.rays = new THREE.Mesh(RAYS, RAYLIGHT.clone())); rays.position.y = 0.55; c.g.add(rays);
      }
      const open = Math.max(0, t - 0.40), fade = Math.max(0, 1 - open / 5), burst = Math.exp(-open * 1.7);
      c.glow.visible = t > 0.1 && fade > 0;
      (c.glow.material as THREE.MeshBasicMaterial).color.setRGB(5.2, 2.9, 0.9).multiplyScalar((t < 0.4 ? t * 1.6 : 0.35 * fade + 0.9 * burst));
      if (c.rays) { const m = c.rays.material as THREE.MeshBasicMaterial, k = Math.min(1, open * 7) * Math.max(0, 1 - open / 2.1); m.opacity = k * 0.55; c.rays.scale.set(1, 0.4 + 0.9 * Math.min(1, open * 5), 1); c.rays.rotation.y = open * 0.5; if (k <= 0 && open > 1) { c.rays.removeFromParent(); m.dispose(); c.rays = null; } }
      if (t > 9) { c.g.rotation.z = 0; c.g.scale.setScalar(1); c.lid.rotation.x = -1.9; c.glow.visible = false; }
    }
    if (this.spill && (this.spill.left -= dt) < 0) this.spill = null;
  }
  /** Loot arcs out, turning over, and bounces once where it lands. */
  private fly(dt: number): void {
    for (const [id, f] of this.flights) {
      const d = this.drops.get(id), v = this.dropViews.get(id);
      f.t += dt;
      if (!d || !v) { if (f.t > 1.2) this.flights.delete(id); continue; }
      const T = 0.56, u = Math.max(0, f.t / T);
      v.visible = f.t > 0;
      if (v.children[1]) v.children[1].visible = u >= 1;
      if (u < 1) { const h = f.y + (d.y - f.y) * u + f.up * 4 * u * (1 - u); v.position.set(f.x + (d.x - f.x) * u, h, f.z + (d.z - f.z) * u); v.scale.setScalar(Math.min(1, 0.35 + u * 1.4)); v.rotation.x = (1 - u) * 7; continue; }
      if (f.up < 9) { f.up = 9; this.heard('land', d.x, d.y, d.z); for (let k = 0; k < 4; k++) this.motes.add(d.x, d.y + 0.06, d.z, { v: [(Math.random() - 0.5) * 1.8, 0.4, (Math.random() - 0.5) * 1.8], life: 0.4, size: 0.05, grow: 0.2, color: 0xc9ab7e, a: 0.4 }); }
      const b = (u - 1) / 0.45;
      v.rotation.x = 0; v.scale.setScalar(1);
      v.position.set(d.x, d.y + (b < 1 ? 0.22 * 4 * b * (1 - b) : 0), d.z);
      if (b >= 1) this.flights.delete(id);
    }
  }
  private marks(dt: number, time: number): void {
    for (const [id, s] of this.shakes) {
      s.t += dt;
      const a = Math.exp(-s.t * 9) * Math.sin(s.t * 46) * 0.035, done = s.t > 0.55, o = this.game.world.solids.get(id);
      const y = o?.y0 ?? 0, x = o ? (o.x0 + o.x1) / 2 : 0, z = o ? (o.z0 + o.z1) / 2 : 0;
      M.makeTranslation(x, y, z).multiply(N.makeRotationAxis(P.set(s.x, 0, s.z).normalize(), done ? 0 : a)).multiply(N.makeTranslation(-x, -y, -z));
      for (const { c, m } of s.list) c.m.multiplyMatrices(M, m);
      if (done) { for (const { c, m } of s.list) c.m.copy(m); this.shakes.delete(id); }
      this.scatter.touch();
    }
    const v = this.seamView;
    if (!v.seam) return;
    v.t += dt;
    if (time > v.seam.until || !this.game.world.solids.has(v.seam.id)) return this.seam(null);
    const pop = 1 - Math.exp(-v.t * 16) * Math.cos(v.t * 22), left = Math.min(1, (v.seam.until - time) / 1.5);
    v.g.scale.setScalar(pop * (0.95 + 0.07 * Math.sin(v.t * 7)));
    v.g.rotateZ(dt * 0.5);
    v.shards.forEach((q, i) => { const o = 0.018 + 0.016 * Math.sin(v.t * 5 + i * 1.57); q.position.set(Math.cos((i + 0.5) * Math.PI / 2) * o, Math.sin((i + 0.5) * Math.PI / 2) * o, 0); (q.material as THREE.MeshBasicMaterial).opacity = left; });
  }

  showGear(g: Omit<Gadget, 'id' | 'owner' | 'hp' | 'ready' | 'snap' | 'left'> | null): void { this.gearGhost.show(g); }
  showGhost(plan: ReturnType<Game['world']['plan']>): void {
    this.ghost.flat.visible = !!plan && !plan.rise;
    this.ghost.ramp.visible = !!plan && !!plan.rise;
    if (!plan) return;
    const m = plan.rise ? this.ghost.ramp : this.ghost.flat, side = plan.rise > 2;
    const sx = plan.x1 - plan.x0, sz = plan.z1 - plan.z0;
    m.position.set((plan.x0 + plan.x1) / 2, (plan.y0 + plan.y1) / 2, (plan.z0 + plan.z1) / 2);
    m.rotation.y = TURN[plan.rise]!;
    m.scale.set(side ? sz : sx, plan.y1 - plan.y0, side ? sx : sz);
  }
  puff(x: number, y: number, z: number, color: number, n = 6, speed = 3): void {
    for (let i = 0; i < n; i++) this.motes.add(x, y, z, { v: [(Math.random() - 0.5) * speed, Math.random() * speed, (Math.random() - 0.5) * speed], life: 0.35 + Math.random() * 0.35, size: 0.045, g: 9, color });
    this.motes.add(x, y, z, { v: [0, 0.5, 0], life: 0.55, size: 0.12, grow: 0.5, color, a: 0.4 });
  }
  /** Muzzle flash: a hot core, a wisp of smoke and a blink of light. */
  muzzle(p: THREE.Vector3, dir: [number, number, number], big: number): void {
    for (let i = 0; i < 3; i++) this.motes.add(p.x + dir[0] * i * 0.13, p.y + dir[1] * i * 0.13, p.z + dir[2] * i * 0.13, { life: 0.055, size: (0.20 - i * 0.045) * big, color: i ? 0xff9a3a : 0xfff0c0, glow: 6 });
    this.motes.add(p.x, p.y, p.z, { v: [dir[0] * 2, 0.7, dir[2] * 2], life: 0.7, size: 0.06, grow: 0.42 * big, color: 0xb9b0a4, a: 0.24 });
    this.flash.position.copy(p);
    this.flash.intensity = 7 * big;
  }
  tracer(a: THREE.Vector3, b: [number, number, number], w: number): void { this.streaks.add(a, b, w); }
  /** An empty case, spun out of the side of a gun. */
  eject(at: THREE.Vector3, yaw: number, kind: 'casing' | 'shell', floor: number): void { const k = 1.6 + Math.random() * 1.1; this.bits.add(kind, at.x, at.y, at.z, [Math.cos(yaw) * k + Math.sin(yaw) * 0.4, 1.7 + Math.random(), -Math.sin(yaw) * k + Math.cos(yaw) * 0.4], floor, 1.25, 1.9); }
  /** Where a round lands: earth and turf jump, stone and steel spark, timber splinters. */
  strike(at: [number, number, number], from: THREE.Vector3, m: number): void {
    const l = Math.hypot(from.x - at[0], from.y - at[1], from.z - at[2]) || 1, d = [(from.x - at[0]) / l, (from.y - at[1]) / l, (from.z - at[2]) / l] as const, p = (k: number, up: number): [number, number, number] => [d[0] * k + (Math.random() - 0.5) * k, d[1] * k + up * Math.random() + 0.4, d[2] * k + (Math.random() - 0.5) * k];
    const [c1, c2] = ([[0xd8b078, 0x7a5a34], [0xc9bda6, 0xa85a45], [0xffc060, 0xffa040], [0x6b4f34, 0x4f6a30]] as const)[m] ?? [0xd9b98a, 0xd9b98a];
    for (let i = 0; i < 7; i++) this.motes.add(...at, m === 2 || (m === 1 && i < 2) ? { v: p(3.4, 3), life: 0.16 + Math.random() * 0.2, size: 0.018, g: 9, color: 0xffb04a, glow: 7 } : { v: p(2.2, 2.6), life: 0.35 + Math.random() * 0.3, size: 0.02 + Math.random() * 0.025, g: 11, color: i % 2 ? c1 : c2 });
    this.motes.add(...at, { v: [d[0] * 0.8, 0.5, d[2] * 0.8], life: 0.6, size: 0.07, grow: m === 3 ? 0.6 : 0.42, color: [0xcdb189, 0xb7a596, 0xa8a29a, 0x9c8463][m] ?? 0xcdb189, a: 0.36 });
  }
  /** A person moves, and the ground answers: dust from a slide, a landing, or a boost of air. */
  scuff(x: number, y: number, z: number, n: number, k: number, color = 0xb59a74): void { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283; if (y < -0.25) this.motes.add(x, 0.04, z, { v: [Math.cos(a) * k * 1.2, 1.5 + Math.random() * 2, Math.sin(a) * k * 1.2], life: 0.45, size: 0.06, grow: 0.12, g: 9, color: 0xe6f0f0, a: 0.6 }); else this.motes.add(x + Math.cos(a) * 0.2, y + 0.06, z + Math.sin(a) * 0.2, { v: [Math.cos(a) * k, 0.35 + Math.random() * 0.5, Math.sin(a) * k], life: 0.5 + Math.random() * 0.4, size: 0.07, grow: 0.45, color, a: 0.28 }); } }
  /** A rush of air upwards, for pads and springs. */
  gust(x: number, y: number, z: number): void { for (let i = 0; i < 26; i++) { const a = Math.random() * 6.283, r = Math.random() * 0.9; this.motes.add(x + Math.cos(a) * r, y + 0.2, z + Math.sin(a) * r, { v: [Math.cos(a) * (1.2 + Math.random() * 3), 5 + Math.random() * 15, Math.sin(a) * (1.2 + Math.random() * 3)], life: 0.5 + Math.random() * 0.5, size: 0.08, grow: 0.7, g: 6, color: 0xf2f6f4, a: 0.3 }); } }
  /** The Squall takes the fallen: a little whirl of dust and they are gone. */
  whirl(x: number, y: number, z: number): void { for (let i = 0; i < 30; i++) { const a = i * 0.7, r = 0.15 + i * 0.016; this.motes.add(x + Math.cos(a) * r, y + 0.1 + i * 0.05, z + Math.sin(a) * r, { v: [-Math.sin(a) * 2.6, 1.4, Math.cos(a) * 2.6], life: 0.7 + Math.random() * 0.5, size: 0.05, grow: 0.22, g: -1, color: i % 4 ? 0xd9c3a0 : 0xffd98a, a: 0.45, ...(i % 4 ? {} : { glow: 2.5 }) }); } }
  boom(at: [number, number, number], r: number): void {
    const [x, y, z] = at;
    for (let i = 0; i < 16; i++) { const a = Math.random() * 6.28, e = Math.random(), k = r * 1.5; this.motes.add(x, y + 0.2, z, { v: [Math.cos(a) * k * e, k * (0.3 + Math.random() * 0.6), Math.sin(a) * k * e], life: 0.22 + Math.random() * 0.22, size: 0.4, grow: r * 0.45, color: i % 3 ? 0xff7a22 : 0xffd98a, glow: 9 }); }
    for (let i = 0; i < 22; i++) { const a = Math.random() * 6.28, k = r * 1.2 * Math.random(); this.motes.add(x, y + 0.3, z, { v: [Math.cos(a) * k, 1 + Math.random() * 3, Math.sin(a) * k], life: 1.1 + Math.random() * 0.9, size: 0.5, grow: r * 0.55, g: -0.5, color: i % 2 ? 0x3a322c : 0x6b5a4a, a: 0.6 }); }
    this.puff(x, y, z, 0x6b4a35, 24, 11);
    this.flash.position.set(x, y + 1, z);
    this.flash.intensity = 260;
  }

  /** The rooms about the eye, and whether a point is in one of them (doorways count). */
  private rooms: Lamp[] = [];
  indoors(x: number, y: number, z: number): boolean { return this.rooms.some((l) => x > l.x0 - 0.2 && x < l.x1 + 0.2 && z > l.z0 - 0.2 && z < l.z1 + 0.2 && y > l.y0 && y < l.y1); }
  /** The rooms nearest the eye have their lamps lit. A lamp goes out with the building it hangs in. */
  private lamplight(at: THREE.Vector3): void {
    const { lamps } = this.game.world.island, best: Array<[number, number]> = []; this.rooms.length = 0;
    for (let i = 0; i < lamps.length; i++) {
      const l = lamps[i]!, dx = Math.max(l.x0 - at.x, 0, at.x - l.x1), dz = Math.max(l.z0 - at.z, 0, at.z - l.z1);
      if (dx > 40 || dz > 40) continue; if (dx < 9 && dz < 9) this.rooms.push(l); if (!this.game.world.solids.has(l.on)) continue;
      const dy = Math.max(l.y0 - at.y, 0, at.y - l.y1), d = dx * dx + dz * dz + dy * dy * 3 + Math.hypot(l.x - at.x, l.y - at.y, l.z - at.z) * 0.01;
      if (best.length === LAMPS && d >= best[LAMPS - 1]![0]) continue;
      let k = best.length; while (k > 0 && best[k - 1]![0] > d) k--;
      best.splice(k, 0, [d, i]); best.length = Math.min(best.length, LAMPS);
    }
    for (let k = 0; k < LAMPS; k++) {
      const l = best[k] ? lamps[best[k]![1]]! : null;
      if (!l) { U.lampP.value[k]!.w = 0; continue; }
      U.lampP.value[k]!.set(l.x, l.y, l.z, l.k); U.lampA.value[k]!.set(l.x0, l.y0, l.z0); U.lampB.value[k]!.set(l.x1, l.y1, l.z1);
    }
  }
  update(dt: number, cam: THREE.Camera, focus: THREE.Vector3, time: number): void {
    const g = this.game, q = g.squall;
    this.eye.copy(cam.position);
    // Shadows cover the ground ahead of you, stepping by whole texels so edges never crawl.
    const mid = U.mid.value.copy(focus).addScaledVector(cam.getWorldDirection(P).setY(0).normalize(), 24), t = 120 / 2048;
    X.crossVectors(UP, SUN).normalize(); Y.crossVectors(SUN, X);
    const a = mid.dot(X), b = mid.dot(Y);
    this.sun.target.position.copy(mid).addScaledVector(X, Math.round(a / t) * t - a).addScaledVector(Y, Math.round(b / t) * t - b);
    this.sun.position.copy(this.sun.target.position).addScaledVector(SUN, 200);
    U.time.value = time;
    U.foot.value.copy(focus);
    this.flash.intensity *= Math.exp(-dt * 26);
    for (const m of this.grass) m.visible = cam.position.y - ground(cam.position.x, cam.position.z) < 45;
    this.scatter.scale = 1;
    const view = 74 / (cam as THREE.PerspectiveCamera).fov;
    this.land.update(cam.position, view);
    for (const b of this.quarters) { const near = !b.far || (Math.hypot(b.x - cam.position.x, b.z - cam.position.z) - b.r) / view < 300; b.near.group.visible = near; if (b.far) b.far.group.visible = !near; }
    this.scatter.update(cam as THREE.PerspectiveCamera);
    this.motes.update(dt);
    this.rises(dt);
    this.movers.begin(cam as THREE.PerspectiveCamera);
    this.fleet.draw(dt, cam.position, time);
    this.gear.draw(dt, cam.position, time);
    this.movers.end();
    this.streaks.update(dt, cam.position);
    this.bits.update(dt);
    this.timber.update(dt);
    this.trails.update(dt);
    this.strongboxes(dt);
    this.hinges(dt);
    this.fly(dt);
    this.marks(dt, time);
    this.life.update(dt, cam as THREE.PerspectiveCamera, time, this.renderer.domElement.height);
    const f = g.ferryAt(time);
    this.ferry.visible = f.k < 1;
    this.ferry.position.set(f.x, FERRY.height + 3 + Math.sin(time * 0.8) * 0.7, f.z);
    this.ferry.rotation.set(0, Math.atan2(g.ferry.dx, g.ferry.dz), Math.sin(time * 0.6) * 0.03);
    for (const w of this.ferry.children) if (w.name === 'wheel') w.rotation.x += dt * 3;
    this.wall.position.set(q.x, 130, q.z);
    this.wall.scale.set(Math.max(0.01, q.r), 1, Math.max(0.01, q.r));
    this.wall.material.uniforms.t!.value = time;
    this.wall.material.uniforms.r!.value = q.r;
    this.wall.material.uniforms.near0!.value = Math.max(0, Math.min(1, (1240 - q.r) / 200));
    const inDust = Math.hypot(cam.position.x - q.x, cam.position.z - q.z) > q.r;
    const k = 1 - Math.exp(-dt * 3);
    this.fog.near += ((inDust ? 0.034 : CLEAR) - this.fog.near) * k;
    this.fog.far += ((inDust ? 0.004 : 0.0045) - this.fog.far) * k;
    this.fog.color.lerp(inDust ? C.setRGB(0.42, 0.19, 0.075) : C.setRGB(0.46, 0.56, 0.64), k);
    if (this.look % 6 === 0) this.lamplight(cam.position);
    if (--this.look <= 0) {
      this.look = 12;
      const away = (x: number, z: number) => Math.max(Math.abs(x - cam.position.x), Math.abs(z - cam.position.z));
      for (const [id, v] of this.dropViews) if (away(v.position.x, v.position.z) > 92) { v.removeFromParent(); this.dropViews.delete(id); }
      let n = 0;
      for (const d of this.drops.values()) if (!this.dropViews.has(d.id) && away(d.x, d.z) < 80) { this.showDrop(d); if (++n > 40) { this.look = 1; break; } }
    }
    for (const d of this.dropViews.values()) if (d.children[0]) d.children[0].rotation.y = time * 1.1 + d.position.x;
    while (this.bombs.length < g.bombs.length) { const m = kitMesh('mag_kettle'); m.scale.setScalar(1.5); this.scene.add(m); this.bombs.push(m); }
    this.bombs.forEach((m, i) => { const b = g.bombs[i]; m.visible = !!b; if (!b) return; m.position.set(b.x, b.y, b.z); m.lookAt(b.x + b.vx, b.y + b.vy, b.z + b.vz); m.rotateZ(time * 14); if (dt > 0) this.motes.add(b.x - b.vx * 0.02, b.y - b.vy * 0.02, b.z - b.vz * 0.02, { v: [(Math.random() - 0.5) * 0.6, 0.4, (Math.random() - 0.5) * 0.6], life: 0.7, size: 0.09, grow: 0.42, color: 0x9a8f84, a: 0.42 }); });
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const e = this.fx[i]!;
      e.t += dt;
      const u = e.t / e.life;
      if (u >= 1) { e.o.removeFromParent(); this.fx.splice(i, 1); continue; }
      if (e.grow) { e.o.scale.setScalar(e.grow * Math.sqrt(u)); ((e.o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - u); }
    }
  }
  render(cam: THREE.PerspectiveCamera, time: number): void { studio(this.renderer).post.render(this.scene, cam, time); }
}
/** The warm light in an open strongbox, and the fan of rays over it. */
const GLOW = new THREE.PlaneGeometry(0.98, 0.54).rotateX(-Math.PI / 2), GLOWS = new THREE.MeshBasicMaterial({ color: 0xffb03a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
const RAYLIGHT = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const RAYS = (() => {
  const g = new THREE.BufferGeometry(), pos: number[] = [], col: number[] = [];
  for (let i = 0; i < 9; i++) { const a = i * 2.4, lean = 0.18 + (i % 3) * 0.20, w = 0.09 + (i % 4) * 0.03, h = 1.5 + (i % 3) * 0.45, c = Math.cos(a), s = Math.sin(a), tx = c * lean * h, tz = s * lean * h; pos.push(-s * 0.03, 0, c * 0.03, s * 0.03, 0, -c * 0.03, tx - s * w, h, tz + c * w, s * 0.03, 0, -c * 0.03, tx + s * w, h, tz - c * w, tx - s * w, h, tz + c * w); for (const k of [1, 1, 0, 1, 0, 0]) col.push(2.6 * k, 1.5 * k, 0.5 * k); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
})();
/** The seam: a diamond split four ways by a crooked crack, with ticks at its corners. */
function seamMark(): { g: THREE.Group; shards: THREE.Mesh[]; seam: Seam | null; t: number } {
  const g = new THREE.Group(), R = 0.19, shards: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2, b = a + Math.PI / 2, m = (a + b) / 2, at = (q: number, r: number): [number, number] => [Math.cos(q) * r, Math.sin(q) * r], p = [at(a + 0.10, R * 0.16), at(a + 0.05, R * 0.55), at(a + 0.13, R * 0.98), at(m, R * 0.74), at(b - 0.04, R * 1.02), at(b - 0.16, R * 0.5), at(b - 0.05, R * 0.2)], sh = new THREE.Shape(p.map(([x, y]) => new THREE.Vector2(x, y)));
    const o = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffa62e).multiplyScalar(i % 2 ? 1.75 : 1.2), transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.052, 0.012), o.material); tick.position.set(Math.cos(a) * R * 1.42, Math.sin(a) * R * 1.42, 0); tick.rotation.z = a;
    o.renderOrder = tick.renderOrder = 6;
    o.add(tick); g.add(o); shards.push(o);
  }
  g.visible = false;
  return { g, shards, seam: null, t: 0 };
}
const X = new THREE.Vector3(), Y = new THREE.Vector3();
const RING = new THREE.RingGeometry(0.42, 0.55, 28).rotateX(-Math.PI / 2);
export const matName = (m: number) => MATS[m]!.name;
