/** Windfall's rules without a browser: shooting straight, hit shapes, sliding, contraptions and vehicles. Usage: tsx tools/wf-rules.ts */
import { BIT, coneOf, Game, hull, pivot, type Input, type Player } from '../client/src/windfall/sim/game';
import { GADGET, GADGETS, GUNS } from '../client/src/windfall/sim/config';
import { RIDES, seatAt, type Ride } from '../client/src/windfall/sim/rides';
import { ground, roadDist } from '../client/src/windfall/sim/island';
let bad = 0;
const ok = (name: string, pass: boolean, note: unknown = '') => { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', name, typeof note === 'string' ? note : JSON.stringify(note)); };
/** A match with two people on an open field, nobody else about. */
function duel(seed = 5): { g: Game; a: Player; b: Player } {
  const g = new Game(seed, [{ name: 'A', skin: 0, tint: 0 }, { name: 'B', skin: 1, tint: 1 }] as never);
  for (const p of g.players) if (p.idx > 1) { p.mode = 'out'; p.hp = 0; }
  const [a, b] = g.players as [Player, Player];
  for (const p of [a, b]) { p.bot = false; p.mode = 'ground'; p.hp = 100; p.shield = 100; p.onFloor = true; }
  return { g, a, b };
}
const field = (() => { const { g } = duel(); for (let r = 40; r < 1000; r += 11) for (let k = 0; k < 24; k++) { const x = Math.cos(k * 0.262) * r, z = Math.sin(k * 0.262) * r, y = ground(x, z); let good = y > 3; for (let i = -4; i <= 4 && good; i++) for (let j = -8; j <= 4 && good; j++) { const px = x + i * 5, pz = z + j * 5; if (Math.abs(ground(px, pz) - y) > 1.2 || g.world.support(px, pz, 400) > ground(px, pz) + 0.02) good = false; } if (good) return [x, z] as const; } throw new Error('no field'); })();
const put = (p: Player, x: number, z: number) => { p.x = x; p.z = z; p.y = ground(x, z); p.vx = p.vy = p.vz = 0; p.onFloor = true; p.mode = 'ground'; };
const put2 = (g: Game, p: Player, i: Partial<Input>) => { p.input = { ...p.input, seq: p.input.seq + 1, mx: 0, mz: 0, bits: 0, piece: 0, mat: 0, ...i }; };
const aimAt = (_g: Game, p: Player, x: number, y: number, z: number) => { let yaw = p.yaw, pitch = 0; for (let k = 0; k < 6; k++) { const o = pivot(p, yaw), dx = x - o[0], dy = y - o[1], dz = z - o[2]; yaw = Math.atan2(-dx, -dz); pitch = Math.atan2(dy, Math.hypot(dx, dz)); } return { yaw, pitch }; };
const [X, Z] = field;
console.log('field', X.toFixed(0), Z.toFixed(0));

// ---- first shot of a settled aim lands exactly where it points; heads count in every stance
{
  for (const [name, set] of [['standing', { }], ['crouched', { bits: BIT.crouch }], ['walking across', { mx: 1 }], ['running', { mz: 1, bits: BIT.sprint }], ['crouch-walking', { mz: 1, bits: BIT.crouch }]] as const) {
    let heads = 0, bodies = 0, miss = 0;
    for (let k = 0; k < 12; k++) {
      const { g, a, b } = duel(30 + k);
      put(a, X, Z + 15); put(b, X, Z - 20 + (name === 'running' ? 6 : 0));
      a.items = [{ k: 'gun', id: 'drover', g: 0, mag: 30 }, null, null, null, null] as never; a.slot = 1; a.input.slot = 1;
      const yaw = (k / 12) * Math.PI * 2;
      for (let t = 0; t < 14; t++) { put2(g, a, { slot: 1, bits: BIT.aim }); put2(g, b, { yaw, ...set }); g.step(); g.events = []; }
      const h = hull(b, b.y), lead = 0;
      const want = k % 2 ? { y: h.head, o: h.out } : { y: (h.lo + h.hi) / 2, o: h.lean / 2 };
      const at = aimAt(g, a, b.x - Math.sin(b.yaw) * want.o + b.vx * lead, want.y, b.z - Math.cos(b.yaw) * want.o + b.vz * lead);
      put2(g, a, { slot: 1, bits: BIT.aim | BIT.fire, ...at }); put2(g, b, { yaw, ...set }); g.step();
      const hit = g.events.find((e) => e.e === 'hit') as { head: boolean } | undefined;
      if (!hit) miss++; else if (hit.head) heads++; else bodies++;
    }
    ok(`sights on someone ${name}: 6 heads, 6 bodies`, heads === 6 && bodies === 6, { heads, bodies, miss });
  }
  const { a } = duel(); put(a, X, Z);
  ok('settled aim is dead straight', coneOf(a, GUNS.drover!, true) === 0 && coneOf(a, GUNS.latch!, true) === 0 && coneOf(a, GUNS.heron!, true) === 0);
}
// ---- both of them on the move: what was in the sights, between two ticks, is what is hit
for (const [name, lag] of [['against the picture', true], ['(without it, to compare)', false]] as const) {
  let heads = 0; const N = 60;
  for (let n = 0; n < N; n++) {
    const { g, a, b } = duel(60 + n), k = (n * 0.618) % 1, from = { a: [0, 0, 0], b: [0, 0, 0] }, dir = n % 2 ? 1 : -1;
    put(a, X, Z + 15); put(b, X - dir * 3, Z - 8 - (n % 5) * 3);
    a.items = [{ k: 'gun', id: 'latch', g: 0, mag: 14 }, null, null, null, null] as never; a.slot = 1; a.input.slot = 1;
    for (let t = 0; t < 22; t++) { from.a = [a.x, a.y, a.z]; from.b = [b.x, b.y, b.z]; put2(g, a, { slot: 1, mx: -dir }); put2(g, b, { yaw: -dir * Math.PI / 2, mz: 1, bits: BIT.sprint }); g.step(); g.events = []; }
    // The picture: both of them `k` of the way from one tick to the next.
    const mix = (f: number[], p: Player) => ({ ...p, x: f[0]! + (p.x - f[0]!) * k, y: f[1]! + (p.y - f[1]!) * k, z: f[2]! + (p.z - f[2]!) * k }) as Player, A = mix(from.a, a), B = mix(from.b, b), h = hull(B, B.y), at = aimAt(g, A, B.x - Math.sin(B.yaw) * h.out, h.head, B.z - Math.cos(B.yaw) * h.out);
    a.bloom = 0; a.lag = lag ? 2 - k : 0;
    // The hip cone would blur the answer, so measure how far the line passes from the head instead.
    const real = GUNS.latch!.hip; (GUNS.latch as { hip: readonly [number, number] }).hip = [-0.011 * Math.min(1, Math.hypot(a.vx, a.vz) / 6.9), 0];
    put2(g, a, { slot: 1, mx: -dir, bits: BIT.fire, k, ...at }); put2(g, b, { yaw: -dir * Math.PI / 2, mz: 1, bits: BIT.sprint }); g.step();
    (GUNS.latch as { hip: readonly [number, number] }).hip = real;
    if ((g.events.find((e) => e.e === 'hit') as { head: boolean } | undefined)?.head) heads++;
  }
  if (lag) ok(`running heads hit while strafing, ${name}`, heads >= N * 0.97, `${heads}/${N}`); else console.log(`     ${name}: ${heads}/${N}`);
}
// ---- a burst opens up and settles again
{
  const { g, a } = duel(); put(a, X, Z); a.items = [{ k: 'gun', id: 'drover', g: 0, mag: 30 }, null, null, null, null] as never;
  let peak = 0; for (let t = 0; t < 60; t++) { put2(g, a, { slot: 1, bits: BIT.aim | (t > 10 ? BIT.fire : 0), pitch: 0.3 }); g.step(); peak = Math.max(peak, coneOf(a, GUNS.drover!, true)); }
  const wide = a.bloom; for (let t = 0; t < 15; t++) { put2(g, a, { slot: 1, bits: BIT.aim, pitch: 0.3 }); g.step(); }
  ok('a long burst widens, half a second mends it', wide > 0.4 && peak < 0.012 && a.bloom === 0, { wide, peak, after: a.bloom });
}
// ---- a click just before the pistol is ready still counts
{
  const { g, a } = duel(); put(a, X, Z); a.items = [{ k: 'gun', id: 'latch', g: 0, mag: 14 }, null, null, null, null] as never;
  let shots = 0; for (let t = 0; t < 90; t++) { put2(g, a, { slot: 1, bits: t > 12 && t % 5 < 2 ? BIT.fire : 0, pitch: 0.3 }); g.step(); shots += g.events.filter((e) => e.e === 'shot').length; g.events = []; }
  ok('fast clicking the pistol wastes no clicks', shots >= 12, { shots });
}
// ---- sliding
{
  const { g, a } = duel(); put(a, X, Z + 10); let top = 0; const z0: number[] = [];
  for (let t = 0; t < 60; t++) { put2(g, a, { mz: 1, bits: BIT.sprint | (t >= 25 ? BIT.crouch : 0) }); g.step(); top = Math.max(top, Math.hypot(a.vx, a.vz)); z0.push(a.z); }
  ok('crouch at a run slides, then crawls', top > 8.5 && Math.hypot(a.vx, a.vz) < 3.2, { top, end: Math.hypot(a.vx, a.vz), far: z0[25]! - z0[54]! });
}
// ---- every gadget: set, used, spent
for (const kind of [0, 1, 2, 3] as const) {
  const { g, a, b } = duel(); put(a, X, Z); put(b, X + 14, Z); a.kit[kind] = 2; a.yaw = 0;
  put2(g, a, { piece: 5, mat: kind, pitch: -0.5 }); g.step(); put2(g, a, { piece: 5, mat: kind, pitch: -0.5, bits: BIT.fire }); g.step();
  const set = g.events.find((e) => e.e === 'set') as { g: { x: number; y: number; z: number; id: number } } | undefined;
  ok(`${GADGETS[kind]!.name} goes down in front`, !!set && set.g.z < a.z - 1 && a.kit[kind] === 1, set?.g);
  if (!set) continue;
  g.events = [];
  for (let t = 0; t < 30; t++) { put2(g, a, {}); g.step(); }
  if (kind === 0) {
    put(a, set.g.x, set.g.z); for (let t = 0; t < 20; t++) { put2(g, a, {}); g.step(); } ok('  its owner may stand on it', a.hp + a.shield === 200);
    put(a, X, Z + 6); put(b, set.g.x, set.g.z); for (let t = 0; t < 20; t++) { put2(g, b, {}); g.step(); }
    ok('  it bites the other side', b.hp + b.shield === 200 - GADGET.dmg, { left: b.hp + b.shield });
    put(b, X + 14, Z); a.items = [{ k: 'gun', id: 'drover', g: 0, mag: 30 }, null, null, null, null] as never; const at = aimAt(g, a, set.g.x, set.g.y + 0.1, set.g.z);
    for (let t = 0; t < 60; t++) { put2(g, a, { slot: 1, ...at, bits: BIT.aim | (t > 12 ? BIT.fire : 0) }); g.step(); }
    ok('  it can be shot to bits', !g.world.gadgets.has(set.g.id));
  } else if (kind === 3) { put(a, set.g.x + 1.6, set.g.z); a.hp = 40; for (let t = 0; t < 150; t++) { put2(g, a, {}); g.step(); } ok('  it warms', a.hp > 56 && a.hp < 64, { hp: a.hp }); }
  else {
    put(a, set.g.x, set.g.z); let top = 0, kite = false, at = 0; const x0 = a.x, z0 = a.z;
    for (let t = 0; t < 900; t++) { put2(g, a, kind === 1 ? { mz: 1 } : { mx: 1 }); g.step(); if (a.y > top) { top = a.y; at = t; } kite ||= a.mode === 'kite'; if (t > 30 && a.onFloor) break; }
    ok(kind === 1 ? '  it throws you up and the kite opens' : '  it bounces you, unhurt', (kind === 1 ? kite && top - set.g.y > 32 : !kite && top - set.g.y > 4) && a.hp === 100, { up: top - set.g.y, kite, at: at / 30, far: Math.hypot(a.x - x0, a.z - z0), hp: a.hp });
  }
}
{ const { g } = duel(); const v = [...g.world.gadgets.values()]; ok('the island has its own vents', v.length > 14, { vents: v.length }); }
// ---- vehicles
{
  const { g } = duel(); const r = g.world.rides;
  ok('vehicles parked beside roads', r.length >= 34 && r.every((q) => roadDist(q.x, q.z) < 6), { n: r.length, kinds: [0, 1, 2].map((k) => r.filter((q) => q.kind === k).length) });
}
for (const kind of [0, 1, 2]) {
  const { g, a, b } = duel(); const r = g.world.rides.find((q) => q.kind === kind) as Ride;
  Object.assign(r, { x: X, z: Z + 18, y: ground(X, Z + 18), yaw: 0, vx: 0, vz: 0 });
  put(a, X - RIDES[kind]!.hw - 0.9, Z + 18); put(b, X + 14, Z);
  put2(g, a, {}); g.step(); put2(g, a, { bits: BIT.use }); g.step();
  ok(`${RIDES[kind]!.name}: E gets in`, (a.mode as string) === 'ride' && r.seats[0] === a.idx);
  let top = 0; for (let t = 0; t < 75; t++) { put2(g, a, { mz: 1 }); g.step(); top = Math.max(top, Math.hypot(r.vx, r.vz)); }
  const y0 = r.yaw; for (let t = 0; t < 30; t++) { put2(g, a, { mz: 0.6, mx: 1 }); g.step(); }
  ok('  it pulls away, and D turns right', top > 9 && r.yaw < y0 - 0.4, { top, turn: r.yaw - y0, x: r.x - X });
  ok('  the driver sits in it', Math.hypot(a.x - seatAt(r, 0)[0], a.z - seatAt(r, 0)[2]) < 1e-6);
  // run b down
  Object.assign(r, { x: X, z: Z + 18, y: ground(X, Z + 18), yaw: 0, vx: 0, vz: -14, steer: 0 }); put(b, X, Z + 4); g.events = [];
  for (let t = 0; t < 40; t++) { put2(g, a, { mz: 1 }); put2(g, b, {}); g.step(); }
  ok('  being hit by it hurts', b.shield + b.hp < 185, { left: b.shield + b.hp, how: g.events.filter((e) => e.e === 'hit').length });
  // wreck it
  const hp = a.hp + a.shield; g.hurtRide(r, 1e5, 1); g.step();
  ok('  wrecking it throws people out', (a.mode as string) === 'ground' && a.hp + a.shield < hp && r.seats[0] === -1, { mode: a.mode });
  for (let t = 0; t < 90; t++) { put2(g, a, {}); g.step(); }
  ok('  and nobody is stuck', a.onFloor && Math.abs(a.y - ground(a.x, a.z)) < 1.6, { y: a.y - ground(a.x, a.z) });
}
// ---- drive every parked vehicle blindly for half a minute: nothing may break, sink or fly off
{
  const g = new Game(77, []); const w = g.world; const { stepRide } = await import('../client/src/windfall/sim/rides');
  let sunk = 0, nan = 0, stuck = 0, hard = 0, far = 0, high = 0;
  w.rides.forEach((r, n) => {
    let s = n * 7.13, held = 0; const x0 = r.x, z0 = r.z; let path = 0;
    for (let t = 0; t < 900; t++) {
      if (t % 40 === 0) s = Math.sin(s * 12.9898) * 43758.5453 % 1;
      const back = held > 25; if (back && held++ > 70) held = 0;
      const k = stepRide(w, r, { mx: Math.max(-1, Math.min(1, s * 1.5)), mz: back ? -1 : 1, brake: false, boost: t % 200 < 40 }, 1 / 30);
      for (const q of k.smash) w.remove(q.id);
      if (k.hard) hard++;
      const v = Math.hypot(r.vx, r.vz); path += v / 30; if (!back) held = v < 0.7 ? held + 1 : 0;
      if (!Number.isFinite(r.x + r.y + r.z + r.yaw + r.pitch)) nan++;
      if (r.y < ground(r.x, r.z) - 0.8 && r.y > -1) sunk++;
      high = Math.max(high, r.y - w.support(r.x, r.z, r.y + 0.5));
    }
    if (path < 60) { stuck++; console.log('   stuck', r.id, RIDES[r.kind]!.name, x0.toFixed(0), z0.toFixed(0), path.toFixed(0)); } far += path;
  });
  ok(`blind driving, ${w.rides.length} vehicles x 30 s`, !nan && sunk < 28 && stuck <= 3, { nan, sunk, stuck, hard, mean: far / w.rides.length, high });
}
console.log(bad ? `${bad} FAILED` : 'all good');
