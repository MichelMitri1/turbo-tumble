import * as THREE from 'three';
import { ground, PROPS, RAILS, railProfile, SEA, type Rope, type Solid } from '../sim/island';
import { trainAt, trainCars, type Car } from '../sim/train';
import type { Game } from '../sim/game';
import { kit } from './library';
import { U } from './surface';

/** Everything on the island that moves by itself: the train, ropeways, mills, smoke, flags, boats, birds and stock. */
export const M = new THREE.Matrix4();
const M2 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color(), F = new THREE.Frustum(), PV = new THREE.Matrix4(), BALL = new THREE.Sphere();
const WHITE = new THREE.Color(1, 1, 1), HAZE = 'vec3(0.46, 0.56, 0.64)';
/** The breeze, in metres a second. */
const WIND = [1.5, 0.55] as const;

/** Models placed afresh each frame: near ones in full, far ones simplified, the rest skipped. */
export class Movers {
  readonly group = new THREE.Group();
  private kinds = new Map<string, { a: THREE.InstancedMesh; b: THREE.InstancedMesh | null; to: number; end: number; r: number }>();
  private eye = new THREE.Vector3();
  private zoom = 1;
  constructor(private mat: THREE.Material) {}
  kind(name: string, cap: number, to: number, end: number, mat = this.mat): void {
    if (!cap) return;
    const g = kit.get(name)!, mk = (geo: THREE.BufferGeometry, shadow: boolean) => { const m = new THREE.InstancedMesh(geo, mat, cap); m.count = 0; m.castShadow = shadow; m.receiveShadow = true; m.frustumCulled = false; m.setColorAt(0, WHITE); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(m); return m; };
    this.kinds.set(name, { a: mk(g[0]!, true), b: g[1] ? mk(g[1], false) : null, to, end, r: g[0]!.boundingSphere!.radius + g[0]!.boundingSphere!.center.length() });
  }
  begin(cam: THREE.PerspectiveCamera): void { this.eye.copy(cam.position); this.zoom = 74 / cam.fov; F.setFromProjectionMatrix(PV.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); for (const k of this.kinds.values()) { k.a.count = 0; if (k.b) k.b.count = 0; } }
  /** The matrix is taken from M. */
  put(name: string, tint: THREE.Color = WHITE): void {
    const k = this.kinds.get(name)!, e = M.elements;
    BALL.center.set(e[12]!, e[13]!, e[14]!);
    const d = BALL.center.distanceTo(this.eye) / this.zoom;
    if (d > k.end) return;
    BALL.radius = k.r + (d < 60 ? 14 : 0);
    if (!F.intersectsSphere(BALL)) return;
    const m = d < k.to || !k.b ? k.a : k.b;
    if (m.count >= m.instanceMatrix.count) return;
    m.setMatrixAt(m.count, M);
    m.setColorAt(m.count++, tint);
  }
  at(name: string, x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0, scale = 1, tint?: THREE.Color): void { M.compose(P.set(x, y, z), Q.setFromEuler(E.set(pitch, yaw, roll)), S.setScalar(scale)); this.put(name, tint); }
  end(): void { for (const k of this.kinds.values()) for (const m of [k.a, k.b]) if (m) { m.visible = m.count > 0; if (!m.count) continue; m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, m.count * 16); m.instanceMatrix.needsUpdate = true; m.instanceColor!.clearUpdateRanges(); m.instanceColor!.addUpdateRange(0, m.count * 3); m.instanceColor!.needsUpdate = true; } }
}

/** Wires and cables: ribbons that turn to face you and never get thinner than a pixel; past that they fade instead. */
class Lines {
  readonly mesh: THREE.Mesh;
  private pos: number[] = []; private dir: number[] = []; private side: number[] = []; private idx: number[] = [];
  private spans = new Map<number, Array<[number, number]>>();
  private attr!: THREE.BufferAttribute;
  private mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { px: { value: 0.001 } },
    vertexShader: 'attribute vec3 aDir; attribute vec2 aSide; uniform float px; varying float a; varying float d; void main(){ vec3 v = position - cameraPosition; d = length(v); float w = aSide.y, m = d * px; a = min(1.0, w / m); vec3 n = normalize(cross(aDir, v)); vec4 p = vec4(position + n * aSide.x * max(w, m) * 0.5, 1.0); if (w <= 0.0) p = vec4(2.0, 2.0, 2.0, 0.0); gl_Position = w <= 0.0 ? p : projectionMatrix * viewMatrix * p; }',
    fragmentShader: `varying float a; varying float d; void main(){ gl_FragColor = vec4(mix(vec3(0.030, 0.026, 0.022), ${HAZE}, 1.0 - exp(-d * 0.0007)), a * smoothstep(1100.0, 300.0, d)); }` });
  constructor() { this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mat); this.mesh.renderOrder = 2; }
  /** A hanging line; it goes when any of `ids` goes. */
  add(ax: number, ay: number, az: number, bx: number, by: number, bz: number, sag: number, w: number, ids: number[], n = 6): void {
    const from = this.side.length / 2, at = (u: number) => [ax + (bx - ax) * u, ay + (by - ay) * u - sag * 4 * u * (1 - u), az + (bz - az) * u] as const;
    for (let k = 0; k <= n; k++) { const p = at(k / n), a = at(Math.max(0, k - 0.5) / n), b = at(Math.min(n, k + 0.5) / n); for (const s of [-1, 1]) { this.pos.push(...p); this.dir.push(b[0] - a[0], b[1] - a[1], b[2] - a[2]); this.side.push(s, w); } if (k < n) { const q = from + k * 2; this.idx.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); } }
    for (const id of ids) { const l = this.spans.get(id), r: [number, number] = [from, this.side.length / 2]; if (l) l.push(r); else this.spans.set(id, [r]); }
  }
  done(): void {
    const g = this.mesh.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('aDir', new THREE.Float32BufferAttribute(this.dir, 3)); g.setAttribute('aSide', (this.attr = new THREE.Float32BufferAttribute(this.side, 2))); g.setIndex(this.idx);
    this.mesh.frustumCulled = false; this.pos = this.dir = [];
  }
  cut(id: number): void { const l = this.spans.get(id); if (!l) return; for (const [a, b] of l) for (let i = a; i < b; i++) this.attr.setY(i, 0); this.attr.needsUpdate = true; this.spans.delete(id); }
  view(cam: THREE.PerspectiveCamera, height: number): void { this.mat.uniforms.px!.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / height * 1.25; }
}

/** Chimney smoke, worked out entirely on the graphics card. */
class Smoke {
  readonly mesh: THREE.Mesh;
  private at: THREE.InstancedBufferAttribute;
  private by = new Map<number, number[]>();
  constructor(from: Array<{ x: number; y: number; z: number; size: number; dark: number; id: number }>) {
    const N = 13, n = from.length * N, a = new Float32Array(n * 4), b = new Float32Array(n * 3), g = new THREE.InstancedBufferGeometry();
    from.forEach((f, i) => { const l = this.by.get(f.id) ?? []; for (let k = 0; k < N; k++) { const j = i * N + k; a.set([f.x, f.y, f.z, f.size], j * 4); b.set([k / N + ((i * 0.618) % 1), 7 + ((i * 0.37) % 1) * 3 + f.size * 1.7, f.dark], j * 3); l.push(j); } this.by.set(f.id, l); });
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aAt', (this.at = new THREE.InstancedBufferAttribute(a, 4))); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(b, 3)); g.instanceCount = n;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { time: U.time },
      vertexShader: `attribute vec4 aAt; attribute vec3 aSeed; uniform float time; varying vec2 q; varying vec4 c; varying float sd; void main(){ float u = fract(time / aSeed.y + aSeed.x), s = aAt.w; sd = aSeed.x * 7.0; q = position.xy; float age = u * aSeed.y;
 vec3 p = aAt.xyz + vec3(${WIND[0]}, 0.0, ${WIND[1]}) * age * (0.35 + 0.65 * u) + vec3(sin(age * 0.9 + sd) * 0.25 * u, age * (0.9 - 0.35 * u), cos(age * 0.7 + sd * 2.0) * 0.25 * u) * (0.7 + 0.5 * s);
 float r = s * (0.30 + 1.75 * pow(u, 0.8)), k = sd + age * 0.25; vec4 v = viewMatrix * vec4(p, 1.0); float d = -v.z, far = 1.0 - smoothstep(260.0 * s, 620.0 * s, d); v.xy += mat2(cos(k), sin(k), -sin(k), cos(k)) * position.xy * r * step(0.001, s * far);
 float al = smoothstep(0.0, 0.05, u) * pow(1.0 - u, 1.25) * 0.92 * far; vec3 col = mix(vec3(0.50, 0.49, 0.48), vec3(0.09, 0.08, 0.075), aSeed.z); c = vec4(mix(col, ${HAZE}, 1.0 - exp(-max(d, 0.0) * 0.0008)), al); gl_Position = projectionMatrix * v; }`,
      fragmentShader: 'varying vec2 q; varying vec4 c; varying float sd; float h(vec2 p){return fract(sin(dot(p,vec2(12.9,78.2)))*43758.5);} float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);} void main(){ float k = n(q * 2.1 + sd) * 0.65 + n(q * 5.0 - sd) * 0.35, a = c.a * smoothstep(1.0, 0.2, length(q) + k * 0.55 - 0.16); if (a < 0.004) discard; gl_FragColor = vec4(c.rgb * (0.78 + 0.45 * k) * a, a); }' }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }
  cut(id: number): void { const l = this.by.get(id); if (!l) return; for (const j of l) this.at.setW(j, 0); this.at.needsUpdate = true; this.by.delete(id); }
}

/** Little flags on a string, all in one mesh. */
function bunting(lines: Game['world']['island']['bunting']): THREE.Mesh | null {
  if (!lines.length) return null;
  const pos: number[] = [], col: number[] = [], tip: number[] = [], K = [0xd2553b, 0xf0e2c2, 0x2f7f86, 0xe8a53a];
  for (const [ax, ay, az, bx, by, bz] of lines) {
    const L = Math.hypot(bx - ax, bz - az), n = Math.max(4, Math.round(L / 0.42)), dx = (bx - ax) / L, dz = (bz - az) / L, y = (u: number) => ay + (by - ay) * u - L * 0.075 * 4 * u * (1 - u), v = (x: number, h: number, z: number, t: number, c: THREE.Color) => { pos.push(x, h, z); col.push(c.r, c.g, c.b); tip.push(t); };
    for (let k = 0; k < n; k++) {
      const u0 = k / n, u1 = (k + 1) / n, um = (u0 + u1) / 2, p = (u: number, o = 0) => [ax + dx * L * u + dx * o, az + dz * L * u + dz * o] as const, [mx, mz] = p(um), h = y(um), s = C.set(0x8a7a5c), c0 = p(u0), c1 = p(u1);
      for (const [q, d] of [[c0, 0], [c1, 0], [c1, 0.025], [c0, 0], [c1, 0.025], [c0, 0.025]] as const) v(q[0], y(q === c0 ? u0 : u1) - d, q[1], 0, s);
      const f = new THREE.Color(K[k % 4]!);
      v(mx - dx * 0.15, h - 0.01, mz - dz * 0.15, 0, f); v(mx + dx * 0.15, h - 0.01, mz + dz * 0.15, 0, f); v(mx, h - 0.40, mz, 1, f);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1));
  g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 });
  m.onBeforeCompile = (s) => { s.uniforms.uTime = U.time; s.vertexShader = s.vertexShader.replace('void main() {', 'attribute float aTip; uniform float uTime;\nvoid main() {').replace('#include <begin_vertex>', '#include <begin_vertex>\n { float w = uTime * 5.0 + position.x * 2.3 + position.z * 1.9; transformed += vec3(0.13 + 0.09 * sin(w), 0.03 * sin(w * 1.7), 0.06 + 0.08 * cos(w * 0.8)) * aTip; }'); };
  const o = new THREE.Mesh(g, m);
  o.castShadow = o.receiveShadow = true;
  return o;
}

/** Two rails to a line, cut into lengths the camera can skip. */
function rails(): THREE.Group {
  const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0x8d8379, metalness: 0.75, roughness: 0.34 });
  RAILS.forEach((line, li) => {
    const y = railProfile(li);
    for (let a = 0; a < line.length - 1; a += 40) {
      const pos: number[] = [], idx: number[] = [], b = Math.min(line.length - 1, a + 40);
      for (const s of [-0.74, 0.74]) for (let k = a; k <= b; k++) {
        const p = line[Math.max(0, k - 1)]!, q = line[Math.min(line.length - 1, k + 1)]!, l = Math.hypot(q[0]! - p[0]!, q[1]! - p[1]!) || 1, nx = -(q[1]! - p[1]!) / l, nz = (q[0]! - p[0]!) / l, x = line[k]![0]!, z = line[k]![1]!, at = pos.length / 3;
        for (const [o, h] of [[-0.045, 0.12], [-0.045, 0.31], [0.045, 0.31], [0.045, 0.12]] as const) pos.push(x + nx * (s + o), y[k]! + h, z + nz * (s + o));
        if (k < b) for (const [i, j] of [[0, 1], [1, 2], [2, 3]] as const) idx.push(at + i, at + i + 4, at + j, at + j, at + i + 4, at + j + 4);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
      const flat = geo.toNonIndexed(); flat.computeVertexNormals(); flat.computeBoundingSphere();
      m.side = THREE.DoubleSide;
      const o = new THREE.Mesh(flat, m); o.receiveShadow = true; g.add(o);
    }
  });
  return g;
}
/** Where sleepers lie: x, y, z, turn. */
export function sleepers(): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = [];
  RAILS.forEach((line, li) => {
    const y = railProfile(li);
    let left = 0;
    for (let k = 1; k < line.length; k++) {
      const [ax, az] = line[k - 1] as [number, number], [bx, bz] = line[k] as [number, number], l = Math.hypot(bx - ax, bz - az), rot = Math.atan2(bx - ax, bz - az);
      for (; left < l; left += 0.95) { const u = left / l; if (li && k < 9) continue; out.push([ax + (bx - ax) * u, y[k - 1]! + (y[k]! - y[k - 1]!) * u + 0.07, az + (bz - az) * u, rot]); }
      left -= l;
    }
  });
  return out;
}
/** Everything that smokes, and how high its mouth is. */
const FLUES: Record<string, number> = { chimney: 1.75, chim_tall: 2.55, chim_stone: 2.1, stovepipe: 1.85 };

interface Beast { k: 'sheep' | 'hen'; x: number; z: number; hx: number; hz: number; yaw: number; go: number; v: number; t: number; seed: number }
type Call = (what: 'gull' | 'sheep' | 'hen' | 'whistle' | 'puff' | 'creak', x: number, y: number, z: number) => void;
export class Life {
  readonly group = new THREE.Group();
  /** Told about anything worth hearing. */
  call: Call = () => undefined;
  /** Where the engine is, and how hard it is working (0..1). */
  readonly engine = { x: 0, y: -99, z: 0, work: 0 };
  private movers: Movers;
  private lines = new Lines();
  private smoke: Smoke;
  private beasts: Beast[] = [];
  private spin: Array<{ k: 'sails' | 'wheelring' | 'pumpfan'; id: number; x: number; y: number; z: number; turn: number; v: number }> = [];
  private ropes: Array<{ r: Rope; at: number[]; len: number; gap: number; live: boolean }> = [];
  private cars: Car[] = [];
  private roll = 0;
  private chuff = 0;
  private was = 0;
  private talk = 3;

  constructor(private game: Game, mat: THREE.Material, private puff: (x: number, y: number, z: number, dark: number, size: number) => void) {
    const isl = game.world.island, solids = [...game.world.solids.values()], chim = isl.decor.filter((d) => FLUES[d.k] !== undefined).map((d, i) => ({ x: d.x, y: d.y + FLUES[d.k]!, z: d.z, size: i % 3 ? 0.8 : 1.15, dark: i % 4 ? 0.1 : 0.35, id: d.on })), prop = (n: string) => solids.filter((s) => s.kind === 'prop' && PROPS[s.tint]![0] === n);
    const mid = (s: Solid) => [(s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2] as const, set = (l: Solid[], k: (typeof this.spin)[number]['k'], up: number, out: number, v: number) => { for (const s of l) { const [x, z] = mid(s), a = (s.inn * Math.PI) / 2; this.spin.push({ k, id: s.id, x: x + Math.sin(a) * out, y: s.y0 + 0.05 + up, z: z + Math.cos(a) * out, turn: a, v: v * (0.85 + ((s.id * 0.37) % 1) * 0.3) }); } };
    set(prop('mill'), 'sails', 8.7, 2.35, 0.62); set(prop('bigwheel'), 'wheelring', 10.4, 0, 0.11); set(prop('windpump'), 'pumpfan', 8.4, 0.52, 2.4);
    this.smoke = new Smoke([...chim, ...prop('stack').map((s) => ({ x: mid(s)[0], y: s.y1 + 0.3, z: mid(s)[1], size: 4.2, dark: 0.75, id: s.id })), ...prop('steamshovel').map((s) => ({ x: mid(s)[0] + 0.5, y: s.y0 + 4.3, z: mid(s)[1] - 1.7, size: 1.2, dark: 0.6, id: s.id }))]);
    for (const [a, b, ...p] of isl.wires) this.lines.add(...p, 0.55 + Math.hypot(p[3] - p[0], p[5] - p[2]) * 0.012, 0.028, [a, b]);
    for (const r of isl.ropes) {
      const at = [0]; let hung = 0;
      for (let i = 1; i < r.pts.length; i++) {
        const a = r.pts[i - 1]!, b = r.pts[i]!, L = Math.hypot(b[0] - a[0], b[2] - a[2]), nx = (b[2] - a[2]) / L, nz = -(b[0] - a[0]) / L;
        at.push(at[i - 1]! + L);
        for (const s of [-2, 2]) this.lines.add(a[0] + nx * s, a[1], a[2] + nz * s, b[0] + nx * s, b[1], b[2] + nz * s, 0.00062 * L * L, 0.06, r.pts.map((q) => q[3]), 12);
      }
      const len = at[at.length - 1]!, gap = r.kind === 'bucket' ? 27 : 46;
      hung += Math.ceil((len * 2) / gap);
      this.ropes.push({ r, at, len, gap: (len * 2) / hung, live: true });
    }
    for (const l of isl.life) { if (l.k === 'sheep' || l.k === 'hen') this.beasts.push({ k: l.k, x: l.x, z: l.z, hx: l.x, hz: l.z, yaw: l.v * 6.28, go: 0, v: 0, t: l.v * 6, seed: l.v }); if (l.k === 'balloon') { const g = ground(l.x, l.z); this.lines.add(l.x, g, l.z, l.x, g + 24 + l.v * 26, l.z, 0, 0.045, [], 1); } }
    this.lines.done();
    // A winged thing's wings beat: the further out from the body, the more it moves.
    const wings = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 });
    wings.onBeforeCompile = (s) => { s.uniforms.uTime = U.time; s.vertexShader = s.vertexShader.replace('void main() {', 'uniform float uTime;\nvoid main() {').replace('#include <begin_vertex>', '#include <begin_vertex>\n { float id = instanceColor.g * 40.0, rest = smoothstep(-0.2, 0.5, sin(uTime * 0.5 + id)); transformed.y += abs(position.x) * (0.18 + rest * 0.62 * sin(uTime * 7.5 + id * 3.0)); }'); };
    const m = (this.movers = new Movers(mat)), num = (k: string) => isl.life.filter((l) => l.k === k).length, hung = (k: string) => this.ropes.filter((o) => o.r.kind === k).reduce((t, o) => t + Math.ceil((o.len * 2) / o.gap), 0), of = (k: string) => this.spin.filter((s) => s.k === k).length;
    m.kind('sheep', num('sheep'), 34, 230); m.kind('hen', num('hen'), 22, 80); m.kind('gull', num('gull'), 400, 420, wings); m.kind('sailboat', num('boat'), 120, 1500); m.kind('buoy', num('buoy'), 80, 500); m.kind('balloon', num('balloon'), 150, 1600);
    m.kind('bucket', hung('bucket'), 60, 700); m.kind('gondola', hung('gondola'), 80, 800); m.kind('sails', of('sails'), 90, 1300); m.kind('wheelring', of('wheelring'), 95, 1500); m.kind('cabin', of('wheelring') * 12, 60, 900); m.kind('pumpfan', of('pumpfan'), 60, 500);
    m.kind('engine', 1, 90, 1000); m.kind('driver', 2, 60, 200); m.kind('coach', 1, 90, 1000); m.kind('wagon', 2, 90, 1000);
    this.group.add(m.group, this.lines.mesh, this.smoke.mesh, rails());
    const flags = bunting(isl.bunting);
    if (flags) this.group.add(flags);
  }
  gone(id: number): void { this.lines.cut(id); this.smoke.cut(id); for (const o of this.ropes) if (o.live && o.r.pts.some((p) => p[3] === id)) o.live = false; }

  update(dt: number, cam: THREE.PerspectiveCamera, time: number, height: number): void {
    const m = this.movers, g = this.game, eye = cam.position;
    m.begin(cam);
    this.lines.view(cam, height);
    for (const s of this.spin) {
      if (!g.world.solids.has(s.id) || Math.abs(s.x - eye.x) > 1500 || Math.abs(s.z - eye.z) > 1500) continue;
      const a = time * s.v + s.id;
      M.compose(P.set(s.x, s.y, s.z), Q.setFromAxisAngle(S.set(0, 1, 0), s.turn), S.set(1, 1, 1)).multiply(M2.makeRotationZ(a));
      m.put(s.k);
      if (s.k === 'wheelring') for (let i = 0; i < 12; i++) { const b = a + (i * Math.PI) / 6, x = Math.cos(b) * 8.6; m.at('cabin', s.x + Math.cos(s.turn) * x, s.y + Math.sin(b) * 8.6, s.z - Math.sin(s.turn) * x, s.turn, 0, Math.sin(time * 1.3 + i) * 0.05, 1, TENTS[i % 3]); }
    }
    this.ride(m, time);
    this.train(m, dt, time);
    for (const l of g.world.island.life) {
      if (l.k === 'boat') { const R = 16 + l.v * 16, w = (l.v > 0.5 ? 1 : -1) * 1.5 / R, a = time * w + l.v * 20, y = SEA - 0.2 + Math.sin(time * 0.9 + l.v * 9) * 0.12; m.at('sailboat', l.x + Math.cos(a) * R, y, l.z + Math.sin(a) * R, -a + (w > 0 ? 0 : Math.PI), Math.sin(time * 0.8 + l.v * 30) * 0.03, 0.09 + Math.sin(time * 0.7 + l.v * 12) * 0.05, 1.15); }
      else if (l.k === 'buoy') m.at('buoy', l.x, SEA + Math.sin(time * 1.1 + l.v * 9) * 0.16, l.z, l.v * 6, Math.sin(time * 0.9 + l.v * 7) * 0.13, Math.cos(time * 0.8 + l.v * 5) * 0.13);
      else if (l.k === 'balloon') { const y = ground(l.x, l.z) + 24 + l.v * 26; m.at('balloon', l.x + Math.sin(time * 0.21 + l.v * 9) * 0.5, y - 0.1 + Math.sin(time * 0.33 + l.v * 5) * 0.35, l.z + Math.cos(time * 0.17 + l.v * 9) * 0.5, l.v * 6 + Math.sin(time * 0.05) * 0.4, Math.sin(time * 0.3 + l.v * 4) * 0.03, Math.cos(time * 0.26 + l.v * 8) * 0.03, 1, SILKS[Math.floor(l.v * 97) % 5]); }
      else if (l.k === 'gull') { const R = 12 + l.v * 26, w = (l.v * 10) % 1 > 0.5 ? 0.33 : -0.29, a = time * w + l.v * 50, y = Math.max(ground(l.x, l.z), 0) + 15 + ((l.v * 7) % 1) * 16 + Math.sin(time * 0.4 + l.v * 20) * 2.2; m.at('gull', l.x + Math.cos(a) * R, y, l.z + Math.sin(a) * R, -a + (w > 0 ? Math.PI : 0) + Math.PI, 0, w > 0 ? 0.42 : -0.42, 1.5, C.setRGB(1, 0.86 + l.v * 0.14, 1)); }
    }
    this.stock(m, dt, eye);
    m.end();
    if ((this.talk -= dt) < 0) this.speak(eye);
  }
  /** Buckets and gondolas go up one side and down the other. */
  private ride(m: Movers, time: number): void {
    for (const { r, at, len, gap, live } of this.ropes) {
      if (!live) continue;
      for (let i = 0; i * gap < len * 2 - 0.1; i++) {
        const raw = (time * (r.kind === 'bucket' ? 2.4 : 3) + i * gap) % (len * 2), back = raw > len, d = back ? len * 2 - raw : raw;
        let k = 1; while (k < at.length - 1 && at[k]! < d) k++;
        const a = r.pts[k - 1]!, b = r.pts[k]!, L = at[k]! - at[k - 1]!, u = (d - at[k - 1]!) / L, nx = (b[2] - a[2]) / L, nz = -(b[0] - a[0]) / L, s = back ? -2 : 2, turn = Math.atan2(b[0] - a[0], b[2] - a[2]);
        m.at(r.kind, a[0] + (b[0] - a[0]) * u + nx * s, a[1] + (b[1] - a[1]) * u - 0.00062 * L * L * 4 * u * (1 - u) - 0.1, a[2] + (b[2] - a[2]) * u + nz * s, turn, Math.sin(time * 1.1 + i * 2) * 0.05, Math.cos(time * 0.8 + i) * 0.03);
      }
    }
  }
  private train(m: Movers, dt: number, time: number): void {
    const now = trainAt(time), l = trainCars(time, this.cars), e = l[0]!, v = Math.abs(now.v);
    this.roll += now.v * dt / 0.72;
    for (const c of l) {
      const jog = v * 0.0012;
      m.at(c.k, c.x, c.y + Math.sin(time * 11 + c.half) * jog, c.z, c.yaw, c.pitch, Math.sin(time * 7 + c.half * 3) * jog);
      if (c.k === 'engine') for (const z of [-0.1, -1.75]) { M2.compose(P.set(0, 0.72, z), Q.setFromAxisAngle(S.set(1, 0, 0), this.roll), S.set(1, 1, 1)); M.compose(P.set(c.x, c.y, c.z), Q.setFromEuler(E.set(c.pitch, c.yaw, 0)), S.set(1, 1, 1)).multiply(M2); m.put('driver'); }
    }
    const sin = Math.sin(e.yaw), cos = Math.cos(e.yaw);
    Object.assign(this.engine, { x: e.x, y: e.y, z: e.z, work: v / 10.5 });
    // Four beats to a turn of the wheels.
    this.chuff += (v * dt) / 1.13 + (v < 0.2 ? dt * 0.7 : 0);
    if (this.chuff > 1) { this.chuff = 0; const x = e.x + sin * 2.9, z = e.z + cos * 2.9; this.puff(x, e.y + 3.7, z, v > 0.2 ? 0.45 : 0.15, v > 0.2 ? 1 : 0.5); if (v > 0.2) this.call('puff', x, e.y, z); }
    if (this.was <= 0 && now.since > 0) this.call('whistle', e.x, e.y, e.z);
    this.was = now.since;
  }
  /** Sheep and hens graze and potter about, and scatter from anyone who comes close. */
  private stock(m: Movers, dt: number, eye: THREE.Vector3): void {
    const folk = this.game.players.filter((p) => p.mode === 'ground' && Math.abs(p.x - eye.x) < 130 && Math.abs(p.z - eye.z) < 130);
    for (const b of this.beasts) {
      const dx = b.x - eye.x, dz = b.z - eye.z, far = dx * dx + dz * dz;
      if (far > (b.k === 'hen' ? 80 * 80 : 230 * 230)) continue;
      const hen = b.k === 'hen';
      if (far < 120 * 120) {
        let fright = 0;
        for (const p of folk) { const ax = b.x - p.x, az = b.z - p.z, d = Math.hypot(ax, az); if (d < (hen ? 3.4 : 6.5)) { fright = 1; b.go = Math.atan2(ax, az) + (b.seed - 0.5); b.t = 0.7 + b.seed; } }
        if ((b.t -= dt) < 0) { const stroll = b.seed * 97 + performance.now() * 0.001; b.t = 2 + ((stroll * 0.618) % 1) * 5; b.v = (stroll * 0.37) % 1 < 0.45 ? (hen ? 0.7 : 0.5) : 0; b.go = Math.hypot(b.x - b.hx, b.z - b.hz) > (hen ? 5 : 12) ? Math.atan2(b.hx - b.x, b.hz - b.z) : ((stroll * 2.7) % 1) * 6.283; }
        if (fright) b.v = hen ? 3.4 : 5;
        if (b.v) {
          const turn = Math.atan2(Math.sin(b.go - b.yaw), Math.cos(b.go - b.yaw));
          b.yaw += Math.max(-1, Math.min(1, turn * 4)) * dt * (b.v > 1 ? 7 : 2.4);
          const nx = b.x + Math.sin(b.yaw) * b.v * dt, nz = b.z + Math.cos(b.yaw) * b.v * dt, y = ground(nx, nz);
          if (y < 1.2 || this.game.world.blocker(nx, nz, y, hen ? 0.4 : 0.9)) { b.go += 2.2; b.v = Math.min(b.v, 1.5); } else { b.x = nx; b.z = nz; }
        }
      }
      const y = ground(b.x, b.z), t = performance.now() * 0.001 + b.seed * 50, gait = Math.min(1, b.v / 1.2), graze = b.v ? 0 : Math.max(0, Math.sin(t * 0.5)) * (hen ? Math.max(0, Math.sin(t * 6)) * 0.7 : 0.16);
      m.at(b.k, b.x, y + Math.abs(Math.sin(t * (b.v > 2 ? 13 : 7))) * 0.07 * gait * (b.v > 2 ? 1.8 : 1), b.z, b.yaw, graze + Math.sin(t * (b.v > 2 ? 13 : 7)) * 0.09 * gait, Math.sin(t * 6) * 0.04 * gait, 0.9 + b.seed * 0.2, hen ? HENS[Math.floor(b.seed * 50) % 3] : FLEECE[Math.floor(b.seed * 50) % 9 ? 0 : 1]);
    }
  }
  private speak(eye: THREE.Vector3): void {
    this.talk = 2.5 + Math.random() * 5;
    const near: Array<[Parameters<Call>[0], number, number, number]> = [];
    for (const l of this.game.world.island.life) if (l.k === 'gull' && Math.hypot(l.x - eye.x, l.z - eye.z) < 90) near.push(['gull', l.x, 20, l.z]);
    for (const b of this.beasts) if (Math.hypot(b.x - eye.x, b.z - eye.z) < (b.k === 'hen' ? 16 : 45)) near.push([b.k, b.x, eye.y, b.z]);
    const c = near[Math.floor(Math.random() * near.length)];
    if (c) this.call(...c);
  }
}
const col = (l: number[]) => l.map((c) => new THREE.Color(c));
const TENTS = col([0xffffff, 0x7fc4c4, 0xffd58a]), HENS = col([0xf2e6d0, 0xb4633a, 0x5a4a42]), FLEECE = col([0xffffff, 0x6b5a50]), SILKS = col([0xd8593c, 0x3a8f96, 0xe8a53a, 0xc9a0b8, 0x9ab85c]);
