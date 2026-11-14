/** Shared generator vocabulary: dimensions, biomes, colours, chunk data layout. */
export const H = 128, SEA = 62, CHUNK = 16, VOL = CHUNK * CHUNK * H;
export type Dim = 'overworld' | 'nether' | 'end';
export const DIMS: Dim[] = ['overworld', 'nether', 'end'];

export const BIOMES = [
  'Plains', 'Sunflower Plains', 'Forest', 'Flower Forest', 'Birch Forest', 'Old Growth Birch Forest', 'Dark Forest', 'Taiga', 'Old Growth Spruce Taiga', 'Old Growth Pine Taiga',
  'Snowy Taiga', 'Snowy Plains', 'Ice Spikes', 'Jungle', 'Sparse Jungle', 'Bamboo Jungle', 'Savanna', 'Savanna Plateau', 'Windswept Savanna', 'Desert',
  'Badlands', 'Eroded Badlands', 'Wooded Badlands', 'Swamp', 'Mangrove Swamp', 'Meadow', 'Cherry Grove', 'Grove', 'Snowy Slopes', 'Jagged Peaks',
  'Frozen Peaks', 'Stony Peaks', 'Windswept Hills', 'Windswept Gravelly Hills', 'Windswept Forest', 'Mushroom Fields', 'Beach', 'Snowy Beach', 'Stony Shore', 'River',
  'Frozen River', 'Ocean', 'Deep Ocean', 'Warm Ocean', 'Lukewarm Ocean', 'Deep Lukewarm Ocean', 'Cold Ocean', 'Deep Cold Ocean', 'Frozen Ocean', 'Deep Frozen Ocean',
  'Pale Garden', 'Dripstone Caves', 'Lush Caves', 'Deep Dark',
  'Nether Wastes', 'Soul Sand Valley', 'Crimson Forest', 'Warped Forest', 'Basalt Deltas',
  'The End', 'Small End Islands', 'End Midlands', 'End Highlands', 'End Barrens',
] as const;
export type BiomeName = (typeof BIOMES)[number];
export const BI = Object.fromEntries(BIOMES.map((n, i) => [n.replace(/ /g, '_').toUpperCase(), i])) as Record<string, number>;
export const biomeId = (n: BiomeName): number => BIOMES.indexOf(n);

const C = (grass: number, foliage = grass, water = 0x3f76e4): [number, number, number] => [grass, foliage, water];
const TEMPERATE = C(0x91bd59, 0x77ab2f), COLD_C = C(0x80b497, 0x60a17b), FOREST_C = C(0x79c05a, 0x59ae30), HOT = C(0xbfb755, 0xaea42a), JUNGLE_C = C(0x59c93c, 0x30bb0b);
export const BIOME_COLORS: [number, number, number][] = [
  TEMPERATE, TEMPERATE, FOREST_C, FOREST_C, C(0x88bb67, 0x6ba941), C(0x88bb67, 0x6ba941), C(0x507a32, 0x59ae30), C(0x86b783, 0x68a464), C(0x86b87f, 0x68a55f), C(0x86b87f, 0x68a55f),
  COLD_C, COLD_C, COLD_C, JUNGLE_C, C(0x64c73f, 0x3eb80f), JUNGLE_C, HOT, HOT, HOT, HOT,
  C(0x90814d, 0x9e814d), C(0x90814d, 0x9e814d), C(0x90814d, 0x9e814d), C(0x6a7039, 0x6a7039, 0x617b64), C(0x8db127, 0x8db127, 0x3a7a6a), C(0x83bb6d, 0x63a948, 0x0e4ecf), C(0xb6db61, 0xb6db61, 0x5db7ef), COLD_C, COLD_C, COLD_C,
  COLD_C, C(0x9abe4b, 0x82ac1e), C(0x8ab689, 0x6da36b), C(0x8ab689, 0x6da36b), C(0x8ab689, 0x6da36b), C(0x55c93f, 0x2bbb0f), TEMPERATE, C(0x83b593, 0x64a278), C(0x8ab689, 0x6da36b), C(0x8eb971, 0x71a74d),
  C(0x80b497, 0x60a17b, 0x3938c9), C(0x8eb971, 0x71a74d), C(0x8eb971, 0x71a74d), C(0x8eb971, 0x71a74d, 0x43d5ee), C(0x8eb971, 0x71a74d, 0x45adf2), C(0x8eb971, 0x71a74d, 0x45adf2), C(0x8eb971, 0x71a74d, 0x3d57d6), C(0x8eb971, 0x71a74d, 0x3d57d6), C(0x80b497, 0x60a17b, 0x3938c9), C(0x80b497, 0x60a17b, 0x3938c9),
  C(0x778272, 0x878d76, 0x76889d), TEMPERATE, TEMPERATE, TEMPERATE,
  HOT, HOT, HOT, HOT, HOT,
  TEMPERATE, TEMPERATE, TEMPERATE, TEMPERATE, TEMPERATE,
];
export const DRY = new Set<number>([BI.DESERT, BI.SAVANNA, BI.SAVANNA_PLATEAU, BI.WINDSWEPT_SAVANNA, BI.BADLANDS, BI.ERODED_BADLANDS, BI.WOODED_BADLANDS, BI.NETHER_WASTES, BI.SOUL_SAND_VALLEY, BI.CRIMSON_FOREST, BI.WARPED_FOREST, BI.BASALT_DELTAS, BI.THE_END, BI.SMALL_END_ISLANDS, BI.END_MIDLANDS, BI.END_HIGHLANDS, BI.END_BARRENS]);
export const COLD = new Set<number>([BI.SNOWY_TAIGA, BI.SNOWY_PLAINS, BI.ICE_SPIKES, BI.GROVE, BI.SNOWY_SLOPES, BI.JAGGED_PEAKS, BI.FROZEN_PEAKS, BI.SNOWY_BEACH, BI.FROZEN_RIVER, BI.FROZEN_OCEAN, BI.DEEP_FROZEN_OCEAN]);
export const OCEANS = new Set<number>([BI.OCEAN, BI.DEEP_OCEAN, BI.WARM_OCEAN, BI.LUKEWARM_OCEAN, BI.DEEP_LUKEWARM_OCEAN, BI.COLD_OCEAN, BI.DEEP_COLD_OCEAN, BI.FROZEN_OCEAN, BI.DEEP_FROZEN_OCEAN]);
export const isNetherBiome = (b: number): boolean => b >= BI.NETHER_WASTES && b <= BI.BASALT_DELTAS;
export const isEndBiome = (b: number): boolean => b >= BI.THE_END;

/** Spawner mob codes carried through chunk data. */
export const SPAWNER_MOBS = ['zombie', 'skeleton', 'spider', 'cave_spider', 'blaze', 'silverfish', 'magma_cube', 'zombified_piglin'] as const;

/** Append-only: chunk marks store the index. */
export const STRUCTURE_MOBS=['witch','villager','pillager','vindicator','evoker','guardian','shulker','piglin','wither_skeleton','blaze','enderman','cat','camel'] as const;

export type Column = { h: number; biome: number; temp: number; wet: number; cont: number; ero: number; pv: number; river: number; cave: number };
export type ChunkData = { blocks: Uint16Array; biome: Uint8Array; tint: Uint8Array; loot?: number[]; spawners?: number[]; marks?: number[] };
export interface Blocks { get(x: number, y: number, z: number): number; set(x: number, y: number, z: number, v: number): void }
export interface Gen {
  readonly seed: number; readonly dim: Dim;
  generate(cx: number, cz: number): ChunkData;
  column(x: number, z: number): Column;
  biomeName(x: number, z: number): BiomeName;
  findSpawn(): [number, number];
}
export const rgb = (c: number): [number, number, number] => [c >> 16, (c >> 8) & 255, c & 255];
