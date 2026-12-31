import * as THREE from 'three';
import { bodies, kit, LIBRARY_STEPS, loadLibrary } from './library';
import { kitMaterial, NOISE, U } from './surface';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ArmRig, GRIP, POSES, type HandTarget } from '../../fps/render/arms';
import { GUNS } from '../sim/config';
import { Gait, MANNERS } from './gait';
import { Arm, fitGuns, magazine, RIGS, wholeGun } from './guns';
import { BIT, type Drop, type Loot, type Player } from '../sim/game';
import type { Ride } from '../sim/rides';

/** Windfall's cast: three bodies sculpted for the game, each outfit its own cloth, skin, hair and pattern. */
export interface Skin { name: string; body: 0 | 1 | 2; a: string; b: string; skin: string; hair: string; pat: 0 | 1 | 2 | 3 | 4; trim?: string }
export const SKINS: Skin[] = [
  { name: 'Deckhand', body: 0, a: '#b8432c', b: '#e6d3ac', skin: '#c98f6b', hair: '#2a1a12', pat: 1 },
  { name: 'Tidewarden', body: 2, a: '#1f6b73', b: '#e0a03a', skin: '#8a5a3c', hair: '#15100d', pat: 3 },
  { name: 'Marigold', body: 1, a: '#e39a2c', b: '#6d3142', skin: '#b87a55', hair: '#3a1f14', pat: 0 },
  { name: 'Kitewright', body: 0, a: '#b9692f', b: '#25525a', skin: '#d6a27e', hair: '#3b2417', pat: 0 },
  { name: 'Inkcap', body: 2, a: '#2f2a4c', b: '#a893b4', skin: '#d9ab8c', hair: '#1b1722', pat: 0 },
  { name: 'Ferryman', body: 0, a: '#1f3a45', b: '#c9a878', skin: '#6e452d', hair: '#120d0b', pat: 0 },
  { name: 'Copperline', body: 2, a: '#a8481f', b: '#33302e', skin: '#c08a66', hair: '#241812', pat: 4 },
  { name: 'Thistle', body: 1, a: '#76407c', b: '#5d8a4b', skin: '#e0b293', hair: '#8e2f4a', pat: 2 },
  { name: 'Brine', body: 1, a: '#3fa9bd', b: '#ead9b4', skin: '#5b3826', hair: '#0f0c0b', pat: 1 },
  { name: 'Haymaker', body: 0, a: '#96382a', b: '#cfa55a', skin: '#dba984', hair: '#b98240', pat: 2 },
  { name: 'Auditor', body: 0, a: '#4c5b3c', b: '#d5c9b0', skin: '#a56d49', hair: '#4b4440', pat: 0 },
  { name: 'Emberjack', body: 2, a: '#d9662a', b: '#26201f', skin: '#9a6242', hair: '#1a1210', pat: 3 },
  { name: 'Fogcutter', body: 1, a: '#7f989b', b: '#b8432c', skin: '#c48c69', hair: '#d8c7a4', pat: 4 },
  { name: 'Rookwing', body: 2, a: '#23262d', b: '#8f2f36', skin: '#caa083', hair: '#101010', pat: 0 },
  { name: 'Lantern', body: 1, a: '#c23b3b', b: '#ecc25a', skin: '#a8704c', hair: '#1d1310', pat: 3 },
  { name: 'Saltpan', body: 0, a: '#dcd0b6', b: '#3b6f78', skin: '#7d4f34', hair: '#1c1310', pat: 4 },
  { name: 'Mosswick', body: 2, a: '#4f6a35', b: '#c8a35a', skin: '#b98563', hair: '#2d1e14', pat: 2 },
  { name: 'Pennant', body: 1, a: '#24507c', b: '#e6d9bd', skin: '#dfae8e', hair: '#6d2f1c', pat: 1 },
];
export const skinOf = (n: number) => SKINS[((n % SKINS.length) + SKINS.length) % SKINS.length]!;

export const loadPeople = (progress: (f: number) => void): Promise<void> => { let n = 0; return loadLibrary(() => progress(++n / LIBRARY_STEPS)).then(fitGuns); };

const LOOT = ['timber', 'bricks', 'pipes'];
const carried = () => (held ??= kitMaterial(true));
let held: THREE.Material | null = null;
const piece = (k: string) => { const m = new THREE.Mesh(kit.get(k)![0]!, carried()); m.castShadow = true; return m; };

export function lootModel(l: Loot): THREE.Object3D {
  const g = new THREE.Group();
  const o = l.k === 'gun' ? wholeGun(l.id) : l.k === 'kit' ? new THREE.Group() : piece(l.k === 'cure' ? l.id : l.k === 'ammo' ? 'ammo' : LOOT[l.id]!);
  if (l.k === 'kit') { for (const n of GEAR[l.id]) o.add(piece(n)); o.scale.setScalar(0.36); }
  o.position.y = l.k === 'gun' ? 0.5 : l.k === 'cure' ? 0.4 : l.k === 'kit' ? 0.22 : 0.14;
  if (l.k === 'cure') o.scale.setScalar(1.7);
  g.add(o);
  return g;
}
export const dropModel = (d: Drop) => lootModel(d.loot);

const ZONES = 14, OUTFIT = ['skin', 'hair', 'main', 'second', 'leather', 'boot', 'metal', 'fleece', 'white', 'iris', 'dark', 'glass', 'web', 'lip'] as const;
function palette(k: Skin): THREE.Color[] {
  const c = (h: string) => new THREE.Color(h), b = c(k.b), mix = (x: string, t: number) => c(x).lerp(b, t);
  const by: Record<(typeof OUTFIT)[number], THREE.Color> = { skin: c(k.skin), hair: c(k.hair), main: c(k.a), second: b, leather: mix('#6b4329', 0.12), boot: mix('#3a2619', 0.1), metal: c(k.trim ?? '#d08a4e'), fleece: mix('#e6d8bd', 0.08), white: c('#e9e6de'), iris: c(['#3f7a6d', '#5a4327', '#4a6f94'][k.name.length % 3]!), dark: c('#0b0908'), glass: c('#0d4a50'), web: mix('#8a7650', 0.15), lip: c(k.skin).lerp(c('#8a2f2a'), 0.42) };
  return OUTFIT.map((z) => by[z]);
}
const ROUGH = [0.52, 0.5, 0.86, 0.88, 0.55, 0.5, 0.32, 0.95, 0.12, 0.1, 0.3, 0.06, 0.8, 0.38];
/** One draw per person: a baked normal and wear map, and a palette looked up by which part of the outfit a face belongs to. */
function outfit(skin: Skin): THREE.MeshStandardMaterial {
  const t = bodies[skin.body]!, pal = { value: palette(skin) }, pat = { value: skin.pat }, wear = { value: t.m }, m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, shadowSide: THREE.FrontSide, normalMap: t.n, normalScale: new THREE.Vector2(1.15, 1.15) });
  m.customProgramCacheKey = () => 'wf-outfit';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { pal, pat, wear, rough: { value: ROUGH }, ...U });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
#ifndef USE_UV1
attribute vec2 uv1;
#endif
flat varying float vZ; varying vec2 vM; varying vec3 vR;`).replace('#include <begin_vertex>', `#include <begin_vertex>
vZ = uv1.x * 16.0; vM = uv; vR = position;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
flat varying float vZ; varying vec2 vM; varying vec3 vR; uniform vec3 pal[${ZONES}]; uniform float rough[${ZONES}]; uniform float pat; uniform sampler2D wear; vec3 wm; int zi;
${NOISE}`)
      .replace('#include <map_fragment>', `zi = clamp(int(vZ), 0, ${ZONES - 1}); wm = texture2D(wear, vM).rgb; if (wm.r + wm.b < 0.03) wm = vec3(0.62, 0.0, 1.0); vec3 col = pal[zi];
  if (zi == 2 && pat > 0.5) { float k = pat < 1.5 ? step(0.62, fract(vR.y * 8.5)) : pat < 2.5 ? step(0.5, fract(vR.y * 11.0)) * 0.5 + step(0.5, fract(vR.x * 11.0)) * 0.5 : pat < 3.5 ? smoothstep(0.42, 0.10, vR.y + (vn(vR.xz * 14.0) - 0.5) * 0.08) : step(0.8, fract((vR.x + vR.y) * 3.2)); col = mix(col, pal[3], k * 0.86); }
  bool cloth = zi == 2 || zi == 3 || zi == 7 || zi == 12, hide = zi == 4 || zi == 5; float soil = vn(vR.xy * 7.0 + vR.z * 5.0);
  if (cloth || hide) { col *= 0.80 + 0.34 * soil; col = mix(col, col * 1.5 + 0.03, wm.g * (hide ? 0.75 : 0.35)); }
  if (zi == 6) col = mix(col * mix(0.55, 1.0, soil), vec3(1.0, 0.86, 0.66), wm.g * 0.6);
  if (zi == 1) col *= 0.75 + 0.6 * vn(vM * 190.0);
  if (zi == 0) col = mix(col, col * vec3(1.12, 0.80, 0.72), smoothstep(0.35, 0.8, soil) * 0.35);
  col *= mix(0.42, 1.0, wm.b) ; diffuseColor.rgb = col;`)
      // Folds that were pressed flat in the sculpt have no baked bump: treat them as smooth cloth.
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', 'if (dot(mapN, mapN) > 2.4) mapN = vec3(0.0, 0.0, 1.0); mapN.xy *= normalScale;'))
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough[zi] - wm.g * 0.12, 0.05, 1.0);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = zi == 6 ? 0.9 : 0.0;')
      .replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse *= wm.r; reflectedLight.indirectSpecular *= wm.r * wm.r;
  if (zi == 0 || zi == 13) { float wrap = 0.0;
#if NUM_DIR_LIGHTS > 0
 wrap = clamp(dot(normal, directionalLights[0].direction) * 0.5 + 0.5, 0.0, 1.0); reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * vec3(0.30, 0.09, 0.05) * wrap * wrap * 0.22;
#endif
 }
  { float rim = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0); reflectedLight.indirectDiffuse += diffuseColor.rgb * rim * (cloth ? 0.75 : 0.3) * wm.r; }`);
  };
  return m;
}
const KITES = new Map<string, THREE.Material>();
const kiteCloth = (k: Skin) => { let m = KITES.get(k.name); if (!m) KITES.set(k.name, (m = kitMaterial(true, k.a, k.b))); return m; };

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), inv = new THREE.Matrix4(), v = new THREE.Vector3(), v2 = new THREE.Vector3();
const lerp = (a: number, b: number, t: number) => a + (b - a) * t, clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n));
export interface Look { x: number; y: number; z: number; yaw: number; pitch: number }
type Support = (x: number, z: number, feet: number) => number;
const POLE = { R: new THREE.Vector3(-0.8, -1, -0.25), L: new THREE.Vector3(0.6, -1, -0.1) };

/** One person: the gait moves hips, spine and legs; the arms are solved onto whatever they hold, or swing free. */
export class Actor {
  readonly root = new THREE.Group();
  readonly muzzle = new THREE.Vector3();
  /** Where empty cases fly out. */
  readonly port = new THREE.Vector3();
  readonly gait: Gait;
  /** At ease on the dock: the hook rests on the shoulder. */
  rest = false;
  /** What a hand is seen to do, so the match can put a sound or an empty case to it. */
  onHand: ((what: 'magout' | 'magin' | 'rack' | 'pump' | 'draw') => void) | null = null;
  /** The kite and whoever hangs from it swing about one point; inside that, somersaults turn about the hips. */
  private readonly rig = new THREE.Group();
  private readonly spin = new THREE.Group();
  private readonly tilt = new THREE.Group();
  private readonly held = new THREE.Group();
  private readonly off = new THREE.Group();
  private readonly kite: THREE.Mesh;
  private lods: THREE.Object3D[] = [];
  private cloth: THREE.MeshStandardMaterial;
  private bones: Record<string, THREE.Bone> = {};
  private arms: ArmRig;
  private holding = '';
  private wanted = '';
  /** 0…1 through putting one thing away and bringing out the next. */
  private draw = 1;
  private offhand = '';
  private arm: Arm | null = null;
  private swing = 1;
  private kick = 0;
  private hot = 0;
  private low = 0;
  private using = 0;
  private ads = 0;
  private out = 0;
  /** Seconds since the last shot, and into this reload. */
  private since = 9;
  private load = 0;
  private stage = 0;
  /** Seconds since they put a hand to a strongbox. */
  private box = 9;
  private gest: { k: 'take' | 'push' | 'toss' | 'place'; t: number } = { k: 'take', t: 9 };
  private skip = 0;
  private outT = 0;
  private mode: Player['mode'] = 'ground';
  /** The kite's spread and its spring, the swing under it (roll and nod), and turns of a somersault or roll still to go. */
  private open = 0; private openV = 0;
  private roll = 0; private rollV = 0; private nod = 0; private nodV = 0;
  private turn = { t: 1, for: 1, dir: 1, low: false };
  private flingAt = 0;
  private wasFloor = true; private fallV = 0;
  private wheel = 0;
  /** Which way whoever they are helping lies, and how far they have turned to them. */
  toward: number | null = null;
  private tow = 0; private towAt = 0;
  private R: HandTarget = { at: new THREE.Vector3(), fingers: new THREE.Vector3(), palm: new THREE.Vector3(), grip: GRIP.web };
  private L: HandTarget = { at: new THREE.Vector3(), fingers: new THREE.Vector3(), palm: new THREE.Vector3(), grip: GRIP.palm };
  private poles = { R: new THREE.Vector3(), L: new THREE.Vector3() };

  constructor(readonly skin: Skin) {
    const body = cloneSkinned(bodies[skin.body]!.gltf.scene);
    this.cloth = outfit(skin);
    body.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones[o.name] = o as THREE.Bone;
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh) return;
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      m.material = this.cloth;
      this.lods[Number(m.name.slice(3))] = m;
    });
    this.detail(0);
    this.tilt.add(body, this.held, this.off);
    this.spin.add(this.tilt);
    this.rig.add(this.spin);
    this.root.add(this.rig);
    this.root.updateMatrixWorld(true);
    this.arms = new ArmRig(this.tilt, this.bones);
    this.gait = new Gait(this.tilt, this.bones, MANNERS[skin.body]!);
    this.kite = new THREE.Mesh(kit.get('kite')![0]!, kiteCloth(skin));
    this.kite.castShadow = true;
    this.kite.visible = false;
    this.rig.add(this.kite);
  }
  /** Full sculpt up close, lighter versions further off. */
  detail(d: number): void { const n = d < 9 ? 0 : d < 38 ? 1 : 2; this.lods.forEach((m, i) => (m.visible = i === n)); this.arm?.detail(d < 24); }
  /** Down the scope you see the field, not the back of your own head. */
  hide(on: boolean): void { this.rig.visible = !on; }
  /** This body as it stands right now, frozen into a plain mesh. */
  freeze(): THREE.BufferGeometry {
    this.root.updateMatrixWorld(true);
    const m = this.lods[2] as THREE.SkinnedMesh, src = m.geometry, n = src.getAttribute('position').count, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), z = src.getAttribute('uv1'), v3 = new THREE.Vector3(), g = new THREE.BufferGeometry();
    m.skeleton.update();
    for (let i = 0; i < n; i++) {
      m.getVertexPosition(i, v3).applyMatrix4(m.matrixWorld).toArray(pos, i * 3);
      const k = Math.floor(z.getX(i) * 16);
      col.set(k === 2 ? [1, 1, 1] : k === 0 || k === 13 ? [0.9, 0.62, 0.5] : k === 7 ? [1.2, 1.1, 1] : k === 3 ? [0.42, 0.45, 0.5] : [0.2, 0.17, 0.15], i * 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(src.index!.clone()); g.computeVertexNormals();
    return g;
  }
  /** Where the two ends of the wing are, and how much they are cutting the air; 0 when there is nothing to show. In a steep dive it is the hands. */
  tips(a: THREE.Vector3, b: THREE.Vector3): number {
    if (this.mode === 'kite' && this.open > 0.8) { a.set(2.7, 0, -1.1).applyMatrix4(this.kite.matrixWorld); b.set(-2.7, 0, -1.1).applyMatrix4(this.kite.matrixWorld); return 0.30 + Math.min(0.7, Math.abs(this.roll) * 1.9); }
    if (this.mode === 'dive') { a.setFromMatrixPosition(this.bones.WristL!.matrixWorld); b.setFromMatrixPosition(this.bones.WristR!.matrixWorld); return 0.45; }
    return 0;
  }
  /** How far the wing is banked, for the camera to lean with it. */
  get bank(): number { return this.roll; }
  fired(): void { this.kick = 1; this.hot = 1.4; this.since = 0; this.stage = 0; }
  swung(): void { this.swing = 0; }
  opening(): void { this.box = 0; }
  gesture(k: 'take' | 'push' | 'toss' | 'place'): void { this.gest = { k, t: 0 }; }
  /** Thrown into the air: over once, then open out. */
  flung(): void { this.turn = { t: 0, for: 0.85, dir: 1, low: false }; }
  /** Struck: the chest gives, away from wherever it came. */
  struck(dx: number, dz: number, k: number): void { const l = Math.hypot(dx, dz) || 1, j = this.gait.jolt, r = this.root.rotation.y, c = Math.cos(r), s = Math.sin(r), x = (dx / l) * c - (dz / l) * s, z = (dx / l) * s + (dz / l) * c; j.vx += z * 5.5 * k; j.vz -= x * 5.5 * k; }
  private take(what: string): void {
    this.holding = what;
    this.held.clear();
    const g = RIGS[what];
    this.held.scale.setScalar(1);
    this.arm = g ? new Arm(what) : null;
    if (this.arm) this.held.add(this.arm.root);
    else if (what.startsWith('gear')) { for (const n of GEAR[Number(what[4])]!) { const m = piece(n); m.scale.setScalar(0.24); m.position.y = -0.05; this.held.add(m); } }
    else if (what) { this.held.add(piece(what)); }
    this.arms.pose('R', what === 'hook' || what === 'mallet' || !g ? POSES.fist : POSES.pistol);
    this.arms.pose('L', g ? g.fore.pose : what && what !== 'hook' ? POSES.under : POSES.fist);
  }
  /** One thing goes down to the hip and the next comes up from it. */
  private hold(what: string, dt: number, quick: boolean): number {
    if (what !== this.wanted) { this.wanted = what; if (quick || !this.holding || !what) { this.take(what); this.draw = what ? 0.5 : 1; } else this.draw = Math.min(this.draw, 0); if (what) this.onHand?.('draw'); }
    if (this.draw < 1) { this.draw = Math.min(1, this.draw + dt / 0.30); if (this.draw >= 0.42 && this.holding !== what) this.take(what); }
    return Math.sin(Math.PI * clamp(this.draw));
  }
  private second(what: string): void {
    if (what === this.offhand) return;
    this.offhand = what;
    this.off.clear();
    if (what) { const m = RIGS[what] ? magazine(what) : piece(what === 'round' ? 'shell' : what); if (what === 'round') m.scale.setScalar(1.5); this.off.add(m); }
  }
  /** Shoulder joint in the figure's own space. */
  private shoulder(s: 'L' | 'R', out: THREE.Vector3): THREE.Vector3 { return out.setFromMatrixPosition(this.bones[`UpperArm${s}`]!.matrixWorld).applyMatrix4(inv); }
  /** An arm with nothing better to do: hangs, swings with the stride, pumps at a run, spreads for balance in the air. */
  private free(s: 'L' | 'R', T: HandTarget, run: number, air: number): void {
    const g = this.gait, sg = s === 'L' ? 1 : -1, f = g.armSwing * -sg * g.key.arm * g.manner.arms * g.moving, c = g.crouch * (1 - g.moving), up = Math.max(0, f), bk = Math.max(0, -f);
    const bent = clamp(run + c * 0.8), x = sg * (lerp(0.085, 0.07, bent) * g.manner.stance - bent * 0.12 * up + bk * 0.05), y = lerp(-0.49, -0.29, bent) + bent * 0.20 * up - bent * 0.02 * bk + 0.045 * f * f * (1 - bent), z = lerp(0.045, 0.13, bent) + f * lerp(0.26, 0.29, bent) + c * 0.10;
    v.set(x, y, z).lerp(v2.set(sg * 0.40, 0.02 + 0.16 * clamp(-g.air * 1.5 + 0.6), 0.06), air * 0.8).applyQuaternion(g.chest);
    this.shoulder(s, T.at).add(v);
    T.fingers.set(-sg * (0.10 + 0.25 * bent), lerp(-1, 0.30 + 0.55 * f, bent), lerp(0.22, 0.85, bent)).lerp(v2.set(sg * 0.9, 0.2, 0.3), air * 0.7).applyQuaternion(g.chest);
    T.palm.set(-sg, -0.1, 0.12).lerp(v2.set(0, -1, 0.2), air * 0.7).applyQuaternion(g.chest);
    this.poles[s].set(sg * lerp(0.55, 0.42, bent), -0.5, -1).applyQuaternion(g.chest);
  }
  /** Point an arm somewhere measured from its shoulder, `k` of the way. */
  private reach(s: 'L' | 'R', k: number, x: number, y: number, z: number, f: readonly [number, number, number], p: readonly [number, number, number]): void {
    if (k <= 0) return;
    const T = this[s];
    this.shoulder(s, v).add(v2.set(x, y, z)); T.at.lerp(v, k); T.fingers.lerp(v2.set(...f), k).normalize(); T.palm.lerp(v2.set(...p), k).normalize(); this.poles[s].lerp(POLE[s], k);
  }

  /** `tool`: 0 nothing, 1–4 building, 5–8 a contraption in both hands. `car`: what they are riding in. */
  update(p: Player, at: Look, dt: number, tool: number, support?: Support, far = 0, car: Ride | null = null): void {
    const sat = p.mode === 'ride' && !!car, driver = sat && p.seat === 0, lookOff = sat ? Math.atan2(Math.sin(at.yaw - car.yaw), Math.cos(at.yaw - car.yaw)) : 0;
    const it = p.slot && !tool && !p.down && !(p.helps >= 0) ? p.items[p.slot - 1] : null, gun = it?.k === 'gun' && !driver;
    // Passengers turn in their seats to shoot; a driver only turns their head.
    const helping = p.helps >= 0, felled = !!p.down && p.mode === 'ground';
    if (this.toward !== null) this.towAt = this.toward;
    this.tow += ((this.toward !== null ? 1 : 0) - this.tow) * (1 - Math.exp(-dt * 9));
    const face = !sat ? at.yaw + Math.atan2(Math.sin(this.towAt - at.yaw), Math.cos(this.towAt - at.yaw)) * this.tow : car.yaw + (driver ? 0 : gun ? lookOff : clamp(lookOff, -0.9, 0.9));
    this.root.position.set(at.x, at.y, at.z);
    this.root.rotation.set(sat ? -car.pitch * Math.cos(face - car.yaw) : 0, face + Math.PI, sat ? car.roll : 0, 'YXZ');
    // People in the distance are posed less often; nobody can see the difference.
    this.skip += dt;
    if (far > 45 && this.skip < (far > 95 ? 0.066 : 0.033) && p.mode !== 'out') return;
    dt = Math.min(0.1, this.skip); this.skip = 0;
    const air = p.mode === 'dive' || p.mode === 'kite', g = this.gait, h1 = Math.min(dt, 0.033);
    const s = Math.sin(face), c = Math.cos(face), fwd = sat ? 0 : -s * p.vx - c * p.vz, right = sat ? 0 : c * p.vx - s * p.vz, speed = Math.hypot(fwd, right), ease = (r: number) => 1 - Math.exp(-dt * r);
    const sprint = !!(p.input.bits & BIT.sprint) && fwd > 4.8, sliding = p.mode === 'ground' && p.slide > 0;
    this.kick *= Math.exp(-dt * 13);
    this.hot = Math.max(0, this.hot - dt);
    this.swing = Math.min(1, this.swing + dt * 2.1);
    this.box += dt; this.since += dt; this.gest.t += dt;
    this.load = p.reload > 0 ? this.load + dt : 0;
    // ---- off the ferry, over a springboard, or down from a kite at speed: once round
    if (p.mode !== this.mode) {
      if (p.mode === 'dive' && this.mode === 'ferry') this.turn = { t: 0, for: 1.0, dir: 1, low: false };
      if (this.mode === 'kite' && p.mode === 'ground' && p.onFloor) { if (speed > 6.5 && !gun) this.turn = { t: 0, for: 0.62, dir: 1, low: true }; else this.flingAt = 0.42; this.rollV = 0; }
      if (p.mode === 'kite') { this.openV = 5; this.nodV -= 4.5; }
      this.mode = p.mode;
    }
    if (p.mode === 'ground' && p.onFloor && !this.wasFloor && this.fallV < -12.5 && speed > 5 && !gun && !tool) this.turn = { t: 0, for: 0.55, dir: 1, low: true };
    this.wasFloor = p.onFloor; this.fallV = p.vy; this.flingAt = Math.max(0, this.flingAt - dt);
    const tn = this.turn; tn.t = Math.min(1, tn.t + dt / tn.for);
    if (tn.low && (this.hot > 0 || p.input.bits & BIT.aim)) tn.t = 1;
    const tuck = tn.t < 1 ? Math.min(1, Math.min(tn.t * 7, (1 - tn.t) * 5)) : 0, u = tn.t, over = tn.t < 1 ? u * u * (3 - 2 * u) * Math.PI * 2 * tn.dir : 0;
    const hip = tn.low ? 0.44 : 0.86;
    this.spin.rotation.x = over; this.spin.position.set(0, hip - hip * Math.cos(over) + (tn.low ? 0.25 * (1 - Math.cos(over)) : 0), -hip * Math.sin(over));
    const stoop = (this.box < 0.42 || (this.gest.k !== 'push' && this.gest.t < 0.26) || this.flingAt > 0) && p.mode === 'ground';
    // The gun comes down between fights: square when aiming or firing, eased on the move, across the chest at a sprint.
    const sights = gun && !!(p.input.bits & BIT.aim), aimed = gun && (sights || this.hot > 0 || p.reload > 0);
    this.low += ((!gun || aimed ? 0 : sprint ? 1 : speed > 0.6 ? 0.34 : sat ? 0.7 : 0.16) - this.low) * ease(aimed ? 22 : 7);
    this.out += ((!gun || sights && !p.reload ? 0 : p.reload > 0 ? 1 : 1 - this.low) - this.out) * ease(p.reload > 0 ? 9 : 12);
    this.ads += ((sights && !p.reload ? 1 : 0) - this.ads) * ease(18);
    // A swing of the hook: wind up over the shoulder, whip through, recover.
    const t = this.swing, e = t >= 1 ? 0 : t < 0.26 ? Math.sin((t / 0.26) * Math.PI * 0.5) : t < 0.46 ? Math.cos(((t - 0.26) / 0.20) * Math.PI) : -1 + ((t - 0.46) / 0.54) ** 2 * (3 - 2 * ((t - 0.46) / 0.54));
    const rot = face + Math.PI, cs = Math.cos(rot), sn = Math.sin(rot), steer = air ? clamp(p.input.mx * 0.75 + right / 34, -1, 1) : 0, steep = p.mode === 'dive' ? clamp((-p.vy - 25) / 11) : 0;
    g.update({ fwd, side: right, vy: p.vy, floor: p.onFloor || sat, crouch: (p.crouch && !sat && !sliding && !felled) || stoop, low: felled ? (p.aid > 3.6 ? 0.5 : 1) : 0, mode: p.mode === 'dive' ? 'dive' : p.mode === 'kite' ? 'kite' : p.mode === 'out' ? 'out' : sat ? 'ride' : 'ground', yaw: sat ? at.yaw : face, pitch: air ? 0 : clamp(at.pitch, -1, 1) * (1 - this.low * 0.5), aiming: gun ? 1 - this.low : it ? 0.4 : 0, show: this.out, swing: tool && tool < 5 ? e * 0.35 : e, sprint, steer, steep, tuck, slide: sliding ? 1 : 0, knees: sat ? -(face - car.yaw) : 0, emote: p.emote, et: p.emote ? this.et(dt) : (this.emoteT = 0),
      floorAt: support && far < 24 && !sat && !air ? (x, z) => support(at.x + x * cs + z * sn, at.z - x * sn + z * cs, at.y) - at.y : null }, dt);
    // ---- the air: belly-down in the dive, hanging under the kite; everything swings a little too far and comes back
    const want = p.mode === 'dive' ? lerp(1.12, 1.95, steep) : p.mode === 'kite' ? 0.20 : 0;
    this.tilt.rotation.x += (want - this.tilt.rotation.x) * ease(p.mode === 'dive' ? 3.6 : 6);
    this.tilt.position.y = 0.6 * clamp((this.tilt.rotation.x - 0.25) / 0.6) * (1 + 0.45 * steep);
    const lean = p.mode === 'kite' ? steer * 0.46 : p.mode === 'dive' ? steer * 0.52 : 0, dip = p.mode === 'kite' ? clamp(p.input.mz) * 0.20 - (p.input.mz < 0 ? 0.24 : 0) + clamp((-6.5 - p.vy) / 20) * 0.2 : 0;
    this.rollV += ((lean - this.roll) * (air ? 26 : 60) - this.rollV * (air ? 5.2 : 14)) * h1; this.roll += this.rollV * h1;
    this.nodV += ((dip - this.nod) * (air ? 24 : 60) - this.nodV * (air ? 4.4 : 14)) * h1; this.nod = clamp(this.nod + this.nodV * h1, -0.8, 0.8);
    const kiting = p.mode === 'kite', PV = kiting ? 2.35 : 0.9;
    this.rig.rotation.set(this.nod, 0, this.roll, 'ZXY');
    // Hang from the pivot rather than the feet.
    this.rig.position.set(0, -PV, 0).applyEuler(this.rig.rotation); this.rig.position.y += PV;
    // The body lags behind the wing, and its weight goes over to the side it wants.
    this.tilt.rotation.z = kiting ? this.rollV * 0.10 - this.roll * 0.35 : 0; this.tilt.position.x = kiting ? -steer * 0.16 : 0;
    // ---- the kite snaps open over the shoulders, and folds away behind them
    this.openV += (((kiting ? 1 : 0) - this.open) * (kiting ? 130 : 210) - this.openV * (kiting ? 13 : 26)) * h1; this.open = clamp(this.open + this.openV * h1, 0, 1.25);
    this.kite.visible = this.open > 0.04 && p.mode !== 'dive';
    if (this.kite.visible) {
      const o = this.open, now = performance.now() * 0.001, fl = Math.sin(now * 23 + this.gait.phase * 9) * 0.010 + Math.sin(now * 9.1) * 0.016;
      this.kite.scale.set(Math.max(0.05, o * o * (3 - 2 * Math.min(1, o))), Math.max(0.2, o) + fl * 1.5, 0.45 + 0.55 * o);
      this.kite.position.set(0, lerp(1.35, 2.70, Math.min(1, o)), lerp(-0.34, 0.02, o));
      this.kite.rotation.set(lerp(-1.45, -0.20, Math.min(1.1, o)) + fl * 0.8 + this.nod * 0.25, -steer * 0.16, fl * 0.6 + this.rollV * 0.03);
    }
    this.held.visible = !air && !felled && !helping && p.mode !== 'out' && !driver && !(p.emote && p.emote !== 4);
    const dipped = this.hold(air || driver || felled || helping ? '' : gun || it ? it!.id : tool ? (tool > 4 ? `gear${tool - 5}` : 'mallet') : 'hook', dt, far > 60 || this.mode !== 'ground');
    this.root.updateMatrixWorld(true);
    inv.copy(this.tilt.matrixWorld).invert();
    const R = this.R, L = this.L, h = this.held, sh = this.shoulder('R', SH), run = clamp((speed - 2.1) / 2.2) * g.moving * (sliding ? 0 : 1);
    this.poles.R.copy(POLE.R); this.poles.L.copy(POLE.L);
    let off = '';
    if (p.mode === 'out') {
      // Arms fly up as the knees go, then lie where they fall.
      this.outT += dt;
      const k = clamp((this.outT - 0.2) / 0.6);
      for (const [T, sg, side] of [[R, -1, 'R'], [L, 1, 'L']] as const) {
        this.shoulder(side, T.at).add(v.set(sg * lerp(0.26, 0.42, k), lerp(-0.18, 0.0, k) + 0.20 * Math.sin(Math.PI * k), lerp(0.24, side === 'R' ? 0.20 : -0.12, k)));
        T.at.y = Math.max(0.07, T.at.y);
        T.fingers.set(sg * 0.8, 0.05, lerp(0.8, side === 'R' ? 0.5 : -0.5, k)); T.palm.set(0, lerp(-1, 1, k), 0.2);
        this.poles[side].set(sg, 0.1, 0.6);
      }
    } else if (kiting) {
      // Hands on the bar, wherever the wing has got to; one lets go and hauls when the turn is hard.
      this.rig.updateMatrixWorld(true);
      for (const [T, sx, side] of [[R, -1, 'R'], [L, 1, 'L']] as const) {
        const near = clamp(-steer * sx);
        T.at.set(sx * 0.27, -0.71, 0).applyMatrix4(this.kite.matrixWorld).applyMatrix4(inv);
        T.fingers.set(sx * 0.1, 1, 0.1); T.palm.set(0, 0, 1);
        this.poles[side].set(sx * (0.9 + near * 0.4), -0.4, 0.2 - near * 0.5);
      }
    } else if (air) {
      // Arms out like a skydiver, one dipping into the turn; swept back along the sides when the dive steepens.
      const w = performance.now() * 0.001;
      for (const [T, sx, side] of [[R, -1, 'R'], [L, 1, 'L']] as const) {
        const near = clamp(-steer * sx), away = clamp(steer * sx), fl = Math.sin(w * 13 + sx) * 0.018 + Math.sin(w * 7.3 + sx * 2) * 0.02;
        T.at.set(sx * lerp(0.62 + away * 0.08 - near * 0.16, 0.34, steep), lerp(1.66 + fl - near * 0.26 + away * 0.10, 0.92 + fl * 0.4, steep), lerp(0.02 + near * 0.10 - away * 0.08, -0.16, steep));
        T.fingers.set(sx * lerp(0.7, 0.25, steep), lerp(0.65, -0.95, steep), lerp(0, -0.2, steep)); T.palm.set(sx * -0.2 * steep, lerp(-0.3, 0, steep), 1);
        this.poles[side].set(sx * 0.9, lerp(-0.7, 0.3, steep), -0.35);
      }
    } else if (driver) {
      // Both hands on the wheel, crossing over as it turns.
      this.wheel += (car.steer * 2.6 - this.wheel) * ease(14);
      const W = WHEEL[car.kind]!;
      for (const [T, sx, side] of [[R, -1, 'R'], [L, 1, 'L']] as const) {
        const a = clamp(-this.wheel, -1.25, 1.25) + (sx > 0 ? 0.35 : Math.PI - 0.35), rx = Math.cos(a) * 0.185, ry = Math.sin(a) * 0.185;
        T.at.set(rx, W[1] + ry * W[3], W[2] + ry * W[4]);
        T.fingers.set(-Math.sin(a) * 0.3, 0.55, 0.8).normalize(); T.palm.set(-sx * 0.75, -0.35, 0.45); this.poles[side].set(sx * 0.7, -1, -0.2);
      }
    } else if (felled || g.low > 0.6) {
      // Hands and knees: one hand after the other, or one pressed to the ribs when there is nowhere to go.
      const on = g.moving, deep = clamp((g.low - 0.5) * 2);
      for (const [T, sg, side] of [[R, -1, 'R'], [L, 1, 'L']] as const) {
        const w = Math.PI * 2 * g.phase + (side === 'L' ? Math.PI : 0), rib = side === 'L' ? (1 - on) : 0;
        T.at.set(sg * 0.19, 0.055 + Math.max(0, Math.cos(w)) * 0.06 * on, 0.40 + Math.sin(w) * 0.16 * on); T.fingers.set(-sg * 0.15, -0.1, 1); T.palm.set(0, -1, -0.05);
        this.shoulder(side, v).add(v2.set(-sg * 0.10, -0.24, 0.10));
        T.at.lerp(v, Math.max(rib, 1 - deep)); T.fingers.lerp(v2.set(-sg, 0.05, 0.25), Math.max(rib, 1 - deep)).normalize(); T.palm.lerp(v2.set(-sg * 0.2, 0.75, -0.5), Math.max(rib, 1 - deep)).normalize();
        this.poles[side].set(sg * 0.7, 0.35, -0.7);
      }
    } else if (helping) {
      // Both hands under their arm, giving a heave now and then.
      const w = performance.now() * 0.001, pull = Math.max(0, Math.sin(w * 3.4)) ** 2, up = clamp((this.lift - 3.4) / 1.2);
      for (const [T, sg, side] of [[R, -1, 'R'], [L, 1, 'L']] as const) {
        T.at.set(sg * 0.13, 0.44 + pull * 0.07 + up * 0.22 + (side === 'L' ? 0.05 : 0), 0.56 - pull * 0.04); T.fingers.set(-sg * 0.35, side === 'L' ? 0.1 : -0.35, 0.9); T.palm.set(-sg * 0.7, side === 'L' ? -0.6 : 0.6, 0);
        this.poles[side].set(sg * 0.8, -0.7, -0.4);
      }
    } else if (p.emote) this.perform(p.emote, run);
    else if (gun) off = this.gunplay(p, it!.id, at, sh, dipped, driver);
    else if (it) {
      // Bring it up to the mouth, or hold it at the chest between uses.
      this.using += ((p.using > 0 ? 1 : 0) - this.using) * ease(9);
      const up = this.using, wrap = it.id === 'wrap' || it.id === 'satchel', w = wrap ? Math.sin(p.using * 8) : 0;
      h.quaternion.setFromAxisAngle(X, up * (wrap ? 0.2 : -1.1 + Math.sin(p.using * 7) * 0.12));
      h.position.set(0.05 - 0.02 * up, -0.31 + (wrap ? 0.06 : 0.36) * up - dipped * 0.30, 0.34 - up * 0.10 - dipped * 0.12).applyQuaternion(g.chest).add(v.set(0, sh.y, sh.z)).add(v2.set(0, Math.abs(g.armSwing) * 0.02 * g.moving, 0));
      h.position.x -= 0.10;
      R.at.copy(h.position); R.fingers.set(0.5, 0.2, 0.85); R.palm.set(0.85, 0, -0.5);
      // Bandages go round and round the forearm; bottles are steadied with the other hand.
      L.at.copy(h.position).add(v.set(0.06 + (wrap ? Math.cos(p.using * 8) * 0.07 * up : 0), -0.05 + w * 0.07 * up, wrap ? 0.03 * up : 0)); L.fingers.set(-0.5, 0.2, 0.85); L.palm.set(-0.85, 0, -0.5);
    } else if (tool > 4) {
      // A contraption, carried flat in front in both hands.
      h.quaternion.copy(g.chest).multiply(q.setFromAxisAngle(X, -0.28));
      h.position.set(0, -0.36 - dipped * 0.25 + Math.abs(g.armSwing) * 0.02 * g.moving, 0.42 - dipped * 0.1).applyQuaternion(g.chest).add(v.set(0, sh.y, sh.z));
      for (const [T, sx] of [[R, -1], [L, 1]] as const) { T.at.set(sx * 0.21, -0.04, -0.02).applyQuaternion(h.quaternion).add(h.position); T.fingers.set(-sx * 0.25, 0.1, 0.96); T.palm.set(-sx * 0.35, 0.93, 0.1); }
    } else if (tool) {
      // The plan open in one hand, a mallet in the other; every piece gets a tap.
      off = 'blueprint';
      this.free('R', R, run, g.air ? 0.55 : 0);
      const tap = t < 1 ? Math.sin(Math.min(1, t * 1.9) * Math.PI) : 0, sway = g.armSwing * 0.03 * g.moving;
      L.at.set(-0.10, -0.33 + Math.abs(sway) - dipped * 0.3, 0.40 + sway - dipped * 0.15).applyQuaternion(g.chest).add(this.shoulder('L', v)); L.fingers.set(-0.75, 0.12, 0.65).applyQuaternion(g.chest); L.palm.set(-0.1, 1, 0.1).applyQuaternion(g.chest);
      this.reach('R', 1 - run * 0.55 * (1 - tap), -0.02, -0.30 + tap * 0.42 * (t < 0.26 ? 1 : 0.35), 0.30 + tap * 0.12, [0.3, 0.25, 0.9], [0.95, 0, -0.3]);
      h.position.copy(R.at); h.quaternion.copy(g.chest).multiply(q.setFromAxisAngle(X, 0.55 - tap * (t < 0.26 ? 0.9 : -0.9)));
    } else {
      // The hook: carried in the right hand as that arm swings, brought up over the shoulder to strike.
      const lift = this.rest ? 1 : t >= 1 ? 0 : Math.min(1, t * 9, (1 - t) * 4);
      this.free('R', R, run, g.air ? 0.55 : 0); this.free('L', L, run, g.air ? 1 : 0);
      h.quaternion.copy(g.chest).multiply(q.setFromAxisAngle(X, lerp(1.95, 0.75 - 0.35 * g.armSwing, clamp(run + g.crouch))));
      if (lift > 0) {
        v.set(sh.x + (e < 0 ? -e * 0.34 : -e * 0.10), sh.y - 0.10 + (e > 0 ? e * 0.26 : e * 0.34), sh.z + 0.36 - Math.max(0, e) * 0.40 + Math.min(0, e) * -0.02);
        q.setFromAxisAngle(X, 0.85 - e * 1.45).multiply(q2.setFromAxisAngle(Z, e < 0 ? e * 0.7 : e * 0.25));
        if (this.rest) { v.set(sh.x - 0.12, sh.y - 0.27, sh.z + 0.2); q.setFromAxisAngle(X, -0.75); }
        R.at.lerp(v, lift); h.quaternion.slerp(q, lift);
        R.fingers.lerp(v2.set(0.35, 0.1, 0.93), lift); R.palm.lerp(v2.set(0.9, 0, -0.35), lift); this.poles.R.lerp(POLE.R, lift);
        if (this.rest) { L.at.set(0.32, 0.98, 0.1); L.fingers.set(-0.45, -0.55, 0.7); L.palm.set(-0.8, 0.1, -0.5); this.poles.L.copy(POLE.L); }
        else { this.shoulder('L', v).add(v2.set(-0.02 + Math.max(0, e) * 0.02, -0.26, 0.26 + e * 0.16)); L.at.lerp(v, lift); L.fingers.lerp(v2.set(-0.2, 0.2, 0.95), lift); }
      }
      R.at.y -= dipped * 0.10;
      h.position.copy(R.at);
    }
    if (sliding) {
      // The back hand trails along the ground.
      const k = g.crouch < 2 ? 1 : 0; this.reach('L', gun ? 0 : k * 0.9, 0.30, -0.42, -0.26, [0.4, -0.7, -0.5], [0, -1, 0]);
    }
    if (tuck > 0 && p.mode !== 'out') for (const side of ['R', 'L'] as const) { const sg = side === 'L' ? 1 : -1; if (side === 'R' && gun) continue; this.reach(side, tuck, -sg * 0.02, -0.34, 0.26, [-sg * 0.4, -0.75, 0.4], [-sg * 0.5, -0.2, -0.8]); }
    if (this.box < 1 && !air && p.mode === 'ground') {
      // The free hand goes down to the latch, then throws the lid up and back.
      const b = this.box, k = Math.min(1, b * 7) * clamp((1 - b) * 3.2), lift = clamp((b - 0.38) / 0.16), jig = b < 0.38 ? Math.sin(b * 60) * 0.014 : 0;
      this.reach('L', k, -0.10 + lift * 0.16, lerp(-0.46, 0.20, lift * (2 - lift)) + jig, lerp(0.40, 0.34, lift), [-0.2, lerp(-0.35, 0.8, lift), 0.9], [0, lerp(-1, 0.3, lift), lerp(-0.2, 0.9, lift)]);
    }
    const G = this.gest;
    if (G.t < 0.5 && !air && p.mode === 'ground' && !p.reload) {
      const w = G.t / 0.5, k = Math.min(1, w * 6) * clamp((1 - w) * 3.5), m = Math.sin(clamp(w * 1.25) * Math.PI);
      if (G.k === 'take') this.reach('L', k, -0.10 + 0.10 * w, w < 0.45 ? -0.58 : lerp(-0.58, -0.28, (w - 0.45) / 0.55), w < 0.45 ? 0.38 : lerp(0.38, 0.06, (w - 0.45) / 0.55), [-0.1, -0.7, 0.7], [-0.4, -0.8, -0.3]);
      if (G.k === 'push') this.reach('L', k, -0.12, -0.10, 0.22 + 0.34 * m, [0, 0.95, 0.3], [0, -0.1, 1]);
      if (G.k === 'toss') this.reach('L', k, -0.02, -0.46 + 0.34 * w, -0.10 + 0.66 * w, [0, lerp(-0.8, 0.6, w), 0.7], [0, 0.9, 0.4]);
      if (G.k === 'place') { this.reach('L', k, -0.08, -0.55, 0.40, [-0.2, -0.5, 0.85], [0, -1, 0]); if (!gun) this.reach('R', k, 0.08, -0.55, 0.40, [0.2, -0.5, 0.85], [0, -1, 0]); }
    }
    this.palm(p.emote === 1 || felled || helping);
    this.second(off);
    if (off) { this.off.position.copy(L.at); if (off === 'blueprint') { this.off.position.addScaledVector(v.set(0, 1, 0), 0.035); this.off.quaternion.copy(g.chest).multiply(q.setFromEuler(EU.set(0.42, 0.12, 0))); } else this.off.quaternion.copy(h.quaternion); }
    this.arms.solve('R', R, this.poles.R);
    this.arms.solve('L', L, this.poles.L);
  }
  /** How long the one they are helping has been helped. */
  lift = 0;
  private emoteT = 0;
  private bare = false;
  /** Fingers spread for a wave, and back round whatever they were holding. */
  private palm(open: boolean): void { if (open === this.bare) return; this.bare = open; if (open) { this.arms.pose('R', POSES.open); if (!this.holding) this.arms.pose('L', POSES.open); } else this.take(this.holding); }
  private et(dt: number): number { return (this.emoteT += dt); }
  /** Arms for the four turns: a wave, a jig, a bow and a cheer. */
  private perform(n: number, run: number): void {
    const t = this.emoteT, k = Math.min(1, t * 5), sw = Math.sin(t * 10);
    this.free('R', this.R, run, 0); this.free('L', this.L, run, 0);
    if (n === 1) this.reach('R', k * (Math.sin(t * 0.9) > -0.85 ? 1 : 0.4), -0.20 + sw * 0.13, 0.42, 0.10, [sw * 0.45, 0.95, 0.1], [0, 0, 1]);
    if (n === 2) { const b = Math.sin(t * 2.7 * Math.PI), c = Math.abs(Math.cos(t * 2.7 * Math.PI)); this.reach('R', k, -0.24 + b * 0.10, -0.02 + c * 0.20, 0.22, [0.2, 0.8, 0.5], [0.6, -0.1, -0.5]); this.reach('L', k, 0.24 + b * 0.10, 0.18 - c * 0.20, 0.22, [-0.2, 0.8, 0.5], [-0.6, -0.1, -0.5]); }
    if (n === 3) { const u = t % 3, w = clamp(u * 3) * clamp((2.3 - u) * 3); this.reach('R', w, 0.20, -0.28, 0.26, [0.9, -0.1, 0.2], [0, -0.2, -1]); this.reach('L', w, 0.44, 0.06 + 0.12 * w, -0.16, [0.9, 0.3, -0.2], [0, 1, 0.2]); }
    if (n === 4) { const u = Math.max(0, Math.sin(t * 8.4)); this.reach('R', k, -0.14, 0.44 + u * 0.12, 0.05, [0.1, 1, 0.1], [0.5, 0, 0.8]); this.reach('L', k, 0.14, 0.44 + u * 0.12, 0.05, [-0.1, 1, 0.1], [-0.5, 0, 0.8]); this.held.position.copy(this.R.at); this.held.quaternion.setFromAxisAngle(X, 0.3).multiply(q.setFromAxisAngle(Y, t * 9)); }
  }
  /** Everything two hands do with a gun: carry it, bring it to the eye, ride the kick, work the action, feed it. Returns what the left hand holds. */
  private gunplay(p: Player, id: string, at: Look, sh: THREE.Vector3, dipped: number, _d: boolean): string {
    const g = this.gait, h = this.held, R = this.R, L = this.L, def = GUNS[id]!, pistol = id === 'latch', low = this.low, ads = this.ads, pitch = clamp(at.pitch, -1.2, 1.2), beat = g.armSwing * g.moving * (1 - 0.8 * (1 - low)), big = clamp(def.kick[0] / 0.03, 0.4, 1.6);
    // ---- where it points: along your line of sight, meeting it about where the shot will land
    const u = p.reload > 0 ? clamp(this.load / def.reload) : 0, long = id === 'heron' || id === 'gatepost', bump = (a: number, b: number) => (u > a && u < b ? Math.sin(((u - a) / (b - a)) * Math.PI) : 0);
    const cant = u ? Math.min(1, u * 9, (1 - u) * 9) : 0, ang = pitch * (1 - 0.6 * low) - low * (pistol ? 0.95 : 0.62) + cant * (pistol ? 0.25 : 0.12) - dipped * 1.0, jab = bump(0.60, 0.70);
    q.setFromAxisAngle(X, -ang - this.kick * 0.075 * big - jab * 0.10);
    h.quaternion.copy(q).multiply(q2.setFromAxisAngle(Y, Math.PI + low * (pistol ? 0.25 : 0.95) + beat * 0.10 + (1 - low) * (0.035 - 0.02 * ads) + cant * 0.16)).multiply(q2.setFromAxisAngle(Z, low * 0.25 + beat * 0.06 - cant * (long ? 0.35 : 0.55)));
    const reach = pistol ? 0.45 : 0.27, hx = sh.x + (pistol ? 0.13 : 0.06) + low * 0.05 + beat * 0.035 - this.out * (pistol ? 0.24 : 0.20), hy = sh.y + 0.02 + Math.sin(ang) * reach - low * 0.10 - 0.045 - this.out * (1 - cant) * 0.05 + Math.abs(beat) * 0.018, hz = sh.z + Math.cos(ang) * reach;
    // To the eye: the sights come up level with it, the stock into the shoulder.
    const arm = this.arm, rig = RIGS[id]!;
    HEAD.setFromMatrixPosition(this.bones.Head!.matrixWorld).applyMatrix4(inv);
    v.set(0, -rig.sight, -rig.eye).applyQuaternion(h.quaternion);
    const ex = HEAD.x - (id === 'kettle' ? 0.17 : 0.034) + v.x, ey = HEAD.y + 0.062 + v.y, ez = HEAD.z + 0.10 + v.z;
    h.position.set(lerp(hx, ex, ads), lerp(hy, ey, ads) - dipped * 0.34 + cant * 0.05, lerp(hz, ez, ads) - this.kick * 0.075 * big - low * 0.03 - dipped * 0.10 - cant * 0.03);
    h.updateMatrix();
    R.at.set(0, -0.012, 0.038).applyMatrix4(h.matrix);
    R.fingers.set(-0.16, -0.30, -0.94).applyQuaternion(h.quaternion);
    R.palm.set(-0.97, 0.05, 0.18).applyQuaternion(h.quaternion);
    // The pump, worked after every shot; the long rifle's bolt too, by the hand that fired it.
    const work = this.since > 0.16 && this.since < 0.56 && !u ? Math.sin(((this.since - 0.16) / 0.40) * Math.PI) : 0, pump = id === 'gatepost' ? work : 0, turn = id === 'heron' && !u && this.since > 0.22 && this.since < 0.95 ? (this.since - 0.22) / 0.73 : 0;
    if ((pump || turn) && !this.stage) { this.stage = 1; this.onHand?.('pump'); }
    let slide = rig.bolt?.each ? clamp(1 - Math.abs(this.since - 0.035) / 0.035) : turn ? clamp(Math.min((turn - 0.25) * 6, (0.8 - turn) * 6)) : 0, out = 0, there = id === 'kettle' ? p.items[p.slot - 1]?.k === 'gun' && (p.items[p.slot - 1] as { mag: number }).mag > 0 : true;
    if (turn) { const k = clamp(Math.min(turn * 6, (1 - turn) * 6)); WELL.set(0.050, 0.02, rig.bolt!.at[2] + 0.036 + rig.bolt!.back * slide).applyMatrix4(h.matrix); R.at.lerp(WELL, k); this.poles.R.lerp(v2.set(-1, -0.2, -0.1), k * 0.6); }
    const fore = rig.fore;
    L.at.set(fore.at[0], fore.at[1], fore.at[2] + pump * (rig.pump?.back ?? 0)); L.fingers.set(...fore.f); L.palm.set(...fore.p);
    L.at.applyMatrix4(h.matrix); L.fingers.applyQuaternion(h.quaternion); L.palm.applyQuaternion(h.quaternion);
    this.muzzle.set(...rig.muzzle).applyMatrix4(h.matrix).applyMatrix4(this.tilt.matrixWorld);
    this.port.set(...rig.port).applyMatrix4(h.matrix).applyMatrix4(this.tilt.matrixWorld);
    let off = '';
    if (u) {
      // ---- feeding it: hand to the magazine, down and away to the belt, a fresh one up and home, then the bolt
      const belt = this.shoulder('L', BELT).add(v2.set(-0.06, -0.50, 0.10)), mag = rig.mag, well = WELL.set(...(mag?.at ?? rig.port)), way = mag?.out ?? [0, 0.6, 0.3], down = DOWN.copy(well).add(v2.set(way[0], way[1], way[2]).multiplyScalar(0.20)).applyMatrix4(h.matrix), z = (a: number, b: number) => { const w = clamp((u - a) / (b - a)); return w * w * (3 - 2 * w); };
      const to = (T: THREE.Vector3, k: number) => { L.at.lerp(T, k); L.fingers.lerp(v2.set(-0.55, 0.35, 0.75), Math.min(1, k * 1.4)).normalize(); L.palm.lerp(v2.set(-0.35, 0.9, 0.1), Math.min(1, k * 1.4)).normalize(); };
      well.applyMatrix4(h.matrix);
      if (id === 'gatepost') {
        const n = def.mag, w = clamp((u - 0.08) / 0.84) * n, f = w % 1, up = Math.sin(Math.min(1, f * 1.25) * Math.PI * 0.5), port = WELL.set(0, -0.045, -0.10).applyMatrix4(h.matrix);
        if (u > 0.05 && u < 0.94) { to(belt, 1); L.at.lerp(port, f < 0.8 ? up : 1 - (f - 0.8) * 4); if (f > 0.12 && f < 0.8) off = 'round'; if (Math.floor(w) + 1 > this.stage && f > 0.7) { this.stage = Math.floor(w) + 1; this.onHand?.('magin'); } }
      } else {
        const a = z(0.02, 0.12), b = z(0.16, 0.26), c = z(0.26, 0.40), d = z(0.44, 0.58), e = z(0.58, 0.64), f = z(0.70, 0.78), i = z(0.90, 1);
        to(well, a); if (b) L.at.lerp(down, b); if (c) L.at.lerp(belt, c); if (d) L.at.lerp(down, d); if (e) L.at.lerp(well, e);
        there = (u < 0.16 && id !== 'kettle') || u > 0.64;
        if ((u > 0.16 && u < 0.36 && id !== 'kettle' && id !== 'heron') || (u > 0.44 && u < 0.64)) off = id === 'heron' ? 'round' : id;
        // Bolt or slide: over the top, back hard, let fly. The long rifle's stays open while it is fed.
        const pull = u > 0.78 && u < 0.88 ? Math.sin(((u - 0.78) / 0.10) * Math.PI) : 0;
        slide = id === 'heron' ? clamp(Math.min(u * 9, (0.86 - u) * 9)) : pull;
        if (rig.bolt && f && !i) L.at.lerp(WELL.set(rig.bolt.at[0] - 0.01, rig.bolt.at[1] + 0.02, rig.bolt.at[2] + rig.bolt.back * slide).applyMatrix4(h.matrix), f);
        else if (i || (f && !rig.bolt)) { const k = rig.bolt ? i : f; L.at.lerp(WELL.set(...fore.at).applyMatrix4(h.matrix), k); L.fingers.lerp(v2.set(...fore.f).applyQuaternion(h.quaternion), k); L.palm.lerp(v2.set(...fore.p).applyQuaternion(h.quaternion), k); }
        const st = u > 0.80 ? 3 : u > 0.62 ? 2 : u > 0.17 ? 1 : 0;
        if (st > this.stage) { this.stage = st; this.onHand?.(st === 1 ? 'magout' : st === 2 ? 'magin' : 'rack'); }
      }
    } else if (this.stage && id !== 'gatepost' && id !== 'heron') this.stage = 0;
    arm?.work(slide, pump, out, there);
    // A pistol runs one-handed: the other arm pumps.
    if (pistol && low > 0.6) this.free('L', this.L, clamp(g.moving), g.air ? 0.6 : 0);
    return off;
  }
  dispose(): void {
    this.root.removeFromParent();
    this.cloth.dispose();
    this.root.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
  }
}
const SH = new THREE.Vector3(), HEAD = new THREE.Vector3(), BELT = new THREE.Vector3(), WELL = new THREE.Vector3(), DOWN = new THREE.Vector3(), EU = new THREE.Euler();
/** What each contraption is made of, for carrying it about. */
export const GEAR = [['bramble'], ['gust', 'gustfan'], ['spring', 'springtop'], ['brazier']] as const;
/** Steering wheels, from the driver's feet: across, up, ahead, and how far its plane leans (up, ahead). */
export const WHEEL: Array<[number, number, number, number, number]> = [[0, 0.62, 0.45, 0.86, 0.5], [0, 0.63, 0.24, 0.90, 0.42], [0, 0.56, 0.34, 0.86, 0.5]];

const WHITE = new THREE.Color(1, 1, 1), TA = new THREE.Vector3(), TB = new THREE.Vector3();
/** Everyone in the match: full characters nearby, plain silhouettes far away. */
export class Crowd {
  readonly actors = new Map<number, Actor>();
  private far: THREE.InstancedMesh | null = null;
  private kites!: THREE.InstancedMesh;
  private outT = new Map<number, number>();
  /** Hands at work (a magazine, a bolt, a draw), a wing tip cutting the air, and the last moment of someone who is out. */
  onHand: ((p: number, what: string) => void) | null = null;
  onTip: ((id: string, x: number, y: number, z: number, k: number) => void) | null = null;
  onFade: ((x: number, y: number, z: number) => void) | null = null;
  constructor(private scene: THREE.Scene) {
    this.kites = new THREE.InstancedMesh(kit.get('kite')![0]!, kitMaterial(true), 128);
    this.kites.frustumCulled = false;
    this.kites.setColorAt(0, new THREE.Color(1, 1, 1));
    scene.add(this.kites);
  }
  /** People too far to animate are one instanced figure, caught mid-stride. */
  private distant(p: Player): THREE.InstancedMesh {
    if (this.far) return this.far;
    const a = new Actor(SKINS[3]!);
    for (let i = 0; i < 24; i++) a.update({ ...p, mode: 'ground', onFloor: true, vx: 0, vy: 0, vz: -5, crouch: false, yaw: 0, reload: 0, using: 0 } as Player, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }, 0.05, 0);
    a.root.rotation.y = 0;
    const m = new THREE.InstancedMesh(a.freeze(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), 128);
    a.dispose();
    m.frustumCulled = false;
    this.scene.add(m);
    return (this.far = m);
  }
  update(players: Player[], at: (p: Player) => Look, cam: THREE.Vector3, me: number, dt: number, building: number, support: Support | undefined, rides: Ride[]): void {
    const near = players
      .filter((p) => p.mode !== 'ferry' && (this.outT.get(p.idx) ?? 0) < 4)
      .map((p) => ({ p, d: p.idx === me ? 0 : Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z) }))
      .sort((a, b) => a.d - b.d);
    const keep = new Set<number>();
    let made = 0, n = 0, w = 0;
    const m = new THREE.Matrix4(), c = new THREE.Color();
    for (const { p, d } of near) {
      const was = this.outT.get(p.idx) ?? 0, l = at(p);
      if (p.mode === 'out') { this.outT.set(p.idx, was + dt); if (was < 3.3 && was + dt >= 3.3 && d < 120) this.onFade?.(l.x, l.y, l.z); }
      if (keep.size < 26 && d < 190) {
        let a = this.actors.get(p.idx);
        if (!a && made < 2) { made++; a = new Actor(skinOf(p.skin)); a.onHand = (w) => this.onHand?.(p.idx, w); this.actors.set(p.idx, a); this.scene.add(a.root); }
        if (a) { keep.add(p.idx); const pal = p.helps >= 0 ? players[p.helps] : undefined; a.toward = pal ? Math.atan2(-(pal.x - p.x), -(pal.z - p.z)) : null; a.lift = pal?.aid ?? 0; a.detail(p.idx === me ? 0 : d); a.update(p, l, dt, p.idx === me ? building : p.input.piece === 5 ? 5 + p.input.mat : p.input.piece, support, p.idx === me ? 0 : d, p.mode === 'ride' ? rides[p.ride] ?? null : null);
          if (was > 3.3) a.root.scale.setScalar(Math.max(0.01, 1 - (was - 3.3) / 0.5));
          const tip = this.onTip && d < 140 ? a.tips(TA, TB) : 0;
          if (tip) { this.onTip!(`${p.idx}a`, TA.x, TA.y, TA.z, tip); this.onTip!(`${p.idx}b`, TB.x, TB.y, TB.z, tip); }
          continue;
        }
      }
      if (p.mode === 'out' || n >= 128) continue;
      const far = this.distant(p);
      far.setMatrixAt(n, m.makeRotationFromEuler(EU.set(p.down ? 1.25 : 0, l.yaw + Math.PI, 0, 'YXZ')).setPosition(l.x, l.y + (p.down ? 0.25 : 0), l.z));
      far.setColorAt(n++, c.set(skinOf(p.skin).a));
      if (p.mode === 'kite') { this.kites.setMatrixAt(w, m.setPosition(l.x, l.y + 2.86, l.z)); this.kites.setColorAt(w++, c.lerp(WHITE, 0.25)); }
    }
    if (this.far) { this.far.count = n; this.far.instanceMatrix.needsUpdate = true; if (this.far.instanceColor) this.far.instanceColor.needsUpdate = true; }
    this.kites.count = w;
    this.kites.instanceMatrix.needsUpdate = this.kites.instanceColor!.needsUpdate = true;
    for (const [i, a] of this.actors) if (!keep.has(i)) { a.dispose(); this.actors.delete(i); }
  }
}
