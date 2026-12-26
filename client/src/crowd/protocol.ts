/**
 * Tough Crowd: a stand-up comedy party game aboard the S.S. Tough Crowd, a 1920s paddle-wheel
 * showboat. Admiral Squawk, a parrot in a captain's hat, emcees. Everyone throws words into a pot,
 * builds jokes from setups and those words, then performs them head-to-head (out loud, or the
 * Admiral reads them). Round two: top someone else's joke. Finale: everyone's best bit.
 */
export const TC_ROOM = 'toughcrowd';
export const TC_VERSION = 1;
export const TC_MAX_PLAYERS = 8;
export const TC_MIN_PLAYERS = 3;
export const TC_MAX_BOTS = 7;
export const TC_MAX_WORD = 24;
export const TC_MAX_WORDS_EACH = 5;
export const TC_MAX_PUNCH = 100;

export const TcMsg = {
  Hello: 'tc:hello',
  State: 'tc:state',
  You: 'tc:you',
  Ping: 'tc:ping',
  Pong: 'tc:pong',
  Config: 'tc:config', // VIP / screen
  Start: 'tc:start', // VIP / screen
  Word: 'tc:word', // { w } add, or { remove: w }
  Done: 'tc:done', // finished adding words
  Write: 'tc:write', // { slot, tpl, word, punch }
  Pick: 'tc:pick', // { joke }
  Next: 'tc:next', // performer: advance the beat
  Read: 'tc:read', // performer: let the Admiral read my bit
  Top: 'tc:top', // { punch }
  Vote: 'tc:vote', // { entry }
  Skip: 'tc:skip', // VIP / screen
  Again: 'tc:again', // VIP / screen
  Claim: 'tc:claim', // { id } joined mid-show: take an empty seat
  Error: 'tc:err',
} as const;

/** `pid`: a per-device id, so a phone gets its seat back even after the connection dies or under a new name. */
export interface TcJoin { version: number; role: 'screen' | 'player'; name?: string; avatar?: number; pid?: string }

export type TcPhase = 'lobby' | 'intro' | 'words' | 'write' | 'roundIntro' | 'pick' | 'act' | 'vote' | 'result' | 'scores' | 'topWrite' | 'podium';

export interface TcPlayer {
  id: string;
  name: string;
  avatar: number;
  score: number;
  connected: boolean;
  bot: boolean;
  vip: boolean;
  /** Done with whatever this phase asks of them. */
  done: boolean;
  /** Writing progress (jokes written). */
  wrote: number;
}

/** A joke on stage. Text appears as it's performed. */
export interface TcEntry {
  performer: string;
  setup?: string;
  punch?: string;
  /** Round two: this entry tops the first one. */
  topper?: boolean;
  /** Written by the house because the author ran out of time. */
  house?: boolean;
  votes?: number;
  voters?: string[];
  points?: number;
}

export interface TcBeat { entry: number; kind: 'setup' | 'punch'; performer: string; host: boolean; text: string }

export interface TcShow {
  round: 1 | 2 | 3;
  boutNo: number;
  boutTotal: number;
  entries: TcEntry[];
  /** Round two: one shared setup, two punchlines. */
  shared: boolean;
  beat: number;
  /** Only the current and past beats carry text. */
  beats: TcBeat[];
  /** Result: which entries won, and whether the room was unanimous. */
  winners?: number[];
  ovation?: boolean;
}

export interface TcState {
  code: string;
  phase: TcPhase;
  deadline: number;
  now: number;
  players: TcPlayer[];
  config: { bots: number; length: 'short' | 'long'; hostReads: boolean };
  hasScreen: boolean;
  lan: boolean;
  round: number;
  category?: string;
  words: string[];
  jokesEach: number;
  show?: TcShow;
  winner?: string;
}

/** Private to one phone. */
export interface TcMyJoke { id: string; setup: string; punch: string; top: boolean; used: boolean; house?: boolean }
export interface TcYou {
  /** My seat's player id. */
  me?: string;
  /** Joined mid-show without a seat: pick an empty one (a player who's away) with `tc:claim`. */
  pending?: boolean;
  jokes: TcMyJoke[];
  /** Setup templates offered for each joke still to write (raw templates with {a}/{w}). */
  offers: Array<{ slot: number; tpls: string[] }>;
  myWords: string[];
  /** Round two: the joke to top. */
  top?: { setup: string; punch: string; author: string; done: boolean };
  /** Jokes this player may pick for the next performance. */
  pickable: string[];
  picked?: string;
}

export const BOT_NAMES = ['Chuckles', 'Dolores', 'Rimshot Ray', 'Velma', 'Big Lou', 'Mavis', 'Skipper', 'Gertie', 'Sal'];
export const AV_COLORS = ['#e8875b', '#6fb7a8', '#e2b84a', '#8d7ad8', '#d96b8a', '#6a9fd8', '#9bc25a', '#c99a6a'];
export const AV_HATS = ['Sailor', 'Top hat', 'Bowler', 'Beret', 'Captain', 'Boater', 'Beanie', 'Flower'];
