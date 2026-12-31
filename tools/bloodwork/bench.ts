/** Headless bench for the Bloodwork simulation: levels, people and a film recorder, no browser needed. */
import fs from 'node:fs';
import path from 'node:path';
import RAPIER from '@dimforge/rapier3d-compat';
import type { LevelData, PropDef, Shape } from '../../client/src/bloodwork/sim/level';
import { MotionLib, type MotionMeta } from '../../client/src/bloodwork/sim/motion';
import { Body, PARTS, type PersonData } from '../../client/src/bloodwork/sim/body';
import type { Ragdoll } from '../../client/src/bloodwork/sim/ragdoll';

export const ROOT = process.cwd();
const A = path.join(ROOT, 'client/public/assets/bloodwork');
export async function init(): Promise<MotionLib> {
  await RAPIER.init();
  const b = fs.readFileSync(path.join(A, 'motion.bin'));
  return new MotionLib(JSON.parse(fs.readFileSync(path.join(A, 'motion.json'), 'utf8')) as MotionMeta, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
}
export const person = (id: string): Body => new Body(JSON.parse(fs.readFileSync(path.join(A, 'people', `${id}.json`), 'utf8')) as PersonData);

const slab: Shape = { box: [20, 0.5, 20], at: [0, -0.5, 0], s: 'concrete' };
const rotX = (a: number): [number, number, number, number] => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const lv = (id: string, solids: Shape[], props: LevelData['props'] = []): LevelData => ({ id, name: id, solids, props, marks: {} });
export const LEVELS: Record<string, LevelData> = {
  flat: lv('flat', [slab]),
  slope: lv('slope', [slab, { box: [3, 0.1, 5], at: [0, 1.6, 0], q: rotX((18 * Math.PI) / 180), s: 'concrete' }]),
  stairs: lv('stairs', [slab, ...Array.from({ length: 10 }, (_, i): Shape => ({ box: [1.5, 0.085 * (i + 1), 0.145], at: [0, 0.085 * (i + 1), 1.3 - i * 0.29], s: 'concrete' })), { box: [1.5, 0.85, 1.5], at: [0, 0.85, -3.1], s: 'concrete' }]),
  wall: lv('wall', [slab, { box: [3, 1.5, 0.15], at: [0, 1.5, -0.75], s: 'brick' }]),
  props: lv('props', [slab], [{ kind: 'crate', at: [0, 0.31, -0.9], yaw: 0.3 }, { kind: 'crate', at: [0.75, 0.31, -1.1], yaw: 0.1 }]),
};
export const KINDS: Record<string, PropDef> = { crate: { mass: 14, surface: 'wood', shapes: [{ box: [0.3, 0.3, 0.3] }] } };

/** Records body silhouettes for film.py. */
export class Film {
  frames: number[][][] = [];
  constructor(readonly level: LevelData, readonly body: Body) {}
  shoot(...rags: Ragdoll[]): void {
    this.frames.push(rags.map((r) => PARTS.flatMap((_, i) => { const t = r.bodies[i]!.translation(), q = r.bodies[i]!.rotation(); return [t.x, t.y, t.z, q.x, q.y, q.z, q.w].map((x) => Math.round(x * 1e4) / 1e4); })));
  }
  save(file: string, opt: object = {}): void {
    fs.writeFileSync(file, JSON.stringify({ hull: this.body.hull.map((h) => [...h].map((x) => Math.round(x * 1e3) / 1e3)), solids: this.level.solids.filter((s) => s.box), frames: this.frames, ...opt }));
  }
}

import { drape } from '../../client/src/bloodwork/sim/drape';
import { HitSkin, Rig, type SkinData } from '../../client/src/bloodwork/sim/rig';
import type { Shape as PersonShape } from '../../client/src/bloodwork/sim/sim';
/** The LOD 1 skin straight from the shipped GLB (body and head; hair cards are not solid). */
export function skinData(id: string, body: Body): SkinData {
  const b = fs.readFileSync(path.join(A, 'people', `${id}.glb`)), n = b.readUInt32LE(12);
  const g = JSON.parse(b.subarray(20, 20 + n).toString()), bin = b.subarray(28 + n);
  const node = g.nodes.find((x: { name: string }) => x.name === `${id}_lod1`), names: string[] = g.skins[node.skin].joints.map((j: number) => g.nodes[j].name);
  const rig = new Rig(body), map = names.map((x) => rig.index.get(x)!);
  const read = (i: number): number[] => {
    const a = g.accessors[i], v = g.bufferViews[a.bufferView], o = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), k = ({ SCALAR: 1, VEC3: 3, VEC4: 4 } as Record<string, number>)[a.type]! * a.count, out: number[] = [];
    for (let q = 0; q < k; q++) out.push(a.componentType === 5126 ? bin.readFloatLE(o + q * 4) : a.componentType === 5123 ? bin.readUInt16LE(o + q * 2) : a.componentType === 5125 ? bin.readUInt32LE(o + q * 4) : bin.readUInt8(o + q));
    return out;
  };
  const pos: number[] = [], nrm: number[] = [], joint: number[] = [], weight: number[] = [], index: number[] = [];
  for (const p of g.meshes[node.mesh].primitives) {
    if (g.materials[p.material].name === 'opacity') continue;
    const at = pos.length / 3;
    pos.push(...read(p.attributes.POSITION));
    nrm.push(...read(p.attributes.NORMAL));
    joint.push(...read(p.attributes.JOINTS_0).map((j) => map[j]!));
    weight.push(...read(p.attributes.WEIGHTS_0));
    index.push(...read(p.indices).map((i) => i + at));
  }
  const s = { pos: new Float32Array(pos), joint: new Uint16Array(joint), weight: new Float32Array(weight), index: new Uint32Array(index) };
  if (!process.env.RAW) drape(s.pos, nrm, s.joint, s.weight, rig.names, rig.bind);
  return s;
}
export const shape = (id: string): PersonShape => {
  const body = person(id);
  return { body, skin: new HitSkin(skinData(id, body)) };
};
