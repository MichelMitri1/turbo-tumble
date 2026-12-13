/**
 * Natural disasters that happen at a place: tornadoes, volcanoes, floods and tsunamis, sinkholes,
 * avalanches and landslides, wildfires, heatwaves, acid rain, locust swarms and lightning storms.
 * (Sky-wide ones, the blood moon, eclipse and aurora, are drawn here too; their rules live in main.)
 *
 * When `weather.ts` schedules one, the player gets a *site*: a point snapped to a 32-block grid
 * near where they stood when it began. Where the tornado runs, the volcano rises or the sinkhole
 * opens follows from the world seed, the slot and that point, so every client draws the same thing.
 * In a realm each player tells the others their site (Fx 'site'). Only the site's *editor* (its
 * owner, or the lowest session id when two players share one) changes blocks; those edits reach
 * everyone as ordinary block edits. Mobs and items are pushed by the dimension's authority, and
 * every client handles its own player.
 */
import * as T from 'three';
import { B, defs, mk, isLeaves, isLog } from './blocks';
import { H, SEA, type World } from './world';
import { Mob, ItemEntity, type Entities } from './entities';
import { rnd, LOCATED, type WeatherKind, type Scheduled } from './weather';
import type { Player } from './player';
import type { Particles } from './render/particles';
import type { Renderer } from './render/renderer';
import type { Sound } from './audio';

export interface SiteMsg { slot: number; kind: WeatherKind; x: number; z: number }
export interface DisasterHost {
  readonly world: World; readonly ents: Entities; readonly player: Player;
  particles: Particles; sound: Sound; r: Renderer;
  /** Our session id in a realm ('' alone). */
  me(): string;
  /** May move mobs and items: singleplayer, or this dimension's authority. */
  authority(): boolean;
  /** Tell the others in a realm where our disaster is. */
  send?(m: SiteMsg): void;
  /** Call a lightning bolt down onto the highest block at x, z. */
  strike(x: number, z: number): void;
  raining(): boolean;
  /** Blocks a disaster must leave alone (chests and other containers). */
  keep?(x: number, y: number, z: number): boolean;
  /** A real explosion (lava bombs, meteorites): breaks blocks and hurts everyone near, no drops. */
  explode?(x: number, y: number, z: number, power: number): void;
  /** Hurl a block: it flies, hits whoever is in the way and lands as a block (false: too many in the air). */
  fling?(x: number, y: number, z: number, v: number, vx: number, vy: number, vz: number): boolean;
  /** Seconds the active-bar line shows. */
  actionbar(text: string, seconds?: number): void;
}

interface Site extends SiteMsg {
  owner: string; heard: number; sent: number;
  mesh?: T.Mesh;
  /** The editor's working state (fires burning, water placed…), kind-specific. */
  st: Record<string, unknown>;
}

const TAU = Math.PI * 2;
const isPlant = (id: number): boolean => defs[id].shape === 'cross' || defs[id].shape === 'crop';
const CROPS = new Set([B.wheat, B.carrots, B.potatoes, B.beetroots]);
const soft = (id: number): boolean => id === 0 || isPlant(id) || id === B.snow || isLeaves(id) || defs[id].replaceable === true;
/** What a flood, a slide or a twister smashes (not stone, metal or anything harder). */
export const weak = (id: number): boolean => id !== 0 && id !== B.bedrock && defs[id].shape !== 'fluid' && id !== B.fire && defs[id].tool !== 'pickaxe' && defs[id].hardness >= 0 && defs[id].hardness < 2.6;
/** The tsunami: half its width, when it sets out and how long it takes to come ashore and run inland. */
const WW = 140, WAVE0 = 60, WAVET = 240, THICK = 7;
/** Half the width of an avalanche or landslide. */
const SLIDE_W = 56;
const burnable = (id: number): boolean => id !== 0 && (!!defs[id].flammable || isLeaves(id) || isLog(id) || isPlant(id) || id === B.grass || id === B.hay_block);

export class Disasters {
  sites = new Map<string, Site>();
  /** How close the player is to their own disaster (0 … 1, scales its sky and fog), and camera shake. */
  near = 0; shake = 0;
  private ticks = 0; private age = 0; private dur = 1; private k = 0;
  private aurora?: T.Mesh; private storm?: T.Mesh;
  private lastKind: WeatherKind | null = null;
  constructor(private h: DisasterHost) {}

  /** A site message from another player in a realm. */
  heard(from: string, m: SiteMsg): void {
    if (!from || from === this.h.me()) return;
    const o = this.sites.get(from);
    if (o && o.slot === m.slot && o.x === m.x && o.z === m.z && o.kind === m.kind) { o.heard = this.ticks; return; }
    if (o) this.remove(from);
    this.sites.set(from, { ...m, owner: from, heard: this.ticks, sent: 0, st: {} });
  }
  /** A player left. */
  drop(sid: string): void { this.remove(sid); }
  clear(): void { for (const k of [...this.sites.keys()]) this.remove(k); }
  /** The banner line, where a site changes the wording (a flood next to the sea is a tsunami). */
  text(kind: WeatherKind): string | null {
    const s = this.sites.get(this.h.me() || 'me');
    if (kind === 'flood' && s?.kind === 'flood' && this.flood(s).wave) return 'TSUNAMI! A wall of water is coming in off the sea — get to high ground NOW';
    return null;
  }

  private remove(owner: string): void {
    const s = this.sites.get(owner); if (!s) return;
    if (s.mesh) { s.mesh.removeFromParent(); s.mesh.geometry.dispose(); (s.mesh.material as T.Material).dispose(); }
    // The editor puts out its own fires and drains its own water if the event is cut short.
    if (s.st.wall) for (const l of (s.st.wall as Map<number, number[]>).values()) this.unfake(l);
    if (s.st.kept) this.unfake(s.st.kept as number[]);
    const fires = s.st.fires as Map<string, number> | undefined;
    if (fires) for (const key of fires.keys()) { const [x, y, z] = key.split(',').map(Number); if (this.h.world.id(x, y, z) === B.fire) this.h.world.set(x, y, z, 0); }
    this.sites.delete(owner);
  }
  private R(s: SiteMsg, n: number): number { return rnd(this.h.world.seed ^ Math.imul(s.x | 0, 73856093) ^ Math.imul(s.z | 0, 19349663), s.slot * 1013 + n); }
  /** Highest non-air block in a column. */
  private top(x: number, z: number): number {
    const w = this.h.world; let y = Math.min(H - 2, w.gen.column(x, z).h + 24);
    while (y > 1 && w.get(x, y, z) === 0) y--;
    return y;
  }
  /** Highest block of real ground (not leaves, logs, plants, snow layers or water). */
  private ground(x: number, z: number): number {
    const w = this.h.world; let y = this.top(x, z);
    while (y > 1) { const id = w.id(x, y, z); if (id === 0 || isLeaves(id) || isLog(id) || isPlant(id) || id === B.snow || id === B.water || id === B.fire) y--; else break; }
    return y;
  }
  /** Two players standing together share one site: the one with the lowest id runs (and draws) it. */
  private canon(s: Site): boolean {
    for (const o of this.sites.values()) if (o !== s && o.slot === s.slot && o.kind === s.kind && o.x === s.x && o.z === s.z && o.owner < s.owner) return false;
    return true;
  }
  /** Changes this site's blocks. */
  private editor(s: Site): boolean { return s.owner === (this.h.me() || 'me') && this.canon(s); }
  /** One of the players sharing this site is us. */
  private ours(s: Site): boolean { const me = this.h.me() || 'me'; for (const o of this.sites.values()) if (o.owner === me && o.slot === s.slot && o.kind === s.kind && o.x === s.x && o.z === s.z) return true; return false; }
  private set(x: number, y: number, z: number, v: number): void { const w = this.h.world; if (y > 0 && y < H - 1 && w.ready(x, z) && w.get(x, y, z) !== v) w.set(x, y, z, v); }
  private pb() { return this.h.player.body; }
  private exposed(): boolean { const b = this.pb(); return this.h.world.sky(Math.floor(b.x), Math.floor(Math.min(H - 1, b.y + 1.7)), Math.floor(b.z)) === 15; }
  private canMove(): boolean { const p = this.h.player; return p.alive && !p.creative; }
  /** Mobs (not puppets) and items the authority may push. */
  private bodies(): (Mob | ItemEntity)[] {
    if (!this.h.authority()) return [];
    return this.h.ents.list.filter((e): e is Mob | ItemEntity => !e.dead && !e.puppet && ((e instanceof Mob && e.kind !== 'ender_dragon' && e.deathTime === 0) || e instanceof ItemEntity));
  }

  // ── Per tick ───────────────────────────────────────────────────────────────────────────────────
  tick(wx: { kind: WeatherKind; k: number } | null, s: Scheduled | null): void {
    const h = this.h, me = h.me() || 'me'; this.ticks++;
    this.near = 0; this.shake = 0;
    if (h.world.dim !== 'overworld') { this.clear(); this.lastKind = null; return; }
    if (s) { this.age = s.age; this.dur = s.dur; this.k = s.k; }
    // Our own site.
    let own = this.sites.get(me);
    if (wx && s && LOCATED.has(wx.kind)) {
      if (!own || own.slot !== s.slot || own.kind !== wx.kind) {
        if (own) this.remove(me);
        const b = this.pb();
        own = { slot: s.slot, kind: wx.kind, x: Math.round(b.x / 32) * 32, z: Math.round(b.z / 32) * 32, owner: me, heard: this.ticks, sent: -999, st: {} };
        this.sites.set(me, own);
      }
      if (h.send && this.ticks - own.sent >= 100) { own.sent = this.ticks; h.send({ slot: own.slot, kind: own.kind, x: own.x, z: own.z }); }
    } else if (own) this.remove(me);
    for (const [k, site] of this.sites) if (k !== me && (!s || site.slot !== s.slot || this.ticks - site.heard > 400)) this.remove(k);
    if (!s) { this.lastKind = wx?.kind ?? null; return; }
    for (const site of this.sites.values()) if (this.canon(site)) this.run(site, this.editor(site), this.ours(site));
    // Sky-wide events.
    if (wx && wx.kind !== this.lastKind) {
      if (wx.kind === 'bloodmoon') h.sound.play('omen', undefined, undefined, undefined, 0.9);
      if (wx.kind === 'aurora') h.sound.play('shimmer', undefined, undefined, undefined, 0.6);
    }
    if (wx?.kind === 'aurora' && this.canMove() && this.exposed() && this.ticks % 60 === 0 && h.player.health < 20) { h.player.health = Math.min(20, h.player.health + 1); h.particles.hearts(this.pb().x, this.pb().y + 1.9, this.pb().z, 1); }
    if (wx?.kind === 'aurora' && this.ticks % 260 === 0) h.sound.play('shimmer', undefined, undefined, undefined, 0.35 * wx.k);
    this.lastKind = wx?.kind ?? null;
  }

  private run(s: Site, ed: boolean, mine: boolean): void {
    const age = this.age, k = this.k;
    switch (s.kind) {
      case 'tornado': return this.tornado(s, age, k, ed);
      case 'volcano': return this.volcano(s, age, ed, mine);
      case 'flood': return this.floodTick(s, age, k, ed, mine);
      case 'sinkhole': return this.sinkhole(s, age, ed, mine);
      case 'avalanche': case 'landslide': return this.slide(s, age, ed, mine);
      case 'wildfire': return this.wildfire(s, age, k, ed, mine);
      case 'locusts': return this.locusts(s, age, k, ed, mine);
      case 'heatwave': if (mine) { this.near = 1; this.heatwave(s, k, ed); } return;
      case 'acid': if (mine) { this.near = 1; this.acid(k, ed); } return;
      case 'lightning': if (mine) { this.near = 1; if (ed) this.lightning(s, age, k); } return;
      default: return;
    }
  }

  // ── Tornado ────────────────────────────────────────────────────────────────────────────────────
  /** Where the funnel is: it crosses 140 blocks, passing right over the site's point halfway through. */
  private funnel(s: SiteMsg, age: number): [number, number] {
    const a = this.R(s, 1) * TAU, dx = Math.cos(a), dz = Math.sin(a), off = (this.R(s, 2) - 0.5) * 6 + Math.sin(age * 0.02) * 4, L = 140, t = age / this.dur;
    return [s.x + dx * L * (t - 0.5) - dz * off, s.z + dz * L * (t - 0.5) + dx * off];
  }
  private tornado(s: Site, age: number, k: number, ed: boolean): void {
    const h = this.h, w = h.world, [cx, cz] = this.funnel(s, age), gx = Math.floor(cx), gz = Math.floor(cz);
    if (!w.ready(gx, gz)) return;
    const base = this.ground(gx, gz) + 1, b = this.pb(), d = Math.hypot(b.x - cx, b.z - cz);
    if (this.ours(s)) this.near = Math.max(this.near, Math.min(1, 1.3 - d / 150));
    this.shake = Math.max(this.shake, d < 60 ? 0.07 * k * (1 - d / 60) : 0);
    // A wall of dust round the foot of the funnel, and everything it has picked up whirling up inside it.
    if (d < 240) {
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * TAU, r = 2 + Math.random() * 9, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, sp = 10 + Math.random() * 7;
        h.particles.puff(x, base + Math.random() * 4, z, -Math.sin(a) * sp + Math.cos(a) * 2, 3 + Math.random() * 7, Math.cos(a) * sp + Math.sin(a) * 2, 1.2 + Math.random(), 2 + Math.random() * 3, 0.28, 0.26, 0.23, 0.8);
      }
      const v = w.get(gx, base - 1, gz) || mk(B.dirt);
      for (let i = 0; i < 9; i++) { const a = Math.random() * TAU, y = base + Math.random() * 45, r = 1.5 + (y - base) * 0.45; h.particles.chunk(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r, i % 3 ? v : mk(i % 2 ? B.oak_leaves : B.oak_log), -Math.sin(a) * 16, 5 + Math.random() * 8, Math.cos(a) * 16, 1.5, 0.3 + Math.random() * 0.5, 2); }
    }
    if (this.ticks % 35 === 0) h.sound.play('tornado', cx, base + 4, cz, 2.4 * k);
    // Suck in, spin round, hurl high into the air and throw out: you, mobs, dropped items.
    const pull = (body: { x: number; y: number; z: number; vx: number; vy: number; vz: number }, weight: number, cover: number): number => {
      const rx = body.x - cx, rz = body.z - cz, dist = Math.hypot(rx, rz) || 0.01;
      const peak = Math.min(H - 6, base + 75);
      if (dist > 42 || body.y > peak + 4) return 99;
      const f = Math.pow(1 - dist / 42, 0.7) * k * cover / weight, ux = rx / dist, uz = rz / dist;
      body.vx += -ux * 0.06 * f - uz * 0.09 * f; body.vz += -uz * 0.06 * f + ux * 0.09 * f;
      // Close in, it plucks you off your feet and drags you towards the funnel.
      if (dist < 26 && dist >= 10 && body.y < peak) { body.vy = Math.max(body.vy, 0.16 * f); body.vx -= ux * 0.05 * f; body.vz -= uz * 0.05 * f; }
      if (dist < 10) {
        // Up, up, whirling round the funnel — right to the top of it — and then thrown out.
        if (body.y < peak) { body.vy = Math.max(body.vy, 0.85 * k * cover / weight); const t = 0.55 * cover; body.vx = body.vx * 0.6 - uz * t - ux * 0.08; body.vz = body.vz * 0.6 + ux * t - uz * 0.08; }
        else { body.vx += ux * 1.5 * cover; body.vz += uz * 1.5 * cover; body.vy = 0.5; }
      }
      return dist;
    };
    if (this.canMove() && !h.player.flying) {
      const dist = pull(b, 1, this.exposed() ? 1 : 0.3);
      // Flying debris.
      if (dist < 10 && this.ticks % 10 === 0) h.player.hurt(2, cx, cz, 'tornado');
    }
    for (const e of this.bodies()) { const dist = pull(e.body, e instanceof Mob ? 1.2 : 0.7, 1); if (e instanceof Mob && dist < 10 && this.ticks % 10 === 0) e.hurt(h.ents.h, 2, cx, cz, 0); }
    // Rip up whatever it passes over: trees, plants, buildings, and the topsoil at its core.
    if (ed) for (let i = 0; i < 16; i++) {
      const a = Math.random() * TAU, r = Math.random() * 8.5, x = Math.floor(cx + Math.cos(a) * r), z = Math.floor(cz + Math.sin(a) * r);
      if (!w.ready(x, z)) continue;
      const y = this.top(x, z), v = w.get(x, y, z), id = v >> 4;
      if (!weak(id) || this.h.keep?.(x, y, z)) continue;
      const earth = id === B.dirt || id === B.sand || id === B.gravel || id === B.coarse_dirt || id === B.grass;
      if (earth && (r > 4 || y < w.gen.column(x, z).h)) { if (id === B.grass) this.set(x, y, z, mk(B.dirt)); continue; }
      this.set(x, y, z, 0);
      // Sucked up into the funnel and hurled out far away.
      const rx = x + 0.5 - cx, rz = z + 0.5 - cz, rd = Math.hypot(rx, rz) || 1;
      if (isLeaves(id) || isPlant(id) || Math.random() > 0.5 || !h.fling?.(x, y + 1, z, v, (-rz / rd) * 1.1 + (rx / rd) * 0.3, 1.3 + Math.random() * 0.8, (rx / rd) * 1.1 + (rz / rd) * 0.3))
        h.particles.chunk(x + 0.5, y + 0.5, z + 0.5, v, (Math.random() - 0.5) * 8, 16 + Math.random() * 10, (Math.random() - 0.5) * 8, 3, 0.5, 5);
    }
  }

  // ── Volcano ────────────────────────────────────────────────────────────────────────────────────
  private vent(s: SiteMsg): { cx: number; cz: number; y0: number; top: number; hc: number } {
    const a = this.R(s, 1) * TAU, d = 50 + this.R(s, 2) * 12, cx = Math.round(s.x + Math.cos(a) * d), cz = Math.round(s.z + Math.sin(a) * d), y0 = this.h.world.gen.column(cx, cz).h;
    const hc = Math.max(20, Math.min(44, H - 8 - y0));
    return { cx, cz, y0, top: y0 + hc, hc };
  }
  private volcano(s: Site, age: number, ed: boolean, mine: boolean): void {
    const h = this.h, w = h.world, { cx, cz, y0, top, hc } = this.vent(s), RB = 34, BUILD = 120, b = this.pb(), d = Math.hypot(b.x - cx, b.z - cz);
    const erupting = age > BUILD && age < this.dur - 90, build = Math.min(1, age / BUILD), lava = ((s.st.lava as number[]) ??= []) as number[];
    if (mine) this.near = Math.max(this.near, Math.min(1, 1.3 - d / 240) * (0.3 + 0.7 * build));
    if (d < 180) this.shake = Math.max(this.shake, (erupting ? 0.1 : 0.06) * (1 - d / 180));
    if (this.ticks % 50 === 0) h.sound.play(erupting ? 'eruption' : 'quake', cx, top, cz, erupting ? 3.5 : 2);
    if (erupting && this.ticks % 23 === 0) h.sound.play('explode', cx, top, cz, 2.5, 0.5);
    // The mountain bursts up out of the ground: a shell of basalt and blackstone with a lake of lava on top.
    if (ed && w.ready(cx, cz)) {
      const want = Math.floor(build * hc);
      for (let l = ((s.st.layers as number) ?? -6) + 1; l <= want; l++) {
        const r = l <= 0 ? RB : Math.max(8, RB * (1 - l / (hc * 1.22))), y = y0 + l, R0 = Math.ceil(r);
        for (let dz = -R0; dz <= R0; dz++) for (let dx = -R0; dx <= R0; dx++) {
          const dd = Math.hypot(dx, dz); if (dd > r) continue;
          const x = cx + dx, z = cz + dz;
          if (!w.ready(x, z)) continue;
          if (l >= hc - 4 && dd < 5.5) { this.set(x, y, z, l === hc - 4 ? mk(B.lava) : 0); continue; }
          if (l > 0 && dd < r - 3.2 && l < hc - 4) continue;
          const id = w.id(x, y, z);
          if (!soft(id) && id !== B.water && !(l > 0 && weak(id) && !this.h.keep?.(x, y, z))) continue;
          const n = ((x * 31 + y * 17 + z * 13) >>> 0) % 10;
          this.set(x, y, z, mk(n < 6 ? B.basalt : n < 9 ? B.blackstone : B.magma_block));
        }
        s.st.layers = l;
      }
    }
    // Ash billowing miles high, and a fountain of lava out of the crater.
    if (erupting && d < 380) {
      for (let i = 0; i < 9; i++) { const sh = 0.12 + Math.random() * 0.1; h.particles.puff(cx + (Math.random() - 0.5) * 8, top + 2 + Math.random() * 6, cz + (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 5, 12 + Math.random() * 12, (Math.random() - 0.5) * 5, 5 + Math.random() * 4, 6 + Math.random() * 7, sh, sh * 0.95, sh * 0.9, 0.85, -0.8); }
      for (let i = 0; i < 8; i++) h.particles.speck(cx + (Math.random() - 0.5) * 6, top + 1, cz + (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 18, 18 + Math.random() * 22, (Math.random() - 0.5) * 18, 2, 0.35, 1, 0.45, 0.1, true);
      if (d < 120) for (let i = 0; i < 3; i++) { const ax = b.x + (Math.random() - 0.5) * 30, az = b.z + (Math.random() - 0.5) * 30; h.particles.speck(ax, b.y + 8 + Math.random() * 8, az, 0.3, -1.6, 0.2, 5, 0.08, 0.22, 0.21, 0.2); }
    }
    // Lava bombs, raining down for 100 blocks around — and on the place you were standing. Which ones
    // are in the air follows from the slot, so everyone sees the same arcs.
    if (erupting) for (let t0 = Math.max(BUILD + 1, age - 110); t0 <= age; t0++) {
      if (this.R(s, t0 * 7 + 11) > 0.55) continue;
      let lx: number, lz: number;
      if (this.R(s, t0 * 7 + 16) < 0.4) { lx = s.x + (this.R(s, t0 * 7 + 12) - 0.5) * 56; lz = s.z + (this.R(s, t0 * 7 + 13) - 0.5) * 56; }
      else { const a = this.R(s, t0 * 7 + 12) * TAU, dist = 8 + this.R(s, t0 * 7 + 13) * 95; lx = cx + Math.cos(a) * dist; lz = cz + Math.sin(a) * dist; }
      const dist = Math.hypot(lx - cx, lz - cz), T0 = 26 + Math.floor(dist * 0.42 + this.R(s, t0 * 7 + 14) * 10), u = (age - t0) / T0;
      if (u > 1) continue;
      const ly = w.ready(lx, lz) ? this.ground(Math.floor(lx), Math.floor(lz)) + 1 : y0, peak = 20 + dist * 0.3;
      const x = cx + (lx - cx) * u, z = cz + (lz - cz) * u, y = top + 1 + (ly - top - 1) * u + 4 * peak * u * (1 - u);
      if (Math.hypot(b.x - x, b.z - z) < 260) { h.particles.glow(x, y, z, 0, 0, 0, 0.18, 2); h.particles.smoke(x, y, z, 1, 0.15, 0.3, 0.9); }
      if (u === 1) {
        h.particles.explosion(lx, ly, lz, 2.5); h.sound.play('lava_bomb', lx, ly, lz, 2);
        if (this.canMove() && Math.hypot(b.x - lx, b.z - lz) < 4 && Math.abs(b.y - ly) < 5) { h.player.hurt(6, lx, lz, 'volcano'); h.player.ignite(160); }
        for (const e of this.bodies()) if (e instanceof Mob && Math.hypot(e.body.x - lx, e.body.z - lz) < 4) e.ignite(160);
        if (ed) {
          const fx = Math.floor(lx), fz = Math.floor(lz);
          h.explode?.(lx, ly + 0.3, lz, 2 + this.R(s, t0 * 7 + 15) * 1.8);
          for (let i = 0; i < 3; i++) { const e = Math.random() * TAU; h.fling?.(lx, ly + 1, lz, mk(i ? (Math.random() < 0.5 ? B.basalt : B.dirt) : B.magma_block), Math.cos(e) * 0.5, 0.6 + Math.random() * 0.5, Math.sin(e) * 0.5); }
          const fy = this.ground(fx, fz) + 1;
          if (this.R(s, t0 * 7 + 17) < 0.5 && soft(w.id(fx, fy, fz))) { this.set(fx, fy, fz, mk(B.lava)); lava.push(fx, fy, fz); }
          for (const [ox, oz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) { const gy = this.ground(fx + ox, fz + oz) + 1; if (w.get(fx + ox, gy, fz + oz) === 0 && burnable(w.id(fx + ox, gy - 1, fz + oz))) { this.set(fx + ox, gy, fz + oz, mk(B.fire)); this.fires(s).set(`${fx + ox},${gy},${fz + oz}`, this.ticks); } }
        }
      }
    }
    // The crater spills over: ten rivers of lava pour down the flanks and out across the land.
    if (ed && erupting && this.ticks % 6 === 0) {
      const n = Math.floor((age - BUILD) / 6), r = 5 + n * 0.9;
      if (r < RB + 24) for (let i = 0; i < 10; i++) {
        const a = this.R(s, 40 + i) * TAU + Math.sin(n * 0.3 + i) * 0.08, x = Math.floor(cx + Math.cos(a) * r), z = Math.floor(cz + Math.sin(a) * r);
        if (!w.ready(x, z)) continue;
        const y = this.ground(x, z) + 1;
        if (soft(w.id(x, y, z))) { this.set(x, y, z, mk(B.lava)); lava.push(x, y, z); }
      }
    }
    // …and it all sets as new rock once it's over.
    if (ed && age >= this.dur - 80 && this.ticks % 15 === 0) {
      const R0 = RB + 26;
      const harden = (x: number, y: number, z: number, dc: number): void => {
        const v = w.get(x, y, z), id = v >> 4;
        if (id === B.fire) this.set(x, y, z, 0);
        else if (id === B.lava) this.set(x, y, z, dc < 4 ? mk(B.magma_block) : (v & 15) === 0 ? mk(B.blackstone) : mk(B.basalt));
      };
      for (let dz = -R0; dz <= R0; dz++) for (let dx = -R0; dx <= R0; dx++) {
        const x = cx + dx, z = cz + dz; if (!w.ready(x, z)) continue;
        const dc = Math.hypot(dx, dz);
        for (let y = y0 - 8; y <= top + 2; y++) harden(x, y, z, dc);
      }
      for (let i = 0; i < lava.length; i += 3) for (let dz = -7; dz <= 7; dz++) for (let dx = -7; dx <= 7; dx++) {
        const x = lava[i] + dx, z = lava[i + 2] + dz; if (!w.ready(x, z)) continue;
        for (let y = lava[i + 1] - 9; y <= lava[i + 1] + 2; y++) harden(x, y, z, 99);
      }
    }
    if (ed && age >= this.dur - 40) this.putOut(s);
  }
  private fires(s: Site): Map<string, number> { return ((s.st.fires as Map<string, number>) ??= new Map()) as Map<string, number>; }
  private putOut(s: Site): void {
    const f = this.fires(s);
    for (const key of [...f.keys()].slice(0, 200)) { const [x, y, z] = key.split(',').map(Number); if (this.h.world.id(x, y, z) === B.fire) this.set(x, y, z, 0); f.delete(key); }
  }

  // ── Flood / tsunami ────────────────────────────────────────────────────────────────────────────
  private flood(s: SiteMsg): { wave: [number, number] | null; from: number; base: number; cols: [number, number, number][] } {
    type F = { wave: [number, number] | null; from: number; base: number; cols: [number, number, number][] };
    const st = (s as Site).st;
    if (st?.flood) return st.flood as F;
    const g = this.h.world.gen;
    // The sea: the nearest stretch of deep water within 120 blocks (not from high up in the hills,
    // where no wave could reach: there it's a flash flood instead).
    let wave: [number, number] | null = null, from = 0;
    if (g.column(s.x, s.z).h <= SEA + 14) for (let d = 12; d <= 120 && !wave; d += 6) for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU, x = Math.round(s.x + Math.cos(a) * d), z = Math.round(s.z + Math.sin(a) * d);
      if (g.column(x, z).h < SEA - 3) { wave = [-Math.cos(a), -Math.sin(a)]; from = d; break; }
    }
    // Inland the water rises over the lowest third of the ground around.
    const hs: number[] = [];
    for (let dz = -32; dz <= 32; dz += 4) for (let dx = -32; dx <= 32; dx += 4) if (dx * dx + dz * dz <= 1024) hs.push(g.column(s.x + dx, s.z + dz).h);
    hs.sort((a, b) => a - b);
    const base = wave ? SEA : Math.max(SEA, hs[Math.floor(hs.length * 0.33)]);
    const cols: [number, number, number][] = [];
    for (let dz = -34; dz <= 34; dz++) for (let dx = -34; dx <= 34; dx++) if (dx * dx + dz * dz <= 1156) cols.push([s.x + dx, s.z + dz, wave ? dx * wave[0] + dz * wave[1] : Math.hypot(dx, dz)]);
    cols.sort((a, b) => a[2] - b[2]);
    const f: F = { wave, from, base, cols }; if (st) st.flood = f; return f;
  }
  /** Where the tsunami's face is, in blocks along its heading from the site's point. */
  private wallAt(f: { from: number }, age: number): number { const u0 = -(f.from + 24), u1 = 60; return u0 + (u1 - u0) * Math.min(1, Math.max(0, (age - WAVE0) / WAVET)); }
  /** How high the wall of water stands: 40 blocks above the sea as it comes in, lower as it runs inland. */
  private wallTop(f: { from: number }, u: number, o: number): number {
    const p = Math.max(0, (u + f.from) / (f.from + 60)), edge = Math.max(0, Math.abs(o) - (WW - 16)) * 2.2;
    return SEA + Math.round(40 - 15 * p + Math.sin(o * 0.21 + u * 0.13) * 2.5 - edge);
  }
  private fixedKey(x: number, y: number, z: number): number { return ((x + 32768) * 65536 + (z + 32768)) * 128 + y; }
  /** The wall's own water: the sim leaves it alone, and it's taken away again as the wall moves on. */
  fixed(x: number, y: number, z: number): boolean { return this.held.size > 0 && this.held.has(this.fixedKey(x, y, z)); }
  private held = new Set<number>();
  private fake(x: number, y: number, z: number, v: number): boolean {
    const w = this.h.world, k = this.fixedKey(x, y, z), b = this.pb(), urgent = Math.abs(x - b.x) < 90 && Math.abs(z - b.z) < 90;
    if (v) { if (!w.setFast(x, y, z, v, urgent)) return false; this.held.add(k); return true; }
    this.held.delete(k);
    if (w.id(x, y, z) === B.water) w.setFast(x, y, z, 0, urgent);
    return true;
  }
  private unfake(list: number[]): void { for (let i = 0; i < list.length; i += 3) this.fake(list[i], list[i + 1], list[i + 2], 0); list.length = 0; }
  /** One slice of the wall, across its whole width. */
  private slice(s: Site, f: { wave: [number, number] | null; from: number }, ui: number, level: number, ed: boolean): number[] {
    const w = this.h.world, [wx, wz] = f.wave!, list: number[] = [], kept = s.st.kept as number[], seen = new Set<number>();
    // Sampled at half steps so a diagonal wall has no gaps; each column once.
    for (let o2 = -WW * 2; o2 <= WW * 2; o2++) for (const a of [ui, ui + 0.5]) {
      const o = o2 / 2, x = Math.floor(s.x + wx * a - wz * o), z = Math.floor(s.z + wz * a + wx * o), key = (x & 0xffff) * 65536 + (z & 0xffff);
      if (seen.has(key)) continue; seen.add(key);
      if (!w.ready(x, z)) continue;
      const top = Math.min(H - 2, this.wallTop(f, ui, o)), g = this.ground(x, z);
      if (g >= top) continue;
      // It smashes whatever stands in its way — trees (canopy and all), plants, houses — and hurls the wreckage on ahead.
      if (ed) for (let y = Math.min(H - 2, top + 8); y > g; y--) {
        const v = w.get(x, y, z), id = v >> 4;
        if (!id || id === B.water || !(soft(id) || weak(id)) || this.h.keep?.(x, y, z)) continue;
        this.set(x, y, z, 0);
        if (!isLeaves(id) && !isPlant(id) && id !== B.snow && Math.random() < 0.12) this.h.fling?.(x, y + 1, z, v, wx * (0.7 + Math.random() * 0.6), 0.4 + Math.random() * 0.5, wz * (0.7 + Math.random() * 0.6));
      }
      for (let y = g + 1; y <= top; y++) {
        const id = w.id(x, y, z);
        if (id === B.water || !soft(id)) continue;
        if (this.fake(x, y, z, mk(B.water, 15))) (y <= level ? kept : list).push(x, y, z);
      }
    }
    return list;
  }
  private floodTick(s: Site, age: number, k: number, ed: boolean, mine: boolean): void {
    const h = this.h, w = h.world, f = this.flood(s), b = this.pb(), rise = Math.min(1, age / (this.dur * 0.35));
    if (mine) this.near = 1;
    const level = f.wave ? SEA + 6 : f.base + 1 + Math.round(7 * rise);
    const kept = ((s.st.kept as number[]) ??= []) as number[];
    if (f.wave) {
      // A towering wall of water rolls in off the sea and over the land, flattening all before it.
      const u = this.wallAt(f, age), ui = Math.floor(u), wall = ((s.st.wall as Map<number, number[]>) ??= new Map()) as Map<number, number[]>;
      let last = (s.st.ui as number) ?? Math.floor(this.wallAt(f, WAVE0)) - 1;
      // (In steps every 3 ticks: each chunk it crosses is re-meshed a third as often.)
      if (age >= WAVE0 && age <= WAVE0 + WAVET && (age % 3 === 0 || age === WAVE0 + WAVET)) while (last < ui) {
        last++; wall.set(last, this.slice(s, f, last, level, ed));
        const old = wall.get(last - THICK); if (old) { this.unfake(old); wall.delete(last - THICK); }
      }
      s.st.ui = last;
      const done = age > WAVE0 + WAVET + 5;
      if (done && wall.size) { for (const l of wall.values()) this.unfake(l); wall.clear(); h.sound.play('wave', s.x + f.wave[0] * u, SEA + 6, s.z + f.wave[1] * u, 3); }
      // What it leaves behind stays: the low ground is flooded for good (as real water near here).
      if (done && kept.length) {
        let n = 0;
        while (kept.length && n++ < 1500) {
          const z = kept.pop()!, y = kept.pop()!, x = kept.pop()!;
          if (Math.hypot(x - s.x, z - s.z) > 64) { this.fake(x, y, z, 0); continue; }
          this.held.delete(this.fixedKey(x, y, z));
          if (ed && w.id(x, y, z) === B.water) this.set(x, y, z, mk(B.water));
        }
      }
      s.st.front = -u;
      const [dx, dz] = f.wave, wxp = s.x + dx * u, wzp = s.z + dz * u, speed = (60 + f.from + 24) / WAVET;
      if (age < WAVE0 + WAVET) {
        if (this.ticks % 14 === 0) h.sound.play('wave', wxp, SEA + 14, wzp, 4);
        if (age < WAVE0 && this.ticks % 25 === 0) h.sound.play('quake', wxp, SEA, wzp, 2);
        const near = Math.hypot(b.x - wxp, b.z - wzp);
        if (near < 140) this.shake = Math.max(this.shake, 0.09 * (1 - near / 140));
        // Spray and foam boiling off the crest.
        if (age >= WAVE0) for (let i = 0; i < 40; i++) {
          const o = (b.x - s.x) * -dz + (b.z - s.z) * dx + (Math.random() - 0.5) * 160, x = wxp - dz * o, z = wzp + dx * o, top = this.wallTop(f, u, o);
          h.particles.puff(x + dx * Math.random() * 2, top + Math.random() * 3, z + dz * Math.random() * 2, dx * 10, 3 + Math.random() * 6, dz * 10, 1.2, 2 + Math.random() * 2.5, 0.93, 0.97, 1, 0.85, 5);
        }
        // Caught in it: slammed, swallowed and carried along inside it, tumbling.
        const inWall = (x: number, y: number, z: number): number => {
          const al = (x - s.x) * dx + (z - s.z) * dz, pe = -(x - s.x) * dz + (z - s.z) * dx;
          if (age < WAVE0 || al < u - THICK - 1 || al > u + 1.5 || Math.abs(pe) > WW) return -1;
          const top = this.wallTop(f, u, pe);
          return y <= top + 2 ? top : -1;
        };
        const top = inWall(b.x, b.y, b.z);
        if (this.canMove() && top >= 0) {
          if (!s.st.hit) { s.st.hit = true; h.player.hurt(7, b.x - dx, b.z - dz, 'wave'); h.sound.play('explode', b.x, b.y, b.z, 1.2, 0.4); }
          const g = this.ground(Math.floor(b.x), Math.floor(b.z)), ty = g + 1 + (top - g) * 0.4;
          b.vx = dx * speed * 1.05 + (Math.random() - 0.5) * 0.25; b.vz = dz * speed * 1.05 + (Math.random() - 0.5) * 0.25; b.vy = Math.max(-0.4, Math.min(0.4, (ty - b.y) * 0.08 + (Math.random() - 0.5) * 0.3));
          this.shake = Math.max(this.shake, 0.12);
          if (this.ticks % 10 === 0) h.player.hurt(1, b.x - dx, b.z - dz, 'wave');
        }
        for (const e of this.bodies()) if (inWall(e.body.x, e.body.y, e.body.z) >= 0) { e.body.vx = dx * speed; e.body.vz = dz * speed; e.body.vy = (Math.random() - 0.4) * 0.3; if (e instanceof Mob && this.ticks % 10 === 0) e.hurt(h.ents.h, 2, e.body.x - dx, e.body.z - dz, 0); }
      }
    } else {
      if (this.ticks % 60 === 0) h.sound.play('wave', s.x, level, s.z, 1.4);
      // A flash flood's current.
      if (this.canMove() && b.inWater) { const a = this.R(s, 9) * TAU; b.vx += Math.cos(a) * 0.04; b.vz += Math.sin(a) * 0.04; }
      if (!ed) return;
      // The water rises over the low ground, and stays.
      const cols = f.cols, n = cols.length, n0 = (s.st.i as number) ?? 0;
      for (let j = 0; j < Math.min(150, n); j++) {
        const [x, z] = cols[(n0 + j) % n];
        if (!w.ready(x, z)) continue;
        const g = this.ground(x, z);
        for (let y = g + 1; y <= level && y < H - 1; y++) { const id = w.id(x, y, z); if (soft(id) && id !== B.water) this.set(x, y, z, mk(B.water)); }
      }
      s.st.i = (n0 + 150) % n;
    }
    void k;
  }

  // ── Sinkhole ───────────────────────────────────────────────────────────────────────────────────
  /** Where the ground opens: right where you were standing, on dry land if there is any. */
  private hole(s: SiteMsg): [number, number] {
    const g = this.h.world.gen; let first: [number, number] | null = null;
    for (let i = 0; i < 12; i++) {
      const a = this.R(s, 1 + i * 2) * TAU, d = this.R(s, 2 + i * 2) * (5 + i * 2), x = Math.round(s.x + Math.cos(a) * d), z = Math.round(s.z + Math.sin(a) * d);
      first ??= [x, z];
      if (g.column(x, z).h > SEA) return [x, z];
    }
    return first!;
  }
  private sinkhole(s: Site, age: number, ed: boolean, mine: boolean): void {
    const h = this.h, w = h.world, [cx, cz] = this.hole(s), WARN = 80, OPEN = 70;
    const rmax = 9 + Math.floor(this.R(s, 3) * 6), D = 26 + Math.floor(this.R(s, 4) * 14), b = this.pb(), d = Math.hypot(b.x - cx, b.z - cz);
    if (mine) this.near = 1;
    if (d < 70) this.shake = Math.max(this.shake, (age < WARN ? 0.05 : 0.11) * (1 - d / 70));
    if (this.ticks % 20 === 0) h.sound.play(age < WARN ? 'quake' : 'rockslide', cx, b.y, cz, 2);
    if (!w.ready(cx, cz)) return;
    const open = age >= WARN, g0 = w.gen.column(cx, cz).h, rr = open ? rmax * Math.min(1, (age - WARN) / OPEN) + 1 : 0, depth = open ? D * Math.min(1, (age - WARN) / 50) + 3 : 0;
    const bottom = Math.max(6, g0 - D - 3);
    // Cracks first, then the ground gives way and everything on it falls in.
    if (d < 140) for (let i = 0; i < 8; i++) {
      const t = Math.random() * TAU, r = open ? rr + Math.random() * 1.5 : Math.random() * rmax, x = cx + Math.cos(t) * r, z = cz + Math.sin(t) * r, gy = this.ground(Math.floor(x), Math.floor(z));
      const v = w.get(Math.floor(x), gy, Math.floor(z));
      if (v) h.particles.blockHit(x, gy + 1.05, z, v, 3, 0.6);
      if (open) h.particles.puff(x, gy + 0.5, z, 0, 1.5 + Math.random() * 2, 0, 1.5, 2, 0.5, 0.46, 0.4, 0.6);
      if (open && v && Math.random() < 0.6) h.particles.chunk(x, gy + 0.5, z, v, (cx - x) * 0.6, -2, (cz - z) * 0.6, 2, 0.45, 16, true);
    }
    if (!ed || !open || this.ticks % 2) return;
    const R0 = Math.ceil(rr), carved = ((s.st.carved as Map<number, number>) ??= new Map()) as Map<number, number>, lava = ((s.st.lava as number[]) ??= []) as number[];
    for (let dz = -R0; dz <= R0; dz++) for (let dx = -R0; dx <= R0; dx++) {
      if (Math.hypot(dx, dz) > rr) continue;
      const x = cx + dx, z = cz + dz, key = (dx + 64) * 128 + dz + 64; if (!w.ready(x, z)) continue;
      const to = Math.max(bottom, g0 - Math.floor(depth)), from = carved.get(key) ?? Math.min(H - 2, this.top(x, z) + 1);
      if (from <= to) continue;
      // The surface caves in and tumbles down into the pit.
      if (!carved.has(key) && Math.random() < 0.2) { const t = this.top(x, z), v = w.get(x, t, z); if (v && !isLeaves(v >> 4) && !isPlant(v >> 4) && !this.h.keep?.(x, t, z)) { this.set(x, t, z, 0); h.fling?.(x, t + 1, z, v, (cx - x) * 0.04, 0.2, (cz - z) * 0.04); } }
      for (let y = from; y > to; y--) { const id = w.id(x, y, z); if (id !== 0 && id !== B.bedrock && id !== B.water && id !== B.lava && !this.h.keep?.(x, y, z)) this.set(x, y, z, 0); }
      carved.set(key, to);
    }
    // A pool of lava waits at the bottom.
    if (age >= WARN + 60 && !s.st.pool) {
      s.st.pool = true;
      for (let dz = -rmax; dz <= rmax; dz++) for (let dx = -rmax; dx <= rmax; dx++) if (Math.hypot(dx, dz) < rmax - 2.5) { const x = cx + dx, z = cz + dz; if (w.ready(x, z) && w.id(x, bottom + 1, z) === 0) { this.set(x, bottom + 1, z, mk(B.lava)); lava.push(x, bottom + 1, z); } }
    }
  }

  // ── Avalanche / landslide ──────────────────────────────────────────────────────────────────────
  private path(s: Site): { px: number; pz: number; dx: number; dz: number; len: number } {
    if (s.st.path) return s.st.path as { px: number; pz: number; dx: number; dz: number; len: number };
    const g = this.h.world.gen; let px = s.x, pz = s.z, best = -1;
    for (let dz = -80; dz <= 80; dz += 6) for (let dx = -80; dx <= 80; dx += 6) { const hh = g.column(s.x + dx, s.z + dz).h; if (dx * dx + dz * dz > 900 && hh > best) { best = hh; px = s.x + dx; pz = s.z + dz; } }
    const ex = s.x - px, ez = s.z - pz, l = Math.hypot(ex, ez) || 1;
    return (s.st.path = { px, pz, dx: ex / l, dz: ez / l, len: l + 80 }) as { px: number; pz: number; dx: number; dz: number; len: number };
  }
  private slide(s: Site, age: number, ed: boolean, mine: boolean): void {
    const h = this.h, w = h.world, snow = s.kind === 'avalanche', p = this.path(s), W = SLIDE_W, f = p.len * Math.min(1, age / (this.dur * 0.5)), b = this.pb();
    const along = (b.x - p.px) * p.dx + (b.z - p.pz) * p.dz, side = -(b.x - p.px) * p.dz + (b.z - p.pz) * p.dx;
    // The nearest point of the front to us.
    const o0 = Math.max(-W, Math.min(W, side)), fx = p.px + p.dx * f - p.dz * o0, fz = p.pz + p.dz * f + p.dx * o0, d = Math.hypot(b.x - fx, b.z - fz);
    if (mine) this.near = Math.max(this.near, Math.min(1, 1.3 - d / 110));
    if (d < 90) this.shake = Math.max(this.shake, 0.12 * (1 - d / 90));
    const moving = f < p.len;
    if (this.ticks % 20 === 0 && moving) h.sound.play('rockslide', fx, b.y, fz, 3);
    if (snow && this.ticks % 30 === 0 && moving) h.sound.play('wind_gust', fx, b.y, fz, 2.2);
    // The rolling front: a wall of powder or dust as wide as the valley, full of tumbling blocks.
    if (moving && d < 220) for (let i = 0; i < 40; i++) {
      const o = o0 + (Math.random() - 0.5) * 120, x = p.px + p.dx * f - p.dz * o, z = p.pz + p.dz * f + p.dx * o, gy = w.ready(x, z) ? this.ground(Math.floor(x), Math.floor(z)) + 1 : b.y, sp = 9 + Math.random() * 8;
      if (Math.abs(o) > W) continue;
      if (snow) h.particles.puff(x, gy + Math.random() * 10, z, p.dx * sp, 1 + Math.random() * 5, p.dz * sp, 1.6, 2.5 + Math.random() * 3, 0.95, 0.97, 1, 0.9);
      else h.particles.puff(x, gy + Math.random() * 7, z, p.dx * sp, 1 + Math.random() * 3, p.dz * sp, 1.6, 2.2 + Math.random() * 2.5, 0.46, 0.37, 0.27, 0.85);
      if (Math.random() < 0.5) h.particles.chunk(x, gy + 0.6 + Math.random() * 4, z, mk(snow ? B.snow_block : Math.random() < 0.5 ? B.dirt : Math.random() < 0.5 ? B.gravel : B.cobblestone), p.dx * sp, 3 + Math.random() * 4, p.dz * sp, 1.5, 0.45 + Math.random() * 0.5, 12, true);
    }
    // Caught in it: knocked down, pinned and buried where you stand.
    const caught = (x: number, y: number, z: number): boolean => {
      const al = (x - p.px) * p.dx + (z - p.pz) * p.dz, pe = Math.abs(-(x - p.px) * p.dz + (z - p.pz) * p.dx);
      return moving && al - f > -6 && al - f < 2 && pe < W + 1 && w.ready(x, z) && y < this.ground(Math.floor(x), Math.floor(z)) + 9;
    };
    if (this.canMove() && caught(b.x, b.y, b.z)) {
      if (!s.st.hit) { s.st.hit = true; h.player.hurt(5, b.x - p.dx, b.z - p.dz, s.kind); }
      b.vx = p.dx * 0.15; b.vz = p.dz * 0.15; b.vy = Math.min(b.vy, -0.1);
      if (this.ticks % 10 === 0) h.player.hurt(2, b.x - p.dx, b.z - p.dz, s.kind);
    }
    void along;
    for (const e of this.bodies()) if (caught(e.body.x, e.body.y, e.body.z)) { e.body.vx = p.dx * 0.15; e.body.vz = p.dz * 0.15; if (e instanceof Mob && this.ticks % 10 === 0) e.hurt(h.ents.h, 3, e.body.x - p.dx, e.body.z - p.dz, 0); }
    if (!ed) return;
    // Flatten and bury the whole path as the front passes — and anyone standing in it.
    const done = (s.st.done as number) ?? -1, upto = Math.floor(f), buried = ((s.st.buried as Set<number>) ??= new Set()) as Set<number>;
    for (let al = done + 1; al <= upto; al++) for (let o2 = -W * 2; o2 <= W * 2; o2++) {
      // Half steps (no gaps on a diagonal), each column buried once.
      const o = o2 / 2, x = Math.floor(p.px + p.dx * al - p.dz * o), z = Math.floor(p.pz + p.dz * al + p.dx * o), key = (x & 0xffff) * 65536 + (z & 0xffff);
      if (buried.has(key) || !w.ready(x, z)) continue;
      buried.add(key);
      const g = this.ground(x, z), t = Math.min(H - 2, this.top(x, z));
      for (let y = t; y > g; y--) { const v = w.get(x, y, z), id = v >> 4; if (id && (soft(id) || weak(id)) && !this.h.keep?.(x, y, z)) this.set(x, y, z, 0); }
      if (w.id(x, g, z) === B.water) continue;
      const edge = Math.abs(o) / W, deep = edge < 0.7 ? 4 : edge < 0.9 ? 3 : this.R(s, al * 97 + o) < 0.5 ? 2 : 1;
      for (let j = 1; j <= deep; j++) {
        if (snow) this.set(x, g + j, z, mk(B.snow_block));
        else { const m = this.R(s, al * 151 + o * 11 + j); this.set(x, g + j, z, mk(m < 0.4 ? B.dirt : m < 0.65 ? B.gravel : m < 0.85 ? B.coarse_dirt : B.cobblestone)); }
      }
      if (this.R(s, al * 131 + o * 7) < 0.55) this.set(x, g + deep + 1, z, mk(snow ? B.snow : B.gravel));
    }
    s.st.done = upto;
  }

  // ── Wildfire ───────────────────────────────────────────────────────────────────────────────────
  private wildfire(s: Site, age: number, k: number, ed: boolean, mine: boolean): void {
    const h = this.h, w = h.world, a = this.R(s, 1) * TAU, dist = 8 + this.R(s, 2) * 8, cx = Math.round(s.x + Math.cos(a) * dist), cz = Math.round(s.z + Math.sin(a) * dist);
    const b = this.pb(), d = Math.hypot(b.x - cx, b.z - cz), wa = this.R(s, 3) * TAU, wdx = Math.cos(wa), wdz = Math.sin(wa);
    const fires = this.fires(s), spread = age * 0.18;
    if (mine) this.near = Math.max(this.near, Math.min(1, 1.3 - d / 140) * Math.min(1, age / 80));
    if (this.ticks % 30 === 0 && age > 40) h.sound.play('campfire_crackle', cx, b.y, cz, 2.5);
    // A towering smoke plume over the burning ground, and embers on the wind.
    if (d < 260 && age > 20 && age < this.dur - 40) for (let i = 0; i < 7; i++) {
      const r = Math.random() * Math.min(80, 6 + spread), t = Math.random() * TAU, x = cx + Math.cos(t) * r + wdx * r * 0.4, z = cz + Math.sin(t) * r + wdz * r * 0.4;
      const gy = w.ready(x, z) ? this.top(Math.floor(x), Math.floor(z)) : b.y, sh = 0.14 + Math.random() * 0.12;
      h.particles.puff(x, gy + 2 + Math.random() * 5, z, wdx * 3, 5 + Math.random() * 5, wdz * 3, 6 + Math.random() * 3, 3 + Math.random() * 3.5, sh, sh * 0.9, sh * 0.85, 0.7, -0.4);
      h.particles.speck(x, gy + 1, z, (Math.random() - 0.5) * 3 + wdx * 4, 5 + Math.random() * 5, (Math.random() - 0.5) * 3 + wdz * 4, 2, 0.12, 1, 0.55, 0.15, true);
    }
    // The heat of it.
    if (this.canMove() && this.ticks % 20 === 0) for (const key of fires.keys()) { const [x, y, z] = key.split(',').map(Number); if (Math.abs(b.x - x - 0.5) < 2.5 && Math.abs(b.z - z - 0.5) < 2.5 && Math.abs(b.y - y) < 3) { h.player.ignite(80); break; } }
    if (!ed) return;
    const light = (x: number, y: number, z: number): void => {
      const id = w.id(x, y, z);
      if (isPlant(id)) { this.set(x, y, z, mk(B.fire)); fires.set(`${x},${y},${z}`, this.ticks); }
      else if (burnable(id) && w.get(x, y + 1, z) === 0) { this.set(x, y + 1, z, mk(B.fire)); fires.set(`${x},${y + 1},${z}`, this.ticks); }
    };
    // Light it in many places, then let it race before the wind.
    if (age < 120 && age % 10 === 0) for (let i = 0; i < 10; i++) {
      const x = cx + Math.floor((Math.random() - 0.5) * 24), z = cz + Math.floor((Math.random() - 0.5) * 24); if (!w.ready(x, z)) continue;
      light(x, this.top(x, z), z);
    }
    if (age >= this.dur - 60) { this.putOut(s); return; }
    const keys = [...fires.keys()], rate = (h.raining() ? 0.25 : 0.85) * k;
    for (let j = 0; j < Math.min(160, keys.length); j++) {
      const key = keys[Math.floor(Math.random() * keys.length)], born = fires.get(key); if (born === undefined) continue;
      const [x, y, z] = key.split(',').map(Number);
      if (w.id(x, y, z) !== B.fire) { fires.delete(key); continue; }
      // Burn out, taking what it sat on with it.
      if (this.ticks - born > 60 + (x * 7 + z * 13) % 100) {
        this.set(x, y, z, 0); fires.delete(key);
        const below = w.id(x, y - 1, z);
        if (below === B.grass) this.set(x, y - 1, z, mk(Math.random() < 0.5 ? B.coarse_dirt : B.dirt));
        else if ((isLeaves(below) || isLog(below) || defs[below].flammable) && !this.h.keep?.(x, y - 1, z)) this.set(x, y - 1, z, 0);
        for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const id = w.id(x + ox, y, z + oz); if ((isLeaves(id) || defs[id].flammable) && Math.random() < 0.6 && !this.h.keep?.(x + ox, y, z + oz)) this.set(x + ox, y, z + oz, 0); }
        continue;
      }
      if (fires.size > 1600 || Math.random() > rate) continue;
      // Mostly to the next block; now and then an ember carries it far downwind.
      const far = Math.random() < 0.06, nx = x + Math.round((Math.random() - 0.5) * 4 + wdx * (far ? 9 : 1)), nz = z + Math.round((Math.random() - 0.5) * 4 + wdz * (far ? 9 : 1));
      if (Math.hypot(nx - cx, nz - cz) > 95 || !w.ready(nx, nz)) continue;
      const ny = far ? this.top(nx, nz) + 1 : y + Math.floor(Math.random() * 4) - 1, id = w.id(nx, ny, nz);
      if (id !== 0 && !isPlant(id)) continue;
      const fuel = burnable(w.id(nx, ny - 1, nz)) || [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]].some(([ox, oy, oz]) => burnable(w.id(nx + ox, ny + oy, nz + oz)));
      if (!fuel || !defs[w.id(nx, ny - 1, nz)].solid && !isLeaves(w.id(nx, ny - 1, nz))) continue;
      this.set(nx, ny, nz, mk(B.fire)); fires.set(`${nx},${ny},${nz}`, this.ticks);
    }
  }

  // ── Locusts ────────────────────────────────────────────────────────────────────────────────────
  private swarm(s: SiteMsg, age: number): [number, number] {
    const a0 = this.R(s, 1) * TAU, t = a0 + age * 0.012;
    return [s.x + Math.cos(t) * 10 + Math.sin(age * 0.023) * 6, s.z + Math.sin(t) * 10 + Math.cos(age * 0.019) * 6];
  }
  private locusts(s: Site, age: number, k: number, ed: boolean, mine: boolean): void {
    const h = this.h, w = h.world, [cx, cz] = this.swarm(s, age), b = this.pb(), d = Math.hypot(b.x - cx, b.z - cz);
    if (!w.ready(cx, cz)) return;
    const cy = this.top(Math.floor(cx), Math.floor(cz)) + 3;
    if (mine) this.near = Math.max(this.near, Math.min(1, 1.4 - d / 60));
    if (d < 160) for (let i = 0; i < Math.round(110 * k); i++) {
      const r = Math.random() * 15, t = Math.random() * TAU, y = cy + (Math.random() - 0.4) * 9, sh = Math.random() < 0.3 ? 0.35 : 0.15;
      h.particles.speck(cx + Math.cos(t) * r, y, cz + Math.sin(t) * r, -Math.sin(t) * 5 + (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2, Math.cos(t) * 5 + (Math.random() - 0.5) * 3, 0.5, 0.08, sh * 1.1, sh, sh * 0.5);
    }
    // In the swarm: a blizzard of biting insects.
    if (d < 17) {
      for (let i = 0; i < 30; i++) h.particles.speck(b.x + (Math.random() - 0.5) * 6, b.y + Math.random() * 3, b.z + (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 6, 0.4, 0.07, 0.2, 0.18, 0.08);
      if (this.canMove() && this.ticks % 20 === 0) { h.player.hurt(1, cx, cz, 'locusts'); h.player.exhaust(1.5); }
    }
    if (this.ticks % 30 === 0) for (const e of this.bodies()) if (e instanceof Mob && Math.hypot(e.body.x - cx, e.body.z - cz) < 15) e.hurt(h.ents.h, 1, cx, cz, 0);
    if (this.ticks % 12 === 0) h.sound.play('buzz', cx, cy, cz, 2 * k);
    if (!ed || age % 2) return;
    // Stripping the land bare.
    for (let i = 0; i < 14; i++) {
      const t = Math.random() * TAU, r = Math.random() * 14, x = Math.floor(cx + Math.cos(t) * r), z = Math.floor(cz + Math.sin(t) * r);
      if (!w.ready(x, z)) continue;
      const y = this.top(x, z), id = w.id(x, y, z);
      if (CROPS.has(id) || isPlant(id) || isLeaves(id) || id === B.hay_block) this.set(x, y, z, 0);
      else if (id === B.grass) this.set(x, y, z, mk(Math.random() < 0.5 ? B.dirt : B.coarse_dirt));
    }
  }

  // ── Heatwave, acid rain, lightning storm (around the player) ───────────────────────────────────
  private around(r: number): [number, number, number] | null {
    const b = this.pb(), x = Math.floor(b.x + (Math.random() - 0.5) * 2 * r), z = Math.floor(b.z + (Math.random() - 0.5) * 2 * r);
    if (!this.h.world.ready(x, z)) return null;
    return [x, this.top(x, z), z];
  }
  private heatwave(s: Site, k: number, ed: boolean): void {
    const h = this.h, w = h.world, b = this.pb(), fires = this.fires(s);
    // Scorching sun: hunger drains fast, and you take heatstroke out of the water and the shade.
    if (this.canMove() && this.exposed() && !b.inWater) { h.player.exhaust(0.04 * k); if (k > 0.4 && this.ticks % 70 === 0) h.player.hurt(1, undefined, undefined, 'heat'); }
    if (Math.random() < 0.8 * k) { const x = b.x + (Math.random() - 0.5) * 20, z = b.z + (Math.random() - 0.5) * 20; h.particles.puff(x, b.y + Math.random(), z, 0, 0.6, 0, 1.2, 0.5, 1, 0.97, 0.9, 0.05); }
    if (!ed) return;
    // Dry grass and leaves burst into flame; those fires go out again.
    for (const [key, born] of fires) if (this.ticks - born > 120 + (key.length * 37) % 120 || this.age > this.dur - 30) { const [x, y, z] = key.split(',').map(Number); if (w.id(x, y, z) === B.fire) { this.set(x, y, z, 0); const below = w.id(x, y - 1, z); if (below === B.grass) this.set(x, y - 1, z, mk(B.coarse_dirt)); else if (isLeaves(below)) this.set(x, y - 1, z, 0); } fires.delete(key); }
    if (k > 0.5 && this.ticks % 12 === 0 && this.age < this.dur - 40) {
      const c = this.around(30);
      if (c) { const [x, y, z] = c, id = w.id(x, y, z); if (isPlant(id) && !CROPS.has(id)) { this.set(x, y, z, mk(B.fire)); fires.set(`${x},${y},${z}`, this.ticks); }
        else if ((id === B.grass || isLeaves(id) || id === B.hay_block) && w.get(x, y + 1, z) === 0) { this.set(x, y + 1, z, mk(B.fire)); fires.set(`${x},${y + 1},${z}`, this.ticks); } }
    }
    if (this.ticks % 3) return;
    for (let i = 0; i < 10; i++) {
      const c = this.around(30); if (!c) continue;
      const [x, y, z] = c, v = w.get(x, y, z), id = v >> 4;
      if (id === B.water && (v & 15) === 0 && w.id(x, y - 1, z) !== B.water) { this.set(x, y, z, 0); h.particles.puff(x + 0.5, y + 0.6, z + 0.5, 0, 1.5, 0, 1.5, 0.8, 1, 1, 1, 0.5); }
      else if (id === B.snow || id === B.snow_block) this.set(x, y, z, 0);
      else if (id === B.ice && Math.random() < 0.5) this.set(x, y, z, mk(B.water));
      else if (CROPS.has(id) || (isPlant(id) && Math.random() < 0.5)) { const below = w.id(x, y - 1, z); this.set(x, y, z, below === B.dirt || below === B.sand || below === B.coarse_dirt || below === B.grass ? mk(B.dead_bush) : 0); }
      else if (id === B.grass && Math.random() < 0.3) this.set(x, y, z, mk(B.coarse_dirt));
    }
  }
  private acid(k: number, ed: boolean): void {
    const h = this.h, w = h.world, b = this.pb();
    if (this.canMove() && this.exposed() && k > 0.3 && this.ticks % 30 === 0) { h.player.hurt(2, undefined, undefined, 'acid'); h.sound.play('sizzle', b.x, b.y + 1.6, b.z, 0.9); }
    if (this.ticks % 40 === 0) for (const e of this.bodies()) if (e instanceof Mob && w.sky(Math.floor(e.body.x), Math.floor(e.body.y + e.body.h), Math.floor(e.body.z)) === 15) e.hurt(h.ents.h, 2, e.body.x, e.body.z, 0);
    if (!ed || this.ticks % 3) return;
    // It eats into everything it falls on: plants and trees, soil, glass, wood and wool.
    for (let i = 0; i < 12; i++) {
      const c = this.around(28); if (!c) continue;
      const [x, y, z] = c, id = w.id(x, y, z);
      if (this.h.keep?.(x, y, z)) continue;
      if (id === B.grass) this.set(x, y, z, mk(Math.random() < 0.6 ? B.coarse_dirt : B.dirt));
      else if (isLeaves(id) || isLog(id)) this.set(x, y, z, 0);
      else if (CROPS.has(id)) this.set(x, y, z, mk(id, 0));
      else if (isPlant(id)) { const below = w.id(x, y - 1, z); this.set(x, y, z, below === B.dirt || below === B.sand || below === B.coarse_dirt ? mk(B.dead_bush) : 0); }
      else if (weak(id) && id !== B.dirt && id !== B.coarse_dirt && id !== B.sand && id !== B.gravel && Math.random() < 0.5) this.set(x, y, z, 0);
      else continue;
      h.particles.puff(x + 0.5, y + 1, z + 0.5, 0, 0.8, 0, 1, 0.6, 0.6, 0.9, 0.3, 0.7);
      if (Math.random() < 0.1) h.sound.play('sizzle', x, y, z, 0.5);
    }
  }
  private lightning(s: Site, age: number, k: number): void {
    const h = this.h, w = h.world, b = this.pb(), strikes = ((s.st.strikes as number[]) ??= []) as number[];
    // The fires a bolt starts burn out after a while.
    while (strikes.length && (strikes[2] < this.ticks || age > this.dur - 20)) {
      const [x, z] = strikes.splice(0, 3);
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { if (!w.ready(x + dx, z + dz)) continue; const t = this.top(x + dx, z + dz); for (let y = t + 1; y >= t - 2; y--) if (w.id(x + dx, y, z + dz) === B.fire) this.set(x + dx, y, z + dz, 0); }
    }
    if (age > this.dur - 20 || Math.random() > 0.06 * k) return;
    const strike = (x: number, z: number): void => { h.strike(x, z); strikes.push(x, z, this.ticks + 120 + Math.floor(Math.random() * 160)); };
    // Now and then it finds a creeper (and charges it).
    if (Math.random() < 0.15 && h.authority()) {
      const c = h.ents.mobs.filter((m) => m.kind === 'creeper' && !m.charged && Math.hypot(m.body.x - b.x, m.body.z - b.z) < 48);
      if (c.length) { const m = c[Math.floor(Math.random() * c.length)]; strike(Math.floor(m.body.x), Math.floor(m.body.z)); return; }
    }
    // A third of the bolts come down right around you.
    const a = Math.random() * TAU, d = Math.random() < 0.35 ? Math.random() * 6 : 6 + Math.random() * 50;
    strike(Math.floor(b.x + Math.cos(a) * d), Math.floor(b.z + Math.sin(a) * d));
  }

  // ── Per frame: the tornado's funnel and the aurora ────────────────────────────
  render(a: number, wx: { kind: WeatherKind; k: number; wind?: [number, number] } | null): void {
    const r = this.h.r, light = 0.2 + r.dayLight * 0.8, cam = r.camera.position;
    for (const s of this.sites.values()) {
      if (s.mesh) s.mesh.visible = this.canon(s);
      if (!this.canon(s)) continue;
      if (s.kind === 'tornado') {
        const m = (s.mesh ??= funnelMesh(r.scene)), [x, z] = this.funnel(s, this.age + a), u = (m.material as T.ShaderMaterial).uniforms;
        const gx = Math.floor(x), gz = Math.floor(z), base = this.h.world.ready(gx, gz) ? this.ground(gx, gz) + 1 : m.position.y;
        m.position.set(x, base + 42, z); m.scale.set(24 * (0.4 + 0.6 * this.k), 84, 24 * (0.4 + 0.6 * this.k));
        u.uT.value = r.time; u.uK.value = this.k; (u.uCol.value as T.Color).setRGB(0.2 * light, 0.2 * light, 0.19 * light);
      }
    }
    // A hurricane fills the sky: spiral bands of cloud wheeling round an eye off on the horizon.
    const hur = wx?.kind === 'hurricane' && this.h.world.dim === 'overworld';
    if (hur && !this.storm) this.storm = stormMesh(r.scene);
    if (this.storm) {
      this.storm.visible = hur;
      if (hur) {
        const u = (this.storm.material as T.ShaderMaterial).uniforms, [wx0, wz0] = wx!.wind ?? [1, 0];
        u.uT.value = r.time; u.uK.value = wx!.k; u.uL.value = light;
        this.storm.position.set(cam.x - wz0 * 220, Math.max(cam.y, 60) + 42, cam.z + wx0 * 220); this.storm.rotation.z = r.time * 0.09;
      }
    }
    const on = wx?.kind === 'aurora' && this.h.world.dim === 'overworld';
    if (on && !this.aurora) this.aurora = auroraMesh(r.scene);
    if (this.aurora) {
      this.aurora.visible = on;
      if (on) { const u = (this.aurora.material as T.ShaderMaterial).uniforms; u.uT.value = r.time; u.uK.value = wx!.k * (1 - r.dayLight); this.aurora.position.set(cam.x, Math.max(cam.y, 60) + 120, cam.z - 240); }
    }
  }
}

function funnelMesh(scene: T.Scene): T.Mesh {
  const m = new T.Mesh(new T.CylinderGeometry(1, 1, 1, 40, 30, true), new T.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uK: { value: 0 }, uCol: { value: new T.Color() } }, transparent: true, depthWrite: false, side: T.DoubleSide,
    vertexShader: /* glsl */ `uniform float uT; varying float vH; varying float vA;
      void main() { vec3 p = position; float h = clamp(p.y + 0.5, 0.0, 1.0); float r = mix(0.07, 1.0, pow(h, 1.7)); float ang = atan(p.z, p.x) + uT * 3.0 * (1.6 - h);
        float wob = sin(h * 7.0 - uT * 2.0) * 0.05; vec2 lean = vec2(sin(h * 3.0 + uT * 0.6), cos(h * 2.5 + uT * 0.45)) * 0.25 * h * h;
        p.x = cos(ang) * (r + wob) + lean.x; p.z = sin(ang) * (r + wob) + lean.y; vH = h; vA = ang; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: /* glsl */ `uniform float uT, uK; uniform vec3 uCol; varying float vH; varying float vA;
      void main() { float s = 0.55 + 0.45 * sin(vA * 5.0 + vH * 18.0 - uT * 9.0), s2 = 0.5 + 0.5 * sin(vA * 11.0 - vH * 31.0 + uT * 13.0);
        float a = uK * (0.55 + 0.4 * s * s2) * smoothstep(0.0, 0.06, vH) * (1.0 - 0.65 * smoothstep(0.8, 1.0, vH));
        gl_FragColor = vec4(uCol * (0.75 + 0.35 * s), a); }`,
  }));
  m.renderOrder = 7; m.frustumCulled = false; scene.add(m); return m;
}
function stormMesh(scene: T.Scene): T.Mesh {
  const m = new T.Mesh(new T.PlaneGeometry(1, 1, 1, 1), new T.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uK: { value: 0 }, uL: { value: 1 } }, transparent: true, depthWrite: false, side: T.DoubleSide,
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `uniform float uT, uK, uL; varying vec2 vUv;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec2 p = clamp(vUv, 0.0, 1.0) * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
        float a = atan(p.y, p.x), spiral = sin(a * 4.0 + log(r + 0.02) * 11.0 - uT * 0.35);
        float n = vn(p * 14.0 + uT * 0.05) * 0.55 + vn(p * 40.0 - uT * 0.08) * 0.3;
        float dens = smoothstep(-0.4, 0.8, spiral * 0.6 + n);
        float eye = smoothstep(0.03, 0.07, r), wall = exp(-pow((r - 0.085) / 0.03, 2.0));
        // Overcast everywhere, with darker spiral bands wheeling through it and a bright wall round the eye.
        float al = uK * clamp(0.55 + 0.45 * dens + wall, 0.0, 1.0) * eye * smoothstep(1.0, 0.8, r);
        vec3 c = mix(vec3(0.05, 0.055, 0.065), vec3(0.42, 0.44, 0.48), clamp((1.0 - dens) * 0.6 + n * 0.5 + wall, 0.0, 1.0)) * uL;
        gl_FragColor = vec4(c, al);
      }`,
  }));
  m.rotation.x = -Math.PI / 2; m.scale.set(1300, 1300, 1); m.renderOrder = 2; m.frustumCulled = false; scene.add(m); return m;
}
function auroraMesh(scene: T.Scene): T.Mesh {
  const m = new T.Mesh(new T.PlaneGeometry(1, 1, 128, 1), new T.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uK: { value: 0 } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
    vertexShader: /* glsl */ `uniform float uT; varying vec2 vUv;
      void main() { vec3 p = position; p.z += sin(p.x * 6.0 + uT * 0.12) * 0.18 + sin(p.x * 17.0 - uT * 0.25) * 0.05; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: /* glsl */ `uniform float uT, uK; varying vec2 vUv;
      void main() { float x = clamp(vUv.x, 0.0, 1.0), h = clamp(vUv.y, 0.0, 1.0); float band = pow(0.5 + 0.5 * sin(x * 90.0 + uT * 0.7 + sin(x * 13.0 + uT * 0.2) * 4.0), 3.0) * 0.7 + 0.3;
        vec3 c = mix(vec3(0.15, 1.0, 0.5), vec3(0.65, 0.25, 0.95), smoothstep(0.35, 1.0, h));
        float a = uK * band * pow(1.0 - h, 1.2) * smoothstep(0.0, 0.15, h) * smoothstep(0.0, 0.12, x) * smoothstep(1.0, 0.88, x) * 0.7;
        gl_FragColor = vec4(c, a); }`,
  }));
  m.scale.set(900, 110, 260); m.renderOrder = 1; m.frustumCulled = false; scene.add(m); return m;
}
