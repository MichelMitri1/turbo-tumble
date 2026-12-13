/**
 * Punchline Press: a write-the-funniest-answer party game. A big screen (the "press", optional)
 * shows the show; everyone plays on their phone (/punchline-press/play/). The server runs the whole
 * game: who answers what, the timers, the votes, the scores, the bots.
 */
export const PP_ROOM = 'punchline-press';
export const PP_VERSION = 1;
export const PP_MAX_PLAYERS = 8;
export const PP_MIN_PLAYERS = 3;
export const PP_MAX_ANSWER = 80;
export const PP_MAX_BOTS = 6;

export const PpMsg = {
  Hello: 'pp:hello', // client → server: send me the state
  State: 'pp:state', // server → all: PpState
  You: 'pp:you', // server → one phone: PpYou (its private prompts)
  Config: 'pp:config', // VIP → server: Partial<PpConfig>
  Start: 'pp:start', // VIP / screen → server
  Answer: 'pp:answer', // phone → server: { pid, text }
  Vote: 'pp:vote', // phone → server: { pick: 'a' | 'b' }
  Rank: 'pp:rank', // phone → server: { picks: [gold, silver, bronze] answer keys }
  Again: 'pp:again', // VIP / screen → server: back to the lobby, same players
  Skip: 'pp:skip', // VIP / screen → server: end the current timer now
  Error: 'pp:err', // server → one: { msg }
} as const;

export interface PpJoin {
  version: number;
  role: 'screen' | 'player';
  name?: string;
  avatar?: number;
}

export interface PpConfig {
  bots: number;
  /** Bots write with Claude when the server has a key (else from their notebook of stock lines). */
  smartBots: boolean;
  /** Seconds to write in rounds 1–2. */
  writeTime: number;
}

export type PpPhase =
  | 'lobby'
  | 'intro' // round title card
  | 'write' // everyone answers their two prompts
  | 'vote' // one head-to-head on screen, the room votes
  | 'reveal' // that head-to-head's votes and points
  | 'scores' // standings after a round
  | 'final-write' // round 3: one prompt for everyone
  | 'final-vote' // everyone hands out gold / silver / bronze stamps
  | 'final-reveal'
  | 'podium';

export interface PpPlayer {
  id: string;
  name: string;
  avatar: number;
  score: number;
  connected: boolean;
  bot: boolean;
  vip: boolean;
  /** Write phases: finished all their prompts. Vote phases: has voted. */
  done: boolean;
}

export interface PpMatchup {
  idx: number;
  total: number;
  prompt: string;
  a: { id: string; text: string };
  b: { id: string; text: string };
  /** Who can vote on it (everyone but the two writers). */
  voters: string[];
  /** Filled in at reveal. */
  result?: {
    votesA: string[];
    votesB: string[];
    pointsA: number;
    pointsB: number;
    /** 'a' / 'b' won, 'tie', or how it ended without a vote. */
    outcome: 'a' | 'b' | 'tie';
    special?: 'shutout' | 'forfeit' | 'copycats' | 'blank';
  };
}

export interface PpFinalAnswer {
  key: string;
  text: string;
  /** Hidden until the reveal. */
  id?: string;
}

export interface PpFinal {
  prompt: string;
  answers: PpFinalAnswer[];
  results?: Array<{ id: string; gold: number; silver: number; bronze: number; points: number }>;
}

export interface PpState {
  code: string;
  phase: PpPhase;
  round: number;
  /** Server clock (ms) when the current phase ends; 0 = no timer. */
  deadline: number;
  /** Server clock now (for the clients' clock offset). */
  now: number;
  players: PpPlayer[];
  config: PpConfig;
  smartAvailable: boolean;
  hasScreen: boolean;
  lan: boolean;
  matchup?: PpMatchup;
  final?: PpFinal;
  /** Round score gains for the scores screen: id → points won this round. */
  gains?: Record<string, number>;
}

export interface PpYou {
  prompts: Array<{ pid: number; text: string; answered: boolean }>;
  /** Final vote: which answer is this player's own (they can't stamp it). */
  ownKey?: string;
  /** Vote phases: this player has voted / stamped. */
  voted?: boolean;
}

export const ROUND_NAMES = ['', 'Round One', 'Round Two', 'The Front Page'];
/** Points a head-to-head is worth, split by vote share (round 2 doubles). */
export const MATCH_POINTS = 1000;
export const SHUTOUT_BONUS = 250;
export const WIN_BONUS = 100;
/** Final round: points per stamp. */
export const STAMP_POINTS = [600, 400, 200] as const;
export const STAMP_NAMES = ['Gold', 'Silver', 'Bronze'] as const;

/** Player clay colours (avatar colour + face): 8 of them, one per seat. */
export const INKS = ['#ff7bbd', '#ffc531', '#38d37f', '#ff8a3d', '#9b7bff', '#4fb8ff', '#ff5b3a', '#c6ee3c'];
export const FACES = ['grin', 'smug', 'shock', 'wink', 'teeth', 'sleepy', 'tongue', 'monocle'] as const;
