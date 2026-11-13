import type { Cup } from '../race/GrandPrix';

/** Grand Prix cups: four tracks each (five in the Wonder Tour), getting harder cup by cup. */
export const CUPS: readonly Cup[] = [
  { id: 'sunny-cup', name: 'Sunny Cup', tracks: ['sunny-circuit', 'palm-bay', 'harvest-lane', 'maple-glen'] },
  { id: 'splash-cup', name: 'Splash Cup', tracks: ['coral-cove', 'pinewood-pass', 'river-rapids', 'dune-canyon'] },
  { id: 'wild-cup', name: 'Wild Cup', tracks: ['mushroom-hollow', 'temple-ruins', 'jungle-falls', 'sunset-coast'] },
  { id: 'thunder-cup', name: 'Thunder Cup', tracks: ['frost-peak', 'neon-metro', 'moonlit-marsh', 'clockwork-factory'] },
  { id: 'extreme-cup', name: 'Extreme Cup', tracks: ['volcano-run', 'sky-garden', 'glacier-gauntlet', 'thunder-ridge'] },
  { id: 'cosmic-cup', name: 'Cosmic Cup', tracks: ['starlight-highway', 'magma-core', 'comet-coaster', 'prism-road'] },
  // World Tour II: rolling, twistier courses.
  { id: 'blossom-cup', name: 'Blossom Cup', tracks: ['sakura-hills', 'lavender-fields', 'savanna-sprint', 'tulip-polder'] },
  { id: 'canyon-cup', name: 'Canyon Cup', tracks: ['redwood-rise', 'salt-flats', 'painted-canyon', 'bamboo-grove'] },
  { id: 'frontier-cup', name: 'Frontier Cup', tracks: ['highland-moor', 'rice-terraces', 'taiga-trail', 'moonlit-dunes'] },
  { id: 'midnight-cup', name: 'Midnight Cup', tracks: ['haunted-hollow', 'candy-canyon', 'glowshroom-grotto', 'aurora-pass'] },
  { id: 'storm-cup', name: 'Storm Cup', tracks: ['ashfall-wastes', 'typhoon-bay', 'sunken-reef', 'dusk-skyline'] },
  { id: 'galaxy-cup', name: 'Galaxy Cup', tracks: ['lunar-base', 'ringed-giant', 'nebula-drift', 'event-horizon'] },
  // Wonder Tour: five set-piece courses a cup.
  { id: 'wonder-cup', name: 'Wonder Cup', tracks: ['giants-playroom', 'cannon-cove', 'waterfall-plunge', 'carnival-chaos', 'deep-mine'] },
  { id: 'thrill-cup', name: 'Thrill Cup', tracks: ['haunted-manor', 'avalanche-run', 'clockwork-tower', 'gravity-spire', 'orbital-station'] },
];

export function getCup(id: string): Cup {
  const c = CUPS.find((cup) => cup.id === id);
  if (!c) throw new Error(`Unknown cup "${id}"`);
  return c;
}
