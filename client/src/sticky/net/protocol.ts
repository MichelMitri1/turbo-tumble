import type { BotLevel } from '../sim/bot';
import type { Mode } from '../sim/rules';
import type { SurfaceId } from '../sim/world';
import type { Outcome } from '../sim/physics';

/** Sticky Jack online protocol (browser ↔ server). */
export const SJ_ROOM = 'stickyjack';
export const SJ_VERSION = 1;
export const SJ_MAX = 4;

export const SjMsg = {
  Config: 'sj:cfg', // host → server: Partial<SjConfig>
  Start: 'sj:start', // host → server
  Throw: 'sj:throw', // client → server: SjThrow (your toss: release, velocity, tilt)
  Hello: 'sj:hello', // client → server: answered with the lobby (+ Begin if playing)
  Lobby: 'sj:lobby',
  Begin: 'sj:begin',
  Toss: 'sj:toss', // server → all: SjToss (a resolved toss, in order)
  Error: 'sj:err',
} as const;

export interface SjConfig {
  mode: Mode;
  /** classic: points to win; tictac: games to win. */
  goal: number;
  surface: SurfaceId;
  bots: number;
  level: BotLevel;
}

export interface SjLobbyPlayer {
  id: string;
  name: string;
  color: string;
  connected: boolean;
}

export interface SjLobby {
  code: string;
  phase: 'lobby' | 'playing' | 'over';
  hostId: string;
  config: SjConfig;
  players: SjLobbyPlayer[];
  lan: boolean;
}

export interface SjSeat {
  id: string;
  name: string;
  bot: boolean;
  level?: BotLevel;
  color: string;
}

export interface SjBegin {
  config: SjConfig;
  seats: SjSeat[];
  lan: boolean;
}

export interface SjThrow {
  p0: [number, number, number];
  v: [number, number, number];
  wobble: [number, number];
}

export interface SjToss {
  seat: number;
  /** The toss's number in the match (applied in order). */
  n: number;
  outcome: Outcome;
}

export interface SjJoin {
  version: number;
  name: string;
  color: string;
  visibility?: 'private' | 'public';
}
