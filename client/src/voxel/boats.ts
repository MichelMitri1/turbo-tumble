/**
 * Boats, with Java Edition's numbers. A boat is a Mob of kind 'boat' whose variant is its wood, so it
 * saves, syncs in realms and is mounted like a horse. The rider steers it: W/S paddle, A/D turn.
 * Momentum is 0.9 afloat and in the air; on land it is the block's slipperiness, so ice is fast.
 */
import { move } from './physics';
import { B, defs, mk, isWaterlike } from './blocks';
import type { Mob, EntityHost } from './entities';
import { BOAT_WOODS } from './wood-kinds';
import { seat } from './creatures';

export { BOAT_WOODS };
export const boatId = (wood: string): string => `${wood}_boat`;
/** The wood of a boat item, or null if the item isn't a boat. */
export const boatWood = (id: string | undefined | null): string | null => {
  if (!id?.endsWith('_boat')) return null;
  const w = id.slice(0, -5);
  return (BOAT_WOODS as readonly string[]).includes(w) ? w : null;
};
/** How deep the hull sits below the water's surface. */
const DRAFT = 0.08;
/** Health 4: a punch takes 1 and the boat mends slowly, so it takes about six quick punches (one good sword hit). */
export const BOAT_HP = 4;
const SLIP: Record<string, number> = { ice: 0.98, packed_ice: 0.98, frosted_ice: 0.98, blue_ice: 0.989, slime_block: 0.8 };
const DEG = Math.PI / 180;

/** Top of the water around the hull's centre (the surface above it when sunk), or null on land. */
function waterTop(h: EntityHost, x: number, y: number, z: number): number | null {
  const w = h.world, X = Math.floor(x), Z = Math.floor(z), y0 = Math.floor(y);
  let Y = -1;
  for (let k = y0 - 1; k <= y0 + 1; k++) if (isWaterlike(w.id(X, k, Z))) { Y = k; break; }
  if (Y < 0) return null;
  for (let n = 0; n < 16 && isWaterlike(w.id(X, Y + 1, Z)); n++) Y++;
  return Y + 0.9;
}
/** Average slipperiness of the blocks under the hull (0.6 for ordinary ground). */
function landSlip(h: EntityHost, m: Mob): number {
  const b = m.body, r = b.w / 2 - 0.05, y = Math.floor(b.y - 0.1);
  let s = 0;
  for (const [ox, oz] of [[-r, -r], [r, -r], [-r, r], [r, r]]) s += SLIP[defs[h.world.id(Math.floor(b.x + ox), y, Math.floor(b.z + oz))].key] ?? 0.6;
  return s / 4;
}

export function tickBoat(m: Mob, h: EntityHost): void {
  const b = m.body, c = m.ctrl;
  m.age++; m.pYaw = m.yaw; m.pAmt = m.amt; m.pSwing = m.swing;
  if (m.hurtTime > 0) m.hurtTime--;
  if (m.hp < BOAT_HP) m.hp = Math.min(BOAT_HP, m.hp + 0.03);
  if (!h.world.ready(b.x, b.z)) return;
  b.px = b.x; b.py = b.y; b.pz = b.z;
  const top = waterTop(h, b.x, b.y, b.z), afloat = top !== null && b.y < top + 0.05, sunk = top !== null && top - b.y > 0.75;
  const mom = afloat || !b.onGround ? 0.9 : landSlip(h, m);
  b.vx *= mom; b.vz *= mom; m.spin *= mom;
  // Paddling: only a rider can row.
  let push = 0;
  if (m.rider) {
    m.spin += c.str * DEG;
    if (c.str && !c.fwd) push += 0.005;
    if (c.fwd > 0) push += 0.04; else if (c.fwd < 0) push -= 0.005;
  }
  m.yaw += m.spin;
  b.vx += Math.sin(m.yaw) * push; b.vz += Math.cos(m.yaw) * push;
  if (afloat) {
    // Bob up to float with the hull just under the surface; a sunk boat rises.
    const want = top - DRAFT;
    b.vy = sunk ? Math.min(0.2, b.vy + 0.06) : Math.max(-0.2, Math.min(0.12, b.vy * 0.4 + (want - b.y) * 0.25));
  } else { b.vy = (b.vy - 0.04) * 0.98; }
  b.step = 0.5;
  const fall = b.fallDist, wasGround = b.onGround;
  move(h.world, b, b.vx, b.vy, b.vz);
  // Java: a boat that falls more than 3 blocks onto land breaks into planks and sticks.
  if (b.onGround && !wasGround && !afloat && fall > 3 && !b.inWater) { wreck(m, h, true); return; }
  if (b.onGround || afloat) b.fallDist = 0;
  if (b.inLava) { wreck(m, h, false); return; }
  // Paddle animation and splashes.
  const moving = m.rider && (c.fwd !== 0 || c.str !== 0);
  m.amt += ((moving ? 1 : 0) - m.amt) * 0.2;
  if (moving) m.swing += c.fwd < 0 ? -0.35 : 0.35;
  if (moving && afloat && m.age % 14 === 0) { h.sound.play('splash', b.x, b.y, b.z, 0.18, 1.3); h.particles.splash(b.x, top!, b.z, 3); }
  if (m.rider) seat(m, h);
}

/** A hit: the boat rocks; enough quick hits (or one strong one, or any in creative) break it. */
export function hurtBoat(m: Mob, h: EntityHost, dmg: number): boolean {
  if (m.dead || m.hurtTime > 6) return false;
  m.hurtTime = 10; m.hp -= Math.max(1, dmg);
  h.sound.block('wood', 'hit', m.body.x, m.body.y, m.body.z);
  if (m.hp < 0 || h.player.creative) wreck(m, h, false, !h.player.creative);
  return true;
}

/** Break the boat: it drops itself, or 3 planks and 2 sticks after a crash. */
function wreck(m: Mob, h: EntityHost, crash: boolean, drop = true): void {
  const b = m.body, wood = m.variant ?? 'oak', planks = B[`${wood}_planks`] ?? B.oak_planks;
  m.dead = true; m.hp = 0;
  h.particles.blockHit(b.x, b.y + 0.3, b.z, mk(planks), 16, 0.7);
  h.sound.block('wood', 'break', b.x, b.y, b.z);
  if (!drop) return;
  const x = Math.floor(b.x), y = Math.floor(b.y + 0.3), z = Math.floor(b.z);
  if (crash) { h.sim.hooks.drop(x, y, z, { id: `${wood}_planks`, n: 3 }); h.sim.hooks.drop(x, y, z, { id: 'stick', n: 2 }); }
  else h.sim.hooks.drop(x, y, z, { id: boatId(wood), n: 1 });
}

/** Where a boat goes for a click (on water, or on top of a block), or null. */
export function boatSpot(h: EntityHost, hit: { x: number; y: number; z: number; v: number; face: number; px: number; py: number; pz: number }): [number, number, number] | null {
  const w = h.world, id = hit.v >> 4;
  let x = hit.px, z = hit.pz, y: number;
  if (isWaterlike(id)) { y = (waterTop(h, hit.x + 0.5, hit.y + 0.5, hit.z + 0.5) ?? hit.y + 0.9) - DRAFT; x = Math.min(hit.x + 0.95, Math.max(hit.x + 0.05, x)); z = Math.min(hit.z + 0.95, Math.max(hit.z + 0.05, z)); }
  else if (hit.face === 2) y = hit.y + 1;
  else return null;
  for (const dy of [0.1, 0.9]) if (defs[w.id(Math.floor(x), Math.floor(y + dy), Math.floor(z))].solid) return null;
  return [x, y, z];
}
