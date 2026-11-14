/** Fishing rules pinned to Java Edition 1.21.4; sources and tables: FISHING.md. */
import { B, defs, isWaterlike, type Stack } from './blocks';
import { durabilityOf } from './items';
import { ENCHANT_IDS, ENCHANTS, selectEnchants } from './enchant';
import { H } from './gen';
import type { World } from './world';

export type FishingEntry = { id: string; weight: number; count?: number; remaining?: number; enchanted?: boolean; jungle?: boolean };
export const FISHING_FISH: readonly FishingEntry[] = [
  { id: 'cod', weight: 60 }, { id: 'salmon', weight: 25 }, { id: 'tropical_fish', weight: 2 }, { id: 'pufferfish', weight: 13 },
];
export const FISHING_JUNK: readonly FishingEntry[] = [
  { id: 'lily_pad', weight: 17 }, { id: 'leather_boots', weight: 10, remaining: .9 },
  { id: 'leather', weight: 10 }, { id: 'bone', weight: 10 }, { id: 'water_bottle', weight: 10 },
  { id: 'string', weight: 5 }, { id: 'fishing_rod', weight: 2, remaining: .9 }, { id: 'bowl', weight: 10 },
  { id: 'stick', weight: 5 }, { id: 'ink_sac', weight: 1, count: 10 }, { id: 'tripwire_hook', weight: 10 },
  { id: 'rotten_flesh', weight: 10 }, { id: 'bamboo', weight: 10, jungle: true },
];
export const FISHING_TREASURE: readonly FishingEntry[] = [
  { id: 'name_tag', weight: 1 }, { id: 'saddle', weight: 1 },
  { id: 'bow', weight: 1, remaining: .25, enchanted: true },
  { id: 'fishing_rod', weight: 1, remaining: .25, enchanted: true },
  { id: 'enchanted_book', weight: 1, enchanted: true }, { id: 'nautilus_shell', weight: 1 },
];
// #minecraft:on_random_loot = non_treasure + these four; excludes Soul Speed,
// Swift Sneak and Wind Burst, even though other treasure rolls can offer them.
export const FISHING_ENCHANTS = new Set(ENCHANT_IDS.filter(id => !ENCHANTS[id].treasure || ['binding_curse', 'vanishing_curse', 'frost_walker', 'mending'].includes(id)));
export function fishingWeights(luck = 0, openWater = true): { junk: number; treasure: number; fish: number } {
  return { junk: Math.max(0, Math.floor(10 - luck * 2)), treasure: openWater ? Math.max(0, Math.floor(5 + luck * 2)) : 0, fish: Math.max(0, Math.floor(85 - luck)) };
}
export function fishingCategory(r: () => number, luck = 0, openWater = true): 'junk' | 'treasure' | 'fish' {
  const w = fishingWeights(luck, openWater), n = r() * (w.junk + w.treasure + w.fish);
  return n < w.junk ? 'junk' : n < w.junk + w.treasure ? 'treasure' : 'fish';
}
export function fishingLoot(r: () => number, luck: number, openWater: boolean, jungle: boolean): Stack {
  const cat = fishingCategory(r, luck, openWater);
  const pool = (cat === 'fish' ? FISHING_FISH : cat === 'junk' ? FISHING_JUNK : FISHING_TREASURE).filter(e => !e.jungle || jungle);
  let n = r() * pool.reduce((a, e) => a + e.weight, 0);
  const e = pool.find(e => (n -= e.weight) < 0) ?? pool[pool.length - 1];
  const s: Stack = { id: e.id, n: e.count ?? 1 };
  if (e.remaining !== undefined) s.d = Math.floor((1 - r() * e.remaining) * durabilityOf(e.id));
  if (e.enchanted) s.e = selectEnchants(r, e.id === 'enchanted_book' ? 'book' : e.id, 30, true, FISHING_ENCHANTS);
  return s;
}
export const fishingJungle = (name: string): boolean => ['Jungle', 'Sparse Jungle', 'Bamboo Jungle'].includes(name);
export function fishingSky(world: Pick<World, 'id'>, x: number, y: number, z: number): boolean {
  for (let yy = y; yy < H; yy++) if (defs[world.id(x, yy, z)].opacity > 0) return false;
  return true;
}
/** Each 5×5 layer must be uniformly air/lily pads or source water with no collision.
 * Four layers around the hook: -1..+2; water cannot occur above an air layer. */
export function fishingOpenWater(world: Pick<World, 'get'>, x: number, y: number, z: number): boolean {
  let air = false;
  for (let dy = -1; dy <= 2; dy++) {
    let layer: 'air' | 'water' | undefined;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const v = world.get(x + dx, y + dy, z + dz), id = v >> 4;
      const kind = id === 0 || id === B.lily_pad ? 'air' : isWaterlike(id) && !defs[id].solid && (id !== B.water || (v & 15) === 0) ? 'water' : undefined;
      if (!kind || (layer && kind !== layer)) return false;
      layer = kind;
    }
    if (layer === 'air') { if (dy === -1) return false; air = true; }
    else if (air) return false;
  }
  return true;
}
const int = (r: () => number, min: number, max: number): number => min + Math.floor(r() * (max - min + 1));
/** All timers are server ticks (20 Hz). Lure changes the waiting roll only. */
export class FishingClock {
  wait = 0; approach = 0; bite = 0; angle = 0; openWater = true;
  constructor(readonly lure: number, private readonly r: () => number = Math.random) {}
  tick(sky: boolean, rain: boolean, openWater: () => boolean): 'wait' | 'approach' | 'bite' | 'miss' {
    const r = this.r;
    let rate = 1;
    if (r() < .25 && rain) rate++;
    if (r() < .5 && !sky) rate--;
    if (this.bite <= 0 && this.approach <= 0) this.openWater = true;
    else this.openWater = this.openWater && openWater();
    if (this.bite > 0) {
      if (--this.bite === 0) { this.wait = this.approach = 0; return 'miss'; }
      return 'bite';
    }
    if (this.approach > 0) {
      this.approach -= rate;
      if (this.approach <= 0) { this.bite = int(r, 20, 40); return 'bite'; }
      this.angle += (r() - r()) * 9.188 * Math.PI / 180;
      return 'approach';
    }
    if (this.wait > 0) {
      this.wait -= rate;
      if (this.wait <= 0) { this.angle = r() * Math.PI * 2; this.approach = int(r, 20, 80); }
    } else this.wait = int(r, 100, 600) - Math.max(0, this.lure) * 100;
    return 'wait';
  }
}
