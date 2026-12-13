/**
 * Severe weather: sandstorms, hurricanes, hailstorms, blizzards, fog banks, earthquakes and meteor
 * showers. The schedule is a pure function of the world's seed and clock, so everyone in a realm
 * gets the same event at the same moment with nothing sent over the network; what it looks like where
 * you stand depends on the biome (a storm front is a sandstorm over desert, a blizzard over snow, a
 * hurricane elsewhere). Each kind has its own switch in Options → Weather & Gameplay.
 */
export type WeatherKind = 'sandstorm' | 'hurricane' | 'hail' | 'blizzard' | 'fog' | 'quake' | 'meteors'
  | 'tornado' | 'volcano' | 'flood' | 'sinkhole' | 'avalanche' | 'landslide' | 'wildfire' | 'heatwave' | 'acid' | 'locusts' | 'lightning' | 'bloodmoon' | 'eclipse' | 'aurora';
export type Front = 'storm' | 'hail' | 'fog' | 'quake' | 'meteors' | 'tornado' | 'volcano' | 'flood' | 'sinkhole' | 'slide' | 'wildfire' | 'heatwave' | 'acid' | 'locusts' | 'lightning' | 'bloodmoon' | 'eclipse' | 'aurora';
export interface Scheduled {
  front: Front; /** Strength now, 0 … 1 (eases in and out). */ k: number; /** Unit wind direction (x, z). */ wind: [number, number];
  /** Ticks since it began, and how long it lasts. */ age: number; dur: number; /** Which 30-second slot (identifies this event). */ slot: number;
}

/** One event per slot of this many ticks (30 seconds). */
export const SLOT = 600;
type When = 'any' | 'night' | 'day';
const FRONTS: [Front, number, number, number, When][] = [
  // front, share, shortest, longest (ticks), when — every event ends before its slot does
  ['storm', 0.1, 420, 540, 'any'], ['hail', 0.06, 360, 480, 'any'], ['fog', 0.05, 420, 540, 'any'], ['quake', 0.07, 300, 420, 'any'],
  ['meteors', 0.1, 420, 540, 'night'], ['tornado', 0.08, 420, 540, 'any'], ['volcano', 0.06, 500, 540, 'any'], ['flood', 0.06, 480, 540, 'any'],
  ['sinkhole', 0.06, 400, 500, 'any'], ['slide', 0.06, 360, 460, 'any'], ['wildfire', 0.06, 460, 540, 'any'], ['heatwave', 0.08, 420, 540, 'day'],
  ['acid', 0.05, 400, 520, 'any'], ['locusts', 0.05, 400, 520, 'any'], ['lightning', 0.06, 400, 520, 'any'],
  ['bloodmoon', 0.11, 480, 540, 'night'], ['eclipse', 0.06, 400, 520, 'day'], ['aurora', 0.1, 480, 540, 'night'],
];

/** Every front, in a fixed order. */
export const FRONT_LIST: readonly Front[] = FRONTS.map((f) => f[0]);

export function rnd(seed: number, n: number): number {
  let h = (seed ^ Math.imul(n, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Weighted pick, leaving out some fronts. */
function pick(r: number, skip: (f: Front) => boolean): (typeof FRONTS)[number] {
  if (!FRONTS.some((f) => !skip(f[0]))) skip = () => false;
  const rows = FRONTS.filter((f) => !skip(f[0])), total = rows.reduce((t, f) => t + f[1], 0);
  let p = r * total;
  for (const row of rows) { if (p < row[1]) return row; p -= row[1]; }
  return rows[rows.length - 1];
}
const night = (t: number): boolean => { const d = ((t % 24000) + 24000) % 24000; return d > 12540 && d < 23460; };

const startOf = (seed: number, slot: number): number => 20 + Math.floor(rnd(seed, slot * 5 + 2) * 40);
/** The front of a slot: never the same kind twice in a row, and meteors only when the whole shower
 *  falls at night. Looks back a few slots (far enough that the chain always agrees). */
function frontOf(seed: number, slot: number, ok: (f: Front) => boolean, depth = 6): (typeof FRONTS)[number] {
  const prev = slot > 1 && depth > 0 ? frontOf(seed, slot - 1, ok, depth - 1)[0] : null, t0 = slot * SLOT + startOf(seed, slot);
  const fits = (k: Front): boolean => { const f = FRONTS.find((r) => r[0] === k)!; return f[4] === 'any' || (f[4] === 'night') === (night(t0) && night(t0 + f[3])) && (f[4] === 'night' || (!night(t0) && !night(t0 + f[3]))); };
  const r = rnd(seed, slot * 5 + 1);
  // Only the disasters that are switched on. With just one or two on, a repeat beats a gap.
  if (FRONTS.some((f) => ok(f[0]) && f[0] !== prev && fits(f[0]))) return pick(r, (k) => !ok(k) || k === prev || !fits(k));
  if (FRONTS.some((f) => ok(f[0]) && fits(f[0]))) return pick(r, (k) => !ok(k) || !fits(k));
  return pick(r, (k) => k === prev || !fits(k));
}
let memo = { seed: NaN, slot: -1, f: FRONTS[0], sig: '' };

/** What the sky has planned at `ticks` in the world with this seed (null: nothing). `ok` says which
 *  fronts are switched on (`sig` names that set): the pick is made among those only. Once an event
 *  has begun it stays what it is, even if the set changes (walking into another biome). */
export function scheduled(seed: number, ticks: number, ok: (f: Front) => boolean = () => true, sig = ''): Scheduled | null {
  const slot = Math.floor(ticks / SLOT), at = ticks - slot * SLOT;
  if (slot < 1) return null;
  const start = startOf(seed, slot), r3 = rnd(seed, slot * 5 + 3);
  if (memo.seed !== seed || memo.slot !== slot || (memo.sig !== sig && at < start)) memo = { seed, slot, f: frontOf(seed, slot, ok), sig };
  const f = memo.f;
  const dur = Math.floor(f[2] + r3 * (f[3] - f[2]));
  const age = at - start;
  if (age < 0 || age > dur) return null;
  const ramp = f[0] === 'quake' || f[0] === 'sinkhole' || f[0] === 'slide' ? 40 : 80, a = rnd(seed, slot * 5 + 4) * Math.PI * 2;
  let k = Math.min(1, age / ramp, (dur - age) / ramp);
  // An earthquake comes in waves: the main shock, a lull, aftershocks.
  if (f[0] === 'quake') k *= 0.45 + 0.55 * Math.abs(Math.sin(age * 0.021)) * (0.6 + 0.4 * Math.sin(age * 0.13));
  return { front: f[0], k: Math.max(0, k), wind: [Math.cos(a), Math.sin(a)], age, dur, slot };
}

/** What a front is where you stand. */
export function kindFor(front: Front, dry: boolean, cold: boolean): WeatherKind | null {
  if (front === 'storm') return dry ? 'sandstorm' : cold ? 'blizzard' : 'hurricane';
  if (front === 'hail') return dry ? 'sandstorm' : 'hail';
  if (front === 'tornado' || front === 'locusts') return cold ? 'blizzard' : front;
  if (front === 'slide') return cold ? 'avalanche' : 'landslide';
  if (front === 'wildfire') return cold ? 'avalanche' : 'wildfire';
  return front;
}
/** Disasters that happen at a place near the player (the rest are in the sky, or everywhere). */
export const LOCATED = new Set<WeatherKind>(['tornado', 'volcano', 'flood', 'sinkhole', 'avalanche', 'landslide', 'wildfire', 'heatwave', 'acid', 'locusts', 'lightning']);
/** Only show where the sky is dark. */
export const NIGHT_ONLY = new Set<WeatherKind>(['meteors', 'bloodmoon', 'aurora']);

export const WEATHER_TEXT: Record<WeatherKind, string> = {
  sandstorm: 'A sandstorm is rolling in — get under a roof', hurricane: 'A hurricane is making landfall — find shelter', hail: 'Hail! Cover your head or get inside',
  blizzard: 'A blizzard is closing in', fog: 'A thick fog is settling', quake: 'The ground is shaking — an earthquake!', meteors: 'Look up: a meteor shower',
  tornado: 'A tornado is touching down — get out of its path!', volcano: 'The ground rumbles… a volcano is erupting!', flood: 'Flash flood! Get to high ground',
  sinkhole: 'The ground is cracking beneath you… a sinkhole!', avalanche: 'Avalanche! Snow is thundering down the mountain', landslide: 'Landslide! The hillside is coming down',
  wildfire: 'Wildfire! Smoke on the horizon', heatwave: 'A heatwave: water is drying up and you tire fast', acid: 'Acid rain! Stay under cover', locusts: 'A locust swarm is coming for the crops',
  lightning: 'A lightning storm: stay away from high ground', bloodmoon: 'The Blood Moon rises… the night is hungry', eclipse: 'A solar eclipse: the day turns dark', aurora: 'The northern lights are out — they ease your wounds',
};

/** Fog colour (linear RGB, before daylight), extra fog density, and how much the sky dims. */
export const WEATHER_LOOK: Record<WeatherKind, { tint: [number, number, number]; fog: number; dim: number }> = {
  sandstorm: { tint: [0.78, 0.58, 0.32], fog: 0.07, dim: 0.25 }, hurricane: { tint: [0.3, 0.33, 0.37], fog: 0.022, dim: 0.5 }, hail: { tint: [0.5, 0.53, 0.58], fog: 0.012, dim: 0.3 },
  blizzard: { tint: [0.86, 0.89, 0.94], fog: 0.065, dim: 0.1 }, fog: { tint: [0.62, 0.66, 0.7], fog: 0.045, dim: 0.15 }, quake: { tint: [0.5, 0.45, 0.38], fog: 0.004, dim: 0 }, meteors: { tint: [0, 0, 0], fog: 0, dim: 0 },
  tornado: { tint: [0.3, 0.32, 0.3], fog: 0.006, dim: 0.45 }, volcano: { tint: [0.2, 0.17, 0.15], fog: 0.009, dim: 0.4 }, flood: { tint: [0.36, 0.4, 0.46], fog: 0.002, dim: 0.3 },
  sinkhole: { tint: [0.5, 0.45, 0.38], fog: 0.006, dim: 0 }, avalanche: { tint: [0.88, 0.9, 0.95], fog: 0.012, dim: 0.05 }, landslide: { tint: [0.5, 0.42, 0.32], fog: 0.02, dim: 0.1 },
  wildfire: { tint: [0.5, 0.3, 0.17], fog: 0.006, dim: 0.35 }, heatwave: { tint: [0.95, 0.85, 0.62], fog: 0.006, dim: -0.15 }, acid: { tint: [0.45, 0.55, 0.28], fog: 0.012, dim: 0.4 },
  locusts: { tint: [0.5, 0.45, 0.3], fog: 0.006, dim: 0.15 }, lightning: { tint: [0.2, 0.2, 0.27], fog: 0.012, dim: 0.65 }, bloodmoon: { tint: [0.55, 0.06, 0.04], fog: 0.006, dim: 0 },
  eclipse: { tint: [0, 0, 0], fog: 0, dim: 0 }, aurora: { tint: [0, 0, 0], fog: 0, dim: 0 },
};
