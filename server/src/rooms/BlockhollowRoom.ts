import { Room, ServerError, type Client } from '@colyseus/core';
import { BH_MAX, BH_VERSION, BhMsg, DIMS, ckey, type BhAuth, type BhJoin, type BhPeer, type BhPose, type BhWelcome, type Dim, type DimEntities, type PlayerSave } from '../../../client/src/voxel/net/protocol';
import { forget, loadRealm, online, saveRealm, type Realm } from '../blockhollow/realms';
import { LAN_MODE } from '../lan';

interface Peer extends BhPeer { order: number; sleeping: boolean }
const isDim = (d: unknown): d is Dim => d === 'overworld' || d === 'nether' || d === 'end';
const clean = (raw: unknown): string => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 16) || 'Player';
const night = (t: number): boolean => { const d = ((t % 24000) + 24000) % 24000; return d > 12540 && d < 23460; };

/**
 * One live Blockhollow realm. The server stores the world (edits, containers, decorations, the
 * creatures each dimension's authority last uploaded, every player's save), keeps the clock and
 * weather, picks an authority per dimension and relays everything else.
 */
export class BlockhollowRoom extends Room {
  override maxClients = BH_MAX;
  private realm!: Realm;
  private peers = new Map<string, Peer>();
  private auth: Partial<Record<Dim, string>> = {};
  private order = 0;
  private dirty = false;
  /** Open containers: `dim|key` → session id. */
  private locks = new Map<string, string>();
  /** Counting down to morning while everyone's asleep. */
  private sleepTimer: { clear(): void } | null = null;

  override onCreate(o: BhJoin): void {
    const r = loadRealm(String(o?.realm ?? '').toUpperCase());
    if (!r) throw new ServerError(4004, 'That realm does not exist.');
    this.realm = r; this.autoDispose = true;
    void this.setMetadata({ realm: r.id, game: 'blockhollow' });
    // Clock and weather (Java-style timers), 20 ticks a second.
    this.clock.setInterval(() => {
      r.ticks++;
      if (--r.weatherTimer <= 0) { r.raining = !r.raining; r.weatherTimer = r.raining ? 6000 + Math.random() * 9000 : 14000 + Math.random() * 40000; }
      if (--r.thunderTimer <= 0) { r.thunder = !r.thunder; r.thunderTimer = r.thunder ? 3600 + Math.random() * 12000 : 12000 + Math.random() * 168000; }
      if (r.ticks % 100 === 0) this.broadcast(BhMsg.Clock, { ticks: r.ticks, raining: r.raining, thunder: r.thunder });
    }, 50);
    this.clock.setInterval(() => { if (this.dirty) { this.dirty = false; saveRealm(r); } }, 20000);

    this.onMessage(BhMsg.Pose, (c, p: BhPose) => {
      const peer = this.peers.get(c.sessionId); if (!peer || !p || !isDim(p.dim)) return;
      if (p.dim !== peer.dim) { const was = peer.dim; this.unlockAll(c.sessionId); peer.dim = p.dim; this.broadcast(BhMsg.Peer, this.pub(peer)); this.elect(was); this.elect(p.dim); this.resync(p.dim, c.sessionId); this.sleepCheck(); }
      if (peer.sleeping && !(p.flags & 32)) { peer.sleeping = false; this.sleepCheck(); }
      this.broadcast(BhMsg.Pose, { ...p, sid: c.sessionId }, { except: c });
    });
    this.onMessage(BhMsg.Edits, (c, m: { dim: Dim; e: number[] }) => {
      if (!m || !isDim(m.dim) || !Array.isArray(m.e) || m.e.length % 4) return;
      const d = this.realm.dims[m.dim], out: number[] = [];
      for (let i = 0; i < m.e.length; i += 4) {
        const x = m.e[i] | 0, y = m.e[i + 1] | 0, z = m.e[i + 2] | 0, v = m.e[i + 3] | 0;
        if (y < 1 || y > 383) continue;
        const k = ckey(x >> 4, z >> 4), idx = (y << 8) | ((z & 15) << 4) | (x & 15);
        let cm = d.edits.get(k); if (!cm) d.edits.set(k, (cm = new Map()));
        if (cm.get(idx) === v) continue;
        cm.set(idx, v); out.push(x, y, z, v);
      }
      if (out.length) { this.dirty = true; this.broadcast(BhMsg.Edits, { dim: m.dim, e: out }, { except: c }); }
    });
    this.onMessage(BhMsg.Be, (c, m: { dim: Dim; key: string; be: unknown }) => {
      if (!m || !isDim(m.dim) || typeof m.key !== 'string') return;
      const d = this.realm.dims[m.dim]; if (m.be) d.be.set(m.key, m.be); else d.be.delete(m.key);
      this.dirty = true; this.broadcast(BhMsg.Be, m, { except: c });
    });
    this.onMessage(BhMsg.Decor, (c, m: { dim: Dim; op: string; nid: string; d?: unknown }) => {
      if (!m || !isDim(m.dim) || typeof m.nid !== 'string') return;
      const d = this.realm.dims[m.dim];
      if (m.op === 'del') d.decor.delete(m.nid); else if (m.d) d.decor.set(m.nid, m.d);
      this.dirty = true; this.broadcast(BhMsg.Decor, m, { except: c });
    });
    this.onMessage(BhMsg.Snap, (c, s: { dim: Dim }) => {
      if (!s || !isDim(s.dim) || this.auth[s.dim] !== c.sessionId) return;
      for (const p of this.peers.values()) if (p.dim === s.dim && p.sid !== c.sessionId) this.clients.getById(p.sid)?.send(BhMsg.Snap, s);
    });
    this.onMessage(BhMsg.Fx, (c, f: { dim: Dim }) => {
      if (!f || !isDim(f.dim)) return;
      for (const p of this.peers.values()) if (p.dim === f.dim && p.sid !== c.sessionId) this.clients.getById(p.sid)?.send(BhMsg.Fx, { ...f, from: c.sessionId });
    });
    this.onMessage(BhMsg.Pvp, (c, m: { to: string; dmg: number }) => {
      const a = this.peers.get(c.sessionId), b = this.peers.get(m?.to);
      if (!a || !b || a.dim !== b.dim || this.realm.pvp === false || !(Number(m.dmg) > 0)) return;
      this.clients.getById(b.sid)?.send(BhMsg.Pvp, { ...m, dmg: Math.min(40, Number(m.dmg)), by: a.name, from: a.sid });
    });
    this.onMessage(BhMsg.Died, (c, m: { text: string }) => {
      const p = this.peers.get(c.sessionId), text = String(m?.text ?? 'died').slice(0, 80);
      if (p) this.broadcast(BhMsg.System, { text: `${p.name} ${text}` });
    });
    this.onMessage(BhMsg.Lock, (c, m: { dim: Dim; keys: string[] }) => {
      if (!m || !isDim(m.dim) || !Array.isArray(m.keys)) return;
      const keys = m.keys.map((k) => `${m.dim}|${k}`), by = keys.map((k) => this.locks.get(k)).find((s) => s && s !== c.sessionId);
      if (by) { c.send(BhMsg.Locked, { ok: false, keys: m.keys, by: this.peers.get(by)?.name ?? 'Someone' }); return; }
      for (const k of keys) this.locks.set(k, c.sessionId);
      c.send(BhMsg.Locked, { ok: true, keys: m.keys });
      this.broadcast(BhMsg.Locks, { dim: m.dim, keys: m.keys, sid: c.sessionId });
    });
    this.onMessage(BhMsg.Unlock, (c, m: { dim: Dim; keys: string[] }) => {
      if (!m || !isDim(m.dim) || !Array.isArray(m.keys)) return;
      const freed = m.keys.filter((k) => this.locks.get(`${m.dim}|${k}`) === c.sessionId);
      for (const k of freed) this.locks.delete(`${m.dim}|${k}`);
      if (freed.length) this.broadcast(BhMsg.Locks, { dim: m.dim, keys: freed, sid: null });
    });
    this.onMessage(BhMsg.ToAuth, (c, m: { dim: Dim }) => {
      if (!m || !isDim(m.dim)) return;
      const a = this.auth[m.dim]; if (a && a !== c.sessionId) this.clients.getById(a)?.send(BhMsg.ToAuth, { ...m, from: c.sessionId });
    });
    this.onMessage(BhMsg.ToPeer, (_c, m: { to: string }) => { if (m && typeof m.to === 'string') this.clients.getById(m.to)?.send(BhMsg.ToPeer, m); });
    this.onMessage(BhMsg.Chat, (c, m: { text: string }) => {
      const p = this.peers.get(c.sessionId), text = String(m?.text ?? '').slice(0, 256).trim();
      if (p && text) this.broadcast(BhMsg.Chat, { name: p.name, text });
    });
    this.onMessage(BhMsg.Sleep, (c, m: { on: boolean }) => {
      const p = this.peers.get(c.sessionId); if (!p || p.sleeping === !!m?.on) return;
      p.sleeping = !!m?.on;
      // Tell everyone who's in bed and who the night is still waiting for.
      const over = [...this.peers.values()].filter((q) => q.dim === 'overworld'), up = over.filter((q) => !q.sleeping);
      if (p.sleeping && p.dim === 'overworld' && night(this.realm.ticks)) this.broadcast(BhMsg.System, { text: up.length ? `${p.name} is in bed (${over.length - up.length}/${over.length}) — waiting for ${up.map((q) => q.name).join(', ')}` : over.length > 1 ? `${p.name} is in bed — everyone's asleep` : `${p.name} is in bed` });
      this.sleepCheck();
    });
    this.onMessage(BhMsg.SavePlayer, (c, s: PlayerSave) => {
      const p = this.peers.get(c.sessionId); if (!p || !s || !Array.isArray(s.pos)) return;
      this.realm.players[p.pid] = { name: p.name, save: s }; this.dirty = true;
    });
    this.onMessage(BhMsg.SaveDim, (c, m: { dim: Dim; data: DimEntities; dragon?: { hp: number; defeated: boolean } }) => {
      if (!m || !isDim(m.dim) || this.auth[m.dim] !== c.sessionId || !m.data) return;
      this.realm.dims[m.dim].ents = { mobs: Array.isArray(m.data.mobs) ? m.data.mobs : [], drops: Array.isArray(m.data.drops) ? m.data.drops : [], initialized: Array.isArray(m.data.initialized) ? m.data.initialized : [] };
      if (m.dim === 'end' && m.dragon) this.realm.dragon = { hp: Number(m.dragon.hp) || 0, defeated: !!m.dragon.defeated };
      this.dirty = true;
    });
  }

  override onJoin(client: Client, o: BhJoin): void {
    if (o?.version !== BH_VERSION) throw new ServerError(4000, 'Game version mismatch — refresh the page.');
    if (typeof o.pid !== 'string' || !/^[a-z0-9]{8,40}$/i.test(o.pid)) throw new ServerError(4002, 'Missing player id.');
    // The same person joining twice (another tab): the older connection leaves.
    for (const p of this.peers.values()) if (p.pid === o.pid) this.clients.getById(p.sid)?.leave(4003, 'You joined this realm somewhere else.');
    const r = this.realm, rec = r.players[o.pid], name = clean(o.name);
    const dim: Dim = rec?.save && isDim(rec.save.dim) ? rec.save.dim : 'overworld';
    const peer: Peer = { sid: client.sessionId, pid: o.pid, name, dim, order: this.order++, sleeping: false };
    this.peers.set(client.sessionId, peer);
    r.players[o.pid] = { name, save: rec?.save ?? null }; r.played = Date.now(); this.dirty = true;
    online.set(r.id, this.peers.size);
    const dims: BhWelcome['dims'] = {};
    for (const d of DIMS) { const s = r.dims[d]; dims[d] = { edits: [...s.edits].map(([k, m]) => [k, [...m].flat()]), be: [...s.be], decor: [...s.decor.values()] }; }
    const w: BhWelcome = {
      sid: client.sessionId, realm: { id: r.id, name: r.name, seed: r.seed, mode: r.mode, owner: r.owner, ownerName: r.ownerName, generation: r.generation, pvp: r.pvp !== false },
      ticks: r.ticks, raining: r.raining, thunder: r.thunder, dims, dragon: r.dragon, you: rec?.save ?? null,
      peers: [...this.peers.values()].filter((p) => p.sid !== client.sessionId).map((p) => this.pub(p)), auth: { ...this.auth }, lan: LAN_MODE, locks: [...this.locks],
    };
    client.send(BhMsg.Welcome, w);
    this.broadcast(BhMsg.Peer, this.pub(peer), { except: client });
    this.broadcast(BhMsg.System, { text: `${name} joined the game` });
    this.elect(dim); this.resync(dim, client.sessionId);
  }

  override onLeave(client: Client): void {
    const p = this.peers.get(client.sessionId); if (!p) return;
    this.peers.delete(client.sessionId); online.set(this.realm.id, this.peers.size); this.unlockAll(client.sessionId);
    this.broadcast(BhMsg.Gone, { sid: p.sid });
    this.broadcast(BhMsg.System, { text: `${p.name} left the game` });
    if (this.auth[p.dim] === p.sid) delete this.auth[p.dim];
    this.elect(p.dim); this.sleepCheck();
  }

  override onDispose(): void { online.set(this.realm.id, 0); saveRealm(this.realm); forget(this.realm.id); }

  /** Close whatever containers this player had open (left, changed dimension). */
  private unlockAll(sid: string): void {
    const by = new Map<string, string[]>();
    for (const [k, s] of this.locks) if (s === sid) { this.locks.delete(k); const [d, key] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)]; by.set(d, [...(by.get(d) ?? []), key]); }
    for (const [dim, keys] of by) this.broadcast(BhMsg.Locks, { dim, keys, sid: null });
  }
  /** Someone new in a dimension: its authority sends every creature's look in the next snapshot. */
  private resync(dim: Dim, sid: string): void { const a = this.auth[dim]; if (a && a !== sid) this.clients.getById(a)?.send(BhMsg.Resync, {}); }
  private pub(p: Peer): BhPeer { return { sid: p.sid, pid: p.pid, name: p.name, dim: p.dim }; }
  /** Keep a dimension's authority while they stay; otherwise the longest-present player there takes over. */
  private elect(dim: Dim): void {
    const here = [...this.peers.values()].filter((p) => p.dim === dim).sort((a, b) => a.order - b.order), cur = this.auth[dim];
    if (cur && here.some((p) => p.sid === cur)) return;
    const next = here[0]?.sid;
    if (next === cur) return;
    if (next) this.auth[dim] = next; else delete this.auth[dim];
    if (!next) return;
    const msg: BhAuth = { dim, sid: next };
    this.broadcast(BhMsg.Auth, msg, { except: this.clients.getById(next) ?? undefined });
    this.clients.getById(next)?.send(BhMsg.Auth, { ...msg, data: this.realm.dims[dim].ents });
    for (const p of here) if (p.sid !== next) { this.clients.getById(next)?.send(BhMsg.Resync, {}); break; }
  }
  /**
   * Everyone in the Overworld in bed at night: after a few seconds of sleep, it's morning (Java's
   * default 100%). One player in bed is never enough while another is up — and if anyone gets up
   * (or arrives) before the night has passed, it doesn't.
   */
  private sleepCheck(): void {
    const all = (): Peer[] | null => { const over = [...this.peers.values()].filter((p) => p.dim === 'overworld'); return over.length && over.every((p) => p.sleeping) && night(this.realm.ticks) ? over : null; };
    if (!all()) { this.sleepTimer?.clear(); this.sleepTimer = null; return; }
    if (this.sleepTimer) return;
    this.sleepTimer = this.clock.setTimeout(() => {
      this.sleepTimer = null;
      const over = all(); if (!over) return;
      const r = this.realm; r.ticks += 24000 - (((r.ticks % 24000) + 24000) % 24000); r.raining = false; r.thunder = false; r.weatherTimer = 14000 + Math.random() * 40000;
      for (const p of over) p.sleeping = false;
      this.broadcast(BhMsg.Morning, { ticks: r.ticks }); this.dirty = true;
    }, 4000);
  }
}
