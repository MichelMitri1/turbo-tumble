import type { SavedLocation } from '../storage';
/**
 * Blockhollow Realms protocol (browser ↔ server). A realm is a world the server keeps: its seed,
 * every block edit, container, decoration and the creatures last seen, plus each player's own
 * inventory and position. While people play, whoever is first in a dimension runs that
 * dimension's creatures and items ("authority"); everyone else draws puppets of them and sends
 * their hits / clicks / pickups to the authority. Blocks, containers and decorations are shared
 * edits the server stores and relays. No DOM imports: the server reads this file too.
 */
export const BH_ROOM = 'blockhollow';
export const BH_VERSION = 1;
export const BH_MAX = 10;

export type Dim = 'overworld' | 'nether' | 'end';
export const DIMS: Dim[] = ['overworld', 'nether', 'end'];

/** A stack as the game stores it (kept loose here: the server only stores it). */
export type NetStack = { id: string; n: number; [k: string]: unknown };

/** Listing shown in the Realms tab. */
export interface RealmInfo {
  id: string; name: string; seed: string; mode: 'survival' | 'creative';
  owner: string; ownerName: string; created: number; played: number;
  online: number; mine: boolean; pvp: boolean;
}
export interface RealmCreate { pid: string; ownerName: string; name: string; seed: string; mode: 'survival' | 'creative'; pvp?: boolean }

/** What a player brings back into a realm: position, inventory, stats. */
export interface PlayerSave {
  dim: Dim; pos: number[]; yaw: number; pitch: number; health: number; hunger: number; saturation: number; air: number;
  inv: (NetStack | null)[]; selected: number; spawn: number[] | null; lastSpawn?: number[] | null; lastDeath?: SavedLocation | null; flying: boolean;
  xpLevel: number; xpProgress: number; xpTotal: number; enchantSeed: number;
  portalLinks?: Record<string, { dim: Dim; pos: [number, number, number] }>;
}
/** Mobs/items/marks of one dimension, uploaded by its authority. */
export interface DimEntities { mobs: Record<string, unknown>[]; drops: Record<string, unknown>[]; initialized: string[] }

export interface BhJoin { version: number; realm: string; pid: string; name: string }
export interface BhPeer { sid: string; pid: string; name: string; dim: Dim }
export interface BhWelcome {
  sid: string;
  realm: { id: string; name: string; seed: string; mode: 'survival' | 'creative'; owner: string; ownerName: string; generation: number; pvp: boolean };
  ticks: number; raining: boolean; thunder: boolean;
  /** Per dimension: edits as [chunkKey, [index, value, …]], block entities, decorations. */
  dims: Partial<Record<Dim, { edits: [number, number[]][]; be: [string, unknown][]; decor: unknown[] }>>;
  dragon: { hp: number; defeated: boolean };
  you: PlayerSave | null;
  peers: BhPeer[];
  auth: Partial<Record<Dim, string>>;
  lan: boolean;
  /** Containers open right now: [`dim|key`, session id]. */
  locks?: [string, string][];
}
/** Authority of a dimension changed. `data` (stored creatures) only goes to the new authority. */
export interface BhAuth { dim: Dim; sid: string; data?: DimEntities }

/** Pose, 10 Hz. flags: 1 alive, 2 creative, 4 sneaking, 8 sprinting, 16 swinging, 32 sleeping, 64 flying, 128 riding. `ride`: the ridden mob [nid, x, y, z, yaw]. */
export interface BhPose { dim: Dim; x: number; y: number; z: number; yaw: number; pitch: number; held: string | null; armor: (string | null)[]; flags: number; hp: number; ride?: number[] }

/** Entity snapshot from a dimension's authority, 10 Hz. */
export interface BhSnap {
  dim: Dim;
  /** Mobs: [nid, x, y, z, yaw, headYaw, hurtTime, deathTime, fuse, hp] */
  m: number[][];
  /** Mob looks (sent when they change and every few seconds): nid → look. */
  a?: Record<string, MobLook>;
  /** Items: [nid, x, y, z, n] + looks in `ia` (nid → stack). */
  i: number[][];
  ia?: Record<string, NetStack>;
  /** XP orbs: [nid, x, y, z, value] */
  o: number[][];
  dragon?: { hp: number; defeated: boolean };
}
export interface MobLook { k: string; v?: string; p?: string; g?: number; s?: number; n?: string; f: number; h?: string | null; ar?: string | null }

export const BhMsg = {
  Welcome: 'bh:welcome',
  Peer: 'bh:peer', // server → all: BhPeer joined / changed dimension
  Gone: 'bh:gone', // server → all: { sid }
  Auth: 'bh:auth', // server → all: BhAuth
  Pose: 'bh:pose', // client → server → others: BhPose (+ sid)
  Edits: 'bh:edits', // client → server → others: { dim, e: [x, y, z, v, …] }
  Be: 'bh:be', // client → server → others: { dim, key, be | null }
  Decor: 'bh:decor', // client → server → others: { dim, op: 'add'|'set'|'del', nid, d? }
  Snap: 'bh:snap', // authority → server → others in dim: BhSnap
  Resync: 'bh:resync', // server → authority: send full looks next snapshot
  ToAuth: 'bh:toauth', // client → server → dim authority: { dim, kind, … } (+ from sid)
  ToPeer: 'bh:topeer', // authority → server → one player: { to, kind, … }
  Chat: 'bh:chat', // client → server → all: { text } (+ name)
  System: 'bh:system', // server → all: { text }
  Clock: 'bh:clock', // server → all: { ticks, raining, thunder }
  Sleep: 'bh:sleep', // client → server: { on }
  Morning: 'bh:morning', // server → all: { ticks }
  SavePlayer: 'bh:psave', // client → server: PlayerSave
  SaveDim: 'bh:dsave', // authority → server: { dim, data: DimEntities, dragon? }
  Fx: 'bh:fx', // client → server → others in dim: BhFx (explosions, lightning, projectiles) (+ from sid)
  Pvp: 'bh:pvp', // client → server → one player (if the realm allows PvP): { to, dmg, fx, fz, fire, cause } (+ by name)
  Died: 'bh:died', // client → server → all as a System line: { text }
  Lock: 'bh:lock', // client → server: { dim, keys } — open a container; reply Locked
  Unlock: 'bh:unlock', // client → server: { dim, keys }
  Locked: 'bh:locked', // server → client: { ok, keys, by? }
  Locks: 'bh:locks', // server → all: { dim, keys, sid | null } — who has which container open
  Error: 'bh:err',
} as const;

/** Things a non-authority player asks of the dimension's authority. */
export type ToAuth =
  | { kind: 'hit'; nid: number; dmg: number; fx: number; fz: number; kb: number; fire: number; looting: number; byPlayer: boolean }
  | { kind: 'use'; nid: number; held: NetStack | null; sneaking: boolean; creative: boolean; req: number }
  | { kind: 'trade'; nid: number; idx: number }
  | { kind: 'unride'; nid: number; rec: Record<string, unknown>; dead: boolean }
  | { kind: 'drop'; stack: NetStack; x: number; y: number; z: number; vx: number; vy: number; vz: number; delay: number }
  | { kind: 'xp'; x: number; y: number; z: number; n: number }
  | { kind: 'spawn'; rec: Record<string, unknown> };
/** What the authority sends back to one player. */
export type ToPeer =
  | { kind: 'hurt'; n: number; fx?: number; fz?: number; cause: string }
  | { kind: 'give'; stack: NetStack }
  | { kind: 'xp'; n: number }
  | { kind: 'ignite'; ticks: number }
  | { kind: 'used'; req: number; fx: UseEffect[] }
  | { kind: 'trade'; nid: number; title: string; villager: boolean; level: number; xp: number; offers: unknown[] }
  | { kind: 'mobhit'; nid: number; dmg: number; fx: number; fz: number; kb: number };
export type UseEffect = { k: 'consume' } | { k: 'replace'; s: NetStack } | { k: 'give'; s: NetStack } | { k: 'wear'; n: number } | { k: 'bar'; t: string } | { k: 'swing' } | { k: 'mount'; nid: number; rec: Record<string, unknown> };

/** Effects seen by everyone in a dimension: explosions (each player takes their own damage), lightning. */
export type BhFx = { dim: Dim; from?: string } & (
  | { k: 'boom'; x: number; y: number; z: number; p: number }
  | { k: 'bolt'; x: number; y: number; z: number }
  /** Projectiles / falling blocks / lit TNT this player is simulating: add [id, type, look, x, y, z, vx, vy, vz], move [id, x, y, z, vx, vy, vz], remove [id]. */
  | { k: 'ents'; add?: (number | string)[][]; mv?: number[][]; rm?: number[] }
  /** Where this player's natural disaster is this slot (see disasters.ts). */
  | { k: 'site'; slot: number; kind: string; x: number; z: number });

export const REALM_CODE = /^[A-HJ-NP-Z2-9]{6}$/;
export const ckey = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);
