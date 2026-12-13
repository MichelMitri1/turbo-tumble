/**
 * Dead Wrong: a horror-comedy trivia party game hosted by Mister Stitches, a ventriloquist dummy
 * who runs a trivia show in a shut-down carnival funhouse. Answer wrong and you go to the Back
 * Room for a deadly little game. The dead keep playing as ghosts. At the end, everyone races for
 * the exit; ghosts who catch the living steal their bodies. Only the living can escape.
 */
export const DW_ROOM = 'deadwrong';
export const DW_VERSION = 1;
export const DW_MAX_PLAYERS = 8;
export const DW_MAX_BOTS = 7;
/** Spaces from the start of the hall to the exit door. */
export const TRACK = 12;
export const CASH_RIGHT = 1000;
export const CASH_GHOST = 500;

export const DwMsg = {
  Hello: 'dw:hello',
  State: 'dw:state',
  Ping: 'dw:ping',
  Pong: 'dw:pong',
  Config: 'dw:config', // VIP / screen
  Start: 'dw:start', // VIP / screen
  Answer: 'dw:answer', // phone: { i }
  Floor: 'dw:floor', // phone: minigame input (see FloorInput)
  Haunt: 'dw:haunt', // ghost phone: { target }
  Final: 'dw:final', // phone: { picks: number[] }
  Skip: 'dw:skip', // VIP / screen
  Again: 'dw:again', // VIP / screen
  Error: 'dw:err',
} as const;

export interface DwJoin { version: number; role: 'screen' | 'player'; name?: string; avatar?: number }

export type DwPhase = 'lobby' | 'intro' | 'question' | 'reveal' | 'floorIntro' | 'floor' | 'floorResult' | 'finalIntro' | 'finalQ' | 'finalReveal' | 'podium';

export interface DwPlayer {
  id: string;
  name: string;
  avatar: number;
  cash: number;
  connected: boolean;
  bot: boolean;
  vip: boolean;
  alive: boolean;
  /** Done with whatever the current phase asks of them. */
  done: boolean;
  /** Final round: spaces along the hall. */
  pos: number;
  /** Haunted by these ghosts during the next question. */
  hauntedBy: string[];
  /** Ghosts: who they're haunting next. */
  haunting?: string;
}

export type FloorKind = 'wheel' | 'maths' | 'lights' | 'jury' | 'cups' | 'cards';
export type Slice = 'safe' | 'dead' | 'cash';

export type Floor =
  | { k: 'wheel'; victims: string[]; slices: Slice[]; t0: number; speed: number; stops: Record<string, number>; dead?: string[] }
  | { k: 'maths'; victims: string[]; problems: Record<string, Array<{ q: string; opts: number[]; a: number }>>; scores: Record<string, number>; at: Record<string, number>; need: number; dead?: string[] }
  | { k: 'lights'; victims: string[]; seq: number[]; showAt: number; step: number; inputs: Record<string, number[]>; failed: string[]; dead?: string[] }
  | { k: 'jury'; victims: string[]; voters: string[]; votes: Record<string, string>; dead?: string[] }
  | { k: 'cups'; victims: string[]; cups: number; poisoners: string[]; poison: Record<string, number>; picks: Record<string, number>; switchAt: number; poisoned?: number[]; dead?: string[] }
  | { k: 'cards'; victims: string[]; cards: number[]; shown: number; roundAt: number; roundMs: number; guesses: Record<string, Array<'hi' | 'lo' | null>>; need: number; dead?: string[] };

export type FloorInput =
  | { k: 'wheel' }
  | { k: 'maths'; n: number; i: number }
  | { k: 'lights'; c: number }
  | { k: 'jury'; who: string }
  | { k: 'cups'; cup: number }
  | { k: 'cards'; g: 'hi' | 'lo' };

export interface DwQuestion {
  text: string;
  cat: string;
  opts: string[];
  /** Reveal only. */
  correct?: number;
  picks?: Record<string, number>;
}

export interface DwFinal {
  prompt: string;
  opts: string[];
  /** Option hidden from the leader (index), per player. */
  hidden: Record<string, number>;
  /** Reveal only. */
  truth?: boolean[];
  picks?: Record<string, number[]>;
  moves?: Record<string, number>;
  swaps?: Array<[string, string]>;
  round: number;
}

export interface DwState {
  code: string;
  phase: DwPhase;
  deadline: number;
  now: number;
  players: DwPlayer[];
  config: { bots: number; length: 'short' | 'long' };
  hasScreen: boolean;
  lan: boolean;
  qNum: number;
  qTotal: number;
  q?: DwQuestion;
  floor?: Floor;
  final?: DwFinal;
  /** Who escaped (podium). */
  winner?: string;
  /** Died in the last Back Room visit. */
  deaths?: string[];
}

export const FLOOR_INFO: Record<FloorKind, { name: string; rules: string; icon: string }> = {
  wheel: { name: 'The Wheel of Misfortune', icon: '🎡', rules: 'The wheel spins. Hit STOP on your phone. Land on a skull and you’re done for.' },
  maths: { name: 'Pop Quiz', icon: '🧮', rules: 'Quick sums, as many as you can. Get fewer than the target right and it’s curtains.' },
  lights: { name: 'Follow the Bulbs', icon: '💡', rules: 'Watch the bulbs flash, then tap them back in the same order. One slip and you’re lights out.' },
  jury: { name: 'Trial by Peers', icon: '⚖️', rules: 'Everyone else votes on who doesn’t leave the room. Most votes loses. Start begging.' },
  cups: { name: 'Pick Your Poison', icon: '🍷', rules: 'The survivors spike some of the cups. Then each of you drinks one. Choose wisely.' },
  cards: { name: 'High-Low Hex', icon: '🃏', rules: 'Will the next card be higher or lower? Guess right at least twice out of three to live.' },
};

export const BOT_NAMES = ['Mortimer', 'Ophelia', 'Edgar', 'Lenore', 'Boris', 'Winifred', 'Igor', 'Morticia', 'Vincent'];
/** Avatar colours (plush toys): used for ghosts' tint and accents. */
export const AV_COLORS = ['#c9583a', '#7aa35a', '#d9a441', '#5b8fb0', '#9a6fb0', '#c76f8e', '#5aa79b', '#b8b0a2'];
export const AV_NAMES = ['Teddy', 'Bun', 'Kitty', 'Croaker', 'Hoot', 'Monk', 'Squid', 'Bones'];

/** Wheel rotation (in turns, clockwise) at server time `t`. */
export function wheelAngle(t0: number, speed: number, t: number): number {
  return ((((t - t0) / 1000) * speed) % 1 + 1) % 1;
}
/** Which slice is under the pointer (at the top) for a wheel turned `angle` turns clockwise. */
export function sliceAt(angle: number, n: number): number {
  return Math.floor(((((1 - angle) % 1) + 1) % 1) * n) % n;
}
