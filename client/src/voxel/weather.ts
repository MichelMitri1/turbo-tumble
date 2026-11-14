/**
 * Severe weather: sandstorms, hurricanes, hailstorms, blizzards, fog banks, earthquakes and meteor
 * showers. The schedule is a pure function of the world's seed and clock, so everyone in a realm
 * gets the same event at the same moment with nothing sent over the network; what it looks like where
 * you stand depends on the biome (a storm front is a sandstorm over desert, a blizzard over snow, a
 * hurricane elsewhere). Each kind has its own switch in Options → Weather & Gameplay.
 */
export type WeatherKind = 'sandstorm' | 'hurricane' | 'hail' | 'blizzard' | 'fog' | 'quake' | 'meteors';
export type Front = 'storm' | 'hail' | 'fog' | 'quake' | 'meteors';
export interface Scheduled { front: Front; /** Strength now, 0 … 1 (eases in and out). */ k: number; /** Unit wind direction (x, z). */ wind: [number, number]; /** Ticks since it began. */ age: number }

/** One event at most per slot of this many ticks (4 minutes). */
export const SLOT = 4800;
const CHANCE = 0.42;
const FRONTS: [Front, number, number, number][] = [
  // front, share, shortest, longest (ticks)
  ['storm', 0.34, 2400, 3400], ['hail', 0.2, 1200, 2000], ['fog', 0.2, 2400, 3600], ['quake', 0.14, 500, 800], ['meteors', 0.12, 2400, 3200],
];

function rnd(seed: number, n: number): number {
  let h = (seed ^ Math.imul(n, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** What the sky has planned at `ticks` in the world with this seed (null: nothing). */
export function scheduled(seed: number, ticks: number): Scheduled | null {
  const slot = Math.floor(ticks / SLOT), at = ticks - slot * SLOT;
  if (slot < 1 || rnd(seed, slot * 5) > CHANCE) return null;
  let pick = rnd(seed, slot * 5 + 1), f = FRONTS[0];
  for (const row of FRONTS) { if (pick < row[1]) { f = row; break; } pick -= row[1]; }
  const start = 300 + Math.floor(rnd(seed, slot * 5 + 2) * 900), dur = Math.floor(f[2] + rnd(seed, slot * 5 + 3) * (f[3] - f[2]));
  const age = at - start;
  if (age < 0 || age > dur) return null;
  const ramp = f[0] === 'quake' ? 50 : 240, a = rnd(seed, slot * 5 + 4) * Math.PI * 2;
  let k = Math.min(1, age / ramp, (dur - age) / ramp);
  // An earthquake comes in waves: the main shock, a lull, aftershocks.
  if (f[0] === 'quake') k *= 0.45 + 0.55 * Math.abs(Math.sin(age * 0.021)) * (0.6 + 0.4 * Math.sin(age * 0.13));
  return { front: f[0], k: Math.max(0, k), wind: [Math.cos(a), Math.sin(a)], age };
}

/** What a front is where you stand. */
export function kindFor(front: Front, dry: boolean, cold: boolean): WeatherKind | null {
  if (front === 'storm') return dry ? 'sandstorm' : cold ? 'blizzard' : 'hurricane';
  if (front === 'hail') return dry ? null : 'hail';
  return front;
}

export const WEATHER_TEXT: Record<WeatherKind, string> = {
  sandstorm: 'A sandstorm is rolling in — get under a roof', hurricane: 'A hurricane is making landfall — find shelter', hail: 'Hail! Cover your head or get inside',
  blizzard: 'A blizzard is closing in', fog: 'A thick fog is settling', quake: 'The ground is shaking — an earthquake!', meteors: 'Look up: a meteor shower',
};

/** Fog colour (linear RGB, before daylight), extra fog density, and how much the sky dims. */
export const WEATHER_LOOK: Record<WeatherKind, { tint: [number, number, number]; fog: number; dim: number }> = {
  sandstorm: { tint: [0.78, 0.58, 0.32], fog: 0.07, dim: 0.25 }, hurricane: { tint: [0.3, 0.33, 0.37], fog: 0.022, dim: 0.5 }, hail: { tint: [0.5, 0.53, 0.58], fog: 0.012, dim: 0.3 },
  blizzard: { tint: [0.86, 0.89, 0.94], fog: 0.065, dim: 0.1 }, fog: { tint: [0.62, 0.66, 0.7], fog: 0.045, dim: 0.15 }, quake: { tint: [0.5, 0.45, 0.38], fog: 0.004, dim: 0 }, meteors: { tint: [0, 0, 0], fog: 0, dim: 0 },
};
