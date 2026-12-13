import type { Cat, Slot } from './content';

/** Roundabout: describe a secret thing with locked-down sentences while everyone races to guess. */
export const RB_ROOM = 'roundabout';
export const RB_VERSION = 1;
export const RB_MAX_PLAYERS = 8;
export const RB_MIN_PLAYERS = 2;
export const RB_MAX_BOTS = 6;
export const RB_MAX_GUESS = 40;
export const RB_MAX_FACE = 24_000;

export const RbMsg = {
  Hello: 'rb:hello',
  State: 'rb:state',
  You: 'rb:you',
  Faces: 'rb:faces',
  Face: 'rb:face',
  Config: 'rb:config',
  Start: 'rb:start',
  Pick: 'rb:pick',
  Sentence: 'rb:sentence',
  Guess: 'rb:guess',
  GiveUp: 'rb:giveup',
  Again: 'rb:again',
  Skip: 'rb:skip',
  Error: 'rb:err',
} as const;

export type RbPhase = 'lobby' | 'intro' | 'pick' | 'describe' | 'reveal' | 'scores' | 'rapid' | 'rapid-reveal' | 'podium';

export interface RbPlayer {
  id: string;
  name: string;
  avatar: number;
  score: number;
  connected: boolean;
  bot: boolean;
  vip: boolean;
  /** Solved the current prompt. */
  done: boolean;
  hasFace: boolean;
}

export interface RbConfig {
  bots: number;
  smartBots: boolean;
  /** Seconds a presenter gets. */
  turnTime: number;
  /** Times round the table (1 or 2) before the final. */
  rounds: number;
}

/** One word in a sent sentence: plain text, a clue word, or someone's guess (by id). */
export interface RbPart { t: string; w?: 1; g?: string }
export interface RbSentence { n: number; parts: RbPart[]; text: string }
export interface RbGuess { n: number; id: string; text: string; close?: boolean; right?: boolean }

export interface RbTurn {
  presenter: string;
  cat: Cat;
  diff: number;
  sentences: RbSentence[];
  /** Wrong guesses (right ones are only marked). */
  guesses: RbGuess[];
  solvedBy?: string;
  /** Shown at the reveal. */
  answer?: string;
  gaveUp?: boolean;
  /** Points per player id for this turn (reveal). */
  points?: Record<string, number>;
  /** Players whose guesses helped. */
  helpers?: string[];
  secs?: number;
}

export interface RbRapid {
  idx: number;
  total: number;
  cat: Cat;
  sentences: RbSentence[];
  guesses: RbGuess[];
  /** Solver ids in order. */
  solved: string[];
  answer?: string;
  points?: Record<string, number>;
}

export interface RbState {
  code: string;
  phase: RbPhase;
  round: number;
  rounds: number;
  /** Turn number within the round (0-based) and how many turns the round has. */
  turnNo: number;
  turns: number;
  deadline: number;
  now: number;
  players: RbPlayer[];
  config: RbConfig;
  smartAvailable: boolean;
  hasScreen: boolean;
  lan: boolean;
  turn?: RbTurn;
  rapid?: RbRapid;
  gains?: Record<string, number>;
}

export interface RbOption { id: string; cat: Cat; diff: number; answer: string }
export interface RbKit {
  answer: string;
  cat: Cat;
  /** Word choices per blank type. */
  words: Partial<Record<Slot, string[]>>;
}
export interface RbYou {
  options?: RbOption[];
  kit?: RbKit;
  /** Your guesses this turn and how they went. */
  mine?: RbGuess[];
  solved?: boolean;
  presenting?: boolean;
}

export interface RbJoin { version: number; role: 'screen' | 'player'; name?: string; avatar?: number }

export const HUES = ['#ef5a3c', '#f4b43a', '#5cc7a8', '#8f7cf0', '#ff7eb6', '#4aa8ff', '#b4d455', '#ff9a3c'];
export const FINAL_ROUND = 99;
/** Points for the final's solvers, in solving order. */
export const RAPID_POINTS = [800, 600, 450, 350, 300, 250, 200, 150];
