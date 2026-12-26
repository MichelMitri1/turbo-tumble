/**
 * Motion Sickness: a town-hall debate party game. Everyone writes a goofy opinion (a "motion"); two
 * players at a time argue it out loud, one FOR and one AGAINST, while everybody else runs their
 * townsperson across the hall floor to the side they back. Halfway through, the floor amends the
 * motion by swapping one word, and the debaters must defend the new version. Points for every voter
 * on your side when the gavel falls, for swinging voters during your speech, and for heckles a
 * debater uses as ammo. Host: Mayor Honkworth, a goose in a top hat with a gavel.
 */
export const MS_ROOM = 'motion';
export const MS_VERSION = 1;
export const MS_MAX_PLAYERS = 8;
export const MS_MIN_PLAYERS = 3;
export const MS_MAX_BOTS = 7;
export const MS_MAX_NAME = 14;
export const MS_MAX_MOTION = 70;
export const MS_MAX_LINE = 110;
/** A bot's speech. */
export const MS_MAX_SPEECH = 320;
export const MS_MAX_COMMENT = 48;
export const MS_MAX_WORD = 16;
/** Heckles per spectator per debate. */
export const MS_COMMENTS_EACH = 4;
/** |lean| below this is "undecided" (standing on the centre line). */
export const UNDECIDED = 0.15;

/** Points (× the round multiplier). */
export const PTS = { vote: 100, win: 300, swing: 50, ammo: 50, amend: 100 } as const;

export const MsMsg = {
  Hello: 'ms:hello',
  State: 'ms:state',
  You: 'ms:you',
  /** server → clients, ~8 Hz: { [playerId]: lean −1 (FOR) … +1 (AGAINST) } */
  Leans: 'ms:leans',
  /** server → screens: lines the bots will speak in this debate (to pre-render voices). */
  Lines: 'ms:lines',
  Ping: 'ms:ping',
  Pong: 'ms:pong',
  Config: 'ms:config', // VIP / screen
  Start: 'ms:start', // VIP / screen
  Motion: 'ms:motion', // { text } write your motion
  Lean: 'ms:lean', // { x } spectator moves across the floor
  Comment: 'ms:comment', // { t } spectator heckle → word bubble
  Use: 'ms:use', // { id } debater fires a heckle back as ammo
  Say: 'ms:say', // { t } debater types a line (shown + read aloud by the screen)
  Done: 'ms:done', // debater yields the floor early
  Amend: 'ms:amend', // { i, w } replace word i of the motion with w
  React: 'ms:react', // { k } broadcast back as { p, k }
  Skip: 'ms:skip', // VIP / screen
  Again: 'ms:again', // VIP / screen
  Claim: 'ms:claim', // { id } joined mid-show: take an empty seat
  Error: 'ms:err',
} as const;

export const REACTIONS = ['👏', '🍅', '🤔', '😂'] as const;

export interface MsJoin { version: number; role: 'screen' | 'player'; name?: string; avatar?: number; pid?: string }

export type MsPhase = 'lobby' | 'intro' | 'roundIntro' | 'write' | 'debate' | 'scores' | 'podium';
/** A debate, step by step. */
export type Step = 'matchup' | 'pro' | 'con' | 'amend' | 'switch' | 'proR' | 'conR' | 'vote' | 'verdict';
export const STEP_NAMES: Record<Step, string> = {
  matchup: 'The motion', pro: 'Opening · For', con: 'Opening · Against', amend: 'Amendments', switch: 'The switch',
  proR: 'Rebuttal · For', conR: 'Rebuttal · Against', vote: 'The gavel', verdict: 'The verdict',
};
export const SPEECH_STEPS: Step[] = ['pro', 'con', 'proR', 'conR'];
export const speaker = (st: Step): 'pro' | 'con' | null => (st === 'pro' || st === 'proR' ? 'pro' : st === 'con' || st === 'conR' ? 'con' : null);

export interface MsPlayer {
  id: string;
  name: string;
  avatar: number;
  score: number;
  connected: boolean;
  bot: boolean;
  vip: boolean;
  /** Done with whatever this phase asks of them. */
  done: boolean;
}

/** `used`: the debater who fired it back as ammo. */
export interface MsComment { id: string; p: string; t: string; used?: string }

export interface MsResult {
  pro: number;
  con: number;
  undecided: number;
  /** Debater id, or '' for a tie. */
  winner: string;
  /** Points this debate, by player. */
  points: Record<string, number>;
  /** Voters each debater swung during their speeches. */
  swing: Record<string, number>;
  /** Who stood where at the gavel. */
  votes: Record<string, 'pro' | 'con' | 'none'>;
}

export interface MsDebate {
  idx: number;
  total: number;
  /** The motion as it stands (amended after the switch). */
  motion: string;
  /** Who wrote it. */
  by: string;
  /** Before the switch, once switched. */
  original?: string;
  /** The amendment: word index replaced, the new word, who proposed it. */
  amended?: { i: number; w: string; old: string; by: string };
  pro: string;
  con: string;
  step: Step;
  /** The current line on screen: a bot's speech, or a line a debater typed. */
  line?: { who: string; t: string; n: number };
  comments: MsComment[];
  result?: MsResult;
}

export interface MsState {
  code: string;
  phase: MsPhase;
  deadline: number;
  now: number;
  players: MsPlayer[];
  config: { bots: number; length: 'short' | 'long' };
  hasScreen: boolean;
  lan: boolean;
  round: number;
  rounds: number;
  final: boolean;
  mult: number;
  debate?: MsDebate;
  winner?: string;
}

/** Private to one phone. */
export interface MsYou {
  me?: string;
  pending?: boolean;
  /** My motion this round, once written. */
  wrote?: string;
  /** My side in the current debate, if I'm debating. */
  side?: 'pro' | 'con';
  /** Spectator: my lean. */
  lean?: number;
  /** Heckles left this debate. */
  left: number;
  /** Proposed an amendment this debate. */
  amended?: boolean;
}

export const BOT_NAMES = ['Mabel', 'Clem', 'Dot', 'Earl', 'Hattie', 'Rufus', 'Opal', 'Vern', 'Pearl'];
export const AV_COLORS = ['#e86a4f', '#4f9de8', '#f2b84b', '#7bc47f', '#b48ae0', '#ef8fb0', '#5cc6c0', '#c98b5a'];
export const AV_NAMES = ['Beret', 'Ball cap', 'Top bun', 'Mohawk', 'Bowler', 'Bobble hat', 'Curls', 'Headband'];
/** Kokoro voices for the townsfolk (bots' speeches, typed lines), by avatar. */
export const TOWN_VOICES = ['am_adam', 'af_bella', 'am_liam', 'bf_emma', 'am_echo', 'af_nicole', 'bm_daniel', 'af_sarah'];

export const words = (t: string): string[] => t.split(/\s+/).filter(Boolean);
/** Swap word i, keeping the punctuation around it. */
export function swapWord(t: string, i: number, w: string): string {
  const ws = words(t);
  const old = ws[i];
  if (old === undefined) return t;
  const m = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u.exec(old)!;
  ws[i] = `${m[1]}${w}${m[3]}`;
  return ws.join(' ');
}
export const bare = (w: string) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
