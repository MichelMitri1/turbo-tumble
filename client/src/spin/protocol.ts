/**
 * Spinnacle: a trivia party game hosted by the Grand Gyro, a colossal, vain, all-knowing game-show
 * wheel who lives at the top of the sky. Each player asks the Gyro a question at the start; win the
 * game and he answers yours. Rounds of quick-fire trivia earn slices; slices go on the wheel; the
 * wheel spins; a growing pot pays whoever's slices it lands on. Reach 20,000 to spin the Winner Wheel.
 */
export const SP_ROOM = 'spinnacle';
export const SP_VERSION = 1;
export const SP_MAX_PLAYERS = 8;
export const SP_MIN_PLAYERS = 2;
export const SP_MAX_BOTS = 7;
export const SP_MAX_ASK = 90;
export const SP_MAX_GUESS = 40;
export const SP_WEDGES = 16;
export const SP_WIN_SCORE = 20_000;
export const SP_HAND_MAX = 6;
export const SP_START_SLICES = 2;
export const SP_FINAL_ROUND = 3;
export const SP_MAX_ROUNDS = 6;
export const SP_FREEZE_MS = 3000;
export const SP_RAINBOW_SLOTS = 12;
export const SP_RAINBOW_PRIZE = 1000;

export const SpMsg = {
  Hello: 'sp:hello',
  State: 'sp:state',
  You: 'sp:you',
  Ping: 'sp:ping',
  Pong: 'sp:pong',
  Config: 'sp:config', // VIP / screen
  Start: 'sp:start', // VIP / screen
  Ask: 'sp:ask', // { q }
  Answer: 'sp:answer', // depends on the question type, see SpAnswer
  Place: 'sp:place', // { wedge, delta } (+1 / −1), or { power: wedge }
  Ready: 'sp:ready', // done placing
  Spin: 'sp:spin', // { power: 0..1 }
  Vote: 'sp:vote', // { option } (crowd poll) or { player } (kingmaker)
  Power: 'sp:power', // { pick } (challenge choice) / { wedge } / { a, b } / { player }
  Skip: 'sp:skip', // VIP / screen
  Again: 'sp:again', // VIP / screen
  Error: 'sp:err',
} as const;

export interface SpJoin { version: number; role: 'screen' | 'player'; name?: string; avatar?: number }

export type SpPhase =
  | 'lobby' | 'ask' | 'intro' | 'roundIntro'
  | 'qIntro' | 'question' | 'reveal' | 'tally'
  | 'place' | 'spinWait' | 'spinning' | 'payout'
  | 'poll' | 'powerPick' | 'power' | 'powerResult'
  | 'winnerWait' | 'winnerSpin' | 'winnerResult'
  | 'oracle' | 'podium';

export type QType = 'pick' | 'number' | 'match' | 'thisthat' | 'list' | 'taste' | 'think';
export const Q_NAMES: Record<QType, string> = {
  pick: 'Pick ’Em',
  number: 'Ballpark',
  match: 'Matchmaker',
  thisthat: 'This or That',
  list: 'Fill the List',
  taste: 'Gyro’s Taste',
  think: 'Mind Reader',
};
export const Q_HOW: Record<QType, string> = {
  pick: 'Tap every answer that fits. +1 for each right one, −1 for each wrong one.',
  number: 'Punch in a number. The closer you get, the more you score.',
  match: 'Link each left item to its partner. A wrong link freezes you for 3 seconds.',
  thisthat: 'Is it this or that? Sort as many as you can. A wrong call freezes you for 3 seconds.',
  list: 'Type as many right answers as you can. Bonus point for answers nobody else found.',
  taste: 'Guess what the Gyro likes. Type as many as you can. Bonus for answers nobody else found.',
  think: 'The Gyro is thinking of one thing. Guess it. The fewer clues you need, the more you score.',
};

export type WedgeKind = 'open' | 'x2' | 'share' | 'crowd' | 'skull' | 'power';
export interface Wedge {
  kind: WedgeKind;
  /** Slices on this wedge, by player id. */
  slices: Record<string, number>;
  /** Power wedge: whose it is. */
  owner?: string;
}

/** A spin in progress: everyone animates the same curve from the server's clock. */
export interface SpSpin { from: number; to: number; t0: number; dur: number; wedge: number }

export interface SpPlayer {
  id: string;
  name: string;
  avatar: number;
  score: number;
  connected: boolean;
  bot: boolean;
  vip: boolean;
  done: boolean;
  /** Slices in hand this round (not yet placed). */
  hand: number;
  /** Slices earned this round (for the tally). */
  earned: number;
  /** Holds the Power Slice this round. */
  power: boolean;
  /** Trivia points on the current question (shown at reveal). */
  qpts: number;
  /** Winner Wheel attempts so far. */
  tries: number;
}

/** What the screen and phones may see of the current question. */
export interface SpQuestionView {
  type: QType;
  no: number; // 1..3 in the round
  prompt: string;
  /** pick: the 12 options. */
  options?: string[];
  /** match: left column, right column (shuffled). */
  left?: string[];
  right?: string[];
  /** thisthat: the two bins. */
  bins?: [string, string];
  /** think: clues revealed so far. */
  clues?: string[];
  /** number: the unit, shown after the input. */
  unit?: string;
  /** Live, public: wrong list answers (shown on the screen as they come in). */
  misses?: string[];
  /** Reveal only. */
  answer?: {
    correct?: number[]; // pick
    value?: number; // number
    pairs?: number[]; // match: left i → right pairs[i]
    items?: Array<{ text: string; bin: 0 | 1 }>; // thisthat
    list?: Array<{ text: string; by: string[] }>; // list/taste: every answer and who found it
    thing?: string; // think
    guesses?: Record<string, number | string>; // number guesses / think solves (clue count)
  };
}

export interface SpEvent {
  kind: 'paid' | 'empty' | 'x2' | 'share' | 'crowd' | 'skull' | 'power' | 'info';
  text: string;
  /** Points moved, by player id (negative = lost). */
  gains: Record<string, number>;
}

export interface SpPoll { question: string; options: string[]; votes: Record<string, number>; result?: number }

export type PowerKind = 'kingmaker' | 'hide' | 'swap' | 'steal' | 'duplicate' | 'rainbow';
export const POWER_NAMES: Record<PowerKind, string> = {
  kingmaker: 'Kingmaker',
  hide: 'Hide & Seek',
  swap: 'Point Swap',
  steal: 'Steal Points',
  duplicate: 'Duplicate',
  rainbow: 'Rainbow Wheel',
};
export const POWER_HOW: Record<PowerKind, string> = {
  kingmaker: 'Everyone else picks one player for the bonus. If they all agree, that player gets it. If not, the owner keeps it.',
  hide: 'The owner hides on a wedge. Everyone else guesses a wedge. Finders split the bonus; if nobody finds it, the owner keeps it.',
  swap: 'The owner picks two players. They swap scores.',
  steal: 'The owner picks a wedge. Everyone with slices there pays the owner.',
  duplicate: 'The owner picks a wedge. Its slices are copied onto both neighbours.',
  rainbow: 'A 12-slot mini wheel: 6 slots for the owner, 6 for the others. Spin as often as you can before time runs out. 1,000 a landing.',
};
export interface SpPower {
  owner: string;
  offers?: PowerKind[];
  kind?: PowerKind;
  bonus: number;
  /** kingmaker votes / hide guesses (wedge) / owner's picks. */
  votes?: Record<string, string | number>;
  hidden?: number; // revealed in powerResult only
  rainbow?: { slots: string[]; spin?: SpSpin; hits: Array<{ slot: number; who: string }> };
  result?: string;
}

export interface SpWinner { player: string; slots: Array<'win' | 'skull'>; spin?: SpSpin; won?: boolean }
export interface SpOracle { player: string; question: string; slots: string[]; spin?: SpSpin; answer?: string }

export interface SpState {
  code: string;
  phase: SpPhase;
  deadline: number;
  now: number;
  players: SpPlayer[];
  config: { bots: number; ownQuestions: boolean };
  hasScreen: boolean;
  lan: boolean;
  round: number;
  final: boolean;
  question?: SpQuestionView;
  wheel: Wedge[];
  /** Wheel rotation (degrees, clockwise) when not spinning. */
  angle: number;
  spin?: SpSpin;
  pot: number;
  basePot: number;
  meter: { done: number; total: number };
  spinner?: string;
  event?: SpEvent;
  poll?: SpPoll;
  power?: SpPower;
  winner?: SpWinner;
  oracle?: SpOracle;
  /** Everyone's questions (only at the end; during the game only "asked: yes/no"). */
  asked: Record<string, boolean>;
  questions?: Array<{ player: string; q: string; reply: string }>;
  champion?: string;
}

/** Private to one phone. */
export interface SpYou {
  /** pick: which options I've toggled; submitted? */
  picks?: number[];
  submitted?: boolean;
  /** number: my guess. */
  guess?: number;
  /** match: my locked pairs (left → right), frozen until. */
  linked?: Record<number, number>;
  frozen?: number;
  /** thisthat: the current item and how many I've done. */
  item?: string;
  itemNo?: number;
  itemTotal?: number;
  lastRight?: boolean;
  /** list/taste: my right answers, my wrong ones. */
  found?: string[];
  missed?: string[];
  /** think: solved at clue n, wrong guesses. */
  solved?: number;
  wrong?: string[];
  /** My question to the Gyro. */
  asked?: string;
}

export const BOT_NAMES = ['Orbit', 'Nova', 'Comet Carl', 'Stella', 'Rings', 'Luna', 'Quasar', 'Nebby', 'Halley'];
export const AV_COLORS = ['#ff6b5e', '#ffb340', '#ffe45c', '#5fd68a', '#4fc3f7', '#7c7cff', '#d36bff', '#ff7ec6'];
export const AV_NAMES = ['Ember', 'Marigold', 'Sunny', 'Fern', 'Sky', 'Iris', 'Plum', 'Rosie'];

export const WEDGE_DEG = 360 / SP_WEDGES;
const norm = (a: number) => ((a % 360) + 360) % 360;
/** Which wedge sits under the pointer (top) when the wheel is turned `angle` degrees clockwise. */
export const wedgeAt = (angle: number, n = SP_WEDGES) => Math.floor(norm(-angle) / (360 / n)) % n;
/** The angle that puts the middle of wedge `w` (plus an offset inside it, −0.5..0.5) under the pointer. */
export const angleFor = (w: number, off = 0, n = SP_WEDGES) => -((w + 0.5 + off) * (360 / n));
const easeOut = (x: number) => 1 - Math.pow(1 - x, 4);
/** The wheel's rotation at server time `now`. */
export function spinAngle(s: SpSpin, now: number): number {
  const x = Math.max(0, Math.min(1, (now - s.t0) / s.dur));
  return s.from + (s.to - s.from) * easeOut(x);
}
export const spinDone = (s: SpSpin, now: number) => now >= s.t0 + s.dur;

/** "Pizza, Pizzas!" → "pizza" — for matching typed answers. */
export function normAnswer(t: string): string {
  let s = t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(the|a|an) /, '');
  const w = s.split(' ').map((x) => (x.length > 3 && /[^s]s$/.test(x) ? x.slice(0, -1) : x.length > 4 && /ies$/.test(x) ? x.slice(0, -3) + 'y' : x));
  return w.join(' ');
}
function lev(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]!;
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j]!;
      d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length]!;
}
/** Does a typed guess match any spelling of an answer? Small typos are forgiven on longer words. */
export function matches(guess: string, spellings: string[]): boolean {
  const g = normAnswer(guess);
  if (!g) return false;
  return spellings.some((s) => {
    const a = normAnswer(s);
    if (a === g) return true;
    const tol = a.length >= 9 ? 2 : a.length >= 5 ? 1 : 0;
    return tol > 0 && lev(a, g) <= tol;
  });
}
