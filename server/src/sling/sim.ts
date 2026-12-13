import { World, Vec2, Circle, Box, Edge, type Body, type Contact, type Fixture } from 'planck';
import {
  ALIENS, GRAVITY, HIT, LAYOUTS, PLAYER_HP, PLAYER_R, POWER_S, RADIUS, REVIVE_HP, WORLD_H, WORLD_W, flingSpeed, rng,
  type AlienKind, type Gauntlet, type PowerKind,
} from '../../../client/src/sling/game';
import type { AlienStatus, SgBody, SgEvent } from '../../../client/src/sling/protocol';

/**
 * One level of the dome, simulated with planck (Box2D) at 60 Hz. Astronauts are real bodies that
 * bounce around; aliens float (no gravity) and run a little state machine: idle → power up in a
 * target's colour → wind-up → attack. Pickups, portals, mines and the healing ring are proximity
 * checks rather than fixtures.
 */
const DT = 1 / 60;
const C = { ARENA: 0x1, PLAT: 0x2, PLAYER: 0x4, KO: 0x8, ALIEN: 0x10, SHOT: 0x20, BARRIER: 0x40 };

interface Pl {
  k: 'player'; id: number; body: Body; p: string; color: number;
  hp: number; ko: boolean; ready: boolean; stunUntil: number; iframes: number; inRing: boolean; portAt: number; koFor: number;
}
interface Al {
  k: 'alien'; id: number; body: Body; kind: AlienKind; r: number; hp: number; max: number;
  status: AlienStatus; until: number; color: number; target: string; home: { x: number; y: number };
  invuln: number; lastBy: string; slamY: number; dashUntil: number; nibbleAt: number; wobble: number; noLock: number;
}
interface Shot {
  k: 'shot'; id: number; body: Body; kind: 'ball' | 'rock' | 'zap' | 'bomblet'; r: number; color: number; owner: string; dies: number; target?: string;
}
interface Fixed { k: 'fixed'; id: number; body: Body; what: 'arena' | 'plat' | 'pad' | 'barrier'; color?: number; nx?: number; ny?: number }
type Ent = Pl | Al | Shot | Fixed;

export interface LevelSpec {
  g: Gauntlet;
  level: number;
  seed: number;
  aliens: AlienKind[];
  powers: PowerKind[];
  players: Array<{ id: string; color: number }>;
  guaranteePower?: boolean;
}

export interface SimHooks {
  credit(p: string, cash: number, stat: 'kills' | 'revives' | 'powers' | 'dmg' | 'hits', n?: number): void;
  hurt(p: string): void;
}

export class SlingSim {
  readonly world: World;
  t = 0;
  private ents = new Map<number, Ent>();
  private nextId = 1;
  private rand: () => number;
  events: SgEvent[] = [];
  added: SgBody[] = [];
  gone: number[] = [];
  private kill: Array<() => void> = [];
  power: { kind: PowerKind; until: number } | null = null;
  private orb: { id: number; x: number; y: number; power: PowerKind; dies: number } | null = null;
  private orbAt: number;
  private ring: { id: number; x: number; y: number; r: number; dies: number } | null = null;
  private mines: Array<{ id: number; x: number; y: number }> = [];
  private portals: Array<{ id: number; x: number; y: number; pair: number }> = [];
  private barriers: Fixed[] = [];
  private barrierAt = 8;
  private statics: SgBody[] = [];
  private nPlayers: number;
  koAll = 0;

  constructor(private spec: LevelSpec, private hooks: SimHooks) {
    this.rand = rng(spec.seed);
    this.nPlayers = spec.players.length;
    this.world = new World({ gravity: Vec2(0, -GRAVITY) });
    this.orbAt = spec.guaranteePower ? 3 : 9 + this.rand() * 6;
    this.buildArena();
    this.buildLevel();
    this.world.on('begin-contact', (c: Contact) => this.onBegin(c));
    this.world.on('pre-solve', (c: Contact) => this.onPreSolve(c));
  }

  // ------------------------------------------------------------------ building

  private id(): number { return this.nextId++; }

  private buildArena(): void {
    const body = this.world.createBody({ type: 'static' });
    const W = WORLD_W, H = WORLD_H;
    const corner = 1.6;
    const pts: Array<[number, number]> = [[corner, 0], [W - corner, 0], [W, corner], [W, H - corner * 1.4], [W - corner * 1.4, H], [corner * 1.4, H], [0, H - corner * 1.4], [0, corner]];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
      body.createFixture(new Edge(Vec2(a[0], a[1]), Vec2(b[0], b[1])), { friction: 0.35, restitution: 0.5, filterCategoryBits: C.ARENA, filterMaskBits: 0xffff });
    }
    const e: Fixed = { k: 'fixed', id: this.id(), body, what: 'arena' };
    body.setUserData(e);
  }

  private plat(x: number, y: number, w: number, a: number, what: 'plat' | 'pad'): void {
    const body = this.world.createBody({ type: 'static', position: Vec2(x, y), angle: a });
    body.createFixture(new Box(w / 2, what === 'pad' ? 0.2 : 0.25), { friction: what === 'pad' ? 0.1 : 0.5, restitution: what === 'pad' ? 0.9 : 0.35, filterCategoryBits: C.PLAT, filterMaskBits: C.PLAYER | C.SHOT });
    const e: Fixed = { k: 'fixed', id: this.id(), body, what, nx: -Math.sin(a), ny: Math.cos(a) };
    body.setUserData(e);
    this.statics.push({ k: what, id: e.id, x, y, w, a });
  }

  private buildLevel(): void {
    const { g, level, players } = this.spec;
    const r = this.rand;
    const flip = r() < 0.5;
    const fx = (x: number) => (flip ? WORLD_W - x : x);
    const layout = LAYOUTS[Math.floor(r() * LAYOUTS.length)]!;
    const blocked: Array<{ x: number; y: number; d: number }> = [];
    for (const p of layout) { this.plat(fx(p.x), p.y, p.w, flip ? -(p.a ?? 0) : p.a ?? 0, 'plat'); blocked.push({ x: fx(p.x), y: p.y, d: p.w / 2 + 0.6 }); }
    // Astronauts start along the floor.
    players.forEach((pl, i) => {
      const x = WORLD_W / 2 + (i - (players.length - 1) / 2) * 2.2;
      this.addPlayer(pl.id, pl.color, x, 1.2);
      blocked.push({ x, y: 1.2, d: 2.6 });
    });
    const free = (minY: number, maxY: number, d: number, tries = 40): { x: number; y: number } => {
      for (let i = 0; i < tries; i++) {
        const x = 2.5 + r() * (WORLD_W - 5), y = minY + r() * (maxY - minY);
        if (blocked.every((b) => Math.hypot(b.x - x, b.y - y) > b.d + d)) { blocked.push({ x, y, d }); return { x, y }; }
      }
      const x = 2.5 + r() * (WORLD_W - 5), y = minY + r() * (maxY - minY);
      blocked.push({ x, y, d });
      return { x, y };
    };
    // Bounce pads: on the floor near the walls, sometimes tilted in mid-air.
    for (let i = 0; i < g.pads; i++) {
      if (i < 2) {
        const x = i === 0 ? 3.4 + r() * 3 : WORLD_W - 3.4 - r() * 3;
        this.plat(x, 0.25, 2.6, 0, 'pad');
        blocked.push({ x, y: 0.4, d: 1.6 });
      } else {
        const p = free(4, 12, 1.6);
        this.plat(p.x, p.y, 2.4, (r() - 0.5) * 0.9, 'pad');
      }
    }
    if (g.portals && level >= 1) {
      const a = free(9, 15, 1.2), b = free(2.5, 8, 1.2);
      const ia = this.id(), ib = this.id();
      this.portals.push({ id: ia, x: a.x, y: a.y, pair: ib }, { id: ib, x: b.x, y: b.y, pair: ia });
      this.statics.push({ k: 'portal', id: ia, x: a.x, y: a.y, pair: ib }, { k: 'portal', id: ib, x: b.x, y: b.y, pair: ia });
    }
    const nb = level === 0 ? Math.min(1, g.barriers) : g.barriers;
    for (let i = 0; i < nb; i++) {
      const x = 7 + r() * (WORLD_W - 14), y = 3.2 + r() * 8, h = 4.4;
      const body = this.world.createBody({ type: 'static', position: Vec2(x, y) });
      body.createFixture(new Box(0.18, h / 2), { friction: 0.2, restitution: 0.5, filterCategoryBits: C.BARRIER, filterMaskBits: C.PLAYER });
      const color = players[Math.floor(r() * players.length)]?.color ?? 0;
      const e: Fixed = { k: 'fixed', id: this.id(), body, what: 'barrier', color };
      body.setUserData(e);
      this.barriers.push(e);
      this.statics.push({ k: 'barrier', id: e.id, x, y, h, color });
      blocked.push({ x, y, d: 1.5 });
    }
    for (let i = 0; i < g.mines; i++) {
      const p = free(1, 13, 1.4);
      const m = { id: this.id(), x: p.x, y: p.y };
      this.mines.push(m);
      this.statics.push({ k: 'mine', id: m.id, x: m.x, y: m.y });
    }
    // Aliens.
    const n = g.count[level]! + (players.length >= 4 ? 1 : 0) + (players.length >= 6 ? 1 : 0);
    const kinds = this.roster(n);
    for (const kind of kinds) {
      const p = free(4.5, 15.5, ALIENS[kind].r + 1.4);
      this.addAlien(kind, p.x, p.y);
    }
  }

  private roster(n: number): AlienKind[] {
    const { g, level } = this.spec;
    if (g.id === 'tutorial') return ([['pip'], ['pip', 'rockjelly'], ['thudd', 'pip'], ['pip', 'rockjelly', 'thudd']] as AlienKind[][])[level]!.slice(0, Math.max(1, n));
    const pool = this.spec.aliens.filter((k) => k !== 'glopling');
    const weight = (k: AlienKind) => ({ pip: 3, rockjelly: 2.5, thudd: 2, fuzebelly: 1.6, zipwing: 1.2 + g.tier * 0.2, zappo: 1.2 + g.tier * 0.15, momma: level >= 2 ? 0.8 : 0, glopling: 0 })[k];
    const out: AlienKind[] = [];
    for (let i = 0; i < n; i++) {
      const opts = pool.filter((k) => !(k === 'momma' && out.includes('momma')));
      const tot = opts.reduce((s, k) => s + weight(k), 0);
      let x = this.rand() * tot;
      const pick = opts.find((k) => (x -= weight(k)) <= 0) ?? 'pip';
      out.push(pick);
    }
    return out;
  }

  private addPlayer(p: string, color: number, x: number, y: number): void {
    const body = this.world.createBody({ type: 'dynamic', position: Vec2(x, y), bullet: true, linearDamping: 0.12, angularDamping: 0.6 });
    body.createFixture(new Circle(PLAYER_R), { density: 1, friction: 0.45, restitution: 0.42, filterCategoryBits: C.PLAYER, filterMaskBits: C.ARENA | C.PLAT | C.PLAYER | C.KO | C.ALIEN | C.BARRIER });
    const e: Pl = { k: 'player', id: this.id(), body, p, color, hp: PLAYER_HP, ko: false, ready: true, stunUntil: 0, iframes: 0, inRing: false, portAt: 0, koFor: 0 };
    body.setUserData(e);
    this.ents.set(e.id, e);
  }

  private addAlien(kind: AlienKind, x: number, y: number, color = -1): Al {
    const def = ALIENS[kind];
    const body = this.world.createBody({ type: 'dynamic', position: Vec2(x, y), fixedRotation: true, linearDamping: 2.2, gravityScale: 0 });
    body.createFixture(new Circle(def.r), { density: kind === 'thudd' || kind === 'momma' ? 2.2 : 1.2, friction: 0.3, restitution: 0.5, filterCategoryBits: C.ALIEN, filterMaskBits: C.ARENA | C.PLAYER });
    const max = Math.round(def.hp * this.spec.g.hp * (1 + 0.12 * (this.nPlayers - 1)));
    const e: Al = {
      k: 'alien', id: this.id(), body, kind, r: def.r, hp: max, max, status: 0, until: this.t + this.idleTime() * (0.5 + this.rand() * 0.7),
      color: -1, target: '', home: { x, y }, invuln: 0, lastBy: '', slamY: 0, dashUntil: 0, nibbleAt: 0, wobble: this.rand() * 10, noLock: 0,
    };
    if (kind === 'glopling') { e.status = 4; e.color = color; e.hp = 0; }
    body.setUserData(e);
    this.ents.set(e.id, e);
    this.added.push(this.def(e));
    return e;
  }

  private addShot(kind: Shot['kind'], x: number, y: number, vx: number, vy: number, owner: string, color: number, life: number, target?: string): void {
    const r = kind === 'rock' ? 0.38 : kind === 'bomblet' ? 0.22 : 0.3;
    const body = this.world.createBody({ type: 'dynamic', position: Vec2(x, y), bullet: true, gravityScale: kind === 'rock' || kind === 'bomblet' ? 1 : 0 });
    body.createFixture(new Circle(r), { density: 0.5, friction: 0.2, restitution: kind === 'rock' ? 0.75 : kind === 'bomblet' ? 0.4 : 1, filterCategoryBits: C.SHOT, filterMaskBits: C.ARENA | C.PLAT });
    body.setLinearVelocity(Vec2(vx, vy));
    const e: Shot = { k: 'shot', id: this.id(), body, kind, r, color, owner, dies: this.t + life, target };
    body.setUserData(e);
    this.ents.set(e.id, e);
    this.added.push(this.def(e));
  }

  def(e: Ent): SgBody {
    const p = e.body.getPosition();
    const base = { id: e.id, x: p.x, y: p.y, a: e.body.getAngle() };
    if (e.k === 'player') return { ...base, k: 'player', p: e.p, color: e.color };
    if (e.k === 'alien') return { ...base, k: 'alien', kind: e.kind, r: e.r };
    if (e.k === 'shot') return { ...base, k: 'shot', kind: e.kind, r: e.r, color: e.color };
    throw new Error('no def');
  }

  allDefs(): SgBody[] {
    const out: SgBody[] = [...this.statics];
    for (const e of this.ents.values()) if (e.k !== 'fixed') out.push(this.def(e));
    if (this.orb) out.push({ k: 'orb', id: this.orb.id, x: this.orb.x, y: this.orb.y, a: 0, power: this.orb.power });
    if (this.ring) out.push({ k: 'ring', id: this.ring.id, x: this.ring.x, y: this.ring.y, a: 0, r: this.ring.r });
    return out;
  }

  // ------------------------------------------------------------------ helpers

  private idleTime(): number {
    const [a, b] = this.spec.g.idle;
    return a + this.rand() * (b - a);
  }
  private players(): Pl[] { return [...this.ents.values()].filter((e): e is Pl => e.k === 'player'); }
  private aliens(): Al[] { return [...this.ents.values()].filter((e): e is Al => e.k === 'alien'); }
  private byP(p: string): Pl | undefined { return this.players().find((x) => x.p === p); }
  private prism(): boolean { return this.power?.kind === 'prism' && this.power.until > this.t; }
  private has(k: PowerKind): boolean { return this.power?.kind === k && this.power.until > this.t; }
  private remove(e: Ent): void {
    if (!this.ents.has(e.id)) return;
    this.ents.delete(e.id);
    this.kill.push(() => this.world.destroyBody(e.body));
    this.gone.push(e.id);
  }
  private livePlayers(): Pl[] { return this.players().filter((p) => !p.ko); }

  // ------------------------------------------------------------------ input

  /** Fling a player. Returns false if they can't right now. */
  fling(p: string, ang: number, pow: number): boolean {
    const e = this.byP(p);
    if (!e || e.ko || !e.ready || e.stunUntil > this.t) return false;
    const v = flingSpeed(pow, this.prism());
    e.body.setLinearVelocity(Vec2(Math.cos(ang) * v, Math.sin(ang) * v));
    e.body.setAngularVelocity(-Math.cos(ang) * v * 0.8);
    e.ready = false;
    this.events.push({ k: 'fling', p });
    return true;
  }

  state(p: string): { x: number; y: number; vx: number; vy: number; hp: number; ko: boolean; ready: boolean; stunned: boolean } | null {
    const e = this.byP(p);
    if (!e) return null;
    const pos = e.body.getPosition(), v = e.body.getLinearVelocity();
    return { x: pos.x, y: pos.y, vx: v.x, vy: v.y, hp: Math.max(0, Math.ceil(e.hp)), ko: e.ko, ready: e.ready && e.stunUntil <= this.t, stunned: e.stunUntil > this.t };
  }

  /** What a bot might go for. */
  targets(): { aliens: Array<{ x: number; y: number; status: AlienStatus; color: number; kind: AlienKind }>; ko: Array<{ x: number; y: number; p: string }>; orb: { x: number; y: number } | null } {
    return {
      aliens: this.aliens().map((a) => ({ ...a.body.getPosition(), status: a.status, color: a.color, kind: a.kind })),
      ko: this.players().filter((p) => p.ko).map((p) => ({ ...p.body.getPosition(), p: p.p })),
      orb: this.orb ? { x: this.orb.x, y: this.orb.y } : null,
    };
  }

  aliensLeft(): number { return this.aliens().length; }
  floating(): string[] { return this.players().filter((p) => p.ko).map((p) => p.p); }

  removePlayer(p: string): void {
    const e = this.byP(p);
    if (e) this.remove(e);
  }

  // ------------------------------------------------------------------ contacts

  private onPreSolve(c: Contact): void {
    const a = c.getFixtureA().getBody().getUserData() as Ent, b = c.getFixtureB().getBody().getUserData() as Ent;
    for (const [x, y] of [[a, b], [b, a]] as const) {
      if (x.k === 'fixed' && x.what === 'barrier' && y.k === 'player' && (y.color === x.color || this.prism())) c.setEnabled(false);
    }
  }

  private onBegin(c: Contact): void {
    const fa = c.getFixtureA(), fb = c.getFixtureB();
    const a = fa.getBody().getUserData() as Ent, b = fb.getBody().getUserData() as Ent;
    for (const [x, y, fy] of [[a, b, fb], [b, a, fa]] as Array<[Ent, Ent, Fixture]>) {
      if (x.k !== 'player') continue;
      if (y.k === 'fixed' && y.what === 'barrier' && (y.color === x.color || this.prism())) continue;
      void fy;
      if (!x.ko) x.ready = true;
      if (y.k === 'player') this.playerTouch(x, y);
      else if (y.k === 'alien') this.alienTouch(x, y);
      else if (y.k === 'fixed' && y.what === 'pad' && !x.ko) this.padBoost(x, y);
    }
  }

  private padBoost(p: Pl, pad: Fixed): void {
    this.kill.push(() => {
      const v = p.body.getLinearVelocity();
      const along = v.x * pad.nx! + v.y * pad.ny!;
      const want = 17;
      const add = want - along;
      if (add > 0) p.body.setLinearVelocity(Vec2(v.x + pad.nx! * add, v.y + pad.ny! * add));
    });
    const pos = p.body.getPosition();
    this.events.push({ k: 'bounce', x: pos.x, y: pos.y });
  }

  private playerTouch(x: Pl, y: Pl): void {
    if (x.ko || !y.ko) return;
    // x bumps a floating teammate back to life.
    this.kill.push(() => this.revive(y, x));
  }

  private revive(p: Pl, by: Pl): void {
    if (!p.ko) return;
    p.ko = false;
    p.hp = REVIVE_HP;
    p.ready = true;
    p.iframes = this.t + 1.2;
    p.body.setGravityScale(1);
    const f = p.body.getFixtureList()!;
    f.setFilterData({ groupIndex: 0, categoryBits: C.PLAYER, maskBits: C.ARENA | C.PLAT | C.PLAYER | C.KO | C.ALIEN | C.BARRIER });
    this.events.push({ k: 'revive', p: p.p, by: by.p });
    this.hooks.credit(by.p, Math.round(250 * this.spec.g.mult), 'revives');
  }

  private alienTouch(p: Pl, al: Al): void {
    if (p.ko) return;
    const pv = p.body.getLinearVelocity(), av = al.body.getLinearVelocity();
    const rel = Math.hypot(pv.x - av.x, pv.y - av.y);
    const at = p.body.getPosition();
    // Rams and slams hurt the astronaut, not the alien.
    if (al.status === 3 && (al.kind === 'zipwing' || al.kind === 'thudd')) {
      this.hurtPlayer(p, al.kind === 'zipwing' ? HIT.ram : HIT.slam);
      if (al.kind === 'thudd') this.kill.push(() => this.slam(al));
      return;
    }
    if (al.kind === 'glopling' && al.nibbleAt < this.t && rel < 6) {
      al.nibbleAt = this.t + 1;
      this.hurtPlayer(p, HIT.nibble);
    }
    if (rel < 3) return;
    this.hooks.credit(p.p, 0, 'hits');
    this.events.push({ k: 'hit', x: at.x, y: at.y, f: Math.min(1, rel / 22) });
    if (this.has('scatter')) {
      for (let i = 0; i < 3; i++) {
        const ang = Math.PI / 2 + (i - 1) * 0.9;
        this.kill.push(() => this.addShot('bomblet', at.x, at.y + 0.3, Math.cos(ang) * 6, Math.sin(ang) * 6, p.p, p.color, 0.8));
      }
    }
    this.strike(al, p.p, p.color, Math.max(0, rel - 4) * 1.9);
  }

  /** Any blow to an alien: from an astronaut, a bomblet, a mine. */
  private strike(al: Al, by: string, color: number, raw: number): void {
    if (!this.ents.has(al.id)) return;
    if (al.status === 4) {
      if (color === al.color || this.prism()) this.kill.push(() => this.finish(al, by));
      else { const p = al.body.getPosition(); this.events.push({ k: 'nope', x: p.x, y: p.y }); }
      return;
    }
    if (this.has('stasis') && (al.status === 0 || al.color === color)) { al.status = 6; al.until = this.t + 5; al.color = -1; }
    else if (al.status === 1 || al.status === 2) { al.status = 5; al.until = this.t + 2.2; al.color = -1; }
    // A brief guard against one astronaut's bounce counting twice; teammates piling on always land.
    if (al.invuln > this.t && al.lastBy === by) return;
    let dmg = raw * (this.has('megahit') ? 4 : 1) * (this.prism() ? 1.25 : 1);
    if (dmg < 1) return;
    dmg = Math.min(dmg, al.hp);
    al.hp -= dmg;
    al.lastBy = by;
    al.invuln = this.t + 0.8;
    const p = al.body.getPosition();
    this.events.push({ k: 'dmg', x: p.x, y: p.y + al.r, n: Math.round(dmg), col: color });
    this.hooks.credit(by, 0, 'dmg', dmg);
    if (al.hp <= 0.5) this.crack(al);
  }

  /** Out of health: lock to one astronaut's colour. Only they can finish it. */
  private crack(al: Al): void {
    al.hp = 0;
    al.status = 4;
    al.until = 0;
    const live = this.livePlayers();
    const pool = live.length ? live : this.players();
    al.color = pool[Math.floor(this.rand() * pool.length)]?.color ?? 0;
    al.noLock = 0;
  }

  private finish(al: Al, by: string): void {
    if (!this.ents.has(al.id)) return;
    const p = al.body.getPosition();
    const cash = Math.round(ALIENS[al.kind].value * this.spec.g.mult);
    this.events.push({ k: 'kill', id: al.id, x: p.x, y: p.y, p: by, cash, kind: al.kind });
    this.hooks.credit(by, cash, 'kills');
    this.remove(al);
    if (al.kind === 'fuzebelly') this.explode(p.x, p.y, RADIUS.bomb, HIT.bomb * 0.5, by, al.color);
  }

  private hurtPlayer(p: Pl, n: number): void {
    if (p.ko || p.iframes > this.t || this.has('shield')) return;
    p.hp -= n * this.spec.g.dmg;
    p.iframes = this.t + 0.7;
    this.events.push({ k: 'hurt', p: p.p, n: Math.round(n * this.spec.g.dmg) });
    this.hooks.hurt(p.p);
    if (p.hp <= 0) this.knockOut(p);
  }

  private knockOut(p: Pl): void {
    p.hp = 0;
    p.ko = true;
    p.ready = false;
    p.stunUntil = 0;
    p.koFor = 0;
    this.kill.push(() => {
      p.body.setGravityScale(-0.25);
      p.body.getFixtureList()!.setFilterData({ groupIndex: 0, categoryBits: C.KO, maskBits: C.ARENA | C.PLAYER });
    });
    this.events.push({ k: 'ko', p: p.p });
  }

  private explode(x: number, y: number, r: number, toPlayers: number, by: string, color: number, toAliens = 0): void {
    this.events.push({ k: 'boom', x, y, r, col: color });
    for (const p of this.livePlayers()) {
      const q = p.body.getPosition();
      const d = Math.hypot(q.x - x, q.y - y);
      if (d > r + PLAYER_R) continue;
      if (toPlayers > 0) this.hurtPlayer(p, toPlayers * (1 - 0.4 * (d / (r + PLAYER_R))));
      const k = (1 - d / (r + 1)) * 9;
      p.body.applyLinearImpulse(Vec2(((q.x - x) / (d || 1)) * k * p.body.getMass(), (((q.y - y) / (d || 1)) * k + 3) * p.body.getMass()), q, true);
      p.ready = true;
    }
    if (toAliens > 0) for (const al of this.aliens()) {
      const q = al.body.getPosition();
      if (Math.hypot(q.x - x, q.y - y) > r + al.r) continue;
      this.strike(al, by, color, toAliens);
    }
  }

  private slam(al: Al): void {
    if (al.status !== 3 || al.kind !== 'thudd') return;
    const p = al.body.getPosition();
    this.explode(p.x, p.y - al.r * 0.6, RADIUS.slam, HIT.slam, '', -1);
    al.body.setLinearVelocity(Vec2(0, 0));
    this.idle(al);
  }

  private idle(al: Al): void {
    al.status = 0;
    al.color = -1;
    al.target = '';
    al.until = this.t + this.idleTime();
  }

  // ------------------------------------------------------------------ stepping

  step(seconds: number): void {
    const n = Math.max(1, Math.round(seconds / DT));
    for (let i = 0; i < n; i++) {
      this.world.step(DT, 8, 3);
      this.t += DT;
      for (const f of this.kill.splice(0)) f();
      this.tick();
    }
  }

  private tick(): void {
    const t = this.t;
    for (const p of this.players()) this.tickPlayer(p);
    for (const al of this.aliens()) this.tickAlien(al);
    for (const e of [...this.ents.values()]) if (e.k === 'shot') this.tickShot(e);
    // Power-ups.
    if (this.power && this.power.until <= t) this.power = null;
    if (!this.orb && t >= this.orbAt && this.spec.powers.length) {
      const kind = this.spec.guaranteePower && t < 5 ? 'scatter' : this.spec.powers[Math.floor(this.rand() * this.spec.powers.length)]!;
      const x = 3 + this.rand() * (WORLD_W - 6), y = 3 + this.rand() * 10;
      this.orb = { id: this.id(), x, y, power: kind, dies: t + 12 };
      this.added.push({ k: 'orb', id: this.orb.id, x, y, a: 0, power: kind });
    }
    if (this.orb) {
      const o = this.orb;
      const grab = this.livePlayers().find((p) => { const q = p.body.getPosition(); return Math.hypot(q.x - o.x, q.y - o.y) < PLAYER_R + 0.75; });
      if (grab) {
        grab.ready = true;
        this.events.push({ k: 'grab', p: grab.p, power: o.power });
        this.hooks.credit(grab.p, 0, 'powers');
        if (o.power === 'mend') {
          if (this.ring) this.gone.push(this.ring.id);
          this.ring = { id: this.id(), x: o.x, y: o.y, r: 2.6, dies: t + 12 };
          this.added.push({ k: 'ring', id: this.ring.id, x: o.x, y: o.y, a: 0, r: 2.6 });
        } else this.power = { kind: o.power, until: t + POWER_S };
      }
      if (grab || o.dies <= t) {
        this.gone.push(o.id);
        this.orb = null;
        this.orbAt = t + 12 + this.rand() * 8;
      }
    }
    if (this.ring && this.ring.dies <= t) { this.gone.push(this.ring.id); this.ring = null; }
    // Barriers change colour every few seconds.
    if (this.barriers.length && t >= this.barrierAt) {
      this.barrierAt = t + 8;
      const cols = [...new Set(this.players().map((p) => p.color))];
      for (const b of this.barriers) {
        const next = cols[(cols.indexOf(b.color!) + 1) % cols.length] ?? 0;
        if (next !== b.color) { b.color = next; this.events.push({ k: 'barrier', id: b.id, color: next }); }
      }
    }
    const live = this.livePlayers().length;
    this.koAll = live === 0 && this.players().length ? this.koAll + DT : 0;
  }

  private tickPlayer(p: Pl): void {
    const t = this.t;
    const pos = p.body.getPosition();
    if (p.ko) {
      p.koFor += DT;
      // Float up to the roof, then drift along it.
      const v = p.body.getLinearVelocity();
      if (pos.y > WORLD_H - 2.5) p.body.applyForceToCenter(Vec2((Math.sin(t * 0.6 + p.id) * 3 - v.x) * 0.8, (WORLD_H - 2 - pos.y) * 4 - v.y * 1.5), true);
      else p.body.applyForceToCenter(Vec2(-v.x * 0.6, 0), true);
      return;
    }
    // Ring of mending: heal each time you enter it.
    if (this.ring) {
      const inside = Math.hypot(pos.x - this.ring.x, pos.y - this.ring.y) < this.ring.r;
      if (inside && !p.inRing && p.hp < PLAYER_HP) {
        p.hp = Math.min(PLAYER_HP, p.hp + 20);
        this.events.push({ k: 'heal', p: p.p, x: pos.x, y: pos.y });
      }
      p.inRing = inside;
    }
    // Portals.
    if (p.portAt < t) for (const port of this.portals) {
      if (Math.hypot(pos.x - port.x, pos.y - port.y) > 0.85) continue;
      const to = this.portals.find((q) => q.id === port.pair)!;
      const v = p.body.getLinearVelocity();
      const sp = Math.hypot(v.x, v.y) || 1;
      p.body.setPosition(Vec2(to.x + (v.x / sp) * 1.1, to.y + (v.y / sp) * 1.1));
      p.portAt = t + 0.7;
      p.ready = true;
      this.events.push({ k: 'port', x: pos.x, y: pos.y, x2: to.x, y2: to.y });
      break;
    }
    // Mines.
    for (const m of [...this.mines]) {
      if (Math.hypot(pos.x - m.x, pos.y - m.y) > PLAYER_R + 0.45) continue;
      this.mines = this.mines.filter((x) => x !== m);
      this.gone.push(m.id);
      this.explode(m.x, m.y, RADIUS.mine, HIT.mine, p.p, p.color, 30);
    }
    if (pos.x < -2 || pos.x > WORLD_W + 2 || pos.y < -2 || pos.y > WORLD_H + 2) { p.body.setPosition(Vec2(WORLD_W / 2, 2)); p.body.setLinearVelocity(Vec2(0, 0)); }
  }

  private tickAlien(al: Al): void {
    const t = this.t;
    const pos = al.body.getPosition();
    const def = ALIENS[al.kind];
    const g = this.spec.g;
    const target = al.target ? this.byP(al.target) : undefined;
    const drift = (k = 1) => {
      const hx = al.home.x + Math.sin(t * 0.45 + al.wobble) * 1.6, hy = al.home.y + Math.sin(t * 0.7 + al.wobble * 2) * 0.9;
      al.body.applyForceToCenter(Vec2((hx - pos.x) * 6 * k * al.body.getMass(), (hy - pos.y) * 6 * k * al.body.getMass()), true);
    };
    // Mines catch aliens too.
    for (const m of [...this.mines]) {
      if (Math.hypot(pos.x - m.x, pos.y - m.y) > al.r + 0.4) continue;
      this.mines = this.mines.filter((x) => x !== m);
      this.gone.push(m.id);
      this.explode(m.x, m.y, RADIUS.mine, HIT.mine, al.lastBy, -1, 30);
    }
    switch (al.status) {
      case 0: { // idle
        drift();
        if (t < al.until || al.kind === 'glopling') break;
        const live = this.livePlayers();
        if (!live.length) { al.until = t + 1; break; }
        const tg = live[Math.floor(this.rand() * live.length)]!;
        al.target = tg.p;
        al.color = tg.color;
        al.status = 1;
        al.until = t + def.charge * g.speed * (1 + 0.1 * (this.nPlayers - 1));
        break;
      }
      case 1: // powering up
        drift(0.6);
        if (!target || target.ko) { this.idle(al); break; }
        if (t >= al.until) this.windUp(al, target);
        break;
      case 2: { // wind-up
        if (al.kind === 'thudd') al.body.setLinearVelocity(Vec2(0, 0));
        else drift(0.3);
        if (t >= al.until) this.attack(al, target);
        break;
      }
      case 3: // attacking
        if (al.kind === 'thudd') {
          al.body.setLinearVelocity(Vec2(0, -24));
          if (pos.y <= al.slamY || pos.y <= al.r + 0.15) this.slam(al);
        } else if (al.kind === 'zipwing') {
          if (t >= al.dashUntil) this.idle(al);
        } else this.idle(al);
        break;
      case 4: { // cracked: dazed, waiting for the right colour
        if (al.kind === 'glopling') {
          const near = this.livePlayers().sort((a, b) => dist(a.body.getPosition(), pos) - dist(b.body.getPosition(), pos))[0];
          if (near) { const q = near.body.getPosition(); al.body.applyForceToCenter(Vec2((q.x - pos.x) * 1.4 * al.body.getMass(), (q.y - pos.y) * 1.4 * al.body.getMass()), true); }
        } else drift(0.25);
        const owner = this.livePlayers().some((p) => p.color === al.color);
        al.noLock = owner ? 0 : al.noLock + DT;
        if (al.noLock > 5 && this.livePlayers().length) {
          const live = this.livePlayers();
          al.color = live[Math.floor(this.rand() * live.length)]!.color;
          al.noLock = 0;
          if (al.kind === 'glopling') for (const o of this.aliens()) if (o.kind === 'glopling') o.color = al.color;
        }
        break;
      }
      case 5: case 6: // stunned / frozen
        if (al.status === 6) al.body.setLinearVelocity(Vec2(0, 0));
        else drift(0.3);
        if (t >= al.until) this.idle(al);
        break;
    }
    if (pos.x < -1 || pos.x > WORLD_W + 1 || pos.y < -1 || pos.y > WORLD_H + 1) al.body.setPosition(Vec2(al.home.x, al.home.y));
  }

  private windUp(al: Al, tg: Pl): void {
    const q = tg.body.getPosition();
    const from = al.body.getPosition();
    const n = this.nPlayers;
    al.status = 2;
    al.until = this.t + 0.55;
    const tele = (x: number, y: number) => {
      x = Math.max(al.r + 0.6, Math.min(WORLD_W - al.r - 0.6, x));
      y = Math.max(al.r + 0.6, Math.min(WORLD_H - al.r - 0.6, y));
      this.events.push({ k: 'tele', x: from.x, y: from.y, x2: x, y2: y });
      al.body.setPosition(Vec2(x, y));
      al.body.setLinearVelocity(Vec2(0, 0));
    };
    if (al.kind === 'thudd') {
      tele(q.x, Math.min(WORLD_H - 1.6, q.y + 5.5));
      al.slamY = Math.max(al.r, q.y);
      al.until = this.t + 0.75 * this.spec.g.speed + 0.25;
    } else if (al.kind === 'fuzebelly') {
      tele(q.x + (from.x < q.x ? -1.7 : 1.7), q.y + 0.6);
      al.until = this.t + 2.2 * this.spec.g.speed * (1 + 0.15 * (n - 1));
    } else if (al.kind === 'zipwing') al.until = this.t + 0.25;
  }

  private attack(al: Al, tg: Pl | undefined): void {
    const from = al.body.getPosition();
    al.status = 3;
    if (!tg || tg.ko) { if (al.kind !== 'fuzebelly') return this.idle(al); }
    const q0 = tg ? tg.body.getPosition() : from;
    const tv = tg ? tg.body.getLinearVelocity() : Vec2(0, 0);
    // Aim where they'll be, not where they are (harder gauntlets lead better).
    const lead = Math.min(0.9, Math.hypot(q0.x - from.x, q0.y - from.y) / 12) * Math.min(1, 1.2 - this.spec.g.speed * 0.5);
    const q = { x: q0.x + tv.x * lead, y: q0.y + Math.max(-4, tv.y) * lead };
    const dx = q.x - from.x, dy = q.y - from.y, d = Math.hypot(dx, dy) || 1;
    const shotV = 10 / Math.sqrt(this.spec.g.speed);
    switch (al.kind) {
      case 'pip': {
        const n = this.spec.g.tier >= 3 ? 3 : 1;
        for (let i = 0; i < n; i++) {
          const a = Math.atan2(dy, dx) + (i - (n - 1) / 2) * 0.22;
          this.addShot('ball', from.x + Math.cos(a) * (al.r + 0.3), from.y + Math.sin(a) * (al.r + 0.3), Math.cos(a) * shotV, Math.sin(a) * shotV, '', al.color, 4);
        }
        break;
      }
      case 'rockjelly':
        for (const s of [-1, 1]) {
          const vx = dx / 1.1 + s * 2.5, vy = dy / 1.1 + 0.5 * GRAVITY * 1.1;
          const sp = Math.hypot(vx, vy), k = Math.min(1, 18 / sp);
          this.addShot('rock', from.x + s * 0.5, from.y + 0.3, vx * k, vy * k, '', al.color, 3);
        }
        break;
      case 'zappo':
        for (const s of [-0.35, 0.35]) {
          const a = Math.atan2(dy, dx) + s;
          this.addShot('zap', from.x + Math.cos(a) * (al.r + 0.3), from.y + Math.sin(a) * (al.r + 0.3), Math.cos(a) * 4, Math.sin(a) * 4, '', al.color, 6, tg?.p);
        }
        break;
      case 'fuzebelly':
        this.explode(from.x, from.y, RADIUS.bomb, HIT.bomb, '', al.color);
        break;
      case 'zipwing':
        al.body.setLinearVelocity(Vec2((dx / d) * 20, (dy / d) * 20));
        al.dashUntil = this.t + 0.6;
        return;
      case 'thudd':
        return;
      case 'momma': {
        const kids = this.aliens().filter((a) => a.kind === 'glopling').length;
        const live = this.livePlayers();
        const col = live.length ? live[Math.floor(this.rand() * live.length)]!.color : 0;
        for (let i = 0; i < Math.min(3, 6 - kids); i++) {
          const x = 3 + this.rand() * (WORLD_W - 6), y = 3 + this.rand() * 11;
          this.events.push({ k: 'tele', x: from.x, y: from.y, x2: x, y2: y });
          this.addAlien('glopling', x, y, col);
        }
        break;
      }
    }
    this.idle(al);
  }

  private tickShot(s: Shot): void {
    const pos = s.body.getPosition();
    if (s.kind === 'zap' && s.target) {
      const tg = this.byP(s.target);
      if (tg && !tg.ko) {
        const q = tg.body.getPosition(), v = s.body.getLinearVelocity();
        const want = Math.atan2(q.y - pos.y, q.x - pos.x), cur = Math.atan2(v.y, v.x);
        let dA = want - cur;
        while (dA > Math.PI) dA -= Math.PI * 2;
        while (dA < -Math.PI) dA += Math.PI * 2;
        const na = cur + Math.max(-0.02, Math.min(0.02, dA));
        s.body.setLinearVelocity(Vec2(Math.cos(na) * 4, Math.sin(na) * 4));
      }
    }
    if (s.kind === 'bomblet') {
      if (this.t >= s.dies) {
        this.remove(s);
        this.explode(pos.x, pos.y, RADIUS.scatter, 0, s.owner, s.color, 14);
      }
      return;
    }
    // Enemy fire hits astronauts.
    for (const p of this.livePlayers()) {
      const q = p.body.getPosition();
      if (Math.hypot(q.x - pos.x, q.y - pos.y) > PLAYER_R + s.r) continue;
      this.remove(s);
      if (s.kind === 'rock') this.explode(pos.x, pos.y, RADIUS.rock, HIT.rock, '', s.color);
      else if (s.kind === 'zap') {
        this.hurtPlayer(p, HIT.zap);
        if (!this.has('shield')) { p.stunUntil = this.t + (this.nPlayers > 1 ? 3 : 1.5); p.ready = false; }
        this.events.push({ k: 'hit', x: q.x, y: q.y, f: 0.4 });
      } else this.hurtPlayer(p, HIT.ball);
      return;
    }
    if (this.t >= s.dies) {
      this.remove(s);
      if (s.kind === 'rock') this.explode(pos.x, pos.y, RADIUS.rock, HIT.rock, '', s.color);
    }
  }

  // ------------------------------------------------------------------ reporting

  drain(): { b: number[]; al: number[]; gone: number[]; ev: SgEvent[]; added: SgBody[] } {
    const b: number[] = [];
    const al: number[] = [];
    for (const e of this.ents.values()) {
      if (e.k === 'fixed') continue;
      const p = e.body.getPosition();
      b.push(e.id, Math.round(p.x * 100), Math.round(p.y * 100), Math.round(e.body.getAngle() * 100));
      if (e.k === 'alien') {
        const fuse = e.kind === 'fuzebelly' && e.status === 2 ? Math.max(0, Math.round((e.until - this.t) * 10)) : 0;
        al.push(e.id, e.status, e.color, Math.round((e.hp / e.max) * 100), fuse);
      }
    }
    const r = { b, al, gone: this.gone, ev: this.events, added: this.added };
    this.gone = [];
    this.events = [];
    this.added = [];
    return r;
  }

  playerInfo(p: string): { hp: number; ko: boolean; ready: boolean; stunned: boolean } {
    const s = this.state(p);
    return s ? { hp: s.hp, ko: s.ko, ready: s.ready, stunned: s.stunned } : { hp: 0, ko: true, ready: false, stunned: false };
  }
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** A bot's fling from (x, y) toward (tx, ty): the lowest arc that gets there, with some wobble. */
export function aimFrom(x: number, y: number, tx: number, ty: number, skill: number): { a: number; p: number } {
  const dx = tx - x, dy = ty - y, g = GRAVITY;
  for (let p = 0.35; p <= 1.001; p += 0.05) {
    const v = flingSpeed(p);
    const disc = v ** 4 - g * (g * dx * dx + 2 * dy * v * v);
    if (disc < 0) continue;
    const a = Math.atan2(v * v - Math.sqrt(disc), g * dx);
    const wob = (1 - skill) * 0.12;
    return { a: a + (Math.random() - 0.5) * wob, p: Math.max(0, Math.min(1, p + 0.05 + (Math.random() - 0.5) * wob)) };
  }
  return { a: Math.atan2(dy + 4, dx), p: 1 };
}
