/**
 * Live Fire: an AR shooter played in a real room. Every phone is a gun: its camera is the sight,
 * its gyro aims the AR layer, and an on-device person detector decides who you hit. Players are
 * told apart by the colours they wear (a signature scanned when they join). Shared by the
 * phones, the big screen and the server room.
 */
export const LF_ROOM = 'livefire';
export const LF_VERSION = 1;
export const LF_MAX_PLAYERS = 12;
export const LF_MAX_BOTS = 8;

export type LfMode = 'tdm' | 'ffa' | 'gun';
export const MODES: Record<LfMode, { name: string; short: string; desc: string; limits: number[]; teams: boolean }> = {
  tdm: { name: 'Team Deathmatch', short: 'TDM', desc: 'Two squads. Every kill scores for your team.', limits: [15, 25, 40], teams: true },
  ffa: { name: 'Free-for-All', short: 'FFA', desc: 'Everyone for themselves. First to the kill limit wins.', limits: [10, 15, 25], teams: false },
  gun: { name: 'Gun Game', short: 'GUN', desc: 'A new gun every kill. First through the whole ladder wins.', limits: [12], teams: false },
};
export const TIME_LIMITS = [5, 10, 15];
export const RESPAWN_TIMES = [5, 8, 12];

export const TEAMS = [
  { name: 'Raiders', color: '#ff6a2b', dark: '#7a2a0c' },
  { name: 'Ghosts', color: '#39b8ff', dark: '#0d4466' },
] as const;

/** Health and regeneration (CoD-style: wait, then it all comes back quickly). */
export const HP = 100;
export const REGEN_DELAY = 5000;
export const REGEN_PER_S = 55;
/** The phone is held about this high: where the AR floor sits. */
export const EYE = 1.45;

/** Equipment per life. */
export const LETHAL = { frag: 2, flash: 1 } as const;
export const NADE = {
  frag: { radius: 5, max: 135, fuse: 2800, steps: 3 },
  flash: { radius: 7, fuse: 1500, steps: 3, blind: 3500 },
  strike: { radius: 0, max: 250, fuse: 4500, steps: 6 },
} as const;
export type NadeKind = keyof typeof NADE;

export type Streak = 'uav' | 'strike' | 'emp' | 'nuke';
export const STREAKS: Record<Streak, { name: string; kills: number; desc: string }> = {
  uav: { name: 'UAV', kills: 3, desc: 'Every enemy phone pings out loud for 25 s. Listen for them.' },
  strike: { name: 'Precision Strike', kills: 5, desc: 'Lock onto an enemy. They have 4.5 s to run for it.' },
  emp: { name: 'EMP', kills: 7, desc: 'Enemy sights go to static for 15 s.' },
  nuke: { name: 'Zero Hour', kills: 20, desc: 'Ends the match. Your side wins.' },
};
export const STREAK_ORDER: Streak[] = ['uav', 'strike', 'emp', 'nuke'];
export const UAV_MS = 25_000;
export const EMP_MS = 15_000;

/** Gun Game ladder (Zero Hour weapon ids): a kill with the last one wins. */
export const GUN_LADDER = ['x9', 'magnum', 'striker', 'viper', 'carbine', 'm13', 'kr47', 'raptor', 'holger', 'r725', 'ebr', 'kar'];
export const LF_PRIMARIES = ['m13', 'kr47', 'grau', 'raptor', 'viper', 'striker', 'fennec', 'carbine', 'holger', 'r725', 'origin', 'ebr', 'kar', 'hdr'];
export const LF_SECONDARIES = ['x9', 'deagle', 'magnum', 'sawed'];

/** Colour signature: 16 hue bins (weighted by saturation) + 4 grey levels. */
export const SIG_BINS = 20;

export const BOT_NAMES = ['Viper', 'Havoc', 'Nomad', 'Rook', 'Talon', 'Ember', 'Static', 'Brick', 'Wraith', 'Kestrel'];

export const LfMsg = {
  Hello: 'lf:hello',
  State: 'lf:state',
  You: 'lf:you',
  Ping: 'lf:ping',
  Pong: 'lf:pong',
  Error: 'lf:err',
  Config: 'lf:config',
  Team: 'lf:team',
  Sig: 'lf:sig',
  Loadout: 'lf:loadout',
  Start: 'lf:start',
  Again: 'lf:again',
  Hit: 'lf:hit',
  BotShot: 'lf:botshot',
  Nade: 'lf:nade',
  Dodge: 'lf:dodge',
  Streak: 'lf:streak',
  Cam: 'lf:cam',
  Ev: 'lf:ev',
} as const;

export interface LfJoin {
  version: number;
  role: 'screen' | 'player';
  name?: string;
}

export type LfPhase = 'lobby' | 'countdown' | 'live' | 'end';

export interface LfPlayer {
  id: string;
  name: string;
  team: 0 | 1;
  bot?: boolean;
  host?: boolean;
  connected: boolean;
  /** Has scanned their colours. */
  ready: boolean;
  sig?: number[];
  swatch?: string[];
  kills: number;
  deaths: number;
  score: number;
  streak: number;
  alive: boolean;
  hp: number;
  respawnAt: number;
  weapon: string;
  /** Gun Game rung. */
  level: number;
  /** Bots: the player whose phone the bot is hunting. */
  target?: string;
}

export interface LfFeed {
  t: number;
  killer: string;
  victim: string;
  weapon: string;
  head?: boolean;
  how?: 'gun' | 'frag' | 'strike' | 'bot' | 'nuke';
}

export interface LfConfig {
  mode: LfMode;
  minutes: number;
  limit: number;
  bots: number;
  respawn: number;
}

export interface LfState {
  code: string;
  phase: LfPhase;
  now: number;
  deadline: number;
  config: LfConfig;
  players: LfPlayer[];
  scores: [number, number];
  feed: LfFeed[];
  /** Per team (FFA: per owner id) UAV / EMP running until. */
  uav: Record<string, number>;
  emp: Record<string, number>;
  hasScreen: boolean;
  winner?: string;
  winTeam?: number;
  /** Final stats. */
  mvp?: string;
}

export interface LfYou {
  id: string;
  streaks: Streak[];
  frag: number;
  flash: number;
  primary: string;
  secondary: string;
}

/** A hit the shooter's phone saw. The server does the damage maths. */
export interface LfHit {
  target: string;
  region: 'head' | 'body' | 'limb';
  dist: number;
  weapon: string;
  pellets?: number;
  shot: number;
}

export type LfEv =
  | { k: 'kill'; killer: string; victim: string; weapon: string; head?: boolean; how: LfFeed['how']; shot?: number }
  | { k: 'hitc'; target: string; dmg: number; head: boolean; kill: boolean; shot: number }
  | { k: 'hurt'; from: string; dmg: number; hp: number; head: boolean }
  | { k: 'friendly'; target: string }
  | { k: 'incoming'; id: number; kind: NadeKind; from: string; fuse: number; steps: number }
  | { k: 'blast'; id: number; kind: NadeKind; target: string; dmg: number; dodged: boolean }
  | { k: 'streak'; kind: Streak; owner: string; team: number; until: number }
  | { k: 'earned'; kind: Streak }
  | { k: 'cam'; victim: string; killer: string; jpg: string }
  | { k: 'respawn'; id: string }
  | { k: 'level'; id: string; level: number; weapon: string };

export const teamOf = (s: LfState, p: LfPlayer) => (MODES[s.config.mode].teams ? p.team : -1);
/** Is `b` an enemy of `a`? */
export const hostile = (s: LfState, a: LfPlayer, b: LfPlayer) => a.id !== b.id && (!MODES[s.config.mode].teams || a.team !== b.team);
/** The key a UAV / EMP is filed under for this player (team, or the player in FFA). */
export const sideKey = (s: LfState, p: LfPlayer) => (MODES[s.config.mode].teams ? `t${p.team}` : p.id);
