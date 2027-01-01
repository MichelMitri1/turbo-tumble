/**
 * Everything built: buildings, crash-test furniture, guard rails, barriers, gantries, and the props
 * a car can knock over. Buildings are batched per square of ground (batch.ts), props are instanced
 * (things.ts). Sizes are in metres and texture scale follows them.
 */
import * as THREE from 'three';
import { LOOSE } from '../world/kit';
import { near, type BoxProp, type BuiltMap, type BuiltRoad, type Knock } from '../world/mapgen';
import { Batch, lin, WHITE, type Cells, type M4, type Recorder, type RGB } from './batch';
import { drawHouse } from './buildings';
import { banner, checks, plate } from './signs';
import { casts, isWall, surfaces } from './surfaces';
import { Props } from './things';

const frameOf = (p: { cx: number; cy: number; cz: number; yaw: number; pitch?: number; roll?: number }) => new THREE.Matrix4().compose(new THREE.Vector3(p.cx, p.cy, p.cz), new THREE.Quaternion().setFromEuler(new THREE.Euler(p.pitch ?? 0, p.yaw, p.roll ?? 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
const YELLOW: RGB = [0.72, 0.5, 0.02],
  BLACK: RGB = [0.02, 0.02, 0.022];

// ------------------------------------------------------------------ test-site blocks
function block(R: Recorder, p: BoxProp): void {
  const m = frameOf(p);
  const { sx, sy, sz } = p;
  if (p.kind === 'wall') {
    // Crash block: hazard stripes on the top edge, steel plates.
    R.box('concrete', m, 0, 0, 0, sx, sy, sz, [1.6, 1.6, 1.6], 1, '');
    for (const s of [-1, 1]) {
      const n = Math.round(sx / 0.5);
      for (let k = 0; k < n; k++) R.panel('flat', m, -sx / 2 + (k + 0.5) * (sx / n), sy / 2 - 0.22, s * (sz / 2 + 0.006), sx / n, 0.44, s > 0 ? 0 : Math.PI, k % 2 ? BLACK : YELLOW);
      for (let k = 1; k * 2 < sx; k++) R.panel('flat', m, -sx / 2 + k * 2, -0.2, s * (sz / 2 + 0.006), 0.05, sy - 0.8, s > 0 ? 0 : Math.PI, [0.6, 0.6, 0.58]);
    }
  } else if (p.kind === 'barrier') jersey(R, m, sy, sz);
  else if (p.kind === 'pole') {
    R.cyl('steel', m, 0, -sy / 2, 0, sx / 2, sx / 2, sy, 18, [0.5, 0.52, 0.55]);
    for (let k = 0; k < 4 && sy > 3; k++) R.cyl('flat', m, 0, -sy / 2 + 0.45 + k * 0.6, 0, sx / 2 + 0.012, sx / 2 + 0.012, 0.3, 18, k % 2 ? BLACK : YELLOW, { cap: false });
  } else if (p.kind === 'bump') {
    const n = Math.max(1, Math.round(sx / 0.5));
    for (let k = 0; k < n; k++) R.box('rubber', m, -sx / 2 + (k + 0.5) * (sx / n), 0, 0, sx / n, sy, sz, k % 2 ? [0.03, 0.03, 0.03] : [0.6, 0.42, 0.03]);
  } else if (p.kind === 'ramp') {
    R.box('concrete', m, 0, 0, 0, sx, sy, sz, p.color ? lin(p.color, 4) : [1.7, 1.7, 1.7], 1, '');
    // Painted edges and grip bars on the running surface.
    for (const s of [-1, 1]) R.box('flat', m, s * (sx / 2 - 0.1), sy / 2 + 0.004, 0, 0.2, 0.012, sz, YELLOW);
    for (let z = -sz / 2 + 0.5; z < sz / 2; z += 1) R.box('flat', m, 0, sy / 2 + 0.003, z, sx - 0.6, 0.008, 0.1, [0.09, 0.09, 0.09]);
  } else if (p.kind === 'log') R.cyl('logs', m, -sx / 2, 0, 0, sy / 2, sy / 2, sx, 10, [1.8, 1.7, 1.5], { axis: 'x', base: true });
  else if (p.kind === 'plate') R.box('concrete', m, 0, 0, 0, sx, sy, sz, p.color ? lin(p.color, 4) : [1.5, 1.5, 1.5], 1, '');
  else R.box('flat', m, 0, 0, 0, sx, sy, sz, lin(p.color ?? '#8a8f92'), 1, '');
}

function jersey(R: Recorder, m: M4, h: number, len: number, col: RGB = [1.75, 1.75, 1.75]): void {
  const w = [[0.3, 0], [0.3, 0.07], [0.13, 0.32], [0.09, 1]].map(([x, y]) => [x!, y! * h - h / 2]);
  const z = len / 2;
  for (const s of [-1, 1])
    for (let k = 0; k < 3; k++) {
      const [x0, y0] = w[k] as [number, number],
        [x1, y1] = w[k + 1] as [number, number];
      R.quad('concrete', m, [s * x0, y0, s * z], [s * x0, y0, -s * z], [s * x1, y1, s * z], [s * x1, y1, -s * z], col, [0, k * 0.4, len, k * 0.4 + 0.4]);
      // Ends.
      R.quad('concrete', m, [-x0, y0, z], [x0, y0, z], [-x1, y1, z], [x1, y1, z], col, [0, 0, 0.5, 0.3]);
      if (s > 0) R.quad('concrete', m, [x0, y0, -z], [-x0, y0, -z], [x1, y1, -z], [-x1, y1, -z], col, [0, 0, 0.5, 0.3]);
    }
  const t = w[3] as [number, number];
  R.quad('concrete', m, [-t[0], t[1], z], [t[0], t[1], z], [-t[0], t[1], -z], [t[0], t[1], -z], col, [0, 0, 0.2, len]);
}

const TURNS: Record<string, [string, number, number, number]> = {
  // Parts that move: model, height, forward offset, turns per second.
  turbine: ['rotor', 62.9, -5.4, 0.16],
  windmill: ['windmillrotor', 10.2, 0.6, 0.35],
  pumpjack: ['pumpbeam', 4.7, 0.5, 0.13],
  ferris: ['ferriswheel', 25, 0, 0.012],
};

// ------------------------------------------------------------------ the whole map
export class Structures {
  readonly group = new THREE.Group();
  readonly props = new Props();
  private readonly cells: Cells;
  private readonly moving: { id: number; m: THREE.Matrix4; speed: number; rock: boolean; at: number }[] = [];

  constructor(map: BuiltMap) {
    const B = new Batch();
    for (const h of map.houses) drawHouse(B.at(h.x, h.z), h);
    for (const p of map.props) if (!p.hidden) block(B.at(p.cx, p.cz), p);

    // W-beam guard rail on posts.
    const RAIL: [number, number][] = [[0, 0.46], [0.035, 0.5], [0.035, 0.57], [-0.02, 0.63], [-0.02, 0.67], [0.035, 0.73], [0.035, 0.8], [0, 0.84]];
    for (const r of map.rails)
      for (let i = 0; i + 1 < r.n; i++) {
        const R = B.at(r.x[i]!, r.z[i]!);
        const dir = (k: number) => {
          const a = Math.max(0, k - 1),
            b = Math.min(r.n - 1, k + 1);
          const tx = r.x[b]! - r.x[a]!,
            tz = r.z[b]! - r.z[a]!,
            l = Math.hypot(tx, tz) || 1;
          return [tx / l, tz / l] as const;
        };
        const [ax, az] = dir(i),
          [bx, bz] = dir(i + 1);
        for (let q = 0; q + 1 < RAIL.length; q++) {
          const [d0, h0] = RAIL[q]!,
            [d1, h1] = RAIL[q + 1]!;
          const A = (d: number, h: number) => [r.x[i]! - az * d * 1.4, r.y[i]! + h, r.z[i]! + ax * d * 1.4],
            C = (d: number, h: number) => [r.x[i + 1]! - bz * d * 1.4, r.y[i + 1]! + h, r.z[i + 1]! + bx * d * 1.4];
          R.quad('steel', null, A(d0, h0), C(d0, h0), A(d1, h1), C(d1, h1), [0.62, 0.64, 0.66]);
        }
        if (i % 2 === 0) R.box('steel', null, r.x[i]!, r.y[i]! + 0.35, r.z[i]!, 0.1, 1.0, 0.1, [0.4, 0.42, 0.44]);
      }
    // Median barriers follow the road.
    for (const b of map.barriers)
      for (let i = 0; i + 2 < b.n; i += 2) {
        const dx = b.x[i + 2]! - b.x[i]!,
          dy = b.y[i + 2]! - b.y[i]!,
          dz = b.z[i + 2]! - b.z[i]!,
          len = Math.hypot(dx, dz);
        jersey(B.at(b.x[i]!, b.z[i]!), frameOf({ cx: (b.x[i]! + b.x[i + 2]!) / 2, cy: (b.y[i]! + b.y[i + 2]!) / 2 + 0.45, cz: (b.z[i]! + b.z[i + 2]!) / 2, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, len) }), 0.95, len + 0.06);
      }

    for (const r of map.roads) if (r.def.kind === 'rail') railway(B, r, map);

    for (const w of map.wires) {
      if (!w.thick) continue;
      const n = Math.max(1, Math.round(Math.sqrt(Math.abs(w.sag)) * 2.4));
      const at = (t: number) => [w.a[0] + (w.b[0] - w.a[0]) * t, w.a[1] + (w.b[1] - w.a[1]) * t - w.sag * 4 * t * (1 - t), w.a[2] + (w.b[2] - w.a[2]) * t];
      for (let k = 0; k < n; k++) B.at(w.a[0], w.a[2]).beam('flat', null, at(k / n), at((k + 1) / n), w.thick, [0.42, 0.43, 0.44]);
    }

    // Track furniture.
    const T = map.trackside;
    for (const b of T.barriers) {
      const R = B.at(b.x, b.z);
      const m = frameOf({ cx: b.x, cy: b.y, cz: b.z, yaw: b.yaw });
      if (b.plastic) {
        const c: RGB = b.ad % 2 ? [0.72, 0.7, 0.66] : [0.55, 0.05, 0.03];
        R.box('gloss', m, 0, 0.18, 0, 0.62, 0.36, b.len, c);
        R.box('gloss', m, 0, 0.62, 0, 0.36, 0.66, b.len, c);
        continue;
      }
      R.box('concrete', m, 0, 0.5, 0, 0.42, 1.04, b.len, [1.7, 1.7, 1.7]);
      R.panel('signs', m, 0.216, 0.52, 0, b.len - 0.04, 0.82, Math.PI / 2, WHITE, banner(b.ad * 3));
      // Debris fence.
      R.box('steel', m, 0, 1.9, b.len / 2, 0.07, 1.8, 0.07, [0.4, 0.42, 0.44]);
      R.panel('mesh', m, 0, 1.95, 0, b.len, 1.8, Math.PI / 2, [0.6, 0.62, 0.64], [0, 0, b.len, 1.8]);
    }
    for (const k of T.gantries) gantry(B.at(k.x, k.z), k);
    this.cells = B.build((m) => surfaces()[m], isWall, casts);
    this.group.add(this.cells.group);

    const P = this.props;
    for (const t of map.things) {
      const m = new THREE.Matrix4().compose(V.set(t.x, t.y, t.z), Q.setFromEuler(E.set(t.pitch ?? 0, t.yaw, t.roll ?? 0, 'YXZ')), S.setScalar(t.s));
      P.add(t.kind, m, t.v, t.label ?? '', t.tint);
      const turn = TURNS[t.kind];
      if (turn) {
        const at = m.clone().multiply(new THREE.Matrix4().makeTranslation(0, turn[1], turn[2]));
        this.moving.push({ id: P.add(turn[0], at, 0), m: at, speed: turn[3] * (0.85 + (t.v % 7) * 0.05), rock: t.kind === 'pumpjack', at: (t.v * 1.7) % 6.28 });
      }
    }
    T.tires.forEach((t, i) => P.add('tirewall', frameOf({ cx: t.x, cy: t.y, cz: t.z, yaw: t.yaw }), i % 2));
    this.group.add(P.group);
  }

  update(cams: THREE.Vector3[], dt: number, lod: number): void {
    this.props.near(cams, lod);
    for (const k of this.moving) {
      const e = k.m.elements;
      k.at += dt * k.speed * 6.283;
      if (!cams.some((c) => (c.x - e[12]!) ** 2 + (c.z - e[14]!) ** 2 < 2.2e6)) continue;
      this.props.move(k.id, M1.multiplyMatrices(k.m, k.rock ? M2.makeRotationX(Math.sin(k.at) * 0.26) : M2.makeRotationZ(k.at)));
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.cells.dispose();
    this.props.dispose();
  }
}
const V = new THREE.Vector3(),
  Q = new THREE.Quaternion(),
  E = new THREE.Euler(),
  S = new THREE.Vector3(),
  M1 = new THREE.Matrix4(),
  M2 = new THREE.Matrix4();

/** Sleepers and steel, and where the line leaves the ground a timber trestle carries it. */
function railway(B: Batch, r: BuiltRoad, map: BuiltMap): void {
  const paved = (x: number, z: number) => map.roads.some((q) => q !== r && q.def.kind !== 'rail' && near(q, x, z, q.halfW + 0.2));
  const end = r.s[r.n - 1]!;
  const at = (s: number) => {
    const i = Math.min(r.n - 2, Math.floor(s / 2)),
      t = Math.min(1, s / 2 - i);
    return { i, x: r.x[i]! + (r.x[i + 1]! - r.x[i]!) * t, y: r.y[i]! + (r.y[i + 1]! - r.y[i]!) * t, z: r.z[i]! + (r.z[i + 1]! - r.z[i]!) * t, yaw: Math.atan2(-r.tx[i]!, -r.tz[i]!), pitch: Math.atan2(r.y[i + 1]! - r.y[i]!, 2), roll: Math.atan(-r.bank[i]!) };
  };
  const m = (p: ReturnType<typeof at>, up = 0) => frameOf({ cx: p.x, cy: p.y + up, cz: p.z, yaw: p.yaw, pitch: p.pitch, roll: p.roll });
  for (let s = 0.4; s < end - 1; s += 0.72) {
    const p = at(s);
    if (!r.bridge[p.i] && paved(p.x, p.z)) continue;
    B.at(p.x, p.z).box('logs', m(p, 0.07), 0, 0, 0, 2.6, 0.16, 0.24, [0.75, 0.68, 0.6]);
  }
  for (let s = 0; s < end - 2; s += 4) {
    const p = at(Math.min(end - 2.01, s + 2)),
      R = B.at(p.x, p.z);
    const road = !r.bridge[p.i] && paved(p.x, p.z);
    for (const e of [-0.755, 0.755]) {
      R.box('steel', m(p, road ? 0.05 : 0.23), e, 0, 0, 0.075, road ? 0.06 : 0.17, 4.04, [0.42, 0.34, 0.29], 1, '');
      R.box('steel', m(p, road ? 0.085 : 0.32), e, 0, 0, 0.045, 0.012, 4.04, [0.75, 0.76, 0.78]);
    }
    if (road) R.box('boards', m(p, 0.045), 0, 0, 0, 1.3, 0.05, 4, [0.55, 0.5, 0.45]);
  }
  // Trestle: bents every 8 m, girders alongside.
  for (let i = 0; i + 4 < r.n; i += 4) {
    if (!r.bridge[i]) continue;
    const p = at(i * 2 + 4);
    const R = B.at(p.x, p.z);
    for (const e of [-1, 1]) R.box('flat', m(p, -0.95), e * 1.25, 0, 0, 0.35, 1.5, 8.05, lin('#5a4334'), 1, '');
    R.box('boards', m(p, -0.12), 0, 0, 0, 4.2, 0.14, 8, [0.95, 0.85, 0.75], 1, '');
    for (const e of [-1, 1]) {
      R.box('flat', m(p, 1.0), e * 2.05, 0, 0, 0.05, 0.05, 8, lin('#5a4334'), 1, '');
      for (const z of [-3, 0, 3]) R.box('flat', m(p, 0.45), e * 2.05, 0, z, 0.06, 1.1, 0.06, lin('#5a4334'), 1, '');
    }
    const ground = map.hf.height(p.x, p.z),
      top = p.y - 1.7,
      h = top - Math.max(ground, map.hf.water - 6) + 0.6;
    if (h < 1.5 || paved(p.x, p.z)) continue;
    const f = frameOf({ cx: p.x, cy: top - h, cz: p.z, yaw: p.yaw });
    if (map.def.biome === 'coast' || map.def.biome === 'winter') {
      // Stone arches instead of timber.
      if (i % 8 === 0) continue;
      const c: RGB = map.def.biome === 'coast' ? [1.7, 1.55, 1.3] : [1.2, 1.2, 1.2];
      R.box('stone', f, 0, h / 2, 0, 4.6, h, 2.2, c, 1, '');
      R.box('stone', f, 0, h - 0.4, 0, 5, 0.8, 2.8, [c[0] * 1.15, c[1] * 1.15, c[2] * 1.15], 1, '');
      for (const e of [-1, 1])
        for (let q = 0; q < 6; q++) {
          // Half an arch to either side, to the middle of the opening.
          const a0 = (q / 6) * 1.5708,
            a1 = ((q + 1) / 6) * 1.5708;
          const z = (a: number) => e * (1.1 + 6.9 * (1 - Math.cos(a))),
            y = (a: number) => h - 5.6 + 5 * Math.sin(a);
          for (const s of [-1, 1]) {
            const L = [s * 2.2, h + 0.9, z(a0)],
              K = [s * 2.2, h + 0.9, z(a1)],
              M = [s * 2.2, y(a0), z(a0)],
              N = [s * 2.2, y(a1), z(a1)];
            const uv = [z(a0), y(a0), z(a1), h + 0.9] as const;
            if (s * e > 0) R.quad('stone', f, N, M, K, L, c, uv);
            else R.quad('stone', f, M, N, L, K, c, uv);
          }
          const P = (s: number, a: number) => [s * 2.2, y(a), z(a)];
          if (e > 0) R.quad('stone', f, P(-1, a1), P(1, a1), P(-1, a0), P(1, a0), c);
          else R.quad('stone', f, P(1, a1), P(-1, a1), P(1, a0), P(-1, a0), c);
        }
      continue;
    }
    const spread = (y: number) => 1.5 + (h - y) * 0.16;
    for (const e of [-1, -0.36, 0.36, 1]) R.beam('logs', f, [e * spread(0), 0, 0], [e * 1.5, h, 0], 0.42, [1.25, 1.1, 0.95]);
    for (let y = 0.6; y < h; y += 4.4) {
      const y1 = Math.min(h - 0.1, y + 4.4);
      R.box('logs', f, 0, y, 0, spread(y) * 2 + 0.7, 0.34, 0.5, [1.25, 1.1, 0.95], 1, '');
      R.beam('logs', f, [-spread(y), y, 0.24], [spread(y1), y1, 0.24], 0.2, [1.1, 1, 0.85]);
      R.beam('logs', f, [spread(y), y, -0.24], [-spread(y1), y1, -0.24], 0.2, [1.1, 1, 0.85]);
    }
    R.box('logs', f, 0, h - 0.1, 0, 4.2, 0.4, 0.5, [1.25, 1.1, 0.95], 1, '');
  }
}

function gantry(R: Recorder, k: BuiltMap['trackside']['gantries'][number]): void {
  const m = frameOf({ cx: k.x, cy: k.y, cz: k.z, yaw: k.yaw });
  const w = k.width;
  const steel: RGB = k.dirt ? [0.45, 0.46, 0.48] : [0.16, 0.17, 0.18];
  for (const s of [-1, 1]) {
    for (const [a, b] of [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]]) R.box('steel', m, (s * w) / 2 + a!, 3.1, b!, 0.07, 7, 0.07, steel);
    for (let y = 0.4; y < 6.4; y += 0.75) {
      R.box('steel', m, (s * w) / 2, y, 0.22, 0.44, 0.04, 0.04, steel);
      R.box('steel', m, (s * w) / 2, y, -0.22, 0.44, 0.04, 0.04, steel);
    }
    R.box('concrete', m, (s * w) / 2, 0.15, 0, 1.2, 0.8, 1.2, WHITE);
  }
  for (const y of [5.6, 6.8]) for (const z of [-0.22, 0.22]) R.box('steel', m, 0, y, z, w + 0.5, 0.07, 0.07, steel, 1, '');
  const pw = Math.min(w - 1, 9.6);
  for (const s of [1, -1]) {
    R.panel('signs', m, 0, 6.2, s * 0.27, pw, pw / 8, s > 0 ? 0 : Math.PI, WHITE, plate(k.text, '#17191c', '#f4f3ee', 1024, 128, { font: 1 }));
    for (const q of [-1, 1]) if (w - pw > 2.4) R.panel('signs', m, q * (pw / 2 + (w - pw) / 4), 6.2, s * 0.27, (w - pw) / 2 - 0.2, 1.1, s > 0 ? 0 : Math.PI, WHITE, checks());
  }
  // Start lights.
  for (let q = -2; q <= 2; q++) R.box('flat', m, q * 0.6, 5.2, 0.24, 0.42, 0.5, 0.2, BLACK, 1, '');
}

// ------------------------------------------------------------------ knock-over furniture
interface Loose {
  k: Knock;
  id: number;
  /** Flying or lying: pose and motion. */
  moving: boolean;
  down: boolean;
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  w: THREE.Vector3;
}

/** Cones, boards and posts that go flying when a car touches them. For show: they push nothing back. */
export class Knockables {
  private items: Loose[] = [];
  private grid = new Map<number, Loose[]>();
  private live = new Set<Loose>();
  private map: BuiltMap;
  private props: Props;

  /** Call before the props are built. */
  constructor(map: BuiltMap, props: Props) {
    this.map = map;
    this.props = props;
    for (const k of map.knocks) {
      const it: Loose = { k, id: 0, moving: false, down: false, p: new THREE.Vector3(k.x, k.y, k.z), v: new THREE.Vector3(), q: new THREE.Quaternion().setFromAxisAngle(UPV, k.yaw), w: new THREE.Vector3() };
      it.id = props.add(k.kind, new THREE.Matrix4().compose(it.p, it.q, ONE.setScalar(k.s ?? 1)), k.v ?? 0, k.label ?? '');
      this.items.push(it);
      const key = Math.floor(k.x / 16) * 4096 + Math.floor(k.z / 16);
      const l = this.grid.get(key);
      if (l) l.push(it);
      else this.grid.set(key, [it]);
    }
  }

  private stand(it: Loose): void {
    it.moving = it.down = false;
    it.p.set(it.k.x, it.k.y, it.k.z);
    it.q.setFromAxisAngle(UPV, it.k.yaw);
    this.write(it);
  }
  private write(it: Loose): void {
    this.props.move(it.id, MX.compose(it.p, it.q, ONE.setScalar(it.k.s ?? 1)));
  }

  /** Stand everything up again. */
  reset(): void {
    for (const it of this.items) if (it.down || it.moving) this.stand(it);
    this.live.clear();
  }

  /** A car's frame, half size and velocity; returns how hard it hit something (0 = nothing), negative if that was wood or metal rather than a plastic cone. */
  car(f: { ox: number; oy: number; oz: number; rx: number; rz: number; fx: number; fz: number }, hw: number, hl: number, vx: number, vy: number, vz: number): number {
    let hit = 0;
    let hard = false;
    const sp = Math.hypot(vx, vz);
    if (sp < 0.5) return 0;
    const cx = Math.floor(f.ox / 16),
      cz = Math.floor(f.oz / 16);
    for (let a = cx - 1; a <= cx + 1; a++)
      for (let b = cz - 1; b <= cz + 1; b++)
        for (const it of this.grid.get(a * 4096 + b) ?? []) {
          if (it.down && !it.moving) continue;
          const dx = it.p.x - f.ox,
            dz = it.p.z - f.oz;
          if (it.moving || Math.abs(it.p.y - f.oy) > 2) continue;
          const L = LOOSE[it.k.kind],
            wide = Math.max(0, (L?.r ?? 0.2) * (it.k.s ?? 1) - 0.2);
          if (Math.abs(dx * f.rx + dz * f.rz) > hw + wide || Math.abs(dx * f.fx + dz * f.fz) > hl + wide) continue;
          it.moving = it.down = true;
          this.live.add(it);
          const k = L?.soft ? 0.85 : 0.55;
          it.v.set(vx * k + (Math.random() - 0.5) * sp * 0.25, 1.2 + sp * 0.13 + Math.max(0, vy), vz * k + (Math.random() - 0.5) * sp * 0.25);
          // Tip over away from the car.
          it.w.set(vz, (Math.random() - 0.5) * sp, -vx).multiplyScalar(0.55);
          hit = Math.max(hit, sp);
          hard ||= !L?.soft;
        }
    return hard ? -hit : hit;
  }

  update(dt: number): void {
    for (const it of this.live) {
      it.v.y -= 9.81 * dt;
      it.p.addScaledVector(it.v, dt);
      const w = it.w.length();
      if (w > 0.01) it.q.premultiply(QT.setFromAxisAngle(AX.copy(it.w).multiplyScalar(1 / w), w * dt));
      const g = this.map.hf.height(it.p.x, it.p.z) + 0.06;
      if (it.p.y < g) {
        it.p.y = g;
        if (it.v.y < -1.5) it.v.y *= -0.3;
        else {
          // Lie down: turn the long axis flat, then stop.
          it.v.y = 0;
          AX.set(0, 1, 0).applyQuaternion(it.q);
          const up = AX.y;
          it.w.set(AX.z, 0, -AX.x).multiplyScalar(up > 0.02 ? 7 * up : up < -0.02 ? 7 * up : 0);
        }
        const drag = Math.max(0, 1 - 4.5 * dt);
        it.v.x *= drag;
        it.v.z *= drag;
        if (it.v.lengthSq() < 0.03 && Math.abs(AX.y) < 0.06) {
          it.moving = false;
          this.live.delete(it);
        }
      }
      this.write(it);
    }
  }
}
const UPV = new THREE.Vector3(0, 1, 0),
  ONE = new THREE.Vector3(1, 1, 1),
  AX = new THREE.Vector3(),
  QT = new THREE.Quaternion(),
  MX = new THREE.Matrix4();
