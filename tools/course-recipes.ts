import type { LauncherKind, MoverKind, RoomStyle, StreamDefinition, TrackDifficulty } from '../shared/src/types/track';

/**
 * Recipes for tools/design-courses.ts: what kind of layout each course gets
 * (corner mix, length, hills) and which features it carries. The designer turns a
 * recipe into a concrete segment list (shared/src/tracks/layouts.ts).
 */
export interface Recipe {
  id: string;
  seed: number;
  difficulty: TrackDifficulty;
  /** Target lap length (m). */
  length: number;
  /** Piece weights: kink, sweeper, corner, tight, hairpin, esses, chicane, compound, carousel. */
  mix: Partial<Record<Piece, number>>;
  /** Hill amplitude (m). */
  hills: number;
  /** Roller-coaster crests and dips on top of the hills: amplitude (m) and wavelength (m). */
  rollers?: { amp: number; wave: number };
  /** Steepest climb per segment (rise / run; default 0.09). */
  grade?: number;
  /** More corners, shorter straights between them. */
  twisty?: boolean;
  /** Road half-width (else by difficulty) — also spaces the layout. */
  hw?: number;
  /** Altitude over the lap: rolling hills (default), one mountain, a valley, terraced steps, flat. */
  profile?: 'hills' | 'mountain' | 'valley' | 'stairs' | 'flat';
  /** A lap that loops over itself once (720° of turning, one overpass). */
  loop?: boolean;
  maxHairpins?: number;
  /** Plain straights between corners (m). */
  straights?: [number, number];
  space?: boolean;
  /** One crossing with an overpass (total turn 0). */
  figure8?: boolean;
  features: {
    void?: number;
    /** Full-width launch ramps on long straights. */
    jumps?: number;
    /** Ramps over a hole in the road (the first one is the big ramp when `bigGap`). */
    gapJumps?: number;
    bigGap?: boolean;
    /** Small centre kickers and full-width trick bumps (medium straights). */
    kickers?: number;
    bumps?: number;
    streams?: { n: number; style: StreamDefinition['style'] };
    movers?: Partial<Record<Exclude<MoverKind, 'cruiser'>, number>>;
    hazards?: number;
    shortcuts?: number;
    boosts?: number;
    tunnels?: number;
    /** Lake under the gap jumps (a water crossing instead of a chasm look). */
    wetGaps?: boolean;
    /** Flown stretches: cannons, lifts… (rise = metres climbed while carried). */
    launches?: Array<{ kind: LauncherKind; apex?: number; rise?: number }>;
    /** Sudden plunges (a steep 30 m drop of `height`). */
    drops?: { n: number; height: number };
    /** Levitation fields. */
    zones?: { n: number; gravity: number };
  };
  /** Indoors all the way round: room styles in order round the lap. */
  rooms?: RoomStyle[];
}

export type Piece = 'kink' | 'sweeper' | 'corner' | 'tight' | 'hairpin' | 'esses' | 'chicane' | 'compound' | 'carousel' | 'square' | 'banked' | 'slalom';

const EASY = { kink: 2, sweeper: 3, corner: 3, tight: 1, hairpin: 1, esses: 2, chicane: 1, compound: 2 };
const MEDIUM = { kink: 2, sweeper: 2, corner: 3, tight: 2, hairpin: 1.5, esses: 2.5, chicane: 1.5, compound: 2, carousel: 0.3 };
const HARD = { kink: 1.5, sweeper: 1.5, corner: 3, tight: 3, hairpin: 2, esses: 3, chicane: 2, compound: 2.5, carousel: 0.5 };
/** World Tour II: more corners, less straight. */
const TWISTY_EASY = { kink: 1.5, sweeper: 3, corner: 3, tight: 1.5, hairpin: 1, esses: 4, chicane: 1.5, compound: 3, carousel: 0.4 };
const TWISTY_MED = { kink: 1, sweeper: 2, corner: 3, tight: 3, hairpin: 1.8, esses: 4, chicane: 2.5, compound: 3, carousel: 0.6 };
const TWISTY_HARD = { kink: 1, sweeper: 1.5, corner: 3, tight: 4, hairpin: 2.2, esses: 4, chicane: 3, compound: 3, carousel: 0.8 };

/**
 * Laps are ~1.3–1.5 km (≈ 40–48 s for a normal CPU, like a Mario Kart 8 course):
 * every course gets at least two jumps of different shapes, a shortcut and a
 * hazard set that fits its theme.
 */
export const RECIPES: Recipe[] = [
  // ---------------------------------------------------------------- Sunny Cup (easy)
  { id: 'sunny-circuit', seed: 11, difficulty: 'easy', length: 1450, mix: EASY, hills: 6, features: { jumps: 1, kickers: 1, movers: { sweeper: 1, roller: 1 }, hazards: 1, shortcuts: 1, boosts: 1 } },
  { id: 'palm-bay', seed: 12, difficulty: 'easy', length: 1450, mix: { ...EASY, esses: 3 }, hills: 4, features: { jumps: 1, bumps: 1, streams: { n: 1, style: 'water' }, movers: { geyser: 1, roller: 1 }, shortcuts: 1, boosts: 1 } },
  { id: 'harvest-lane', seed: 13, difficulty: 'easy', length: 1450, mix: { ...EASY, compound: 3 }, hills: 7, features: { jumps: 1, kickers: 1, bumps: 1, movers: { roller: 2 }, hazards: 1, shortcuts: 1 } },
  { id: 'maple-glen', seed: 14, difficulty: 'easy', length: 1450, mix: { ...EASY, esses: 4, sweeper: 4 }, hills: 9, features: { jumps: 1, bumps: 1, movers: { pendulum: 1, roller: 1 }, hazards: 1, shortcuts: 1, tunnels: 1 } },
  // ---------------------------------------------------------------- Splash Cup (medium)
  { id: 'coral-cove', seed: 21, difficulty: 'medium', length: 1400, mix: MEDIUM, hills: 4, features: { gapJumps: 1, wetGaps: true, kickers: 1, streams: { n: 2, style: 'water' }, movers: { geyser: 1, roller: 1 }, hazards: 1, shortcuts: 1 } },
  { id: 'pinewood-pass', seed: 22, difficulty: 'medium', length: 1400, mix: { ...MEDIUM, hairpin: 3 }, hills: 14, features: { jumps: 1, kickers: 1, tunnels: 1, movers: { roller: 2, pendulum: 1 }, shortcuts: 2 } },
  { id: 'river-rapids', seed: 23, difficulty: 'medium', length: 1400, mix: { ...MEDIUM, esses: 4 }, hills: 8, features: { gapJumps: 1, wetGaps: true, bumps: 1, streams: { n: 2, style: 'water' }, movers: { geyser: 1, roller: 1 }, shortcuts: 1 } },
  { id: 'dune-canyon', seed: 24, difficulty: 'medium', length: 1400, mix: { ...MEDIUM, carousel: 1 }, hills: 10, features: { jumps: 1, bigGap: true, gapJumps: 1, bumps: 1, movers: { roller: 2, geyser: 1 }, hazards: 1, shortcuts: 1 } },
  // ---------------------------------------------------------------- Wild Cup (medium)
  { id: 'mushroom-hollow', seed: 31, difficulty: 'medium', length: 1400, mix: MEDIUM, hills: 10, features: { void: 1, jumps: 1, bumps: 2, streams: { n: 1, style: 'neon' }, movers: { sweeper: 1, roller: 1 }, shortcuts: 1 } },
  { id: 'temple-ruins', seed: 32, difficulty: 'medium', length: 1400, mix: { ...MEDIUM, chicane: 3 }, hills: 8, features: { gapJumps: 1, kickers: 1, movers: { stomper: 2, pendulum: 1 }, hazards: 1, shortcuts: 1 } },
  { id: 'jungle-falls', seed: 33, difficulty: 'medium', length: 1400, mix: { ...MEDIUM, compound: 3 }, hills: 12, features: { void: 1, gapJumps: 1, wetGaps: true, bumps: 1, streams: { n: 1, style: 'water' }, movers: { pendulum: 1, roller: 1 }, shortcuts: 1 } },
  { id: 'sunset-coast', seed: 34, difficulty: 'medium', length: 1400, mix: { ...MEDIUM, sweeper: 4, kink: 3 }, hills: 8, features: { void: 1, jumps: 1, kickers: 1, movers: { sweeper: 1 }, hazards: 1, boosts: 1, shortcuts: 1 } },
  // ---------------------------------------------------------------- Thunder Cup (medium–hard)
  { id: 'frost-peak', seed: 41, difficulty: 'hard', length: 1350, mix: HARD, hills: 14, features: { void: 1, gapJumps: 1, kickers: 1, movers: { roller: 2, stomper: 1 }, tunnels: 1, shortcuts: 1 } },
  { id: 'neon-metro', seed: 42, difficulty: 'medium', length: 1450, mix: { ...MEDIUM, carousel: 0 }, hills: 0, figure8: true, features: { jumps: 1, kickers: 1, streams: { n: 1, style: 'neon' }, movers: { stomper: 1, sweeper: 1 }, boosts: 1, shortcuts: 1 } },
  { id: 'moonlit-marsh', seed: 43, difficulty: 'medium', length: 1400, mix: { ...MEDIUM, esses: 4 }, hills: 5, features: { gapJumps: 1, wetGaps: true, bumps: 1, streams: { n: 1, style: 'water' }, movers: { geyser: 1, pendulum: 1 }, hazards: 1, shortcuts: 1 } },
  { id: 'clockwork-factory', seed: 44, difficulty: 'hard', length: 1350, mix: { ...HARD, chicane: 3 }, hills: 6, features: { gapJumps: 1, kickers: 1, streams: { n: 2, style: 'neon' }, movers: { stomper: 2, sweeper: 1 }, shortcuts: 1 } },
  // ---------------------------------------------------------------- Extreme Cup (hard)
  { id: 'volcano-run', seed: 51, difficulty: 'hard', length: 1450, mix: HARD, hills: 12, features: { void: 1, gapJumps: 2, bigGap: true, kickers: 1, streams: { n: 1, style: 'lava' }, movers: { geyser: 1, roller: 1 }, shortcuts: 1 } },
  { id: 'sky-garden', seed: 52, difficulty: 'hard', length: 1350, mix: HARD, hills: 16, space: true, features: { gapJumps: 2, bumps: 1, streams: { n: 1, style: 'wind' }, movers: { sweeper: 1, pendulum: 1 }, shortcuts: 1 } },
  { id: 'glacier-gauntlet', seed: 53, difficulty: 'hard', length: 1350, mix: { ...HARD, hairpin: 3 }, hills: 12, features: { void: 1, gapJumps: 1, kickers: 1, bumps: 1, movers: { roller: 1, stomper: 1 }, hazards: 1, shortcuts: 1 } },
  { id: 'thunder-ridge', seed: 54, difficulty: 'hard', length: 1350, mix: HARD, hills: 16, features: { void: 1, gapJumps: 2, bigGap: true, kickers: 1, movers: { pendulum: 1, roller: 1 }, shortcuts: 1 } },
  // ---------------------------------------------------------------- Cosmic Cup (hard)
  { id: 'starlight-highway', seed: 61, difficulty: 'hard', length: 1400, mix: { ...HARD, sweeper: 3 }, hills: 18, space: true, features: { gapJumps: 2, kickers: 1, streams: { n: 1, style: 'neon' }, movers: { sweeper: 1, geyser: 1 }, shortcuts: 1 } },
  { id: 'magma-core', seed: 62, difficulty: 'hard', length: 1350, mix: HARD, hills: 10, features: { void: 1, gapJumps: 1, kickers: 1, bumps: 1, streams: { n: 1, style: 'lava' }, movers: { geyser: 1, stomper: 1 }, shortcuts: 1 } },
  { id: 'comet-coaster', seed: 63, difficulty: 'hard', length: 1450, mix: { ...HARD, carousel: 0 }, hills: 0, space: true, figure8: true, features: { gapJumps: 2, kickers: 1, movers: { roller: 1, sweeper: 1 }, shortcuts: 1 } },
  { id: 'prism-road', seed: 64, difficulty: 'hard', length: 1400, mix: { ...HARD, carousel: 1 }, hills: 18, space: true, features: { gapJumps: 2, bigGap: true, bumps: 1, streams: { n: 1, style: 'neon' }, movers: { sweeper: 1, roller: 1 }, shortcuts: 1 } },
  // ================================================================ World Tour II — every course its own kind of place
  // Blossom Cup (easy)
  // Temple climb: switchbacks up one big hill to the shrine, a long flowing run down.
  { id: 'sakura-hills', seed: 371, difficulty: 'easy', length: 1550, mix: { hairpin: 4, corner: 2, esses: 2, sweeper: 2, kink: 1 }, maxHairpins: 4, hills: 30, profile: 'mountain', grade: 0.12, hw: 8.5, features: { jumps: 1, kickers: 1, movers: { pendulum: 1 }, shortcuts: 1, boosts: 1 } },
  // Country lanes: narrow farm lanes, square corners between the fields, humps and hay bales.
  { id: 'lavender-fields', seed: 72, difficulty: 'easy', length: 1550, mix: { square: 7, kink: 1, sweeper: 1 }, straights: [40, 110], hills: 4, rollers: { amp: 2.5, wave: 120 }, grade: 0.1, hw: 7.4, features: { bumps: 2, movers: { roller: 2 }, hazards: 1, boosts: 1, shortcuts: 1 } },
  // Safari rally: a huge-wide loose dirt road, long fast sweepers, a dry riverbed to leap.
  { id: 'savanna-sprint', seed: 73, difficulty: 'easy', length: 1650, mix: { sweeper: 5, compound: 3, kink: 2, corner: 1 }, straights: [60, 140], hills: 10, rollers: { amp: 5, wave: 200 }, grade: 0.11, hw: 13, features: { jumps: 2, gapJumps: 1, bumps: 1, movers: { roller: 1 }, boosts: 1, shortcuts: 1 } },
  // Canal loop: dead flat, the lap loops over itself on a bridge, canals to jump and currents to ride.
  { id: 'tulip-polder', seed: 74, difficulty: 'easy', length: 1550, mix: { corner: 3, sweeper: 2, kink: 2, esses: 1 }, hills: 2, profile: 'flat', loop: true, hw: 10, features: { gapJumps: 1, wetGaps: true, streams: { n: 2, style: 'water' }, movers: { sweeper: 1 }, boosts: 1 } },
  // Canyon Cup (medium)
  // Forest hillclimb at dusk: a narrow twisting road up and over a ridge through the giants.
  { id: 'redwood-rise', seed: 81, difficulty: 'medium', length: 1500, mix: { esses: 4, compound: 3, corner: 3, tight: 2, hairpin: 1 }, hills: 40, profile: 'mountain', grade: 0.13, twisty: true, hw: 7, features: { tunnels: 1, kickers: 2, movers: { roller: 2 }, shortcuts: 1 } },
  // Speedway: an enormous banked oval on the salt, flat out, drafting and boost lanes.
  { id: 'salt-flats', seed: 82, difficulty: 'medium', length: 1750, mix: { banked: 6, kink: 1 }, straights: [140, 220], hills: 0, profile: 'flat', hw: 15, features: { jumps: 1, boosts: 3 } },
  // Slot canyon: deep down between towering striped walls, bridges between the mesas.
  { id: 'painted-canyon', seed: 83, difficulty: 'medium', length: 1500, mix: { compound: 3, esses: 3, corner: 3, tight: 2 }, hills: 26, profile: 'valley', grade: 0.13, twisty: true, hw: 8, features: { void: 1, gapJumps: 2, bigGap: true, kickers: 1, movers: { stomper: 1 }, shortcuts: 1 } },
  // Zen slalom: stone paths flicking left-right through the bamboo, terraced steps, streams.
  { id: 'bamboo-grove', seed: 84, difficulty: 'medium', length: 1450, mix: { slalom: 5, esses: 3, chicane: 2, corner: 1 }, hills: 16, profile: 'stairs', grade: 0.13, twisty: true, hw: 7.5, features: { streams: { n: 2, style: 'water' }, movers: { pendulum: 2 }, kickers: 1, shortcuts: 1 } },
  // Frontier Cup (medium)
  // Rally stage: wet gravel over blind crests (take off on every one), a ford to splash across.
  { id: 'highland-moor', seed: 91, difficulty: 'medium', length: 1550, mix: { kink: 2, corner: 3, sweeper: 2, esses: 2, square: 1 }, hills: 14, rollers: { amp: 5, wave: 90 }, grade: 0.13, hw: 8.5, features: { kickers: 2, bumps: 2, gapJumps: 1, wetGaps: true, movers: { roller: 1 }, shortcuts: 1 } },
  // Mountain spiral: terraced steps climbing round the peak, the lap crosses over itself.
  { id: 'rice-terraces', seed: 92, difficulty: 'medium', length: 1550, mix: { corner: 3, sweeper: 2, esses: 2, hairpin: 1 }, hills: 22, profile: 'stairs', grade: 0.13, loop: true, hw: 9, features: { gapJumps: 1, wetGaps: true, streams: { n: 1, style: 'water' }, movers: { geyser: 1 }, shortcuts: 1 } },
  // Ice road: a frozen lake and a wide, slippery road — long slides, snowballs rolling.
  { id: 'taiga-trail', seed: 193, difficulty: 'medium', length: 1550, mix: { sweeper: 4, corner: 2, compound: 2, carousel: 1 }, hills: 5, profile: 'hills', hw: 11, features: { jumps: 1, bumps: 2, movers: { roller: 2 }, shortcuts: 1 } },
  // Dune bash: wide sand over big whoops, airborne off every dune crest at night.
  { id: 'moonlit-dunes', seed: 94, difficulty: 'medium', length: 1550, mix: { sweeper: 3, corner: 2, compound: 2, kink: 1 }, hills: 8, rollers: { amp: 8, wave: 75 }, grade: 0.14, hw: 11, features: { jumps: 1, gapJumps: 1, bigGap: true, bumps: 2, shortcuts: 1 } },
  // Midnight Cup (hard)
  // Ghost train: a cramped twisting ride through dark woods and crypts, swinging blades.
  { id: 'haunted-hollow', seed: 101, difficulty: 'hard', length: 1450, mix: { tight: 4, chicane: 3, hairpin: 2, esses: 3, square: 1 }, maxHairpins: 4, hills: 14, profile: 'valley', grade: 0.12, twisty: true, hw: 6.6, features: { tunnels: 1, void: 1, gapJumps: 1, movers: { pendulum: 2, stomper: 1 }, shortcuts: 1 } },
  // Sugar rush: bounce after bounce — trick bumps, kickers and boost pads on a rainbow road.
  { id: 'candy-canyon', seed: 102, difficulty: 'hard', length: 1650, mix: { carousel: 1.5, esses: 3, corner: 2, compound: 2 }, hills: 12, rollers: { amp: 5, wave: 100 }, grade: 0.13, hw: 10, features: { bumps: 3, kickers: 2, jumps: 1, boosts: 3 } },
  // Cave run: down into the glowing caverns, tunnels and pools.
  { id: 'glowshroom-grotto', seed: 103, difficulty: 'hard', length: 1500, mix: { corner: 3, tight: 3, esses: 3, compound: 2 }, hills: 26, profile: 'valley', grade: 0.13, twisty: true, hw: 8, features: { tunnels: 2, gapJumps: 1, wetGaps: true, streams: { n: 1, style: 'neon' }, movers: { geyser: 2 }, shortcuts: 1 } },
  // Glacier descent: one long icy run down the pass under the aurora, a brutal climb back.
  { id: 'aurora-pass', seed: 104, difficulty: 'hard', length: 1500, mix: { hairpin: 3, corner: 3, sweeper: 2, esses: 2 }, maxHairpins: 4, hills: 34, profile: 'mountain', grade: 0.14, hw: 9.5, features: { void: 1, gapJumps: 2, bigGap: true, kickers: 1, movers: { stomper: 1 }, shortcuts: 1 } },
  // Storm Cup (hard)
  // Eruption: round the flank of an erupting volcano — lava rivers, lava geysers, cracks.
  { id: 'ashfall-wastes', seed: 111, difficulty: 'hard', length: 1500, mix: TWISTY_HARD, hills: 20, profile: 'hills', grade: 0.13, twisty: true, hw: 9, features: { void: 1, gapJumps: 2, bigGap: true, streams: { n: 2, style: 'lava' }, movers: { geyser: 3 }, shortcuts: 1 } },
  // Storm coast: cliff-edge road open to the sea, gale-force crosswinds.
  { id: 'typhoon-bay', seed: 112, difficulty: 'hard', length: 1550, mix: { sweeper: 3, esses: 3, corner: 2, compound: 2 }, hills: 16, rollers: { amp: 3, wave: 140 }, grade: 0.12, hw: 9, features: { void: 2, gapJumps: 1, streams: { n: 3, style: 'wind' }, movers: { sweeper: 1 }, shortcuts: 1 } },
  // Undersea: floaty low-gravity hops over the sea floor, currents and vents.
  { id: 'sunken-reef', seed: 213, difficulty: 'hard', length: 1550, mix: TWISTY_HARD, hills: 10, rollers: { amp: 6, wave: 110 }, grade: 0.13, twisty: true, hw: 9.5, features: { kickers: 2, gapJumps: 1, streams: { n: 2, style: 'water' }, movers: { geyser: 2 }, shortcuts: 1 } },
  // Street circuit: city blocks at sunset — square corners, walls, traffic.
  { id: 'dusk-skyline', seed: 114, difficulty: 'hard', length: 1500, mix: { square: 7, chicane: 2, kink: 1 }, straights: [45, 120], hills: 4, profile: 'hills', hw: 8, features: { jumps: 1, movers: { stomper: 1 }, boosts: 1, shortcuts: 1 } },
  // Galaxy Cup (hardest)
  // The Moon: low gravity — every crater rim is a launch, gap jumps are giant leaps.
  { id: 'lunar-base', seed: 221, difficulty: 'hard', length: 1550, mix: HARD, hills: 14, rollers: { amp: 6, wave: 160 }, grade: 0.13, hw: 10, features: { gapJumps: 2, bigGap: true, bumps: 3, movers: { roller: 1 }, shortcuts: 1 } },
  // Ring rider: a wide, steeply banked road sweeping round the planet's rings.
  { id: 'ringed-giant', seed: 122, difficulty: 'hard', length: 1600, mix: { banked: 3, sweeper: 3, compound: 2, carousel: 1 }, hills: 18, rollers: { amp: 5, wave: 180 }, grade: 0.12, space: true, hw: 13, features: { gapJumps: 2, kickers: 1, streams: { n: 1, style: 'neon' }, boosts: 1 } },
  // Drift paradise: a figure-8 of long drift arcs on a slick, wide road through the nebula.
  { id: 'nebula-drift', seed: 123, difficulty: 'hard', length: 1550, mix: { carousel: 2, banked: 2, esses: 3, sweeper: 2 }, hills: 0, space: true, figure8: true, hw: 12, features: { gapJumps: 1, bumps: 1, streams: { n: 1, style: 'wind' }, boosts: 1 } },
  // Into the hole: spiralling down under heavy gravity, the hole's pull dragging you sideways.
  { id: 'event-horizon', seed: 124, difficulty: 'hard', length: 1500, mix: { carousel: 1.5, tight: 3, corner: 3, hairpin: 2 }, hills: 30, profile: 'valley', grade: 0.13, space: true, twisty: true, hw: 8.5, features: { gapJumps: 2, bigGap: true, streams: { n: 3, style: 'neon' }, movers: { roller: 1 }, boosts: 1 } },
  // ================================================================ Wonder Tour — set-piece courses, ~2 km
  // Haunted Manor: all indoors — hall, library, ballroom, gallery, conservatory; grand stairs,
  // trapdoor drops, a dumbwaiter lift up a floor, swinging chandeliers, a secret passage.
  { id: 'haunted-manor', seed: 131, difficulty: 'hard', length: 2000, mix: { square: 6, corner: 2, chicane: 2, hairpin: 1 }, straights: [40, 100], hills: 16, profile: 'stairs', grade: 0.13, hw: 8, rooms: ['hall', 'library', 'ballroom', 'gallery', 'conservatory', 'hall'], features: { drops: { n: 2, height: 11 }, launches: [{ kind: 'elevator', rise: 14 }], movers: { pendulum: 3 }, kickers: 1, shortcuts: 1 } },
  // Cannon Cove: pirate islands — three cannons fire you from island to island over the sea.
  { id: 'cannon-cove', seed: 132, difficulty: 'medium', length: 2100, mix: { sweeper: 3, corner: 3, esses: 2, compound: 2 }, hills: 8, grade: 0.11, hw: 9.5, features: { launches: [{ kind: 'cannon', apex: 30 }, { kind: 'cannon', apex: 38 }, { kind: 'cannon', apex: 26 }], bumps: 1, movers: { roller: 1 }, shortcuts: 1 } },
  // Gravity Spire: floating islands — levitation fields to float through, light beams that carry you up.
  { id: 'gravity-spire', seed: 133, difficulty: 'hard', length: 2100, mix: TWISTY_MED, hills: 14, profile: 'valley', grade: 0.12, space: true, hw: 10, features: { zones: { n: 3, gravity: 0.3 }, launches: [{ kind: 'beam', rise: 28 }, { kind: 'beam', rise: 24 }], kickers: 2 } },
  // Waterfall Plunge: down the river, waterfall by waterfall, then a geyser blasts you back to the top.
  { id: 'waterfall-plunge', seed: 134, difficulty: 'medium', length: 2000, mix: MEDIUM, hills: 4, profile: 'flat', hw: 9, features: { drops: { n: 4, height: 12 }, launches: [{ kind: 'geyser', rise: 44, apex: 18 }], streams: { n: 2, style: 'water' }, shortcuts: 1 } },
  // Giant's Playroom: kart-sized in a giant's house — round the toys, a toy rocket up onto the bed, off the bed and the table.
  { id: 'giants-playroom', seed: 135, difficulty: 'medium', length: 2000, mix: { corner: 3, sweeper: 2, square: 2, carousel: 1 }, hills: 4, profile: 'flat', hw: 10, rooms: ['playroom', 'playroom', 'bedroom', 'bedroom', 'playroom'], features: { launches: [{ kind: 'rocket', rise: 20, apex: 24 }], drops: { n: 2, height: 10 }, bumps: 2, movers: { roller: 2 }, shortcuts: 1 } },
  // Avalanche Run: the whole lap is downhill — plunge after plunge — then the ski lift hauls you back up.
  { id: 'avalanche-run', seed: 136, difficulty: 'hard', length: 2100, mix: { sweeper: 3, corner: 3, hairpin: 2, esses: 2 }, maxHairpins: 4, hills: 4, profile: 'flat', hw: 9.5, features: { drops: { n: 3, height: 14 }, launches: [{ kind: 'skilift', rise: 50 }], kickers: 1, jumps: 1, shortcuts: 1 } },
  // Clockwork Tower: inside the works of a giant clock — gear rooms, pistons and pendulums, the lift up the tower, drops down the shaft.
  { id: 'clockwork-tower', seed: 137, difficulty: 'hard', length: 2000, mix: { carousel: 2, corner: 3, tight: 2, square: 2 }, hills: 12, profile: 'stairs', grade: 0.12, hw: 8.5, rooms: ['clockwork'], features: { launches: [{ kind: 'elevator', rise: 22 }], drops: { n: 2, height: 11 }, movers: { stomper: 2, pendulum: 2 }, streams: { n: 1, style: 'neon' }, shortcuts: 1 } },
  // Carnival Chaos: a funfair at night — the human cannonball over the big top, a trampoline, coaster humps, spinning teacups.
  { id: 'carnival-chaos', seed: 138, difficulty: 'medium', length: 2000, mix: { corner: 3, esses: 3, carousel: 1.5, chicane: 1 }, hills: 6, rollers: { amp: 6, wave: 80 }, grade: 0.13, hw: 9.5, features: { launches: [{ kind: 'cannon', apex: 40 }, { kind: 'spring', apex: 16 }], bumps: 2, boosts: 2, movers: { sweeper: 2 } } },
  // Orbital Station: corridors through the modules, zero-g in the hub, airlock cannons across open space.
  { id: 'orbital-station', seed: 139, difficulty: 'hard', length: 2100, mix: { square: 3, corner: 3, carousel: 1, sweeper: 2 }, hills: 10, grade: 0.11, space: true, hw: 9, rooms: ['station'], features: { launches: [{ kind: 'airlock', apex: 20 }, { kind: 'airlock', apex: 16 }], zones: { n: 2, gravity: 0.25 }, movers: { stomper: 1 }, boosts: 1 } },
  // Deep Mine: underground — tunnels of rock and timber, mine-shaft drops, the cage lift, minecarts on the line.
  { id: 'deep-mine', seed: 140, difficulty: 'medium', length: 2000, mix: { corner: 3, tight: 2, esses: 2, hairpin: 1 }, hills: 22, profile: 'valley', grade: 0.12, hw: 8, rooms: ['mine'], features: { drops: { n: 2, height: 13 }, launches: [{ kind: 'elevator', rise: 26 }], streams: { n: 1, style: 'neon' }, hazards: 1, shortcuts: 1 } },
];
