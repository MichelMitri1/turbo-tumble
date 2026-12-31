/** Bots: they play through the same Input as a person. Houses they enter and leave by the doors (ways.ts); a bot that is truly stuck swings its tool through the problem. */
import { CURES, DISTRICT_PULL, GUNS, SQUALL, WIND } from './config';
import { DISTRICTS, ground } from './island';
import { doorways, panelAt } from './cuts';
import { BIT, eyeY, FIT, hull, pivot, type Game, type Item, type Player } from './game';
import { gadgetSpot } from './gadgets';
import { RIDES, touches, type Ride } from './rides';
import { homeAt } from './ways';
import { hitSolid } from './world';

export interface Brain {
  skill: number;
  jumpAt: number;
  gx: number; gz: number;
  /** How high the goal is, when that matters: loot upstairs. */
  gy: number;
  kind: 'none' | 'land' | 'loot' | 'chest' | 'zone' | 'roam' | 'pad' | 'ride' | 'aid';
  loot: number;
  think: number;
  foe: number;
  saw: number;
  ex: number; ey: number;
  px: number; pz: number;
  check: number;
  /** Seconds until it looks for the door again, and the points it is walking through. */
  map: number; path: Array<[number, number]>;
  stuck: number;
  dodge: number;
  side: number;
  skip: Set<number>;
  until: number;
  smash: number;
  /** When it threw a wall up, against whom, and until when it stays put at the slit it sawed. */
  raised: number;
  mark: number;
  hold: number;
  /** What it is walking to or riding in, how long it has been held up at the wheel, and when it may drive again. */
  car: number; held: number; walk: number;
  /** Whom it is on its way to help up. */
  mate: number;
  /** When it may set down another contraption, until when it is pleased with itself, and its kills when it last looked. */
  rig: number; party: number; score: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const guns = (p: Player) => p.items.filter((i) => i?.k === 'gun').length;

function bestGun(p: Player, dist: number): number {
  let best = 0, score = 0;
  p.items.forEach((it, i) => {
    if (it?.k !== 'gun') return;
    const g = GUNS[it.id]!;
    if (!it.mag && !p.ammo[g.ammo]) return;
    let s = g.dmg * g.pellets * g.rate * (dist < g.near ? 1 : Math.max(0.05, 1 - (dist - g.near) / (g.far - g.near)));
    if (g.splash && dist < 9) s = 1;
    if (g.id === 'heron') s = dist > 45 ? 160 : 40;
    if (!it.mag) s *= 0.4;
    if (s > score) { score = s; best = i + 1; }
  });
  return best;
}
function cureSlot(p: Player): number {
  const want = (it: Item | null) => {
    if (it?.k !== 'cure') return false;
    const c = CURES[it.id]!;
    return (c.hp > 0 && p.hp < Math.min(c.cap, 70)) || (c.shield > 0 && p.shield < c.cap);
  };
  return p.items.findIndex(want) + 1;
}

/** Whoever a squad bot keeps close to: the first of its side still standing, people before bots. */
function leader(g: Game, p: Player): Player | null {
  if (g.size === 1) return null;
  const side = g.side(p).filter((q) => !q.down);
  const first = side.find((q) => !q.bot) ?? side[0];
  return first && first !== p ? first : null;
}
/** The nearest of its own on the ground with nobody seeing to them, if it is in any shape to go. */
function fallen(g: Game, p: Player): Player | null {
  if (g.size === 1 || p.mode === 'ferry' || p.mode === 'dive' || p.mode === 'kite') return null;
  const side = g.side(p);
  let best: Player | null = null, bd = 90;
  for (const q of side) {
    if (!q.down || side.some((h) => h !== p && h.helps === q.idx)) continue;
    // Too far to get there before they fade: leave it.
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < bd && d / 5.5 < (q.hp / 100) * WIND.last[Math.min(q.downs, 3) - 1]!) { bd = d; best = q; }
  }
  return best;
}
/** Take a shortcut, if there is one near enough to be worth the walk. */
function lift(g: Game, p: Player, b: Brain, pads = true): boolean {
  let bd = pads ? 90 : 70;
  if (g.time > b.walk) for (const r of g.world.rides) {
    const d = Math.hypot(r.x - p.x, r.z - p.z);
    if (d < bd && r.hp > RIDES[r.kind]!.hp * 0.4 && r.seats.every((k) => k < 0)) { bd = d; b.kind = 'ride'; b.car = r.id; b.gx = r.x; b.gz = r.z; }
  }
  if (bd > 55) bd = 55;
  if (pads && b.kind !== 'ride') for (const t of g.world.throwers) { const d = Math.hypot(t.x - p.x, t.z - p.z); if (t.kind === 1 && d < bd && Math.abs(t.y - p.y) < 6) { bd = d; b.kind = 'pad'; b.gx = t.x; b.gz = t.z; } }
  return b.kind === 'ride' || b.kind === 'pad';
}
function chooseGoal(g: Game, p: Player, b: Brain): void {
  b.gy = NaN;
  const hurt = fallen(g, p);
  if (hurt) { b.kind = 'aid'; b.mate = hurt.idx; b.gx = hurt.x; b.gy = hurt.y; b.gz = hurt.z; return; }
  if (b.kind === 'aid') b.kind = 'none';
  if (b.kind === 'ride') {
    const r = g.world.rides[b.car]!;
    if (r.hp > 0 && r.seats.includes(-1) && Math.hypot(r.x - p.x, r.z - p.z) < 60 && Math.hypot(r.vx, r.vz) < 3 && r.seats.every((k) => k < 0 || g.players[k]!.team === p.team)) { b.gx = r.x; b.gz = r.z; return; }
    b.kind = 'none';
  }
  const q = g.squall;
  const st = SQUALL[Math.min(q.stage, SQUALL.length - 1)]!;
  const toNext = Math.hypot(p.x - q.tx, p.z - q.tz) - q.tr;
  const time = q.closing ? q.left : q.left + st.close * 0.4;
  if (toNext > 0 && (q.closing || toNext / 5 > time - 15)) {
    if (b.kind !== 'zone' || Math.hypot(b.gx - q.tx, b.gz - q.tz) > q.tr) {
      const a = g.rand() * Math.PI * 2, d = Math.sqrt(g.rand()) * q.tr * 0.75;
      b.gx = q.tx + Math.cos(a) * d;
      b.gz = q.tz + Math.sin(a) * d;
      b.kind = 'zone';
      // A long way to go: something with wheels, or a vent, if one is close by.
      if (toNext > 75 && p.mode !== 'ride') lift(g, p, b);
    }
    return;
  }
  const need = guns(p) < 2;
  const room = p.items.includes(null);
  if (need || (room && g.rand() < 0.5)) {
    let bd = need ? 95 : 35;
    let found = false;
    const consider = (x: number, y: number, z: number, id: number, kind: 'loot' | 'chest') => {
      const d = Math.hypot(x - p.x, z - p.z) + Math.abs(y - p.y) * 4;
      if (d >= bd || b.skip.has(id) || (Math.abs(y - ground(x, z)) > 2 && !homeAt(g.world.island.homes, x, z)) || Math.hypot(x - q.x, z - q.z) > q.r) return;
      bd = d; b.gx = x; b.gz = z; b.gy = y; b.loot = id; b.kind = kind; found = true;
    };
    g.chests.forEach((c, i) => !c.open && consider(c.x, c.y, c.z, -1 - i, 'chest'));
    for (const d of g.drops.values()) if (d.loot.k === 'gun' || (d.loot.k === 'cure' && room)) consider(d.x, d.y, d.z, d.id, 'loot');
    if (found) return;
  }
  const lead = leader(g, p);
  if (lead && lead.mode === 'ride') {
    // Pile in with them.
    const r = g.world.rides[lead.ride]!, away = Math.hypot(r.x - p.x, r.z - p.z);
    b.gx = r.x; b.gz = r.z; b.kind = 'roam'; b.until = g.time + 1;
    if (away < 60 && r.seats.includes(-1) && Math.hypot(r.vx, r.vz) < 4) { b.kind = 'ride'; b.car = r.id; }
    return;
  }
  if (lead && lead.mode === 'ground') {
    // Stay within sight of your own.
    const a = p.idx * 2.4, away = Math.hypot(lead.x - p.x, lead.z - p.z);
    if (away > 16) { b.gx = lead.x + Math.cos(a) * 6; b.gz = lead.z + Math.sin(a) * 6; b.kind = 'roam'; b.until = g.time + 2; return; }
    if (!lead.bot && away < 12) { b.gx = p.x; b.gz = p.z; b.kind = 'roam'; return; }
  }
  if (b.kind === 'roam' && Math.hypot(b.gx - p.x, b.gz - p.z) > 6 && g.time < b.until) return;
  // Drift between districts inside the next eye; late on, circle its middle.
  const near = DISTRICTS.filter((d) => Math.hypot(d.x - q.tx, d.z - q.tz) < q.tr);
  const d = near.length && g.rand() < 0.7 ? near[Math.floor(g.rand() * near.length)]! : null;
  const a = g.rand() * Math.PI * 2, r = Math.sqrt(g.rand()) * (d ? d.r : q.tr * 0.8);
  b.gx = (d ? d.x : q.tx) + Math.cos(a) * r;
  b.gz = (d ? d.z : q.tz) + Math.sin(a) * r;
  b.kind = 'roam';
  b.until = g.time + 40;
  // Far enough to be worth the wheels.
  if (p.mode !== 'ride' && Math.hypot(b.gx - p.x, b.gz - p.z) > 110) lift(g, p, b, false);
}

function spot(g: Game, p: Player, b: Brain): void {
  const old = b.foe;
  let best = -1, bd = 32 + b.skill * 48;
  for (const o of g.players) {
    if (o.team === p.team || o.mode === 'out' || o.mode === 'ferry' || o.mode === 'dive') continue;
    // Anyone still standing is the bigger worry; only the hardened ones finish somebody off.
    const real = Math.hypot(o.x - p.x, o.y - p.y, o.z - p.z), d = real + (o.down ? 28 : 0);
    if (d >= bd || (o.down && (b.skill < 0.5 || real > 22))) continue;
    const ang = Math.abs(wrap(Math.atan2(-(o.x - p.x), -(o.z - p.z)) - p.yaw));
    const heard = o.idx === p.hurtBy && g.time - p.hurtAt < 4;
    if (ang > 1.2 && d > 9 && !heard) continue;
    if (!g.world.clear(p.x, eyeY(p), p.z, o.x, o.y + 1.2, o.z)) continue;
    bd = d; best = o.idx;
  }
  b.foe = best;
  if (best >= 0 && best !== old) { b.saw = g.time; b.ex = (g.rand() - 0.5) * 0.3; b.ey = (g.rand() - 0.5) * 0.12; }
}

/** Saw a slit in our own wall just where the line to them crosses it. True if there is one to shoot through. */
function slit(g: Game, p: Player, foe: Player): boolean {
  const up = { x: p.x, y: p.y, z: p.z, crouch: false }, from: Array<[number, number, number]> = [[p.x, eyeY(up), p.z], pivot(up, Math.atan2(-(foe.x - p.x), -(foe.z - p.z)))];
  let id = -1, cut = 0;
  for (const o of from) {
    const v = [foe.x - o[0], foe.y + 1.1 - o[1], foe.z - o[2]], l = Math.hypot(v[0]!, v[1]!, v[2]!) || 1, d: [number, number, number] = [v[0]! / l, v[1]! / l, v[2]! / l], w = g.world.aimed(o, d, FIT, (n) => n === p.idx);
    if (!w || w.piece !== 'wall' || (id >= 0 && w.id !== id)) continue;
    const t = hitSolid(w, ...o, ...d, 12);
    if (id < 0) { id = w.id; cut = w.cut; }
    cut |= 1 << panelAt(w, o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t);
  }
  return id >= 0 && g.order(p, { o: 'cut', id, cut, rise: 0 });
}
/** Shut in by our own wall: saw a gateway in it where we are heading. */
function wayOut(g: Game, p: Player): boolean {
  const o: [number, number, number] = [p.x, p.y + 1, p.z], d: [number, number, number] = [-Math.sin(p.yaw), 0, -Math.cos(p.yaw)], w = g.world.aimed(o, d, 1.8, (n) => n === p.idx);
  if (!w || w.piece !== 'wall' || doorways('wall', w.cut).length) return false;
  const t = hitSolid(w, ...o, ...d, 3), x = p.x + d[0] * t, z = p.z + d[2] * t, u = Math.max(0, Math.min(2, Math.round((w.x1 - w.x0 < 1 ? z - w.z0 : x - w.x0) - 1)));
  return g.order(p, { o: 'cut', id: w.id, cut: (3 << u) | (3 << (u + 4)), rise: 0 });
}

/** At the wheel: look along a fan of headings for the clearest one that still leads there. */
function drive(g: Game, p: Player, b: Brain, r: Ride, dt: number): void {
  const i = p.input, q = RIDES[r.kind]!, v = -Math.sin(r.yaw) * r.vx - Math.cos(r.yaw) * r.vz, far = Math.hypot(b.gx - r.x, b.gz - r.z), press = g.time - b.saw > 0.4 && !(p.prev & BIT.use) ? BIT.use : 0;
  const mates = r.seats.filter((k) => k >= 0 && k !== p.idx).length;
  b.think -= dt;
  if (b.think <= 0) { b.think = 0.7; const t = b.kind; b.kind = 'none'; chooseGoal(g, p, b); if (b.kind === 'none' || b.kind === 'ride' || b.kind === 'pad') b.kind = t; }
  i.slot = 0; i.pitch = 0;
  if (far < 16 || r.hp < q.hp * 0.25 || b.held > 7 || (g.time - p.hurtAt < 0.5 && Math.abs(v) < 5)) {
    b.walk = g.time + (b.held > 7 || r.hp < q.hp * 0.25 ? 25 : 8);
    i.mx = 0; i.mz = 0; i.bits = BIT.jump | (Math.abs(v) < 4 || g.time - p.hurtAt < 0.5 ? press : 0);
    return;
  }
  b.held = Math.abs(v) < 1.2 ? b.held + dt : Math.max(0, b.held - dt * 2);
  // Backing out of trouble, wheels the other way.
  if (b.dodge > 0) { b.dodge -= dt; i.mz = -1; i.mx = b.side; i.bits = 0; return; }
  if (b.held > 1.3) { b.dodge = 1.4; b.side = g.rand() < 0.5 ? 1 : -1; b.held += 0.6; }
  const want = Math.atan2(-(b.gx - r.x), -(b.gz - r.z)), reach = 9 + Math.abs(v) * 0.9;
  let best = 0, score = -1e9;
  for (const a of [0, -0.22, 0.22, -0.5, 0.5, -0.85, 0.85]) {
    const yaw = r.yaw + a, s = -Math.sin(yaw), c = -Math.cos(yaw);
    let clear = reach;
    for (const o of [-q.hw, q.hw]) clear = Math.min(clear, g.world.ray(r.x + c * -o, r.y + 0.75, r.z + s * o, s, Math.max(-0.3, Math.min(0.4, r.pitch)), c, reach, true).t);
    // Neither the sea nor a cliff.
    const x = r.x + s * Math.min(clear, 12), z = r.z + c * Math.min(clear, 12), y = ground(x, z);
    if (y < -0.3) clear *= 0.2;
    if (Math.abs(y - r.y) > 8) clear *= 0.4;
    const m = (clear / reach) * 3 - Math.abs(wrap(want - yaw)) * 0.9 - Math.abs(a) * 0.25;
    if (m > score) { score = m; best = a; }
  }
  const turn = Math.abs(best) > 0.01 ? best : Math.max(-0.4, Math.min(0.4, wrap(want - r.yaw)));
  i.yaw = r.yaw;
  i.mx = Math.max(-1, Math.min(1, -turn * 2.4));
  i.mz = Math.abs(turn) > 0.45 && v > 11 ? -0.4 : 1;
  i.bits = far > 90 && Math.abs(turn) < 0.12 && r.steam > 0.5 && b.skill > 0.3 ? BIT.sprint : 0;
  if (mates && Math.abs(v) < 0.6 && b.held < 0.2) i.mz = 0.6;
}
/** Set down whatever suits the moment. True while busy with it. */
function rig(g: Game, p: Player, b: Brain, calm: boolean): boolean {
  if (g.time < b.rig || !p.onFloor) return false;
  const home = homeAt(g.world.island.homes, p.x, p.z), kind = p.kit[3] && p.hp < 65 && calm ? 3 : p.kit[1] && b.kind === 'zone' && Math.hypot(b.gx - p.x, b.gz - p.z) > 130 && !home ? 1 : p.kit[0] && home && calm && g.rand() < 0.3 ? 0 : -1;
  if (kind < 0) { b.rig = g.time + 0.6 + g.rand(); return false; }
  const i = p.input, pitch = -0.6;
  i.piece = 5; i.mat = kind as 0 | 1 | 3; i.pitch = pitch; i.mx = i.mz = 0; i.bits = 0;
  const at = gadgetSpot(g.world, kind as 0 | 1 | 3, pivot(p, p.yaw), [-Math.sin(p.yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(p.yaw) * Math.cos(pitch)], p.y, p.yaw);
  if (!at) { b.rig = g.time + 1.5; return false; }
  if (Math.abs(p.pitch - pitch) < 0.02 && !(p.prev & BIT.fire)) {
    i.bits = BIT.fire;
    b.rig = g.time + 7;
    if (kind === 1) { b.kind = 'pad'; b.gx = at.x; b.gz = at.z; b.think = 3; }
    if (kind === 3) b.hold = g.time + 9;
  }
  return true;
}

export function thinkBot(g: Game, p: Player, b: Brain, dt: number): void {
  const i = p.input;
  i.piece = 0;
  let bits = 0;
  if (p.down) {
    // Crawl to whoever is nearest of its own; if somebody is already there, hold still for them.
    const side = g.side(p), near = side.filter((q) => !q.down).sort((q, r) => Math.hypot(q.x - p.x, q.z - p.z) - Math.hypot(r.x - p.x, r.z - p.z))[0], far = near ? Math.hypot(near.x - p.x, near.z - p.z) : 0;
    if (near) i.yaw += wrap(Math.atan2(-(near.x - p.x), -(near.z - p.z)) - i.yaw) * (1 - Math.exp(-dt * 4));
    i.pitch *= 0.9; i.mx = 0; i.bits = 0;
    i.mz = far > 1.4 && !side.some((q) => q.helps === p.idx) ? 1 : 0;
    return;
  }
  if (p.helps >= 0) {
    // See it through, unless it is about to be the next one down.
    const q = g.players[p.helps]!, run = g.time - p.hurtAt < 0.8 && p.hp + p.shield < 45 && q.aid < WIND.help - 1.2;
    i.yaw += wrap(Math.atan2(-(q.x - p.x), -(q.z - p.z)) - i.yaw) * (1 - Math.exp(-dt * 8));
    i.pitch *= 0.9; i.mx = 0; i.mz = run ? -1 : 0; i.bits = 0;
    return;
  }
  if (p.mode === 'ride') {
    const r = g.world.rides[p.ride]!, lead = leader(g, p);
    if (p.seat === 0) { if (lead && lead.mode === 'ride' && lead.ride === p.ride && !lead.bot && g.tick % 30 === 0) g.order(p, { o: 'seat' }); drive(g, p, b, r, dt); return; }
    b.think -= dt;
    if (b.think <= 0) { b.think = 0.4; spot(g, p, b); }
    const foe = b.foe >= 0 ? g.players[b.foe]! : null;
    i.mx = i.mz = 0; i.bits = 0;
    // Nobody left at the wheel: out, or take it if it is our side's to take.
    if (r.seats[0]! < 0 && Math.hypot(r.vx, r.vz) < 3 && !(p.prev & BIT.use) && (!lead || lead.mode !== 'ride')) { i.bits = BIT.use; return; }
    if (foe && foe.mode !== 'out') {
      const dx = foe.x - p.x, dz = foe.z - p.z, flat = Math.hypot(dx, dz), k = 1 - Math.exp(-dt * (6 + b.skill * 7)), h = hull(foe, foe.y);
      b.ex = b.ex * Math.exp(-dt * 2) + (g.rand() - 0.5) * 0.06; b.ey = b.ey * Math.exp(-dt * 2) + (g.rand() - 0.5) * 0.03;
      i.slot = bestGun(p, flat);
      i.yaw += wrap(Math.atan2(-dx, -dz) + b.ex - i.yaw) * k;
      i.pitch += (Math.atan2((h.lo + h.hi) / 2 - eyeY(p) - 0.2, flat) + b.ey - i.pitch) * k;
      if (i.slot && g.time - b.saw > 0.6 && g.rand() < 0.8) i.bits = BIT.fire | BIT.aim;
    } else { i.yaw += wrap(r.yaw - i.yaw) * 0.1; i.pitch *= 0.9; }
    return;
  }
  if (p.mode === 'ferry') {
    const lead = leader(g, p);
    i.bits = (lead ? lead.mode !== 'ferry' : g.ferryAt().k > b.jumpAt) ? BIT.jump : 0;
    return;
  }
  if (p.mode === 'dive' || p.mode === 'kite') {
    const lead = leader(g, p), mark = lead?.bot && lead.bot.kind === 'land' ? { x: lead.bot.gx, z: lead.bot.gz } : lead && !lead.bot ? lead : null;
    if (mark) { b.gx = mark.x + Math.cos(p.idx * 2.4) * 9; b.gz = mark.z + Math.sin(p.idx * 2.4) * 9; b.kind = 'land'; }
    if (b.kind === 'pad') { b.gx = g.squall.tx + Math.cos(p.idx) * g.squall.tr * 0.5; b.gz = g.squall.tz + Math.sin(p.idx) * g.squall.tr * 0.5; b.kind = 'zone'; }
    if (b.kind !== 'land' && b.kind !== 'zone') {
      // Aim for a district within gliding range, weighted by how much it pulls a crowd.
      let n = 0;
      const w = DISTRICTS.map((d) => { const far = Math.hypot(d.x - p.x, d.z - p.z); const v = far < 720 ? (DISTRICT_PULL[d.id] ?? 1) : 0; n += v; return v; });
      let r = g.rand() * n;
      const d = DISTRICTS[Math.max(0, w.findIndex((v) => (r -= v) <= 0))]!;
      const a = g.rand() * Math.PI * 2, q = Math.sqrt(g.rand()) * d.r;
      b.gx = n ? d.x + Math.cos(a) * q : p.x * 0.6;
      b.gz = n ? d.z + Math.sin(a) * q : p.z * 0.6;
      b.kind = 'land';
    }
    const far = Math.hypot(b.gx - p.x, b.gz - p.z);
    i.yaw = Math.atan2(-(b.gx - p.x), -(b.gz - p.z));
    i.pitch = far < 60 ? -1.1 : -0.2;
    i.mz = far > 4 ? 1 : 0;
    i.mx = 0;
    i.bits = 0;
    return;
  }

  b.think -= dt;
  if (b.think <= 0) {
    b.think = 0.35 + g.rand() * 0.2;
    if (b.kind === 'land') b.kind = 'none';
    if (b.kind === 'loot' && !g.drops.has(b.loot)) b.kind = 'none';
    if (b.kind === 'chest' && g.chests[-1 - b.loot]?.open) b.kind = 'none';
    spot(g, p, b);
    // Close to a mate on the ground, a distant enemy can wait.
    if (b.foe >= 0 && g.size > 1 && g.time - p.hurtAt > 1.5 && Math.hypot(g.players[b.foe]!.x - p.x, g.players[b.foe]!.z - p.z) > 45 && fallen(g, p)) b.foe = -1;
    if (b.foe < 0) chooseGoal(g, p, b);
    // A win deserves a flourish, if nobody is looking.
    if (p.kills > b.score) { b.score = p.kills; if (b.foe < 0 && g.rand() < 0.4 && g.order(p, { o: 'emote', n: 1 + Math.floor(g.rand() * 4) })) b.party = g.time + 2.6; }
  }
  if (g.time < b.party) { if (b.foe < 0 && g.time - p.hurtAt > 1) { i.mx = i.mz = 0; i.bits = 0; return; } b.party = 0; }

  if (b.raised) {
    // Behind the wall just thrown up: keep low for a moment, then make a slit and shoot back through it.
    const q = g.players[b.mark]!, t = g.time - b.raised;
    if (t < 1.05 - b.skill * 0.6 && q.mode !== 'out') { i.mx = i.mz = 0; i.bits = BIT.crouch; return; }
    b.raised = 0;
    if (q.mode !== 'out' && Math.hypot(q.x - p.x, q.z - p.z) < 90 && slit(g, p, q)) { b.foe = q.idx; b.saw = g.time; b.hold = g.time + 2 + b.skill * 2; b.think = 0.3; }
  }
  const foe = b.foe >= 0 ? g.players[b.foe]! : null;
  const inDust = Math.hypot(p.x - g.squall.x, p.z - g.squall.z) > g.squall.r;
  if (foe && foe.mode !== 'out' && !(inDust && g.time - p.hurtAt > 3)) {
    const dx = foe.x - p.x, dz = foe.z - p.z, flat = Math.hypot(dx, dz);
    const gun = bestGun(p, flat), shape = hull(foe, foe.y);
    i.slot = gun;
    // Aim settles towards the target; better players settle faster and tighter.
    const settle = Math.exp(-dt * (1.2 + b.skill * 3.2));
    b.ex = b.ex * settle + (g.rand() - 0.5) * (0.055 - b.skill * 0.035);
    b.ey = b.ey * settle + (g.rand() - 0.5) * (0.034 - b.skill * 0.022);
    const wantYaw = Math.atan2(-dx, -dz) + b.ex + (0.55 / Math.max(2, flat)), wantPitch = Math.atan2((shape.lo + shape.hi) / 2 + 0.12 - (eyeY(p) + 0.2), flat) + b.ey;
    const k = 1 - Math.exp(-dt * (7 + b.skill * 9));
    i.yaw += wrap(wantYaw - i.yaw) * k;
    i.pitch += (wantPitch - i.pitch) * k;
    if (g.rand() < dt * 0.9) b.side = -b.side;
    if (gun) {
      const it = p.items[gun - 1] as Extract<Item, { k: 'gun' }>;
      const def = GUNS[it.id]!;
      const ideal = def.pellets > 1 ? 5 : def.id === 'heron' ? 60 : 22;
      i.mx = b.side;
      i.mz = flat > ideal * 1.3 ? 0.8 : flat < ideal * 0.5 ? -0.7 : 0;
      if (flat > 14) bits |= BIT.aim;
      const ready = g.time - b.saw > 0.75 - b.skill * 0.5 && Math.abs(wrap(wantYaw - i.yaw)) < 0.12;
      if (ready && (def.auto ? g.rand() < 0.93 : !(p.prev & BIT.fire))) bits |= BIT.fire;
      if (g.rand() < dt * 0.35 * (0.4 + b.skill)) bits |= BIT.jump;
      // Hit from a distance: throw up a wall, once facing the right way for it to be any use.
      const mat = p.mats.findIndex((n) => n >= 10);
      if (mat >= 0 && flat > 8 && g.time - p.hurtAt < 0.6 && Math.abs(wrap(Math.atan2(-dx, -dz) - i.yaw)) < 0.3 && !p.buildCool && g.rand() < 0.12 + b.skill * 0.35) {
        i.piece = 1;
        i.mat = mat as 0 | 1 | 2;
        bits |= BIT.fire;
        if (b.skill > 0.3) { b.raised = g.time; b.mark = foe.idx; }
      } else if (g.time < b.hold) { i.mx = i.mz = 0; bits &= ~BIT.jump; }
    } else {
      // Nothing to shoot with: rush if close, otherwise get out of there.
      i.mx = b.side * 0.4;
      i.mz = 1;
      if (flat < 7) { if (flat < 2.6) bits |= BIT.fire; } else i.yaw = wrap(Math.atan2(dx, dz));
      bits |= BIT.sprint;
    }
    i.bits = bits;
    return;
  }

  const calm = g.time - p.hurtAt > 3;
  if (b.kind === 'aid') {
    const q = g.players[b.mate]!;
    if (!q.down) b.kind = 'none';
    else {
      b.gx = q.x; b.gy = q.y; b.gz = q.z; b.hold = 0;
      if (Math.hypot(q.x - p.x, q.z - p.z) < WIND.reach - 0.35 && Math.abs(q.y - p.y) < 1.4) { i.mx = i.mz = 0; i.bits = p.prev & BIT.use ? 0 : BIT.use; return; }
    }
  }
  if (g.time < b.hold && p.hp < 90 && calm && !inDust && !b.raised) { i.mx = i.mz = 0; i.bits = BIT.crouch; return; }
  if (b.kind !== 'aid' && rig(g, p, b, calm)) return;
  const cure = calm && !inDust && b.kind !== 'zone' && b.kind !== 'aid' ? cureSlot(p) : 0;
  if (cure) {
    i.slot = cure;
    i.mx = i.mz = 0;
    i.bits = BIT.fire | BIT.crouch;
    return;
  }
  const dx = b.gx - p.x, dz = b.gz - p.z, far = Math.hypot(dx, dz);
  b.map -= dt;
  const last = b.path[b.path.length - 1];
  if (b.map <= 0 || (last && (last[0] !== b.gx || last[1] !== b.gz) && b.map < 0.45)) {
    b.map = 0.7;
    b.path = g.paths.find(p.x, p.y, p.z, b.gx, b.gy, b.gz, g.time);
  }
  while (b.path.length > 1 && Math.hypot(b.path[0]![0] - p.x, b.path[0]![1] - p.z) < 0.7) b.path.shift();
  const by = b.path.length > 1 ? b.path[0]! : null, off = wrap((by ? Math.atan2(p.x - by[0], p.z - by[1]) : Math.atan2(-dx, -dz)) - i.yaw);
  i.yaw += off * (1 - Math.exp(-dt * (by ? 12 : 7)));
  i.pitch *= 0.9;
  i.mx = 0;
  const level = Number.isNaN(b.gy) || Math.abs(p.y - b.gy) < 1.6;
  i.mz = (far > 0.9 || (by && !level)) && !(by && Math.abs(off) > 0.9) ? 1 : 0;
  if (b.kind !== 'loot' && b.kind !== 'chest' && !by) bits |= BIT.sprint;
  if ((b.kind === 'loot' || b.kind === 'chest') && far < 1.9 && level) {
    if (!(p.prev & BIT.use)) bits |= BIT.use;
    if (far < 1) b.skip.add(b.loot), (b.kind = 'none');
  }
  if (b.kind === 'ride') { const r = g.world.rides[b.car]!; if (touches(r, p.x, p.z, 1) && !(p.prev & BIT.use)) { bits |= BIT.use; b.saw = g.time; b.held = 0; b.dodge = 0; b.kind = 'zone'; b.gx = g.squall.tx + Math.cos(p.idx) * g.squall.tr * 0.5; b.gz = g.squall.tz + Math.sin(p.idx) * g.squall.tr * 0.5; b.think = 1; } }
  // Under fire with nobody in sight: slide on.
  if (!calm && bits & BIT.sprint && p.slide <= 0 && b.skill > 0.35 && g.rand() < dt * 0.7) bits |= BIT.crouch;
  else if (p.slide > 0) bits |= BIT.crouch;
  // Right under it, or over it, with no stairs to be found: leave it.
  if (!level && far < 1.3 && !by) { b.skip.add(b.loot); b.kind = 'none'; }
  const slot = bestGun(p, 25);
  i.slot = slot;
  if (slot) { const it = p.items[slot - 1]; if (it?.k === 'gun' && it.mag < GUNS[it.id]!.mag * 0.5) bits |= BIT.reload; }

  b.check -= dt;
  if (b.check <= 0) {
    const moved = Math.hypot(p.x - b.px, p.z - b.pz);
    b.px = p.x; b.pz = p.z;
    b.check = 0.8;
    if (moved < 0.9 && i.mz) {
      b.stuck++;
      // A door of ours, or a wall of our own, is no reason to start swinging.
      const r = g.reach(p);
      if (wayOut(g, p) || (r && 'door' in r && !r.door.doors[r.k])) { b.stuck = 0; b.check = 0.5; b.hold = 0; if (!(p.prev & BIT.use)) i.bits = bits | BIT.use; return; }
      if (b.stuck === 2) g.paths.renew(p.x, p.z, g.time);
      if (b.stuck >= 2) b.smash = 3.2;
      else { b.dodge = 0.7; b.side = g.rand() < 0.5 ? 1 : -1; }
      if (b.stuck > 7) { b.skip.add(b.loot); b.kind = 'none'; b.stuck = 0; }
    } else if (moved > 2) b.stuck = 0;
  }
  if (b.smash > 0) {
    b.smash -= dt;
    i.slot = 0;
    i.pitch = -0.12;
    bits |= BIT.fire;
    bits &= ~BIT.sprint;
  } else if (b.dodge > 0) {
    b.dodge -= dt;
    i.mx = b.side;
    if (!(p.prev & BIT.jump)) bits |= BIT.jump;
  }
  i.bits = bits;
}
