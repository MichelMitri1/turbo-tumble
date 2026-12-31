/** Raises a floor plan into walls with real openings, floors, stairs, roofs and furnished rooms, once per plan; each house on the island is a turned and tinted copy. Three-free. */
import { STOREY } from './config';
import type { Rise, Solid } from './island';
import { LETTER, PLANS, SKINS, type Kind, type Plan, type PlanName, type Skin, type SkinName } from './plans';
import { rng } from './props';
import { finish, furnish, type Hung, type Thing, type Wall } from './rooms';

const T = 0.25, H = STOREY, C = 2;
/** Colours settled when a house is placed: its walls, ground floor, roof, trim and paint. */
export const DYE = { wall: -1, low: -2, roof: -3, trim: -4, paint: -5 } as const;
/** A solid in the plan's own space: u right, v towards the front. `thin`: the axis its two finishes face along (1 u, 2 up, 3 v). */
export interface Slab { k: Solid['kind']; u0: number; y0: number; v0: number; u1: number; y1: number; v1: number; rise: Rise; mat: 0 | 1 | 2; hp: number; tint: number; surf: number; thin: number; fa: number; fb: number; fy: number }
export interface Draft {
  plan: Plan; skin: Skin; W: number; D: number; floors: number; top: number;
  slabs: Slab[]; hung: Hung[]; things: Thing[]; spots: Array<[number, number, number]>; lamps: number[][];
  /** What it looks like from far off. */
  shells: Slab[];
  /** The ground it covers, in pieces, and its outside doors: where, which way they face, how wide. */
  feet: Array<[number, number, number, number]>; doors: Array<[number, number, number, number]>;
  /** Every way out that needs a step down, porches included. */
  steps: Array<[number, number, number, number]>;
  /** The ground floor as places joined by doors: which place each cell belongs to (−1 none), and doors between places (−1 outdoors). */
  place: number[]; ways: Array<[number, number, number, number]>;
  /** Anything that cannot be walked to; the checks want this empty. */
  faults: string[];
}
type Open = { k: 'win' | 'door'; at: number; h: number; sill: number; head: number; trim?: string; tint?: number; blind?: boolean };
interface Edge { t: 'ext' | 'part' | 'rail'; fa: number; fb: number; fy: number; out: number; a: number; b: number; op: Open | null; dir: 0 | 1; i: number; j: number }
const HOLE: Record<string, [number, number]> = { win_cot: [0.55, 1.1], win_frame: [0.55, 1.1], win_adobe: [0.55, 1.1], win_shack: [0.55, 1.1], win_lap: [0.55, 0.75], win_sash: [0.55, 0.75], win_grand: [0.55, 0.75], win_mill: [0.8, 0.95], win_slot: [0.25, 1.2], shopfront: [0.9, 0.45] };
/** How likely a bay of each kind of room is to have a window. */
const LIGHT: Partial<Record<Kind, number>> = { bath: 0.55, store: 0.4, stable: 0.4, vault: 0, loft: 0.55, seats: 0, stage: 0, hall: 0.8, forge: 0.6, still: 0.6 };
const WEIGHT: Partial<Record<Kind, number>> = { hall: 0, lobby: 0, cloister: 0, nave: 0.5, terrace: 1.2, veranda: 1, parlour: 1, kitchen: 1, dining: 1, shop: 1, pub: 1, bank: 1, bakery: 1.2, class: 1, seats: 1, stage: 2, library: 1.5, office: 1.8, lab: 1.5, machine: 1, power: 1, forge: 1, work: 1.2, store: 2.4, bath: 6, vault: 4 };
const PUBLIC = new Set<Kind>(['hall', 'lobby', 'parlour', 'kitchen', 'dining', 'shop', 'pub', 'nave', 'library', 'cloister', 'seats', 'stage', 'bakery']);
const GALLERY = new Set<Kind>(['hall', 'lobby', 'nave', 'loft', 'library', 'shop', 'pub', 'parlour']);
const seedOf = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/** Cover equal numbers on a grid with as few rectangles as is easy; 0 is nothing. */
export function patches(g: number[], w: number, d: number, max = 5): Array<[number, number, number, number, number]> {
  const left = g.slice(), out: Array<[number, number, number, number, number]> = [];
  for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) {
    const v = left[j * w + i]!; if (!v) continue;
    let a = 1; while (a < max && i + a < w && left[j * w + i + a] === v) a++;
    let b = 1; grow: while (b < max && j + b < d) { for (let k = 0; k < a; k++) if (left[(j + b) * w + i + k] !== v) break grow; b++; }
    for (let q = 0; q < b; q++) for (let k = 0; k < a; k++) left[(j + q) * w + i + k] = 0;
    out.push([i, j, i + a, j + b, v]);
  }
  return out;
}
/** The biggest rectangle of true cells. */
function biggest(g: boolean[], w: number, d: number): [number, number, number, number] | null {
  let best: [number, number, number, number] | null = null, area = 0;
  for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) { if (!g[j * w + i]) continue; let lim = w - i; for (let b = 0; j + b < d && g[(j + b) * w + i]; b++) { let a = 0; while (a < lim && g[(j + b) * w + i + a]) a++; lim = Math.min(lim, a); if (lim * (b + 1) > area) { area = lim * (b + 1); best = [i, j, i + lim, j + b + 1]; } } }
  return best;
}

const kept = new Map<string, Draft>();
export function draft(name: PlanName, skinName: SkinName, variant: number, ruin = false): Draft {
  const key = `${name}/${skinName}/${variant}/${ruin ? 1 : 0}`;
  let d = kept.get(key);
  if (!d) kept.set(key, (d = raise(name, skinName, variant, ruin)));
  return d;
}

function raise(name: PlanName, skinName: SkinName, variant: number, ruin: boolean): Draft {
  const plan: Plan = PLANS[name], skin: Skin = SKINS[skinName], r = rng(seedOf(`${name}${skinName}${variant}`)), any = <X>(l: readonly X[]): X => l[Math.floor(r() * l.length)]!;
  let sheets = plan.f.map((f) => f.split('/'));
  if (plan.tall) { const [k, lo, hi] = plan.tall, n = lo + Math.floor(((variant % 4) / 3) * (hi - lo) + 0.5); sheets = [...sheets.slice(0, k), ...Array.from({ length: n }, () => sheets[k]!), ...sheets.slice(k + 1)]; }
  const D = sheets[0]!.length, W = sheets[0]![0]!.length, N = sheets.length, U = (i: number) => (i - W / 2) * C, V = (j: number) => (j - D / 2) * C, id = (i: number, j: number) => j * W + i;
  const out: Draft = { plan, skin, W: W * C, D: D * C, floors: N, top: N * H, slabs: [], hung: [], things: [], spots: [], lamps: [], shells: [], feet: [], doors: [], steps: [], place: [], ways: [], faults: [] };
  const { slabs, hung } = out;
  const roofKind = ruin ? 'none' : plan.roof ?? skin.roof, pitch = plan.pitch ?? skin.pitch, flat = roofKind === 'flat', open = !!plan.open;
  const put = (s: Partial<Slab> & Pick<Slab, 'k' | 'u0' | 'y0' | 'v0' | 'u1' | 'y1' | 'v1'>): number => slabs.push({ rise: 0, mat: skin.mat, hp: 220, tint: DYE.wall, surf: skin.wall, thin: 0, fa: 0, fb: 0, fy: 0, ...s }) - 1;
  const hang = (k: string, u: number, y: number, v: number, q: number, on: number, more: Partial<Hung> = {}) => { hung.push({ k, u, y, v, rot: (q * Math.PI) / 2, s: 1, on, ...more }); };
  // How much of a ruin still stands at each point.
  const worn: number[] = Array.from({ length: (W + 1) * (D + 1) }, () => (r() < 0.2 ? 0.7 : 1.6 + r() * (N * H - 0.6))), stands = (u: number, v: number) => { const a = Math.max(0, Math.min(W - 0.001, u / C + W / 2)), b = Math.max(0, Math.min(D - 0.001, v / C + D / 2)), i = Math.floor(a), j = Math.floor(b), w = W + 1; return (worn[j * w + i]! * (1 - a + i) + worn[j * w + i + 1]! * (a - i)) * (1 - b + j) + (worn[(j + 1) * w + i]! * (1 - a + i) + worn[(j + 1) * w + i + 1]! * (a - i)) * (b - j); };

  // ---- read the floors
  interface Floor { ch: string[]; door: boolean[]; step: Array<[number, number, number] | null>; hole: boolean[]; room: number[]; place: number[]; kind: Kind[]; fin: Array<[number, number, number]> }
  const DIRS: Record<string, [number, number]> = { '>': [1, 0], '<': [-1, 0], '^': [0, -1], _: [0, 1] }, floors: Floor[] = [], flights: Array<{ f: number; i: number; j: number; d: [number, number] }> = [];
  for (let f = 0; f < N; f++) {
    const raw = sheets[f]!.join(''), ch = [...raw], door = ch.map((c) => c !== c.toLowerCase()), step: Floor['step'] = ch.map(() => null), hole = ch.map(() => false);
    for (let k = 0; k < ch.length; k++) ch[k] = ch[k]!.toLowerCase();
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) { const d = DIRS[raw[id(i, j)]!]; if (!d) continue; if (sheets[f]![j - d[1]]?.[i - d[0]] === raw[id(i, j)]) continue; flights.push({ f, i, j, d }); const from = ch[id(i - d[0], j - d[1])]!; for (let q = 0; q < 3; q++) { step[id(i + d[0] * q, j + d[1] * q)] = [d[0], d[1], q]; ch[id(i + d[0] * q, j + d[1] * q)] = from; } }
    floors.push({ ch, door, step, hole, room: ch.map(() => -1), place: ch.map(() => -1), kind: [], fin: [] });
  }
  const last = flights.filter((s) => s.f === N - 1), onRoof = last.length > 0 && (flat || roofKind === 'mansard');
  for (const s of flights) { const up = floors[s.f + 1]; if (up) for (const q of [1, 2]) up.hole[id(s.i + s.d[0] * q, s.j + s.d[1] * q)] = true; }
  const near4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const, theme = new Map<string, [number, number, number]>();
  for (const [f, F] of floors.entries()) {
    const flood = (tag: number[], ok: (a: number, b: number) => boolean, start: (k: number) => boolean) => { let n = 0; for (let k = 0; k < F.ch.length; k++) { if (tag[k]! >= 0 || F.ch[k] === '.' || !start(k)) continue; const st = [k]; tag[k] = n; while (st.length) { const q = st.pop()!, i = q % W, j = Math.floor(q / W); for (const [a, b] of near4) { const x = i + a, z = j + b; if (x < 0 || z < 0 || x >= W || z >= D) continue; const m = id(x, z); if (tag[m]! < 0 && ok(q, m)) { tag[m] = n; st.push(m); } } } n++; } return n; };
    const n = flood(F.room, (a, b) => F.ch[a] === F.ch[b], () => true);
    for (let q = 0; q < n; q++) {
      const at = F.room.indexOf(q), c = F.ch[at]!; let kind: Kind = plan.as?.[c] ?? LETTER[c]!;
      // An open well takes after the room it looks down on.
      let fin: [number, number, number];
      if (kind === 'void') { const B = floors[f - 1]!; fin = B.fin[B.room[at]!] ?? [1, 20, 29]; } else { const tk = `${kind}${c}${kind === 'hall' || kind === 'lobby' ? '' : f}`; fin = theme.get(tk) ?? finish(kind, skin.family, r); theme.set(tk, fin); }
      if (ruin) { kind = kind === 'terrace' ? 'terrace' : 'cloister'; fin = [0, 25, 0]; }
      F.kind.push(kind); F.fin.push(fin);
    }
    // Places you can walk about in without a door or a flight of stairs.
    flood(F.place, (a, b) => F.ch[a] === F.ch[b] && !F.step[b] && !F.hole[b], (k) => F.ch[k] !== '*' && !F.step[k] && !F.hole[k]);
  }
  out.place = floors[0]!.place;
  const get = (f: number, i: number, j: number) => (f < 0 || f >= N || i < 0 || j < 0 || i >= W || j >= D ? '.' : floors[f]!.ch[id(i, j)]!), airy = (c: string) => c === 'v' || c === 'z', shut = (f: number, i: number, j: number) => { const c = get(f, i, j); return c !== '.' && !airy(c); };
  const kindAt = (f: number, k: number): Kind => floors[f]!.kind[floors[f]!.room[k]!]!, finAt = (f: number, k: number) => floors[f]!.fin[floors[f]!.room[k]!]!;

  // ---- ground: footings and floors
  for (const [i0, j0, i1, j1] of patches(floors[0]!.ch.map((c) => (c === '.' ? 0 : 1)), W, D, 12)) out.feet.push([U(i0) - 0.14, V(j0) - 0.14, U(i1) + 0.14, V(j1) + 0.14]);
  const under: number[][] = Array.from({ length: N + 1 }, () => new Array<number>(W * D).fill(-1));
  for (let f = 0; f <= N; f++) {
    const y = f * H, F = floors[f], B = floors[f - 1], code = new Array<number>(W * D).fill(0);
    for (let k = 0; k < W * D; k++) {
      const c = F?.ch[k] ?? '.', below = B?.ch[k] ?? '.';
      if (c !== '.' && c !== '*' && !F!.hole[k]) { const airyTop = airy(c) && f > 0; code[k] = 1 + (airyTop ? 0 : finAt(f, k)[1]) + 32 * (f > 0 && below !== '.' ? finAt(f - 1, k)[2] : 0) + (airyTop ? 1024 : 0); if (c === 'z' && f === 0) code[k] = 1 + 25; }
      else if (c === '.' && below !== '.' && !airy(below) && f > 0 && !ruin) {
        // A ceiling, unless the rafters show or the stairs come up through it.
        const shaft = onRoof && last.some((s) => [1, 2].some((q) => id(s.i + s.d[0] * q, s.j + s.d[1] * q) === k));
        if (!shaft && (flat || !open)) code[k] = 1 + 32 * finAt(f - 1, k)[2] + 2048;
      }
    }
    if (ruin && f > 0) for (let k = 0; k < code.length; k++) if (r() < 0.62 || stands(U(k % W) + 1, V(Math.floor(k / W)) + 1) < y + 0.4) code[k] = 0;
    for (const [i0, j0, i1, j1, v] of patches(code, W, D, 4)) {
      const c = v - 1, top = c & 31, low = (c >> 5) & 31, deck = c & 1024, lid = c & 2048, s = put({ k: 'slab', u0: U(i0), v0: V(j0), u1: U(i1), v1: V(j1), y0: f ? y - 0.2 : y - 0.07, y1: y, mat: f ? 0 : 1, hp: f ? 260 : 900, thin: 2, fa: top, fb: low, tint: deck ? 0xb8a488 : 0xa39a8c, surf: deck ? (skin.family === 'smart' || skin.family === 'adobe' ? 5 : 0) : lid ? 5 : skin.family === 'adobe' ? 3 : 0 });
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) under[f]![id(i, j)] = s;
    }
  }

  // ---- edges: what stands between each pair of cells
  const edges: Array<Map<number, Edge>> = [], ek = (dir: number, i: number, j: number) => dir * 10000 + j * 100 + i, tallWin = new Set<number>();
  for (const [f, F] of floors.entries()) {
    const m = new Map<number, Edge>(); edges.push(m);
    for (const dir of [0, 1] as const) for (let j = 0; j < D + (dir ? 0 : 1); j++) for (let i = 0; i < W + (dir ? 1 : 0); i++) {
      const ai = dir ? i - 1 : i, aj = dir ? j : j - 1, A = get(f, ai, aj), B = get(f, i, j);
      if (A === '.' && B === '.') continue;
      const ka = A === '.' ? -1 : id(ai, aj), kb = B === '.' ? -1 : id(i, j);
      if (ka >= 0 && kb >= 0 && F.room[ka] === F.room[kb]) continue;
      const inA = shut(f, ai, aj), inB = shut(f, i, j), base = { fa: 0, fb: 0, fy: f * H, out: 0, a: ka, b: kb, op: null, dir, i, j };
      if (inA !== inB) { const k = inA ? ka : kb, fin = finAt(f, k)[0], y = F.ch[k] === '*' ? -99 : f * H; m.set(ek(dir, i, j), { ...base, t: 'ext', fa: inB ? fin : 0, fb: inA ? fin : 0, fy: y, out: inA ? 1 : -1 }); }
      else if (!inA) { if (A === '.' || B === '.') m.set(ek(dir, i, j), { ...base, t: 'rail', out: B === '.' ? 1 : -1 }); }
      else if (A === '*' || B === '*') { const k = A === '*' ? kb : ka; m.set(ek(dir, i, j), GALLERY.has(kindAt(f, k)) ? { ...base, t: 'rail' } : { ...base, t: 'part', fa: finAt(f, kb)[0], fb: finAt(f, ka)[0], fy: f * H }); }
      else m.set(ek(dir, i, j), { ...base, t: 'part', fa: finAt(f, kb)[0], fb: finAt(f, ka)[0] });
    }
    // Outside doors where the plan asks for them.
    const outside = (i: number, j: number) => ([[ek(0, i, j + 1), 0], [ek(0, i, j), 2], [ek(1, i + 1, j), 1], [ek(1, i, j), 3]] as Array<[number, number]>).find(([k]) => { const e = m.get(k); return e && !e.op && (e.t === 'ext' || (e.t === 'rail' && (e.a < 0 || e.b < 0))); });
    const wanted = F.door.flatMap((d, k) => (d ? [k] : [])), given = new Set<number>();
    for (const k0 of wanted) {
      if (!F.door[k0]) continue;
      let i = k0 % W, j = Math.floor(k0 / W), hit = outside(i, j);
      if (!hit) {
        // Drawn a bay in from the wall: use the nearest bay of the same room that has one.
        if (given.has(F.room[k0]!)) continue;
        const near = F.room.flatMap((v, k) => (v === F.room[k0] && !F.step[k] && !F.hole[k] && outside(k % W, Math.floor(k / W)) ? [k] : [])).sort((p, q) => Math.hypot((p % W) - (k0 % W), Math.floor(p / W) - Math.floor(k0 / W)) - Math.hypot((q % W) - (k0 % W), Math.floor(q / W) - Math.floor(k0 / W)))[0];
        if (near === undefined) { out.faults.push(`${name}: door at ${i},${j} on floor ${f} has no outside wall`); continue; }
        i = near % W; j = Math.floor(near / W); hit = outside(i, j)!;
      }
      given.add(F.room[id(i, j)]!);
      const pair = F.door[id(i + 1, j)] && i + 1 < W && F.ch[id(i + 1, j)] === F.ch[id(i, j)] && k0 === id(i, j), e = m.get(hit[0])!;
      if (e.t === 'rail') { e.op = { k: 'door', at: 0, h: 1, sill: 0, head: H }; if (f === 0) { const su = hit[1] === 1 ? U(i + 1) : hit[1] === 3 ? U(i) : U(i) + 1, sv = hit[1] === 0 ? V(j + 1) : hit[1] === 2 ? V(j) : V(j) + 1; out.ways.push([su, sv, F.place[id(i, j)]!, -1]); out.steps.push([su, sv, hit[1], 1]); } continue; }
      const front = hit[1] === 0 && (F.kind[F.room[id(i, j)]!] !== 'store');
      const e2 = pair && hit[1] % 2 === 0 ? m.get(hit[0] + 1) : undefined;
      if (e2 && e2.t === 'ext' && !e2.op) { e.op = { k: 'door', at: 1, h: 1.7, sill: 0, head: 2.4, trim: 'door_barn', tint: DYE.paint }; e2.op = { k: 'door', at: 0, h: 0, sill: 0, head: 2.4, blind: true }; F.door[id(i + 1, j)] = false; }
      else { const trim = front ? skin.door : skin.side; e.op = { k: 'door', at: 0, h: trim === 'arch_stone' ? 0.72 : 0.7, sill: 0, head: 2.4, trim: trim === 'door_barn' ? 'door_shack' : trim, tint: DYE.paint }; }
      const u = hit[1] === 1 ? U(i + 1) : hit[1] === 3 ? U(i) : U(i) + 1 + (e.op.at || 0), v = hit[1] === 0 ? V(j + 1) : hit[1] === 2 ? V(j) : V(j) + 1;
      if (f === 0) { out.doors.push([u, v, hit[1], e.op.h]); if (e.a < 0 || e.b < 0) out.steps.push([u, v, hit[1], e.op.h]); out.ways.push([u, v, F.place[id(i, j)]!, -1]); }
    }
    // Doors between rooms: every place reached by the easiest way, and a few more so there is always a way round.
    const links = new Map<string, Array<[number, Edge]>>();
    for (const e of m.values()) { if (e.t === 'rail' || e.a < 0 || e.b < 0 || e.op) continue; const pa = F.place[e.a]!, pb = F.place[e.b]!; if (pa < 0 || pb < 0) continue; const k = pa < pb ? `${pa},${pb}` : `${pb},${pa}`, l = links.get(k) ?? []; l.push([0, e]); links.set(k, l); }
    const wt = (p: number) => { const k = F.place.indexOf(p); return WEIGHT[kindAt(f, k)] ?? 4; }, list = [...links].map(([k, l]) => { const [a, b] = k.split(',').map(Number) as [number, number]; const mid = (l.length - 1) / 2; l.forEach((o, n) => { o[0] = Math.abs(n - mid) + r() * 0.9 + (floors[f]!.step[o[1].a] || floors[f]!.step[o[1].b] ? 9 : 0); }); l.sort((p, q) => p[0] - q[0]); return { a, b, w: wt(a) + wt(b) + r() * 0.2, e: l[0]![1] }; }).sort((p, q) => p.w - q.w);
    const group = new Map<number, number>(), root = (x: number): number => { const g = group.get(x) ?? x; return g === x ? x : root(g); }, cut = (l: (typeof list)[number]) => {
      const ka = kindAt(f, l.e.a), kb = kindAt(f, l.e.b), wide = PUBLIC.has(ka) && PUBLIC.has(kb) && l.e.t === 'part' && r() < 0.5;
      l.e.op = { k: 'door', at: 0, h: ruin ? 0.7 : wide ? 0.85 : 0.6, sill: 0, head: 2.4, ...(ruin ? { trim: 'arch_stone' } : { trim: wide ? 'arch_in' : 'door_in' }), tint: wide ? 0xe8dcc4 : skin.family === 'smart' ? 0xefe8da : skin.family === 'mill' ? 0x7f9088 : 0xb08a62 };
      if (f === 0) { const e = l.e; out.ways.push([e.dir ? U(e.i) : U(e.i) + 1, e.dir ? V(e.j) + 1 : V(e.j), l.a, l.b]); }
    };
    for (const l of list) if (root(l.a) !== root(l.b)) { group.set(root(l.a), root(l.b)); cut(l); }
    let more = f === 0 ? 3 : 1;
    for (const l of list) if (!l.e.op && more > 0 && l.w < 3.4 && r() < 0.55) { more--; cut(l); }
    const ends = new Set(F.place.filter((p) => p >= 0).map(root));
    if (f === 0) { const ok = new Set(out.ways.filter((w) => w[3] < 0).map((w) => root(w[2]))); for (const p of ends) if (!ok.has(p)) out.faults.push(`${name}: a place on the ground floor has no way in`); }
    else { const ok = new Set(flights.filter((s) => s.f === f - 1).map((s) => root(F.place[id(s.i + s.d[0] * 3, s.j + s.d[1] * 3)] ?? -1))); for (const p of ends) if (!ok.has(p)) out.faults.push(`${name}: a place on floor ${f} cannot be reached`); }
    // Windows.
    let bay = 0;
    const blank = new Map<string, number>();
    for (const e of m.values()) {
      if (e.t !== 'ext' || e.op) continue;
      const k = e.out > 0 ? e.a : e.b, c = F.ch[k]!, kind = kindAt(f, k), front = !e.dir && e.out > 0, st = F.step[k], key = ek(e.dir, e.i, e.j), above = floors[f + 1]?.ch[k];
      bay = e.i + e.j;
      if (tallWin.has(key)) { e.op = { k: 'win', at: 0, h: 0.46, sill: 0, head: 1.25 }; continue; }
      if (skinName === 'stone' && !ruin && kind === 'nave' && above === '*' || (ruin && above === '*' && r() < 0.6)) { if (bay % 2 === 0) { e.op = { k: 'win', at: 0, h: 0.46, sill: 1, head: H, trim: 'win_lancet' }; tallWin.add(key); } continue; }
      if (st && st[2] === 2) continue;
      if (front && f === 0 && (kind === 'shop' || kind === 'bank' || (kind === 'pub' && skin.family === 'smart')) && skin.family !== 'adobe' && skin.family !== 'mill' && !(e.b >= 0)) { e.op = { k: 'win', at: 0, h: 0.9, sill: 0.45, head: 2.4, trim: 'shopfront', tint: DYE.paint }; continue; }
      const p = (LIGHT[kind] ?? 1) * skin.glaze * (front ? 1.15 : e.dir ? 0.72 : 0.85) * (c === '*' ? 0.7 : 1);
      // Never a long blind wall: after two bays without one, a window is due.
      const run = `${f},${e.dir},${e.dir ? e.i : e.j},${e.out}`, blind = blank.get(run) ?? 0;
      if (r() > p && (p === 0 || blind < 2)) { blank.set(run, blind + 1); continue; }
      blank.set(run, 0);
      const trim = skinName === 'timbered' && f === 0 ? 'win_cot' : skin.win, [h, sill] = HOLE[trim]!;
      e.op = { k: 'win', at: 0, h, sill, head: 2.4, trim, tint: DYE.paint };
    }
  }

  // ---- walls
  const onWall: Array<Map<number, number>> = floors.map(() => new Map());
  for (const [f, m] of edges.entries()) {
    const y = f * H, low = f === 0 && !!skin.low, tint = low ? DYE.low : DYE.wall, surf = low ? skin.low![0] : skin.wall;
    for (const dir of [0, 1] as const) for (let line = 0; line <= (dir ? W : D); line++) {
      const long = dir ? D : W, at = (n: number) => m.get(dir ? ek(1, line, n) : ek(0, n, line)), X = dir ? V : U, L = dir ? U(line) : V(line);
      for (let n = 0; n < long; ) {
        const e = at(n); if (!e || e.t === 'rail') { n++; continue; }
        let z = n + 1; while (z < long) { const o = at(z); if (!o || o.t !== e.t || o.fa !== e.fa || o.fb !== e.fb || o.fy !== e.fy || o.out !== e.out) break; z++; }
        const th = e.t === 'ext' ? T : 0.18, cross = (n0: number) => (dir ? m.get(ek(0, line, n0)) ?? m.get(ek(0, line - 1, n0)) : m.get(ek(1, n0, line)) ?? m.get(ek(1, n0, line - 1)))?.t === 'ext';
        const x0 = X(n) + (e.t === 'ext' && at(n - 1)?.t !== 'ext' && cross(n) ? (dir ? T / 2 : -T / 2) : 0), x1 = X(z) + (e.t === 'ext' && at(z)?.t !== 'ext' && cross(z) ? (dir ? -T / 2 : T / 2) : 0);
        const wall = (p0: number, p1: number, y0: number, y1: number): number => {
          if (ruin) { const s = stands(dir ? L : (p0 + p1) / 2, dir ? (p0 + p1) / 2 : L); if (y + y0 > s - 0.25) return -1; y1 = Math.min(y1, s - y); }
          const [u0, u1, v0, v1] = dir ? [L - th / 2, L + th / 2, p0, p1] : [p0, p1, L - th / 2, L + th / 2];
          return put({ k: 'wall', u0, u1, v0, v1, y0: y + y0, y1: y + y1, thin: dir ? 1 : 3, fa: e.fa, fb: e.fb, fy: e.fy, ...(e.t === 'ext' ? { tint, surf } : { tint: 0xe8dcc4, surf: 3, mat: 0 as const, hp: 140 }), ...(ruin ? { mat: 1 as const } : {}) });
        };
        // Stretches of plain wall, windows and doorways, each built in as few pieces as it takes.
        const cap = e.t === 'ext' ? H : H - 0.19;
        for (let a = n; a < z; ) {
          const same = (o: Edge) => (o.op ? `${o.op.sill},${o.op.head}` : ''), s = same(at(a)!); let b = a + 1; while (b < z && b - a < 3 && same(at(b)!) === s) b++;
          if (at(b)?.op?.blind) b++;
          const p0 = a === n ? x0 : X(a), p1 = b === z ? x1 : X(b); let piece = -1;
          if (!s) piece = wall(p0, p1, 0, cap);
          else {
            const o = at(a)!.op!; let from = p0;
            if (o.head < cap) piece = wall(p0, p1, o.head, cap);
            if (o.sill > 0) { const w = wall(p0, p1, 0, o.sill); if (piece < 0) piece = w; }
            for (let k = a; k < b; k++) { const q = at(k)!.op!; if (q.blind) continue; const c = X(k) + 1 + q.at; if (c - q.h - from > 0.02) { const w = wall(from, c - q.h, o.sill, Math.min(cap, o.head)); if (piece < 0) piece = w; } from = c + q.h; }
            if (p1 - from > 0.02) wall(from, p1, o.sill, Math.min(cap, o.head));
          }
          for (let k = a; k < b; k++) onWall[f]!.set(dir ? ek(1, line, k) : ek(0, k, line), piece);
          a = b;
        }
        n = z;
      }
    }
    // What hangs in each bay.
    for (const e of m.values()) {
      const on = onWall[f]!.get(ek(e.dir, e.i, e.j)) ?? -1, u = e.dir ? U(e.i) : U(e.i) + 1, v = e.dir ? V(e.j) + 1 : V(e.j), q = e.dir ? (e.out < 0 ? 3 : 1) : e.out < 0 ? 2 : 0, o = e.op;
      if (e.t === 'rail') { if (flights.some((o) => { if (o.f !== f - 1) return false; const p = id(o.i + o.d[0] * 2, o.j + o.d[1] * 2), q2 = id(o.i + o.d[0] * 3, o.j + o.d[1] * 3); return (e.a === p && e.b === q2) || (e.a === q2 && e.b === p); })) continue; if (!ruin || r() < 0.5) rail(e, f, u, v, q); continue; }
      if (on < 0) continue;
      if (o?.trim && !(ruin && slabs[on]!.y1 < y + 2.6)) { const along = o.at * (e.out < 0 && !e.dir ? 1 : 1); hang(o.trim, u + (e.dir ? 0 : along), y, v + (e.dir ? along : 0), e.t === 'part' ? (e.dir ? 1 : 0) + (kindAt(f, e.a) === 'hall' ? 2 : 0) : q, on, { ...(o.tint === undefined ? {} : { tint: o.tint }), ...(e.t === 'part' ? { in: true } : {}) }); }
      if (e.t !== 'ext' || ruin || (e.a >= 0 && e.b >= 0)) continue;
      if (!(low && skin.blank)) { const k = !o ? (skin.blank && r() < (skinName === 'log' ? 1 : 0.9) ? any(skin.blank) : null) : o.k === 'win' ? (o.trim ? skin.lit : null) : o.trim !== 'door_barn' && !o.blind ? skin.way ?? skin.lit : null; if (k) hang(k, u, y, v, q, on, skin.blank![0] === 'logs_full' ? { tint: DYE.wall } : {}); }
      if (skin.band && f > 0) hang(skin.band, u, y, v, q, on);
      const roofed = !shut(f + 1, (e.out > 0 ? e.a : e.b) % W, Math.floor((e.out > 0 ? e.a : e.b) / W));
      if (skin.crown && roofed && !(open && !flat && !skin.rib)) hang(skin.crown, u, y + H - (skin.crown === 'viga' ? 0.42 : 0.02), v, q, on, { tint: skin.crown === 'dentil' ? DYE.wall : DYE.trim });
      if (skin.rib && !o?.blind && (e.dir ? e.j : e.i) % 2 === 0 && !(o && o.at)) { const c = -1; hang(skin.rib, u + (e.dir ? 0 : c), y, v + (e.dir ? c : 0), q, on, { tint: low ? DYE.low : DYE.wall }); }
      if (o?.k === 'door' && !o.blind && o.trim) hang('walllamp', u + (e.dir ? 0 : (o.h + 0.42) * (q === 2 ? -1 : 1)) + (e.dir ? e.out * T / 2 : 0) + (o.at || 0), y + 1.95, v + (e.dir ? (o.h + 0.42) : 0) + (e.dir ? 0 : (e.out * T) / 2), q, on);
      if (f > 0 && o?.k === 'win' && o.trim && (skin.family === 'smart' || skinName === 'wharf') && r() < 0.10) hang('flowers', u + (e.dir ? e.out * 0.36 : 0), y + 0.98, v + (e.dir ? 0 : e.out * 0.36), q, on);
      if (f === 0 && !o && skin.family === 'cosy' && r() < 0.3) hang(r() < 0.5 ? 'trellis' : 'ivy', u, y - 0.05, v, q, on);
      if (f === 0 && o?.trim === 'shopfront' && r() < 0.35 && !(e.i % 2)) { const c = any([0xd2553b, 0xe8a53a, 0x2f7f86, 0x8a5a6b]), a = put({ k: 'awning', u0: u - 1.9, u1: u + 1.9, v0: v, v1: v + 1.5, y0: 2.72, y1: 3.02, mat: 0, hp: 60, tint: c }); hang('awning', u, 2.72, v + T / 2, 0, a, { tint: c }); }
    }
    // Corners.
    if (!ruin && skin.post) for (let j = 0; j <= D; j++) for (let i = 0; i <= W; i++) {
      const c = [shut(f, i - 1, j - 1), shut(f, i, j - 1), shut(f, i - 1, j), shut(f, i, j)]; if (c.filter(Boolean).length !== 1) continue;
      const on = [m.get(ek(0, i, j)), m.get(ek(0, i - 1, j))].filter((e) => e?.t === 'ext').map((e) => onWall[f]!.get(ek(0, e!.i, e!.j)) ?? -1)[0] ?? -1;
      if (on >= 0) hang(low ? 'corner_rubble' : skin.post, U(i), y, V(j), 0, on, skin.post === 'corner_lap' && !low ? { tint: DYE.trim } : {});
    }
  }

  // ---- rails, posts and stairs
  function rail(e: Edge, f: number, u: number, v: number, q: number): void {
    const y = f * H, outer = e.a < 0 || e.b < 0, k = e.out > 0 ? e.a : e.b, veranda = outer && floors[f]!.ch[k] === 'v', kind = outer && !veranda ? skin.rail : skin.family === 'mill' ? 'rail_iron' : skin.family === 'smart' && !veranda ? 'balus' : 'rail_wood';
    if (e.op) return;
    const on = put({ k: 'awning', u0: u - (e.dir ? 0.08 : 1), u1: u + (e.dir ? 0.08 : 1), v0: v - (e.dir ? 1 : 0.08), v1: v + (e.dir ? 1 : 0.08), y0: y, y1: y + 0.98, mat: kind === 'balus' ? 1 : kind === 'rail_iron' ? 2 : 0, hp: 90, tint: 0 });
    hang(kind, u, y, v, q, on);
  }
  // They start half a step in, so that there is headroom under the floor above on the way up.
  for (const s of flights) {
    const y = s.f * H, [du, dv] = s.d, a = [U(s.i) + 1 - du * 0.5, V(s.j) + 1 - dv * 0.5] as const, b = [a[0] + du * 5.5, a[1] + dv * 5.5] as const, rise = (du > 0 ? 1 : du < 0 ? 2 : dv > 0 ? 3 : 4) as Rise;
    if (s.f + 1 >= N && !onRoof) continue;
    const on = put({ k: 'awning', u0: Math.min(a[0], b[0]) - (dv ? 0.85 : 0), u1: Math.max(a[0], b[0]) + (dv ? 0.85 : 0), v0: Math.min(a[1], b[1]) - (du ? 0.85 : 0), v1: Math.max(a[1], b[1]) + (du ? 0.85 : 0), y0: y, y1: y + H, rise, mat: skin.family === 'mill' ? 2 : 0, hp: 240, tint: 0 });
    hung.push({ k: skin.family === 'mill' ? 'stairs_i' : 'stairs', u: (a[0] + b[0]) / 2, y, v: (a[1] + b[1]) / 2, rot: Math.atan2(-dv, du), s: 5.5 / 6, on, tint: skin.family === 'smart' ? 0xefe8da : 0x9a7048, in: true });
    // A guard round the hole it comes up through.
    const up = floors[s.f + 1], next = flights.some((o) => o.f === s.f + 1 && o.i === s.i && o.j === s.j), iron = skin.family === 'mill' || !up;
    for (const n of [1, 2]) for (const [x, z] of near4) {
      const i = s.i + du * n, j = s.j + dv * n; if (x === du && z === dv && n === 2) continue; if ((x === du && z === dv) || (x === -du && z === -dv && n === 2)) continue;
      if (x === -du && z === -dv && next) continue;
      const oi = i + x, oj = j + z, there = up ? up.place[id(oi, oj)]! >= 0 && oi >= 0 && oj >= 0 && oi < W && oj < D && up.room[id(oi, oj)] === up.room[id(i, j)] : oi >= 0 && oj >= 0 && oi < W && oj < D && shut(N - 1, oi, oj);
      if (!there || (up && up.step[id(oi, oj)])) continue;
      const u = U(i) + 1 + x * 0.96, v = V(j) + 1 + z * 0.96, on2 = put({ k: 'awning', u0: u - (x ? 0.06 : 1), u1: u + (x ? 0.06 : 1), v0: v - (x ? 1 : 0.06), v1: v + (x ? 1 : 0.06), y0: y + H, y1: y + H + 0.95, mat: iron ? 2 : 0, hp: 70, tint: 0 });
      hang(iron ? 'rail_iron' : 'rail_wood', u, y + H, v, x ? 1 : 0, on2, { in: !!up });
    }
  }

  // ---- roofs
  const tops: Array<{ u0: number; u1: number; v0: number; v1: number; y: number; along: number }> = [];
  const face = (k: Partial<Slab> & Pick<Slab, 'u0' | 'u1' | 'v0' | 'v1' | 'y0' | 'y1' | 'rise'>, fb = 0, far = true): number => { const s = put({ k: 'stair', mat: skin.mat === 2 ? 2 : 0, hp: 220, tint: DYE.roof, surf: skin.tile, thin: 2, fb, ...k }); if (far) out.shells.push(slabs[s]!); return s; };
  const gableWall = (dir: number, L: number, a: number, b: number, y0: number, y1: number, surf: number, fin: number, outw: number, base = 0): void => {
    const th = T, mid = (a + b) / 2, half = (s: Partial<Slab> & { p0: number; p1: number; rise: Rise; y0: number; y1: number }) => put({ k: 'wall', ...(dir ? { u0: L - th / 2, u1: L + th / 2, v0: s.p0, v1: s.p1 } : { v0: L - th / 2, v1: L + th / 2, u0: s.p0, u1: s.p1 }), y0: s.y0, y1: s.y1, rise: s.rise, surf, thin: dir ? 1 : 3, fa: outw < 0 ? fin : 0, fb: outw > 0 ? fin : 0, fy: -99, hp: 160 });
    void base; half({ p0: a, p1: mid, rise: (dir ? 3 : 1) as Rise, y0, y1 }); half({ p0: mid, p1: b, rise: (dir ? 4 : 2) as Rise, y0, y1 });
  };
  /** A pitched roof over one rectangle. `ax` 0: the ridge runs along u. `ends`: 1 a gable, 2 a hip, 0 runs into another roof. */
  const pitched = (u0: number, v0: number, u1: number, v1: number, y: number, ax: number, p: number, ends: [number, number], fin: number, o = 0.5): number => {
    const a0 = ax ? v0 : u0, a1 = ax ? v1 : u1, b0 = ax ? u0 : v0, b1 = ax ? u1 : v1, half = (b1 - b0) / 2, mid = (b0 + b1) / 2, yE = y - o * p, yR = y + half * p, g = 0.38;
    const box = (p0: number, p1: number, q0: number, q1: number, up: number, down: number, rise: number) => face({ ...(ax ? { v0: p0, v1: p1, u0: q0, u1: q1 } : { u0: p0, u1: p1, v0: q0, v1: q1 }), y0: down, y1: up, rise: rise as Rise }, fin);
    const c0 = ends[0] === 2 ? a0 + half : ends[0] === 1 ? a0 - g : a0, c1 = ends[1] === 2 ? a1 - half : ends[1] === 1 ? a1 + g : a1;
    // Rises are named in u, v; swap them when the ridge runs the other way.
    const up = ax ? 1 : 3, dn = ax ? 2 : 4;
    if (c1 - c0 > 0.05) { const n = Math.max(1, Math.ceil((c1 - c0) / 8.5)); for (let k = 0; k < n; k++) { const s = c0 + ((c1 - c0) * k) / n, t = c0 + ((c1 - c0) * (k + 1)) / n; box(s, t, b0 - o, mid, yR, yE, up); box(s, t, mid, b1 + o, yR, yE, dn); } }
    const hip = (at: number, way: number) => { const s = way > 0 ? at - o : at - half, t = way > 0 ? at + half : at + o; box(s, t, b0 - o, mid, yR, yE, way > 0 ? 5 : ax ? 7 : 6); box(s, t, mid, b1 + o, yR, yE, way > 0 ? (ax ? 6 : 7) : 8); };
    if (ends[0] === 2) hip(a0, 1); if (ends[1] === 2) hip(a1, -1);
    // Trim: tiles along the ridge, gutters along the eaves, boards up the gables.
    const roofOn = slabs.length - 1, thatch = skin.ridge === 'ridge_t', run = (k: string, s: number, t: number, q: number, at: number, y2: number, tint: number) => { const n = Math.max(1, Math.round((t - s) / 2)), l = (t - s) / n; for (let i = 0; i < n; i++) { const c = s + (i + 0.5) * l; hang(k, ax ? at : c, y2, ax ? c : at, q, roofOn, { s: l, tint }); } };
    if (c1 - c0 > 0.3) run(skin.ridge, c0, c1, ax, mid, yR + (thatch ? 0.10 : 0.05), DYE.roof);
    const eaves = (k0: number, k1: number, side: number) => run(skin.eave, k0, k1, ax ? (side > 0 ? 1 : 3) : side > 0 ? 0 : 2, (side > 0 ? b1 + T / 2 : b0 - T / 2) - (thatch ? 0 : side * 0.04), yE + (thatch ? 0.06 : 0.02), DYE.trim);
    if (o > 0.2) { eaves(a0, a1, 1); eaves(a0, a1, -1); }
    for (const [i, end] of ends.entries()) {
      const at = i ? a1 : a0, sgn = i ? 1 : -1;
      if (end === 2) {
        const n = Math.max(1, Math.round((b1 - b0) / 2)), l = (b1 - b0) / n; if (o > 0.2) for (let k = 0; k < n; k++) { const c = b0 + (k + 0.5) * l, w = at + (sgn * T) / 2; hang(skin.eave, ax ? c : w, yE + 0.02, ax ? w : c, ax ? (sgn > 0 ? 0 : 2) : sgn > 0 ? 1 : 3, roofOn, { s: l, tint: DYE.trim }); }
        // Tiles down each hip.
        const len = Math.hypot(half + o, half + o, (half + o) * p), m = Math.max(1, Math.round(len / 2.2)); for (const s of [-1, 1]) for (let k = 0; k < m; k++) { const t = (k + 0.5) / m, a = at + sgn * o - sgn * (half + o) * t, b = mid + s * (half + o) * (1 - t), du = ax ? -s : -sgn, dv = ax ? -sgn : -s; hung.push({ k: skin.ridge, u: ax ? b : a, y: yE + (yR - yE) * t + 0.04, v: ax ? a : b, rot: Math.atan2(-dv, du), s: len / m, on: roofOn, tint: DYE.roof, tilt: Math.atan2(p, Math.SQRT2) }); }
      } else if (end === 1) {
        gableWall(ax ? 0 : 1, at, b0, b1, y, yR, skin.wall, open ? fin || 13 : 0, sgn);
        const len = (half + o) * Math.hypot(1, p), n = Math.max(1, Math.round(len)), w = at + sgn * (g + 0.02);
        // Each board starts at the eaves and climbs to the ridge.
        if (!thatch) for (const s of [-1, 1]) for (let k = 0; k < n; k++) { const t = k / n, b = mid + s * (half + o) * (1 - t), du = ax ? -s : 0, dv = ax ? 0 : -s; hung.push({ k: 'barge', u: ax ? b : w, y: yE + (yR - yE) * t - 0.02, v: ax ? w : b, rot: Math.atan2(-dv, du), s: len / n, on: roofOn, tint: DYE.trim, tilt: Math.atan(p) }); }
        if (half * p > 2.1) hang('win_loft', ax ? mid : at, y + 0.25, ax ? at : mid, ax ? (sgn > 0 ? 0 : 2) : sgn > 0 ? 1 : 3, slabs.length - 1, { tint: DYE.trim });
        if (half * p > 1.5 && r() < 0.5 && !thatch) hang('finial', ax ? mid : at + sgn * g, yR + 0.12, ax ? at + sgn * g : mid, 0, roofOn, { tint: DYE.trim });
      }
    }
    if (open && fin) { const n = Math.max(1, Math.round((a1 - a0) / 4)); for (let k = 0; k <= n; k++) { const c = Math.max(a0 + 0.2, Math.min(a1 - 0.2, a0 + ((a1 - a0) * k) / n)); hang('tiebeam', ax ? b0 : c, y - 0.05, ax ? c : b1, ax ? 0 : 1, roofOn, { s: b1 - b0, tint: 0x7a5a40, in: true }); } }
    tops.push({ u0, u1, v0, v1, y: yR, along: ax });
    return yR;
  };
  if (!ruin) for (let f = 1; f <= N; f++) {
    const y = f * H, zone = new Array<boolean>(W * D).fill(false), porch = new Array<boolean>(W * D).fill(false);
    for (let k = 0; k < W * D; k++) { const i = k % W, j = Math.floor(k / W), b = get(f - 1, i, j), a = get(f, i, j); if (a !== '.' || b === '.' || b === 'z') continue; if (b === 'v') porch[k] = true; else zone[k] = true; }
    const fin = open ? 30 : 0;
    // Porches: one slope, leaning on the house.
    for (let guard = 0; guard < 8; guard++) {
      const b = biggest(porch, W, D); if (!b) break; const [i0, j0, i1, j1] = b; for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) porch[id(i, j)] = false;
      const touch = [0, 1, 2, 3].map((q) => { let n = 0; if (q % 2) for (let j = j0; j < j1; j++) n += shut(f - 1, q === 1 ? i1 : i0 - 1, j) ? 1 : 0; else for (let i = i0; i < i1; i++) n += shut(f - 1, i, q === 0 ? j1 : j0 - 1) ? 1 : 0; return n; }), q = touch.indexOf(Math.max(...touch)), deep = (q % 2 ? i1 - i0 : j1 - j0) * C, hi = y - 0.14, lo = hi - deep * 0.22 - 0.1, o = 0.4;
      const ro = { u0: U(i0) - (q === 3 ? 0 : o), u1: U(i1) + (q === 1 ? 0 : o), v0: V(j0) - (q === 2 ? 0 : o), v1: V(j1) + (q === 0 ? 0 : o) }, on = face({ ...ro, y0: lo - 0.1, y1: hi, rise: [3, 1, 4, 2][q] as Rise }, 30);
      const far = (q + 2) % 4, a0 = q % 2 ? j0 : i0, a1 = q % 2 ? j1 : i1, L = far === 0 ? V(j1) : far === 2 ? V(j0) : far === 1 ? U(i1) : U(i0);
      for (let k = a0; k <= a1; k++) { if ((k - a0) % 2 && k !== a1) continue; const c = q % 2 ? V(k) : U(k); hang('post_v', q % 2 ? L : c, y - H, q % 2 ? c : L, 0, on, { sy: (lo - (y - H) - 0.02) / 3.2, tint: DYE.trim }); }
      for (let k = a0; k < a1; k++) { const c = (q % 2 ? V(k) : U(k)) + 1; hang('fret', q % 2 ? L : c, lo - 3.22, q % 2 ? c : L, far, on, { tint: DYE.trim }); }
    }
    if (flat || roofKind === 'mansard') {
      const on = (i: number, j: number) => i >= 0 && j >= 0 && i < W && j < D && zone[id(i, j)]!;
      if (roofKind === 'flat') {
        // A parapet wherever there is a drop.
        const h = skin.family === 'adobe' ? 0.55 : 0.92, lid = put;
        for (const dir of [0, 1] as const) for (let line = 0; line <= (dir ? W : D); line++) for (let n = 0; n < (dir ? D : W); n++) {
          const is = (k: number) => { const [ai, aj, bi, bj] = dir ? [line - 1, k, line, k] : [k, line - 1, k, line]; return on(ai, aj) !== on(bi, bj) && !(on(ai, aj) ? get(f, bi, bj) !== '.' : get(f, ai, aj) !== '.') ? (on(ai, aj) ? 1 : -1) : 0; }, s = is(n);
          if (!s) continue; let z = n + 1; while (z < (dir ? D : W) && z - n < 4 && is(z) === s) z++;
          const L = dir ? U(line) : V(line), p0 = (dir ? V(n) : U(n)) - (is(n - 1) === s ? 0 : dir ? -T / 2 : T / 2), p1 = (dir ? V(z) : U(z)) + (is(z) === s ? 0 : dir ? -T / 2 : T / 2);
          lid({ k: 'wall', ...(dir ? { u0: L - T / 2, u1: L + T / 2, v0: p0, v1: p1 } : { v0: L - T / 2, v1: L + T / 2, u0: p0, u1: p1 }), y0: y, y1: y + h, hp: 160 });
          if (skin.family !== 'adobe') lid({ k: 'wall', ...(dir ? { u0: L - T / 2 - 0.07, u1: L + T / 2 + 0.07, v0: p0 - 0.05, v1: p1 + 0.05 } : { v0: L - T / 2 - 0.07, v1: L + T / 2 + 0.07, u0: p0 - 0.05, u1: p1 + 0.05 }), y0: y + h, y1: y + h + 0.1, tint: 0xcfc4ae, surf: 5, hp: 90 });
          n = z - 1;
        }
        // What people keep on a flat roof.
        const spare = zone.map((z, k) => z && under[f]![k]! >= 0 && !(onRoof && last.some((s) => Math.abs(s.i + s.d[0] - (k % W)) < 3 && Math.abs(s.j + s.d[1] - Math.floor(k / W)) < 2))), cells = spare.flatMap((z, k) => (z ? [k] : []));
        const list = skin.family === 'adobe' ? ['plantpot', 'bench', 'laundry'] : ['tank', 'vent', 'skylight', 'vent', 'laundry', 'crategroup', 'mast', 'bench', 'topiary'];
        for (let n = Math.min(4, Math.floor(cells.length / 7)); n > 0 && cells.length; n--) {
          const k = cells.splice(Math.floor(r() * cells.length), 1)[0]!, i = k % W, j = Math.floor(k / W), what = any(list), u = U(i) + 1, v = V(j) + 1; for (let q = cells.length - 1; q >= 0; q--) if (Math.abs((cells[q]! % W) - i) < 2 && Math.abs(Math.floor(cells[q]! / W) - j) < 2) cells.splice(q, 1);
          if (what === 'vent' || what === 'skylight' || what === 'laundry' || what === 'mast') hang(what, u, y, v, Math.floor(r() * 4), under[f]![k]!, what === 'vent' ? { s: 1 } : what === 'skylight' ? { tint: 0xcfc4ae } : {}); else out.things.push({ n: what as Thing['n'], u, y, v, q: Math.floor(r() * 4) });
        }
        if (onRoof) out.spots.push([U(last[0]!.i) + 1, y, V(last[0]!.j) + 1 + (last[0]!.d[0] ? 2 : 0)]);
        continue;
      }
    }
    const done: Array<[number, number, number, number, number]> = [];
    for (let guard = 0; guard < 10; guard++) {
      const b = biggest(zone, W, D); if (!b) break; const [i0, j0, i1, j1] = b, w = i1 - i0, d = j1 - j0; for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) zone[id(i, j)] = false;
      const u0 = U(i0), u1 = U(i1), v0 = V(j0), v1 = V(j1);
      if (roofKind === 'mansard' && Math.min(w, d) > 1) {
        // Steep slates with dormers in them, and leads on top.
        const s = 1.35, h = 2.35, p = h / s, o = 0.16, sheet = (a: number, b2: number, c: number, e: number, rise: number) => face({ u0: a, u1: b2, v0: c, v1: e, y0: y, y1: y + h, rise: rise as Rise });
        const [a0, a1, c0, c1] = [u0 - o, u1 + o, v0 - o, v1 + o], S = s + o; void p;
        sheet(a0, a0 + S, c0, c0 + S, 5); sheet(a1 - S, a1, c0, c0 + S, 6); sheet(a0, a0 + S, c1 - S, c1, 7); sheet(a1 - S, a1, c1 - S, c1, 8);
        sheet(a0 + S, a1 - S, c0, c0 + S, 3); const front = sheet(a0 + S, a1 - S, c1 - S, c1, 4), left = sheet(a0, a0 + S, c0 + S, c1 - S, 1), right = sheet(a1 - S, a1, c0 + S, c1 - S, 2);
        out.shells.push(slabs[put({ k: 'slab', u0: a0 + S - 0.1, u1: a1 - S + 0.1, v0: c0 + S - 0.1, v1: c1 - S + 0.1, y0: y + h - 0.2, y1: y + h, tint: 0x8f9a98, surf: 2, hp: 260 })]!);
        for (let i = 0; i < w; i++) if ((i + w) % 2 === 1 || w < 4) { hang('dormer', U(i0 + i) + 1, y + 0.12, v1 - 1.3, 0, front); hang('dormer', U(i0 + i) + 1, y + 0.12, v0 + 1.3, 2, front - 1); }
        for (let j = 1; j < d - 1; j++) if ((j + d) % 2 === 1) { hang('dormer', u1 - 1.3, y + 0.12, V(j0 + j) + 1, 1, right); hang('dormer', u0 + 1.3, y + 0.12, V(j0 + j) + 1, 3, left); }
        for (const [a, c] of [[a0 + S, c0 + S], [a1 - S, c0 + S], [a0 + S, c1 - S], [a1 - S, c1 - S]] as const) hang('finial', a, y + h, c, 0, front, { tint: 0x5f6f70 });
        tops.push({ u0: u0 + s, u1: u1 - s, v0: v0 + s, v1: v1 - s, y: y + h - 0.2, along: w >= d ? 0 : 1 });
        done.push([i0, j0, i1, j1, 0]); continue;
      }
      if (roofKind === 'saw') {
        const n = Math.max(1, Math.round((w * C) / 4.4)), l = (w * C) / n, hs = 1.75;
        for (let k = 0; k < n; k++) { const a = u0 + k * l; for (let m = 0, q = Math.ceil((d * C) / 8.5); m < q; m++) face({ u0: a - (k ? 0 : 0.3), u1: a + l, v0: v0 - 0.3 + ((v1 - v0 + 0.6) * m) / q, v1: v0 - 0.3 + ((v1 - v0 + 0.6) * (m + 1)) / q, y0: y - (k ? 0 : (0.3 * hs) / l), y1: y + hs, rise: 1 }, 30); put({ k: 'wall', u0: a + l - 0.16, u1: a + l, v0, v1, y0: y, y1: y + hs - 0.08, tint: 0x9fc0c8, surf: 20, hp: 120, mat: 2, thin: 1, fb: 0 }); for (const v of [v0, v1]) put({ k: 'wall', u0: a, u1: a + l, v0: v - T / 2, v1: v + T / 2, y0: y, y1: y + hs, rise: 1, thin: 3, fa: v === v0 ? 10 : 0, fb: v === v1 ? 10 : 0, fy: -99, hp: 160 }); }
        tops.push({ u0, u1, v0, v1, y: y + hs, along: 0 }); done.push([i0, j0, i1, j1, 0]); continue;
      }
      // Does it lean on something already roofed, or on a higher wall?
      const host = done.find(([a, c, e, g]) => ((a === i1 || e === i0) && c <= j0 && g >= j1) || ((c === j1 || g === j0) && a <= i0 && e >= i1)), tall = (q: number) => { if (q % 2) { for (let j = j0; j < j1; j++) if (!shut(f, q === 1 ? i1 : i0 - 1, j)) return false; } else for (let i = i0; i < i1; i++) if (!shut(f, i, q === 0 ? j1 : j0 - 1)) return false; return true; };
      const wallSide = [0, 1, 2, 3].find((q) => tall(q));
      if (!host && wallSide !== undefined && Math.min(w, d) <= 2 && (wallSide % 2 ? w <= d : d <= w)) { const q = wallSide, o = 0.4, dp = (q % 2 ? w : d) * C, hi = y + Math.min(2.6, dp * Math.min(0.7, pitch)); face({ u0: u0 - (q === 3 ? 0 : o), u1: u1 + (q === 1 ? 0 : o), v0: v0 - (q === 2 ? 0 : o), v1: v1 + (q === 0 ? 0 : o), y0: y - 0.2, y1: hi, rise: [3, 1, 4, 2][q] as Rise }, fin); for (const s of [0, 1]) { const dir = q % 2 ? 0 : 1, L = dir ? (s ? u1 : u0) : s ? v1 : v0; put({ k: 'wall', ...(dir ? { u0: L - T / 2, u1: L + T / 2, v0, v1 } : { v0: L - T / 2, v1: L + T / 2, u0, u1 }), y0: y, y1: hi, rise: [3, 1, 4, 2][q] as Rise, thin: dir ? 1 : 3, hp: 160 }); } done.push([i0, j0, i1, j1, q % 2]); continue; }
      let ax = w >= d ? 0 : 1, ends: [number, number] = roofKind === 'hip' || roofKind === 'mansard' ? [2, 2] : [1, 1], [x0, x1, z0, z1] = [u0, u1, v0, v1];
      if (host) { const side = host[0] === i1 ? 1 : host[2] === i0 ? 3 : host[1] === j1 ? 0 : 2; ax = side % 2 ? 0 : 1; const reach = Math.min(((ax ? w : d) * C) / 2, 6) + 0.1; if (side === 1) { x1 += reach; ends = [ends[0], 0]; } else if (side === 3) { x0 -= reach; ends = [0, ends[1]]; } else if (side === 0) { z1 += reach; ends = [ends[0], 0]; } else { z0 -= reach; ends = [0, ends[1]]; } }
      else { for (const q of [0, 1, 2, 3]) if (tall(q)) { ax = q % 2 ? 0 : 1; ends = q === 1 || q === 0 ? [ends[0], 0] : [0, ends[1]]; } if (roofKind === 'hip' && w !== d && Math.min(w, d) === 1) ends = [1, 1]; }
      const hostP = host ? 0.96 : 1;
      if (roofKind === 'gambrel' && !host) {
        // Two pitches a side, steep then shallow.
        const span = ((ax ? w : d) * C) / 2, k = span * 0.42, h1 = k * 1.65, b0 = ax ? x0 : z0, b1 = ax ? x1 : z1, a0 = (ax ? z0 : x0) - 0.38, a1 = (ax ? z1 : x1) + 0.38, o = 0.4, n = Math.max(1, Math.ceil((a1 - a0) / 8.5));
        for (let m = 0; m < n; m++) { const p0 = a0 + ((a1 - a0) * m) / n, p1 = a0 + ((a1 - a0) * (m + 1)) / n, sh = (q0: number, q1: number, e0: number, e1: number, rise: number) => face({ ...(ax ? { v0: p0, v1: p1, u0: q0, u1: q1 } : { u0: p0, u1: p1, v0: q0, v1: q1 }), y0: e0, y1: e1, rise: rise as Rise }, fin); sh(b0 - o, b0 + k, y - o * 1.65, y + h1, ax ? 1 : 3); sh(b1 - k, b1 + o, y - o * 1.65, y + h1, ax ? 2 : 4); }
        for (const [i, at] of [ax ? z0 : x0, ax ? z1 : x1].entries()) { const dir = ax ? 0 : 1, sg = i ? 1 : -1, w2 = (p0: number, p1: number, rise: number) => put({ k: 'wall', ...(dir ? { u0: at - T / 2, u1: at + T / 2, v0: p0, v1: p1 } : { v0: at - T / 2, v1: at + T / 2, u0: p0, u1: p1 }), y0: y, y1: y + h1, rise: rise as Rise, thin: dir ? 1 : 3, fa: sg < 0 ? 13 : 0, fb: sg > 0 ? 13 : 0, fy: -99, hp: 160 }); w2(b0, b0 + k, dir ? 3 : 1); const on = w2(b0 + k, b1 - k, 0); w2(b1 - k, b1, dir ? 4 : 2); hang('win_loft', dir ? at : (b0 + b1) / 2, y + 0.9, dir ? (b0 + b1) / 2 : at, dir ? (sg > 0 ? 1 : 3) : sg > 0 ? 0 : 2, on, { tint: DYE.trim }); }
        const keep = open; pitched(ax ? x0 + k : x0, ax ? z0 : z0 + k, ax ? x1 - k : x1, ax ? z1 : z1 - k, y + h1, ax, pitch, [1, 1], fin, 0.06); void keep;
      } else pitched(x0, z0, x1, z1, y, ax, (roofKind === 'mansard' ? 0.6 : pitch) * hostP, ends, fin);
      done.push([i0, j0, i1, j1, ax]);
      // Dormers light the loft of a steep roof.
      const span = ((ax ? w : d) * C) / 2, long = (ax ? d : w) * C;
      if (!host && roofKind === 'gable' && pitch >= 0.8 && !open && long >= 8 && skin.ridge !== 'ridge_t' && r() < 0.75) { const n = long > 13 ? 2 : 1, up = span * 0.42; for (const sd of r() < 0.5 ? [1] : [-1, 1]) for (let k = 0; k < n; k++) { const a = (ax ? v0 : u0) + (long * (k + 0.5)) / n, b2 = sd > 0 ? (ax ? u1 : v1) - up : (ax ? u0 : v0) + up; hang('dormer', ax ? b2 : a, y + up * pitch - 0.45, ax ? a : b2, ax ? (sd > 0 ? 1 : 3) : sd > 0 ? 0 : 2, slabs.length - 1); } }
    }
  }

  // ---- rooms
  if (!ruin) for (const [f, F] of floors.entries()) {
    const m = edges[f]!, y = f * H;
    for (let q = 0; q < F.kind.length; q++) {
      const kind = F.kind[q]!; if (kind === 'void') continue;
      const cells = F.room.flatMap((v, k) => (v === q ? [k] : [])), is = cells.map((k) => k % W), js = cells.map((k) => Math.floor(k / W)), mine = new Set(cells), walls: Wall[] = [], gates: Array<[number, number]> = [], keep: Array<[number, number, number, number]> = [], shutOff: Array<[number, number, number, number]> = [];
      const has = (u: number, v: number) => { const i = Math.floor(u / C + W / 2), j = Math.floor(v / C + D / 2); return i >= 0 && j >= 0 && i < W && j < D && mine.has(id(i, j)); };
      for (const k of cells) if (F.step[k] || F.hole[k]) { const q: [number, number, number, number] = [U(k % W), V(Math.floor(k / W)), U((k % W) + 1), V(Math.floor(k / W) + 1)]; keep.push(q); shutOff.push(q); }
      // Landings at the head and foot of the stairs stay clear.
      for (const s of flights) for (const [ff, n] of [[s.f, -1], [s.f + 1, 3]] as const) if (ff === f) { const i = s.i + s.d[0] * n, j = s.j + s.d[1] * n, k = id(i, j); if (mine.has(k)) { keep.push([U(i) + 0.2, V(j) + 0.2, U(i + 1) - 0.2, V(j + 1) - 0.2]); gates.push([U(i) + 1, V(j) + 1]); } }
      for (let side = 0; side < 4; side++) {
        const dir = side % 2 ? 1 : 0, lines = dir ? W : D, long = dir ? D : W;
        for (let line = 0; line < lines; line++) for (let n = 0; n < long; ) {
          // The wall behind you when you face the way it faces: 0 faces the front, so it is at the back.
          const edge = (p: number) => { const [i, j] = dir ? [line, p] : [p, line], k = i < W && j < D ? id(i, j) : -1; if (k < 0 || !mine.has(k)) return null; const e = m.get(side === 0 ? ek(0, i, j) : side === 2 ? ek(0, i, j + 1) : side === 1 ? ek(1, i, j) : ek(1, i + 1, j)); return e ?? null; };
          const e = edge(n); if (!e || e.t === 'rail') { n++; continue; }
          let z = n + 1; while (z < long) { const o = edge(z); if (!o || o.t !== e.t) break; z++; }
          const X = dir ? V : U, th = (e.t === 'ext' ? T : 0.18) / 2, at = (side === 0 ? V(line) : side === 2 ? V(line + 1) : side === 1 ? U(line) : U(line + 1)) + (side < 2 ? th : -th), holes: Wall['holes'] = [], from = n;
          for (let p = n; p < z; p++) { const o = edge(p)!.op; if (!o || o.blind) continue; const c = X(p) + 1 + o.at; holes.push([c, o.h, o.k === 'door' ? 0 : o.sill]); if (o.k === 'door') { const s = side < 2 ? 1 : -1, w = Math.min(o.h, 0.95) + 0.08; keep.push(dir ? [Math.min(at, at + s * 0.95), c - w, Math.max(at, at + s * 0.95), c + w] : [c - w, Math.min(at, at + s * 0.95), c + w, Math.max(at, at + s * 0.95)]); gates.push(dir ? [at + s * 0.6, c] : [c, at + s * 0.6]); } }
          walls.push({ q: side, at, a: X(n) + 0.13, b: X(z) - 0.13, holes, on: (c) => { const p = Math.max(from, Math.min(z - 1, Math.floor(c / C + long / 2))), o = edge(p)!; return onWall[f]!.get(ek(o.dir, o.i, o.j)) ?? -1; } });
          n = z;
        }
      }
      // How high the room goes, through any well above it.
      const above = (u: number, v: number) => { const k = id(Math.max(0, Math.min(W - 1, Math.floor(u / C + W / 2))), Math.max(0, Math.min(D - 1, Math.floor(v / C + D / 2)))); let up = f + 1; while (up < N && floors[up]!.ch[k] === '*') up++; return under[up]![k]! >= 0 ? under[up]![k]! : up >= N && open ? slabs.length - 1 : -1; };
      let up = f + 1; const mid = cells[Math.floor(cells.length / 2)]!; while (up < N && floors[up]!.ch[mid] === '*') up++;
      const floor = cells.map((k) => under[f]![k]!).find((s) => s >= 0) ?? 0;
      furnish({ kind, family: skin.family, y, has, box: [U(Math.min(...is)), V(Math.min(...js)), U(Math.max(...is) + 1), V(Math.max(...js) + 1)], cells: cells.length, walls, gates, keep, shut: shutOff, ceil: (up - f) * H - 0.2, stock: plan.stock ? plan.stock[(variant + q) % plan.stock.length]! : any(['tins', 'jars', 'cloth']), r, things: out.things, hung, lamps: out.lamps, spots: out.spots, floor, above });
      // Beams across the ceiling of an old house.
      if ((skin.family === 'cosy' || skin.family === 'rough' || skin.family === 'plain') && up === f + 1 && !(open && up >= N) && kind !== 'bath' && kind !== 'terrace') for (let j = Math.min(...js); j <= Math.max(...js); j++) for (let i = Math.min(...is); i <= Math.max(...is); i++) {
        if (!mine.has(id(i, j)) || under[up]![id(i, j)]! < 0) continue; let z = i + 1; while (z <= Math.max(...is) && mine.has(id(z, j)) && under[up]![id(z, j)]! >= 0) z++;
        hang('joists', (U(i) + U(z)) / 2, up * H - 0.2, V(j) + 1, 0, under[up]![id(i, j)]!, { s: z - i, tint: skin.family === 'plain' ? 0xd8c8a8 : 0x6b4a34, in: true }); i = z;
      }
    }
  }

  // ---- what crowns it
  if (!ruin) {
    const hearths = out.things.filter((t) => t.n === 'fireplace' || t.n === 'range' || t.n === 'oven' || t.n === 'stove' || t.n === 'forge'), done: Array<[number, number]> = [];
    if (skin.stack && tops.length) for (const h of hearths) {
      if (done.length >= 3) break;
      const t = tops.slice().sort((a, b) => { const d = (o: typeof a) => Math.hypot(Math.max(o.u0 - h.u, 0, h.u - o.u1), Math.max(o.v0 - h.v, 0, h.v - o.v1)) - o.y * 0.02; return d(a) - d(b); })[0]!, mu = (t.u0 + t.u1) / 2, mv = (t.v0 + t.v1) / 2, u = t.along ? mu + (h.u > mu ? 0.75 : -0.75) : Math.max(t.u0 + 0.9, Math.min(t.u1 - 0.9, h.u)), v = t.along ? Math.max(t.v0 + 0.9, Math.min(t.v1 - 0.9, h.v)) : mv + (h.v > mv ? 0.75 : -0.75);
      if (done.some(([a, b]) => Math.hypot(a - u, b - v) < 2.6)) continue; done.push([u, v]);
      hang(skin.stack, u, t.y - (roofKind === 'mansard' ? 0 : 0.75 * pitch) - 0.05, v, t.along, slabs.length - 1, skin.stack === 'chim_tall' ? { tint: 0xb8674c } : {});
    }
    if (tops.length && (skin.family === 'cosy' || name === 'barn') && r() < 0.4) { const t = tops[0]!; hang('vane', t.along ? (t.u0 + t.u1) / 2 : t.u0 + 0.4, t.y + 0.1, t.along ? t.v0 + 0.4 : (t.v0 + t.v1) / 2, 0, slabs.length - 1); }
    for (const [k, u, y, v, q, s, tint] of plan.on ?? []) hang(k, u, y, v, q, Math.min(slabs.length - 1, onWall[Math.max(0, Math.min(N - 1, Math.floor(y / H)))]!.values().next().value ?? 0), { s: s ?? 1, sy: s ?? 1, tint: tint ?? (k === 'cupola' ? DYE.trim : 0xffffff) });
    if (plan.sign) { const d = out.doors.find((o) => o[2] === 0) ?? out.doors[0]!, f = d[2]; hang(`sign_${plan.sign}`, d[0] + (f % 2 ? (f === 1 ? T / 2 : -T / 2) : 1.02 * (d[0] > 1 ? -1 : 1)), 2.72, d[1] + (f % 2 ? 1.02 : f === 0 ? T / 2 : -T / 2), f, 0, { tint: DYE.paint }); }
    // Fire escapes up the backs of the tall ones, drainpipes everywhere.
    if (N >= 4 && skin.family === 'smart') for (let f = 1; f < N; f++) { const e = edges[f]!.get(ek(1, W, 1)); if (e?.t === 'ext') hang('escape', U(W) + T / 2, f * H, V(2), 1, onWall[f]!.get(ek(1, W, 1)) ?? 0); }
    for (let f = 0; f < N; f++) for (const [i, q] of [[0, 2], [W - 1, 0]] as const) { const j = q ? 0 : D, e = edges[f]!.get(ek(0, i, j)); if (e?.t === 'ext' && e.op?.trim !== 'door_barn' && skin.family !== 'adobe') hang('drain', U(i) + (i ? 1.72 : 0.28), f * H, V(j) + (q ? -T / 2 : T / 2), q, onWall[f]!.get(ek(0, i, j)) ?? 0); }
  }
  // From far off: the bulk of it, floor by floor where the outline changes.
  const shape = (f: number) => floors[f]!.ch.map((_, k) => (shut(f, k % W, Math.floor(k / W)) ? 1 : 0));
  if (!ruin) for (let f = 0; f < N; ) { const s = shape(f), t = s.join(''); let z = f + 1; while (z < N && shape(z).join('') === t && !(z === 1 && skin.low)) z++; for (const [i0, j0, i1, j1] of patches(s, W, D, 20)) out.shells.push({ k: 'wall', u0: U(i0), u1: U(i1), v0: V(j0), v1: V(j1), y0: f ? f * H : -1.2, y1: z * H, rise: 0, mat: 1, hp: 1, tint: f === 0 && skin.low ? DYE.low : DYE.wall, surf: f === 0 && skin.low ? skin.low[0] : skin.wall, thin: 0, fa: 0, fb: 0, fy: 0 }); f = z; }
  return out;
}
