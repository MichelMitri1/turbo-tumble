import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { POSES, type HandPose } from '../../fps/render/arms';
import { kit } from './library';
import { kitMaterial } from './surface';

type V3 = readonly [number, number, number];
/** Where the hands, the sights and the moving parts of each gun are: right, up, back from the web of the right hand (muzzle to −z), metres. */
export interface Rig {
  muzzle: V3;
  /** The line of the sights: how high, and how far the web of the hand sits in front of the eye. */
  sight: number; eye: number;
  /** The left hand: what it touches, the way its fingers run and its palm faces, and its shape. */
  fore: { at: V3; f: V3; p: V3; pose: HandPose };
  /** The middle of the magazine in its place, and the way it comes out. */
  mag?: { at: V3; out: V3 };
  /** The bolt or slide: where it rests and how far it travels back. `each`: it moves with every shot. */
  bolt?: { at: V3; back: number; each: boolean };
  pump?: { at: V3; back: number };
  /** Where an empty case comes out. */
  port: V3;
}
const UNDER: { f: V3; p: V3; pose: HandPose } = { f: [0.62, 0.10, -0.78], p: [-0.12, 1, 0.10], pose: POSES.under }, POST: { f: V3; p: V3; pose: HandPose } = { f: [0.62, -0.12, -0.78], p: [0.72, 0.1, 0.62], pose: POSES.vgrip };
export const RIGS: Record<string, Rig> = {
  drover: { muzzle: [0, 0.040, -0.672], sight: 0.097, eye: 0.23, fore: { at: [0, 0.006, -0.35], ...UNDER }, mag: { at: [0, -0.075, -0.142], out: [0, -1, 0.06] }, bolt: { at: [0.021, 0.049, -0.155], back: 0.070, each: true }, port: [0.026, 0.050, -0.12] },
  magpie: { muzzle: [0, 0.036, -0.412], sight: 0.081, eye: 0.25, fore: { at: [0, -0.030, -0.243], ...POST }, mag: { at: [0, -0.080, -0.103], out: [0, -1, 0] }, bolt: { at: [0.0185, 0.042, -0.165], back: 0.055, each: true }, port: [0.022, 0.045, -0.09] },
  gatepost: { muzzle: [0, 0.050, -0.690], sight: 0.079, eye: 0.23, fore: { at: [0, -0.009, -0.330], ...UNDER }, pump: { at: [0, 0.016, -0.330], back: 0.085 }, port: [0.028, 0.046, -0.09] },
  latch: { muzzle: [0, 0.034, -0.182], sight: 0.057, eye: 0.46, fore: { at: [-0.010, -0.058, 0.022], f: [0.42, -0.42, -0.80], p: [0.86, 0.14, 0.50], pose: POSES.support }, mag: { at: [0, -0.052, 0.046], out: [0, -0.95, 0.30] }, bolt: { at: [0, 0.046, 0.004], back: 0.030, each: true }, port: [0.012, 0.055, -0.02] },
  heron: { muzzle: [0, 0.040, -0.915], sight: 0.098, eye: 0.13, fore: { at: [0, 0.006, -0.36], ...UNDER }, bolt: { at: [0.012, 0.050, -0.045], back: 0.075, each: false }, port: [0.022, 0.050, -0.11] },
  kettle: { muzzle: [0, 0.075, -0.608], sight: 0.150, eye: 0.02, fore: { at: [0, -0.045, -0.315], ...POST }, mag: { at: [0, 0.075, -0.515], out: [0, 0.05, -1] }, port: [0, 0.075, 0.33] },
};
export const length = (id: string) => RIGS[id]!.muzzle[2] * -1;
const TURN = new THREE.Matrix4().makeRotationY(Math.PI);
let stuff: THREE.Material | null = null;
const steel = () => (stuff ??= kitMaterial(true)), made = new Map<string, THREE.BufferGeometry>();
/** A part, muzzle to −z. Magazines are centred on themselves. */
function part(name: string, at?: V3, l = 0): THREE.BufferGeometry {
  const k = `${name}${l}`, was = made.get(k);
  if (was) return was;
  const list = kit.get(name)!, g = (list[l] ?? list[0]!).clone().applyMatrix4(TURN);
  if (at) { g.computeBoundingBox(); const c = g.boundingBox!.getCenter(new THREE.Vector3()); g.translate(-c.x, -c.y, -c.z); }
  g.computeBoundingSphere();
  made.set(k, g);
  return g;
}
/** Magazines that were modelled in their wells: read off where that is. */
export function fitGuns(): void { for (const id of ['drover', 'magpie', 'latch']) { const g = kit.get(`mag_${id}`)![0]!.clone().applyMatrix4(TURN); g.computeBoundingBox(); const c = g.boundingBox!.getCenter(new THREE.Vector3()); RIGS[id]!.mag!.at = [c.x, c.y, c.z]; } }
const mesh = (g: THREE.BufferGeometry) => { const m = new THREE.Mesh(g, steel()); m.castShadow = true; return m; };
/** The whole gun in one piece, for the ground, the far distance and the screen. */
export function wholeGun(id: string, l = 0): THREE.Mesh {
  const k = `whole-${id}-${l}`, r = RIGS[id]!;
  let g = made.get(k);
  if (!g) {
    const bits = [part(`gun_${id}`, undefined, l).clone()], put = (n: string, at: V3, own = false) => bits.push(part(n, own ? at : undefined).clone().translate(at[0], at[1], at[2]));
    if (r.mag) put(`mag_${id}`, r.mag.at, true);
    if (r.bolt) put(`bolt_${id}`, r.bolt.at);
    if (r.pump) put(`pump_${id}`, r.pump.at);
    made.set(k, (g = mergeGeometries(bits.map((b) => (b.index ? b.toNonIndexed() : b)))!));
    g.computeBoundingSphere();
  }
  return mesh(g);
}
export const magazine = (id: string) => mesh(part(`mag_${id}`, [0, 0, 0]));

/** A gun in someone's hands, its action working. */
export class Arm {
  readonly root = new THREE.Group();
  readonly rig: Rig;
  private readonly body: THREE.Mesh;
  private readonly far: THREE.Mesh;
  private readonly bits = new THREE.Group();
  private mag: THREE.Mesh | null = null; private bolt: THREE.Mesh | null = null; private pump: THREE.Mesh | null = null;
  constructor(readonly id: string) {
    const r = (this.rig = RIGS[id]!);
    this.body = mesh(part(`gun_${id}`)); this.far = wholeGun(id, 1); this.far.visible = false;
    if (r.mag) { this.mag = magazine(id); this.bits.add(this.mag); }
    if (r.bolt) { this.bolt = mesh(part(`bolt_${id}`)); this.bits.add(this.bolt); }
    if (r.pump) { this.pump = mesh(part(`pump_${id}`)); this.bits.add(this.pump); }
    this.bits.add(this.body);
    this.root.add(this.bits, this.far);
    this.work(0, 0, 0, true);
  }
  detail(near: boolean): void { this.bits.visible = near; this.far.visible = !near; }
  /** `bolt` and `pump` 0 home … 1 right back; `mag` how far out of its well (m); `has` whether it is there at all. */
  work(bolt: number, pump: number, mag: number, has: boolean): void {
    const r = this.rig;
    if (this.bolt) this.bolt.position.set(r.bolt!.at[0], r.bolt!.at[1], r.bolt!.at[2] + r.bolt!.back * bolt);
    if (this.pump) this.pump.position.set(r.pump!.at[0], r.pump!.at[1], r.pump!.at[2] + r.pump!.back * pump);
    if (this.mag) { const m = r.mag!; this.mag.visible = has; this.mag.position.set(m.at[0] + m.out[0] * mag, m.at[1] + m.out[1] * mag, m.at[2] + m.out[2] * mag); }
  }
}
