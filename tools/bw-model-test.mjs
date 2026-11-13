// Static contract checks for the Blender-refined skins, before starting the game.
import assert from 'node:assert/strict';
import { readGlb, worldMats } from './human/casual-joints.mjs';
import * as THREE from 'three';

const sizes = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const types = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const accessor = (g, id) => {
  const a = g.json.accessors[id], view = g.json.bufferViews[a.bufferView], Type = types[a.componentType];
  const size = sizes[a.type], stride = view.byteStride ?? size * Type.BYTES_PER_ELEMENT;
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out = [];
  for (let i = 0; i < a.count; i++) {
    const bytes = g.bin.subarray(start + i * stride, start + i * stride + size * Type.BYTES_PER_ELEMENT);
    out.push(...new Type(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
  }
  return out;
};
for (const sex of ['male', 'female']) {
  const old = readGlb(`client/public/assets/bloodwork/human-${sex}.glb`);
  const g = readGlb(`client/public/assets/bloodwork/human-${sex}-detailed.glb`);
  const { W: before } = worldMats(old.json), { W: after } = worldMats(g.json);
  for (const [i, node] of old.json.nodes.entries()) {
    if (!old.json.skins[0].joints.includes(i)) continue;
    const ni = g.json.nodes.findIndex((n) => n.name === node.name);
    assert(ni >= 0, `${sex}: lost bone ${node.name}`);
    const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), s0 = new THREE.Vector3(), s1 = new THREE.Vector3();
    before[i].decompose(p0, q0, s0); after[ni].decompose(p1, q1, s1);
    assert(p0.distanceTo(p1) < .0001 && q0.angleTo(q1) < .001 && s0.distanceTo(s1) < .01, `${sex}: altered bind transform ${node.name}`);
  }
  const body = g.json.meshes.find((m) => m.primitives.some((p) => g.json.materials[p.material].name === 'skin'));
  assert.equal(body.extras.landmarkSpace, 'template');
  assert.deepEqual(body.extras.landmarks, old.json.meshes[0].extras.landmarks);
  assert.deepEqual(body.extras.skin, old.json.meshes[0].extras.skin);
  const p = body.primitives[0], a = p.attributes;
  for (const name of ['NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0', '_SCALP', '_TOE']) assert(name in a, `${sex}: lost ${name}`);
  const count = g.json.accessors[a.POSITION].count;
  assert(count > old.json.accessors[old.json.meshes[0].primitives[0].attributes.POSITION].count * 3);
  const weights = accessor(g, a.WEIGHTS_0);
  for (let i = 0; i < weights.length; i += 4) assert(Math.abs(weights.slice(i, i + 4).reduce((x, y) => x + y) - 1) < .001, `${sex}: unnormalized skin weight`);
  const pos = accessor(g, a.POSITION), index = accessor(g, p.indices);
  assert(pos.every(Number.isFinite));
  const weld = new Map(), ids = [];
  for (let i = 0; i < pos.length; i += 3) {
    const key = pos.slice(i, i + 3).map((x) => x.toFixed(8)).join(',');
    if (!weld.has(key)) weld.set(key, weld.size);
    ids.push(weld.get(key));
  }
  const parent = Array.from({ length: weld.size }, (_, i) => i);
  const root = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (let i = 0; i < index.length; i += 3) for (let j = 1; j < 3; j++) parent[root(ids[index[i + j]])] = root(ids[index[i]]);
  const islands = new Set(parent.map((_, i) => root(i))).size;
  assert.equal(islands, 1, `${sex}: disconnected skin islands`);
  console.log(`${sex}: ${count} skin vertices, ${index.length / 3} triangles, one continuous surface; rig, UVs and detail attributes preserved`);
}
