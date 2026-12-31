import { Room, ServerError, type Client } from '@colyseus/core';
import { Game, TICK, NADE_KINDS, UNIT_KINDS, UNIT_HP, type GameEvent, type SoldierSetup } from '../../../client/src/fps/sim/game';
import { BotBrain } from '../../../client/src/fps/sim/bots';
import { MAP, ZMAP } from '../../../client/src/fps/sim/maps';
import { DEFAULT_CLASSES, fixLoadout, type Loadout } from '../../../client/src/fps/sim/weapons';
import type { Input } from '../../../client/src/fps/sim/player';
import { FP_MAX, FP_ZM_MAX, FP_VERSION, FpMsg, unpackInput, type FpBegin, type FpConfig, type FpFire, type FpInput, type FpJoin, type FpLobby, type FpSnap } from '../../../client/src/fps/net/protocol';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';
import { LAN_MODE } from '../lan';
import { NetProbe } from '../netdebug';
import { FastLane } from '../fastlane';

interface Member {
  id: string;
  name: string;
  team: 0 | 1;
  loadout: Loadout;
  camos: Record<string, string>;
  connected: boolean;
  /** Round-trip time the client reports (ms). */
  ping: number;
}

const BOT_NAMES = ['Ghost', 'Soap', 'Price', 'Gaz', 'Roach', 'Nikolai', 'Yuri', 'Farah', 'Alex', 'Kyle', 'Hesh', 'Logan', 'Keegan', 'Merrick', 'Kick', 'Ajax', 'Rook', 'Dutch', 'Ripper', 'Sarge', 'Vasquez', 'Mara', 'Tank', 'Hawk', 'Wolf', 'Viper', 'Echo', 'Bishop', 'Reyes', 'Kowalski', 'Novak', 'Ortiz', 'Sasha', 'Dmitri'];
const clean = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 16) || 'Soldier';
const SERVER_EVENTS = new Set<GameEvent['k']>(['shot', 'hit', 'kill', 'medal', 'score', 'explosion', 'streakEarned', 'streakUsed', 'heliShot', 'heliDown', 'flag', 'hpMove', 'tag', 'over', 'reload', 'melee', 'grenadeThrow', 'unitShot', 'unitDown', 'bite', 'flashed', 'stunned',
  // Zombies.
  'zround', 'zroundEnd', 'zpts', 'zbuy', 'zdeny', 'zboard', 'zhit', 'zdown', 'zrevived', 'zbleed', 'zperk', 'zpower', 'zdrop', 'zgrab', 'zbox', 'zpap', 'zswing', 'zthunder', 'zspawn', 'zdoor', 'zover']);

/** Sanitise a loadout from a client (unknown ids fall back to defaults). */
function safeLoadout(l: Loadout | undefined): Loadout {
  const lo = fixLoadout(l && typeof l === 'object' ? l : undefined);
  lo.name = clean(lo.name);
  return lo;
}

/**
 * Zero Hour match server: an authoritative 60 Hz game. Humans send inputs
 * (queued and applied one per tick) and their shots (validated and resolved with
 * lag compensation); bots fill the teams. 30 Hz snapshots + event stream.
 */
export class FpsRoom extends Room {
  override maxClients = FP_MAX;
  private members = new Map<string, Member>();
  private hostId = '';
  private config: FpConfig = { mode: 'tdm', map: 'culdesac', bots: 4, skill: 'regular' };
  private phase: FpLobby['phase'] = 'lobby';
  private game: Game | null = null;
  private brains: BotBrain | null = null;
  private ids: string[] = [];
  private acc = 0;
  private botTick = 0;
  private snapAcc = 0;
  private probe = new NetProbe('zerohour');
  private lane!: FastLane;
  private boardAcc = 0;
  private overTimer = 0;
  private readonly botInputs = new Map<string, Input>();

  override onCreate(o: Partial<FpJoin>): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(o?.visibility !== 'public');
    void this.setMetadata({ code: this.roomId, game: 'zerohour' });
    // A zombies lobby starts in zombies (the host can still switch modes).
    if (o?.kind === 'zombies') {
      this.config = { ...this.config, mode: 'zombies', map: 'nachtkino', bots: 0 };
      this.maxClients = FP_ZM_MAX;
    }
    this.onMessage(FpMsg.Config, (c, cfg: Partial<FpConfig>) => {
      if (c.sessionId !== this.hostId || this.phase !== 'lobby') return;
      if (cfg.mode && ['tdm', 'ffa', 'dom', 'hp', 'kc', 'zombies'].includes(cfg.mode)) this.config.mode = cfg.mode;
      if (cfg.map && MAP[cfg.map] && !ZMAP[cfg.map]) this.config.map = cfg.map;
      // Zombies has its own map; multiplayer never runs on it.
      if (this.config.mode === 'zombies') this.config.map = 'nachtkino';
      else if (ZMAP[this.config.map]) this.config.map = 'culdesac';
      // Four survivors in zombies (the matchmaker then opens a new lobby for the fifth).
      this.maxClients = this.config.mode === 'zombies' ? Math.max(FP_ZM_MAX, this.members.size) : FP_MAX;
      if (this.config.mode === 'zombies') for (const m of this.members.values()) m.team = 0;
      if (typeof cfg.bots === 'number') this.config.bots = Math.max(0, Math.min(9, Math.round(cfg.bots)));
      if (cfg.skill && ['recruit', 'regular', 'hardened', 'veteran'].includes(cfg.skill)) this.config.skill = cfg.skill;
      this.sendLobby();
    });
    this.onMessage(FpMsg.Team, (c, m: { team?: number }) => {
      const me = this.members.get(c.sessionId);
      if (me && this.phase === 'lobby' && (m.team === 0 || m.team === 1)) me.team = m.team;
      this.sendLobby();
    });
    this.onMessage(FpMsg.Start, (c) => {
      if (c.sessionId !== this.hostId || this.phase !== 'lobby') return;
      this.start();
    });
    this.lane = new FastLane(this);
    // Inputs come several times over (the last few unacknowledged ones each time — a lost
    // packet costs nothing): take each seq once, in order.
    this.lane.on(FpMsg.Input, (c, batch: FpInput[]) => {
      const s = this.game?.soldier(c.sessionId);
      if (!s || !Array.isArray(batch)) return;
      let last = s.queue.length ? s.queue[s.queue.length - 1]!.seq : s.ackSeq;
      for (const raw of batch.slice(0, 30)) {
        if (!Array.isArray(raw)) continue;
        const inp = unpackInput(raw);
        if (!(inp.seq > last)) continue;
        s.queue.push(inp);
        last = inp.seq;
      }
      if (s.queue.length > 30) s.queue.splice(0, s.queue.length - 10);
    });
    this.onMessage(FpMsg.Fire, (c, f: FpFire) => {
      const g = this.game;
      const s = g?.soldier(c.sessionId);
      if (!g || !s || !s.alive || g.phase !== 'play' || !f || !Array.isArray(f.d)) return;
      const w = g.weapon(s);
      // Lenient but real checks: ammo, fire rate, not mid-reload / swap / knife.
      if (w.ammo <= 0 || s.reloadT > 0.05 || s.swapT > 0.05 || s.meleeT > 0.05) return;
      if (g.time < s.nextFire - 0.06) return;
      const dirs = f.d.slice(0, 12).filter((d) => Array.isArray(d) && d.length === 3 && d.every(Number.isFinite)).map((d) => {
        const l = Math.hypot(d[0]!, d[1]!, d[2]!) || 1;
        return [d[0]! / l, d[1]! / l, d[2]! / l] as [number, number, number];
      });
      const at = Number.isFinite(f.at) ? Math.max(g.time - 0.6, Math.min(g.time, f.at)) : null;
      const o = Array.isArray(f.o) && f.o.every(Number.isFinite) ? (f.o as [number, number, number]) : undefined;
      g.fire(s, dirs.length ? dirs : null, at, o);
    });
    this.onMessage(FpMsg.Class, (c, l: Loadout) => {
      const m = this.members.get(c.sessionId);
      const lo = safeLoadout(l);
      if (m) m.loadout = lo;
      const s = this.game?.soldier(c.sessionId);
      if (s) s.nextLoadout = lo;
    });
    this.lane.on(FpMsg.Ping, (c, m: { t: number; rtt?: number }) => {
      const mem = this.members.get(c.sessionId);
      if (mem && Number.isFinite(m?.rtt)) mem.ping = Math.max(0, Math.min(9999, Math.round(m.rtt!)));
      this.lane.send(c, FpMsg.Ping, { t: m?.t ?? 0 });
    });
    this.setSimulationInterval((ms) => this.update(ms / 1000), 1000 / 60);
    console.log(`[zerohour ${this.roomId}] created`);
  }

  override onJoin(client: Client, o: FpJoin): void {
    if (o?.version !== FP_VERSION) throw new ServerError(4000, 'Game version mismatch — refresh the page.');
    if (this.config.mode === 'zombies' && this.members.size >= FP_ZM_MAX) throw new ServerError(4002, 'Lobby full (zombies is up to 4 players).');
    if (this.phase === 'playing' && this.game) {
      // Join in progress: drop straight into the smaller team.
      const t0 = this.game.soldiers.filter((s) => s.team === 0 && !s.bot).length;
      const t1 = this.game.soldiers.filter((s) => s.team === 1 && !s.bot).length;
      const team: 0 | 1 = t0 <= t1 ? 0 : 1;
      const m: Member = { id: client.sessionId, name: clean(o?.name), team, loadout: safeLoadout(o?.loadout), camos: o?.camos ?? {}, connected: true, ping: 0 };
      this.members.set(client.sessionId, m);
      // Replace a bot on that team if there is one.
      const bot = this.game.soldiers.find((s) => s.bot && s.team === team);
      if (bot) this.game.remove(bot.id);
      const setup: SoldierSetup = { id: m.id, name: m.name, team, bot: false, loadout: m.loadout, camos: m.camos };
      const s = this.game.add(setup);
      s.remote = true;
      this.ids = this.game.soldiers.map((x) => x.id);
      this.sendLobby();
      // Only the newcomer starts a match; everyone else just mirrors the roster change (same order, so snapshot indices agree).
      client.send(FpMsg.Begin, this.beginMsg());
      this.broadcast(FpMsg.Events, [{ k: 'joined', who: setup, removed: bot?.id ?? '' } satisfies GameEvent], { except: client });
      return;
    }
    if (this.members.size >= FP_MAX) throw new ServerError(4002, 'Lobby full.');
    const t0 = [...this.members.values()].filter((m) => m.team === 0).length;
    const team: 0 | 1 = this.config.mode === 'zombies' || t0 <= this.members.size - t0 ? 0 : 1;
    this.members.set(client.sessionId, { id: client.sessionId, name: clean(o?.name), team, loadout: safeLoadout(o?.loadout), camos: o?.camos ?? {}, connected: true, ping: 0 });
    if (!this.hostId) this.hostId = client.sessionId;
    this.sendLobby();
  }

  override async onDrop(client: Client): Promise<void> {
    const m = this.members.get(client.sessionId);
    if (m) m.connected = false;
    const s = this.game?.soldier(client.sessionId);
    if (s) s.connected = false;
    this.sendLobby();
    await this.allowReconnection(client, 20);
  }

  override onReconnect(client: Client): void {
    const m = this.members.get(client.sessionId);
    if (m) m.connected = true;
    const s = this.game?.soldier(client.sessionId);
    if (s) s.connected = true;
    this.sendLobby();
    if (this.game) client.send(FpMsg.Begin, this.beginMsg());
  }

  override onLeave(client: Client): void {
    this.lane.drop(client.sessionId);
    this.members.delete(client.sessionId);
    if (this.game) {
      // A bot takes over the seat.
      const s = this.game.soldier(client.sessionId);
      if (s && this.game.horde) s.connected = false;
      else if (s) {
        s.bot = true;
        s.remote = false;
        s.name = `${s.name} (bot)`;
      }
    }
    if (this.hostId === client.sessionId) this.hostId = this.members.keys().next().value ?? '';
    this.sendLobby();
    if (!this.members.size && this.game) {
      this.game = null;
      this.phase = 'lobby';
    }
  }

  override onDispose(): void {
    this.lane.dispose();
    releaseRoomCode(this.roomId);
  }

  private beginMsg(): FpBegin {
    const g = this.game!;
    return { map: g.map.id, mode: g.mode, seed: 1, lan: LAN_MODE, roster: g.soldiers.map((s) => ({ id: s.id, name: s.name, team: s.team, bot: s.bot, loadout: s.loadout, camos: s.camos })), time: g.time };
  }

  private start(): void {
    const c = this.config;
    const setups: SoldierSetup[] = [...this.members.values()].map((m) => ({ id: m.id, name: m.name, team: m.team, bot: false, loadout: m.loadout, camos: m.camos }));
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    const camoPool = ['none', 'woodland', 'desert', 'urban', 'digital', 'tiger'];
    let bi = 0;
    const addBot = (team: 0 | 1) => {
      const l = DEFAULT_CLASSES[Math.floor(Math.random() * DEFAULT_CLASSES.length)]!;
      setups.push({ id: `bot${bi++}`, name: names.pop() ?? `Bot${bi}`, team, bot: true, loadout: l, camos: { [l.primary]: camoPool[Math.floor(Math.random() * camoPool.length)]! } });
    };
    if (c.mode === 'zombies') for (const s of setups) s.team = 0; // everyone together, no bots
    else if (c.mode === 'ffa') for (let i = setups.length; i < Math.max(2, c.bots * 2); i++) addBot(0);
    else for (const t of [0, 1] as const) for (let i = setups.filter((s) => s.team === t).length; i < c.bots; i++) addBot(t);
    // ZH_TIME_LIMIT (seconds): short matches for tools/zh-online.mjs.
    const short = Number(process.env.ZH_TIME_LIMIT) || 0;
    this.game = new Game(c.map, { mode: c.mode, ...(short ? { timeLimit: short } : {}) }, setups);
    for (const s of this.game.soldiers) s.remote = !s.bot;
    this.brains = new BotBrain(this.game, c.skill);
    this.ids = this.game.soldiers.map((s) => s.id);
    this.phase = 'playing';
    this.acc = this.snapAcc = 0;
    this.sendLobby();
    this.broadcast(FpMsg.Begin, this.beginMsg());
    console.log(`[zerohour ${this.roomId}] match: ${c.mode} on ${c.map}, ${setups.length} soldiers`);
  }

  private update(dt: number): void {
    this.probe.begin();
    this.tick(dt);
    for (const s of this.game?.soldiers ?? []) if (s.remote) this.probe.queue(s.queue.length);
    this.probe.end(this.clients);
  }

  private tick(dt: number): void {
    const g = this.game;
    if (!g) return;
    if (this.phase === 'over') {
      this.overTimer -= dt;
      if (this.overTimer <= 0) {
        this.phase = 'lobby';
        this.game = null;
        this.sendLobby();
      }
      return;
    }
    this.acc = Math.min(this.acc + dt, 0.25);
    const events: GameEvent[] = [];
    while (this.acc >= TICK) {
      this.acc -= TICK;
      // Bots think at 30 Hz on internet servers (they're most of a match's CPU, and small
      // hosts like Render's free tier fall behind at 60); their inputs hold for the odd ticks.
      if (LAN_MODE || (this.botTick++ & 1) === 0) {
        this.botInputs.clear();
        this.brains?.update(LAN_MODE ? TICK : TICK * 2, this.botInputs);
      }
      g.step(this.botInputs);
      for (const e of g.events.splice(0)) if (SERVER_EVENTS.has(e.k)) events.push(e);
    }
    if (events.length) this.broadcast(FpMsg.Events, events);
    this.snapAcc += dt;
    this.boardAcc += dt;
    // Snapshots at a steady 60 (LAN) / 30 Hz: carry the remainder (resetting to 0 made a
    // 60 Hz target land every other update — 30 Hz in clumps).
    const every = LAN_MODE ? 1 / 60 : 1 / 30;
    if (this.snapAcc >= every - 0.002) {
      this.snapAcc = Math.min(this.snapAcc - every, every);
      this.sendSnaps();
    }
    if (g.phase === 'over') {
      this.phase = 'over';
      this.overTimer = 15;
      this.sendSnaps();
      this.sendLobby();
    }
  }

  private sendSnaps(): void {
    const g = this.game!;
    const r = (v: number, k = 100) => Math.round(v * k) / k;
    const rows = g.soldiers.map((s) => {
      const bits = (s.alive ? 1 : 0) | (s.m.crouched ? 2 : 0) | (s.m.sprinting ? 4 : 0) | (s.m.slide > 0 ? 8 : 0) | (s.m.onGround ? 16 : 0) | (s.reloadT > 0 ? 32 : 0);
      return [this.ids.indexOf(s.id), r(s.m.x), r(s.m.y), r(s.m.z), r(s.m.yaw, 1000), r(s.m.pitch, 1000), r(s.m.vx), r(s.m.vy), r(s.m.vz), bits, s.cur, Math.ceil(s.hp), r(s.respawnIn, 10), r(s.adsT)];
    });
    const sendBoard = this.boardAcc >= 1;
    if (sendBoard) this.boardAcc = 0;
    const base = {
      t: g.time,
      tick: g.tickCount,
      s: rows,
      score: [g.score[0], g.score[1]] as [number, number],
      timeLeft: r(g.timeLeft, 10),
      phase: g.phase,
      warmup: g.warmup,
      flags: g.flags.map((f) => [f.owner, r(f.progress), f.capturing] as [number, number, number]),
      tags: g.tags.map((t) => [t.id, t.team, r(t.x), r(t.y), r(t.z)] as [number, number, number, number, number]),
      helis: g.helis.map((h) => [h.id, h.team, r(h.x), r(h.y), r(h.z), r(h.angle)] as [number, number, number, number, number, number]),
      nades: g.grenades.map((n) => [n.id, r(n.x), r(n.y), r(n.z), NADE_KINDS.indexOf(n.kind), n.rest || n.stuck ? 1 : 0] as [number, number, number, number, number, number]),
      units: g.units.map((u) => [u.id, UNIT_KINDS.indexOf(u.kind), u.team, this.ids.indexOf(u.owner), r(u.x), r(u.y), r(u.z), r(u.yaw, 1000), r(u.pitch, 1000), r(u.hp / UNIT_HP[u.kind]), r(u.until - g.time, 10)]),
      smokes: g.smokes.map((m) => [m.id, r(m.x), r(m.y), r(m.z), r(g.time - m.t0, 10), r(m.until - g.time, 10)]),
      fires: g.fires.map((f) => [f.id, r(f.x), r(f.y), r(f.z), r(f.r), r(f.until - g.time, 10)]),
      cuav: [...g.cuav.entries()].filter(([, t]) => t > g.time).map(([k, t]) => [k, r(t - g.time, 10)] as [string, number]),
      uav: [...g.uav.entries()].filter(([, t]) => t > g.time).map(([k, t]) => [k, r(t - g.time, 10)] as [string, number]),
      barrels: g.barrels.map((b) => (b.alive ? 1 : 0)),
      board: sendBoard ? g.soldiers.map((s) => [this.ids.indexOf(s.id), s.kills, s.deaths, s.assists, s.score, this.members.get(s.id)?.ping ?? 0]) : undefined,
      zm: g.horde?.snap(this.ids),
      w: g.horde ? g.soldiers.map((s) => [this.ids.indexOf(s.id), s.weapons[0].def.id, s.weapons[1].def.id] as [number, string, string]) : undefined,
    };
    for (const client of this.clients) {
      const s = g.soldier(client.sessionId);
      if (!s) continue;
      const snap: FpSnap = {
        ...base,
        me: [s.ackSeq, s.weapons[0].ammo, s.weapons[0].reserve, s.weapons[1].ammo, s.weapons[1].reserve, r(s.reloadT), r(s.swapT), s.grenades, s.streak, s.kills, s.deaths, s.score, s.assists, s.m.slide, s.tacticals, r(Math.max(0, s.blindT - g.time), 10), r(Math.max(0, s.stunT - g.time), 10), s.ctrl],
        streaks: s.streaks,
        marks: g.soldiers.filter((t) => t.alive && g.enemies(s, t) && g.marked(s, t)).map((t) => [this.ids.indexOf(t.id), 5] as [number, number]),
      };
      this.lane.send(client, FpMsg.Snap, snap);
      this.probe.sent(snap);
    }
  }

  private sendLobby(): void {
    const l: FpLobby = { code: this.roomId, phase: this.phase, hostId: this.hostId, config: this.config, players: [...this.members.values()].map((m) => ({ id: m.id, name: m.name, team: m.team, connected: m.connected })), lan: LAN_MODE };
    this.broadcast(FpMsg.Lobby, l);
  }
}
