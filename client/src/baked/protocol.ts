/**
 * Half-Baked: an inventors' pitch party game at the 1962 Expo of Tomorrow. Everyone writes everyday
 * problems, solves somebody else's by sketching an invention on a napkin (name + tagline), pitches it
 * to the room slide by slide, then the room invests chips. Inventions that hit their funding goal pay
 * a bonus to the inventor and a dividend to everyone who backed them. Host: Mister Moolah, a
 * monocled piggy-bank tycoon.
 */
export const HB_ROOM = 'halfbaked';
export const HB_VERSION = 1;
export const HB_MAX_PLAYERS = 8;
export const HB_MIN_PLAYERS = 3;
export const HB_MAX_BOTS = 7;
export const HB_MAX_FILL = 48;
export const HB_MAX_NAME = 32;
export const HB_MAX_TAG = 72;
export const HB_MAX_LABEL = 22;

/** The napkin: drawings live in a W×H box. */
export const NAP_W = 1000;
export const NAP_H = 750;
export const INK = ['#1f2533', '#d8443a', '#2d6cd2', '#2f9a58', '#ffd21f'];
export const INK_NAMES = ['Ink', 'Red', 'Blue', 'Green', 'Highlighter'];
/** Highlighter is translucent and fat. */
export const HILITE = 4;
export const WIDTHS = [7, 14, 30];
export const MAX_STROKES = 260;
export const MAX_POINTS = 9000;
export const MAX_LABELS = 12;

export interface Stroke { c: number; w: number; p: number[] }
export interface Label { x: number; y: number; t: string; c: number }
export interface Drawing { s: Stroke[]; l: Label[] }

/** Chips per round (index = round − 1; the last entry is the finale), funding goal and inventor bonus. */
export const STAKES = {
  regular: [
    { chips: [500, 300, 100], goal: 1000, bonus: 500 },
    { chips: [1000, 600, 200], goal: 2000, bonus: 1000 },
  ],
  final: { chips: [1500, 900, 300], goal: 3000, bonus: 2000 },
} as const;

export const HbMsg = {
  Hello: 'hb:hello',
  State: 'hb:state',
  You: 'hb:you',
  Art: 'hb:art', // server → clients: { id, d } a sketch, sent when it's revealed
  Ping: 'hb:ping',
  Pong: 'hb:pong',
  Config: 'hb:config', // VIP / screen
  Start: 'hb:start', // VIP / screen
  Problem: 'hb:problem', // { slot, fill }
  Choose: 'hb:choose', // { problem } pick the problem to solve (or, in the finale, the one for everybody)
  Invent: 'hb:invent', // { d, name, tagline }
  Next: 'hb:next', // presenter: next slide
  HostPitch: 'hb:hostpitch', // presenter: let Mister Moolah pitch it
  React: 'hb:react', // { k } during a pitch; broadcast back as { p, k }
  Invest: 'hb:invest', // { chips: [inventionId per chip] }
  Skip: 'hb:skip', // VIP / screen
  Again: 'hb:again', // VIP / screen
  Claim: 'hb:claim', // { id } joined mid-show: take an empty seat
  Error: 'hb:err',
} as const;

export const REACTIONS = ['💡', '😂', '😬', '💸'] as const;

/** `pid`: a per-device id, so a phone gets its seat back even after the connection dies or under a new name. */
export interface HbJoin { version: number; role: 'screen' | 'player'; name?: string; avatar?: number; pid?: string }

export type HbPhase = 'lobby' | 'intro' | 'roundIntro' | 'problems' | 'choose' | 'finalPick' | 'draw' | 'pitch' | 'invest' | 'funding' | 'scores' | 'podium';

export interface HbPlayer {
  id: string;
  name: string;
  avatar: number;
  score: number;
  connected: boolean;
  bot: boolean;
  vip: boolean;
  /** Done with whatever this phase asks of them. */
  done: boolean;
  /** Problems written this round. */
  wrote: number;
}

export interface HbInvention {
  id: string;
  inventor: string;
  /** Revealed on its problem slide. */
  problem?: string;
  problemBy?: string;
  /** Revealed on its last slide. */
  name?: string;
  tagline?: string;
  /** The house finished it: the inventor ran out of time. */
  house?: boolean;
  /** Funding results. */
  raised?: number;
  funded?: boolean;
  backers?: Array<{ p: string; chip: number }>;
}

export type Slide = 0 | 1 | 2;
export const SLIDES = ['The problem', 'The invention', 'Introducing…'] as const;

export interface HbPitch {
  idx: number;
  total: number;
  inv: string;
  presenter: string;
  slide: Slide;
  /** Mister Moolah is pitching this one. */
  host: boolean;
}

export interface HbState {
  code: string;
  phase: HbPhase;
  deadline: number;
  now: number;
  players: HbPlayer[];
  config: { bots: number; length: 'short' | 'long'; hostPitches: boolean };
  hasScreen: boolean;
  lan: boolean;
  round: number;
  rounds: number;
  final: boolean;
  chips: number[];
  goal: number;
  bonus: number;
  /** Problems each player writes this round. */
  problemsEach: number;
  inventions: HbInvention[];
  pitch?: HbPitch;
  /** The finale: who picks the problem everyone solves, and the pick. */
  picker?: string;
  finalProblem?: string;
  winner?: string;
}

/** Private to one phone. */
export interface HbYou {
  /** My seat's player id. */
  me?: string;
  /** Joined mid-show without a seat: pick an empty one (a player who's away) with `hb:claim`. */
  pending?: boolean;
  prompts: Array<{ slot: number; tpl: string; text?: string }>;
  /** Problems I can choose from (or, as the finale's picker, everybody's). */
  offers: Array<{ id: string; text: string }>;
  /** The problem I'm solving. */
  solving?: string;
  /** I handed my invention in. */
  invented: boolean;
  /** My invention this round. */
  mine?: string;
  /** My chips, once placed: invention id per chip. */
  placed?: string[];
}

export const BOT_NAMES = ['Edna', 'Gus', 'Wendell', 'Marge', 'Otto', 'Hazel', 'Sprocket', 'Dottie', 'Fitz'];
export const AV_COLORS = ['#f08a5d', '#4fb3a9', '#f2c14e', '#9a7ad8', '#e26d8a', '#5b9ae0', '#8cc05a', '#d49a6a'];
export const AV_GEAR = ['Goggles', 'Propeller', 'Hard hat', 'Headlamp', 'Wild hair', 'Pencil', 'Foil hat', 'Visor'];

export const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
