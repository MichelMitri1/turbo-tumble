/**
 * Crumple Zone asset pipeline: the Khronos "Car Concept" (CC BY 4.0, from a CC0 model by
 * Unity Fan) → client/public/assets/crumple/concept.glb.
 *
 *   curl -L -o /tmp/CarConcept.glb https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/GLB/CarConcept.glb
 *   node tools/crumple-assets.mjs /tmp/CarConcept.glb
 *
 * Keeps the KTX2 textures (the game ships three's basis transcoder), simplifies the 24k-tri
 * wipers and the rims, and meshopt-compresses the geometry. Also copies the basis transcoder.
 */
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, meshopt, weld, simplify } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';

const src = resolve(process.argv[2] ?? 'CarConcept.glb');
const out = resolve('client/public/assets/crumple');
mkdirSync(join(out, 'basis'), { recursive: true });
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

const doc = await io.read(src);
// Heavy, barely-visible meshes get simplified on their own.
const HEAVY = { BodyWindshieldWipers: 0.08, Rim: 0.35, BrakePad: 0.3 };
const heavyMeshes = new Map();
for (const n of doc.getRoot().listNodes()) {
  const m = n.getMesh();
  if (!m) continue;
  for (const [k, r] of Object.entries(HEAVY)) if (n.getName().includes(k)) heavyMeshes.set(m, r);
}
await doc.transform(dedup(), weld());
for (const [mesh, ratio] of heavyMeshes) {
  // simplify() works per document; isolate by temporarily hiding the others isn't possible, so
  // run meshopt directly on each primitive's indices.
  for (const prim of mesh.listPrimitives()) {
    const idx = prim.getIndices();
    const pos = prim.getAttribute('POSITION');
    if (!idx || !pos) continue;
    const indices = new Uint32Array(idx.getArray());
    const positions = new Float32Array(pos.getArray());
    const target = Math.max(36, Math.floor((indices.length * ratio) / 3) * 3);
    const [res] = MeshoptSimplifier.simplify(indices, positions, 3, target, 0.02, ['LockBorder']);
    idx.setArray(pos.getCount() > 65535 ? new Uint32Array(res) : new Uint16Array(res));
  }
}
void simplify;
await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
await io.write(join(out, 'concept.glb'), doc);
console.log('concept.glb', (statSync(join(out, 'concept.glb')).size / 1048576).toFixed(2), 'MB');

for (const f of ['basis_transcoder.js', 'basis_transcoder.wasm']) copyFileSync(resolve('node_modules/three/examples/jsm/libs/basis', f), join(out, 'basis', f));
console.log('basis transcoder copied');
