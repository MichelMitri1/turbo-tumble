/**
 * Crumple Zone asset pipeline, last step: assets-src/crumple/raw/*.glb (from Blender) →
 * client/public/assets/crumple/cars/*.glb, quantised and meshopt-compressed.
 *
 *   npx tsx tools/crumple-export-specs.ts                      # dimensions of the seven original cars
 *   python3 tools/blender/export_specs.py                      # real cars: tables → game physics
 *   tools/blender/build.sh                                     # .blend sources + raw .glb
 *   node tools/crumple-assets.mjs [car…]                       # this file
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const src = resolve('assets-src/crumple/raw');
const out = resolve('client/public/assets/crumple/cars');
mkdirSync(out, { recursive: true });
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const only = process.argv.slice(2);
const meta = only.length ? JSON.parse(readFileSync(join(out, 'cars.json'), 'utf8')) : {};
await Promise.all(
  readdirSync(src).filter((f) => f.endsWith('.glb') && (!only.length || only.includes(f.slice(0, -4)))).map(async (f) => {
    const id = f.replace('.glb', '');
    const doc = await io.read(join(src, f));
    doc.setLogger(new Logger(Logger.Verbosity.ERROR));
    await doc.transform(dedup(), weld(), prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 15, quantizeNormal: 10, quantizeTexcoord: 13 }));
    await io.write(join(out, f), doc);
    meta[id] = JSON.parse(readFileSync(join(src, `${id}.json`), 'utf8'));
    console.log(f, (statSync(join(src, f)).size / 1048576).toFixed(2), '→', (statSync(join(out, f)).size / 1048576).toFixed(2), 'MB', JSON.stringify(meta[id].lod0), JSON.stringify(meta[id].lod1), JSON.stringify(meta[id].lod2));
  }),
);
writeFileSync(join(out, 'cars.json'), JSON.stringify(Object.fromEntries(Object.keys(meta).sort().map((k) => [k, meta[k]])), null, 1));
