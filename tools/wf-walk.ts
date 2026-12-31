/** Windfall: `npx tsx tools/wf-walk.ts [k/n] [plans…]` (n parts can run side by side). Walks into every building on the island through its own doors, with the game's own collision, and reports rooms and loot that cannot be reached. */
import { buildIsland, ground } from '../client/src/windfall/sim/island';
import { World } from '../client/src/windfall/sim/world';
// Steps are finer than any gap that matters: a coarse walk hops over things a player would catch on.
const isl = buildIsland(), w = new World(isl), G = 0.14, part = process.argv.slice(2).find((a) => a.includes('/'))?.split('/').map(Number) ?? [0, 1], only = process.argv.slice(2).filter((a) => !a.includes('/')), bad = new Map<string, number>(), all = new Map<string, number>();
let spots = 0, lost = 0, stuck = 0;
for (const [n0, h] of isl.homes.entries()) {
  if (n0 % part[1]! !== part[0]!) continue;
  if (only.length && !only.includes(h.plan)) continue;
  all.set(h.plan, (all.get(h.plan) ?? 0) + 1);
  const m = 3, x0 = h.x - h.w / 2 - m, z0 = h.z - h.d / 2 - m, nx = Math.ceil((h.w + m * 2) / G), nz = Math.ceil((h.d + m * 2) / G), seen = new Set<number>(), at: Array<[number, number, number]> = [], key = (i: number, j: number, y: number) => (Math.round(y * 4) + 400) * 1e6 + j * 1000 + i;
  const go = (i: number, j: number, y: number) => { if (i < 0 || j < 0 || i >= nx || j >= nz) return; const x = x0 + i * G, z = z0 + j * G, f = w.support(x, z, y); if (f < y - 1.1 || w.blocker(x, z, f)) return; const k = key(i, j, f); if (seen.has(k)) return; seen.add(k); at.push([i, j, f]); };
  for (const [gx, gz, q] of h.gates) { const [ox, oz] = [[0, -1], [0, 1], [-1, 0], [1, 0]][q]!; for (let d = 1; d < 3; d += 0.3) { const x = gx + ox! * d, z = gz + oz! * d; go(Math.round((x - x0) / G), Math.round((z - z0) / G), Math.max(ground(x, z), h.base - 3) + 0.3); go(Math.round((x - x0) / G), Math.round((z - z0) / G), h.base + 0.4); } }
  for (let n = 0; n < at.length; n++) { const [i, j, y] = at[n]!; go(i + 1, j, y); go(i - 1, j, y); go(i, j + 1, y); go(i, j - 1, y); }
  const mine = isl.spots.filter((s) => Math.abs(s.x - h.x) < h.w / 2 && Math.abs(s.z - h.z) < h.d / 2 && s.y > h.base - 0.2), miss = mine.filter((s) => !at.some(([i, j, y]) => Math.abs(y - s.y) < 0.6 && Math.hypot(x0 + i * G - s.x, z0 + j * G - s.z) < 1.1));
  spots += mine.length; lost += miss.length;
  if (at.length < 60) stuck++;
  if (at.length < 60) console.log('cannot get in', h.plan, h.x.toFixed(1), h.z.toFixed(1), 'turned', h.door);
  if (miss.length) { bad.set(h.plan, (bad.get(h.plan) ?? 0) + 1); console.log(h.plan, h.x.toFixed(1), h.z.toFixed(1), 'reached', at.length, 'missing', miss.map((s) => `${(s.x - h.x).toFixed(1)},${(s.y - h.base).toFixed(1)},${(s.z - h.z).toFixed(1)}`).join('  ')); }
}
console.log('buildings', [...all.values()].reduce((a, b) => a + b, 0), 'loot spots', spots, 'out of reach', lost, 'cannot get in', stuck); console.log([...bad].map(([k, n]) => `${k} ${n}/${all.get(k)}`).join(', ') || 'every room can be walked to');
