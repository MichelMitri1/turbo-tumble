// Makes the parked cars: npx tsx tools/crumple-parked.mts
// The lowest version of each car model, wheels on, folded into one mesh with colours in the
// vertices, plus a very rough one for the distance. Written to assets/crumple/world/parked.bin
// (little endian: header length, JSON header, then per level positions, normals, colours, finish, indices).
import { readFileSync, writeFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import * as THREE from 'three';
import { GLASS, SURFACES } from '../client/src/crumple/render/materials';
import { carById } from '../client/src/crumple/sim/specs';

const DIR = new URL('../client/public/assets/crumple/', import.meta.url).pathname;
const CARS = ['meridian', 'kestrel', 'atlas', 'porter', 'ridgeback', 'rs6', 'm4', 'g63', 'raptor', 'gt500', 'taycan', 'supra90'];
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

const chunks: Buffer[] = [];
let at = 0;
const put = (a: Int16Array | Int8Array | Uint8Array | Uint16Array) => {
  const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  const o = at;
  chunks.push(b);
  at += b.length;
  const pad = (4 - (at % 4)) % 4;
  if (pad) chunks.push(Buffer.alloc(pad));
  at += pad;
  return o;
};
const header: { scale: number; cars: { id: string; paints: string[]; lods: { v: number; i: number; pos: number; nor: number; col: number; fin: number; idx: number }[] }[] } = { scale: 4, cars: [] };

for (const id of CARS) {
  const spec = carById(id);
  const doc = await io.readBinary(new Uint8Array(readFileSync(`${DIR}cars/${id}.glb`)));
  const root = doc.getRoot().listNodes().find((n) => n.getName() === 'LOD2')!;
  const pos: number[] = [],
    nor: number[] = [],
    col: number[] = [],
    fin: number[] = [],
    idx: number[] = [];
  const c = new THREE.Color(),
    p = new THREE.Vector3(),
    q = new THREE.Vector3();
  root.traverse((n) => {
    const mesh = n.getMesh();
    if (!mesh) return;
    const wheel = /^Wheel/.test(n.getName());
    const world = new THREE.Matrix4().fromArray(n.getWorldMatrix());
    // One wheel in the file, outer face to the right: four on the car.
    const places = wheel
      ? [1, -1].flatMap((s) => [spec.frontAxle, spec.rearAxle].map((z) => new THREE.Matrix4().makeTranslation((s * spec.track) / 2, spec.wheelR, z).multiply(new THREE.Matrix4().makeRotationY(s < 0 ? Math.PI : 0)).multiply(world)))
      : [world];
    for (const prim of mesh.listPrimitives()) {
      const slot = prim.getMaterial()?.getName() ?? 'trim';
      const P = prim.getAttribute('POSITION')!,
        N = prim.getAttribute('NORMAL')!,
        A = prim.getAttribute('COLOR_0'),
        I = prim.getIndices()!;
      const S = SURFACES[slot] ?? SURFACES.trim!,
        G = GLASS[slot];
      c.set(G ? G.color : S.color);
      for (const m of places) {
        const nm = new THREE.Matrix3().getNormalMatrix(m);
        const base = pos.length / 3;
        for (let i = 0; i < P.getCount(); i++) {
          p.fromArray(P.getElement(i, [])).applyMatrix4(m);
          q.fromArray(N.getElement(i, [])).applyMatrix3(nm).normalize();
          pos.push(p.x, p.y, p.z);
          nor.push(q.x, q.y, q.z);
          const ao = A ? 0.12 + 0.88 * Math.min(1, A.getElement(i, [])[0]!) ** 0.8 : 1;
          const paint = slot === 'paint';
          // Square root keeps dark tones apart in eight bits.
          col.push(paint ? Math.sqrt(ao) : Math.sqrt(c.r * ao), paint ? Math.sqrt(ao) : Math.sqrt(c.g * ao), paint ? Math.sqrt(ao) : Math.sqrt(c.b * ao), paint ? 1 : 0);
          fin.push(G ? 0.06 : paint ? 0.3 : S.rough, G ? 0.35 : paint ? 0.25 : S.metal);
        }
        for (let i = 0; i < I.getCount(); i++) idx.push(base + I.getScalar(i));
      }
    }
  });
  const lods = [];
  const V = new Float32Array(pos);
  for (const share of [1, 0.13]) {
    let ix = Uint32Array.from(idx);
    if (share < 1) ix = MeshoptSimplifier.simplifySloppy(ix, V, 3, null, Math.floor((idx.length * share) / 3) * 3, 0.06)[0];
    const map = new Map<number, number>();
    const out = Uint16Array.from(ix, (k) => {
      let n = map.get(k);
      if (n === undefined) map.set(k, (n = map.size));
      return n;
    });
    const keep = [...map.keys()];
    const s8 = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 127),
      u8 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
    lods.push({
      v: keep.length,
      i: out.length,
      pos: put(Int16Array.from(keep.flatMap((k) => [0, 1, 2].map((a) => Math.round((pos[k * 3 + a]! / header.scale) * 32767)).concat(0)))),
      nor: put(Int8Array.from(keep.flatMap((k) => [0, 1, 2].map((a) => s8(nor[k * 3 + a]!)).concat(0)))),
      col: put(Uint8Array.from(keep.flatMap((k) => [0, 1, 2, 3].map((a) => u8(col[k * 4 + a]!))))),
      fin: put(Uint8Array.from(keep.flatMap((k) => [u8(fin[k * 2]!), u8(fin[k * 2 + 1]!), 0, 0]))),
      idx: put(out),
    });
  }
  header.cars.push({ id, paints: spec.paints, lods });
  console.log(id, lods.map((l) => `${l.i / 3} tris ${l.v} verts`).join(' | '));
}
let head = Buffer.from(JSON.stringify(header));
head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 32)]);
const len = Buffer.alloc(4);
len.writeUInt32LE(head.length);
const all = Buffer.concat([len, head, ...chunks]);
writeFileSync(`${DIR}world/parked.bin`, all);
console.log('parked.bin', (all.length / 1e6).toFixed(2), 'MB');
