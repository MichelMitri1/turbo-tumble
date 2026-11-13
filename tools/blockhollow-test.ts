// Headless checks for Blockhollow's rules: node --import tsx tools/blockhollow-test.ts
import assert from 'node:assert/strict';
import { World, H, SEA } from '../client/src/voxel/world';
import { B, mk, defs } from '../client/src/voxel/blocks';
import { BIOMES } from '../client/src/voxel/gen';
import { craft, items, recipes } from '../client/src/voxel/items';
import { Sim } from '../client/src/voxel/sim';
import { Body, travel } from '../client/src/voxel/physics';
import { newFurnace, tickFurnace, insert, type Slot } from '../client/src/voxel/inventory';
import { meshChunk } from '../client/src/voxel/mesher';
import { renderTiles, tileNames } from '../client/src/voxel/textures';

// Textures: every tile paints, opaque block tiles have no stray transparency.
const tiles = renderTiles();
assert.equal(tiles.length, tileNames().length);
for (const k of ['stone', 'dirt', 'oak_planks', 'cobblestone', 'bricks']) assert(tiles[tileNames().indexOf(k)].d.every((v, i) => i % 4 !== 3 || v === 255), `${k} is fully opaque`);

// Generation: deterministic, varied, all biomes reachable.
const a = new World('regression-seed'), b = new World('regression-seed');
assert.deepEqual(a.gen.generate(-1, 0).blocks, b.gen.generate(-1, 0).blocks, 'same seed → identical terrain');
assert.notDeepEqual(a.gen.generate(0, 0).blocks, a.gen.generate(1, 0).blocks, 'neighbouring chunks differ');
assert.notDeepEqual(new World('other').gen.generate(0, 0).blocks, a.gen.generate(0, 0).blocks, 'seeds differ');
const found = new Set<string>();
for (let x = -9000; x <= 9000; x += 90) for (let z = -9000; z <= 9000; z += 90) found.add(a.gen.biomeName(x, z));
for (const name of BIOMES.slice(0,51)) assert(found.has(name), `biome reachable: ${name}`);
const ores = new Set<number>();
for (let cx = 0; cx < 6; cx++) for (const v of a.gen.generate(cx, 3).blocks) ores.add(v >> 4);
for (const k of ['coal_ore', 'iron_ore', 'gold_ore', 'redstone_ore', 'diamond_ore', 'bedrock', 'lava', 'stone', 'dirt']) assert(ores.has(B[k]) || ores.has(B[`deepslate_${k}`]), `generates ${k}`);

// World: edits, limits, lighting.
const w = new World('light-test');
const [sx, sz] = w.gen.findSpawn(), cx = sx >> 4, cz = sz >> 4;
w.ensure(cx, cz, 1);
const gy = w.gen.column(sx, sz).h;
assert(gy > SEA, 'spawn is on land');
assert.equal(w.sky(sx, gy + 6, sz), 15, 'open sky is fully lit');
assert.equal(w.set(sx, 0, sz, 0), false, 'bottom bedrock layer is immutable'); assert.equal(w.set(sx, H, sz, mk(B.stone)), false, 'height limit');
// Build a sealed 3×3×3 stone room in the air and check it is dark, then lit by a torch, then dark again.
const ry = Math.min(H - 8, gy + 12);
for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) w.set(sx + dx, ry + dy, sz + dz, Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) === 2 ? mk(B.stone) : 0);
assert.equal(w.sky(sx, ry, sz), 0, 'sealed room has no sky light'); assert.equal(w.blockLight(sx, ry, sz), 0);
w.set(sx, ry - 1, sz, mk(B.torch));
assert.equal(w.blockLight(sx, ry - 1, sz), 14, 'torch emits 14'); assert.equal(w.blockLight(sx + 1, ry, sz), 12, 'light falls off by one per block');
w.set(sx, ry - 1, sz, 0);
assert.equal(w.blockLight(sx + 1, ry, sz), 0, 'removing the torch removes its light');
w.set(sx, ry + 2, sz, 0);
assert.equal(w.sky(sx, ry - 1, sz), 15, 'opening the roof lets sunlight straight down'); assert.equal(w.sky(sx + 1, ry - 1, sz), 14, 'and it spreads sideways');
w.set(sx, ry + 2, sz, mk(B.stone));
assert.equal(w.sky(sx, ry - 1, sz), 0, 'closing it darkens the room again');
const hit = w.ray(sx + 0.5, ry + 0.5, sz + 0.5, 1, 0, 0, 5);
assert(hit && hit.x === sx + 2 && hit.face === 1, 'ray hits the west face of the east wall');
const edits = w.exportEdits(); const w2 = new World('light-test'); w2.importEdits(edits); w2.ensure(cx, cz, 1);
assert.equal(w2.get(sx + 2, ry, sz), mk(B.stone), 'edits survive export/import');
const mesh = meshChunk(w, w.chunk(cx, cz)!);
assert(mesh.solid && mesh.solid.idx.length > 0, 'chunk meshes');

// Simulation: gravity blocks, fluids, plant support, crops.
const drops: string[] = [], falls: number[] = [];
const sim = new Sim(w, { drop: (_x, _y, _z, s) => drops.push(s.id), falling: (x, y, z, v) => { falls.push(v); let yy = y; while (w.get(x, yy - 1, z) === 0) yy--; w.set(x, yy, z, v); }, sound: () => {}, particles: () => {}, primeTnt: () => {}, blast: () => {}, removed: () => {} });
sim.rand = () => 0.5;
const run = (n: number): void => { for (let i = 0; i < n; i++) sim.tick(sx, sz); };
const fy = ry + 8;
w.set(sx, fy, sz, mk(B.stone)); w.set(sx, fy + 1, sz, mk(B.sand)); run(2);
w.set(sx, fy, sz, 0); run(3);
assert.equal(falls.length, 1, 'unsupported sand falls'); assert.equal(w.id(sx, fy + 1, sz), 0);
// Water: a source on a platform spreads 7 blocks and thins out.
const py = ry + 6;
for (let dx = -9; dx <= 9; dx++) for (let dz = -1; dz <= 1; dz++) { w.set(sx + dx, py, sz + dz, mk(B.stone)); if (dz !== 0) w.set(sx + dx, py + 1, sz + dz, mk(B.stone)); else w.set(sx + dx, py + 1, sz, 0); }
w.set(sx, py + 1, sz, mk(B.water)); run(80);
assert.equal(w.get(sx + 1, py + 1, sz), mk(B.water, 1)); assert.equal(w.get(sx + 7, py + 1, sz), mk(B.water, 7), 'water reaches 7 blocks'); assert.equal(w.get(sx + 8, py + 1, sz), 0, 'and no further');
w.set(sx, py + 1, sz, 0); run(120);
assert.equal(w.get(sx + 3, py + 1, sz), 0, 'flow drains when the source is removed');
w.set(sx, py + 1, sz, mk(B.water)); w.set(sx + 2, py + 1, sz, mk(B.water)); run(30);
assert.equal(w.get(sx + 1, py + 1, sz), mk(B.water), 'two sources make a third (infinite water)');
for (let dx = -9; dx <= 9; dx++) w.set(sx + dx, py + 1, sz, 0);
run(10);
w.set(sx + 4, py + 1, sz, mk(B.lava)); w.set(sx, py + 1, sz, mk(B.water)); run(60);
assert.equal(w.id(sx + 4, py + 1, sz), B.obsidian, 'water over a lava source makes obsidian');
// Plants need support.
drops.length = 0;
w.set(sx, py + 3, sz + 5, mk(B.grass)); w.set(sx, py + 4, sz + 5, mk(B.poppy)); run(2);
w.set(sx, py + 3, sz + 5, 0); run(3);
assert.equal(w.id(sx, py + 4, sz + 5), 0); assert(drops.includes('poppy'), 'flower pops off and drops');
assert.deepEqual(sim.dropsFor(mk(B.stone), '', 0), [], 'stone needs a pickaxe'); assert.equal(sim.dropsFor(mk(B.stone), 'pickaxe', 1)[0].id, 'cobblestone');
assert.deepEqual(sim.dropsFor(mk(B.diamond_ore), 'pickaxe', 2), [], 'diamond needs iron tier'); assert.equal(sim.dropsFor(mk(B.diamond_ore), 'pickaxe', 3)[0].id, 'diamond');
assert.equal(sim.dropsFor(mk(B.wheat, 7))[0].id, 'wheat'); assert.equal(sim.dropsFor(mk(B.wheat, 3))[0].id, 'wheat_seeds');

// Physics: walking speed, jump height, step-up, sneaking at an edge.
const flatY = ry + 14;
for (let dx = -3; dx <= 30; dx++) for (let dz = -2; dz <= 2; dz++) { w.set(sx + dx, flatY, sz + dz, mk(B.stone)); for (let dy = 1; dy < 4; dy++) w.set(sx + dx, flatY + dy, sz + dz, 0); }
const body = new Body(0.6, 1.8); body.step = 0.6; body.set(sx + 0.5, flatY + 1, sz + 0.5);
for (let i = 0; i < 40; i++) travel(w, body, 0, 0.98, -Math.PI / 2, 0.2158, false, false);
const x40 = body.x; for (let i = 0; i < 20; i++) travel(w, body, 0, 0.98, -Math.PI / 2, 0.2158, false, false);
assert(Math.abs((body.x - x40) - 4.317) < 0.05, `walks 4.317 m/s (got ${(body.x - x40).toFixed(3)})`);
body.set(sx + 0.5, flatY + 1, sz + 0.5); body.vx = body.vz = 0; travel(w, body, 0, 0, 0, 0.2158, false, false);
let peak = 0; travel(w, body, 0, 0, 0, 0.2158, true, false); for (let i = 0; i < 20; i++) { peak = Math.max(peak, body.y - flatY - 1); travel(w, body, 0, 0, 0, 0.2158, false, false); }
assert(Math.abs(peak - 1.252) < 0.02, `jumps 1.25 blocks (got ${peak.toFixed(3)})`);
w.set(sx + 3, flatY + 1, sz, mk(B.oak_slab)); body.set(sx + 0.5, flatY + 1, sz + 0.5);
for (let i = 0; i < 30; i++) travel(w, body, 0, 0.98, -Math.PI / 2, 0.2158, false, false);
assert(body.x > sx + 4, 'steps up half-slabs without jumping');
w.set(sx + 3, flatY + 1, sz, mk(B.stone)); body.set(sx + 0.5, flatY + 1, sz + 0.5); body.vx = 0;
for (let i = 0; i < 30; i++) travel(w, body, 0, 0.98, -Math.PI / 2, 0.2158, false, false);
assert(body.x < sx + 3, 'full blocks stop you');
body.set(sx + 29.5, flatY + 1, sz + 0.5); body.vx = 0;
for (let i = 0; i < 80; i++) travel(w, body, 0, 0.98, -Math.PI / 2, 0.2158, false, true);
assert(body.onGround && body.x < sx + 31.4, 'sneaking never walks off an edge');

// Crafting, smelting, stacking.
const g3 = (rows: string[]): (string | null)[] => rows.join('').split('').map((c) => ({ p: 'oak_planks', b: 'birch_planks', s: 'stick', c: 'cobblestone', i: 'iron_ingot', d: 'diamond', ' ': null } as Record<string, string | null>)[c]);
assert.deepEqual(craft(['oak_log', null, null, null], 2), { id: 'oak_planks', n: 4 });
assert.deepEqual(craft(g3(['p ', 'p ']), 2), { id: 'stick', n: 4 }); assert.deepEqual(craft(g3([' p', ' b']), 2), { id: 'stick', n: 4 }, 'any planks, any column');
assert.deepEqual(craft(g3(['pp', 'pp']), 2), { id: 'crafting_table', n: 1 });
assert.deepEqual(craft(g3(['ppp', ' s ', ' s ']), 3), { id: 'wooden_pickaxe', n: 1 }); assert.deepEqual(craft(g3(['ddd', ' s ', ' s ']), 3), { id: 'diamond_pickaxe', n: 1 });
assert.deepEqual(craft(g3(['cc ', 'cs ', ' s ']), 3), { id: 'stone_axe', n: 1 }); assert.deepEqual(craft(g3([' cc', ' sc', ' s ']), 3), { id: 'stone_axe', n: 1 }, 'recipes mirror');
assert.equal(craft(g3(['ccc', 'ccc', 'ccc']), 3), null); assert.deepEqual(craft(g3(['ccc', 'c c', 'ccc']), 3), { id: 'furnace', n: 1 });
for (const r of recipes) assert(items[r.out.id], `recipe output exists: ${r.out.id}`);
for (const d of defs) if (!['air', 'water', 'lava'].includes(d.item)) assert(items[d.item] || d.drops, `block has an item or explicit drops: ${d.item}`);
const f = newFurnace(); f.slots[0] = { id: 'raw_iron', n: 3 }; f.slots[1] = { id: 'coal', n: 1 };
let lit = 0; for (let i = 0; i < 700; i++) if (tickFurnace(f)) lit++;
assert.deepEqual(f.slots[2], { id: 'iron_ingot', n: 3 }, 'smelts 3 ingots in 600 ticks'); assert.equal(f.slots[1], null); assert(lit >= 600 && lit <= 700);
const inv: Slot[] = Array<Slot>(36).fill(null); inv[3] = { id: 'dirt', n: 60 };
assert.equal(insert(inv, { id: 'dirt', n: 10 }), 0); assert.equal(inv[3]!.n, 64); assert.equal(inv[0]!.n, 6, 'tops up stacks before using empty slots');
assert.equal(insert(inv, { id: 'iron_sword', n: 1, d: 5 }), 0); assert.equal(inv[1]!.d, 5, 'tools keep their damage');
console.log(`Blockhollow checks passed: ${tiles.length} tiles, ${defs.length} blocks, ${Object.keys(items).length} items, ${recipes.length} recipes, ${found.size} biomes.`);
