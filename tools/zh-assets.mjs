/**
 * Zero Hour's own models: raw Blender exports (assets-src/zero-hour/raw, from tools/blender/zh/) → compact GLBs
 * in client/public/assets/fps/. Weapons get their baked wear map (R occlusion, G worn edges, B grime) as the
 * occlusion texture and their sockets (muzzle, ejection port, hands, sight line…) as scene extras.
 *
 *   node tools/zh-assets.mjs [ids...]
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const RAW = resolve('assets-src/zero-hour/raw');
const OUT = resolve('client/public/assets/fps');
const only = process.argv.slice(2);
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const ACC = ['reddot', 'holo', 'acog', 'suppressor', 'vgrip', 'laser', 'frag', 'knife'];
let total = 0;
const ids = readdirSync(RAW).filter((f) => f.endsWith('.glb') && !f.endsWith('-lod.glb')).map((f) => f.slice(0, -4)).filter((id) => !only.length || only.includes(id));
await Promise.all(
  ids.flatMap((id) => ['', '-lod'].map(async (lod) => {
    const src = join(RAW, `${id}${lod}.glb`);
    if (!existsSync(src)) return;
    const doc = await io.read(src);
    const png = join(RAW, `${id}.png`);
    const r = doc.getRoot();
    if (!lod && existsSync(png)) {
      doc.createExtension(EXTTextureWebP).setRequired(true);
      const tex = doc.createTexture('wear').setMimeType('image/webp').setImage(await sharp(png).webp({ quality: 82, smartSubsample: true }).toBuffer());
      for (const m of r.listMaterials()) m.setOcclusionTexture(tex);
    } else if (!r.listTextures().length) for (const m of r.listMeshes()) for (const p of m.listPrimitives()) p.setAttribute('TEXCOORD_0', null);
    const json = join(RAW, `${id}.json`);
    if (existsSync(json)) r.listScenes()[0].setExtras(JSON.parse(readFileSync(json, 'utf8')));
    await doc.transform(dedup(), weld(), prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }));
    const name = /^(arms|soldier)/.test(id) ? id : `${ACC.includes(id) ? 'att' : 'wpn'}-${id}`;
    const file = join(OUT, `${name}${lod}.glb`);
    await io.write(file, doc);
    total += statSync(file).size;
  })),
);
console.log(`${ids.length} models, ${(total / 1048576).toFixed(1)} MB`);
