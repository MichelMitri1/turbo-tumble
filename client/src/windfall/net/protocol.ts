/** Windfall online: what goes over the wire. Three-free, shared by the page and the server. */
import { CURES, GUNS } from '../sim/config';
import type { Bomb, Ev, Game, Input, Item, Mode, Player } from '../sim/game';
import { RIDES } from '../sim/rides';

export const WF_ROOM = 'windfall';
export const WF_VERSION = 10;
/** People per lobby; bots take every other seat up to 100. */
export const WF_MAX = 40;
export const Msg = { Welcome: 'w', Lobby: 'l', Start: 's', Go: 'g', Input: 'i', Snap: 'n', Events: 'e', Pack: 'p', Order: 'o', Side: 'd', Doors: 'q' } as const;
export interface Join { version: number; name: string; skin: number; open?: boolean; /** Play in squads. Strangers only ever meet people who chose the same. */ squads?: boolean }
export interface Welcome { code: string; me: string }
/** `side`: which squad they stand with. `hosted`: somebody made this room, so they may also let strangers in, or leave early. */
export interface Lobby { people: Array<{ id: string; name: string; side: number }>; left: number; host: string; open: boolean; hosted: boolean; squads: boolean }
/** Seats in order, side by side; a bot takes each empty one. */
export interface Start { seed: number; seats: Array<{ name: string; skin: number } | null>; me: number; size: number }
export interface Pack { items: Player['items']; ammo: Player['ammo']; mats: Player['mats']; kit: Player['kit']; kills: number }
export type { Ev };

const MODES: Mode[] = ['ferry', 'dive', 'kite', 'ground', 'out', 'ride', 'ground'];
/** Winded travels as a mode of its own: on the ground, on hands and knees. */
const DOWN = 6, modeOf = (p: Player) => (p.down ? DOWN : MODES.indexOf(p.mode));
const HOLD = ['', ...Object.keys(GUNS), ...Object.keys(CURES)];
/** Steps that fit the whole island into 16 bits: 4 cm along the ground, 1 cm up and down. */
const FINE = 0.04, UPS = 0.025;

/** The last few inputs, so one lost packet costs nothing. 17 bytes each. `view`: the tick their picture of everyone else was at. `watch`: whose surroundings we need. */
export function packInputs(list: Input[], view: number, watch: number): Uint8Array {
  const b = new Uint8Array(6 + list.length * 17), d = new DataView(b.buffer);
  d.setFloat32(0, view);
  b[4] = list.length;
  b[5] = watch;
  list.forEach((i, k) => { const o = 6 + k * 17; d.setUint32(o, i.seq); d.setInt8(o + 4, Math.round(i.mx * 100)); d.setInt8(o + 5, Math.round(i.mz * 100)); d.setFloat32(o + 6, i.yaw); d.setFloat32(o + 10, i.pitch); b[o + 14] = i.bits; b[o + 15] = i.slot | (i.piece << 3) | (i.mat << 6); b[o + 16] = Math.round(i.k * 255); });
  return b;
}
export function unpackInputs(b: Uint8Array): { view: number; watch: number; list: Input[] } | null {
  if (b.length < 6 || b[4]! > 8 || b.length !== 6 + b[4]! * 17) return null;
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), list: Input[] = [];
  for (let k = 0; k < b[4]!; k++) {
    const o = 6 + k * 17, q = b[o + 15]!, yaw = d.getFloat32(o + 6), pitch = d.getFloat32(o + 10), slot = q & 7, piece = (q >> 3) & 7, mat = q >> 6;
    if (!Number.isFinite(yaw) || !Number.isFinite(pitch) || Math.abs(yaw) > 1e5 || slot > 5 || piece > 5 || (mat > 2 && piece !== 5)) return null;
    list.push({ seq: d.getUint32(o), mx: Math.max(-1, Math.min(1, d.getInt8(o + 4) / 100)), mz: Math.max(-1, Math.min(1, d.getInt8(o + 5) / 100)), yaw, pitch: Math.max(-1.45, Math.min(1.45, pitch)), bits: b[o + 14]!, slot, piece, mat: mat as Input['mat'], k: b[o + 16]! / 255 });
  }
  const view = d.getFloat32(0);
  return Number.isFinite(view) ? { view, watch: b[5]!, list } : null;
}

export interface Other { idx: number; mode: Mode; down: boolean; crouch: boolean; floor: boolean; build: boolean; using: boolean; reload: boolean; sprint: boolean; aim: boolean; slide: boolean; gear: boolean; mx: number; mz: number; x: number; y: number; z: number; yaw: number; pitch: number; hp: number; shield: number; hold: string }
export interface Self { ack: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; mode: Mode; down: boolean; crouch: boolean; floor: boolean; hp: number; shield: number; reload: number; using: number; prev: number; slide: number; want: number; fly: boolean; ride: number; seat: number;
  /** Everything about the vehicle, for whoever drives it. */
  car: Wheels | null }
export interface Wheels { x: number; y: number; z: number; yaw: number; vx: number; vy: number; vz: number; steer: number; steam: number; pitch: number; roll: number; floor: boolean }
/** Where someone else's vehicle is. */
export interface Rolling { id: number; x: number; y: number; z: number; yaw: number; pitch: number; roll: number; steer: number; hp: number }
export interface Snap { tick: number; self: Self; squall: Pick<Game['squall'], 'stage' | 'closing' | 'left' | 'x' | 'z' | 'r' | 'tx' | 'tz' | 'tr'>; bombs: Array<Pick<Bomb, 'x' | 'y' | 'z'>>; others: Other[]; rides: Rolling[] }
const SELF = 57, CAR = 45, SQ = 30, OTHER = 15, RIDE = 13;
/** `who`, `what`: which other players and vehicles this person needs this time round. */
export function packSnap(g: Game, me: Player, ack: number, who: Player[], what: Game['world']['rides']): Uint8Array {
  const own = me.mode === 'ride' && !me.seat ? g.world.rides[me.ride]! : null, bombs = g.bombs.slice(0, 20), b = new Uint8Array(4 + SELF + (own ? CAR : 0) + SQ + 3 + bombs.length * 12 + who.length * OTHER + what.length * RIDE), d = new DataView(b.buffer), q = g.squall;
  let o = 0;
  const f = (v: number) => { d.setFloat32(o, v); o += 4; }, u8 = (v: number) => { b[o++] = v; }, i16 = (v: number) => { d.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(v)))); o += 2; };
  d.setUint32(o, g.tick); o += 4;
  d.setUint32(o, ack); o += 4;
  for (const v of [me.x, me.y, me.z, me.vx, me.vy, me.vz, me.reload, me.using]) f(v);
  u8(modeOf(me) | (me.crouch ? 8 : 0) | (me.onFloor ? 16 : 0)); u8(me.prev); f(me.hp); f(me.shield);
  f(me.slide); f(me.want); u8((me.fly ? 1 : 0) | (own ? 2 : 0)); u8(me.ride & 255); u8(me.seat);
  if (own) { for (const v of [own.x, own.y, own.z, own.yaw, own.vx, own.vy, own.vz, own.steer, own.steam, own.pitch, own.roll]) f(v); u8(own.floor ? 1 : 0); }
  u8(q.stage); u8(q.closing ? 1 : 0); for (const v of [q.left, q.x, q.z, q.r, q.tx, q.tz, q.tr]) f(v);
  u8(bombs.length); for (const m of bombs) { f(m.x); f(m.y); f(m.z); }
  u8(who.length);
  for (const p of who) {
    const it = p.slot ? p.items[p.slot - 1] : null;
    u8(p.idx);
    u8(modeOf(p) | (p.crouch ? 8 : 0) | (p.onFloor ? 16 : 0) | (p.input.piece ? 32 : 0) | (p.using > 0 ? 64 : 0) | (p.reload > 0 ? 128 : 0));
    i16(p.x / FINE); i16(p.y / UPS); i16(p.z / FINE); i16(Math.atan2(Math.sin(p.yaw), Math.cos(p.yaw)) * 10000);
    d.setInt8(o++, Math.round(p.pitch * 80)); u8(Math.max(0, Math.min(255, Math.ceil(p.hp)))); u8(Math.max(0, Math.min(255, Math.ceil(p.shield)))); u8(it ? HOLD.indexOf(it.id) : 0); u8((p.input.bits & 10) | (p.input.piece === 5 ? 1 : 0) | (p.slide > 0 ? 4 : 0) | ((Math.sign(p.input.mx) + 1) << 4) | ((Math.sign(p.input.mz) + 1) << 6));
  }
  u8(what.length);
  for (const r of what) { u8(r.id); i16(r.x / FINE); i16(r.y / UPS); i16(r.z / FINE); i16(Math.atan2(Math.sin(r.yaw), Math.cos(r.yaw)) * 10000); for (const v of [r.pitch, r.roll, r.steer]) d.setInt8(o++, Math.max(-127, Math.min(127, Math.round(v * 100)))); u8(Math.ceil((Math.max(0, r.hp) / RIDES[r.kind]!.hp) * 255)); }
  return b;
}
export function unpackSnap(b: Uint8Array): Snap {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let o = 0;
  const f = () => { o += 4; return d.getFloat32(o - 4); }, u8 = () => b[o++]!, i16 = () => { o += 2; return d.getInt16(o - 2); };
  const tick = d.getUint32(0), ack = d.getUint32(4);
  o = 8;
  const [x, y, z, vx, vy, vz, reload, using] = Array.from({ length: 8 }, f) as [number, number, number, number, number, number, number, number], m = u8(), prev = u8(), hp = f(), shield = f(), slide = f(), want = f(), k0 = u8(), ride = u8(), seat = u8();
  let car: Wheels | null = null;
  if (k0 & 2) { const [cx, cy, cz, yaw, cvx, cvy, cvz, steer, steam, pitch, roll] = Array.from({ length: 11 }, f) as [number, number, number, number, number, number, number, number, number, number, number]; car = { x: cx, y: cy, z: cz, yaw, vx: cvx, vy: cvy, vz: cvz, steer, steam, pitch, roll, floor: !!u8() }; }
  const self: Self = { ack, x, y, z, vx, vy, vz, reload, using, mode: MODES[m & 7]!, down: (m & 7) === DOWN, crouch: !!(m & 8), floor: !!(m & 16), prev, hp, shield, slide, want, fly: !!(k0 & 1), ride: ride === 255 ? -1 : ride, seat, car };
  const stage = u8(), closing = !!u8(), [left, sx, sz, r, tx, tz, tr] = Array.from({ length: 7 }, f) as [number, number, number, number, number, number, number];
  const bombs = Array.from({ length: u8() }, () => ({ x: f(), y: f(), z: f() })), others: Other[] = [];
  for (let n = u8(); n > 0; n--) { const idx = u8(), k = u8(), px = i16() * FINE, py = i16() * UPS, pz = i16() * FINE, yaw = i16() / 10000, pitch = d.getInt8(o++) / 80, php = u8(), sh = u8(), hold = HOLD[u8()] ?? '', q = u8(); others.push({ idx, mode: MODES[k & 7]!, down: (k & 7) === DOWN, crouch: !!(k & 8), floor: !!(k & 16), build: !!(k & 32), using: !!(k & 64), reload: !!(k & 128), x: px, y: py, z: pz, yaw, pitch, hp: php, shield: sh, hold, sprint: !!(q & 2), aim: !!(q & 8), slide: !!(q & 4), gear: !!(q & 1), mx: ((q >> 4) & 3) - 1, mz: (q >> 6) - 1 }); }
  const rides: Rolling[] = Array.from({ length: u8() }, () => ({ id: u8(), x: i16() * FINE, y: i16() * UPS, z: i16() * FINE, yaw: i16() / 10000, pitch: d.getInt8(o++) / 100, roll: d.getInt8(o++) / 100, steer: d.getInt8(o++) / 100, hp: u8() / 255 }));
  return { tick, self, squall: { stage, closing, left, x: sx, z: sz, r, tx, tz, tr }, bombs, others, rides };
}
export const heldItem = (id: string): Item | null => (!id ? null : GUNS[id] ? { k: 'gun', id, g: 0, mag: 1 } : { k: 'cure', id, n: 1 });
