/**
 * Realms in play: one connection to a BlockhollowRoom and the glue between it and the game.
 *
 * - Blocks, containers and decorations are shared edits (sent as they happen, applied on arrival).
 * - The first player in a dimension is its "authority": they run its mobs, items, XP, furnaces,
 *   crop growth and spawning, around every player there, and send snapshots 10× a second.
 *   Everyone else draws puppets of those and sends their hits, clicks and drops to the authority.
 * - While running mobs, the authority points the game's "player" at whoever is nearest, so mobs
 *   chase, hurt and hand items to the right person (the hurt / give arrives over the network).
 */
import { Client, type Room } from '@colyseus/sdk';
import { defaultServerUrl } from '../../net/serverUrl';
import {
  BH_ROOM, BH_VERSION, BhMsg, DIMS, ckey,
  type BhAuth, type BhFx, type BhPeer, type BhPose, type BhSnap, type BhWelcome, type Dim, type DimEntities, type MobLook, type NetStack, type PlayerSave, type ToAuth, type ToPeer, type UseEffect,
} from './protocol';
import { Avatar } from './avatar';
import { Body } from '../physics';
import { Mob, ItemEntity, XpOrb, Arrow, Orb, type Entity, type Entities, type EntityNet, type MobKind } from '../entities';
import { ThrownTrident } from '../weapons';
import { FishingHook } from '../fishing-hook';
import { Ghost, ghostOf, type GhostKind } from './ghost';
import { saveCreature, loadCreature, interactMob, completeTrade, type Interactor } from '../creatures';
import { price, covers, type Offer } from '../animals';
import { decorNet, loadHanging, Hanging, CampfireFood } from '../decor';
import { Lightning } from '../weapons';
import { isWaterlike, B, defs, type Stack } from '../blocks';
import type { World } from '../world';
import type { Sim } from '../sim';
import type { Player } from '../player';
import type { BlockEntity } from '../inventory';
import type { Renderer } from '../render/renderer';
import type { Particles } from '../render/particles';
import type { Sound } from '../audio';
import type { Hud } from '../ui/hud';
import type { Screens } from '../ui/screens';
import type { DecorSave, DimensionSave } from '../storage';
import type { Profile } from './realms-api';
import type { SiteMsg } from '../disasters';

/** What the game lends the realm connection. */
export interface MpGame {
  readonly world: World; readonly ents: Entities; readonly sim: Sim; readonly player: Player;
  readonly blockEntities: Map<string, BlockEntity>; readonly initialized: Set<string>;
  readonly dragon: { hp: number; defeated: boolean };
  readonly sleeping: boolean;
  r: Renderer; particles: Particles; sound: Sound; hud: Hud; screens: Screens; root: HTMLElement;
  clock(ticks: number, raining: boolean, thunder: boolean): void;
  morning(ticks: number): void;
  blastPlayer(x: number, y: number, z: number, power: number): void;
  playerSave(): PlayerSave;
  closed(reason: string): void;
  /** Natural disasters: another player's site, and a player leaving. */
  site?(from: string, m: SiteMsg): void; gone?(sid: string): void;
  releaseMouse(): void; lock(): void;
  /** A chat command such as /ai: true if it was handled here (and isn't sent as chat). */
  command?(text: string): boolean;
}
interface Peer extends BhPeer { avatar?: Avatar; proxy?: Proxy; /** Last known spot (any dimension), for teleporting to them. */ at?: { dim: Dim; pos: [number, number, number]; alive: boolean } }
type NetDim = { edits: Map<number, Map<number, number>>; be: Map<string, unknown>; decor: Map<string, DecorSave> };

const r2 = (n: number): number => Math.round(n * 100) / 100;
const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const rid = (): number => 1 + Math.floor(Math.random() * 2 ** 30);
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const FLAGS = ['sheared', 'saddled', 'tamed', 'sitting', 'sleepy', 'hanging', 'trusting'] as const;

/** What a puppet needs to look right (sent when it changes). */
function lookOf(m: Mob): MobLook {
  let f = 0; FLAGS.forEach((k, i) => { if (m[k]) f |= 1 << i; });
  if (m.rolled > 0) f |= 128; if (m.rider) f |= 256; if (m.fire > 0) f |= 512; if (m.love > 0) f |= 1024; if (m.charged) f |= 2048; if (m.blood) f |= 4096;
  const o: MobLook = { k: m.kind, f };
  if (m.variant) o.v = m.variant; if (m.prof) o.p = m.prof; if (m.grow) o.g = m.grow < 0 ? -1 : 0; if (m.kind === 'slime' || m.kind === 'magma_cube') o.s = m.size;
  if (m.customName) o.n = m.customName; if (m.held) o.h = m.held; if (m.hArmor) o.ar = m.hArmor;
  return o;
}
function applyLook(m: Mob, h: Entities['h'], o: MobLook): void {
  FLAGS.forEach((k, i) => { (m as unknown as Record<string, boolean>)[k] = !!(o.f & (1 << i)); });
  m.rolled = o.f & 128 ? 20 : 0; m.rider = !!(o.f & 256); m.fire = o.f & 512 ? 20 : 0; m.love = o.f & 1024 ? 20 : 0; m.charged = !!(o.f & 2048); m.blood = !!(o.f & 4096);
  m.variant = o.v; if (m.kind === 'villager' || m.kind === 'zombie_villager') m.prof = o.p;
  if ((o.s ?? 1) !== m.size && (m.kind === 'slime' || m.kind === 'magma_cube')) m.setSize(h, o.s ?? 1);
  const grow = o.g ? -24000 : 0; if ((grow < 0) !== (m.grow < 0)) m.setGrow(h, grow);
  m.customName = o.n; m.hArmor = o.ar ?? null; if ((o.h ?? null) !== m.held) m.hold(h, o.h ?? null);
  m.rebuild(h);
}

/** Another player as the authority's mobs see them. */
class Proxy {
  body = new Body(0.6, 1.8); alive = true; creative = false; sneaking = false; sprinting = false; held: string | null = null; yaw = 0; pitch = 0;
  constructor(private mp: Online, public sid: string) {}
  set(p: BhPose): void {
    const b = this.body; b.px = b.x; b.py = b.y; b.pz = b.z; b.x = p.x; b.y = p.y; b.z = p.z;
    this.alive = !!(p.flags & 1); this.creative = !!(p.flags & 2); this.sneaking = !!(p.flags & 4); this.sprinting = !!(p.flags & 8); this.held = p.held; this.yaw = p.yaw; this.pitch = p.pitch;
  }
  heldId(): string | null { return this.held; }
  look(): [number, number, number] { const cp = Math.cos(this.pitch); return [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp]; }
  eyePos(): [number, number, number] { return [this.body.x, this.body.y + 1.62, this.body.z]; }
  give(s: Stack): number { this.mp.toPeer(this.sid, { kind: 'give', stack: { ...s } as NetStack }); return 0; }
  hurt(n: number, fx?: number, fz?: number, cause = 'generic'): void { if (this.alive && !this.creative) this.mp.toPeer(this.sid, { kind: 'hurt', n, fx, fz, cause }); }
  ignite(ticks: number): void { if (!this.creative) this.mp.toPeer(this.sid, { kind: 'ignite', ticks }); }
  xpPickup(n: number): boolean { if (!this.alive) return false; this.mp.toPeer(this.sid, { kind: 'xp', n }); return true; }
  thorns(): number { return 0; }
  exhaust(): void { /* their own hunger */ }
  dismount(): void { /* riding is local-only */ }
}

export class Online {
  readonly sid: string;
  peers = new Map<string, Peer>();
  auth: Partial<Record<Dim, string>> = {};
  dims: Record<Dim, NetDim>;
  lan: boolean;
  /** The player in focus while the authority ticks an entity (null: the local player). */
  focus: Proxy | null = null;
  private g: MpGame | null = null;
  private queue: [string, unknown][] = [];
  private puppets = new Map<number, Mob | ItemEntity | XpOrb>();
  private lookCache = new Map<number, MobLook>();
  private stackCache = new Map<number, NetStack>();
  private looks = new Map<number, string>();
  private sent = new Map<string, string>();
  private edits: number[] = [];
  private hits: { m: Mob; dmg: number; fx: number; fz: number; kb: number }[] = [];
  private pending: ToAuth[] = [];
  private uses = new Map<number, number>(); private req = 0;
  private full = true; private adopted: Dim | null = null; private n = 0;
  private bolts = new WeakSet<Lightning>();
  /** The mount this player rides that belongs to the authority's world (we drive it while riding). */
  private riding: Mob | null = null;
  /** Authority: mounts other players are riding (nid → their session). */
  private ridden = new Map<number, string>();
  /** Open containers everywhere: `dim|key` → session id; ours, and the one we are asking for. */
  private locks = new Map<string, string>(); private held: string[] | null = null; private opening: { keys: string[]; open: () => void } | null = null;
  /** Projectiles / falling blocks / TNT we stream to others, and theirs we draw. */
  private owned = new Map<Entity, { id: number; x: number; y: number; z: number; vy: number }>(); private ghostId = 1;
  private ghosts = new Map<string, Ghost>();
  private chatEl: HTMLElement; private logEl: HTMLElement; private input: HTMLInputElement; private tabEl: HTMLElement; private lines: { el: HTMLElement; t: number }[] = [];
  chatOpen = false;
  closedByUs = false;

  private constructor(private room: Room, public welcome: BhWelcome, public profile: Profile) {
    this.sid = welcome.sid; this.lan = welcome.lan; this.auth = { ...welcome.auth };
    this.dims = {} as Record<Dim, NetDim>;
    for (const d of DIMS) {
      const s = welcome.dims[d], nd: NetDim = { edits: new Map(), be: new Map(), decor: new Map() };
      for (const [k, flat] of s?.edits ?? []) { const m = new Map<number, number>(); for (let i = 0; i < flat.length; i += 2) m.set(flat[i], flat[i + 1]); nd.edits.set(k, m); }
      for (const [k, be] of s?.be ?? []) nd.be.set(k, be);
      for (const dd of (s?.decor ?? []) as DecorSave[]) if (dd?.id) nd.decor.set(dd.id, dd);
      this.dims[d] = nd;
    }
    for (const p of welcome.peers) this.peers.set(p.sid, { ...p });
    for (const [k, sid] of welcome.locks ?? []) this.locks.set(k, sid);
    this.chatEl = document.createElement('div'); this.chatEl.className = 'bh-chat';
    this.chatEl.innerHTML = '<div class="log"></div><input maxlength="256" spellcheck="false" autocomplete="off" hidden>';
    this.logEl = this.chatEl.querySelector('.log')!; this.input = this.chatEl.querySelector('input')!;
    this.tabEl = document.createElement('div'); this.tabEl.className = 'bh-tab'; this.tabEl.hidden = true;
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { const t = this.input.value.trim(); this.closeChat(); if (t && !(t.startsWith('/') && this.g?.command?.(t))) this.room.send(BhMsg.Chat, { text: t }); }
      else if (e.key === 'Escape') { e.preventDefault(); this.closeChat(); }
    });
    const on = (type: string): void => { room.onMessage(type, (m: unknown) => { if (this.g) this.handle(type, m); else this.queue.push([type, m]); }); };
    for (const t of Object.values(BhMsg)) if (t !== BhMsg.Welcome) on(t);
    room.onLeave((code: number, reason?: string) => { if (!this.closedByUs) this.g?.closed(reason || (code === 4003 ? 'You joined this realm somewhere else.' : 'Lost connection to the realm.')); });
  }

  /** Join a realm and wait for the world. */
  static async connect(code: string, profile: Profile): Promise<Online> {
    const sdk = new Client(defaultServerUrl());
    const room = await sdk.joinOrCreate(BH_ROOM, { version: BH_VERSION, realm: code, pid: profile.pid, name: profile.name });
    const welcome = await new Promise<BhWelcome>((res, rej) => {
      const t = setTimeout(() => rej(new Error('The realm did not answer.')), 15000);
      room.onMessage(BhMsg.Welcome, (w: BhWelcome) => { clearTimeout(t); res(w); });
      room.onLeave((_c: number, reason?: string) => { clearTimeout(t); rej(new Error(reason || 'Could not join the realm.')); });
    });
    return new Online(room, welcome, profile);
  }

  get authority(): boolean { return !!this.g && this.auth[this.g.world.dim] === this.sid; }
  private get dim(): Dim { return (this.g?.world.dim ?? 'overworld') as Dim; }
  /** Saved data for a dimension the player is entering. */
  dimSave(dim: Dim, initialized: string[] = []): DimensionSave {
    const d = this.dims[dim];
    return { edits: [...d.edits].map(([k, m]) => [k, [...m].flat()]), blockEntities: [...d.be] as [string, BlockEntity][], initialized, drops: [], mobs: [], decor: [...d.decor.values()] };
  }

  /** The game is ready: hook everything up and play the messages that came in meanwhile. */
  attach(g: MpGame): void {
    this.g = g; g.root.append(this.chatEl, this.tabEl);
    this.hookWorld();
    decorNet.added = (e) => this.decor('add', e); decorNet.changed = (e) => this.decor('set', e); decorNet.removed = (e) => this.decor('del', e);
    for (const [t, m] of this.queue.splice(0)) this.handle(t, m);
    this.sync();
  }
  /** A new World / Sim / Entities was installed (start, dimension change). */
  hookWorld(): void {
    const g = this.g!; this.sent.clear(); this.puppets.clear(); this.looks.clear(); this.full = true; this.adopted = null;
    this.owned.clear(); this.ghosts.clear(); this.ridden.clear(); this.riding = null;
    g.world.onEdit = (x, y, z, v) => { this.edits.push(x, y, z, v); this.record(this.dim, x, y, z, v); };
    for (const [k, be] of g.blockEntities) this.sent.set(k, JSON.stringify(be));
    for (const p of this.peers.values()) if (p.avatar && p.dim !== this.dim) { p.avatar.dispose(); p.avatar = undefined; }
    if (this.authority) this.adopt(undefined);
  }
  /** Loot chests the generator fills the same way for everyone: not news. */
  baseline(key: string): void { const be = this.g?.blockEntities.get(key); if (be) this.sent.set(key, JSON.stringify(be)); }
  /** Leaving a dimension: hand its creatures to whoever runs it next. */
  leavingDim(): void {
    const g = this.g; if (!g) return;
    if (this.riding) this.unride();
    if (this.authority) { this.saveDim(); delete this.auth[this.dim]; }
    this.flushEdits(); this.scanBe();
  }
  /** Got off (or lost) a mount we were driving: it goes back to the authority, with its new state. */
  private unride(): void {
    const m = this.riding; if (!m) return; this.riding = null;
    const dead = m.dead || m.deathTime > 0 || m.hp <= 0;
    this.toAuth({ kind: 'unride', nid: m.nid, rec: this.mobRec(m), dead });
    if (!dead && !this.authority) { m.puppet = true; m.rider = false; m.net = [m.body.x, m.body.y, m.body.z, m.yaw]; this.puppets.set(m.nid, m); }
  }
  /** Container use (one player at a time). */
  netOpen(keys: string[], open: () => void): void {
    const g = this.g!, by = keys.map((k) => this.locks.get(`${this.dim}|${k}`)).find((s) => s && s !== this.sid);
    if (by) { g.hud.actionbar(`${this.peers.get(by)?.name ?? 'Someone'} is using this`, 2); return; }
    this.opening = { keys, open }; this.room.send(BhMsg.Lock, { dim: this.dim, keys });
  }
  /** Any screen closed: send the container's last state, then let others in. */
  screenClosed(): void {
    if (!this.held) return;
    this.scanBe(); this.room.send(BhMsg.Unlock, { dim: this.dim, keys: this.held });
    for (const k of this.held) this.locks.delete(`${this.dim}|${k}`);
    this.held = null;
  }
  /** Who runs a furnace / campfire: whoever has it open, else the authority. */
  ticksBe(key: string): boolean { const by = this.locks.get(`${this.dim}|${key}`); return by ? by === this.sid : this.authority; }
  /** Our death, for everyone's chat. */
  /** Everyone else in the realm, with where they are (if we've heard). */
  players(): { sid: string; name: string; dim: Dim; known: boolean }[] { return [...this.peers.values()].map((p) => ({ sid: p.sid, name: p.name, dim: p.at?.dim ?? p.dim, known: !!p.at?.alive })); }
  locate(sid: string): { name: string; dim: Dim; pos: [number, number, number] } | null { const p = this.peers.get(sid); return p?.at?.alive ? { name: p.name, dim: p.at.dim, pos: [...p.at.pos] } : null; }
  /** A line for everyone's chat, after our name ("Alice teleported to Bob"). */
  announce(text: string): void { this.room.send(BhMsg.Died, { text }); }
  died(msg: string): void { this.room.send(BhMsg.Died, { text: msg.replace(/^You were /, 'was ').replace(/^You /, '') }); }
  get pvp(): boolean { return this.welcome.realm.pvp !== false; }
  net: EntityNet = ((me: Online): EntityNet => ({
    get authority(): boolean { return me.authority; },
    players: () => [me.g!.player.body, ...[...me.peers.values()].filter((p) => p.proxy && p.dim === me.dim && p.proxy.alive).map((p) => p.proxy!.body)],
    drop: (stack, x, y, z, vx, vy, vz, delay) => me.toAuth({ kind: 'drop', stack: stack as NetStack, x, y, z, vx, vy, vz, delay }),
    xp: (x, y, z, n) => me.toAuth({ kind: 'xp', x, y, z, n }),
    hit: (m, dmg, fx, fz, kb) => { me.hits.push({ m, dmg, fx, fz, kb }); },
    pvp: (ox, oy, oz, dx, dy, dz, reach) => me.rayPeer(ox, oy, oz, dx, dy, dz, reach),
  }))(this);
  /** The nearest other player hit by a ray (PvP realms only). */
  private rayPeer(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number): { dist: number; hit(dmg: number, fx: number, fz: number, cause: string, fire: number): void } | null {
    if (!this.pvp || !this.g) return null;
    let best: { dist: number; sid: string } | null = null;
    for (const p of this.peers.values()) {
      const a = p.avatar, pose = a?.pose; if (!a || !pose || p.dim !== this.dim || !(pose.flags & 1) || pose.flags & 2) continue;
      const lo = [a.x - 0.3, a.y, a.z - 0.3], hi = [a.x + 0.3, a.y + 1.8, a.z + 0.3], o = [ox, oy, oz], d = [dx, dy, dz];
      let t0 = 0, t1 = reach;
      for (let i = 0; i < 3 && t0 <= t1; i++) {
        if (Math.abs(d[i]) < 1e-8) { if (o[i] < lo[i] || o[i] > hi[i]) t1 = -1; continue; }
        let a0 = (lo[i] - o[i]) / d[i], a1 = (hi[i] - o[i]) / d[i]; if (a0 > a1) [a0, a1] = [a1, a0];
        t0 = Math.max(t0, a0); t1 = Math.min(t1, a1);
      }
      if (t0 <= t1 && (!best || t0 < best.dist)) best = { dist: t0, sid: p.sid };
    }
    if (!best) return null;
    const sid = best.sid;
    return { dist: best.dist, hit: (dmg, fx, fz, cause, fire) => { this.room.send(BhMsg.Pvp, { to: sid, dmg, fx, fz, fire, cause }); const a = this.peers.get(sid)?.avatar; if (a) a.hurt = 10; } };
  }
  /** Point the game's "player" at the player nearest to `e` (authority only). */
  focusFor(e: Entity | null): void {
    // A player's own arrows, tridents, pearls and bobbers stay theirs (PvP goes through `pvp`).
    if (!e || !this.authority || (e instanceof Arrow && e.fromPlayer) || (e instanceof ThrownTrident && e.fromPlayer) || (e instanceof Orb && (e.element === 'pearl' || e.element === 'bottle')) || e instanceof FishingHook || e === this.g?.player.vehicle) { this.focus = null; return; }
    const g = this.g!, b = e.body, me = g.player.body;
    let best: Proxy | null = null, bd = g.player.alive ? Math.hypot(me.x - b.x, me.y - b.y, me.z - b.z) : Infinity;
    for (const p of this.peers.values()) {
      const q = p.proxy; if (!q || !q.alive || p.dim !== this.dim) continue;
      const d = Math.hypot(q.body.x - b.x, q.body.y - b.y, q.body.z - b.z); if (d < bd) { bd = d; best = q; }
    }
    this.focus = best;
  }
  /** Our natural disaster's site, for the others in this dimension. */
  site(m: SiteMsg): void { this.room.send(BhMsg.Fx, { k: 'site', ...m, dim: this.dim }); }
  fx(f: { k: 'boom'; x: number; y: number; z: number; p: number } | { k: 'bolt'; x: number; y: number; z: number }): void { this.room.send(BhMsg.Fx, { ...f, dim: this.dim }); }
  netUse(m: Mob, slot: number): void {
    const g = this.g!, held = g.player.inv[slot], req = ++this.req; this.uses.set(req, slot);
    this.toAuth({ kind: 'use', nid: m.nid, held: held ? ({ ...held } as NetStack) : null, sneaking: g.player.sneaking, creative: g.player.creative, req });
  }
  toPeer(to: string, m: ToPeer): void { this.room.send(BhMsg.ToPeer, { ...m, to }); }
  private toAuth(m: ToAuth): void {
    const a = this.auth[this.dim];
    if (a && a !== this.sid) this.room.send(BhMsg.ToAuth, { ...m, dim: this.dim });
    else if (a === this.sid) this.fromPeer(m, this.sid);
    else this.pending.push(m);
  }
  savePlayer(): void { if (this.g) this.room.send(BhMsg.SavePlayer, this.g.playerSave()); }
  sleep(on: boolean): void { this.room.send(BhMsg.Sleep, { on }); }
  async leave(): Promise<void> {
    this.closedByUs = true;
    try { this.flushEdits(); this.scanBe(); this.savePlayer(); if (this.authority) this.saveDim(); } catch { /* closing anyway */ }
    for (const p of this.peers.values()) p.avatar?.dispose();
    this.chatEl.remove(); this.tabEl.remove();
    decorNet.added = decorNet.changed = decorNet.removed = undefined; decorNet.authority = true;
    await this.room.leave(true).catch(() => undefined);
  }

  // ── Every tick ──────────────────────────────────────────────────────────────────────────────────
  tick(): void {
    const g = this.g; if (!g) return;
    const auth = this.authority, dim = this.dim; this.n++;
    g.sim.randomTicks = auth; decorNet.authority = auth;
    for (const p of this.peers.values()) p.avatar?.tick();
    g.world.extraCenters = auth ? [...this.peers.values()].filter((p) => p.proxy && p.dim === dim && p.avatar?.pose).map((p) => [p.proxy!.body.x, p.proxy!.body.z] as [number, number]) : [];
    if (!auth) {
      // Anything this player made (spawn eggs, buckets, drops) belongs to the authority.
      for (const e of g.ents.list) {
        if (e.dead || e.puppet) continue;
        if (e instanceof Mob && e.kind !== 'ender_dragon' && e !== this.riding) { this.toAuth({ kind: 'spawn', rec: this.mobRec(e) }); e.dead = true; }
        else if (e instanceof ItemEntity) { const b = e.body; this.toAuth({ kind: 'drop', stack: { ...e.stack } as NetStack, x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, delay: e.pickupDelay }); e.dead = true; }
        else if (e instanceof XpOrb) { this.toAuth({ kind: 'xp', x: e.body.x, y: e.body.y, z: e.body.z, n: e.value }); e.dead = true; }
      }
    }
    if (this.riding && g.player.vehicle !== this.riding) this.unride();
    if (this.n % 2 === 0) this.streamGhosts();
    for (const e of g.ents.list) if (e instanceof Lightning && !e.visualOnly && !this.bolts.has(e)) { this.bolts.add(e); this.fx({ k: 'bolt', x: e.body.x, y: e.body.y, z: e.body.z }); }
    for (const h of this.hits.splice(0)) {
      const m = h.m;
      this.toAuth({ kind: 'hit', nid: m.nid, dmg: h.dmg, fx: h.fx, fz: h.fz, kb: h.kb, fire: m.fire, looting: m.looting, byPlayer: m.lastPlayerHit >= m.age - 1 });
      m.fire = 0;
    }
    this.flushEdits();
    if (this.n % 5 === 0) this.scanBe();
    if (this.n % 2 === 0) { this.sendPose(); if (auth) this.snapshot(); }
    if (this.n % 200 === 0) this.savePlayer();
    if (auth && this.n % 600 === 300) this.saveDim();
    for (const l of this.lines) if (!this.chatOpen && performance.now() - l.t > 10000) l.el.classList.add('fade');
  }
  render(a: number): void { const g = this.g; if (!g) return; for (const p of this.peers.values()) if (p.avatar && p.dim === this.dim) p.avatar.render(a, g.world); }

  private sendPose(): void {
    const g = this.g!, pl = g.player, b = pl.body;
    const flags = (pl.alive ? 1 : 0) | (pl.creative ? 2 : 0) | (pl.sneaking ? 4 : 0) | (pl.sprinting ? 8 : 0) | (pl.swinging ? 16 : 0) | (g.sleeping ? 32 : 0) | (pl.flying ? 64 : 0) | (pl.vehicle ? 128 : 0);
    const pose: BhPose = { dim: this.dim, x: r2(b.x), y: r2(b.y), z: r2(b.z), yaw: r3(pl.yaw), pitch: r3(pl.pitch), held: pl.heldId(), armor: [36, 37, 38, 39].map((i) => pl.inv[i]?.id ?? null), flags, hp: Math.ceil(pl.health), ...(this.riding ? { ride: [this.riding.nid, r2(this.riding.body.x), r2(this.riding.body.y), r2(this.riding.body.z), r3(this.riding.yaw)] } : {}) };
    this.room.send(BhMsg.Pose, pose);
  }
  private flushEdits(): void { if (this.edits.length) { this.room.send(BhMsg.Edits, { dim: this.dim, e: this.edits }); this.edits = []; } }
  private record(dim: Dim, x: number, y: number, z: number, v: number): void {
    const d = this.dims[dim], k = ckey(x >> 4, z >> 4); let m = d.edits.get(k); if (!m) d.edits.set(k, (m = new Map()));
    m.set((y << 8) | ((z & 15) << 4) | (x & 15), v);
  }
  /** Containers / furnaces / campfires that changed since last time. */
  private scanBe(): void {
    const g = this.g; if (!g) return;
    const d = this.dims[this.dim];
    for (const [key, be] of g.blockEntities) {
      const js = JSON.stringify(be); if (this.sent.get(key) === js) continue;
      this.sent.set(key, js); d.be.set(key, be); this.room.send(BhMsg.Be, { dim: this.dim, key, be });
    }
    for (const key of [...this.sent.keys()]) if (!g.blockEntities.has(key)) { this.sent.delete(key); d.be.delete(key); this.room.send(BhMsg.Be, { dim: this.dim, key, be: null }); }
  }
  private decor(op: 'add' | 'set' | 'del', e: Hanging): void {
    const d = this.dims[this.dim], save = e.save();
    if (op === 'del') d.decor.delete(e.uid); else d.decor.set(e.uid, save);
    this.room.send(BhMsg.Decor, { dim: this.dim, op, nid: e.uid, ...(op === 'del' ? {} : { d: save }) });
  }
  private mobRec(m: Mob): Record<string, unknown> {
    const x = saveCreature(m);
    return { nid: m.nid || rid(), kind: m.kind, pos: [r2(m.body.x), r2(m.body.y), r2(m.body.z)], hp: m.hp, ...(m.held ? { held: m.held } : {}), ...(Object.keys(x).length ? { x } : {}) };
  }
  private dimEntities(): DimEntities {
    const g = this.g!, mobs: Record<string, unknown>[] = [], drops: Record<string, unknown>[] = [];
    for (const e of g.ents.list) {
      if (e.dead || (e.puppet && !this.ridden.has(e.nid))) continue;
      if (e instanceof Mob && e.hp > 0 && e.kind !== 'ender_dragon') mobs.push(this.mobRec(e));
      else if (e instanceof ItemEntity) drops.push({ nid: e.nid, stack: e.stack, pos: [r2(e.body.x), r2(e.body.y), r2(e.body.z)], velocity: [0, 0, 0], age: e.age, delay: e.pickupDelay });
    }
    return { mobs, drops, initialized: [...g.initialized] };
  }
  private saveDim(): void { const g = this.g!; this.room.send(BhMsg.SaveDim, { dim: this.dim, data: this.dimEntities(), ...(this.dim === 'end' ? { dragon: { ...g.dragon } } : {}) }); }

  /** Authority: every mob, item and orb in the dimension. */
  private snapshot(): void {
    const g = this.g!, dim = this.dim;
    if (![...this.peers.values()].some((p) => p.dim === dim)) return;
    const full = this.full || this.n % 80 === 0; this.full = false;
    if (full) this.looks.clear();
    const s: BhSnap = { dim, m: [], i: [], o: [] }, a: Record<string, MobLook> = {}, ia: Record<string, NetStack> = {};
    for (const e of g.ents.list) {
      if (e.dead || (e.puppet && !this.ridden.has(e.nid))) continue;
      const b = e.body;
      if (e instanceof Mob) {
        if (!e.nid) e.nid = rid();
        s.m.push([e.nid, r2(b.x), r2(b.y), r2(b.z), r3(e.yaw), r3(e.headYaw), e.hurtTime, e.deathTime, e.fuse, Math.ceil(e.hp)]);
        const look = lookOf(e), js = JSON.stringify(look); if (this.looks.get(e.nid) !== js) { this.looks.set(e.nid, js); a[e.nid] = look; }
      } else if (e instanceof ItemEntity) {
        if (!e.nid) e.nid = rid();
        s.i.push([e.nid, r2(b.x), r2(b.y), r2(b.z), e.stack.n]);
        const js = e.stack.id; if (this.looks.get(e.nid) !== js) { this.looks.set(e.nid, js); ia[e.nid] = { ...e.stack } as NetStack; }
      } else if (e instanceof XpOrb) { if (!e.nid) e.nid = rid(); s.o.push([e.nid, r2(b.x), r2(b.y), r2(b.z), e.value]); }
    }
    if (Object.keys(a).length) s.a = a; if (Object.keys(ia).length) s.ia = ia;
    if (dim === 'end') s.dragon = { ...g.dragon };
    this.room.send(BhMsg.Snap, s);
  }
  /** Non-authority: bring puppets in line with the authority's snapshot. */
  private applySnap(s: BhSnap): void {
    const g = this.g!, ents = g.ents, h = ents.h;
    if (s.dim !== this.dim || this.authority) return;
    for (const [k, v] of Object.entries(s.a ?? {})) this.lookCache.set(Number(k), v);
    for (const [k, v] of Object.entries(s.ia ?? {})) this.stackCache.set(Number(k), v);
    const seen = new Set<number>();
    for (const row of s.m) {
      const [nid, x, y, z, yaw, headYaw, hurt, death, fuse, hp] = row; seen.add(nid);
      if (nid === this.riding?.nid) continue;
      let e = this.puppets.get(nid) as Mob | undefined; const look = s.a?.[nid];
      if (e && (!(e instanceof Mob) || (look && look.k !== e.kind))) { e.dead = true; this.puppets.delete(nid); e = undefined; }
      if (!e) {
        const lk = look ?? this.lookCache.get(nid); if (!lk) continue;
        e = new Mob(h, lk.k as MobKind, x, y, z); e.puppet = true; e.nid = nid; e.yaw = e.pYaw = yaw; applyLook(e, h, lk); e.leash = null;
        ents.add(e); this.puppets.set(nid, e);
      } else if (look) applyLook(e, h, look);
      e.net = [x, y, z, yaw]; e.netState(h, hurt, death, fuse, hp, headYaw);
    }
    for (const row of s.i) {
      const [nid, x, y, z, n] = row; seen.add(nid);
      let e = this.puppets.get(nid) as ItemEntity | undefined; const st = s.ia?.[nid];
      if (e && (!(e instanceof ItemEntity) || (st && st.id !== e.stack.id))) { e.dead = true; this.puppets.delete(nid); e = undefined; }
      if (!e) { const sc = st ?? this.stackCache.get(nid); if (!sc) continue; e = new ItemEntity(h, { ...(sc as Stack), n }, x, y, z); e.puppet = true; e.nid = nid; ents.add(e); this.puppets.set(nid, e); }
      e.setCount(n); e.net = [x, y, z, 0];
    }
    for (const row of s.o) {
      const [nid, x, y, z, v] = row; seen.add(nid);
      const prev = this.puppets.get(nid); let e = prev instanceof XpOrb ? prev : undefined;
      if (prev && !e) { prev.dead = true; this.puppets.delete(nid); }
      if (!e) { e = new XpOrb(v, x, y, z); e.body.vx = e.body.vy = e.body.vz = 0; e.puppet = true; e.nid = nid; ents.add(e); this.puppets.set(nid, e); }
      if (e.value !== v) { e.value = v; e.resize(); } e.net = [x, y, z, 0];
    }
    for (const [nid, e] of this.puppets) if (!seen.has(nid)) {
      if (e instanceof Mob && e.deathTime > 0) g.particles.smoke(e.body.x, e.body.y + e.body.h / 2, e.body.z, 10, 0.75, 0.4, 0.5);
      e.dead = true; this.puppets.delete(nid);
    }
    if (s.dragon) { g.dragon.hp = s.dragon.hp; g.dragon.defeated = s.dragon.defeated; }
  }
  /** This player now runs the dimension: puppets become real (or the stored creatures load). */
  private adopt(data: DimEntities | undefined): void {
    const g = this.g!, ents = g.ents, h = ents.h, dim = this.dim;
    if (this.adopted === dim && !data) return;
    const recs = new Map<number, Record<string, unknown>>(); for (const r of data?.mobs ?? []) recs.set(Number(r.nid), r);
    const make = (r: Record<string, unknown>, pos?: [number, number, number], hp?: number): void => {
      const p = (pos ?? r.pos) as number[], m = new Mob(h, r.kind as MobKind, p[0], p[1], p[2]);
      loadCreature(m, h, r.x as Record<string, unknown> | undefined); m.hp = hp ?? (r.hp as number) ?? m.hp; if (r.held !== undefined) m.hold(h, (r.held as string) ?? null);
      m.nid = Number(r.nid) || rid(); ents.add(m);
    };
    if (this.puppets.size) {
      for (const [nid, e] of this.puppets) {
        e.dead = true; const b = e.body;
        if (e instanceof Mob) {
          if (e.deathTime > 0) continue;
          const r = recs.get(nid);
          if (r) make({ ...r, kind: e.kind }, [b.x, b.y, b.z], e.hp);
          else { const m = new Mob(h, e.kind, b.x, b.y, b.z); const lk = this.lookCache.get(nid); if (lk) applyLook(m, h, lk); m.hp = e.hp; m.yaw = e.yaw; m.nid = nid; ents.add(m); }
        } else if (e instanceof ItemEntity) { const d = ents.drop({ ...e.stack }, b.x, b.y, b.z, 0, 0, 0, 10); d.nid = nid; }
        else if (e instanceof XpOrb) { const o = ents.add(new XpOrb(e.value, b.x, b.y, b.z)); o.nid = nid; o.body.vx = o.body.vy = o.body.vz = 0; }
      }
      this.puppets.clear();
    } else if (data && this.adopted !== dim) {
      for (const r of data.mobs) if (r.kind && Array.isArray(r.pos)) make(r);
      for (const r of data.drops) { const p = r.pos as number[], st = r.stack as Stack; if (!st || !p) continue; const d = ents.drop({ ...st }, p[0], p[1], p[2], 0, 0, 0, Number(r.delay) || 0); d.age = Number(r.age) || 0; d.nid = Number(r.nid) || rid(); }
    }
    for (const k of data?.initialized ?? []) g.initialized.add(k);
    this.adopted = dim; this.full = true;
    for (const m of this.pending.splice(0)) this.fromPeer(m, this.sid);
  }
  /** Lost the dimension to someone else: their puppets will arrive. */
  private demote(): void {
    const g = this.g!; this.adopted = null;
    for (const e of g.ents.list) if (!e.puppet && (e instanceof Mob || (e instanceof ItemEntity) || e instanceof XpOrb)) e.dead = true;
  }

  /** Authority: a request from another player (or our own, queued before we took over). */
  private fromPeer(m: ToAuth, from: string): void {
    const g = this.g!, ents = g.ents, h = ents.h, proxy = from === this.sid ? null : this.peers.get(from)?.proxy ?? null;
    if (m.kind === 'drop') { ents.drop(m.stack as Stack, m.x, m.y, m.z, m.vx, m.vy, m.vz, m.delay); return; }
    if (m.kind === 'xp') { ents.xp(m.x, m.y, m.z, m.n); return; }
    if (m.kind === 'unride') {
      const mob = ents.byNid(m.nid);
      if (mob instanceof Mob && this.ridden.get(m.nid) === from) {
        this.ridden.delete(m.nid); mob.puppet = false; mob.rider = false; mob.net = null;
        if (m.dead) { mob.dead = true; return; }
        const p = m.rec.pos as number[]; loadCreature(mob, h, m.rec.x as Record<string, unknown> | undefined); mob.hp = Number(m.rec.hp) || mob.hp; if (p) { mob.body.set(p[0], p[1], p[2]); mob.body.vx = mob.body.vy = mob.body.vz = 0; }
      }
      return;
    }
    if (m.kind === 'spawn') { const r = m.rec, p = r.pos as number[]; if (!p || !r.kind) return; const mob = new Mob(h, r.kind as MobKind, p[0], p[1], p[2]); loadCreature(mob, h, r.x as Record<string, unknown> | undefined); mob.hp = Number(r.hp) || mob.hp; if (r.held) mob.hold(h, r.held as string); ents.add(mob); return; }
    const mob = ents.byNid(m.nid); if (!(mob instanceof Mob)) { if (m.kind === 'use' && proxy) this.toPeer(from, { kind: 'used', req: m.req, fx: [] }); return; }
    // Someone is riding it: hits go to the rider's copy; clicks wait until they get off.
    const rider = mob.puppet ? this.ridden.get(mob.nid) : undefined;
    if (mob.puppet) {
      if (m.kind === 'hit' && rider) { if (rider === this.sid) this.fromAuth({ kind: 'mobhit', nid: mob.nid, dmg: m.dmg, fx: m.fx, fz: m.fz, kb: m.kb }); else this.toPeer(rider, { kind: 'mobhit', nid: mob.nid, dmg: m.dmg, fx: m.fx, fz: m.fz, kb: m.kb }); }
      if (m.kind === 'use') this.toPeer(from, { kind: 'used', req: m.req, fx: [] });
      return;
    }
    this.focus = proxy;
    try {
      if (m.kind === 'hit') {
        if (mob.hurt(h, m.dmg, m.fx, m.fz, m.kb)) { if (m.byPlayer) { mob.lastPlayerHit = mob.age; mob.looting = m.looting; } if (m.fire > 0) mob.ignite(m.fire); }
      } else if (m.kind === 'use') {
        const fx: UseEffect[] = []; let held = m.held ? ({ ...m.held } as unknown as Stack) : null;
        const api: Interactor = {
          held: () => held, creative: m.creative, sneaking: m.sneaking,
          consume: () => { fx.push({ k: 'consume' }); if (held && !m.creative) { held.n--; if (held.n <= 0) held = null; } },
          replaceHeld: (s) => { fx.push({ k: 'replace', s: s as NetStack }); held = s; }, give: (s) => fx.push({ k: 'give', s: { ...s } as NetStack }),
          wear: (n) => fx.push({ k: 'wear', n }), swing: () => fx.push({ k: 'swing' }), actionbar: (t) => fx.push({ k: 'bar', t }),
          // The rider drives the mount while on it; we draw it from their position.
          mount: (v) => { if (this.ridden.has(v.nid)) return; fx.push({ k: 'mount', nid: v.nid, rec: this.mobRec(v) }); v.puppet = true; v.rider = true; v.net = [v.body.x, v.body.y, v.body.z, v.yaw]; this.ridden.set(v.nid, from); },
          trade: (v) => this.toPeer(from, { kind: 'trade', nid: v.nid, title: v.kind === 'wandering_trader' ? 'Wandering Trader' : (v.prof ?? 'villager').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), villager: v.kind === 'villager', level: v.vlevel, xp: v.vxp, offers: v.offers }),
        };
        interactMob(mob, h, api);
        this.toPeer(from, { kind: 'used', req: m.req, fx });
      } else if (m.kind === 'trade') {
        const o = mob.offers[m.idx]; if (o) completeTrade(mob, o, h);
      }
    } finally { this.focus = null; }
  }
  /** Our projectiles, falling blocks and lit TNT, for everyone else in the dimension to see. */
  private streamGhosts(): void {
    const g = this.g!, dim = this.dim, others = [...this.peers.values()].some((p) => p.dim === dim);
    const add: (number | string)[][] = [], mv: number[][] = [], rm: number[] = [], live = new Set<Entity>();
    for (const e of g.ents.list) {
      if (e.dead || e.puppet || e instanceof Ghost) continue;
      const kind = ghostOf(e); if (!kind) continue;
      live.add(e); const b = e.body; let o = this.owned.get(e);
      if (!o) { o = { id: this.ghostId++, x: b.x, y: b.y, z: b.z, vy: b.vy }; this.owned.set(e, o); add.push([o.id, kind.t, kind.look, r2(b.x), r2(b.y), r2(b.z), r3(b.vx), r3(b.vy), r3(b.vz)]); continue; }
      if (Math.abs(b.x - o.x) + Math.abs(b.y - o.y) + Math.abs(b.z - o.z) > 0.02 || Math.abs(b.vy - o.vy) > 0.02) { o.x = b.x; o.y = b.y; o.z = b.z; o.vy = b.vy; mv.push([o.id, r2(b.x), r2(b.y), r2(b.z), r3(b.vx), r3(b.vy), r3(b.vz)]); }
    }
    for (const [e, o] of this.owned) if (!live.has(e)) { rm.push(o.id); this.owned.delete(e); }
    if (others && (add.length || mv.length || rm.length)) this.room.send(BhMsg.Fx, { dim, k: 'ents', ...(add.length ? { add } : {}), ...(mv.length ? { mv } : {}), ...(rm.length ? { rm } : {}) });
  }
  /** Someone left or changed dimension: their ghosts go, and a mount they rode is ours again. */
  private dropPeer(sid: string): void {
    for (const [k, gh] of this.ghosts) if (k.startsWith(`${sid}:`)) { gh.kill(); this.ghosts.delete(k); }
    for (const [nid, by] of this.ridden) if (by === sid) { this.ridden.delete(nid); const m = this.g?.ents.byNid(nid); if (m instanceof Mob) { m.puppet = false; m.rider = false; m.net = null; } }
    for (const [k, by] of this.locks) if (by === sid) this.locks.delete(k);
  }
  /** What the authority sent this player. */
  private fromAuth(m: ToPeer): void {
    const g = this.g!, pl = g.player;
    if (m.kind === 'hurt') pl.hurt(m.n, m.fx, m.fz, m.cause);
    else if (m.kind === 'give') { const st = m.stack as Stack, left = pl.give({ ...st }); if (left > 0) g.ents.drop({ ...st, n: left }, pl.body.x, pl.body.y + 1, pl.body.z); else g.sound.play('pop', undefined, undefined, undefined, 0.3, 1.4 + Math.random() * 0.6); }
    else if (m.kind === 'xp') { if (!pl.xpPickup(m.n)) pl.addXp(m.n); }
    else if (m.kind === 'ignite') pl.ignite(m.ticks);
    else if (m.kind === 'used') {
      const slot = this.uses.get(m.req); this.uses.delete(m.req); if (slot !== undefined) pl.applyUse(slot, m.fx as { k: string; s?: Stack; n?: number; t?: string }[]);
      for (const f of m.fx) if (f.k === 'mount') {
        // Our turn to drive it: the puppet becomes a real mount with its full state.
        const e = this.puppets.get(f.nid); if (!(e instanceof Mob)) continue;
        this.puppets.delete(f.nid); loadCreature(e, g.ents.h, f.rec.x as Record<string, unknown> | undefined); e.hp = Number(f.rec.hp) || e.hp;
        e.puppet = false; e.net = null; e.leash = null; this.riding = e; pl.mount(e);
      }
    }
    else if (m.kind === 'mobhit') { const e = this.riding; if (e && e.nid === m.nid) e.hurt(g.ents.h, m.dmg, m.fx, m.fz, m.kb); }
    else if (m.kind === 'trade') {
      const offers = m.offers as Offer[], nid = m.nid;
      g.screens.trade({ title: m.title, villager: m.villager, level: () => m.level, xp: () => m.xp, offers: () => offers, price: (o) => price(o), covers, done: (o) => { o.uses++; this.toAuth({ kind: 'trade', nid, idx: offers.indexOf(o) }); } });
      g.sound.play('villager_trade', pl.body.x, pl.body.y, pl.body.z, 0.8);
    }
  }

  private handle(type: string, msg: unknown): void {
    const g = this.g!;
    switch (type) {
      case BhMsg.Peer: {
        const p = msg as BhPeer, cur = this.peers.get(p.sid);
        if (cur) { cur.name = p.name; if (cur.dim !== p.dim) { cur.dim = p.dim; cur.avatar?.dispose(); cur.avatar = undefined; cur.proxy = undefined; this.dropPeer(p.sid); } }
        else this.peers.set(p.sid, { ...p });
        this.drawTab(); break;
      }
      case BhMsg.Gone: { const sid = (msg as { sid: string }).sid, p = this.peers.get(sid); p?.avatar?.dispose(); this.peers.delete(sid); this.dropPeer(sid); g.gone?.(sid); this.drawTab(); break; }
      case BhMsg.Auth: {
        const a = msg as BhAuth, was = this.auth[a.dim] === this.sid; this.auth[a.dim] = a.sid;
        if (a.dim !== this.dim) break;
        if (a.sid === this.sid) this.adopt(a.data ?? { mobs: [], drops: [], initialized: [] });
        else if (was) this.demote();
        this.flushPending(); break;
      }
      case BhMsg.Pose: {
        const p = msg as BhPose & { sid: string }, peer = this.peers.get(p.sid); if (!peer) break;
        peer.at = { dim: p.dim, pos: [p.x, p.y, p.z], alive: !!(p.flags & 1) };
        if (peer.dim !== p.dim) { peer.dim = p.dim; peer.avatar?.dispose(); peer.avatar = undefined; peer.proxy = undefined; }
        if (p.dim !== this.dim) break;
        if (!peer.avatar) peer.avatar = new Avatar(g.r, peer.pid, peer.name);
        if (peer.avatar.pose && p.hp < peer.avatar.pose.hp) peer.avatar.hurt = 10;
        peer.avatar.set(p); (peer.proxy ??= new Proxy(this, peer.sid)).set(p);
        // Their mount (they drive it; we run everything else and show it to the rest).
        if (p.ride && this.authority) {
          const m = g.ents.byNid(p.ride[0]);
          if (m instanceof Mob && !this.ridden.has(m.nid) && !m.puppet) { this.ridden.set(m.nid, p.sid); m.puppet = true; m.rider = true; }
          if (m instanceof Mob && this.ridden.get(m.nid) === p.sid) m.net = [p.ride[1], p.ride[2], p.ride[3], p.ride[4]];
        }
        break;
      }
      case BhMsg.Edits: {
        const m = msg as { dim: Dim; e: number[] }, here = m.dim === this.dim, me = g.player.body;
        for (let i = 0; i < m.e.length; i += 4) {
          const x = m.e[i], y = m.e[i + 1], z = m.e[i + 2], v = m.e[i + 3];
          this.record(m.dim, x, y, z, v);
          if (!here) continue;
          const old = g.world.get(x, y, z);
          g.world.applyRemote(x, y, z, v);
          // Someone broke or placed a block nearby: show and play it.
          if (old !== v && Math.abs(x - me.x) < 40 && Math.abs(z - me.z) < 40 && g.world.chunk(x >> 4, z >> 4)) {
            const oid = old >> 4, nid = v >> 4;
            if (oid && !nid && !isWaterlike(oid) && oid !== B.lava && oid !== B.fire) { g.particles.blockBreak(x, y, z, old); g.sound.block(blockSound(oid), 'break', x + 0.5, y + 0.5, z + 0.5); }
            else if (!oid && nid && !isWaterlike(nid) && nid !== B.lava && nid !== B.fire) g.sound.block(blockSound(nid), 'place', x + 0.5, y + 0.5, z + 0.5);
          }
        }
        break;
      }
      case BhMsg.Be: {
        const m = msg as { dim: Dim; key: string; be: Record<string, unknown> | null }, d = this.dims[m.dim];
        if (m.be) d.be.set(m.key, m.be); else d.be.delete(m.key);
        if (m.dim !== this.dim) break;
        const bes = g.blockEntities;
        if (!m.be) { bes.delete(m.key); this.sent.delete(m.key); if (this.held?.includes(m.key)) g.screens.close(); break; }
        const cur = bes.get(m.key) as unknown as Record<string, unknown> | undefined;
        if (cur && cur.type === m.be.type) { for (const [k, v] of Object.entries(m.be)) { const c = cur[k]; if (Array.isArray(c) && Array.isArray(v)) c.splice(0, c.length, ...v); else cur[k] = v; } d.be.set(m.key, cur); }
        else bes.set(m.key, m.be as unknown as BlockEntity);
        const be = bes.get(m.key)!; this.sent.set(m.key, JSON.stringify(be));
        if (be.type === 'campfire' && be.slots.some((s) => s)) {
          const [x, y, z] = m.key.split(',').map(Number), key = m.key;
          if (!g.ents.list.some((e) => e instanceof CampfireFood && !e.dead && e.x === x && e.y === y && e.z === z)) g.ents.add(new CampfireFood(g.ents.h, x, y, z, () => { const b = g.blockEntities.get(key); return b?.type === 'campfire' ? b : undefined; }));
        }
        break;
      }
      case BhMsg.Decor: {
        const m = msg as { dim: Dim; op: string; nid: string; d?: DecorSave }, d = this.dims[m.dim];
        if (m.op === 'del') d.decor.delete(m.nid); else if (m.d) d.decor.set(m.nid, m.d);
        if (m.dim !== this.dim) break;
        for (const e of g.ents.list) if (e instanceof Hanging && e.uid === m.nid) e.dead = true;
        if (m.op !== 'del' && m.d) loadHanging(g.ents, [{ ...m.d, id: m.nid }]);
        break;
      }
      case BhMsg.Snap: this.applySnap(msg as BhSnap); break;
      case BhMsg.Resync: this.full = true; break;
      case BhMsg.ToAuth: { const m = msg as ToAuth & { from: string; dim: Dim }; if (m.dim === this.dim && this.authority) this.fromPeer(m, m.from); break; }
      case BhMsg.ToPeer: this.fromAuth(msg as ToPeer); break;
      case BhMsg.Fx: {
        const f = msg as BhFx; if (f.dim !== this.dim) break;
        if (f.k === 'boom') { g.particles.explosion(f.x, f.y, f.z, f.p); g.sound.play('explode', f.x, f.y, f.z, 1, 0.9); g.blastPlayer(f.x, f.y, f.z, f.p); }
        else if (f.k === 'site') g.site?.(f.from ?? '', { slot: f.slot, kind: f.kind as SiteMsg['kind'], x: f.x, z: f.z });
        else if (f.k === 'bolt') { const l = new Lightning(g.ents, f.x, f.y, f.z, true); this.bolts.add(l); g.ents.add(l); }
        else if (f.k === 'ents') {
          const from = f.from ?? '';
          for (const a of f.add ?? []) { const [id, t, look, x, y, z, vx, vy, vz] = a as [number, GhostKind, string | number, number, number, number, number, number, number]; const k = `${from}:${id}`; this.ghosts.get(k)?.kill(); const gh = new Ghost(g.ents.h, t, look, x, y, z, vx, vy, vz); this.ghosts.set(k, gh); g.ents.add(gh); }
          for (const [id, x, y, z, vx, vy, vz] of f.mv ?? []) this.ghosts.get(`${from}:${id}`)?.setMove(x, y, z, vx, vy, vz);
          for (const id of f.rm ?? []) { const k = `${from}:${id}`; this.ghosts.get(k)?.kill(); this.ghosts.delete(k); }
        }
        break;
      }
      case BhMsg.Pvp: {
        const m = msg as { dmg: number; fx: number; fz: number; fire: number; cause: string; by: string };
        const pl = g.player; if (!pl.alive) break;
        pl.hurt(m.dmg, m.fx, m.fz, `${m.cause === 'arrow' ? 'arrow' : 'player'}:${m.by}`); if (m.fire > 0) pl.ignite(m.fire);
        break;
      }
      case BhMsg.Locked: {
        const m = msg as { ok: boolean; keys: string[]; by?: string }, o = this.opening;
        if (!o || o.keys.join() !== m.keys.join()) break;
        this.opening = null;
        if (!m.ok) { g.hud.actionbar(`${m.by ?? 'Someone'} is using this`, 2); break; }
        if (this.held) this.screenClosed();
        this.held = m.keys; for (const k of m.keys) this.locks.set(`${this.dim}|${k}`, this.sid);
        o.open();
        if (!g.screens.open) this.screenClosed();
        break;
      }
      case BhMsg.Locks: { const m = msg as { dim: Dim; keys: string[]; sid: string | null }; for (const k of m.keys) { if (m.sid) this.locks.set(`${m.dim}|${k}`, m.sid); else this.locks.delete(`${m.dim}|${k}`); } break; }
      case BhMsg.Chat: { const m = msg as { name: string; text: string }; this.line(`&lt;${esc(m.name)}&gt; ${esc(m.text)}`); break; }
      case BhMsg.System: this.line(`<span class="sys">${esc((msg as { text: string }).text)}</span>`); break;
      case BhMsg.Clock: { const c = msg as { ticks: number; raining: boolean; thunder: boolean }; g.clock(c.ticks, c.raining, c.thunder); break; }
      case BhMsg.Morning: g.morning((msg as { ticks: number }).ticks); break;
      case BhMsg.Error: g.hud.actionbar(String((msg as { msg?: string }).msg ?? 'Realm error'), 4); break;
    }
  }
  private flushPending(): void {
    const a = this.auth[this.dim]; if (!a || !this.pending.length) return;
    if (a === this.sid) for (const m of this.pending.splice(0)) this.fromPeer(m, this.sid);
    else for (const m of this.pending.splice(0)) this.room.send(BhMsg.ToAuth, { ...m, dim: this.dim });
  }
  /** Initial sync after attach: if nobody runs our dimension yet, the server will name us shortly. */
  private sync(): void { this.drawTab(); this.line(`<span class="sys">Joined ${esc(this.welcome.realm.name)} — T to chat, Tab for players</span>`); }

  // ── Chat and player list ────────────────────────────────────────────────────────────────────────
  /** A line in our own chat only (command replies). */
  print(html: string): void { this.line(html); }
  private line(html: string): void {
    const el = document.createElement('div'); el.innerHTML = html; this.logEl.append(el); this.lines.push({ el, t: performance.now() });
    while (this.lines.length > 60) this.lines.shift()!.el.remove();
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }
  openChat(prefix = ''): void {
    if (this.chatOpen || !this.g) return;
    this.chatOpen = true; this.g.releaseMouse(); this.chatEl.classList.add('open'); this.input.hidden = false; this.input.value = prefix;
    setTimeout(() => this.input.focus(), 0);
    for (const l of this.lines) l.el.classList.remove('fade');
  }
  closeChat(): void { if (!this.chatOpen) return; this.chatOpen = false; this.input.blur(); this.input.hidden = true; this.chatEl.classList.remove('open'); for (const l of this.lines) l.t = performance.now() - 5000; this.g?.lock(); }
  showTab(on: boolean): void { this.tabEl.hidden = !on; if (on) this.drawTab(); }
  private drawTab(): void {
    if (this.tabEl.hidden) return;
    const w = this.welcome.realm, names = [this.profile.name, ...[...this.peers.values()].map((p) => p.name)];
    this.tabEl.innerHTML = `<b>${esc(w.name)}</b><small>Realm code ${w.id} · owner ${esc(w.ownerName)}${this.lan ? ' · LAN' : ''} · PvP ${this.pvp ? 'on' : 'off'}</small>${names.map((n) => `<div>${esc(n)}</div>`).join('')}`;
  }
}

const blockSound = (id: number): string => defs[id]?.sound ?? 'stone';
