/**
 * Race circuits, laid over roads of the existing maps. A circuit is the road's centreline from the
 * start line round to itself, with grid slots, a racing line (the path of least
 * curvature inside the road edges) and the data for a speed profile. No rendering: the server and
 * the headless tests use it too.
 */
import type { BuiltMap } from '../world/mapgen';
import { costabrisa } from '../world/maps/costabrisa';
import { portcalder } from '../world/maps/portcalder';
import { skarvik } from '../world/maps/skarvik';

export interface CircuitDef {
  id: string;
  name: string;
  map: string;
  /** Road index in the map; its definition says where the start line is. */
  road: number;
  laps: number;
  surface: 'asphalt' | 'dirt' | 'snow';
  blurb: string;
  /** Cars that suit it, for the AI grid. */
  field: string[];
}

export const CIRCUITS: CircuitDef[] = [
  {
    id: 'handling',
    name: 'Halvorsen Handling Circuit',
    map: 'proving',
    road: 1,
    laps: 3,
    surface: 'asphalt',
    blurb: 'Flat and technical. A long start straight, a hairpin in the east bowl and quick esses on the way back.',
    field: ['aurelia', 'kestrel', 'vantor', 'meridian'],
  },
  {
    id: 'speedbowl',
    name: 'Halvorsen Speedbowl',
    map: 'proving',
    road: 0,
    laps: 3,
    surface: 'asphalt',
    blurb: 'A banked 3.8 km oval with walls on both sides. Flat out, side by side.',
    field: ['vantor', 'aurelia', 'kestrel'],
  },
  {
    id: 'mesa',
    name: 'Red Mesa Rallycross',
    map: 'redmesa',
    road: 1,
    laps: 3,
    surface: 'dirt',
    blurb: 'Loose dirt, off-camber bends and four tabletop jumps round the foot of the mesas.',
    field: ['ridgeback', 'kestrel', 'atlas', 'meridian'],
  },
  {
    id: 'harbour',
    name: 'Port Calder Grand Prix',
    map: 'portcalder',
    road: portcalder.roads.findIndex((r) => r.circuit === 'harbour'),
    laps: 3,
    surface: 'asphalt',
    blurb: 'Along the quay at dusk with the skyline behind: a flat-out harbour straight, then hairpins and a chicane where the wall is close.',
    field: ['aurelia', 'vantor', 'kestrel', 'meridian'],
  },
  {
    id: 'brisa',
    name: 'Autodromo Brisa',
    map: 'costabrisa',
    road: costabrisa.roads.findIndex((r) => r.circuit === 'brisa'),
    laps: 3,
    surface: 'asphalt',
    blurb: 'Up into the olive hills and back down to the sea: 50 metres of climb, blind crests and fast sweepers.',
    field: ['aurelia', 'kestrel', 'vantor', 'meridian'],
  },
  {
    id: 'ice',
    name: 'Skarvik Ice Race',
    map: 'skarvik',
    road: skarvik.roads.findIndex((r) => r.circuit === 'ice'),
    laps: 3,
    surface: 'snow',
    blurb: 'Ploughed out of the snow on a frozen lake. Brake early, turn in sideways, and be gentle with the throttle.',
    field: ['kestrel', 'ridgeback', 'meridian', 'atlas'],
  },
];

export const circuitById = (id: string): CircuitDef => CIRCUITS.find((c) => c.id === id) ?? CIRCUITS[0]!;

export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface Circuit {
  def: CircuitDef;
  /** Samples about 2 m apart; sample 0 is on the start line. */
  n: number;
  length: number;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  tx: Float32Array;
  tz: Float32Array;
  s: Float32Array;
  bank: Float32Array;
  halfW: number;
  /** Racing line: offset from the centreline (right +) and signed curvature (right +). */
  line: Float32Array;
  curv: Float32Array;
}

export function buildCircuit(map: BuiltMap, def: CircuitDef): Circuit {
  const r = map.roads[def.road]!;
  const n = r.n;
  const off = Math.floor((r.def.start ?? 0) * n);
  const pick = (a: Float32Array) => Float32Array.from({ length: n }, (_, i) => a[(i + off) % n]!);
  const x = pick(r.x),
    y = pick(r.y),
    z = pick(r.z),
    tx = pick(r.tx),
    tz = pick(r.tz),
    bank = pick(r.bank);
  const s = new Float32Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1]! + Math.hypot(x[i]! - x[i - 1]!, z[i]! - z[i - 1]!);
  const length = s[n - 1]! + Math.hypot(x[0]! - x[n - 1]!, z[0]! - z[n - 1]!);
  const c: Circuit = { def, n, length, x, y, z, tx, tz, s, bank, halfW: r.halfW, line: new Float32Array(n), curv: new Float32Array(n) };
  racingLine(c, r.halfW - 1.35);
  return c;
}

/** Relax the path from coarse to fine until it is as straight as the road edges allow. */
function racingLine(c: Circuit, lim: number): void {
  const { n } = c;
  let step = 32;
  let o = new Float64Array(Math.floor(n / step));
  while (true) {
    const m = o.length;
    const at = (k: number) => Math.round((k * n) / m) % n;
    const px = new Float64Array(m),
      pz = new Float64Array(m);
    const set = (k: number) => {
      const i = at(k);
      px[k] = c.x[i]! - c.tz[i]! * o[k]!;
      pz[k] = c.z[i]! + c.tx[i]! * o[k]!;
    };
    for (let k = 0; k < m; k++) set(k);
    for (let it = 0; it < 220; it++)
      for (let k = 0; k < m; k++) {
        const a = (k + m - 2) % m,
          b = (k + m - 1) % m,
          d = (k + 1) % m,
          e = (k + 2) % m;
        const i = at(k);
        // Least bending: the point that minimises the sum of squared second differences.
        const wx = (4 * (px[b]! + px[d]!) - px[a]! - px[e]!) / 6,
          wz = (4 * (pz[b]! + pz[d]!) - pz[a]! - pz[e]!) / 6;
        const lat = -(wx - c.x[i]!) * c.tz[i]! + (wz - c.z[i]!) * c.tx[i]!;
        o[k] = Math.max(-lim, Math.min(lim, o[k]! + (lat - o[k]!) * 0.9));
        set(k);
      }
    if (step === 2) break;
    step /= 2;
    const m2 = Math.floor(n / step);
    const next = new Float64Array(m2);
    for (let k = 0; k < m2; k++) {
      const f = (k / m2) * m,
        a = Math.floor(f);
      next[k] = o[a % m]! + (o[(a + 1) % m]! - o[a % m]!) * (f - a);
    }
    o = next;
  }
  const m = o.length;
  for (let i = 0; i < n; i++) {
    const f = (i / n) * m,
      a = Math.floor(f);
    c.line[i] = o[a % m]! + (o[(a + 1) % m]! - o[a % m]!) * (f - a);
  }
  // Curvature over a few metres either side.
  const h = 4;
  const raw = new Float64Array(n);
  const P = (i: number): [number, number] => [c.x[i]! - c.tz[i]! * c.line[i]!, c.z[i]! + c.tx[i]! * c.line[i]!];
  for (let i = 0; i < n; i++) {
    const [ax, az] = P((i + n - h) % n),
      [bx, bz] = P(i),
      [dx, dz] = P((i + h) % n);
    const ux = bx - ax,
      uz = bz - az,
      vx = dx - bx,
      vz = dz - bz;
    const lu = Math.hypot(ux, uz) || 1,
      lv = Math.hypot(vx, vz) || 1;
    raw[i] = Math.asin(Math.max(-1, Math.min(1, (ux * vz - uz * vx) / (lu * lv)))) / ((lu + lv) / 2);
  }
  for (let i = 0; i < n; i++) {
    let t = 0;
    for (let k = -3; k <= 3; k++) t += raw[(i + k + n) % n]!;
    c.curv[i] = t / 7;
  }
}

/**
 * Highest speed (m/s) at every sample for a car with lateral grip `mu` (g) and braking `brake` (g):
 * corner limits, then braking distances worked backwards from each corner.
 */
/** `gain`: how cornering grip grows with speed (Vehicle's gripAt). */
export function speedProfile(c: Circuit, mu0: number, brake: number, vmax: number, gain: (v: number) => number = () => 1): Float32Array {
  const G = 9.81;
  const v = new Float32Array(c.n);
  for (let i = 0; i < c.n; i++) {
    const k = c.curv[i]!;
    // The road's bank helps when it leans into the bend.
    const lean = c.bank[i]! * Math.sign(k);
    // Faster means more grip, which allows faster: a few rounds settle it.
    let at = 20;
    for (let n = 0; n < 5; n++) {
      const mu = mu0 * gain(at);
      const eff = Math.max(0.15, (mu + lean) / Math.max(0.4, 1 - mu * lean));
      at = Math.min(vmax, Math.sqrt((eff * G) / Math.max(1e-5, Math.abs(k))));
    }
    v[i] = at;
  }
  brakeBack(c, v, brake * G, mu0 * G, gain);
  return v;
}

/**
 * Work braking distances back from every slow point (decel in m/s²). A tire that is already
 * cornering has less left for braking: the two share the friction circle (`lat` m/s² in total).
 */
export function brakeBack(c: Circuit, v: Float32Array, decel: number, lat: number, gain: (v: number) => number = () => 1): void {
  for (let pass = 0; pass < 2; pass++)
    for (let i = c.n - 1; i >= 0; i--) {
      const j = (i + 1) % c.n;
      const ds = j ? c.s[j]! - c.s[i]! : c.length - c.s[i]!;
      const used = Math.min(0.97, (v[j]! * v[j]! * Math.abs(c.curv[j]!)) / (lat * gain(v[j]!)));
      v[i] = Math.min(v[i]!, Math.sqrt(v[j]! * v[j]! + 2 * decel * Math.sqrt(1 - used * used) * ds));
    }
}

/**
 * Nearest sample to a point. `hint` narrows the search to the neighbourhood of the last answer; a
 * car off the road there may be on another stretch of it, so then the whole circuit is searched.
 */
export function nearest(c: Circuit, x: number, z: number, hint = -1): number {
  let best = 1e18,
    bi = 0;
  const test = (i: number) => {
    const d = (c.x[i]! - x) ** 2 + (c.z[i]! - z) ** 2;
    if (d < best) {
      best = d;
      bi = i;
    }
  };
  let here = -1;
  if (hint >= 0) {
    for (let k = -30; k <= 45; k++) test((hint + k + c.n) % c.n);
    if (best < (c.halfW + 6) ** 2) return bi;
    if (best < 40 * 40) here = bi;
    best = 1e18;
  }
  for (let i = 0; i < c.n; i++) test(i);
  return here >= 0 && best > (c.halfW + 2) ** 2 ? here : bi;
}

/** Distance from the start line (0 … length) of a point whose nearest sample is i. */
export function distAt(c: Circuit, i: number, x: number, z: number): number {
  const on = (x - c.x[i]!) * c.tx[i]! + (z - c.z[i]!) * c.tz[i]!;
  const next = (i + 1 < c.n ? c.s[i + 1]! : c.length) - c.s[i]!,
    last = i ? c.s[i]! - c.s[i - 1]! : c.length - c.s[c.n - 1]!;
  const s = c.s[i]! + Math.max(-last / 2, Math.min(next / 2, on));
  return s < 0 ? s + c.length : s;
}

/** The last sample at or before distance s (wraps). */
export function sampleAt(c: Circuit, s: number): number {
  s = ((s % c.length) + c.length) % c.length;
  let lo = 0,
    hi = c.n - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (c.s[m]! <= s) lo = m;
    else hi = m - 1;
  }
  return lo;
}

/** Offset from the centreline at sample i (right +). */
export const lateral = (c: Circuit, i: number, x: number, z: number): number => -(x - c.x[i]!) * c.tz[i]! + (z - c.z[i]!) * c.tx[i]!;

/** Pose on the road at distance s (wraps) and offset lat. */
export function poseAt(c: Circuit, s: number, lat: number): Pose {
  const i = sampleAt(c, s);
  return { x: c.x[i]! - c.tz[i]! * lat, y: c.y[i]! - c.bank[i]! * lat, z: c.z[i]! + c.tx[i]! * lat, yaw: Math.atan2(-c.tx[i]!, -c.tz[i]!) };
}

/** Grid slot k (0 = pole): two staggered columns behind the line. */
export function gridSlot(c: Circuit, k: number): Pose {
  const side = k % 2 ? 1 : -1;
  // Pole sits on the racing-line side.
  const pole = (c.line[c.n - 8] ?? 0) >= 0 ? -1 : 1;
  return poseAt(c, -8 - k * 8, side * pole * Math.min(2.6, c.halfW * 0.5));
}
