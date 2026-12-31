/**
 * Parked vehicles for Zero Hour's maps, made from this project's own fictional cars (tools/blender/crumple_cars.py):
 * the exterior only, one mesh per finish, wheels on, about 9k triangles each.
 *   node tools/zh-cars.mjs        → client/public/assets/fps/prop-car-*.glb and their boxes in sim/propBounds.ts
 */
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const CARS = {
  sedan: { id: 'meridian', f: -1.36, r: 1.34, track: 1.55, R: 0.33 },
  hatch: { id: 'kestrel', f: -1.3, r: 1.27, track: 1.54, R: 0.32 },
  pickup: { id: 'ridgeback', f: -1.72, r: 1.72, track: 1.72, R: 0.41 },
  van: { id: 'porter', f: -1.65, r: 1.75, track: 1.7, R: 0.36 },
};
// Finish by the car's own material name. The paint is a saturated red: the map tints whatever is "paint" (assets.ts).
const LOOK = { paint: [[0.6, 0.03, 0.03], 0.35, 0.25], glass: [[0.012, 0.016, 0.02], 0.06, 0.1], dark: [[0.018, 0.018, 0.019], 0.7, 0], tire: [[0.014, 0.014, 0.014], 0.92, 0], metal: [[0.42, 0.43, 0.44], 0.35, 0.9], lamp: [[0.75, 0.76, 0.74], 0.15, 0], tail: [[0.32, 0.01, 0.008], 0.2, 0] };
const group = (mat, node) => (/Tail/.test(node) ? 'tail' : /^paint/.test(mat) ? 'paint' : /glass/.test(mat) ? 'glass' : /tire/.test(mat) ? 'tire' : /rim|chrome|disc|metal|caliper/.test(mat) ? 'metal' : /head|drl|lens|plate/.test(mat) ? 'lamp' : 'dark');
const bounds = {};
for (const [name, c] of Object.entries(CARS)) {
  const src = await io.read(`client/public/assets/crumple/cars/${c.id}.glb`);
  const parts = {};
  const put = (node, M) => {
    for (const p of node.getMesh().listPrimitives()) {
      const g = (parts[group(p.getMaterial()?.getName() ?? '', node.getName())] ??= { pos: [], nor: [], idx: [] });
      const P = p.getAttribute('POSITION'), N = p.getAttribute('NORMAL'), I = p.getIndices(), base = g.pos.length / 3, v = [0, 0, 0];
      for (let i = 0; i < P.getCount(); i++) {
        P.getElement(i, v); g.pos.push(M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12], M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13], M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14]);
        N.getElement(i, v); const x = M[0] * v[0] + M[4] * v[1] + M[8] * v[2], y = M[1] * v[0] + M[5] * v[1] + M[9] * v[2], z = M[2] * v[0] + M[6] * v[1] + M[10] * v[2], l = Math.hypot(x, y, z) || 1; g.nor.push(x / l, y / l, z / l);
      }
      const flip = M[0] * M[5] * M[10] < 0;
      for (let i = 0; i < I.getCount(); i += 3) { const [a, b, d] = [I.getScalar(i), I.getScalar(i + 1), I.getScalar(i + 2)]; g.idx.push(base + a, base + (flip ? d : b), base + (flip ? b : d)); }
    }
  };
  const has1 = new Set(src.getRoot().listNodes().map((n) => n.getName()));
  for (const n of src.getRoot().listNodes()) {
    const nm = n.getName();
    if (!n.getMesh() || !/_L1$/.test(nm) && !(/^(ArchLip|Bed|Grille_bars)_L0$/.test(nm) && !has1.has(nm.replace('L0', 'L1')))) continue;
    if (/^(Caliper|Disc|Dash|Exhaust|Console|Column|Gauges|Seat|Steering|Int_|Lining|Tub|Pedal|Screen|Shifter|Under|Backing|Handle|Head_(bulb|reflector|bowl|wall)|Tail_(wall|bowl)|Wiper|Slit)/.test(nm)) continue;
    const M = n.getWorldMatrix();
    if (/^Wheel/.test(nm)) for (const [z, s] of [[c.f, -1], [c.f, 1], [c.r, -1], [c.r, 1]]) { const m = [...M]; if (s < 0) for (const k of [0, 4, 8, 12]) m[k] = -m[k]; m[12] += (s * c.track) / 2; m[13] += c.R; m[14] += z; put(n, m); }
    else put(n, M);
  }
  const doc = new Document(), buf = doc.createBuffer(), node = doc.createNode(name), mesh = doc.createMesh(name);
  let lo = [9, 9, 9], hi = [-9, -9, -9];
  for (const [g, d] of Object.entries(parts)) {
    const [col, rough, metal] = LOOK[g];
    mesh.addPrimitive(doc.createPrimitive().setMaterial(doc.createMaterial(g).setBaseColorFactor([...col, 1]).setRoughnessFactor(rough).setMetallicFactor(metal)).setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(d.pos)).setBuffer(buf)).setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(d.nor)).setBuffer(buf)).setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(d.idx)).setBuffer(buf)));
    for (let i = 0; i < d.pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], d.pos[i]); hi[i % 3] = Math.max(hi[i % 3], d.pos[i]); }
  }
  doc.createScene().addChild(node.setMesh(mesh));
  const tris = () => mesh.listPrimitives().reduce((a, p) => a + p.getIndices().getCount() / 3, 0);
  const before = tris();
  await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, 9000 / before), error: 0.004 }), dedup(), prune());
  const after = tris();
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const file = `client/public/assets/fps/prop-car-${name}.glb`;
  await io.write(file, doc);
  bounds[`prop-car-${name}`] = [...lo, ...hi].map((x) => +x.toFixed(3));
  console.log(name, before, '→', after, 'tris', (statSync(file).size / 1024).toFixed(0), 'KB', bounds[`prop-car-${name}`].join(' '));
}
const bf = 'client/src/fps/sim/propBounds.ts';
let s = readFileSync(bf, 'utf8').replace(/,\n {2}"prop-car-[^\]]*\]/g, '');
s = s.replace(/\s*\};\s*$/, (m) => `,\n${Object.entries(bounds).map(([k, v]) => `  ${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}};\n`).replace(/,,/g, ',');
writeFileSync(bf, s);
