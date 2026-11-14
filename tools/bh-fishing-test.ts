/** Reference-data comparisons, loot boundaries, timers and open-water rules. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FISHING_FISH, FISHING_JUNK, FISHING_TREASURE, FISHING_ENCHANTS, fishingCategory, fishingWeights, fishingLoot, fishingOpenWater, fishingSky, fishingJungle, FishingClock, type FishingEntry } from '../client/src/voxel/fishing';
import { B, mk, type Stack } from '../client/src/voxel/blocks';
import { items, durabilityOf, craft } from '../client/src/voxel/items';
import { ENCHANTS, seeded, compatible } from '../client/src/voxel/enchant';
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/fishing-1.21.4/${name}.json`, import.meta.url), 'utf8'));
// Compare each implemented entry (not just its name) with the extracted vanilla data.
for (const [name, table] of [['fish', FISHING_FISH], ['junk', FISHING_JUNK], ['treasure', FISHING_TREASURE]] as const) {
  const reference = fixture(name).pools[0].entries.map((e: { name: string; weight?: number; conditions?: unknown[]; functions?: { function: string; count?: number; damage?: { max: number } }[] }): FishingEntry => {
    const f = e.functions ?? [], damage = f.find(f => f.function === 'minecraft:set_damage');
    return { id: e.name === 'minecraft:potion' ? 'water_bottle' : e.name.replace('minecraft:', '') === 'book' ? 'enchanted_book' : e.name.replace('minecraft:', ''), weight: e.weight ?? 1,
      ...(damage ? { remaining: damage.damage!.max } : {}), ...(f.some(f => f.function === 'minecraft:enchant_with_levels') ? { enchanted: true } : {}),
      ...(f.find(f => f.function === 'minecraft:set_count') ? { count: f.find(f => f.function === 'minecraft:set_count')!.count } : {}), ...(e.conditions ? { jungle: true } : {}) };
  });
  assert.deepEqual(table, reference, name);
  for (const e of table) assert(items[e.id], `registered drop ${e.id}`);
}
const root = fixture('fishing').pools[0].entries;
for (let luck = 0; luck <= 3; luck++) {
  const w = fishingWeights(luck);
  for (const e of root) { const key = e.value.split('/').pop() as keyof typeof w; assert.equal(w[key], e.weight + e.quality * luck); }
  assert.equal(fishingWeights(luck, false).treasure, 0);
}
assert.deepEqual(fishingWeights(3), { junk: 4, treasure: 11, fish: 82 });
assert.equal(fishingCategory(() => .09999), 'junk'); assert.equal(fishingCategory(() => .1), 'treasure'); assert.equal(fishingCategory(() => .15), 'fish');
for (let i = 0; i < 1000; i++) assert.notEqual(fishingCategory(() => i / 1000, 3, false), 'treasure');
// Visit every fish/junk/treasure boundary, including jungle bamboo and the 10-ink catch.
for (const [catRoll, pool, jungle] of [[.5, FISHING_FISH, false], [.05, FISHING_JUNK, true], [.12, FISHING_TREASURE, false]] as const) {
  let cumulative = 0; const total = pool.reduce((a, e) => a + e.weight, 0);
  for (const e of pool) {
    const roll = (cumulative + e.weight / 2) / total; cumulative += e.weight;
    const r = seeded(123); let step = 0;
    const s = fishingLoot(() => ++step === 1 ? catRoll : step === 2 ? roll : r(), 0, true, jungle);
    assert.equal(s.id, e.id); assert.equal(s.n, e.count ?? 1);
    if (e.remaining !== undefined) assert(s.d! >= Math.floor((1 - e.remaining) * durabilityOf(e.id)) && s.d! <= durabilityOf(e.id));
    if (e.enchanted) assert(Object.keys(s.e ?? {}).length > 0);
  }
}
const r = seeded(91727), seen = new Set<string>();
for (let i = 0; i < 25000; i++) {
  const s = fishingLoot(r, 3, true, true); seen.add(s.id);
  for (const id of Object.keys(s.e ?? {})) { assert(FISHING_ENCHANTS.has(id)); assert(s.e![id] <= ENCHANTS[id].max); }
  for (const a of Object.keys(s.e ?? {})) for (const b of Object.keys(s.e ?? {})) if (a !== b) assert(compatible(a, b));
}
assert.equal(seen.size, new Set([...FISHING_FISH, ...FISHING_JUNK, ...FISHING_TREASURE].map(e => e.id)).size);
assert(!FISHING_ENCHANTS.has('soul_speed') && !FISHING_ENCHANTS.has('swift_sneak') && !FISHING_ENCHANTS.has('wind_burst'));
assert(FISHING_ENCHANTS.has('mending') && FISHING_ENCHANTS.has('binding_curse'));
assert(fishingJungle('Jungle') && fishingJungle('Sparse Jungle') && fishingJungle('Bamboo Jungle') && !fishingJungle('Swamp'));
const edits = new Map<string, number>();
const grid = { get(x: number, y: number, z: number) { return edits.get(`${x},${y},${z}`) ?? (y <= 10 && y >= 9 ? mk(B.water) : 0); } };
const set = (x: number, y: number, z: number, v: number) => edits.set(`${x},${y},${z}`, v);
assert(fishingOpenWater(grid, 0, 10, 0));
for (const block of [mk(B.stone), mk(B.water, 1), 0, mk(B.torch)]) { set(2, 10, 2, block); assert(!fishingOpenWater(grid, 0, 10, 0)); }
set(2, 10, 2, mk(B.kelp)); assert(fishingOpenWater(grid, 0, 10, 0));
set(0, 11, 0, mk(B.lily_pad)); assert(fishingOpenWater(grid, 0, 10, 0));
set(0, 12, 0, mk(B.stone)); assert(!fishingOpenWater(grid, 0, 10, 0));
assert(fishingSky({ id: () => 0 }, 0, 11, 0)); assert(!fishingSky({ id: (_x, y) => y === 15 ? B.stone : 0 }, 0, 11, 0));
for (let lure = 0; lure <= 3; lure++) { const clock = new FishingClock(lure, () => .5); clock.tick(true, false, () => true); assert.equal(clock.wait, 350 - lure * 100); }
const rain = new FishingClock(0, () => 0); rain.wait = 100; rain.tick(true, true, () => true); assert.equal(rain.wait, 98);
const roof = new FishingClock(0, () => 0); roof.wait = 100; roof.tick(false, false, () => true); assert.equal(roof.wait, 100);
const clock = new FishingClock(0, () => .5); clock.approach = 1; assert.equal(clock.tick(true, false, () => false), 'bite'); assert.equal(clock.bite, 30); assert(!clock.openWater);
clock.tick(true, false, () => true); assert(!clock.openWater, 'treasure eligibility stays invalid through a bite');
for (let i = 0; i < 28; i++) clock.tick(true, false, () => true);
assert.equal(clock.tick(true, false, () => true), 'miss'); assert.equal(clock.bite, 0);
clock.tick(true, false, () => true); assert(clock.openWater);
const craftGrid: (Stack | null)[] = [null, null, { id: 'stick', n: 1 }, null, { id: 'stick', n: 1 }, { id: 'string', n: 1 }, { id: 'stick', n: 1 }, null, { id: 'string', n: 1 }];
assert.equal(craft(craftGrid.map(s => s?.id ?? null), 3)?.id, 'fishing_rod'); assert.equal(durabilityOf('fishing_rod'), 64);
console.log('Fishing passed: vanilla loot fixtures, every drop, 25,000 seeded catches, enchantment exclusions, weights, open water, weather, Lure, bite expiry and crafting.');
