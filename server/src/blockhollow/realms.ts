import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { DIMS, REALM_CODE, type Dim, type DimEntities, type PlayerSave, type RealmCreate, type RealmInfo } from '../../../client/src/voxel/net/protocol';

/**
 * Blockhollow realms: worlds kept on this server. Each realm is one JSON file in REALMS_DIR
 * (default server/data/realms). On a host whose disk is wiped on every deploy (Render's free
 * tier), set REALMS_DIR to a persistent disk's mount path or realms vanish on redeploy.
 */
export const REALMS_DIR = resolve(process.env.REALMS_DIR ?? join(fileURLToPath(new URL('.', import.meta.url)), '../../data/realms'));

export interface DimData {
  edits: Map<number, Map<number, number>>;
  be: Map<string, unknown>;
  decor: Map<string, unknown>;
  ents: DimEntities;
}
export interface Realm {
  id: string; name: string; seed: string; mode: 'survival' | 'creative'; owner: string; ownerName: string;
  created: number; played: number; generation: number; pvp: boolean;
  ticks: number; raining: boolean; thunder: boolean; weatherTimer: number; thunderTimer: number;
  dragon: { hp: number; defeated: boolean };
  dims: Record<Dim, DimData>;
  players: Record<string, { name: string; save: PlayerSave | null }>;
}
type RealmFile = Omit<Realm, 'dims'> & { dims: Record<Dim, { edits: [number, number[]][]; be: [string, unknown][]; decor: [string, unknown][]; ents: DimEntities }> };

const cache = new Map<string, Realm>();
/** Live player counts per realm (rooms report in). */
export const online = new Map<string, number>();

const emptyDim = (): DimData => ({ edits: new Map(), be: new Map(), decor: new Map(), ents: { mobs: [], drops: [], initialized: [] } });
const file = (id: string): string => join(REALMS_DIR, `${id}.json`);
const ensureDir = (): void => { if (!existsSync(REALMS_DIR)) mkdirSync(REALMS_DIR, { recursive: true }); };

export function loadRealm(id: string): Realm | null {
  if (!REALM_CODE.test(id)) return null;
  const hit = cache.get(id); if (hit) return hit;
  if (!existsSync(file(id))) return null;
  try {
    const raw = JSON.parse(readFileSync(file(id), 'utf8')) as RealmFile;
    const dims = {} as Record<Dim, DimData>;
    for (const d of DIMS) {
      const s = raw.dims?.[d], dd = emptyDim();
      if (s) {
        for (const [k, flat] of s.edits ?? []) { const m = new Map<number, number>(); for (let i = 0; i < flat.length; i += 2) m.set(flat[i], flat[i + 1]); dd.edits.set(k, m); }
        for (const [k, v] of s.be ?? []) dd.be.set(k, v);
        for (const [k, v] of s.decor ?? []) dd.decor.set(k, v);
        dd.ents = s.ents ?? dd.ents;
      }
      dims[d] = dd;
    }
    const realm: Realm = { ...raw, dims };
    cache.set(id, realm);
    return realm;
  } catch (e) { console.error('[realms] could not read', id, e); return null; }
}
export function saveRealm(r: Realm): void {
  ensureDir();
  const dims = {} as RealmFile['dims'];
  for (const d of DIMS) {
    const s = r.dims[d];
    dims[d] = { edits: [...s.edits].map(([k, m]) => [k, [...m].flat()]), be: [...s.be], decor: [...s.decor], ents: s.ents };
  }
  const out: RealmFile = { ...r, dims }, tmp = `${file(r.id)}.tmp`;
  writeFileSync(tmp, JSON.stringify(out)); renameSync(tmp, file(r.id));
}
/** Drop a realm from memory once its room has closed (it is on disk). */
export const forget = (id: string): void => { cache.delete(id); };

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode(): string {
  for (let n = 0; n < 1000; n++) { let c = ''; for (let i = 0; i < 6; i++) c += ALPHA[Math.floor(Math.random() * ALPHA.length)]; if (!existsSync(file(c)) && !cache.has(c)) return c; }
  throw new Error('No free realm codes');
}
const clean = (raw: unknown, max: number, fallback: string): string => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?'#()]/gu, '').trim().slice(0, max) || fallback;
const pidOk = (p: unknown): p is string => typeof p === 'string' && /^[a-z0-9]{8,40}$/i.test(p);

export function createRealm(o: RealmCreate): Realm {
  const id = newCode(), now = Date.now();
  const r: Realm = {
    id, name: clean(o.name, 32, 'New Realm'), seed: clean(o.seed, 32, String(Math.floor(Math.random() * 2 ** 31))), mode: o.mode === 'creative' ? 'creative' : 'survival',
    owner: o.pid, ownerName: clean(o.ownerName, 16, 'Player'), created: now, played: now, generation: 2, pvp: o.pvp !== false,
    ticks: 0, raining: false, thunder: false, weatherTimer: 12000 + Math.random() * 24000, thunderTimer: 12000 + Math.random() * 168000,
    dragon: { hp: 200, defeated: false }, dims: { overworld: emptyDim(), nether: emptyDim(), end: emptyDim() }, players: {},
  };
  cache.set(id, r); saveRealm(r);
  return r;
}
function info(r: Realm, pid: string): RealmInfo {
  return { id: r.id, name: r.name, seed: r.seed, mode: r.mode, owner: r.owner, ownerName: r.ownerName, created: r.created, played: r.played, online: online.get(r.id) ?? 0, mine: r.owner === pid, pvp: r.pvp !== false };
}
/** Realms this player owns, plus any listed codes (realms they joined). */
export function listRealms(pid: string, codes: string[]): RealmInfo[] {
  ensureDir();
  const out: RealmInfo[] = [], seen = new Set<string>();
  for (const f of readdirSync(REALMS_DIR)) {
    if (!f.endsWith('.json')) continue;
    const id = f.slice(0, -5), want = codes.includes(id);
    // Owned realms need the owner field: read the head of the file only when not cached.
    const r = cache.get(id) ?? (want || ownerOf(id) === pid ? loadRealm(id) : null);
    if (r && (r.owner === pid || want) && !seen.has(id)) { seen.add(id); out.push(info(r, pid)); }
  }
  return out.sort((a, b) => b.played - a.played);
}
const owners = new Map<string, string>();
function ownerOf(id: string): string {
  let o = owners.get(id);
  if (o === undefined) { try { const head = readFileSync(file(id), 'utf8').slice(0, 600), m = head.match(/"owner":"([^"]+)"/); o = m?.[1] ?? ''; } catch { o = ''; } owners.set(id, o); }
  return o;
}

// ── HTTP: /bh/realms (list, create, delete) ─────────────────────────────────────────────────────
function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((res) => {
    let s = ''; req.on('data', (d) => { s += d; if (s.length > 1e5) req.destroy(); });
    req.on('end', () => { try { res(JSON.parse(s || '{}')); } catch { res({}); } });
  });
}
function json(res: ServerResponse, code: number, data: unknown): void {
  res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data));
}
export function realmsHttp(req: IncomingMessage, res: ServerResponse, next: () => void): void {
  const url = new URL(req.url ?? '/', 'http://x');
  if (!url.pathname.startsWith('/bh/')) return next();
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type'); res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }
  if (url.pathname === '/bh/realms' && req.method === 'GET') {
    const pid = url.searchParams.get('pid') ?? '', codes = (url.searchParams.get('codes') ?? '').split(',').map((c) => c.trim().toUpperCase()).filter((c) => REALM_CODE.test(c)).slice(0, 50);
    if (!pidOk(pid)) return json(res, 400, { error: 'bad player id' });
    return json(res, 200, listRealms(pid, codes));
  }
  if (url.pathname === '/bh/realms' && req.method === 'POST') {
    void body(req).then((b) => {
      if (!pidOk(b.pid)) return json(res, 400, { error: 'bad player id' });
      const mine = listRealms(b.pid as string, []).length;
      if (mine >= 10) return json(res, 400, { error: 'You can own up to 10 realms. Delete one first.' });
      const r = createRealm(b as unknown as RealmCreate); owners.set(r.id, r.owner);
      json(res, 200, info(r, r.owner));
    });
    return;
  }
  if (url.pathname === '/bh/realms/delete' && req.method === 'POST') {
    void body(req).then((b) => {
      const id = String(b.id ?? '').toUpperCase(), r = loadRealm(id);
      if (!r) return json(res, 404, { error: 'No such realm' });
      if (r.owner !== b.pid) return json(res, 403, { error: 'Only the owner can delete a realm' });
      if ((online.get(id) ?? 0) > 0) return json(res, 400, { error: 'People are playing in it right now' });
      cache.delete(id); owners.delete(id); try { unlinkSync(file(id)); } catch { /* gone */ }
      json(res, 200, { ok: true });
    });
    return;
  }
  json(res, 404, { error: 'not found' });
}
