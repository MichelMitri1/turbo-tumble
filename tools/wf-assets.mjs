/**
 * Packs Windfall's Blender output for the web.
 *   node tools/wf-assets.mjs <texDir> [rawDir=assets-src/windfall/raw]
 * Models are quantised and meshopt-compressed; surfaces become WebP: colour with height in alpha (1024), and normal xy + occlusion + roughness (512).
 */
import { mkdirSync, statSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
const tex = process.argv[2], raw = process.argv[3] ?? 'assets-src/windfall/raw', out = 'client/public/assets/windfall';
mkdirSync(out, { recursive: true });
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const model = async (n, from) => {
  const doc = await io.read(join(from, `${n}.glb`));
  doc.setLogger(new Logger(Logger.Verbosity.ERROR));
  await doc.transform(dedup(), weld(), prune({ keepAttributes: true, keepLeaves: true }), meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeColor: 8 }));
  await io.write(join(out, `${n}.glb`), doc);
};
const px = (f, size, ch) => sharp(join(tex, f)).resize(size, size, { kernel: 'lanczos3' }).toColourspace('srgb').removeAlpha().raw().toBuffer().then((b) => { if (b.length !== size * size * ch) throw new Error(`${f}: ${b.length}`); return b; });
const SURF = ['planks', 'brick', 'copper', 'plaster', 'tiles', 'stone', 'setts', 'grass', 'straw', 'dirt', 'rock', 'sand', 'snow', 'bark', 'rubble', 'slate', 'boards', 'paper', 'panel', 'parquet', 'checker', 'thatch', 'plate', 'weave', 'joinery', 'limewash', 'pressed', 'stripe', 'flags', 'steel'];
const jobs = [model('kit', raw), model('nature', join(tex, '..', 'nature')), ...['kitewright', 'marigold', 'squallwarden'].flatMap((l) => [model(l, raw),
  sharp(join(raw, `${l}-n.png`)).webp({ quality: 88, smartSubsample: true }).toFile(join(out, `${l}-n.webp`)), sharp(join(raw, `${l}-m.png`)).webp({ quality: 80 }).toFile(join(out, `${l}-m.webp`))])];
for (const s of SURF) jobs.push((async () => {
  // Colour and packed detail sit side by side in one opaque picture each, so no browser premultiplies them.
  const [c, m, n, q] = await Promise.all([px(`${s}-c.png`, 1024, 3), px(`${s}-m.png`, 1024, 3), px(`${s}-n.png`, 512, 3), px(`${s}-m.png`, 512, 3)]);
  await sharp(c, { raw: { width: 1024, height: 1024, channels: 3 } }).webp({ quality: 82, smartSubsample: true }).toFile(join(out, `${s}-c.webp`));
  const h = Buffer.alloc(512 * 512 * 3), d = Buffer.alloc(512 * 512 * 3); void m;
  for (let i = 0; i < 512 * 512; i++) { h[i * 3] = n[i * 3]; h[i * 3 + 1] = n[i * 3 + 1]; h[i * 3 + 2] = q[i * 3]; d[i * 3] = d[i * 3 + 1] = q[i * 3 + 1]; d[i * 3] = q[i * 3 + 1]; d[i * 3 + 1] = q[i * 3 + 2]; d[i * 3 + 2] = 0; }
  await sharp(h, { raw: { width: 512, height: 512, channels: 3 } }).webp({ quality: 88, smartSubsample: true }).toFile(join(out, `${s}-n.webp`));
  await sharp(d, { raw: { width: 512, height: 512, channels: 3 } }).webp({ quality: 74 }).toFile(join(out, `${s}-r.webp`));
})());
jobs.push(sharp(join(tex, 'leaves-c.png')).webp({ quality: 84, alphaQuality: 90 }).toFile(join(out, 'leaves-c.webp')), sharp(join(tex, 'leaves-n.png')).resize(512, 512).webp({ quality: 84 }).toFile(join(out, 'leaves-n.webp')));
await Promise.all(jobs);
const all = readdirSync(out).map((f) => [f, statSync(join(out, f)).size]);
console.log(all.filter(([f]) => f.endsWith('.glb')).map(([f, s]) => `${f} ${(s / 1024) | 0} KB`).join(', '));
console.log(`${all.length} files, ${(all.reduce((t, [, s]) => t + s, 0) / 1048576).toFixed(1)} MB`);
