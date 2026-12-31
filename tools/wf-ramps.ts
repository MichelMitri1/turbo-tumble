/** Windfall: building on the run, without a browser. Runs with the build button held and checks that every piece lands in front of the runner's feet, and that they never stop. Usage: tsx tools/wf-ramps.ts */
import { BIT, Game, idle } from '../client/src/windfall/sim/game';
import { STOREY } from '../client/src/windfall/sim/config';
import { ground } from '../client/src/windfall/sim/island';
const g = new Game(5, [{ name: 'a', skin: 0, bot: false }]), p = g.players[0]!, w = g.world;
let bad = 0;
const ok = (name: string, yes: boolean, info: unknown = '') => { console.log(`${yes ? 'ok  ' : 'FAIL'} ${name}  ${JSON.stringify(info)}`); if (!yes) bad++; };
for (const q of g.players.slice(1)) q.mode = 'out';
const all = [...w.solids.values()];
/** Open ground, level or on a slope of about `tilt`. */
function field(tilt: number, n = 0): { x: number; z: number; yaw: number } {
  for (let i = 0; i < 60000; i++) {
    const x = ((i * 0.7548776) % 1) * 1700 - 850, z = ((i * 0.5698402) % 1) * 1700 - 850, y = ground(x, z);
    if (y < 4) continue;
    const gx = (ground(x + 6, z) - ground(x - 6, z)) / 12, gz = (ground(x, z + 6) - ground(x, z - 6)) / 12, s = Math.hypot(gx, gz);
    if (Math.abs(s - tilt) > 0.04 || all.some((o) => o.x1 > x - 24 && o.x0 < x + 24 && o.z1 > z - 24 && o.z0 < z + 24)) continue;
    if (n-- > 0) continue;
    return { x, z, yaw: tilt ? Math.atan2(-gx, -gz) : 0 };
  }
  throw new Error('no field');
}
function put(at: { x: number; z: number }, yaw: number, pitch = -0.1): void {
  for (const q of [...w.pieces.values()]) w.remove(q.id);
  Object.assign(p, { mode: 'ground', x: at.x, z: at.z, y: ground(at.x, at.z), vx: 0, vy: 0, vz: 0, onFloor: true, mats: [500, 500, 500], hp: 100, prev: 0, buildCool: 0 });
  p.input = { ...idle(), yaw, pitch };
}
// The gap between two placements is four ticks, so a moment after being lifted onto the first ramp the next may still be coming.
/** Sprint forward with a piece held down; how high they get, how long they stood still, and how often the way ahead was bare. */
function run(secs: number, piece: number, bits: number = BIT.sprint | BIT.fire): { rise: number; along: number; still: number; built: number; bare: number } {
  const x0 = p.x, z0 = p.z, y0 = p.y, n0 = w.pieces.size;
  let still = 0, bare = 0;
  for (let i = 0; i < secs * 30; i++) {
    p.input = { ...p.input, seq: i, mz: 1, bits, piece };
    const x = p.x, z = p.z;
    g.step(); g.events = [];
    if (i > 8 && Math.hypot(p.x - x, p.z - z) < 0.06) still++;
    // Two and a half metres of footing ahead, all the time, once off the ground.
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), ahead = w.support(p.x + fx * 2.5, p.z + fz * 2.5, p.y + 2.1);
    if (p.y - ground(p.x, p.z) > 0.6 && ahead < p.y - 0.4) bare++;
  }
  return { rise: +(p.y - y0).toFixed(2), along: +Math.hypot(p.x - x0, p.z - z0).toFixed(1), still, built: w.pieces.size - n0, bare };
}
const flat = field(0), hill = field(0.35);
for (let k = 0; k < 4; k++) for (const off of [0.2, 1.4, 2.6, 3.8]) {
  // Every heading, from every part of a grid square.
  const at = { x: Math.floor(flat.x / 4) * 4 + (k % 2 ? off : 2), z: Math.floor(flat.z / 4) * 4 + (k % 2 ? 2 : off) };
  put(at, (k * Math.PI) / 2);
  const r = run(3, 3);
  ok(`ramps up on the run, heading ${k * 90}, starting ${off} m into a square`, r.rise > 3 * STOREY && r.still === 0 && r.bare <= 3 && r.built <= Math.ceil(r.rise / STOREY) + 1, r);
}
for (const a of [0.3, 0.7, 0.8, 2.0, 2.6, 4.1, 5.5]) { put(flat, a); const r = run(3, 3); ok(`ramps at a slant (${a} rad)`, r.rise > 2.5 * STOREY && r.still === 0 && r.bare <= 3, r); }
put(hill, hill.yaw + Math.PI); { const r = run(2.5, 3); ok('ramps from a hillside, uphill', r.rise > 2 * STOREY && r.still < 3 && r.bare <= 3, r); }
put({ x: Math.floor(flat.x / 4) * 4 + 2, z: Math.floor(flat.z / 4) * 4 + 2 }, 0); { run(1.6, 3); run(1.4, 2); const y = p.y; const r = run(1.2, 2); ok('a level walk from the top of a ramp', Math.abs(p.y - y) < 0.1 && r.still === 0 && r.bare === 0, r); }
// One press gives one piece, however long you stand there.
put({ x: Math.floor(flat.x / 4) * 4 + 2, z: Math.floor(flat.z / 4) * 4 + 2 }, 0); for (let i = 0; i < 30; i++) { p.input = { ...p.input, mz: 0, bits: BIT.fire, piece: 3 }; g.step(); } ok('standing still lays one ramp', w.pieces.size === 1, w.pieces.size);
// Boxed in: turn and wall all four sides without moving, then a roof.
put({ x: Math.floor(flat.x / 4) * 4 + 1.2, z: Math.floor(flat.z / 4) * 4 + 2.9 }, 0); for (let i = 0; i < 24; i++) { p.input = { ...p.input, yaw: (Math.floor(i / 6) * Math.PI) / 2, bits: BIT.fire, piece: 1 }; g.step(); } for (let i = 0; i < 6; i++) { p.input = { ...p.input, bits: BIT.fire, piece: 4 }; g.step(); }
ok('four walls and a roof round you', w.pieces.size === 5 && [...w.pieces.values()].filter((q) => q.piece === 'wall').every((q) => Math.max(q.x0 - p.x, p.x - q.x1, q.z0 - p.z, p.z - q.z1) < 4), [...w.pieces.values()].map((q) => q.piece));
// Ramp then wall, over and over: the wall shields the ramp and never bars the way.
put({ x: Math.floor(flat.x / 4) * 4 + 2, z: Math.floor(flat.z / 4) * 4 + 2 }, 0); { let still = 0; const y = p.y; for (let i = 0; i < 90; i++) { p.input = { ...p.input, mz: 1, bits: BIT.sprint | BIT.fire, piece: i % 8 < 4 ? 3 : 1 }; const z = p.z; g.step(); if (i > 8 && Math.abs(p.z - z) < 0.05) still++; } ok('ramp and wall together on the run', p.y - y > 2 * STOREY && still < 3, { rise: p.y - y, still, walls: [...w.pieces.values()].filter((q) => q.piece === 'wall').length }); }
console.log(bad ? `${bad} failed` : 'all good');
process.exit(bad ? 1 : 0);
