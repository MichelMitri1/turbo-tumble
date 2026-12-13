/**
 * Racket: a rhythm party game. Your phone is your instrument; the big screen is the stage.
 * Pick a song, everyone picks a part and an instrument, tap along to sync, play, then hear the
 * band's playback. Drop in or out between songs; the VIP ends the show.
 */
import type { Judge, Lanes, PartId } from './music';

export const RK_ROOM = 'racket';
export const RK_VERSION = 1;
export const RK_MAX_PLAYERS = 8;
export const RK_MIN_PLAYERS = 1;
export const RK_MAX_BOTS = 5;

export const RkMsg = {
  Hello: 'rk:hello',
  State: 'rk:state',
  Live: 'rk:live', // server → all, during a song: everyone's running score
  Ping: 'rk:ping', // client → server { c }
  Pong: 'rk:pong', // server → client { c, s }
  Config: 'rk:config', // VIP / screen: Partial<RkConfig>
  Start: 'rk:start', // VIP / screen: lobby → setlist
  Song: 'rk:song', // VIP / screen: { id } — play this one
  Pick: 'rk:pick', // phone: { part, inst, lanes }
  Ready: 'rk:ready', // phone: done picking
  Synced: 'rk:synced', // phone: tap-along done
  Hits: 'rk:hits', // phone: { k: [noteIndex, judge, offsetMs, holdKept0to100][] }
  Skip: 'rk:skip', // VIP / screen: end the current timer now
  End: 'rk:end', // VIP / screen: end the show → podium
  Again: 'rk:again', // VIP / screen: podium → lobby
  Error: 'rk:err',
} as const;

export interface RkJoin { version: number; role: 'screen' | 'player'; name?: string; avatar?: number }

export interface RkConfig { bots: number; unlockAll: boolean }

export type RkPhase = 'lobby' | 'setlist' | 'parts' | 'tune' | 'play' | 'playback' | 'podium';

export interface RkPick { part: PartId; inst: string; lanes: Lanes }

export interface RkPlayer {
  id: string;
  name: string;
  avatar: number;
  /** Total over the show. */
  score: number;
  connected: boolean;
  bot: boolean;
  vip: boolean;
  /** Not playing this song (joined late, or dropped). */
  sitting: boolean;
  pick?: RkPick;
  ready: boolean;
  synced: boolean;
}

/** One performer's song, for the results and the playback. */
export interface RkResult {
  id: string;
  pick: RkPick;
  score: number;
  accuracy: number;
  best: number;
  out: boolean;
  /** Judgement per chart note: '0'–'3', or '-' (after getting hooked). */
  j: string;
  /** Timing offset per note (ms). */
  o: number[];
  awards: string[];
}

export interface RkState {
  code: string;
  phase: RkPhase;
  /** Server clock (ms) when this phase ends; 0 = no timer. */
  deadline: number;
  now: number;
  players: RkPlayer[];
  config: RkConfig;
  hasScreen: boolean;
  lan: boolean;
  songsPlayed: number;
  /** The song being set up / played. */
  song?: string;
  /** Server clock (ms) of the song's first beat. */
  startAt?: number;
  /** Bot performances are seeded so every screen plays them the same. */
  bots?: Record<string, { skill: number; seed: number }>;
  results?: RkResult[];
}

/** Live numbers per performer: [score, combo, health, out 0/1, notes judged]. */
export interface RkLive {
  p: Record<string, [number, number, number, number, number]>;
  /** New judgements since the last update: [note, judge]. */
  j: Record<string, Array<[number, Judge]>>;
}

/** Tap-along sync: beats at this tempo, this many of them. */
export const SYNC_BPM = 100;
export const SYNC_BEATS = 12;
/** Count-in before the first beat (beats). */
export const COUNT_IN = 4;

export const BOT_NAMES = ['Feedback Fran', 'Off-Beat Otto', 'Tempo Tina', 'Mic Drop', 'Reverb Rex', 'Loud Lou', 'Kazoo Kim', 'DJ Crumbs'];
