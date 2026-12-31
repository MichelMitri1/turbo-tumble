/** Decompressed copies of game GLBs for Blender (no meshopt): node tools/blender/zh/unpack.mjs */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const [a, b] of [['client/public/assets/bloodwork/human-male.glb', 'human'], ['client/public/assets/fps/soldier.glb', 'swat']]) {
  const d = await io.read(a);
  await d.transform(dequantize());
  for (const e of d.getRoot().listExtensionsUsed()) if (/meshopt|quant/i.test(e.extensionName)) e.dispose();
  for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) for (const s of ['_TOE', '_SCALP', 'COLOR_0']) p.setAttribute(s, null);
  await io.write(`assets-src/zero-hour/src/${b}.glb`, d);
}
