/** Blockhollow crossbow / trident / mace checks: Java numbers, recipes, enchantment rules, loot. */
import assert from 'node:assert/strict';
import {
  crossbowChargeTicks, crossbowStage, crossbowArrowDamage, multishotDir, MULTISHOT_ANGLES, riptideSpeed, loyaltyPull,
  smashDamage, smashKnockback, windBurstLaunch, mobArmorDamage, drownedTridentDrop, DROWNED_TRIDENT_SPAWN, TRIDENT_THROW_DAMAGE,
} from '../client/src/voxel/combat';
import { ENCHANTS, bonusDamage, anvil, tableOffers, enchantability, compatible, AQUATIC } from '../client/src/voxel/enchant';
import { durabilityOf, items, craft } from '../client/src/voxel/items';
import { plain } from '../client/src/voxel/inventory';
import { fillLoot } from '../client/src/voxel/loot';

// ── Crossbow ───────────────────────────────────────────────────────────────────────────────────
assert.equal(crossbowChargeTicks(0), 25); assert.equal(crossbowChargeTicks(1), 20); assert.equal(crossbowChargeTicks(3), 10); assert.equal(crossbowChargeTicks(5), 0);
assert.equal(crossbowStage(1, 0), 0); assert.equal(crossbowStage(15, 0), 1); assert.equal(crossbowStage(25, 0), 2); assert.equal(crossbowStage(10, 3), 2);
for (let i = 0; i < 200; i++) { const d = crossbowArrowDamage(); assert(d >= 7 && d <= 11, `crossbow damage ${d}`); }
assert.deepEqual(MULTISHOT_ANGLES, [0, -10, 10]);
// Straight ahead stays the look vector; ±10° spread is about the camera's up axis even when aiming steeply.
for (const [yaw, pitch] of [[0, 0], [1.2, 0.6], [-2.4, -0.9]]) {
  const look = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)], c = multishotDir(yaw, pitch, 0);
  c.forEach((v, i) => assert(Math.abs(v - look[i]) < 1e-9));
  for (const deg of [-10, 10]) {
    const d = multishotDir(yaw, pitch, deg), dot = d[0] * look[0] + d[1] * look[1] + d[2] * look[2];
    assert(Math.abs(Math.hypot(...d) - 1) < 1e-9); assert(Math.abs(Math.acos(Math.min(1, dot)) * 180 / Math.PI - 10) < 1e-6);
  }
}
assert(durabilityOf('crossbow') === 465);
const g = (rows: (string | null)[]): string | null => craft(rows, 3)?.id ?? null;
assert.equal(g(['stick', 'iron_ingot', 'stick', 'string', 'tripwire_hook', 'string', null, 'stick', null]), 'crossbow');
assert.equal(g(['stick', 'iron_ingot', 'stick', 'string', 'string', 'string', null, 'stick', null]), null, 'the old hook-less recipe is gone');
assert(!plain({ id: 'crossbow', n: 1, ch: 1 }), 'a loaded crossbow never merges');
assert(items.crossbow_arrow.hidden && items.crossbow_pulling_2.hidden && !items.crossbow.hidden);

// ── Trident ────────────────────────────────────────────────────────────────────────────────────
assert.equal(TRIDENT_THROW_DAMAGE, 8); assert.equal(items.trident.tool?.damage, 9); assert.equal(durabilityOf('trident'), 250);
assert.equal(riptideSpeed(1), 1.5); assert.equal(riptideSpeed(3), 3); assert(Math.abs(loyaltyPull(3) - 0.15) < 1e-12);
assert(AQUATIC.has('cod') && AQUATIC.has('guardian') && !AQUATIC.has('drowned'));
assert.equal(bonusDamage({ id: 'trident', n: 1, e: { impaling: 5 } }, 'guardian'), 12.5);
assert.equal(bonusDamage({ id: 'trident', n: 1, e: { impaling: 5 } }, 'zombie'), 0);
assert(!compatible('loyalty', 'riptide') && !compatible('channeling', 'riptide') && compatible('loyalty', 'channeling'));
assert.equal(DROWNED_TRIDENT_SPAWN, 0.0625); assert(Math.abs(drownedTridentDrop(0) - 0.085) < 1e-12 && Math.abs(drownedTridentDrop(3) - 0.115) < 1e-12);

// ── Mace ───────────────────────────────────────────────────────────────────────────────────────
assert.equal(items.mace.tool?.damage, 6); assert.equal(durabilityOf('mace'), 500); assert(Math.abs(items.mace.tool!.cooldown - 1 / 0.6) < 1e-9);
assert.equal(g([null, 'heavy_core', null, null, 'breeze_rod', null, null, null, null]), 'mace');
assert.equal(smashDamage(1.5), 0); assert.equal(smashDamage(2), 8); assert.equal(smashDamage(3), 12); assert.equal(smashDamage(8), 22); assert.equal(smashDamage(10), 24);
assert.equal(smashDamage(10, 5), 24 + 25, 'Density V: +0.5/block/level');
assert.equal(smashKnockback(3.5, 4), 0); assert(Math.abs(smashKnockback(0.5, 4) - 2.1) < 1e-9); assert(Math.abs(smashKnockback(0.5, 6) - 4.2) < 1e-9);
assert(windBurstLaunch(1) < windBurstLaunch(2) && windBurstLaunch(2) < windBurstLaunch(3) && windBurstLaunch(0) === 0);
assert.equal(enchantability('mace'), 15);
// Mace takes Density/Breach/Wind Burst plus Smite, Bane and Fire Aspect, but never Sharpness, Looting or Sweeping Edge.
for (const id of ['density', 'breach', 'wind_burst', 'smite', 'bane_of_arthropods', 'fire_aspect', 'unbreaking', 'mending']) assert(ENCHANTS[id].anvil('mace'), id);
for (const id of ['sharpness', 'looting', 'sweeping_edge', 'knockback']) assert(!ENCHANTS[id].anvil('mace'), id);
assert(!compatible('density', 'breach') && !compatible('density', 'smite') && compatible('density', 'wind_burst'));
const dur = (id: string): number => durabilityOf(id);
const book = anvil({ id: 'mace', n: 1 }, { id: 'enchanted_book', n: 1, e: { density: 5, wind_burst: 3, sharpness: 5 } }, undefined, false, dur);
assert.deepEqual(book.out?.e, { density: 5, wind_burst: 3 }, 'sharpness is dropped from the mace');
for (let seed = 1; seed < 60; seed++) for (const o of tableOffers(seed * 7919, 15, 'mace')) for (const id of Object.keys(o.enchants)) assert(['density', 'breach', 'unbreaking'].includes(id), `table offered ${id} for a mace`);
// Natural armor of the zombie family, and Breach cutting through it.
assert.equal(mobArmorDamage('skeleton', 10), 10);
assert(mobArmorDamage('zombie', 2) < 2 && Math.abs(mobArmorDamage('zombie', 10) - 10 * (1 - 0.4 / 25)) < 1e-9);
assert(mobArmorDamage('zombie', 10, 4) > mobArmorDamage('zombie', 10, 1) && mobArmorDamage('zombie', 10, 4) < 10);

// ── Loot: heavy cores and breeze rods (stand-ins until trial chambers exist) ─────────────────────
let cores = 0, rods = 0;
for (let i = 0; i < 400; i++) { let s = i * 2654435761 >>> 0; const r = (): number => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296); for (const st of fillLoot('ancient_city', r, (id) => !!items[id])) { if (st?.id === 'heavy_core') cores++; if (st?.id === 'breeze_rod') rods++; } }
assert(cores > 0 && rods > 0, `ancient city cores ${cores} rods ${rods}`);

console.log(`Weapon checks passed: crossbow charge/multishot/damage/recipe, trident riptide/loyalty/impaling, mace smash/density/breach/wind burst, drowned odds, loot (${cores} cores, ${rods} rods in 400 chests).`);
