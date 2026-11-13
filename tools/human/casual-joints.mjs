// Prints the Velora casual rig's rest-pose world joint positions (for mapping the MakeHuman rig onto it).
import fs from 'node:fs';
import * as THREE from 'three';
export function readGlb(file) {
  const b = fs.readFileSync(file);
  const ln = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + ln).toString());
  const binStart = 20 + ln + 8;
  return { json, bin: b.subarray(binStart) };
}
export function worldMats(json) {
  const n = json.nodes;
  const par = new Map();
  n.forEach((x, i) => (x.children ?? []).forEach((c) => par.set(c, i)));
  const local = (i) => { const x = n[i]; const m = new THREE.Matrix4(); if (x.matrix) return m.fromArray(x.matrix);
    return m.compose(new THREE.Vector3(...(x.translation ?? [0, 0, 0])), new THREE.Quaternion(...(x.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(x.scale ?? [1, 1, 1]))); };
  const W = [];
  const get = (i) => W[i] ?? (W[i] = par.has(i) ? get(par.get(i)).clone().multiply(local(i)) : local(i));
  n.forEach((_, i) => get(i));
  return { W, par, local };
}
if (process.argv[1].endsWith('casual-joints.mjs')) {
  const { json } = readGlb('client/public/assets/velora/people/casual.glb');
  const { W, par } = worldMats(json);
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (const i of json.skins[0].joints) { W[i].decompose(p, q, s); const y = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    console.log(json.nodes[i].name.padEnd(12), p.toArray().map((v) => v.toFixed(3)).join(' '), ' +Y', y.toArray().map((v) => v.toFixed(2)).join(' '), ' s', s.x.toFixed(3)); }
  const top = json.nodes.findIndex((x) => x.name === 'CharacterArmature');
  console.log('armature', JSON.stringify(json.nodes[top]).slice(0, 300), 'parent', par.get(top));
  json.nodes.forEach((x, i) => { if (x.mesh !== undefined) console.log('mesh node', x.name, x.skin, JSON.stringify(x).slice(0, 200), 'parent', json.nodes[par.get(i)]?.name); });
}
