/**
 * Bar Fight: a rap-battle party game on a city rooftop at midnight. Eight appliance robots (the
 * Beatbots) rap whatever their players write, in robot voices over a live beat, while DJ Static, a
 * crusty old CRT television, runs the decks. Same structure as the classic phone rap battle: three
 * rounds, everyone paired head to head, two verses each (fill in the end of a line, then write a
 * line that rhymes with it), cheering with Fire / Boo, then the room votes.
 */
export const BF_ROOM = 'barfight';
export const BF_VERSION = 1;
export const BF_MAX_PLAYERS = 8;
export const BF_MIN_PLAYERS = 3;
export const BF_MAX_BOTS = 7;
export const BF_MAX_WORD = 30;
export const BF_MAX_LINE = 72;
export const BF_ROUNDS = 3;
export const BF_VERSES = 2;

/** Points the battle is worth, split by the share of the vote (round 1..3). */
export const BF_POT = [0, 100_000, 300_000, 450_000];
/** Cheer bonus (any rap with at least one Fire) and the winner bonus, the same size (round 1..3). */
export const BF_BONUS = [0, 10_000, 25_000, 30_000];

/** The beat. Every line of a rap gets two bars. */
export const BF_BPM = 96;
export const BF_BAR_MS = (4 * 60_000) / BF_BPM;
export const BF_BARS_PER_LINE = 2;
/** Bars of beat before the first line, and after the last. */
export const BF_LEAD_BARS = 1;
export const BF_TAIL_BARS = 1;
export const BF_LINES = BF_VERSES * 2;
export const rapMs = () => (BF_LEAD_BARS + BF_LINES * BF_BARS_PER_LINE + BF_TAIL_BARS) * BF_BAR_MS;
/** When line `i` of a rap starts, ms after the rap's t0. */
export const lineAt = (i: number) => (BF_LEAD_BARS + i * BF_BARS_PER_LINE) * BF_BAR_MS;

/** Reaction buttons on the phone while waiting or watching. */
export const REACTIONS = [
  { k: 'fire', icon: '🔥', label: 'Fire' },
  { k: 'boom', icon: '💥', label: 'Boom' },
  { k: 'horn', icon: '📯', label: 'Air horn' },
  { k: 'works', icon: '🎆', label: 'Fireworks' },
  { k: 'siren', icon: '🚨', label: 'Siren' },
  { k: 'birds', icon: '🐦', label: 'Pigeons' },
  { k: 'news', icon: '📰', label: 'Headline' },
] as const;
export type ReactionKey = (typeof REACTIONS)[number]['k'];

export const BfMsg = {
  Hello: 'bf:hello',
  State: 'bf:state',
  You: 'bf:you',
  Ping: 'bf:ping',
  Pong: 'bf:pong',
  Config: 'bf:config', // VIP / screen
  Start: 'bf:start', // VIP / screen
  Write: 'bf:write', // { verse, word, line }
  Cheer: 'bf:cheer', // { up: boolean } during a rap
  React: 'bf:react', // { k } any time: an effect on the big screen
  Fx: 'bf:fx', // server → all: { k, name? }
  Vote: 'bf:vote', // { side: 0 | 1 }
  Skip: 'bf:skip', // VIP / screen
  Again: 'bf:again', // VIP / screen
  Error: 'bf:err',
} as const;

export interface BfJoin { version: number; role: 'screen' | 'player' | 'audience'; name?: string; avatar?: number }

export type BfPhase = 'lobby' | 'intro' | 'roundIntro' | 'write' | 'battleIntro' | 'rap' | 'vote' | 'result' | 'scores' | 'podium';

export interface BfPlayer {
  id: string;
  name: string;
  avatar: number;
  score: number;
  connected: boolean;
  bot: boolean;
  /** The house MC who fills an odd-sized lineup: battles, never scores or votes. */
  house?: boolean;
  vip: boolean;
  done: boolean;
  /** Verses written this round. */
  wrote: number;
}

export interface BfVerse { a: string; word: string; b: string; house?: boolean }
export interface BfRap { by: string; verses: BfVerse[] }

export interface BfBattle {
  /** [left, right]: left raps first. */
  raps: [BfRap, BfRap];
}

export interface BfShow {
  round: number;
  no: number;
  total: number;
  battle: BfBattle;
  /** During 'rap': whose turn (0 = left), and the server time the beat starts. */
  turn: number;
  t0: number;
  fire: [number, number];
  boo: [number, number];
  result?: {
    votes: [number, number];
    /** Who voted for each side (player ids); the audience counts as one more vote. */
    voters: [string[], string[]];
    audience?: { left: number; right: number; side: number };
    winner: number;
    tiebreak?: 'cheers' | 'coin';
    points: [number, number];
    cheerBonus: [number, number];
    winBonus: [number, number];
  };
}

export interface BfState {
  code: string;
  phase: BfPhase;
  deadline: number;
  now: number;
  players: BfPlayer[];
  audience: number;
  config: { bots: number; family: boolean; extended: boolean };
  hasScreen: boolean;
  lan: boolean;
  round: number;
  /** This round's matchups (player ids), in battle order. */
  pairs: Array<[string, string]>;
  /** The names on the skyline tonight. */
  signs: string[];
  /** Every battle's raps for the round, once writing is over (so the screen can voice them ahead). */
  raps?: BfBattle[];
  show?: BfShow;
  winner?: string;
}

/** Private to one phone. */
export interface BfYou {
  opponent?: string;
  /** This round's two first lines, blank at the end, and what kind of word goes there. */
  verses: Array<{ a: string; kind: string; cat: string; done: boolean; word?: string; b?: string }>;
  voted?: number;
  audience?: boolean;
}

export const BOT_NAMES = ['Lil Voltage', 'DJ Dial-Up', 'Big Bandwidth', 'MC Modem', 'Kilowatt Kid', 'Young Firmware', 'Sir Circuit', 'Mega Hertz', 'Grand Wizard Wi-Fi'];
export const HOUSE_NAME = 'Glitch';

/** The eight Beatbots. */
export const BOTS = [
  { name: 'Boombox', color: '#ff4d6d', voice: 'am_fenrir' },
  { name: 'Jukebox', color: '#ffb703', voice: 'af_bella' },
  { name: 'Toaster', color: '#8ecae6', voice: 'am_puck' },
  { name: 'Vending', color: '#80ed99', voice: 'af_nicole' },
  { name: 'Arcade', color: '#c77dff', voice: 'bm_fable' },
  { name: 'Spin Cycle', color: '#48cae4', voice: 'af_kore' },
  { name: 'Microwave', color: '#ff8c42', voice: 'am_onyx' },
  { name: 'Frostbyte', color: '#e0e1dd', voice: 'bf_emma' },
] as const;
export const HOUSE_VOICE = 'am_echo';
export const HOUSE_AVATAR = 8;
