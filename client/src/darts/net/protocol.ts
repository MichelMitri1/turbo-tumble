import type { BotLevel } from '../sim/bot';
import type { Mode } from '../sim/rules';
import type { VenueId } from '../render/venue';

/** Darts online protocol (browser ↔ server). */
export const DT_ROOM = 'darts';
export const DT_VERSION = 1;
export const DT_MAX = 4;

export const DtMsg = {
  Config: 'dt:cfg', // host → server: Partial<DtConfig>
  Start: 'dt:start', // host → server
  Throw: 'dt:throw', // client → server: DtThrow (your dart, where it landed)
  Hello: 'dt:hello', // client → server: answered with the lobby (+ Begin if playing)
  Lobby: 'dt:lobby',
  Begin: 'dt:begin',
  Dart: 'dt:dart', // server → all: DtDart
  Error: 'dt:err',
} as const;

export interface DtConfig {
  mode: Mode;
  start: 301 | 501 | 701;
  doubleIn: boolean;
  legs: number;
  sets: number;
  venue: VenueId;
  /** Bots filling seats (0 – 3) and how good they are. */
  bots: number;
  level: BotLevel;
}

export interface DtLobbyPlayer {
  id: string;
  name: string;
  dart: string;
  connected: boolean;
}

export interface DtLobby {
  code: string;
  phase: 'lobby' | 'playing' | 'over';
  hostId: string;
  config: DtConfig;
  players: DtLobbyPlayer[];
  lan: boolean;
}

export interface DtSeat {
  id: string;
  name: string;
  bot: boolean;
  level?: BotLevel;
  dart: string;
}

export interface DtBegin {
  config: DtConfig;
  seats: DtSeat[];
  lan: boolean;
}

/** A dart's flight, for everyone to watch: release point, velocity, flight time. */
export interface DtFlight {
  p0: [number, number, number];
  v: [number, number, number];
  t: number;
}

export interface DtThrow {
  x: number;
  y: number;
  bounced: boolean;
  flight: DtFlight;
}

export interface DtDart extends DtThrow {
  /** Seat that threw it, and the dart's index in the match (to apply in order). */
  seat: number;
  n: number;
}

export interface DtJoin {
  version: number;
  name: string;
  dart: string;
  visibility?: 'private' | 'public';
}
