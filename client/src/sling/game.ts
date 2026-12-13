/**
 * Slingularity: the rules, shared by the server's simulation and the clients' drawing.
 *
 * Abducted astronauts fight for their lives on an alien game show. Everyone is a slingshot: drag back
 * on your phone and let go to fling your astronaut across the arena into the aliens. You can fling
 * again in mid-air as soon as you've touched anything. Aliens power up in a player's colour before they
 * attack; beat their health down and they lock to one player's colour, and only that player can land
 * the finishing blow. Knocked-out astronauts float to the ceiling until a teammate bumps them back.
 * Four levels make a gauntlet; three gauntlets make a series, on three shared lives.
 */

export const WORLD_W = 32;
export const WORLD_H = 18;
export const GRAVITY = 16;
export const PLAYER_R = 0.55;
export const FLING_MIN = 7;
export const FLING_MAX = 25;
export const PLAYER_HP = 100;
export const REVIVE_HP = 50;
export const LIVES = 3;
export const POWER_S = 10;

/** Neon suit colours, one per seat. */
export const COLORS = ['#ff3ea5', '#2de2ff', '#9dff3a', '#ffe23a', '#ff8a1f', '#a77bff'] as const;
export const COLOR_NAMES = ['Pink', 'Cyan', 'Lime', 'Yellow', 'Orange', 'Violet'] as const;

export const flingSpeed = (p: number, prism = false) => (FLING_MIN + (FLING_MAX - FLING_MIN) * Math.max(0, Math.min(1, p))) * (prism ? 1.3 : 1);

/** Where a fling would go: points along the arc (for the aim outline). */
export function arc(x: number, y: number, ang: number, p: number, n = 18, dt = 0.045, prism = false): Array<[number, number]> {
  const v = flingSpeed(p, prism);
  const vx = Math.cos(ang) * v, vy = Math.sin(ang) * v;
  const out: Array<[number, number]> = [];
  for (let i = 1; i <= n; i++) {
    const t = i * dt;
    out.push([x + vx * t, y + vy * t - 0.5 * GRAVITY * t * t]);
  }
  return out;
}

// ------------------------------------------------------------------ aliens

export type AlienKind = 'pip' | 'rockjelly' | 'thudd' | 'fuzebelly' | 'zipwing' | 'zappo' | 'momma' | 'glopling';

export interface AlienDef {
  name: string;
  /** One line for the tutorial card / phone. */
  blurb: string;
  r: number;
  hp: number;
  /** Gloobits for the finishing blow (before the gauntlet multiplier). */
  value: number;
  /** Seconds spent powering up before the attack, at difficulty 1. */
  charge: number;
}

export const ALIENS: Record<AlienKind, AlienDef> = {
  pip: { name: 'Pip', blurb: 'Spits a glowing ball at whoever it’s locked on to.', r: 0.75, hp: 110, value: 100, charge: 2.4 },
  rockjelly: { name: 'Rockjelly', blurb: 'Hurls two space rocks that bounce around and blow up.', r: 0.9, hp: 140, value: 150, charge: 2.6 },
  thudd: { name: 'Thudd', blurb: 'Teleports over somebody and slams down. Hard.', r: 1.05, hp: 200, value: 200, charge: 2.6 },
  fuzebelly: { name: 'Fuzebelly', blurb: 'Teleports next to you and blows up. Get out of the ring! Explodes again when it dies.', r: 0.85, hp: 125, value: 200, charge: 2.2 },
  zipwing: { name: 'Zipwing', blurb: 'The fastest thing in the dome. Powers up in a blink and rams you.', r: 0.7, hp: 95, value: 250, charge: 0.45 },
  zappo: { name: 'Zappo', blurb: 'Fires two slow zap balls. Touch one and you’re stunned.', r: 0.85, hp: 155, value: 300, charge: 2.4 },
  momma: { name: 'Momma Glop', blurb: 'Keeps spawning Gloplings, all one colour. Only that colour can pop them.', r: 1.35, hp: 340, value: 400, charge: 3 },
  glopling: { name: 'Glopling', blurb: 'Tiny, already cracked, nibbles at you.', r: 0.45, hp: 1, value: 0, charge: 99 },
};

/** Damage each attack does to an astronaut. */
export const HIT = { ball: 26, rock: 30, slam: 45, bomb: 55, ram: 30, zap: 14, nibble: 8, mine: 30 } as const;
export const RADIUS = { rock: 1.9, slam: 2.6, bomb: 3.1, mine: 2.2, scatter: 1.7 } as const;

// ------------------------------------------------------------------ power-ups

export type PowerKind = 'scatter' | 'shield' | 'prism' | 'megahit' | 'stasis' | 'mend';

export const POWERS: Record<PowerKind, { name: string; blurb: string; icon: string; col: string }> = {
  scatter: { name: 'Scatter Pop', blurb: 'Hit an alien and you shed three bomblets in your colour.', icon: '✸', col: '#ff8a1f' },
  shield: { name: 'Bubble Shield', blurb: 'Nothing can hurt the team for a while.', icon: '◯', col: '#2de2ff' },
  prism: { name: 'Prism', blurb: 'Everyone is every colour: pass any barrier, finish any alien, fling faster, hit harder.', icon: '◆', col: '#ffffff' },
  megahit: { name: 'Megahit', blurb: 'Every hit empties alien health bars. The colour rule still applies.', icon: '✦', col: '#ff3e5a' },
  stasis: { name: 'Stasis Touch', blurb: 'Hit a grey alien, or one in your colour, and it freezes solid.', icon: '❄', col: '#9fd8ff' },
  mend: { name: 'Mend Ring', blurb: 'A healing ring. Fling in and out of it to heal.', icon: '✚', col: '#4dff8a' },
};

// ------------------------------------------------------------------ gauntlets + prizes

export type GauntletId = 'tutorial' | 'easy' | 'medium' | 'hard' | 'insane' | 'madness' | 'hell';

export interface Gauntlet {
  id: GauntletId;
  name: string;
  tier: number;
  /** Multiplier on everything earned. */
  mult: number;
  /** Aliens per level, levels 1..4. */
  count: [number, number, number, number];
  /** Charge time scale (lower = faster attacks), idle seconds between attacks. */
  speed: number;
  idle: [number, number];
  hp: number;
  dmg: number;
  /** Which arena gimmicks show up. */
  pads: number;
  portals: boolean;
  barriers: number;
  mines: number;
}

export const GAUNTLETS: Record<GauntletId, Gauntlet> = {
  tutorial: { id: 'tutorial', name: 'Tutorial', tier: 0, mult: 1, count: [1, 2, 2, 3], speed: 1.35, idle: [5, 7], hp: 0.8, dmg: 0.7, pads: 1, portals: false, barriers: 0, mines: 0 },
  easy: { id: 'easy', name: 'Easy', tier: 1, mult: 1, count: [2, 3, 3, 4], speed: 1.2, idle: [4, 6.5], hp: 0.9, dmg: 1, pads: 2, portals: false, barriers: 0, mines: 0 },
  medium: { id: 'medium', name: 'Medium', tier: 2, mult: 1.5, count: [3, 3, 4, 5], speed: 1, idle: [3.2, 5.5], hp: 1, dmg: 1.15, pads: 2, portals: true, barriers: 1, mines: 0 },
  hard: { id: 'hard', name: 'Hard', tier: 3, mult: 2, count: [3, 4, 5, 5], speed: 0.85, idle: [2.6, 4.5], hp: 1.1, dmg: 1.3, pads: 2, portals: true, barriers: 2, mines: 2 },
  insane: { id: 'insane', name: 'Insane', tier: 4, mult: 3, count: [4, 5, 5, 6], speed: 0.72, idle: [2.2, 3.8], hp: 1.2, dmg: 1.45, pads: 3, portals: true, barriers: 2, mines: 3 },
  madness: { id: 'madness', name: 'Utter Madness', tier: 5, mult: 4, count: [5, 5, 6, 7], speed: 0.6, idle: [1.8, 3.2], hp: 1.3, dmg: 1.6, pads: 3, portals: true, barriers: 3, mines: 4 },
  hell: { id: 'hell', name: 'HELL', tier: 6, mult: 6, count: [6, 7, 7, 8], speed: 0.5, idle: [1.3, 2.6], hp: 1.45, dmg: 1.8, pads: 3, portals: true, barriers: 3, mines: 5 },
};

/** Where a series goes after each gauntlet. Tutorial is a single gauntlet; HELL only follows Utter Madness in a series that began Insane. */
export const SERIES: Record<GauntletId, GauntletId[]> = {
  tutorial: ['tutorial'],
  easy: ['easy', 'medium', 'hard'],
  medium: ['medium', 'hard', 'insane'],
  hard: ['hard', 'insane', 'madness'],
  insane: ['insane', 'madness', 'hell'],
  madness: ['madness', 'hell', 'hell'],
  hell: ['hell', 'hell', 'hell'],
};

export type Prize = { at: number; name: string } & ({ k: 'gauntlet'; id: GauntletId } | { k: 'alien'; id: AlienKind } | { k: 'power'; id: PowerKind });

/** Thirteen prizes, won as the team's lifetime Gloobits pass each mark. */
export const PRIZES: Prize[] = [
  { at: 4_500, k: 'gauntlet', id: 'easy', name: 'Easy Gauntlet' },
  { at: 15_000, k: 'alien', id: 'fuzebelly', name: 'New alien: Fuzebelly' },
  { at: 35_000, k: 'power', id: 'shield', name: 'Bubble Shield' },
  { at: 80_000, k: 'gauntlet', id: 'medium', name: 'Medium Gauntlet' },
  { at: 100_000, k: 'alien', id: 'zipwing', name: 'New alien: Zipwing' },
  { at: 130_000, k: 'power', id: 'prism', name: 'Prism' },
  { at: 160_000, k: 'alien', id: 'zappo', name: 'New alien: Zappo' },
  { at: 200_000, k: 'gauntlet', id: 'hard', name: 'Hard Gauntlet' },
  { at: 250_000, k: 'power', id: 'stasis', name: 'Stasis Touch' },
  { at: 300_000, k: 'gauntlet', id: 'insane', name: 'Insane Gauntlet' },
  { at: 400_000, k: 'gauntlet', id: 'madness', name: 'Utter Madness Gauntlet' },
  { at: 500_000, k: 'power', id: 'megahit', name: 'Megahit' },
  { at: 650_000, k: 'alien', id: 'momma', name: 'New alien: Momma Glop' },
];

export interface Unlocks { gauntlets: GauntletId[]; aliens: AlienKind[]; powers: PowerKind[] }

export function unlocksFor(bank: number, all = false): Unlocks {
  const u: Unlocks = { gauntlets: ['tutorial'], aliens: ['pip', 'rockjelly', 'thudd'], powers: ['scatter', 'mend'] };
  for (const p of PRIZES) {
    if (!all && bank < p.at) continue;
    if (p.k === 'gauntlet') u.gauntlets.push(p.id);
    else if (p.k === 'alien') u.aliens.push(p.id);
    else u.powers.push(p.id);
  }
  return u;
}

export const nextPrize = (bank: number) => PRIZES.find((p) => p.at > bank);

// ------------------------------------------------------------------ arenas

export interface Plat { x: number; y: number; w: number; a?: number }

/** Platform layouts; a level picks one at random (mirrored half the time). */
export const LAYOUTS: Plat[][] = [
  [{ x: 9, y: 6, w: 6 }, { x: 23, y: 6, w: 6 }, { x: 16, y: 11, w: 7 }],
  [{ x: 16, y: 5.5, w: 10 }, { x: 6, y: 10.5, w: 5 }, { x: 26, y: 10.5, w: 5 }],
  [{ x: 8, y: 5, w: 5, a: 0.18 }, { x: 24, y: 5, w: 5, a: -0.18 }, { x: 16, y: 9.5, w: 4 }, { x: 16, y: 14, w: 8 }],
  [{ x: 11, y: 7.5, w: 8 }, { x: 21, y: 12, w: 8 }],
  [{ x: 5, y: 6, w: 4 }, { x: 13, y: 9, w: 4 }, { x: 21, y: 6, w: 4 }, { x: 28, y: 10, w: 3.5 }],
  [{ x: 16, y: 8, w: 14 }],
  [{ x: 10, y: 5, w: 5, a: -0.25 }, { x: 22, y: 5, w: 5, a: 0.25 }, { x: 16, y: 12, w: 5 }],
  [],
];

export const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Tutorial cards, one per tutorial level. */
export const TUTORIAL_TIPS = [
  'Drag back on your phone and let go to fling yourself. Smash into the alien!',
  'You can fling again in mid-air, but only after you’ve touched something: a wall, a platform, an alien, a teammate.',
  'Aliens light up in someone’s colour before they attack. Hit them while they power up to stun them. Grab the power-ups: the whole team gets them.',
  'Beat an alien’s health down and it locks to one player’s colour. Only that player can finish it. Knocked out? Float until a teammate bumps you back.',
];
