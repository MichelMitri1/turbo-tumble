/** Messages between the Crumple Zone client and server. Imported by both. */
import type { RaceEvent } from '../race/rules';

export const CRUMPLE_ROOM = 'crumple_room';
/** Bump when messages, car specs or maps change in a way that would make client and server disagree. */
export const CZ_PROTOCOL = 2;
export const CZ_MAX_PLAYERS = 8;
/** Snapshots per second, and the gap in ticks between two of them. */
export const SNAP_EVERY = 2;

export interface LobbyPlayer {
  /** Session id for people, 'ai…' for AI drivers. */
  key: string;
  /** Number used in the race (1 … 8). */
  id: number;
  name: string;
  car: string;
  paint: string;
  ready: boolean;
  host: boolean;
  connected: boolean;
  loaded: boolean;
  ai: boolean;
}

export interface LobbySettings {
  circuit: string;
  laps: number;
  /** AI drivers added to the grid, and how quick they are (0 – 2). */
  ai: number;
  level: number;
  /** Being put back on the road also repairs the car. */
  repairs: boolean;
}

export type RoomPhase = 'lobby' | 'loading' | 'racing' | 'results';

export interface ResultRow {
  id: number;
  name: string;
  car: string;
  paint: string;
  place: number;
  finish: number | null;
  best: number | null;
  gap: number;
  dnf: boolean;
  ai: boolean;
}

export interface LobbyState {
  code: string;
  phase: RoomPhase;
  players: LobbyPlayer[];
  settings: LobbySettings;
  results: ResultRow[] | null;
}

export interface BeginMsg {
  /** Counts the room's races. */
  no: number;
  /** The host started the running race over. */
  restart: boolean;
  circuit: string;
  laps: number;
  you: number;
  grid: { id: number; name: string; car: string; paint: string; ai: boolean }[];
}

/** Per racer, a few times a second: what the HUD needs to know. */
export interface RaceStateMsg {
  tick: number;
  time: number;
  phase: string;
  /** [id, place, lap, progress, lapStart, best (−1 none), finish (−1 none), flags, recoveries] flags: 1 started, 2 dnf, 4 stuck, 8 held, 16 left, 32 wrong way. */
  r: number[][];
}

export interface EventsMsg {
  ev: RaceEvent[];
}

export const SKILLS = [0.86, 0.94, 1] as const;
export const LEVELS = ['Easy', 'Medium', 'Hard'] as const;

/** Message names. Snapshots, inputs and pings take the fast lane; the rest must arrive. */
export const Cz = {
  Lobby: 'cz:lobby',
  /** Own car, paint, name, ready. */
  Set: 'cz:set',
  /** Host: circuit, laps, AI, repairs. */
  Race: 'cz:race',
  /** Host: start the race; { restart: true } starts the running one over. */
  Start: 'cz:start',
  Back: 'cz:back',
  Begin: 'cz:begin',
  Loaded: 'cz:loaded',
  Input: 'cz:in',
  Snap: 'cz:snap',
  Shape: 'cz:shape',
  State: 'cz:state',
  Events: 'cz:events',
  Recover: 'cz:recover',
  /** Out of the race, but staying in the room. */
  GiveUp: 'cz:giveup',
  Ping: 'cz:ping',
  Error: 'cz:error',
} as const;

export interface JoinOptions {
  version: number;
  name: string;
  car: string;
  paint: string;
  settings?: Partial<LobbySettings>;
}
export interface InputMsg {
  t: number;
  a: number;
  c: number[];
}
export const MAX_LAPS = 10;
