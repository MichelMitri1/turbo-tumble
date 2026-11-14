/** Blockhollow enchanting checks: XP math, table offers, anvil, grindstone, drops and stacking rules. */
import assert from 'node:assert/strict';
import {
  xpToNext, xpForLevel, splitXp, ENCHANTS, ENCHANT_IDS, enchantLabel, enchantability, tableCosts, tableOffers, applyOffer, selectEnchants, seeded,
  anvil, grind, compatible, bonusDamage, protectionFactor, wears, fortuneOre, enchantRandomly, enchantWithLevels, repairMaterial, rarity, SHELF_OFFSETS, mobXp,
} from '../client/src/voxel/enchant';
import { durabilityOf, items, craft } from '../client/src/voxel/items';
import { B, mk, defs } from '../client/src/voxel/blocks';
import { insert, same, newFurnace, tickFurnace, type Slot } from '../client/src/voxel/inventory';
import { World } from '../client/src/voxel/world';
import { Sim } from '../client/src/voxel/sim';

// ── Experience curve (Java values) ─────────────────────────────────────────────────────────────
assert.equal(xpToNext(0), 7); assert.equal(xpToNext(15), 37); assert.equal(xpToNext(16), 42); assert.equal(xpToNext(30), 112); assert.equal(xpToNext(31), 121);
assert.equal(xpForLevel(30), 1395); assert.equal(xpForLevel(15), 315); assert.equal(xpForLevel(1), 7);
for (let l = 0; l < 60; l++) assert.equal(xpForLevel(l + 1) - xpForLevel(l), xpToNext(l), `level ${l}`);
assert.deepEqual(splitXp(30), [17, 7, 3, 3]); assert.equal(splitXp(1000).reduce((a, b) => a + b, 0), 1000);
assert.equal(mobXp('zombie'), 5); assert.equal(mobXp('blaze'), 10); assert(mobXp('cow') >= 1 && mobXp('cow') <= 3);

// ── Registry ───────────────────────────────────────────────────────────────────────────────────
assert.equal(ENCHANT_IDS.length, 42);
assert.equal(enchantLabel('sharpness', 5), 'Sharpness V'); assert.equal(enchantLabel('silk_touch', 1), 'Silk Touch'); assert.equal(enchantLabel('unbreaking', 1), 'Unbreaking I');
assert(!compatible('sharpness', 'smite')); assert(!compatible('silk_touch', 'fortune')); assert(!compatible('infinity', 'mending')); assert(!compatible('protection', 'fire_protection'));
assert(!compatible('depth_strider', 'frost_walker')); assert(!compatible('loyalty', 'riptide')); assert(!compatible('multishot', 'piercing')); assert(compatible('sharpness', 'looting'));
assert.equal(enchantability('golden_sword'), 22); assert.equal(enchantability('book'), 1); assert.equal(enchantability('diamond_chestplate'), 10); assert.equal(enchantability('shears'), 0);
assert(ENCHANTS.sharpness.anvil('diamond_axe') && !ENCHANTS.sharpness.table('diamond_axe'));
assert(ENCHANTS.thorns.anvil('iron_boots') && !ENCHANTS.thorns.table('iron_boots') && ENCHANTS.thorns.table('iron_chestplate'));

// ── Enchanting table ───────────────────────────────────────────────────────────────────────────
assert.equal(SHELF_OFFSETS.length, 32);
for (let seed = 0; seed < 400; seed++) {
  const [a, b, c] = tableCosts(seed, 15, 'diamond_sword');
  assert(a >= 2 && a <= 10 && b >= 6 && b <= 21 && c === 30, `seed ${seed}: ${a},${b},${c}`);
  const lone = tableCosts(seed, 0, 'iron_pickaxe'); assert(lone[2] <= 8);
}
assert.deepEqual(tableCosts(7, 15, 'stick'), [0, 0, 0]);
assert.deepEqual(tableOffers(1234, 15, 'diamond_sword'), tableOffers(1234, 15, 'diamond_sword'), 'offers are stable for a seed');
let sawMulti = false, sawBook = false;
for (let seed = 0; seed < 300; seed++) {
  for (const o of tableOffers(seed, 15, 'diamond_pickaxe')) {
    if (!o.cost) continue;
    const ids = Object.keys(o.enchants);
    assert(ids.length >= 1 && o.clue && ids.includes(o.clue));
    for (const id of ids) { assert(!ENCHANTS[id].treasure, `${id} is treasure`); assert(ENCHANTS[id].table('diamond_pickaxe'), `${id} not for pickaxes`); }
    for (const x of ids) for (const y of ids) if (x !== y) assert(compatible(x, y), `${x}+${y}`);
    if (ids.length > 1) sawMulti = true;
  }
  const book = tableOffers(seed, 15, 'book')[2];
  if (book.cost) { const out = applyOffer({ id: 'book', n: 1 }, book); assert.equal(out.id, 'enchanted_book'); sawBook = true; }
}
assert(sawMulti && sawBook);
for (let i = 0; i < 200; i++) { const e = selectEnchants(seeded(i), 'bow', 30); for (const id of Object.keys(e)) assert(ENCHANTS[id].table('bow')); }

// ── Anvil ──────────────────────────────────────────────────────────────────────────────────────
const dur = durabilityOf;
// Combining two Sharpness IV swords → Sharpness V.
let r = anvil({ id: 'diamond_sword', n: 1, e: { sharpness: 4 } }, { id: 'diamond_sword', n: 1, e: { sharpness: 4 } }, undefined, false, dur);
assert.equal(r.out?.e?.sharpness, 5); assert.equal(r.cost, 5); assert.equal(r.out?.r, 1);
// A book halves the rarity multiplier; Mending (weight 2 → ×4, book ×2).
r = anvil({ id: 'iron_pickaxe', n: 1 }, { id: 'enchanted_book', n: 1, e: { mending: 1 } }, undefined, false, dur);
assert.equal(r.out?.e?.mending, 1); assert.equal(r.cost, 2);
// Incompatible enchantments are rejected (+1 each); nothing applicable → no result.
assert.equal(anvil({ id: 'diamond_sword', n: 1, e: { sharpness: 1 } }, { id: 'enchanted_book', n: 1, e: { smite: 3 } }, undefined, false, dur).out, null);
// Book on wrong item.
assert.equal(anvil({ id: 'diamond_helmet', n: 1 }, { id: 'enchanted_book', n: 1, e: { sharpness: 3 } }, undefined, false, dur).out, null);
// Material repair: 25% per unit, cost one level per unit.
r = anvil({ id: 'diamond_pickaxe', n: 1, d: 1000 }, { id: 'diamond', n: 5 }, undefined, false, dur);
assert.equal(r.used, 3); assert.equal(r.cost, 3); assert.equal(r.out?.d, undefined);
assert.equal(repairMaterial('wooden_sword'), '#planks'); assert.equal(anvil({ id: 'wooden_sword', n: 1, d: 30 }, { id: 'birch_planks', n: 1 }, undefined, false, dur).out?.d, 16);
// Same-item repair adds 12% bonus.
r = anvil({ id: 'iron_sword', n: 1, d: 200 }, { id: 'iron_sword', n: 1, d: 200 }, undefined, false, dur);
assert.equal(r.out?.d, 250 - (50 + 50 + 30)); assert.equal(r.cost, 2);
// Rename only: costs 1 and keeps prior work.
r = anvil({ id: 'diamond_sword', n: 1, r: 3 }, null, 'Edge', false, dur);
assert.equal(r.out?.name, 'Edge'); assert.equal(r.cost, 4); assert.equal(r.out?.r, 3);
// Too expensive in survival; creative is exempt.
r = anvil({ id: 'diamond_sword', n: 1, e: { sharpness: 4 }, r: 31 }, { id: 'diamond_sword', n: 1, e: { sharpness: 4 }, r: 31 }, undefined, false, dur);
assert(r.tooExpensive && !r.out);
assert(anvil({ id: 'diamond_sword', n: 1, e: { sharpness: 4 }, r: 31 }, { id: 'diamond_sword', n: 1, e: { sharpness: 4 }, r: 31 }, undefined, true, dur).out);
// Rename alone is capped at 39.
assert.equal(anvil({ id: 'diamond_sword', n: 1, r: 63 }, null, 'X', false, dur).cost, 39);
// Two books combine.
assert.equal(anvil({ id: 'enchanted_book', n: 1, e: { efficiency: 4 } }, { id: 'enchanted_book', n: 1, e: { efficiency: 4 } }, undefined, false, dur).out?.e?.efficiency, 5);
// Nothing to do → nothing out.
assert.equal(anvil({ id: 'diamond_sword', n: 1 }, { id: 'diamond_sword', n: 1 }, undefined, false, dur).out, null);

// ── Grindstone ─────────────────────────────────────────────────────────────────────────────────
let g = grind({ id: 'diamond_sword', n: 1, e: { sharpness: 5, vanishing_curse: 1 }, r: 7 }, null, dur, () => 0);
assert.deepEqual(g.out?.e, { vanishing_curse: 1 }); assert.equal(g.out?.r, undefined); assert.equal(g.xp, Math.ceil(ENCHANTS.sharpness.min(5) / 2));
g = grind({ id: 'enchanted_book', n: 1, e: { looting: 3 } }, null, dur, () => 0.99); assert.deepEqual(g.out, { id: 'book', n: 1 }); assert.equal(g.xp, ENCHANTS.looting.min(3));
g = grind({ id: 'iron_pickaxe', n: 1, d: 200 }, { id: 'iron_pickaxe', n: 1, d: 200 }, dur); assert.equal(g.out?.d, 250 - (50 + 50 + 12));
assert.equal(grind({ id: 'iron_pickaxe', n: 1 }, null, dur).out, null);
assert.equal(grind({ id: 'iron_pickaxe', n: 1 }, { id: 'iron_axe', n: 1 }, dur).out, null);

// ── Combat / protection / durability ───────────────────────────────────────────────────────────
assert.equal(bonusDamage({ id: 'diamond_sword', n: 1, e: { sharpness: 5 } }, 'cow'), 3);
assert.equal(bonusDamage({ id: 'diamond_sword', n: 1, e: { smite: 5 } }, 'zombie'), 12.5); assert.equal(bonusDamage({ id: 'diamond_sword', n: 1, e: { smite: 5 } }, 'creeper'), 0);
assert.equal(bonusDamage({ id: 'diamond_sword', n: 1, e: { bane_of_arthropods: 2 } }, 'spider'), 5);
const P4 = { id: 'diamond_helmet', n: 1, e: { protection: 4 } };
assert.equal(protectionFactor([P4, P4, P4, P4], 'zombie'), 16); assert.equal(protectionFactor([P4, P4, P4, P4, P4, P4], 'zombie'), 20);
assert.equal(protectionFactor([{ id: 'iron_boots', n: 1, e: { feather_falling: 4 } }], 'fall'), 12); assert.equal(protectionFactor([{ id: 'iron_boots', n: 1, e: { feather_falling: 4 } }], 'zombie'), 0);
assert.equal(protectionFactor([{ id: 'iron_chestplate', n: 1, e: { blast_protection: 4 } }], 'explosion'), 8);
assert.equal(protectionFactor([P4], 'void'), 0);
let worn = 0; const r3 = seeded(5); for (let i = 0; i < 4000; i++) if (wears({ id: 'iron_pickaxe', n: 1, e: { unbreaking: 3 } }, false, r3)) worn++;
assert(worn > 850 && worn < 1150, `unbreaking III wear ${worn}/4000`);
let fo = 0; const r4 = seeded(9); for (let i = 0; i < 4000; i++) fo += fortuneOre(3, r4); assert(Math.abs(fo / 4000 - 2.2) < 0.1, `fortune III avg ${fo / 4000}`);

// ── Loot helpers ───────────────────────────────────────────────────────────────────────────────
for (let i = 0; i < 200; i++) {
  const b = enchantRandomly(seeded(i), { id: 'book', n: 1 }); assert.equal(b.id, 'enchanted_book'); assert.equal(Object.keys(b.e!).length, 1);
  const [[id, l]] = Object.entries(b.e!); assert(l >= 1 && l <= ENCHANTS[id].max);
  const s = enchantRandomly(seeded(i), { id: 'iron_boots', n: 1 }); for (const k of Object.keys(s.e ?? {})) assert(ENCHANTS[k].anvil('iron_boots'), k);
  const e = enchantWithLevels(seeded(i), { id: 'diamond_chestplate', n: 1 }, 30, true); for (const k of Object.keys(e.e ?? {})) assert(ENCHANTS[k].anvil('diamond_chestplate'), k);
}
assert.equal(rarity({ id: 'diamond_sword', n: 1, e: { sharpness: 1 } }), 'rare'); assert.equal(rarity({ id: 'enchanted_book', n: 1, e: { sharpness: 1 } }), 'uncommon'); assert.equal(rarity({ id: 'stone', n: 1 }), 'common');

// ── Stacking: enchanted / renamed items never merge ────────────────────────────────────────────
const slots: Slot[] = Array(4).fill(null);
insert(slots, { id: 'enchanted_book', n: 1, e: { mending: 1 } }); insert(slots, { id: 'enchanted_book', n: 1, e: { unbreaking: 3 } });
assert.equal(slots.filter(Boolean).length, 2); assert.deepEqual(slots[0]!.e, { mending: 1 });
insert(slots, { id: 'stone', n: 10, name: 'Fancy' }); insert(slots, { id: 'stone', n: 10 }); assert.equal(slots.filter(Boolean).length, 4);
assert(!same({ id: 'stone', n: 1, name: 'A' }, { id: 'stone', n: 1 })); assert(same({ id: 'stone', n: 1 }, { id: 'stone', n: 3 }));

// ── Recipes and items that enchanting depends on ───────────────────────────────────────────────
assert.equal(craft([null, 'book', null, 'diamond', 'obsidian', 'diamond', 'obsidian', 'obsidian', 'obsidian'], 3)?.id, 'enchanting_table');
assert.equal(craft(['iron_block', 'iron_block', 'iron_block', null, 'iron_ingot', null, 'iron_ingot', 'iron_ingot', 'iron_ingot'], 3)?.id, 'anvil');
assert.equal(craft(['paper', 'paper', 'paper', 'leather'], 2)?.id, 'book');
for (const k of ['enchanting_table', 'anvil', 'chipped_anvil', 'damaged_anvil', 'grindstone', 'bookshelf', 'experience_bottle', 'lapis']) assert(items[k], k);
assert(!items.frosted_ice);

// ── Drops: Silk Touch, Fortune, bookshelves ────────────────────────────────────────────────────
const w = new World('enchant-test'), sim = new Sim(w, { drop() {}, falling() {}, sound() {}, particles() {}, primeTnt() {}, blast() {}, removed() {} });
sim.rand = seeded(3);
assert.deepEqual(sim.dropsFor(mk(B.bookshelf), 'axe', 1), [{ id: 'book', n: 3 }]);
assert.deepEqual(sim.dropsFor(mk(B.bookshelf), 'axe', 1, { silk: true }), [{ id: 'bookshelf', n: 1 }]);
assert.deepEqual(sim.dropsFor(mk(B.diamond_ore), 'pickaxe', 4, { silk: true }), [{ id: 'diamond_ore', n: 1 }]);
assert.deepEqual(sim.dropsFor(mk(B.glass), 'pickaxe', 1, { silk: true }), [{ id: 'glass', n: 1 }]);
assert.deepEqual(sim.dropsFor(mk(B.diamond_ore), 'pickaxe', 1, { silk: true }), [], 'silk touch still needs the harvest tier');
let diamonds = 0; for (let i = 0; i < 2000; i++) diamonds += sim.dropsFor(mk(B.diamond_ore), 'pickaxe', 4, { fortune: 3 })[0].n;
assert(Math.abs(diamonds / 2000 - 2.2) < 0.15, `fortune III diamonds ${diamonds / 2000}`);
let flint = 0; for (let i = 0; i < 400; i++) if (sim.dropsFor(mk(B.gravel), 'shovel', 1, { fortune: 3 })[0].id === 'flint') flint++;
assert.equal(flint, 400);
assert.equal(defs[B.frosted_ice].key, 'frosted_ice'); assert(defs[B.chipped_anvil].gravity);

// ── Furnace experience ─────────────────────────────────────────────────────────────────────────
const f = newFurnace(); f.slots = [{ id: 'raw_iron', n: 2 }, { id: 'coal', n: 1 }, null];
for (let i = 0; i < 420; i++) tickFurnace(f);
assert.equal(f.slots[2]?.n, 2); assert(Math.abs((f.xp ?? 0) - 1.4) < 1e-9, `furnace xp ${f.xp}`);

console.log(`Enchanting checks passed: ${ENCHANT_IDS.length} enchantments, XP curve, table offers, anvil/grindstone rules, Silk Touch/Fortune drops, stacking and furnace XP.`);
