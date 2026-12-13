import type { AlienKind, GauntletId, PowerKind, Unlocks } from './game';

export const SG_ROOM = 'slingularity';
export const SG_VERSION = 1;
export const SG_MAX_PLAYERS = 6;
export const SG_MAX_BOTS = 5;
export const SG_SNAP_HZ = 20;

export const SgMsg = {
  Hello: 'sg:hello',
  State: 'sg:state',
  Config: 'sg:config', // host: { bots?, all? }
  Bank: 'sg:bank', // screen / VIP phone: { total } lifetime Gloobits saved on this device
  Start: 'sg:start', // host: lobby → gauntlet select
  Pick: 'sg:pick', // host: { g } start a series
  Aim: 'sg:aim', // { a, p } while dragging, null when let go without flinging
  Fling: 'sg:fling', // { a, p }
  Skip: 'sg:skip',
  Again: 'sg:again',
  Bodies: 'sg:bodies',
  Snap: 'sg:snap',
  Error: 'sg:err',
} as const;

export interface SgJoin { version: number; role: 'screen' | 'player'; name?: string; color?: number }

export type SgPhase = 'lobby' | 'select' | 'gauntlet' | 'intro' | 'play' | 'clear' | 'fail' | 'gauntletEnd' | 'over' | 'results';

export interface SgStats { flings: number; kills: number; dmg: number; revives: number; kos: number; hits: number; powers: number }

export interface SgPlayer {
  id: string;
  name: string;
  color: number;
  connected: boolean;
  bot: boolean;
  vip: boolean;
  hp: number;
  ko: boolean;
  /** Can fling right now (touched something since the last fling). */
  ready: boolean;
  stunned: boolean;
  /** Gloobits earned this series. */
  score: number;
  stats: SgStats;
}

export interface SgAward { id: string; title: string; why: string }

export interface SgState {
  code: string;
  phase: SgPhase;
  deadline: number;
  now: number;
  players: SgPlayer[];
  config: { bots: number; all: boolean };
  hasScreen: boolean;
  lan: boolean;
  /** Lifetime Gloobits of this group (from the screen's / host's device). */
  bank: number;
  unlocks: Unlocks;
  series: GauntletId[] | null;
  /** Gauntlet index in the series, level 0..3. */
  gi: number;
  level: number;
  lives: number;
  power: { kind: PowerKind; until: number } | null;
  aims: Record<string, [number, number]>;
  aliensLeft: number;
  tip?: string;
  newAliens?: AlienKind[];
  levelEnd?: { cleared: boolean; bonus: number; floating: string[]; livesLost: number };
  results?: { won: boolean; earned: number; before: number; prizes: string[]; awards: SgAward[] };
}

export type SgBody =
  | { k: 'plat'; id: number; x: number; y: number; w: number; a: number }
  | { k: 'pad'; id: number; x: number; y: number; w: number; a: number }
  | { k: 'portal'; id: number; x: number; y: number; pair: number }
  | { k: 'barrier'; id: number; x: number; y: number; h: number; color: number }
  | { k: 'mine'; id: number; x: number; y: number }
  | { k: 'player'; id: number; x: number; y: number; a: number; p: string; color: number }
  | { k: 'alien'; id: number; x: number; y: number; a: number; kind: AlienKind; r: number }
  | { k: 'shot'; id: number; x: number; y: number; a: number; kind: 'ball' | 'rock' | 'zap' | 'bomblet'; r: number; color: number }
  | { k: 'orb'; id: number; x: number; y: number; a: number; power: PowerKind }
  | { k: 'ring'; id: number; x: number; y: number; a: number; r: number };

export interface SgBodies { reset: boolean; add: SgBody[] }

/** Alien status: 0 idle (grey), 1 powering up, 2 wind-up (red), 3 attacking, 4 cracked, 5 stunned, 6 frozen. */
export type AlienStatus = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type SgEvent =
  | { k: 'hit'; x: number; y: number; f: number }
  | { k: 'boom'; x: number; y: number; r: number; col: number }
  | { k: 'kill'; id: number; x: number; y: number; p: string; cash: number; kind: AlienKind }
  | { k: 'dmg'; x: number; y: number; n: number; col: number }
  | { k: 'hurt'; p: string; n: number }
  | { k: 'ko'; p: string }
  | { k: 'revive'; p: string; by: string }
  | { k: 'grab'; p: string; power: PowerKind }
  | { k: 'tele'; x: number; y: number; x2: number; y2: number }
  | { k: 'port'; x: number; y: number; x2: number; y2: number }
  | { k: 'heal'; p: string; x: number; y: number }
  | { k: 'bounce'; x: number; y: number }
  | { k: 'barrier'; id: number; color: number }
  | { k: 'nope'; x: number; y: number }
  | { k: 'fling'; p: string };

export interface SgSnap {
  t: number;
  /** [id, x*100, y*100, angle*100, …] for everything that moved. */
  b: number[];
  /** [id, status, colour (-1 none), hp %, fuse tenths, …] for every alien. */
  al: number[];
  gone: number[];
  ev: SgEvent[];
}

export const BOT_NAMES = ['Cosmo', 'Nova', 'Rocket', 'Luna', 'Major Tom', 'Sputnik', 'Vega', 'Orbit'];
