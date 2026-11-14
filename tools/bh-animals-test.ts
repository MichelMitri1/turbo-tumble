/** Blockhollow animal & villager rules: Java breeding foods, taming odds, horse genetics, colours, trades, spawns. */
import assert from 'node:assert/strict';
import {
  ANIMAL_KINDS, ANIMAL_STATS, BREED_FOOD, TAME, LOVE_TICKS, BREED_COOLDOWN, BABY_AGE, feedBaby, breedXp, offspring, mountTames, rollHorse, breedHorse, rideSpeed, jumpHeight,
  sheepColor, lambColor, rabbitVariant, wolfVariant, frogVariant, axolotlBaby, WORKSTATIONS, PROFESSIONS, LEVEL_XP, levelFor, levelOffers, traderOffers, TRADES, restock, price, bookOffer,
  landSpawns, waterSpawns, pickSpawn, hostileVariant, traderChance, covers,
} from '../client/src/voxel/animals';
import { items, craft } from '../client/src/voxel/items';
import { mobXp, ENCHANTS, UNDEAD, AQUATIC } from '../client/src/voxel/enchant';
import { defs } from '../client/src/voxel/blocks';

const seq = (vals: number[]): (() => number) => { let i = 0; return () => vals[i++ % vals.length]; };
// ── Breeding ───────────────────────────────────────────────────────────────────────────────────
assert.equal(LOVE_TICKS, 600); assert.equal(BREED_COOLDOWN, 6000); assert.equal(BABY_AGE, -24000);
assert.equal(feedBaby(-24000), -21600, 'feeding skips 10% of the remaining growth');
assert.deepEqual(BREED_FOOD.cow, ['wheat']); assert(BREED_FOOD.pig.includes('carrot') && BREED_FOOD.pig.includes('beetroot'));
assert(BREED_FOOD.chicken.includes('wheat_seeds') && BREED_FOOD.rabbit.includes('dandelion') && BREED_FOOD.llama[0] === 'hay_block' && BREED_FOOD.panda[0] === 'bamboo_item');
assert(BREED_FOOD.turtle[0] === 'seagrass' && BREED_FOOD.frog[0] === 'slime_ball' && BREED_FOOD.camel[0] === 'cactus' && BREED_FOOD.armadillo[0] === 'spider_eye' && BREED_FOOD.axolotl[0] === 'tropical_fish_bucket');
assert(BREED_FOOD.wolf.includes('rotten_flesh') && !BREED_FOOD.wolf.includes('cod'));
assert.equal(offspring('horse', 'donkey'), 'mule'); assert.equal(offspring('donkey', 'horse'), 'mule'); assert.equal(offspring('mule', 'mule'), null);
assert.equal(offspring('cow', 'pig'), null); assert.equal(offspring('trader_llama', 'llama'), 'llama');
for (let i = 0; i < 200; i++) { const x = breedXp(); assert(x >= 1 && x <= 7); }
// Every breeding food exists as an item.
for (const [k, list] of Object.entries(BREED_FOOD)) for (const id of list) if (!['tulip', 'red_tulip', 'blue_orchid', 'azure_bluet', 'lily_of_the_valley', 'lilac', 'rose_bush', 'peony', 'sunflower', 'allium', 'oxeye_daisy', 'cornflower', 'poppy'].includes(id)) assert(items[id], `${k} food ${id}`);
// ── Taming ─────────────────────────────────────────────────────────────────────────────────────
assert.deepEqual(TAME.wolf.items, ['bone']); assert.equal(TAME.wolf.chance, 1 / 3); assert.equal(TAME.cat.chance, 1 / 3); assert.equal(TAME.parrot.chance, 1 / 10);
assert(!mountTames(0, 'horse', () => 0.5)); assert(mountTames(60, 'horse', () => 0.5)); assert(!mountTames(40, 'horse', () => 0.5));
assert(mountTames(20, 'llama', () => 0.5), 'llamas cap temper at 30');
// ── Horses ─────────────────────────────────────────────────────────────────────────────────────
for (let i = 0; i < 500; i++) { const h = rollHorse(); assert(h.hp >= 15 && h.hp <= 30 && h.speed >= 0.1125 - 1e-9 && h.speed <= 0.3375 + 1e-9 && h.jump >= 0.4 && h.jump <= 1); }
const lo = rollHorse(() => 0), hi = rollHorse(() => 0.999999);
assert.equal(lo.hp, 15); assert.equal(hi.hp, 30); assert(Math.abs(lo.speed - 0.1125) < 1e-9 && Math.abs(lo.jump - 0.4) < 1e-9);
const foal = breedHorse(hi, hi, () => 0); assert(Math.abs(foal.speed - (hi.speed * 2 + 0.1125) / 3) < 1e-9, 'foal = (parent + parent + random) / 3');
assert(Math.abs(rideSpeed(0.1) - 0.2158) < 1e-9);
assert(jumpHeight(0.4) > 1 && jumpHeight(0.4) < 1.3, `jump 0.4 → ${jumpHeight(0.4)}`); assert(jumpHeight(1) > 5 && jumpHeight(1) < 6, `jump 1.0 → ${jumpHeight(1)}`);
// ── Colours & variants ─────────────────────────────────────────────────────────────────────────
const tally: Record<string, number> = {}; for (let i = 0; i < 100000; i++) { const c = sheepColor(); tally[c] = (tally[c] ?? 0) + 1; }
assert(Math.abs(tally.white / 1000 - 81.836) < 1, `white ${tally.white / 1000}%`); assert(Math.abs(tally.black / 1000 - 5) < 0.5 && Math.abs(tally.brown / 1000 - 3) < 0.4 && (tally.pink ?? 0) < 400);
assert.equal(lambColor('red', 'yellow'), 'orange'); assert.equal(lambColor('white', 'black'), 'gray'); assert.equal(lambColor('blue', 'blue'), 'blue');
assert(['red', 'yellow'].includes(lambColor('red', 'blue') === 'purple' ? 'red' : 'x') || lambColor('red', 'blue') === 'purple');
assert.equal(rabbitVariant('Desert'), 'gold'); assert(['white', 'black_white'].includes(rabbitVariant('Snowy Plains')));
assert.equal(wolfVariant('Snowy Taiga'), 'ashen'); assert.equal(wolfVariant('Plains'), 'pale'); assert.equal(wolfVariant('Wooded Badlands'), 'striped');
assert.equal(frogVariant('Snowy Plains'), 'cold'); assert.equal(frogVariant('Mangrove Swamp'), 'warm'); assert.equal(frogVariant('Swamp'), 'temperate');
assert.equal(axolotlBaby('lucy', 'wild', () => 0.0001), 'blue', 'blue axolotls hatch 1 in 1200');
// ── Villagers ──────────────────────────────────────────────────────────────────────────────────
assert.equal(PROFESSIONS.length, 13); assert.equal(WORKSTATIONS.lectern, 'librarian'); assert.equal(WORKSTATIONS.composter, 'farmer');
for (const k of Object.keys(WORKSTATIONS)) assert(defs.some((d) => d.key === k), `workstation block ${k}`);
assert.deepEqual(LEVEL_XP, [0, 10, 70, 150, 250]); assert.equal(levelFor(9), 1); assert.equal(levelFor(10), 2); assert.equal(levelFor(250), 5);
for (const prof of PROFESSIONS) {
  assert.equal(TRADES[prof].length, 5, `${prof} has 5 levels`);
  for (let lvl = 1; lvl <= 5; lvl++) {
    const offers = levelOffers(prof, lvl, Math.random, (id) => !!items[id]);
    assert(offers.length >= 1, `${prof} L${lvl} has an offer`);
    for (const o of offers) { assert(items[o.buy.id] && items[o.sell.id], `${prof} ${o.buy.id}→${o.sell.id}`); assert(o.buy.n >= 1 && o.buy.n <= 64 && o.max >= 1); }
  }
}
const farmer = levelOffers('farmer', 1, seq([0, 0]), (id) => !!items[id]); assert.equal(farmer.length, 2); assert.deepEqual(farmer[0].buy, { id: 'wheat', n: 20 }); assert.equal(farmer[0].max, 16); assert.equal(farmer[0].xp, 2);
for (let i = 0; i < 300; i++) { const b = bookOffer(Math.random); const [id, lvl] = Object.entries(b.e)[0]; assert(ENCHANTS[id] && lvl >= 1 && lvl <= ENCHANTS[id].max); assert(b.cost >= 5 && b.cost <= 64, `book ${id} ${lvl} costs ${b.cost}`); assert(id !== 'soul_speed' && id !== 'swift_sneak'); }
const lib = levelOffers('librarian', 1, seq([0.3, 0.1, 0.5, 0.2, 0.8]), (id) => !!items[id]), book = lib.find((o) => o.sell.id === 'enchanted_book');
if (book) { assert(book.buy2?.id === 'book' && book.sell.e && Object.keys(book.sell.e).length === 1); }
// Demand pricing and restocks.
const o = { buy: { id: 'emerald', n: 10 }, sell: { id: 'bread', n: 6 }, uses: 16, max: 16, xp: 1, mult: 0.05, demand: 0, special: 0 };
assert.equal(price(o), 10); restock(o); assert.equal(o.uses, 0); assert.equal(o.demand, 16); assert.equal(price(o), 18);
restock(o); assert.equal(o.demand, 0, 'unused trades lose demand');
assert(covers({ id: 'emerald', n: 5 }, 'emerald', 5) && !covers({ id: 'emerald', n: 4 }, 'emerald', 5) && !covers({ id: 'book', n: 1, e: { mending: 1 } }, 'book', 1));
const trader = traderOffers(Math.random, (id) => !!items[id]); assert(trader.length >= 5 && trader.length <= 6);
assert.equal(traderChance(0), 0.25); assert.equal(traderChance(1), 0.5); assert.equal(traderChance(5), 0.75);
// ── Spawning ───────────────────────────────────────────────────────────────────────────────────
assert(landSpawns('Plains').some((e) => e[0] === 'horse') && landSpawns('Taiga').some((e) => e[0] === 'fox') && landSpawns('Bamboo Jungle').some((e) => e[0] === 'panda'));
assert(landSpawns('Snowy Plains').every((e) => e[0] === 'rabbit' || e[0] === 'polar_bear') && landSpawns('Beach')[0][0] === 'turtle' && landSpawns('Jagged Peaks')[0][0] === 'goat');
assert(waterSpawns('Warm Ocean').some((e) => e[0] === 'tropical_fish') && waterSpawns('Lush Caves').some((e) => e[0] === 'axolotl') && waterSpawns('Ocean').some((e) => e[0] === 'dolphin'));
assert.equal(pickSpawn([['a', 1, 1, 1], ['b', 3, 1, 1]], () => 0.1)?.[0], 'a'); assert.equal(pickSpawn([['a', 1, 1, 1], ['b', 3, 1, 1]], () => 0.9)?.[0], 'b');
assert.equal(hostileVariant('zombie', 'Desert', true, () => 0.1), 'husk'); assert.equal(hostileVariant('skeleton', 'Snowy Plains', true, () => 0.1), 'stray');
assert.equal(hostileVariant('skeleton', 'Snowy Plains', false, () => 0.1), 'skeleton', 'strays only under open sky'); assert.equal(hostileVariant('zombie', 'Plains', true, () => 0.01), 'zombie_villager');
// ── Items, drops, XP ───────────────────────────────────────────────────────────────────────────
for (const id of ['rabbit', 'cooked_rabbit', 'rabbit_foot', 'rabbit_stew', 'golden_carrot', 'cookie', 'goat_horn', 'armadillo_scute', 'carrot_on_a_stick', 'iron_horse_armor', 'cod_bucket', 'axolotl_bucket', 'tadpole_bucket']) assert(items[id], id);
assert.equal(items.golden_carrot.food?.hunger, 6); assert.equal(items.cooked_rabbit.food?.hunger, 5); assert.equal(items.rabbit_stew.food?.hunger, 10);
const g = (rows: (string | null)[]): string | null => craft(rows, 3)?.id ?? null;
assert.equal(g(['gold_nugget', 'gold_nugget', 'gold_nugget', 'gold_nugget', 'carrot', 'gold_nugget', 'gold_nugget', 'gold_nugget', 'gold_nugget']), 'golden_carrot');
assert.equal(g(['leather', null, 'leather', 'leather', 'leather', 'leather', 'leather', null, 'leather']), 'leather_horse_armor');
for (const k of ANIMAL_KINDS) { const d = ANIMAL_STATS[k].drops(Math.random, 0); for (const s of d) assert(items[s.id], `${k} drops ${s.id}`); }
assert(ANIMAL_STATS.squid.drops(() => 0, 0)[0].id === 'ink_sac'); assert.equal(ANIMAL_STATS.wolf.hp, 8); assert.equal(ANIMAL_STATS.polar_bear.hp, 30); assert.equal(ANIMAL_STATS.camel.hp, 32);
assert(mobXp('rabbit', () => 0) === 1 && mobXp('wandering_trader') === 0 && mobXp('husk') === 5);
assert(UNDEAD.has('husk') && UNDEAD.has('stray') && UNDEAD.has('zombie_villager') && AQUATIC.has('dolphin') && AQUATIC.has('axolotl'));
console.log(`Animal checks passed: ${ANIMAL_KINDS.length} new kinds; breeding/taming/horse genetics/colours; ${PROFESSIONS.length} professions × 5 levels of trades; spawns; items.`);
