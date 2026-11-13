import type { LandmarkPlacement, LightingDefinition, PropPlacement, ScatterRule, SkyDefinition, TerrainDefinition, WeatherKind } from '../types/track';

/** Everything that makes a track look like a place: terrain colours, sky, light, scenery. */
export interface Theme {
  id: string;
  palette: TerrainDefinition['palette'];
  noiseAmplitude: number;
  /** Lakes allowed (infield lagoon, pools under bridges). */
  lakes: boolean;
  liquid?: TerrainDefinition['liquid'];
  lighting: LightingDefinition;
  sky: SkyDefinition;
  /** Mountain ring colours (low → peak) or none. */
  mountains: { low: string; mid: string; peak: string; snow?: boolean } | null;
  music: string;
  halfWidth: number;
  scatter: (seed: number) => ScatterRule[];
  /** Theme set pieces beyond the shared start area / billboards. */
  landmarks?: (lapLength: number) => LandmarkPlacement[];
  props?: (lapLength: number) => PropPlacement[];
  /** No grandstands / balloons (e.g. night city has its own skyline). */
  noCrowd?: boolean;
  /** Asset-manifest models for static road obstacles (cycled); default pylons. */
  hazards?: string[];
  /** Atmosphere particles (petals, rain, snow, ash…) and storm lightning. */
  weather?: WeatherKind;
  lightning?: boolean;
}

const rule = (models: string[], count: number, min: number, max: number, scale: [number, number], seed: number, extra: Partial<ScatterRule> = {}): ScatterRule => ({
  models,
  count,
  minWallDistance: min,
  maxWallDistance: max,
  scale,
  seed,
  avoidWater: true,
  ...extra,
});

const DAY_LIGHT: LightingDefinition = {
  sunDirection: [-0.55, 0.78, -0.3],
  sunColor: '#fff3dc',
  sunIntensity: 2.6,
  skyColor: '#cfe9ff',
  groundColor: '#6a8f3a',
  hemiIntensity: 1.25,
  exposure: 1.05,
};

const DAY_SKY: SkyDefinition = {
  top: '#2f86e8',
  horizon: '#bfe6ff',
  bottom: '#e3f3ff',
  sunGlow: '#fff4cf',
  fogColor: '#cbe8fb',
  fogNear: 160,
  fogFar: 1150,
  clouds: 26,
};

const TREES = ['tree_oak', 'tree_default', 'tree_detailed', 'tree_fat', 'tree_tall'];
const PINES = ['tree_pineRoundA', 'tree_pineRoundC', 'tree_pineTallA_detailed', 'tree_cone', 'tree_pineDefaultA', 'tree_pineDefaultB', 'tree_pineTallB_detailed', 'tree_pineTallC_detailed', 'tree_pineTallD_detailed'];
const PALMS = ['tree_palm', 'tree_palmBend', 'tree_palmDetailedShort', 'tree_palmDetailedTall', 'tree_palmShort', 'tree_palmTall'];
const FALL = ['tree_default_fall', 'tree_oak_fall', 'tree_fat_fall', 'tree_tall_fall', 'tree_detailed_fall', 'tree_cone_fall', 'tree_plateau_fall', 'tree_simple_fall'];
const DARK = ['tree_default_dark', 'tree_oak_dark', 'tree_tall_dark', 'tree_plateau_dark', 'tree_cone_dark'];
const ROCKS = ['rock_largeA', 'rock_largeB', 'rock_largeC', 'rock_largeD', 'rock_largeE', 'rock_largeF'];
const TALL_ROCKS = ['rock_tallA', 'rock_tallB', 'rock_tallC', 'rock_tallD', 'rock_tallE', 'rock_tallF', 'rock_tallG', 'rock_tallH'];
const RUINS = ['statue_column', 'statue_columnDamaged', 'statue_obelisk', 'statue_head', 'statue_block', 'statue_ring'];
const BUSHES = ['plant_bushLarge', 'plant_bushDetailed', 'plant_bush'];
const FLOWERS = ['flower_redA', 'flower_yellowA', 'flower_purpleA', 'grass_large'];

export const THEMES: Record<string, Theme> = {
  meadow: {
    id: 'meadow',
    hazards: ['pylon'],
    palette: { grassA: '#5cbf3c', grassB: '#8fd14f', shoulder: '#4fae36', sand: '#e8d38f', rock: '#8d8478' },
    noiseAmplitude: 5,
    lakes: true,
    lighting: DAY_LIGHT,
    sky: DAY_SKY,
    mountains: { low: '#5aa44a', mid: '#8e8fa6', peak: '#f4f7ff', snow: true },
    music: 'music-sunny',
    halfWidth: 9,
    scatter: (s) => [
      rule(TREES, 700, 7, 260, [5.5, 8.5], s + 1, { castShadow: true }),
      rule(PINES, 380, 60, 420, [7, 11], s + 2, { castShadow: true }),
      rule(BUSHES, 480, 1.5, 40, [3.5, 6], s + 3),
      rule(ROCKS, 160, 4, 160, [2.5, 6], s + 4, { avoidWater: false }),
      rule(FLOWERS, 1000, 0.8, 50, [3, 4.5], s + 5),
    ],
    landmarks: () => [{ type: 'balloon', position: [60, 80, 40], params: { color: 0 } }, { type: 'balloon', position: [-140, 95, 110], params: { color: 2 } }],
  },

  tropical: {
    id: 'tropical',
    hazards: ['rock_largeE', 'rock_largeF'],
    palette: { grassA: '#74c94a', grassB: '#a6dc62', shoulder: '#ead79a', sand: '#f4e3a8', rock: '#a69c8c' },
    noiseAmplitude: 4,
    lakes: true,
    liquid: { color: '#25c7d4' },
    lighting: { ...DAY_LIGHT, sunIntensity: 2.8, skyColor: '#d4f6ff', groundColor: '#8ab05a', exposure: 1.08 },
    sky: { ...DAY_SKY, top: '#1b8fe6', horizon: '#c6f2ff', fogColor: '#cdf2ff', clouds: 18 },
    mountains: { low: '#4fa24a', mid: '#6f9a5a', peak: '#9bb59a' },
    music: 'music-sunny',
    halfWidth: 9,
    scatter: (s) => [
      rule(PALMS, 620, 4, 260, [6, 10], s + 1, { castShadow: true }),
      rule(['plant_bushLargeTriangle', 'plant_flatTall', 'plant_bushLarge'], 520, 1.5, 50, [3.5, 6], s + 2),
      rule(['rock_largeE', 'rock_largeF', 'rock_largeA'], 120, 4, 150, [2.5, 6], s + 3, { avoidWater: false }),
      rule(['flower_yellowB', 'flower_redB', 'grass_large'], 900, 0.8, 50, [3, 4.5], s + 4),
    ],
    landmarks: () => [{ type: 'balloon', position: [-90, 85, 60], params: { color: 1 } }],
  },

  sunset: {
    id: 'sunset',
    hazards: ['pylon'],
    palette: { grassA: '#6bb64a', grassB: '#9cc85e', shoulder: '#e3c98f', sand: '#efd7a0', rock: '#9a8a7c' },
    noiseAmplitude: 5,
    lakes: true,
    liquid: { color: '#2f7fb8' },
    lighting: { sunDirection: [0.85, 0.32, 0.2], sunColor: '#ffb27a', sunIntensity: 2.4, skyColor: '#ffc59a', groundColor: '#7a6a4a', hemiIntensity: 1.05, exposure: 1.05 },
    sky: { top: '#3b4296', horizon: '#ff9f62', bottom: '#ffd2a8', sunGlow: '#ffb070', fogColor: '#f3b48c', fogNear: 160, fogFar: 1100, clouds: 22 },
    mountains: { low: '#5a6a5a', mid: '#7a6a8a', peak: '#c79a9a' },
    music: 'music-sunny',
    halfWidth: 9.5,
    scatter: (s) => [
      rule(PALMS, 520, 4, 260, [6, 10.5], s + 1, { castShadow: true }),
      rule(['plant_bushLargeTriangle', 'plant_bushLarge'], 380, 1.5, 50, [3.5, 6], s + 2),
      rule(ROCKS, 140, 4, 180, [2.5, 6], s + 3, { avoidWater: false }),
      rule(['flower_yellowB', 'flower_redB', 'grass_large'], 700, 0.8, 50, [3, 4.5], s + 4),
    ],
  },

  farm: {
    id: 'farm',
    hazards: ['crop_pumpkin'],
    palette: { grassA: '#94c84a', grassB: '#c9d65c', shoulder: '#b49c5a', sand: '#dac47c', rock: '#9a8e7a' },
    noiseAmplitude: 4,
    lakes: true,
    lighting: { ...DAY_LIGHT, sunDirection: [-0.7, 0.55, -0.4], sunColor: '#ffe1b0', sunIntensity: 2.5, groundColor: '#8a8a3a' },
    sky: { ...DAY_SKY, horizon: '#ffe9c4', sunGlow: '#ffe0a0', fogColor: '#f1e6cf', clouds: 30 },
    mountains: { low: '#7aa84a', mid: '#9a9a7a', peak: '#d0d0c0' },
    music: 'music-menu',
    halfWidth: 9,
    scatter: (s) => [
      rule(['crops_cornStageD', 'crops_wheatStageB'], 900, 6, 120, [4, 6], s + 1),
      rule(['crop_pumpkin', 'crop_melon'], 260, 2, 60, [3, 5], s + 2),
      rule(['tree_blocks', 'tree_default', 'tree_oak', 'tree_fat'], 360, 12, 300, [5.5, 8.5], s + 3, { castShadow: true }),
      rule(['log_stack', 'log_stackLarge', 'fence_planks', 'stump_round'], 120, 3, 80, [3, 5], s + 4),
      rule(FLOWERS, 600, 0.8, 50, [3, 4.5], s + 5),
    ],
    landmarks: () => [
      { type: 'windmill', position: [0, 0, 0], yaw: 200, scale: 1.1 },
      { type: 'balloon', position: [120, 90, -80], params: { color: 0 } },
      { type: 'balloon', position: [-160, 80, 140], params: { color: 1 } },
    ],
  },

  alpine: {
    id: 'alpine',
    hazards: ['log_stack'],
    palette: { grassA: '#3f9a45', grassB: '#62b357', shoulder: '#4a8d3e', sand: '#cfc59a', rock: '#8c8c94' },
    noiseAmplitude: 7,
    lakes: true,
    liquid: { color: '#2a8fb0' },
    lighting: { ...DAY_LIGHT, sunColor: '#f4f6ff', sunIntensity: 2.4, skyColor: '#d6ecff', groundColor: '#4a7a3a' },
    sky: { ...DAY_SKY, top: '#2a78d8', horizon: '#d0ecff', fogColor: '#d4ebfb', fogNear: 140, clouds: 30 },
    mountains: { low: '#3f7a45', mid: '#7f8494', peak: '#ffffff', snow: true },
    music: 'music-sunny',
    halfWidth: 8.5,
    scatter: (s) => [
      rule(PINES, 1100, 6, 380, [6.5, 11], s + 1, { castShadow: true }),
      rule(['tree_pineGroundA', 'tree_pineSmallA'], 500, 2, 60, [3.5, 6], s + 2),
      rule(TALL_ROCKS, 140, 6, 200, [3, 7], s + 3, { avoidWater: false }),
      rule(['grass_large', 'flower_purpleA'], 500, 0.8, 40, [3, 4.5], s + 4),
    ],
  },

  desert: {
    id: 'desert',
    hazards: ['cactus_tall', 'cactus_short'],
    palette: { grassA: '#e2c07c', grassB: '#d6aa68', shoulder: '#c99a5b', sand: '#f0d9a0', rock: '#b5734a' },
    noiseAmplitude: 6,
    lakes: false,
    lighting: { ...DAY_LIGHT, sunDirection: [-0.4, 0.85, -0.2], sunColor: '#fff0cc', sunIntensity: 3, skyColor: '#ffe9c4', groundColor: '#b88a5a', exposure: 1.02 },
    sky: { ...DAY_SKY, top: '#3c95e0', horizon: '#ffe2b0', bottom: '#fff0d8', fogColor: '#f6dcb4', fogNear: 180, fogFar: 1200, clouds: 6 },
    mountains: { low: '#c9905a', mid: '#b56a3e', peak: '#e0a070' },
    music: 'music-dunes',
    halfWidth: 9.5,
    scatter: (s) => [
      rule(['cactus_tall', 'cactus_short'], 520, 3, 220, [4, 7], s + 1, { castShadow: true }),
      rule(TALL_ROCKS, 260, 8, 260, [5, 12], s + 2, { castShadow: true, tint: '#c9784a', tintAmount: 0.45 }),
      rule(TALL_ROCKS, 70, 120, 420, [22, 42], s + 3, { tint: '#b86a40', tintAmount: 0.55 }),
      rule(['stump_old', 'stump_oldTall', 'rock_largeE'], 160, 2, 120, [2.5, 5], s + 4, { tint: '#c9a07a', tintAmount: 0.3 }),
    ],
  },

  autumn: {
    id: 'autumn',
    hazards: ['crop_pumpkin', 'stump_round'],
    palette: { grassA: '#9cae45', grassB: '#c8a44a', shoulder: '#8d8a3c', sand: '#d9b77a', rock: '#8c7d6c' },
    noiseAmplitude: 6,
    lakes: true,
    liquid: { color: '#3d8fa8' },
    lighting: { ...DAY_LIGHT, sunDirection: [-0.6, 0.6, -0.5], sunColor: '#ffd8a8', sunIntensity: 2.4, skyColor: '#ffe6c8', groundColor: '#8a6a3a' },
    sky: { ...DAY_SKY, top: '#4a86d0', horizon: '#ffdcb0', sunGlow: '#ffcf90', fogColor: '#f0d8bc', clouds: 28 },
    mountains: { low: '#a8743a', mid: '#8a7a6a', peak: '#d8c8b8' },
    music: 'music-menu',
    halfWidth: 9,
    scatter: (s) => [
      rule(FALL, 900, 6, 300, [5.5, 9], s + 1, { castShadow: true }),
      rule(['crop_pumpkin', 'mushroom_tan', 'mushroom_tanGroup', 'mushroom_red'], 300, 1.5, 60, [3, 5], s + 2),
      rule(['log_stack', 'stump_round', 'log_large', 'stump_oldTall'], 160, 3, 100, [3, 5], s + 3),
      rule(BUSHES, 300, 1.5, 40, [3.5, 6], s + 4, { tint: '#d08a3a', tintAmount: 0.4 }),
    ],
  },

  mushroom: {
    id: 'mushroom',
    hazards: ['mushroom_redTall', 'mushroom_tanTall'],
    palette: { grassA: '#4f8a5a', grassB: '#6aa067', shoulder: '#3e6f4a', sand: '#b9a8c8', rock: '#6f6a80' },
    noiseAmplitude: 6,
    lakes: true,
    liquid: { color: '#6a5fe0', emissive: '#3a2a90', emissiveIntensity: 0.6 },
    lighting: { sunDirection: [-0.5, 0.55, 0.4], sunColor: '#ffb8e8', sunIntensity: 1.7, skyColor: '#b49aff', groundColor: '#3a4a5a', hemiIntensity: 1.2, exposure: 1.1 },
    sky: { top: '#2c1f63', horizon: '#e79bd2', bottom: '#f3c8e6', sunGlow: '#ffb0dc', fogColor: '#b48ac8', fogNear: 120, fogFar: 950, clouds: 12, stars: 0.5 },
    mountains: { low: '#3a5a5a', mid: '#5a4a7a', peak: '#a08ac8' },
    music: 'music-neon',
    halfWidth: 9,
    scatter: (s) => [
      rule(['mushroom_redTall', 'mushroom_tanTall', 'mushroom_redGroup', 'mushroom_tanGroup'], 380, 4, 220, [8, 16], s + 1, { castShadow: true }),
      rule(DARK, 600, 10, 340, [6, 9.5], s + 2, { castShadow: true }),
      rule(['mushroom_red', 'mushroom_tan', 'stump_round', 'stump_old'], 500, 1.2, 60, [3, 5], s + 3),
      rule(['grass_large', 'flower_purpleA'], 600, 0.8, 40, [3, 4.5], s + 4),
    ],
  },

  ruins: {
    id: 'ruins',
    hazards: ['statue_column', 'statue_columnDamaged'],
    palette: { grassA: '#6aae45', grassB: '#93c05a', shoulder: '#c2b48a', sand: '#d8c99a', rock: '#a89c84' },
    noiseAmplitude: 6,
    lakes: true,
    liquid: { color: '#3aa69e' },
    lighting: { ...DAY_LIGHT, sunDirection: [-0.45, 0.8, 0.3], sunColor: '#fff0d0' },
    sky: { ...DAY_SKY, horizon: '#d8f0e0', fogColor: '#d6ecd8', clouds: 22 },
    mountains: { low: '#4a8a4a', mid: '#7a8a6a', peak: '#b0b8a0' },
    music: 'music-dunes',
    halfWidth: 9,
    scatter: (s) => [
      rule(RUINS, 260, 3, 140, [5, 9], s + 1, { castShadow: true, avoidWater: false }),
      rule([...PALMS.slice(0, 3), ...DARK.slice(0, 3)], 640, 8, 320, [6, 10], s + 2, { castShadow: true }),
      rule(['plant_bushLargeTriangle', 'plant_flatTall', 'plant_bushDetailed'], 500, 1.5, 50, [3.5, 6], s + 3),
      rule(['stone_tallA', 'stone_tallB', 'stone_tallC', 'stone_largeA', 'stone_largeB'], 140, 4, 160, [3, 7], s + 4, { avoidWater: false }),
    ],
  },

  snow: {
    id: 'snow',
    hazards: ['rock_largeA'],
    palette: { grassA: '#eef3fa', grassB: '#dde7f2', shoulder: '#cfdbe8', sand: '#e8eef5', rock: '#9aa3b2' },
    noiseAmplitude: 7,
    lakes: true,
    liquid: { color: '#bfe6f7', opacity: 0.96 },
    lighting: { sunDirection: [-0.5, 0.7, -0.4], sunColor: '#f0f6ff', sunIntensity: 2.1, skyColor: '#e4f0ff', groundColor: '#c0cad8', hemiIntensity: 1.3, exposure: 0.98 },
    sky: { top: '#6fa3dc', horizon: '#e9f3ff', bottom: '#f6faff', sunGlow: '#ffffff', fogColor: '#e2ecf6', fogNear: 110, fogFar: 900, clouds: 34 },
    mountains: { low: '#d8e2ee', mid: '#a8b4c4', peak: '#ffffff', snow: true },
    music: 'music-frost',
    halfWidth: 9,
    scatter: (s) => [
      rule(PINES, 900, 6, 380, [6.5, 11], s + 1, { castShadow: true, tint: '#ffffff', tintAmount: 0.55 }),
      rule(['tree_pineGroundA', 'tree_pineSmallA'], 380, 2, 60, [3.5, 6], s + 2, { tint: '#ffffff', tintAmount: 0.6 }),
      rule(ROCKS, 160, 4, 200, [3, 7], s + 3, { tint: '#e8eef8', tintAmount: 0.35, avoidWater: false }),
    ],
  },

  volcano: {
    id: 'volcano',
    hazards: ['rock_tallA', 'rock_tallB'],
    palette: { grassA: '#3d322d', grassB: '#4b3b33', shoulder: '#2e2622', sand: '#5a4538', rock: '#2a2422' },
    noiseAmplitude: 7,
    lakes: true,
    liquid: { color: '#ff6a1a', emissive: '#ff3a00', emissiveIntensity: 1.8, opacity: 1 },
    lighting: { sunDirection: [-0.3, 0.6, -0.6], sunColor: '#ffb08a', sunIntensity: 2, skyColor: '#ff9a7a', groundColor: '#4a2a1e', hemiIntensity: 1.1, exposure: 1.08 },
    sky: { top: '#2a0d12', horizon: '#ff7a3a', bottom: '#ffb070', sunGlow: '#ff8a4a', fogColor: '#6a3426', fogNear: 110, fogFar: 900, clouds: 0, stars: 0.25 },
    mountains: { low: '#2a2020', mid: '#3a2a26', peak: '#5a3a30' },
    music: 'music-volcano',
    halfWidth: 9,
    scatter: (s) => [
      rule(TALL_ROCKS, 380, 5, 300, [4, 11], s + 1, { castShadow: true, tint: '#2a2222', tintAmount: 0.65, avoidWater: false }),
      rule(['tree_thin_dark', 'tree_thin', 'stump_oldTall', 'stump_old'], 360, 4, 220, [4, 7], s + 2, { tint: '#2a201c', tintAmount: 0.6 }),
      rule(['rock_largeA', 'rock_largeC', 'stone_largeA'], 220, 2, 140, [2.5, 6], s + 3, { tint: '#3a2a26', tintAmount: 0.6, avoidWater: false }),
    ],
    landmarks: () => [{ type: 'volcano', params: { distance: 520 } }],
  },

  space: {
    id: 'space',
    palette: { grassA: '#10102a', grassB: '#10102a', shoulder: '#10102a', sand: '#10102a', rock: '#10102a' },
    noiseAmplitude: 0,
    lakes: false,
    lighting: { sunDirection: [0.3, 0.8, 0.4], sunColor: '#d8ccff', sunIntensity: 1.4, skyColor: '#8a7aff', groundColor: '#2a1a4a', hemiIntensity: 1.5, exposure: 1.15 },
    sky: { top: '#03031a', horizon: '#2a1660', bottom: '#120830', sunGlow: '#b07aff', fogColor: '#1a1040', fogNear: 300, fogFar: 1500, clouds: 0, stars: 1 },
    mountains: null,
    music: 'music-neon',
    halfWidth: 9,
    noCrowd: true,
    scatter: () => [],
  },

  sky: {
    id: 'sky',
    palette: { grassA: '#ffffff', grassB: '#ffffff', shoulder: '#ffffff', sand: '#ffffff', rock: '#ffffff' },
    noiseAmplitude: 0,
    lakes: false,
    lighting: { ...DAY_LIGHT, sunIntensity: 2.8, skyColor: '#e0f2ff', groundColor: '#ffffff', hemiIntensity: 1.4, exposure: 1.05 },
    sky: { top: '#3f8fe8', horizon: '#dff3ff', bottom: '#ffffff', sunGlow: '#fff4cf', fogColor: '#e8f4ff', fogNear: 260, fogFar: 1500, clouds: 40 },
    mountains: null,
    music: 'music-sunny',
    halfWidth: 9,
    noCrowd: true,
    scatter: () => [],
  },

  city: {
    id: 'city',
    palette: { grassA: '#2b2f3a', grassB: '#353a4a', shoulder: '#3a3f4f', sand: '#444a5c', rock: '#555b6e' },
    noiseAmplitude: 1.5,
    lakes: false,
    lighting: { sunDirection: [0.4, 0.75, 0.5], sunColor: '#a8b8ff', sunIntensity: 1.1, skyColor: '#6a5ad8', groundColor: '#1a1a2a', hemiIntensity: 1.25, exposure: 1.15 },
    sky: { top: '#05061a', horizon: '#3a2470', bottom: '#5a2a7a', sunGlow: '#8a7aff', fogColor: '#1e1838', fogNear: 120, fogFar: 950, clouds: 0, stars: 1 },
    mountains: null,
    music: 'music-neon',
    halfWidth: 9.5,
    noCrowd: true,
    scatter: (s) => [rule(['tree_cone_dark', 'tree_default_dark'], 160, 3, 18, [4, 6], s + 1)],
    landmarks: () => [{ type: 'skyline', params: { count: 260 } }],
    props: (L) => [{ model: 'lightPostModern', distance: 20, side: 'left', wallOffset: 0.8, scale: 9, repeat: { every: 34, until: L - 20 } }],
  },

  // ---------------------------------------------------------------- course-specific worlds

  /** Coral Cove: white-sand islet in a turquoise lagoon (not Palm Bay's resort jungle). */
  beach: {
    id: 'beach',
    palette: { grassA: '#f2e2b8', grassB: '#e9d6a4', shoulder: '#f4e6c2', sand: '#fbf0d2', rock: '#c8b89a' },
    noiseAmplitude: 2.5,
    lakes: true,
    liquid: { color: '#2fd6d0', opacity: 0.82 },
    lighting: { ...DAY_LIGHT, sunDirection: [-0.35, 0.85, 0.2], sunIntensity: 3, skyColor: '#d8fbff', groundColor: '#f0e0b0', exposure: 1.06 },
    sky: { ...DAY_SKY, top: '#0f9ae8', horizon: '#c8f8ff', bottom: '#e8fcff', fogColor: '#d2f6ff', fogNear: 220, fogFar: 1400, clouds: 14 },
    mountains: { low: '#e8d6a8', mid: '#6fb07a', peak: '#4f9a6a' },
    music: 'music-sunny',
    halfWidth: 9,
    hazards: ['rock_largeE', 'rock_largeF'],
    scatter: (s) => [
      rule(['tree_palmBend', 'tree_palmDetailedTall', 'tree_palmTall', 'tree_palmShort'], 340, 5, 200, [6.5, 10.5], s + 1, { castShadow: true }),
      rule(['grass_large', 'plant_flatTall'], 420, 1, 40, [2.5, 4], s + 2, { tint: '#d8c890', tintAmount: 0.35 }),
      rule(['rock_largeE', 'rock_largeF', 'rock_largeB'], 90, 6, 160, [2, 5], s + 3, { avoidWater: false, tint: '#e8dcc0', tintAmount: 0.4 }),
    ],
  },

  /** River Rapids: lush valley with white water, mossy rocks and mill country. */
  river: {
    id: 'river',
    palette: { grassA: '#4fae4a', grassB: '#7cc35a', shoulder: '#5a9a48', sand: '#c9c2a0', rock: '#7d8a8a' },
    noiseAmplitude: 6,
    lakes: true,
    liquid: { color: '#3fb8e0', opacity: 0.86 },
    lighting: { ...DAY_LIGHT, sunDirection: [-0.6, 0.72, -0.2], sunColor: '#fff6e0', groundColor: '#4a7a3a' },
    sky: { ...DAY_SKY, top: '#3a8ee0', horizon: '#d8f2ff', fogColor: '#d4eef4', fogNear: 150, clouds: 30 },
    mountains: { low: '#3f8a4a', mid: '#6f8f7a', peak: '#c8d8d0' },
    music: 'music-sunny',
    halfWidth: 9,
    hazards: ['log_stack'],
    scatter: (s) => [
      rule(['tree_oak', 'tree_detailed', 'tree_tall', 'tree_pineRoundA', 'tree_pineTallA_detailed'], 760, 6, 320, [6, 10], s + 1, { castShadow: true }),
      rule(BUSHES, 420, 1.5, 45, [3.5, 6], s + 2),
      rule(['rock_largeA', 'rock_largeC', 'rock_largeD'], 220, 3, 160, [2.5, 6], s + 3, { avoidWater: false, tint: '#5a7a5a', tintAmount: 0.25 }),
      rule(['flower_purpleA', 'flower_yellowA', 'grass_large', 'lily_large'], 700, 0.8, 45, [3, 4.5], s + 4),
    ],
  },

  /** Jungle Falls: dense, misty rainforest under cliffs and cascades. */
  jungle: {
    id: 'jungle',
    palette: { grassA: '#2f8a3a', grassB: '#4fa040', shoulder: '#6a5a3a', sand: '#b8a070', rock: '#5f6a52' },
    noiseAmplitude: 7,
    lakes: true,
    liquid: { color: '#2aa898', opacity: 0.88 },
    lighting: { ...DAY_LIGHT, sunDirection: [-0.3, 0.86, 0.35], sunColor: '#fff2c8', sunIntensity: 2.3, skyColor: '#cdeedd', groundColor: '#2f5a2a', hemiIntensity: 1.2 },
    sky: { ...DAY_SKY, top: '#3d9a8a', horizon: '#d8f0d0', bottom: '#eaf6e0', fogColor: '#c4e2c8', fogNear: 90, fogFar: 760, clouds: 24 },
    mountains: { low: '#2a6a3a', mid: '#3f7a4a', peak: '#6a9a6a' },
    music: 'music-dunes',
    halfWidth: 9,
    hazards: ['statue_head', 'statue_block'],
    scatter: (s) => [
      rule([...PALMS, 'tree_tall_dark', 'tree_oak_dark', 'tree_plateau_dark'], 1100, 5, 300, [7, 12], s + 1, { castShadow: true }),
      rule(['plant_bushLargeTriangle', 'plant_flatTall', 'plant_bushDetailed', 'plant_bushLarge'], 900, 1.2, 50, [3.5, 7], s + 2),
      rule(['hanging_moss', 'grass_large'], 400, 1, 40, [3, 5], s + 3),
      rule(['statue_head', 'statue_columnDamaged', 'stone_tallA'], 40, 8, 120, [4, 7], s + 4, { castShadow: true, tint: '#4a6a3a', tintAmount: 0.35 }),
    ],
  },

  /** Moonlit Marsh: a blue night bog — fog, dead trees, lily pads, will-o'-wisps. */
  marsh: {
    id: 'marsh',
    palette: { grassA: '#3a5a46', grassB: '#4a6a4a', shoulder: '#3a4a3a', sand: '#5a5a48', rock: '#4a5058' },
    noiseAmplitude: 3,
    lakes: true,
    liquid: { color: '#2a4a48', emissive: '#18403a', emissiveIntensity: 0.4, opacity: 0.92 },
    lighting: { sunDirection: [0.35, 0.6, -0.5], sunColor: '#bcd4ff', sunIntensity: 1.5, skyColor: '#7a8ad8', groundColor: '#1a2a2a', hemiIntensity: 1.15, exposure: 1.12 },
    sky: { top: '#060a24', horizon: '#3a4a7a', bottom: '#4a5a7a', sunGlow: '#e8f0ff', fogColor: '#2a3654', fogNear: 70, fogFar: 640, clouds: 10, stars: 0.9 },
    mountains: { low: '#1a2a2a', mid: '#2a3446', peak: '#4a5468' },
    music: 'music-neon',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['stump_oldTall', 'stump_old'],
    scatter: (s) => [
      rule(['tree_thin_dark', 'tree_default_dark', 'tree_plateau_dark', 'tree_cone_dark'], 620, 6, 280, [6, 10], s + 1, { castShadow: true, tint: '#2a3a3a', tintAmount: 0.35 }),
      rule(['stump_old', 'stump_oldTall', 'log_large'], 260, 2, 90, [3, 5], s + 2, { tint: '#3a3a30', tintAmount: 0.3 }),
      rule(['lily_large', 'grass_large', 'hanging_moss'], 700, 0.8, 50, [3, 5], s + 3, { avoidWater: false }),
      rule(['mushroom_tan', 'mushroom_tanGroup'], 160, 1, 40, [3, 5], s + 4),
    ],
  },

  /** Clockwork Factory: brick, steel and smog at golden hour. */
  factory: {
    id: 'factory',
    palette: { grassA: '#5a5650', grassB: '#6a645a', shoulder: '#4a4844', sand: '#7a6a58', rock: '#5a4a42' },
    noiseAmplitude: 1.2,
    lakes: false,
    lighting: { sunDirection: [-0.7, 0.5, 0.3], sunColor: '#ffc890', sunIntensity: 2.3, skyColor: '#d8b89a', groundColor: '#4a3a30', hemiIntensity: 1.1, exposure: 1.06 },
    sky: { top: '#5a5a7a', horizon: '#e8a070', bottom: '#d89a7a', sunGlow: '#ffb070', fogColor: '#b08a78', fogNear: 120, fogFar: 900, clouds: 12 },
    mountains: null,
    music: 'music-volcano',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['pylon'],
    scatter: (s) => [rule(['rock_largeA', 'rock_largeC'], 60, 4, 60, [2, 4], s + 1, { tint: '#5a5048', tintAmount: 0.5 })],
  },

  /** Glacier Gauntlet: blue ice and a frozen sea under an aurora. */
  glacier: {
    id: 'glacier',
    palette: { grassA: '#d8ecf8', grassB: '#c4e0f2', shoulder: '#b8d8ee', sand: '#e0f0fa', rock: '#7fa8c8' },
    noiseAmplitude: 8,
    lakes: true,
    liquid: { color: '#7ad0f0', emissive: '#2a80b0', emissiveIntensity: 0.25, opacity: 0.95 },
    lighting: { sunDirection: [0.4, 0.45, -0.6], sunColor: '#d8f0ff', sunIntensity: 1.9, skyColor: '#9ad8ff', groundColor: '#8ab0d0', hemiIntensity: 1.35, exposure: 1.0 },
    sky: { top: '#0a1a40', horizon: '#3ad8b0', bottom: '#a8e8ff', sunGlow: '#9affd8', fogColor: '#7ab8d0', fogNear: 120, fogFar: 900, clouds: 8, stars: 0.6 },
    mountains: { low: '#a8d0e8', mid: '#6aa0c8', peak: '#e8f8ff', snow: true },
    music: 'music-frost',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['rock_largeB'],
    scatter: (s) => [
      rule(TALL_ROCKS, 260, 5, 260, [5, 12], s + 1, { castShadow: true, tint: '#a8dcff', tintAmount: 0.7, avoidWater: false }),
      rule(['tree_pineSmallA', 'tree_pineGroundA'], 200, 4, 120, [3.5, 6], s + 2, { tint: '#ffffff', tintAmount: 0.7 }),
      rule(ROCKS, 160, 3, 160, [2.5, 6], s + 3, { tint: '#c8ecff', tintAmount: 0.6, avoidWater: false }),
    ],
  },

  /** Thunder Ridge: red mesas under a bruised storm sky. */
  mesa: {
    id: 'mesa',
    palette: { grassA: '#a8603a', grassB: '#b8744a', shoulder: '#8a5038', sand: '#c88a5a', rock: '#7a3a2a' },
    noiseAmplitude: 8,
    lakes: false,
    lighting: { sunDirection: [-0.2, 0.7, 0.6], sunColor: '#d8d0ff', sunIntensity: 1.7, skyColor: '#8a8aa8', groundColor: '#5a3020', hemiIntensity: 1.2, exposure: 1.08 },
    sky: { top: '#1a1a30', horizon: '#7a6a80', bottom: '#9a7a7a', sunGlow: '#b8b0ff', fogColor: '#5a4a5a', fogNear: 110, fogFar: 820, clouds: 30 },
    mountains: { low: '#8a4a30', mid: '#a85a38', peak: '#c87a4a' },
    music: 'music-volcano',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['rock_tallC', 'rock_tallD'],
    scatter: (s) => [
      rule(TALL_ROCKS, 300, 6, 300, [6, 16], s + 1, { castShadow: true, tint: '#a8502a', tintAmount: 0.55 }),
      rule(TALL_ROCKS, 60, 140, 420, [26, 48], s + 2, { tint: '#9a4a2a', tintAmount: 0.6 }),
      rule(['cactus_short', 'stump_old', 'rock_largeE'], 200, 2, 120, [2.5, 5], s + 3, { tint: '#8a5a3a', tintAmount: 0.3 }),
    ],
  },

  /** Magma Core: a black basalt caldera under a red-hot sky. */
  magma: {
    id: 'magma',
    palette: { grassA: '#201a1e', grassB: '#2a1e1e', shoulder: '#1e1818', sand: '#3a2420', rock: '#1a1416' },
    noiseAmplitude: 6,
    lakes: true,
    liquid: { color: '#ff4a10', emissive: '#ff2a00', emissiveIntensity: 2.2, opacity: 1 },
    lighting: { sunDirection: [0.2, 0.7, -0.6], sunColor: '#ff8a5a', sunIntensity: 1.7, skyColor: '#ff5a3a', groundColor: '#3a1010', hemiIntensity: 1.15, exposure: 1.12 },
    sky: { top: '#0a0206', horizon: '#c8301a', bottom: '#ff6a2a', sunGlow: '#ff4a1a', fogColor: '#4a1410', fogNear: 90, fogFar: 760, clouds: 0, stars: 0.15 },
    mountains: { low: '#1a1010', mid: '#2a1414', peak: '#ff4a1a' },
    music: 'music-volcano',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['rock_tallE', 'rock_tallF'],
    scatter: (s) => [
      rule(TALL_ROCKS, 420, 5, 300, [5, 13], s + 1, { castShadow: true, tint: '#140e10', tintAmount: 0.8, avoidWater: false }),
      rule(['rock_largeA', 'rock_largeD', 'stone_tallB'], 240, 2, 140, [2.5, 6], s + 2, { tint: '#1a1214', tintAmount: 0.75, avoidWater: false }),
    ],
  },

  /** Space variants: each cosmic course has its own nebula. */
  starlight: {
    id: 'starlight',
    palette: { grassA: '#10102a', grassB: '#10102a', shoulder: '#10102a', sand: '#10102a', rock: '#10102a' },
    noiseAmplitude: 0,
    lakes: false,
    lighting: { sunDirection: [0.3, 0.8, 0.4], sunColor: '#cfe0ff', sunIntensity: 1.5, skyColor: '#6a8aff', groundColor: '#1a2a5a', hemiIntensity: 1.5, exposure: 1.15 },
    sky: { top: '#01041a', horizon: '#14306a', bottom: '#0a1440', sunGlow: '#7ab0ff', fogColor: '#0e1a40', fogNear: 300, fogFar: 1500, clouds: 0, stars: 1 },
    mountains: null,
    music: 'music-neon',
    halfWidth: 9,
    noCrowd: true,
    scatter: () => [],
  },
  comet: {
    id: 'comet',
    palette: { grassA: '#10102a', grassB: '#10102a', shoulder: '#10102a', sand: '#10102a', rock: '#10102a' },
    noiseAmplitude: 0,
    lakes: false,
    lighting: { sunDirection: [-0.4, 0.75, 0.3], sunColor: '#d8fff0', sunIntensity: 1.5, skyColor: '#4adcc8', groundColor: '#0a2a2a', hemiIntensity: 1.45, exposure: 1.15 },
    sky: { top: '#020a10', horizon: '#0a4a4a', bottom: '#06202a', sunGlow: '#5affd8', fogColor: '#08262a', fogNear: 300, fogFar: 1500, clouds: 0, stars: 1 },
    mountains: null,
    music: 'music-neon',
    halfWidth: 9,
    noCrowd: true,
    scatter: () => [],
  },
  prism: {
    id: 'prism',
    palette: { grassA: '#10102a', grassB: '#10102a', shoulder: '#10102a', sand: '#10102a', rock: '#10102a' },
    noiseAmplitude: 0,
    lakes: false,
    lighting: { sunDirection: [0.3, 0.8, 0.4], sunColor: '#ffe0ff', sunIntensity: 1.3, skyColor: '#c88aff', groundColor: '#3a1a4a', hemiIntensity: 1.6, exposure: 1.15 },
    sky: { top: '#05021a', horizon: '#4a1a6a', bottom: '#200a3a', sunGlow: '#ff9aff', fogColor: '#1e0e3a', fogNear: 320, fogFar: 1600, clouds: 0, stars: 1 },
    mountains: null,
    music: 'music-neon',
    halfWidth: 9,
    noCrowd: true,
    scatter: () => [],
  },

  // ================================================================ World Tour II

  /** Sakura Hills: cherry blossom on green hills, spring sun, petals everywhere. */
  sakura: {
    id: 'sakura',
    palette: { grassA: '#7cc95a', grassB: '#a7d97a', shoulder: '#e8b8c8', sand: '#f2d8dc', rock: '#9a8a8e' },
    noiseAmplitude: 6,
    lakes: true,
    liquid: { color: '#5ab8d8', opacity: 0.88 },
    lighting: { ...DAY_LIGHT, sunColor: '#fff0f0', skyColor: '#ffe0ee', groundColor: '#7a9a5a', exposure: 1.08 },
    sky: { ...DAY_SKY, top: '#5aa0e8', horizon: '#ffe4f0', bottom: '#fff4f8', sunGlow: '#fff0f4', fogColor: '#f8e0ec', fogNear: 150, fogFar: 1100, clouds: 20 },
    mountains: { low: '#6aa45a', mid: '#9a9ab8', peak: '#ffffff', snow: true },
    music: 'music-sunny',
    halfWidth: 9,
    hazards: ['stone_tallA', 'stone_tallB'],
    scatter: (s) => [
      rule(TREES, 640, 6, 240, [6, 9.5], s + 1, { castShadow: true, tint: '#ffb3d1', tintAmount: 0.6 }),
      rule(['tree_detailed', 'tree_fat'], 160, 30, 300, [8, 11], s + 2, { castShadow: true, tint: '#ffffff', tintAmount: 0.45 }),
      rule(BUSHES, 380, 1.5, 40, [3.5, 6], s + 3, { tint: '#ff9fc4', tintAmount: 0.35 }),
      rule(['stone_tallA', 'stone_largeA', 'rock_largeB'], 90, 4, 120, [2.5, 5], s + 4, { tint: '#b8b0b4', tintAmount: 0.4 }),
      rule(['flower_redA', 'flower_purpleA', 'grass_large'], 900, 0.8, 50, [3, 4.5], s + 5, { tint: '#ffc0dc', tintAmount: 0.5 }),
    ],
  },

  /** Lavender Fields: purple rows to the horizon, golden afternoon, stone farmhouses. */
  lavender: {
    id: 'lavender',
    palette: { grassA: '#7a6ab8', grassB: '#9a86d0', shoulder: '#c8b48a', sand: '#e0cfa0', rock: '#a8988a' },
    noiseAmplitude: 4,
    lakes: false,
    lighting: { ...DAY_LIGHT, sunDirection: [-0.7, 0.5, -0.3], sunColor: '#ffe2b0', sunIntensity: 2.6, skyColor: '#e8d8ff', groundColor: '#6a5a8a', exposure: 1.06 },
    sky: { ...DAY_SKY, top: '#3d7fd8', horizon: '#ffe6c8', bottom: '#fff2e0', sunGlow: '#ffe0a8', fogColor: '#e8dcec', fogNear: 170, fogFar: 1200, clouds: 16 },
    mountains: { low: '#8a7ab0', mid: '#a89cb8', peak: '#e8e0f0' },
    music: 'music-menu',
    halfWidth: 9,
    hazards: ['log_stack'],
    scatter: (s) => [
      rule(['flower_purpleA', 'grass_large'], 2600, 1, 160, [3.5, 5.5], s + 1, { tint: '#9a6ad8', tintAmount: 0.7 }),
      rule(['tree_tall', 'tree_thin', 'tree_cone'], 260, 8, 300, [7, 12], s + 2, { castShadow: true, tint: '#3a6a3a', tintAmount: 0.35 }),
      rule(['tree_oak', 'tree_default'], 120, 20, 260, [6, 9], s + 3, { castShadow: true, tint: '#8aa04a', tintAmount: 0.25 }),
      rule(['log_stack', 'fence_planks', 'stone_largeA'], 90, 3, 70, [3, 5], s + 4),
    ],
  },

  /** Savanna Sprint: tall gold grass, flat-topped acacias, kopje boulders, a red-dust road. */
  savanna: {
    id: 'savanna',
    palette: { grassA: '#c8a84a', grassB: '#d8bc62', shoulder: '#b8784a', sand: '#d8a868', rock: '#8a6a4a' },
    noiseAmplitude: 5,
    lakes: true,
    liquid: { color: '#6a9a8a', opacity: 0.9 },
    lighting: { ...DAY_LIGHT, sunDirection: [0.6, 0.5, -0.5], sunColor: '#ffd89a', sunIntensity: 2.8, skyColor: '#ffe8c0', groundColor: '#8a6a3a', exposure: 1.06 },
    sky: { ...DAY_SKY, top: '#3a8ad8', horizon: '#ffe0a8', bottom: '#fff0d0', sunGlow: '#ffd890', fogColor: '#f0d8a8', fogNear: 200, fogFar: 1300, clouds: 10 },
    mountains: { low: '#a8884a', mid: '#9a7a5a', peak: '#c8a880' },
    music: 'music-dunes',
    halfWidth: 9,
    hazards: ['rock_largeD', 'rock_largeE'],
    scatter: (s) => [
      rule(['tree_plateau_dark', 'tree_plateau_fall'], 260, 8, 320, [7, 11], s + 1, { castShadow: true, tint: '#6a8a3a', tintAmount: 0.55 }),
      rule(['grass_large', 'plant_flatTall'], 2000, 1, 120, [3.5, 6], s + 2, { tint: '#d8b860', tintAmount: 0.7 }),
      rule(['rock_largeD', 'rock_largeE', 'rock_tallB'], 140, 6, 260, [4, 10], s + 3, { castShadow: true, tint: '#a8784a', tintAmount: 0.4 }),
      rule(['plant_bush', 'cactus_short'], 200, 2, 90, [2.5, 4.5], s + 4, { tint: '#8a8a3a', tintAmount: 0.4 }),
    ],
    landmarks: () => [{ type: 'balloon', position: [80, 90, -60], params: { color: 3 } }, { type: 'balloon', position: [-120, 110, 90], params: { color: 1 } }],
  },

  /** Tulip Polder: dead-flat green, stripes of tulips, canals and windmills. */
  polder: {
    id: 'polder',
    palette: { grassA: '#5ab84a', grassB: '#7ac85a', shoulder: '#4aa83e', sand: '#d8c890', rock: '#8a8478' },
    noiseAmplitude: 1.2,
    lakes: true,
    liquid: { color: '#4a90b8', opacity: 0.9 },
    lighting: { ...DAY_LIGHT, sunColor: '#fff6e0', exposure: 1.07 },
    sky: { ...DAY_SKY, top: '#4a8ae0', horizon: '#e4f0ff', fogColor: '#dce8f4', fogNear: 200, fogFar: 1300, clouds: 34 },
    mountains: null,
    music: 'music-sunny',
    halfWidth: 9,
    hazards: ['pylon'],
    scatter: (s) => [
      rule(['flower_redA', 'flower_redB'], 1400, 2, 110, [3.5, 5], s + 1, { tint: '#ff3a3a', tintAmount: 0.45 }),
      rule(['flower_yellowA', 'flower_yellowB'], 1200, 2, 110, [3.5, 5], s + 2, { tint: '#ffd23a', tintAmount: 0.4 }),
      rule(['flower_purpleA'], 700, 2, 110, [3.5, 5], s + 3),
      rule(['tree_tall', 'tree_default'], 220, 30, 320, [6, 9], s + 4, { castShadow: true }),
    ],
    landmarks: () => [
      { type: 'windmill', position: [0, 0, 0], yaw: 120, scale: 1.2 },
      { type: 'balloon', position: [100, 85, 120], params: { color: 2 } },
    ],
  },

  /** Redwood Rise: towering red-barked giants, ferns and morning mist. */
  redwood: {
    id: 'redwood',
    palette: { grassA: '#2e4a2a', grassB: '#3a5a32', shoulder: '#5a3a28', sand: '#6a5040', rock: '#4a4440' },
    noiseAmplitude: 9,
    lakes: true,
    liquid: { color: '#2a4a5a', opacity: 0.92 },
    lighting: { sunDirection: [0.8, 0.22, -0.4], sunColor: '#ff9a5a', sunIntensity: 2.1, skyColor: '#8a7aa8', groundColor: '#2a2018', hemiIntensity: 1.1, exposure: 1.1 },
    sky: { top: '#2a2a5a', horizon: '#ff9a6a', bottom: '#c87a6a', sunGlow: '#ffa060', fogColor: '#5a4a5a', fogNear: 50, fogFar: 460, clouds: 10, stars: 0.3 },
    mountains: { low: '#1a2a1e', mid: '#2a3446', peak: '#5a5a7a' },
    music: 'music-menu',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['stump_oldTall', 'log_large'],
    scatter: (s) => [
      rule(['tree_pineTallA_detailed', 'tree_pineTallB_detailed', 'tree_pineTallC_detailed', 'tree_pineTallD_detailed'], 760, 6, 300, [14, 24], s + 1, { castShadow: true, tint: '#7a3a22', tintAmount: 0.3 }),
      rule(['plant_flatTall', 'plant_bushLargeTriangle', 'grass_large'], 900, 1, 60, [3.5, 6], s + 2, { tint: '#2a5a22', tintAmount: 0.4 }),
      rule(['stump_old', 'stump_oldTall', 'log_large'], 200, 3, 100, [3, 5.5], s + 3, { tint: '#6a3a22', tintAmount: 0.3 }),
      rule(['mushroom_tan', 'mushroom_tanGroup'], 160, 1, 40, [2.5, 4], s + 4),
    ],
  },

  /** Salt Flats: a blinding pink-white salt pan, red buttes far off, heat haze. */
  saltflat: {
    id: 'saltflat',
    palette: { grassA: '#f4ece4', grassB: '#ecdcd4', shoulder: '#e0cfc4', sand: '#f8f0e8', rock: '#b8a090' },
    noiseAmplitude: 0.6,
    lakes: true,
    liquid: { color: '#f0c8c8', opacity: 0.55 },
    lighting: { sunDirection: [-0.3, 0.9, -0.2], sunColor: '#fff4e0', sunIntensity: 2.5, skyColor: '#ffe8d8', groundColor: '#e8d8cc', hemiIntensity: 1.05, exposure: 0.97 },
    sky: { top: '#5a98e0', horizon: '#ffe8d0', bottom: '#fff4e8', sunGlow: '#fff0c8', fogColor: '#f4e2d4', fogNear: 280, fogFar: 1700, clouds: 3 },
    mountains: { low: '#c8906a', mid: '#a86a50', peak: '#d8a888' },
    music: 'music-dunes',
    halfWidth: 9,
    hazards: ['pylon'],
    scatter: (s) => [
      rule(TALL_ROCKS, 40, 160, 420, [30, 60], s + 1, { tint: '#b87a5a', tintAmount: 0.6 }),
      rule(['rock_largeA', 'rock_largeC', 'stone_largeB'], 50, 8, 300, [2, 5], s + 2, { tint: '#ffffff', tintAmount: 0.5 }),
    ],
  },

  /** Painted Canyon: banded badlands — purple, rust and cream layers under a hard sun. */
  badlands: {
    id: 'badlands',
    palette: { grassA: '#b87a5a', grassB: '#9a6a7a', shoulder: '#d8b08a', sand: '#e8c8a0', rock: '#7a4a5a' },
    noiseAmplitude: 10,
    lakes: false,
    lighting: { ...DAY_LIGHT, sunDirection: [0.5, 0.6, -0.5], sunColor: '#ffe0b8', sunIntensity: 2.6, skyColor: '#ffd8c0', groundColor: '#7a4a4a', exposure: 1.05 },
    sky: { ...DAY_SKY, top: '#2a6ad0', horizon: '#ffd8b8', bottom: '#ffe8d0', sunGlow: '#ffd8a0', fogColor: '#e8c0a8', fogNear: 170, fogFar: 1150, clouds: 8 },
    mountains: { low: '#9a5a6a', mid: '#c87a5a', peak: '#f0d0a8' },
    music: 'music-dunes',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['rock_tallA', 'rock_tallB'],
    scatter: (s) => [
      rule(TALL_ROCKS, 360, 5, 320, [7, 18], s + 1, { castShadow: true, tint: '#b8604a', tintAmount: 0.5 }),
      rule(TALL_ROCKS, 140, 6, 300, [6, 14], s + 2, { castShadow: true, tint: '#8a5a8a', tintAmount: 0.5 }),
      rule(TALL_ROCKS, 50, 140, 420, [28, 50], s + 3, { tint: '#e8b88a', tintAmount: 0.55 }),
      rule(['cactus_tall', 'cactus_short', 'plant_bush'], 220, 2, 120, [2.5, 5], s + 4, { tint: '#6a7a4a', tintAmount: 0.3 }),
    ],
  },

  /** Bamboo Grove: walls of green bamboo, stone lanterns, a misty stream. */
  bamboo: {
    id: 'bamboo',
    palette: { grassA: '#5aa04a', grassB: '#78b85a', shoulder: '#4a8a3e', sand: '#c8c09a', rock: '#7a8a7a' },
    noiseAmplitude: 6,
    lakes: true,
    liquid: { color: '#3aa8a0', opacity: 0.86 },
    lighting: { ...DAY_LIGHT, sunDirection: [-0.2, 0.85, -0.4], sunColor: '#f8ffe0', sunIntensity: 2.2, skyColor: '#d8f0d0', groundColor: '#4a7a3a', hemiIntensity: 1.35, exposure: 1.05 },
    sky: { ...DAY_SKY, top: '#5aa0c8', horizon: '#e0f2e0', bottom: '#f0f8ea', sunGlow: '#f8ffe0', fogColor: '#cce4cc', fogNear: 70, fogFar: 600, clouds: 18 },
    mountains: { low: '#3a7a4a', mid: '#5a8a6a', peak: '#a0c0a8' },
    music: 'music-dunes',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['statue_column', 'stone_tallC'],
    scatter: (s) => [
      rule(['tree_thin', 'tree_tall'], 1500, 3, 220, [9, 16], s + 1, { castShadow: true, tint: '#8ac84a', tintAmount: 0.6 }),
      rule(['tree_thin_dark'], 500, 10, 260, [10, 17], s + 2, { tint: '#4a8a3a', tintAmount: 0.4 }),
      rule(['statue_column', 'statue_block'], 40, 3, 30, [2, 3], s + 3, { tint: '#9a9a8a', tintAmount: 0.4 }),
      rule(['grass_large', 'plant_flatTall'], 800, 1, 50, [3, 5], s + 4),
    ],
  },

  /** Highland Moor: heather and bracken, grey skies, lochs and standing stones. */
  moor: {
    id: 'moor',
    palette: { grassA: '#6a6a3a', grassB: '#8a5a6a', shoulder: '#5a5a3a', sand: '#9a8a6a', rock: '#6a6a6e' },
    noiseAmplitude: 9,
    lakes: true,
    liquid: { color: '#3a5a6a', opacity: 0.94 },
    lighting: { sunDirection: [-0.4, 0.6, -0.5], sunColor: '#e8ecf0', sunIntensity: 1.8, skyColor: '#b8c4d0', groundColor: '#4a4a3a', hemiIntensity: 1.35, exposure: 1.06 },
    sky: { top: '#6a7a8a', horizon: '#c8d0d8', bottom: '#d8dce0', sunGlow: '#f0f4f8', fogColor: '#a8b4bc', fogNear: 90, fogFar: 700, clouds: 40 },
    mountains: { low: '#5a5a3a', mid: '#6a6a6e', peak: '#a8a8b0' },
    music: 'music-menu',
    halfWidth: 9,
    hazards: ['stone_tallA', 'stone_tallB'],
    scatter: (s) => [
      rule(['plant_bush', 'grass_large', 'flower_purpleA'], 1800, 1, 200, [3, 5.5], s + 1, { tint: '#8a4a7a', tintAmount: 0.45 }),
      rule(['stone_tallA', 'stone_tallB', 'stone_tallC'], 140, 6, 260, [4, 9], s + 2, { castShadow: true, tint: '#7a7a80', tintAmount: 0.4 }),
      rule(['tree_pineRoundA', 'tree_pineDefaultA'], 120, 30, 300, [6, 9], s + 3, { castShadow: true, tint: '#2a4a2a', tintAmount: 0.3 }),
      rule(ROCKS, 160, 3, 180, [2.5, 6], s + 4, { tint: '#8a8a8a', tintAmount: 0.3, avoidWater: false }),
    ],
  },

  /** Rice Terraces: emerald paddies stepping up a mountain, water everywhere. */
  terraces: {
    id: 'terraces',
    palette: { grassA: '#6ac84a', grassB: '#9ade5a', shoulder: '#8a7a4a', sand: '#b8a070', rock: '#7a7468' },
    noiseAmplitude: 10,
    lakes: true,
    liquid: { color: '#7ac8c0', opacity: 0.8 },
    lighting: { ...DAY_LIGHT, sunDirection: [0.4, 0.7, -0.4], sunColor: '#fff4d8', skyColor: '#d8f4e0', groundColor: '#5a8a3a', exposure: 1.06 },
    sky: { ...DAY_SKY, top: '#4a9ae0', horizon: '#e0f4f0', bottom: '#f0faf4', fogColor: '#d0ece0', fogNear: 120, fogFar: 900, clouds: 30 },
    mountains: { low: '#4a9a4a', mid: '#5a8a5a', peak: '#9ab89a' },
    music: 'music-dunes',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['log_stack'],
    scatter: (s) => [
      rule(['crops_wheatStageB', 'grass_large'], 2200, 2, 160, [3, 4.5], s + 1, { tint: '#7ad84a', tintAmount: 0.6, avoidWater: false }),
      rule(PALMS, 160, 10, 260, [6, 9], s + 2, { castShadow: true }),
      rule(['tree_fat', 'tree_detailed'], 200, 20, 300, [6, 9], s + 3, { castShadow: true }),
      rule(['fence_planks', 'log_stack'], 80, 3, 50, [3, 4.5], s + 4),
    ],
  },

  /** Taiga Trail: dawn over birch and spruce, frost on the moss, a pink sky. */
  taiga: {
    id: 'taiga',
    palette: { grassA: '#8a9a7a', grassB: '#c8d0c4', shoulder: '#a8b0a4', sand: '#d8dcd8', rock: '#6a7078' },
    noiseAmplitude: 7,
    lakes: true,
    liquid: { color: '#6a9ab8', opacity: 0.95 },
    lighting: { sunDirection: [0.8, 0.3, -0.4], sunColor: '#ffc8a8', sunIntensity: 2.1, skyColor: '#e8c8d8', groundColor: '#5a6a5a', hemiIntensity: 1.25, exposure: 1.06 },
    sky: { top: '#4a6aa8', horizon: '#ffb8a0', bottom: '#ffd8c8', sunGlow: '#ffb090', fogColor: '#d8c0c8', fogNear: 110, fogFar: 820, clouds: 14 },
    mountains: { low: '#4a5a5a', mid: '#8a8aa0', peak: '#f8f0f4', snow: true },
    music: 'music-frost',
    halfWidth: 9,
    hazards: ['log_stack', 'stump_round'],
    scatter: (s) => [
      rule(PINES, 680, 6, 300, [7, 13], s + 1, { castShadow: true, tint: '#e8f0f0', tintAmount: 0.25 }),
      rule(['tree_thin', 'tree_tall'], 380, 5, 220, [7, 11], s + 2, { castShadow: true, tint: '#f4f0e8', tintAmount: 0.55 }),
      rule(['rock_largeB', 'rock_largeC', 'stone_largeA'], 160, 3, 160, [2.5, 6], s + 3, { tint: '#d8e0e8', tintAmount: 0.35, avoidWater: false }),
      rule(['grass_large', 'plant_bush'], 600, 1, 40, [3, 4.5], s + 4, { tint: '#c8a8a0', tintAmount: 0.35 }),
    ],
  },

  /** Moonlit Dunes: a blue night desert, an oasis, palms and a huge moon. */
  nightdunes: {
    id: 'nightdunes',
    palette: { grassA: '#4a5a8a', grassB: '#5a6a98', shoulder: '#6a7298', sand: '#7a82a8', rock: '#3a4060' },
    noiseAmplitude: 9,
    lakes: true,
    liquid: { color: '#2a6a9a', emissive: '#1a3a6a', emissiveIntensity: 0.35, opacity: 0.92 },
    lighting: { sunDirection: [-0.3, 0.7, -0.6], sunColor: '#c8d8ff', sunIntensity: 1.6, skyColor: '#7a8ad0', groundColor: '#2a3050', hemiIntensity: 1.3, exposure: 1.14 },
    sky: { top: '#040a24', horizon: '#3a4a8a', bottom: '#5a6aa0', sunGlow: '#f0f4ff', fogColor: '#2a3460', fogNear: 120, fogFar: 900, clouds: 4, stars: 1 },
    mountains: { low: '#3a4470', mid: '#4a5280', peak: '#7a84b0' },
    music: 'music-dunes',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['cactus_tall'],
    scatter: (s) => [
      rule(PALMS, 120, 4, 120, [6, 9], s + 1, { castShadow: true, tint: '#2a4a5a', tintAmount: 0.35 }),
      rule(['cactus_tall', 'cactus_short'], 200, 3, 200, [3, 6], s + 2, { tint: '#3a5a6a', tintAmount: 0.35 }),
      rule(['rock_largeA', 'rock_tallA'], 100, 6, 260, [3, 9], s + 3, { tint: '#4a5070', tintAmount: 0.5 }),
    ],
  },

  /** Haunted Hollow: purple night, dead woods, graves and jack-o'-lanterns. */
  haunted: {
    id: 'haunted',
    palette: { grassA: '#3a3448', grassB: '#4a3a50', shoulder: '#2a2834', sand: '#4a4040', rock: '#3a3a44' },
    noiseAmplitude: 6,
    lakes: true,
    liquid: { color: '#3a2a5a', emissive: '#4a2a8a', emissiveIntensity: 0.5, opacity: 0.94 },
    lighting: { sunDirection: [0.3, 0.6, -0.6], sunColor: '#c8b8ff', sunIntensity: 1.4, skyColor: '#8a6ad0', groundColor: '#1a1424', hemiIntensity: 1.2, exposure: 1.14 },
    sky: { top: '#0a0418', horizon: '#5a2a7a', bottom: '#7a3a6a', sunGlow: '#e0d0ff', fogColor: '#2a1a3a', fogNear: 60, fogFar: 560, clouds: 14, stars: 0.7 },
    mountains: { low: '#1a1424', mid: '#2a2038', peak: '#4a3a5a' },
    music: 'music-neon',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['stump_oldTall', 'crop_pumpkin'],
    scatter: (s) => [
      rule(['tree_thin_dark', 'tree_default_dark', 'tree_tall_dark', 'tree_plateau_dark'], 720, 5, 280, [6, 11], s + 1, { castShadow: true, tint: '#1a1a22', tintAmount: 0.6 }),
      rule(['crop_pumpkin'], 220, 1.5, 40, [3, 5], s + 2, { tint: '#ff7a1a', tintAmount: 0.3 }),
      rule(['stump_old', 'stump_oldTall', 'hanging_moss'], 260, 2, 90, [3, 5], s + 3, { tint: '#2a2a2a', tintAmount: 0.4 }),
      rule(['mushroom_tan', 'mushroom_tanGroup'], 160, 1, 40, [2.5, 4], s + 4, { tint: '#a87aff', tintAmount: 0.5 }),
    ],
  },

  /** Candy Canyon: pink frosting hills, lollipop trees, gumdrop rocks, a fizzy river. */
  candy: {
    id: 'candy',
    palette: { grassA: '#ffb8d8', grassB: '#ffd0e4', shoulder: '#b8e8ff', sand: '#fff0c8', rock: '#c88ad8' },
    noiseAmplitude: 7,
    lakes: true,
    liquid: { color: '#ff7ac8', emissive: '#ff4aa8', emissiveIntensity: 0.4, opacity: 0.85 },
    lighting: { ...DAY_LIGHT, sunColor: '#fff0f8', skyColor: '#ffe0f4', groundColor: '#ff9ac8', hemiIntensity: 1.4, exposure: 1.04 },
    sky: { top: '#8ac8ff', horizon: '#ffe0f4', bottom: '#fff4fa', sunGlow: '#fff0ff', fogColor: '#ffd8ec', fogNear: 160, fogFar: 1100, clouds: 30 },
    mountains: { low: '#ff9ac8', mid: '#c8a0ff', peak: '#ffffff', snow: true },
    music: 'music-sunny',
    halfWidth: 9,
    hazards: ['mushroom_red'],
    scatter: (s) => [
      rule(['tree_fat', 'tree_detailed', 'tree_oak'], 340, 6, 260, [6, 9], s + 1, { castShadow: true, tint: '#ff7ab8', tintAmount: 0.7 }),
      rule(['tree_fat', 'tree_blocks'], 200, 6, 260, [6, 9], s + 2, { castShadow: true, tint: '#7ad8ff', tintAmount: 0.7 }),
      rule(['mushroom_redTall', 'mushroom_red', 'mushroom_redGroup'], 300, 2, 120, [4, 8], s + 3, { castShadow: true, tint: '#ffe04a', tintAmount: 0.35 }),
      rule(['rock_largeB', 'rock_largeC'], 160, 3, 160, [2.5, 5], s + 4, { tint: '#b88aff', tintAmount: 0.8 }),
    ],
    landmarks: () => [{ type: 'candy', params: { count: 14 } }],
  },

  /** Glowshroom Grotto: a cavern world — dark teal stone, glowing pools and fungi. */
  grotto: {
    id: 'grotto',
    palette: { grassA: '#1e3a3a', grassB: '#244444', shoulder: '#1a2e30', sand: '#2a4040', rock: '#1a2628' },
    noiseAmplitude: 8,
    lakes: true,
    liquid: { color: '#1ad8c8', emissive: '#0ab8a8', emissiveIntensity: 1.3, opacity: 0.85 },
    lighting: { sunDirection: [0.1, 0.9, -0.3], sunColor: '#8affe8', sunIntensity: 1.3, skyColor: '#3ad8c8', groundColor: '#0a2020', hemiIntensity: 1.3, exposure: 1.18 },
    sky: { top: '#020a0c', horizon: '#0a3a3a', bottom: '#0a2a2a', sunGlow: '#5affe0', fogColor: '#06201f', fogNear: 50, fogFar: 480, clouds: 0, stars: 0.35 },
    mountains: { low: '#0a1a1a', mid: '#123030', peak: '#1e4a48' },
    music: 'music-neon',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['mushroom_tanTall', 'rock_tallE'],
    scatter: (s) => [
      rule(['mushroom_redTall', 'mushroom_tanTall', 'mushroom_redGroup'], 520, 2, 200, [5, 12], s + 1, { castShadow: true, tint: '#3affd8', tintAmount: 0.6 }),
      rule(['mushroom_tan', 'mushroom_tanGroup'], 400, 1, 80, [3, 6], s + 2, { tint: '#c87aff', tintAmount: 0.6 }),
      rule(TALL_ROCKS, 360, 5, 300, [8, 20], s + 3, { castShadow: true, tint: '#0e1e20', tintAmount: 0.75, avoidWater: false }),
      rule(['grass_large', 'hanging_moss'], 500, 1, 40, [3, 5], s + 4, { tint: '#2affb8', tintAmount: 0.5 }),
    ],
    landmarks: () => [{ type: 'giantMushrooms', params: { count: 4 } }],
  },

  /** Aurora Pass: a snowy night pass under green and violet curtains of light. */
  aurora: {
    id: 'aurora',
    palette: { grassA: '#c8d8f0', grassB: '#b0c8e8', shoulder: '#a8bcd8', sand: '#d8e4f4', rock: '#5a6a88' },
    noiseAmplitude: 9,
    lakes: true,
    liquid: { color: '#5a8ac8', emissive: '#2a6a8a', emissiveIntensity: 0.3, opacity: 0.95 },
    lighting: { sunDirection: [0.3, 0.6, -0.6], sunColor: '#b8ffe0', sunIntensity: 1.5, skyColor: '#6ad8b8', groundColor: '#4a5a7a', hemiIntensity: 1.4, exposure: 1.12 },
    sky: { top: '#040a20', horizon: '#2aff9a', bottom: '#4a6aa8', sunGlow: '#8affc8', fogColor: '#2a4a6a', fogNear: 110, fogFar: 820, clouds: 6, stars: 1 },
    mountains: { low: '#8aa0c8', mid: '#5a6a98', peak: '#e8f4ff', snow: true },
    music: 'music-frost',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['rock_largeB'],
    scatter: (s) => [
      rule(PINES, 560, 6, 280, [7, 12], s + 1, { castShadow: true, tint: '#e8f4ff', tintAmount: 0.55 }),
      rule(TALL_ROCKS, 160, 6, 260, [5, 12], s + 2, { castShadow: true, tint: '#a8c8ff', tintAmount: 0.6 }),
      rule(ROCKS, 160, 3, 160, [2.5, 6], s + 3, { tint: '#e0ecff', tintAmount: 0.6, avoidWater: false }),
    ],
  },

  /** Ashfall Wastes: grey ash plains, dead forests and a smoking volcano. */
  ash: {
    id: 'ash',
    palette: { grassA: '#5a5856', grassB: '#6a6664', shoulder: '#4a4846', sand: '#7a7470', rock: '#3a3634' },
    noiseAmplitude: 7,
    lakes: true,
    liquid: { color: '#ff5a1a', emissive: '#ff3a00', emissiveIntensity: 1.6, opacity: 1 },
    lighting: { sunDirection: [0.5, 0.45, -0.6], sunColor: '#ffb890', sunIntensity: 1.8, skyColor: '#a89890', groundColor: '#3a3030', hemiIntensity: 1.15, exposure: 1.08 },
    sky: { top: '#3a3436', horizon: '#c8846a', bottom: '#a87a6a', sunGlow: '#ff9a6a', fogColor: '#6a5a56', fogNear: 80, fogFar: 640, clouds: 22 },
    mountains: { low: '#3a3434', mid: '#4a4040', peak: '#6a5a56' },
    music: 'music-volcano',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['rock_tallC', 'stump_oldTall'],
    scatter: (s) => [
      rule(['tree_thin_dark', 'tree_default_dark', 'tree_tall_dark'], 520, 5, 260, [6, 10], s + 1, { castShadow: true, tint: '#2a2626', tintAmount: 0.75 }),
      rule(['stump_old', 'stump_oldTall', 'log_large'], 260, 2, 120, [3, 5], s + 2, { tint: '#2a2424', tintAmount: 0.6 }),
      rule(TALL_ROCKS, 220, 5, 280, [5, 13], s + 3, { castShadow: true, tint: '#4a4442', tintAmount: 0.7, avoidWater: false }),
    ],
    landmarks: () => [{ type: 'volcano', params: { distance: 560 } }],
  },

  /** Typhoon Bay: wind-bent palms, a churning green sea and a lighthouse in the storm. */
  typhoon: {
    id: 'typhoon',
    palette: { grassA: '#3a6a46', grassB: '#4a7a50', shoulder: '#8a8a70', sand: '#a8a088', rock: '#4a5458' },
    noiseAmplitude: 6,
    lakes: true,
    liquid: { color: '#2a6a6a', opacity: 0.95 },
    lighting: { sunDirection: [-0.3, 0.75, 0.5], sunColor: '#d0dce0', sunIntensity: 1.5, skyColor: '#8a9aa0', groundColor: '#2a3a30', hemiIntensity: 1.35, exposure: 1.08 },
    sky: { top: '#2a3438', horizon: '#7a8a8a', bottom: '#8a9898', sunGlow: '#c8d4d8', fogColor: '#5a6a6c', fogNear: 70, fogFar: 600, clouds: 44 },
    mountains: { low: '#2a4a3a', mid: '#3a4a4a', peak: '#5a6a6a' },
    music: 'music-volcano',
    halfWidth: 9,
    hazards: ['rock_largeE', 'rock_largeF'],
    scatter: (s) => [
      rule(['tree_palmBend', 'tree_palmDetailedTall', 'tree_palmTall'], 520, 4, 260, [6, 10.5], s + 1, { castShadow: true, tint: '#2a4a3a', tintAmount: 0.3 }),
      rule(['plant_bushLargeTriangle', 'plant_bushLarge'], 400, 1.5, 50, [3.5, 6], s + 2, { tint: '#2a4a3a', tintAmount: 0.3 }),
      rule(ROCKS, 200, 4, 180, [2.5, 6], s + 3, { tint: '#4a5458', tintAmount: 0.4, avoidWater: false }),
    ],
  },

  /** Sunken Reef: a road along the sea floor — coral, kelp, shafts of blue light. */
  reef: {
    id: 'reef',
    palette: { grassA: '#d8c89a', grassB: '#e0d4a8', shoulder: '#c8b888', sand: '#ead8a8', rock: '#8a7a8a' },
    noiseAmplitude: 6,
    lakes: false,
    lighting: { sunDirection: [0.1, 0.95, -0.2], sunColor: '#a8f0ff', sunIntensity: 2, skyColor: '#3ac8e8', groundColor: '#2a6a7a', hemiIntensity: 1.45, exposure: 1.1 },
    sky: { top: '#0a3a6a', horizon: '#2aa8c8', bottom: '#1a7a9a', sunGlow: '#c8faff', fogColor: '#1a7a98', fogNear: 50, fogFar: 460, clouds: 0, stars: 0 },
    mountains: { low: '#1a5a6a', mid: '#2a6a7a', peak: '#3a8a9a' },
    music: 'music-neon',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['rock_largeC', 'rock_largeD'],
    scatter: (s) => [
      rule(['mushroom_redTall', 'mushroom_redGroup', 'mushroom_tanTall'], 420, 2, 180, [4, 9], s + 1, { castShadow: true, tint: '#ff7a6a', tintAmount: 0.55 }),
      rule(['plant_flatTall', 'grass_large', 'hanging_moss'], 1100, 1, 120, [4, 8], s + 2, { tint: '#2ab87a', tintAmount: 0.55 }),
      rule(['rock_largeA', 'rock_largeB', 'rock_tallG'], 260, 3, 200, [3, 8], s + 3, { tint: '#c87ad8', tintAmount: 0.45 }),
      rule(['tree_blocks', 'tree_fat'], 140, 6, 200, [5, 8], s + 4, { tint: '#ffb84a', tintAmount: 0.6 }),
    ],
  },

  /** Dusk Skyline: a city at sunset — orange sky, glass towers, the lights coming on. */
  dusk: {
    id: 'dusk',
    palette: { grassA: '#4a5a4a', grassB: '#5a6a52', shoulder: '#4a4a4e', sand: '#7a6a5e', rock: '#4a4a52' },
    noiseAmplitude: 1,
    lakes: false,
    lighting: { sunDirection: [0.85, 0.25, 0.3], sunColor: '#ff9a5a', sunIntensity: 2.2, skyColor: '#ffb08a', groundColor: '#3a2a3a', hemiIntensity: 1.1, exposure: 1.08 },
    sky: { top: '#2a2a6a', horizon: '#ff8a4a', bottom: '#ffb070', sunGlow: '#ff9a5a', fogColor: '#c87a6a', fogNear: 140, fogFar: 1000, clouds: 14, stars: 0.2 },
    mountains: null,
    music: 'music-neon',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['pylon'],
    scatter: (s) => [rule(['tree_detailed', 'tree_default'], 160, 4, 40, [5, 7], s + 1, { castShadow: true })],
    landmarks: () => [{ type: 'skyline', params: { count: 220 } }],
  },

  /** Lunar Base: grey regolith and craters, a black sky and the Earth hanging over the domes. */
  lunar: {
    id: 'lunar',
    palette: { grassA: '#8a8a8c', grassB: '#9a9a9c', shoulder: '#7a7a7c', sand: '#a8a8aa', rock: '#5a5a5e' },
    noiseAmplitude: 9,
    lakes: false,
    lighting: { sunDirection: [-0.6, 0.55, -0.4], sunColor: '#ffffff', sunIntensity: 2.8, skyColor: '#5a6a8a', groundColor: '#3a3a3e', hemiIntensity: 0.9, exposure: 1.08 },
    sky: { top: '#000004', horizon: '#0a0c18', bottom: '#14161e', sunGlow: '#ffffff', fogColor: '#0e1018', fogNear: 400, fogFar: 1700, clouds: 0, stars: 1 },
    mountains: { low: '#5a5a5e', mid: '#7a7a7e', peak: '#a8a8ac' },
    music: 'music-neon',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['rock_largeA', 'rock_largeB'],
    scatter: (s) => [
      rule(ROCKS, 420, 3, 300, [2.5, 8], s + 1, { castShadow: true, tint: '#8a8a8e', tintAmount: 0.7 }),
      rule(TALL_ROCKS, 120, 8, 300, [6, 14], s + 2, { castShadow: true, tint: '#6a6a6e', tintAmount: 0.7 }),
    ],
    landmarks: () => [{ type: 'ringPlanet', params: { kind: 'earth' } }],
  },

  /** Ringed Giant: a road over the rings, a banded gas giant filling the sky. */
  ringworld: {
    id: 'ringworld',
    palette: { grassA: '#10102a', grassB: '#10102a', shoulder: '#10102a', sand: '#10102a', rock: '#10102a' },
    noiseAmplitude: 0,
    lakes: false,
    lighting: { sunDirection: [0.5, 0.7, 0.3], sunColor: '#ffe8c8', sunIntensity: 1.6, skyColor: '#d8a86a', groundColor: '#3a2a1a', hemiIntensity: 1.45, exposure: 1.15 },
    sky: { top: '#04030a', horizon: '#3a2a1a', bottom: '#1a1208', sunGlow: '#ffc88a', fogColor: '#1a140e', fogNear: 300, fogFar: 1600, clouds: 0, stars: 1 },
    mountains: null,
    music: 'music-neon',
    halfWidth: 9,
    noCrowd: true,
    scatter: () => [],
    landmarks: () => [{ type: 'ringPlanet', params: { kind: 'giant' } }],
  },

  /** Nebula Drift: violet and teal gas clouds, newborn stars. */
  nebula: {
    id: 'nebula',
    palette: { grassA: '#10102a', grassB: '#10102a', shoulder: '#10102a', sand: '#10102a', rock: '#10102a' },
    noiseAmplitude: 0,
    lakes: false,
    lighting: { sunDirection: [-0.3, 0.8, 0.4], sunColor: '#ffd0ff', sunIntensity: 1.4, skyColor: '#a85aff', groundColor: '#1a3a4a', hemiIntensity: 1.6, exposure: 1.15 },
    sky: { top: '#0a0220', horizon: '#8a2a8a', bottom: '#1a4a6a', sunGlow: '#ff8aff', fogColor: '#2a0e3a', fogNear: 320, fogFar: 1600, clouds: 0, stars: 1 },
    mountains: null,
    music: 'music-neon',
    halfWidth: 9,
    noCrowd: true,
    scatter: () => [],
    landmarks: () => [{ type: 'prism' }],
  },

  /** Event Horizon: a black hole and its blazing accretion disk, light bending round it. */
  blackhole: {
    id: 'blackhole',
    palette: { grassA: '#10102a', grassB: '#10102a', shoulder: '#10102a', sand: '#10102a', rock: '#10102a' },
    noiseAmplitude: 0,
    lakes: false,
    lighting: { sunDirection: [0.2, 0.8, -0.5], sunColor: '#ffd8a0', sunIntensity: 1.5, skyColor: '#ff9a4a', groundColor: '#2a1a0a', hemiIntensity: 1.4, exposure: 1.15 },
    sky: { top: '#000000', horizon: '#2a1006', bottom: '#120804', sunGlow: '#ffb060', fogColor: '#100806', fogNear: 320, fogFar: 1600, clouds: 0, stars: 1 },
    mountains: null,
    music: 'music-volcano',
    halfWidth: 9,
    noCrowd: true,
    scatter: () => [],
    landmarks: () => [{ type: 'blackHole' }],
  },

  // ================================================================ Wonder Tour

  /** Haunted Manor: a dark manor on a stormy night (the course runs inside it). */
  manor: {
    id: 'manor',
    palette: { grassA: '#2a2430', grassB: '#30283a', shoulder: '#3a2a2a', sand: '#4a3a3a', rock: '#2a2a30' },
    noiseAmplitude: 0,
    lakes: false,
    lighting: { sunDirection: [0.2, 0.9, 0.3], sunColor: '#ffd8a8', sunIntensity: 1.3, skyColor: '#d8b8a0', groundColor: '#3a2420', hemiIntensity: 1.5, exposure: 1.15 },
    sky: { top: '#06040e', horizon: '#3a2a4a', bottom: '#1a1424', sunGlow: '#c8b8ff', fogColor: '#1a1220', fogNear: 70, fogFar: 520, clouds: 0, stars: 0.4 },
    mountains: null,
    music: 'music-neon',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['statue_column'],
    weather: 'wisps',
    lightning: true,
    scatter: () => [],
  },

  /** Cannon Cove: pirate islands in a turquoise sea at sunset. */
  cove: {
    id: 'cove',
    palette: { grassA: '#6aa84a', grassB: '#8ac05a', shoulder: '#e0c890', sand: '#f0dca8', rock: '#9a8a7a' },
    noiseAmplitude: 3,
    lakes: true,
    liquid: { color: '#1ab8c8', opacity: 0.86 },
    lighting: { sunDirection: [0.75, 0.38, 0.3], sunColor: '#ffc890', sunIntensity: 2.5, skyColor: '#ffd8b8', groundColor: '#7a8a5a', hemiIntensity: 1.1, exposure: 1.06 },
    sky: { top: '#3a5aa8', horizon: '#ffb07a', bottom: '#ffd8b0', sunGlow: '#ffb070', fogColor: '#f0c0a0', fogNear: 200, fogFar: 1400, clouds: 18 },
    mountains: { low: '#4a8a4a', mid: '#6a8a6a', peak: '#9ab09a' },
    music: 'music-sunny',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['rock_largeE'],
    scatter: (s) => [
      rule(PALMS, 520, 4, 220, [6, 10], s + 1, { castShadow: true }),
      rule(['plant_bushLargeTriangle', 'plant_bushLarge'], 360, 1.5, 50, [3.5, 6], s + 2),
      rule(['rock_largeE', 'rock_largeF', 'rock_largeA'], 160, 3, 160, [2.5, 6], s + 3, { avoidWater: false }),
    ],
  },

  /** Gravity Spire: floating islands in a dawn sky, crystal spires, levitation light. */
  spire: {
    id: 'spire',
    palette: { grassA: '#10102a', grassB: '#10102a', shoulder: '#10102a', sand: '#10102a', rock: '#10102a' },
    noiseAmplitude: 0,
    lakes: false,
    lighting: { sunDirection: [0.6, 0.45, -0.4], sunColor: '#ffd8e8', sunIntensity: 2.2, skyColor: '#d8c8ff', groundColor: '#8a6aa8', hemiIntensity: 1.5, exposure: 1.08 },
    sky: { top: '#4a5ac8', horizon: '#ffc8e0', bottom: '#ffe8f0', sunGlow: '#fff0f8', fogColor: '#f0d8ec', fogNear: 300, fogFar: 1600, clouds: 0 },
    mountains: null,
    music: 'music-sunny',
    halfWidth: 9,
    noCrowd: true,
    weather: 'stardust',
    scatter: () => [],
    landmarks: () => [{ type: 'skyIslands' }],
  },

  /** Waterfall Plunge: a deep green river gorge, falls and spray. */
  falls: {
    id: 'falls',
    palette: { grassA: '#3a8a3a', grassB: '#5aa84a', shoulder: '#6a7a5a', sand: '#a8a07a', rock: '#6a6a6a' },
    noiseAmplitude: 9,
    lakes: true,
    liquid: { color: '#3ab8c8', opacity: 0.86 },
    lighting: { ...DAY_LIGHT, sunDirection: [-0.3, 0.8, -0.4], sunColor: '#fff8e0', skyColor: '#d8f4e8', groundColor: '#3a6a3a', hemiIntensity: 1.35, exposure: 1.06 },
    sky: { ...DAY_SKY, top: '#3a9ad8', horizon: '#d8f4f0', bottom: '#eafaf4', fogColor: '#c8e8e0', fogNear: 120, fogFar: 900, clouds: 26 },
    mountains: { low: '#2a6a3a', mid: '#4a7a5a', peak: '#8aa898' },
    music: 'music-dunes',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['rock_largeB'],
    weather: 'mist',
    scatter: (s) => [
      rule(['tree_detailed', 'tree_fat', 'tree_oak', 'tree_tall'], 640, 5, 260, [6, 10], s + 1, { castShadow: true, tint: '#2a7a2a', tintAmount: 0.3 }),
      rule(PALMS, 200, 6, 200, [6, 9], s + 2, { castShadow: true }),
      rule(['plant_flatTall', 'plant_bushLargeTriangle', 'grass_large'], 800, 1, 50, [3.5, 6], s + 3),
      rule(TALL_ROCKS, 160, 6, 220, [6, 14], s + 4, { castShadow: true, tint: '#5a6a5a', tintAmount: 0.3, avoidWater: false }),
    ],
  },

  /** Giant's Playroom: a giant's house — warm lamplight, polished floorboards. */
  playroom: {
    id: 'playroom',
    palette: { grassA: '#b8804a', grassB: '#a8703e', shoulder: '#c89058', sand: '#d8a870', rock: '#8a5a32' },
    noiseAmplitude: 0,
    lakes: false,
    lighting: { sunDirection: [-0.5, 0.7, 0.4], sunColor: '#ffe0b0', sunIntensity: 2.2, skyColor: '#ffe8c8', groundColor: '#8a5a32', hemiIntensity: 1.3, exposure: 1.06 },
    sky: { top: '#d8c0a0', horizon: '#f0dcc0', bottom: '#f8ead8', sunGlow: '#fff0c8', fogColor: '#e8d4b8', fogNear: 400, fogFar: 1800, clouds: 0 },
    mountains: null,
    music: 'music-menu',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['crop_melon'],
    weather: 'motes',
    scatter: () => [],
    landmarks: () => [{ type: 'giantRoom' }],
  },

  /** Avalanche Run: a high snowy mountain under a hard blue sky. */
  avalanche: {
    id: 'avalanche',
    palette: { grassA: '#f4f8ff', grassB: '#e4ecf8', shoulder: '#d8e4f4', sand: '#ffffff', rock: '#6a7488' },
    noiseAmplitude: 10,
    lakes: false,
    lighting: { sunDirection: [-0.5, 0.65, -0.4], sunColor: '#ffffff', sunIntensity: 2.6, skyColor: '#c8e0ff', groundColor: '#a8b8d0', hemiIntensity: 1.2, exposure: 0.98 },
    sky: { top: '#1a5ad8', horizon: '#c8e4ff', bottom: '#f4f8ff', sunGlow: '#ffffff', fogColor: '#dce8f8', fogNear: 160, fogFar: 1300, clouds: 14 },
    mountains: { low: '#e8f0fa', mid: '#a8b8d0', peak: '#ffffff', snow: true },
    music: 'music-frost',
    halfWidth: 9,
    hazards: ['rock_largeB'],
    weather: 'snow',
    scatter: (s) => [
      rule(PINES, 520, 6, 260, [7, 12], s + 1, { castShadow: true, tint: '#ffffff', tintAmount: 0.45 }),
      rule(TALL_ROCKS, 160, 8, 300, [6, 14], s + 2, { castShadow: true, tint: '#8a94a8', tintAmount: 0.4 }),
    ],
  },

  /** Clockwork Tower: inside a giant clock — brass, steam and ticking. */
  clocktower: {
    id: 'clocktower',
    palette: { grassA: '#3a2a1e', grassB: '#4a3424', shoulder: '#5a4028', sand: '#6a4a30', rock: '#2a2018' },
    noiseAmplitude: 0,
    lakes: false,
    lighting: { sunDirection: [0.1, 0.9, 0.3], sunColor: '#ffd090', sunIntensity: 1.6, skyColor: '#ffc880', groundColor: '#3a2410', hemiIntensity: 1.4, exposure: 1.12 },
    sky: { top: '#1a120a', horizon: '#5a3a1a', bottom: '#2a1a0a', sunGlow: '#ffb060', fogColor: '#2a1a10', fogNear: 80, fogFar: 600, clouds: 0 },
    mountains: null,
    music: 'music-volcano',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['pylon'],
    weather: 'embers',
    scatter: () => [],
  },

  /** Carnival Chaos: a funfair at night — lights, rides, a big top. */
  carnival: {
    id: 'carnival',
    palette: { grassA: '#2a4a2a', grassB: '#355a32', shoulder: '#4a4a3a', sand: '#7a6a4a', rock: '#3a3a3a' },
    noiseAmplitude: 2,
    lakes: false,
    lighting: { sunDirection: [0.3, 0.7, -0.5], sunColor: '#ffd0ff', sunIntensity: 1.4, skyColor: '#a87ad8', groundColor: '#2a2030', hemiIntensity: 1.3, exposure: 1.15 },
    sky: { top: '#0a0620', horizon: '#4a2a6a', bottom: '#2a1a3a', sunGlow: '#ffb0ff', fogColor: '#1e1430', fogNear: 120, fogFar: 900, clouds: 6, stars: 1 },
    mountains: null,
    music: 'music-neon',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['pylon'],
    weather: 'confetti',
    scatter: (s) => [rule(['tree_default_dark', 'tree_oak_dark'], 200, 30, 300, [6, 9], s + 1, { castShadow: true })],
    landmarks: () => [{ type: 'carnival' }],
  },

  /** Orbital Station: modules strung across space above a blue planet. */
  station: {
    id: 'station',
    palette: { grassA: '#10102a', grassB: '#10102a', shoulder: '#10102a', sand: '#10102a', rock: '#10102a' },
    noiseAmplitude: 0,
    lakes: false,
    lighting: { sunDirection: [0.6, 0.6, 0.3], sunColor: '#ffffff', sunIntensity: 2, skyColor: '#a8c8ff', groundColor: '#2a3a5a', hemiIntensity: 1.5, exposure: 1.1 },
    sky: { top: '#000208', horizon: '#0a1a3a', bottom: '#06102a', sunGlow: '#ffffff', fogColor: '#060c1a', fogNear: 400, fogFar: 1800, clouds: 0, stars: 1 },
    mountains: null,
    music: 'music-neon',
    halfWidth: 9,
    noCrowd: true,
    scatter: () => [],
    landmarks: () => [{ type: 'ringPlanet', params: { kind: 'earth' } }],
  },

  /** Deep Mine: underground — rock, timber, lanterns and glowing ore. */
  mine: {
    id: 'mine',
    palette: { grassA: '#3a3028', grassB: '#44382e', shoulder: '#4a3a2e', sand: '#5a4836', rock: '#2a2420' },
    noiseAmplitude: 8,
    lakes: false,
    lighting: { sunDirection: [0.1, 0.95, 0.2], sunColor: '#ffc88a', sunIntensity: 1.2, skyColor: '#d89a6a', groundColor: '#2a1a10', hemiIntensity: 1.5, exposure: 1.18 },
    sky: { top: '#050302', horizon: '#1a120c', bottom: '#0e0a06', sunGlow: '#ffb070', fogColor: '#120c08', fogNear: 50, fogFar: 420, clouds: 0 },
    mountains: null,
    music: 'music-volcano',
    halfWidth: 9,
    noCrowd: true,
    hazards: ['rock_largeA', 'log_stack'],
    weather: 'dust',
    scatter: (s) => [rule(TALL_ROCKS, 300, 3, 200, [6, 16], s + 1, { castShadow: true, tint: '#3a3028', tintAmount: 0.6 })],
  },
};
