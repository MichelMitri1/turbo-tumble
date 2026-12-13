/**
 * Out of Context — wire protocol (shared by the big screen, the phones and server/src/rooms/OocRoom.ts).
 * State goes out as plain JSON on every change; each phone also gets its own private `You`.
 */
export const OC_ROOM = 'out-of-context';
export const OC_VERSION = 1;
export const OC_MAX_PLAYERS = 8;
export const OC_MIN_PLAYERS = 3;
export const OC_MAX_BOTS = 6;
export const OC_MAX_ANSWER = 70;
export const OC_MAX_SLOT = 48;
export const OC_MAX_FACE = 24_000; // data-URL length of a selfie

export const OcMsg = {
  Hello: 'oc:hello',
  State: 'oc:state',
  You: 'oc:you',
  Faces: 'oc:faces',
  Face: 'oc:face',
  Config: 'oc:config',
  Start: 'oc:start',
  Answer: 'oc:answer',
  Twist: 'oc:twist',
  Vote: 'oc:vote',
  Likes: 'oc:likes',
  Again: 'oc:again',
  Skip: 'oc:skip',
  Error: 'oc:err',
} as const;

export interface OcJoin {
  version: number;
  role: 'screen' | 'player';
  name?: string;
  avatar?: number;
}

export interface OcConfig {
  bots: number;
  smartBots: boolean;
  /** Seconds to answer; twisting gets a little longer. */
  writeTime: number;
}

export type OcPhase =
  | 'lobby' | 'intro' | 'answer' | 'twist' | 'show' | 'vote' | 'results' | 'scores'
  | 'final-write' | 'final-vote' | 'final-results' | 'podium';

export interface OcPlayer {
  id: string;
  name: string;
  avatar: number;
  score: number;
  connected: boolean;
  bot: boolean;
  vip: boolean;
  /** Finished the current task. */
  done: boolean;
  hasFace: boolean;
}

/** A twisted post: someone's honest answer, put somewhere it doesn't belong. */
export interface OcPost {
  key: string;
  tpl: string;
  /** What the twister wrote into the template's blank. */
  slot: string;
  /** The author's honest answer. */
  answer: string;
  /** The author (shown on the post: it looks like THEY said it). */
  author: string;
  photo?: string;
  /** Filled in by the game when someone ran out of time. */
  autoAnswer?: boolean;
  autoSlot?: boolean;
  // Revealed in results:
  twister?: string;
  question?: string;
  votes?: string[];
  points?: number;
  trending?: boolean;
}

export interface OcComment {
  key: string;
  text: string;
  /** Revealed in final results. */
  id?: string;
  likes?: string[];
  points?: number;
  top?: boolean;
}

export interface OcFinal {
  photo: string;
  /** The viral post everyone comments on. */
  caption: string;
  poster: string;
  comments: OcComment[];
}

export interface OcState {
  code: string;
  phase: OcPhase;
  round: number;
  /** Step within show / results (-1 = the lead-in). */
  idx: number;
  deadline: number;
  now: number;
  players: OcPlayer[];
  config: OcConfig;
  smartAvailable: boolean;
  hasScreen: boolean;
  lan: boolean;
  posts?: OcPost[];
  /** results: post keys in reveal order (fewest votes first). */
  order?: string[];
  final?: OcFinal;
  gains?: Record<string, number>;
}

/** A phone's private view. */
export interface OcYou {
  question?: { text: string; done: boolean };
  twist?: { answer: string; author: string; tpl: string; photos?: string[]; done: boolean };
  ownKey?: string;
  voted?: boolean;
  done?: boolean;
}

export const ROUND_NAMES = ['', 'Round One', 'Round Two', 'Picture This', 'Trending'];
export const FINAL_ROUND = 4;
/** Points per vote for the twister (×round). */
export const VOTE_POINTS = 500;
/** Extra for the round's most-voted post (×round). */
export const TRENDING_BONUS = 500;
export const LIKE_POINTS = 400;
export const TOP_COMMENT_BONUS = 1000;
export const LIKES_EACH = 3;

/** Player colours (avatar backgrounds, chat bubbles). */
export const HUES = ['#ff2e88', '#2ee6ff', '#c8ff2e', '#ffb020', '#9b6bff', '#ff6b3d', '#2effa8', '#ff5ad1'];
export const handle = (name: string) => '@' + name.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 14);
