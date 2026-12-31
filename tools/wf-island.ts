/** Windfall: checks the generated island without a browser. */
import { DISTRICTS, ground, HALF, layIsland } from '../client/src/windfall/sim/island';
const t = performance.now();
const a = layIsland(7), first = performance.now() - t, b = layIsland(7);
const ms = performance.now() - t;
const kinds: Record<string, number> = {};
for (const s of a.solids) kinds[s.kind] = (kinds[s.kind] ?? 0) + 1;
let land = 0, all = 0;
for (let x = -HALF; x <= HALF; x += 10) for (let z = -HALF; z <= HALF; z += 10) { all++; if (ground(x, z) > 0) land++; }
console.log({ firstMs: Math.round(first), ms: Math.round(ms), shells: a.shells.length, solids: a.solids.length, kinds, spots: a.spots.length, chests: a.spots.filter((s) => s.chest).length, landPct: Math.round((100 * land) / all) });
console.log('deterministic', JSON.stringify(a) === JSON.stringify(b), 'bad boxes', a.solids.filter((s) => !(s.x1 > s.x0 && s.y1 > s.y0 && s.z1 > s.z0)).length);
for (const d of DISTRICTS) console.log(d.name.padEnd(18), 'ground', ground(d.x, d.z).toFixed(1), 'loot', a.spots.filter((s) => Math.hypot(s.x - d.x, s.z - d.z) < d.r + 10).length);
