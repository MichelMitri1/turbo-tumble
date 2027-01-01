/**
 * Draws a built map: terrain in LOD chunks (built lazily as you approach), road ribbons with
 * worn lanes, markings, kerbs and shoulders that fade into the ground, bridge decks, water, and
 * the structures and plants from their own modules. `update` takes every camera on screen.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildCircuit, CIRCUITS, gridSlot, type Circuit } from '../race/circuits';
import type { QualityPreset } from '../settings';
import { Surf } from '../sim/heightfield';
import type { Yard } from '../world/kit';
import { shoulderOf, TREES, type BuiltMap, type BuiltRoad } from '../world/mapgen';
import { Recorder, WHITE as PLAIN } from './batch';
import { Flora } from './flora';
import { asphaltMaterial, dirtRoadMaterial, kerbMaterial, padMaterial, paintMaterial, shoulderMaterial, SOFT_YARD, terrainMaterial, tex, waterMaterial, yardMaterial } from './ground';
import { ParkedCars } from './parked';
import { ground as lettering } from './signs';
import { Knockables, Structures } from './structures';
import { surfaces, uSnow } from './surfaces';

const CHUNK = 128;
const LODS = [
  { step: 1, dist: 170 },
  { step: 2, dist: 420 },
  { step: 4, dist: 1000 },
  { step: 8, dist: 1e9 },
];
const WHITE = [0.66, 0.66, 0.63],
  YELLOW = [0.62, 0.36, 0.035];

interface Chunk {
  ix: number;
  iz: number;
  cx: number;
  cz: number;
  mesh: THREE.Mesh;
  geos: (THREE.BufferGeometry | null)[];
  level: number;
}


export class WorldView {
  readonly group = new THREE.Group();
  readonly knock: Knockables;
  private readonly chunks: Chunk[] = [];
  private readonly flora: Flora;
  private readonly structures: Structures;
  readonly parked: ParkedCars;
  private readonly time = { value: 0 };
  private readonly map: BuiltMap;
  private lod = 1;
  /** Per road and sample: inside another road at the same level. */
  private readonly crossing: Uint8Array[];
  /** How much stands over each heightfield vertex: trees shade the ground and litter it. */
  private readonly wood: Uint8Array;

  constructor(scene: THREE.Scene, map: BuiltMap, renderer: THREE.WebGLRenderer) {
    this.map = map;
    scene.add(this.group);
    uSnow.value = map.def.biome === 'winter' ? 1 : 0;
    const mat = terrainMaterial(map);
    const hf = map.hf;
    this.wood = canopy(map);
    const nC = Math.ceil(hf.size / CHUNK);
    for (let iz = 0; iz < nC; iz++)
      for (let ix = 0; ix < nC; ix++) {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
        this.chunks.push({ ix, iz, cx: hf.x0 + (ix + 0.5) * CHUNK, cz: hf.z0 + (iz + 0.5) * CHUNK, mesh, geos: [null, null, null, null], level: -1 });
      }
    this.crossing = map.roads.map((r, ri) => {
      const out = new Uint8Array(r.n);
      map.roads.forEach((o, oi) => {
        if (oi === ri || o.def.kind === 'rail' || (o.def.kind === 'dirt' && r.def.kind !== 'dirt')) return;
        for (let i = 0; i < r.n; i++)
          for (let j = 0; j < o.n; j += 1) {
            const dx = o.x[j]! - r.x[i]!,
              dz = o.z[j]! - r.z[i]!;
            if (dx * dx + dz * dz < (o.halfW + 1.2) ** 2 && Math.abs(o.y[j]! - r.y[i]!) < 2) {
              out[i] = 1;
              break;
            }
          }
      });
      return out;
    });
    this.pads();
    this.roads();
    this.structures = new Structures(map);
    this.knock = new Knockables(map, this.structures.props);
    this.structures.props.build();
    this.flora = new Flora(map, renderer);
    this.parked = new ParkedCars(map);
    this.group.add(this.structures.group, this.flora.group, this.parked.group);
    this.yards();
    this.paint();
    this.outside(mat);
    if (hf.water > -1e8) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(hf.size * 8, hf.size * 8, 8, 8).rotateX(-Math.PI / 2), waterMaterial(this.time, map));
      w.position.y = hf.water;
      w.receiveShadow = true;
      this.group.add(w);
    }
  }

  setQuality(q: QualityPreset): void {
    this.lod = Math.max(0.6, Math.min(1.5, q.lod));
    this.flora.quality(q);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.flora.dispose();
    this.structures.dispose();
    this.parked.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    for (const c of this.chunks) for (const g of c.geos) g?.dispose();
  }

  /** What is only there while the shadows of the whole map are drawn: rough trees, terrain that casts. */
  bake(on: boolean): void {
    this.flora.bake(on);
    for (const c of this.chunks) c.mesh.castShadow = on;
    if (on) this.structures.props.all();
  }

  /** Pick terrain LODs around the cameras; builds at most a couple of new chunk meshes a frame. */
  update(cams: THREE.Vector3[], dt: number, force = false): void {
    this.time.value += dt;
    const near = (x: number, z: number) => {
      let d = 1e9;
      for (const c of cams) d = Math.min(d, Math.hypot(x - c.x, z - c.z));
      return d;
    };
    let built = 0;
    const order = this.chunks.map((c) => ({ c, d: near(c.cx, c.cz) })).sort((a, b) => a.d - b.d);
    for (const { c, d } of order) {
      let lvl = LODS.findIndex((l) => d - CHUNK * 0.71 < l.dist * this.lod);
      if (lvl < 0) lvl = LODS.length - 1;
      if (!c.geos[lvl]) {
        if (!force && built >= 2 && c.level >= 0) continue;
        c.geos[lvl] = this.chunkGeometry(c, LODS[lvl]!.step);
        built++;
      }
      if (c.level !== lvl) {
        c.level = lvl;
        c.mesh.geometry = c.geos[lvl]!;
      }
      // Drop detailed geometry far away.
      if (lvl > 1 && c.geos[0]) {
        c.geos[0].dispose();
        c.geos[0] = null;
      }
    }
    this.flora.update(cams, dt);
    this.structures.update(cams, dt, this.lod);
    this.parked.update(cams, this.lod);
    this.knock.update(dt);
  }

  private chunkGeometry(c: Chunk, step: number): THREE.BufferGeometry {
    const hf = this.map.hf;
    const cellsPer = CHUNK / hf.cell;
    const n = cellsPer / step;
    const i0 = c.ix * cellsPer;
    const j0 = c.iz * cellsPer;
    const W = hf.n + 1;
    const verts = (n + 1) * (n + 1);
    const skirt = 4 * (n + 1);
    const pos = new Float32Array((verts + skirt) * 3);
    const nor = new Float32Array((verts + skirt) * 3);
    const spl = new Float32Array((verts + skirt) * 4);
    const wood = new Uint8Array(verts + skirt);
    const vidx = (a: number, b: number) => b * (n + 1) + a;
    const get = (ix: number, iz: number) => hf.h[Math.min(hf.n, Math.max(0, iz)) * W + Math.min(hf.n, Math.max(0, ix))]!;
    for (let b = 0; b <= n; b++)
      for (let a = 0; a <= n; a++) {
        const ix = Math.min(hf.n, i0 + a * step);
        const iz = Math.min(hf.n, j0 + b * step);
        const v = vidx(a, b);
        pos[v * 3] = hf.vx(ix);
        // Coarse levels cut corners: keep them below the road ribbons.
        pos[v * 3 + 1] = get(ix, iz) - (step > 1 && (this.map.roadDist[iz * W + ix]! < 16 || this.map.taken[iz * W + ix]) ? 0.12 * step : 0);
        pos[v * 3 + 2] = hf.vz(iz);
        const dx = (get(ix + 1, iz) - get(ix - 1, iz)) / (2 * hf.cell);
        const dz = (get(ix, iz + 1) - get(ix, iz - 1)) / (2 * hf.cell);
        const l = Math.hypot(dx, 1, dz);
        nor[v * 3] = -dx / l;
        nor[v * 3 + 1] = 1 / l;
        nor[v * 3 + 2] = -dz / l;
        splat(hf, ix, iz, spl, v * 4);
        wood[v] = this.wood[iz * W + ix]!;
      }
    const idx: number[] = [];
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++) {
        const p = vidx(a, b),
          q = vidx(a + 1, b),
          r = vidx(a, b + 1),
          s = vidx(a + 1, b + 1);
        idx.push(p, r, q, q, r, s);
      }
    // Skirts down from the four edges.
    let sv = verts;
    const edge = (list: number[], flip: boolean) => {
      const start = sv;
      for (const v of list) {
        pos[sv * 3] = pos[v * 3]!;
        pos[sv * 3 + 1] = pos[v * 3 + 1]! - 4;
        pos[sv * 3 + 2] = pos[v * 3 + 2]!;
        nor.set([nor[v * 3]!, nor[v * 3 + 1]!, nor[v * 3 + 2]!], sv * 3);
        spl.set([spl[v * 4]!, spl[v * 4 + 1]!, spl[v * 4 + 2]!, spl[v * 4 + 3]!], sv * 4);
        wood[sv] = wood[v]!;
        sv++;
      }
      for (let k = 0; k + 1 < list.length; k++) {
        const a = list[k]!,
          b = list[k + 1]!,
          c2 = start + k,
          d = start + k + 1;
        if (flip) idx.push(a, c2, b, b, c2, d);
        else idx.push(a, b, c2, b, d, c2);
      }
    };
    const rng = (f: (k: number) => number) => Array.from({ length: n + 1 }, (_, k) => f(k));
    edge(rng((k) => vidx(k, 0)), false);
    edge(rng((k) => vidx(k, n)), true);
    edge(rng((k) => vidx(0, k)), true);
    edge(rng((k) => vidx(n, k)), false);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('splat', new THREE.BufferAttribute(spl, 4));
    g.setAttribute('wood', new THREE.BufferAttribute(wood, 1, true));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }

  /** The country beyond the edge of the map, coarse, so that the horizon is land and not a drop. */
  private outside(mat: THREE.Material): void {
    const { hf, def } = this.map;
    const step = hf.size / Math.round(hf.size / 56),
      inner = Math.round(hf.size / step),
      out = Math.ceil(2300 / step),
      n = inner + out * 2;
    const at = (k: number) => hf.x0 + (k - out) * step;
    const pos: number[] = [],
      nor: number[] = [],
      spl: number[] = [];
    const id = new Int32Array((n + 1) * (n + 1)).fill(-1);
    const idx: number[] = [];
    const vert = (i: number, j: number) => {
      const k = j * (n + 1) + i;
      if (id[k]! >= 0) return id[k]!;
      const x = at(i),
        z = at(j);
      const edge = i >= out && i <= out + inner && j >= out && j <= out + inner;
      const h = edge ? hf.height(Math.max(hf.x0 + 0.01, Math.min(-hf.x0 - 0.01, x)), Math.max(hf.z0 + 0.01, Math.min(-hf.z0 - 0.01, z))) - 0.4 : def.height(x, z);
      const e = step * 0.5;
      const dx = (def.height(x + e, z) - def.height(x - e, z)) / step,
        dz = (def.height(x, z + e) - def.height(x, z - e)) / step;
      const l = Math.hypot(dx, 1, dz);
      pos.push(x, h, z);
      nor.push(-dx / l, 1 / l, -dz / l);
      const sf = def.ground(x, z, h, Math.hypot(dx, dz));
      spl.push(sf === Surf.Grass ? 1 : 0, sf === Surf.Dirt || sf === Surf.Mud ? 1 : 0, sf === Surf.Rock || sf === Surf.Gravel ? 1 : 0, sf === Surf.Sand || sf === Surf.Snow ? 1 : 0);
      return (id[k] = pos.length / 3 - 1);
    };
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        if (i >= out && i < out + inner && j >= out && j < out + inner) continue;
        const a = vert(i, j),
          b = vert(i + 1, j),
          c = vert(i, j + 1),
          d = vert(i + 1, j + 1);
        idx.push(a, c, b, b, c, d);
      }
    // A curtain of earth under the map's own edge, so no sky or sea shows where the two meshes differ.
    const E = -hf.x0 - 0.01,
      m = Math.round(hf.size / 8);
    for (let s = 0; s < 4; s++) {
      for (let k = 0; k <= m; k++) {
        const t = -E + (2 * E * k) / m;
        const p = (u: number): [number, number] => (s === 0 ? [u, -E] : s === 1 ? [u, E] : s === 2 ? [-E, u] : [E, u]);
        const [x, z] = p(t);
        const h = hf.height(x, z);
        // Up to the straight edge of the coarse land where that spans a dip.
        const f = (t + E) / step,
          u0 = Math.min(inner - 1, Math.floor(f));
        const g0 = hf.height(...p(-E + u0 * step)),
          g1 = hf.height(...p(Math.min(E, -E + (u0 + 1) * step)));
        const lid = g0 + (g1 - g0) * (f - u0) - 0.3;
        const sf = def.ground(x, z, h, 0.3);
        for (const y of [Math.max(h - 0.05, lid), h - 60]) {
          pos.push(x, y, z);
          nor.push(0, 1, 0);
          spl.push(sf === Surf.Grass ? 1 : 0, sf === Surf.Dirt || sf === Surf.Mud ? 1 : 0, sf === Surf.Rock || sf === Surf.Gravel || sf === Surf.Concrete ? 1 : 0, sf === Surf.Sand || sf === Surf.Snow ? 1 : 0);
        }
        if (!k) continue;
        const a = pos.length / 3 - 4;
        idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3, a, a + 2, a + 1, a + 2, a + 3, a + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('splat', new THREE.Float32BufferAttribute(spl, 4));
    const woods = def.trees.wood ? 90 : 0;
    g.setAttribute('wood', new THREE.BufferAttribute(new Uint8Array(pos.length / 3).fill(woods), 1, true));
    g.setIndex(idx);
    this.group.add(new THREE.Mesh(g, mat));
  }

  /** Surfaced ground around buildings, laid over the terrain. */
  private yards(): void {
    // Beds laid on paving go on top of it: kept apart from the ground-level ones.
    const kinds = new Map<string, THREE.BufferGeometry[]>();
    const { hf } = this.map;
    for (const y of this.map.yards) {
      const cs = Math.cos(y.yaw),
        sn = Math.sin(y.yaw);
      const p = (lx: number, lz: number): [number, number] => [y.x + lx * cs + lz * sn, y.z - lx * sn + lz * cs];
      // Level ones need few triangles.
      let lo = 1e9,
        hi = -1e9;
      for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) {
        const h = hf.height(...p((a / 8) * y.w, (b / 8) * y.d));
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      const level = hi - lo < 0.02;
      const cell = level ? 1e9 : 1.9;
      const xs = cuts(y.w, cell),
        zs = cuts(y.d, cell);
      const pos: number[] = [],
        yard: number[] = [],
        idx: number[] = [];
      zs.forEach((b, j) =>
        xs.forEach((a, i) => {
          const [x, z] = p(a, b);
          pos.push(x, hf.height(x, z) + y.lift + (level ? 0 : 0.014), z);
          yard.push(a, b, Math.min(y.w / 2 - Math.abs(a), y.d / 2 - Math.abs(b)));
          if (i && j) {
            const k = j * xs.length + i;
            idx.push(k - xs.length - 1, k - 1, k - xs.length, k - xs.length, k - 1, k);
          }
        }),
      );
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('yard', new THREE.Float32BufferAttribute(yard, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const key = y.kind + (SOFT_YARD.has(y.kind) && y.lift > 0.035 ? '+' : '');
      const l = kinds.get(key);
      if (l) l.push(g);
      else kinds.set(key, [g]);
    }
    for (const [key, l] of kinds) {
      const k = key.replace('+', '') as Yard['kind'];
      const m = new THREE.Mesh(mergeGeometries(l)!, yardMaterial(k, this.map.def.biome, key.endsWith('+') && k !== 'ice'));
      for (const g of l) g.dispose();
      m.receiveShadow = true;
      m.renderOrder = key.endsWith('+') ? 0 : SOFT_YARD.has(k) ? -12 : -1;
      this.group.add(m);
    }
  }

  /** Painted lines, areas and letters, and the wires overhead. */
  private paint(): void {
    const { hf, marks, letters, wires } = this.map;
    const COL: Record<string, number[]> = { white: WHITE, yellow: YELLOW, blue: [0.05, 0.16, 0.42], red: [0.42, 0.035, 0.025], green: [0.03, 0.2, 0.08], black: [0.03, 0.03, 0.032], orange: [0.72, 0.17, 0.02] };
    const list: Parameters<WorldView['quads']>[0] = [];
    const at = (x: number, z: number, up: number) => new THREE.Vector3(x, hf.height(x, z) + up, z);
    const areas: THREE.BufferGeometry[] = [];
    for (const m of marks) {
      const col = COL[m.col]!;
      if (m.fill) {
        const pts = m.pts.map(([x, z]) => new THREE.Vector2(x, z));
        const pos: number[] = [],
          c: number[] = [];
        for (const f of THREE.ShapeUtils.triangulateShape(pts, [])) {
          const [a, b, d] = f.map((k) => pts[k]!) as [THREE.Vector2, THREE.Vector2, THREE.Vector2];
          const flip = (b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x) > 0;
          for (const q of flip ? [a, d, b] : [a, b, d]) {
            const w = at(q.x, q.y, 0.034);
            pos.push(w.x, w.y, w.z);
            c.push(...col);
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
        g.computeVertexNormals();
        areas.push(g);
        continue;
      }
      let s = 0;
      const n = m.pts.length;
      for (let i = 0; i + 1 < n + (m.closed ? 1 : 0); i++) {
        const [ax, az] = m.pts[i]!,
          [bx, bz] = m.pts[(i + 1) % n]!;
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.01) continue;
        const dx = (bx - ax) / len,
          dz = (bz - az) / len,
          h = m.w / 2;
        for (let u = 0; u < len - 1e-3; ) {
          let e = Math.min(len, u + 3);
          if (m.dash) {
            const [on, off] = m.dash,
              ph = (s + u) % (on + off);
            if (ph >= on - 1e-3) {
              u += on + off - ph;
              continue;
            }
            e = Math.min(e, u + on - ph);
          }
          const q = (k: number, l: number) => at(ax + dx * k - dz * l, az + dz * k + dx * l, 0.036);
          list.push([q(u, -h), q(u, h), q(e, -h), q(e, h), col]);
          u = e;
        }
        s += len;
      }
    }
    const all = [...areas, this.quads(list)].filter((g) => g.attributes.position!.count);
    if (all.length) {
      const m = new THREE.Mesh(mergeGeometries(all)!, paintMaterial());
      m.receiveShadow = true;
      this.group.add(m);
    }
    if (letters.length) {
      const R = new Recorder();
      for (const l of letters) {
        const uv = lettering(l.text, l.col);
        const w = l.h * 0.9 * ((uv[2]! - uv[0]!) / (uv[3]! - uv[1]!)) * (4096 / 3072);
        const c = Math.cos(l.yaw),
          s = Math.sin(l.yaw);
        const q = (a: number, b: number) => {
          const p = at(l.x + a * c + b * s, l.z - a * s + b * c, 0.045);
          return [p.x, p.y, p.z];
        };
        R.quad('decal', null, q(-w / 2, l.h / 2), q(w / 2, l.h / 2), q(-w / 2, -l.h / 2), q(w / 2, -l.h / 2), PLAIN, uv);
      }
      const m = new THREE.Mesh(R.geometry('decal', false), surfaces().decal);
      m.receiveShadow = true;
      this.group.add(m);
    }
    if (wires.length) {
      const pos: number[] = [];
      for (const w of wires.filter((q) => !q.thick))
        for (let k = 0; k < 8; k++)
          for (const t of [k / 8, (k + 1) / 8]) pos.push(w.a[0] + (w.b[0] - w.a[0]) * t, w.a[1] + (w.b[1] - w.a[1]) * t - w.sag * 4 * t * (1 - t), w.a[2] + (w.b[2] - w.a[2]) * t);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      this.group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#15171a', transparent: true, opacity: 0.7 })));
    }
  }

  private pads(): void {
    for (const [x0, z0, x1, z1, surf, h] of this.map.def.pads ?? []) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), padMaterial(surf === Surf.Concrete ? 'concrete' : surf === Surf.Asphalt ? 'asphalt' : 'dirt'));
      m.position.set((x0 + x1) / 2, h + 0.012, (z0 + z1) / 2);
      m.receiveShadow = true;
      this.group.add(m);
    }
  }

  // ------------------------------------------------------------------ roads
  private roads(): void {
    const biome = this.map.def.biome;
    const asphalt = asphaltMaterial(),
      dirt = dirtRoadMaterial(biome),
      shoulder = shoulderMaterial(biome),
      paint = paintMaterial(),
      kerb = kerbMaterial();
    const concrete = new THREE.MeshStandardMaterial({ map: tex('concrete'), normalMap: tex('concrete_n', false), color: '#c9c6c0', roughness: 0.92 });
    const solid: THREE.BufferGeometry[] = [];
    const paints: THREE.BufferGeometry[] = [];
    const add = (g: THREE.BufferGeometry, m: THREE.Material, order: number) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.receiveShadow = true;
      mesh.renderOrder = order;
      this.group.add(mesh);
    };
    this.map.roads.forEach((r, ri) => {
      const loose = r.def.kind === 'dirt';
      const sh = shoulderOf(r.def);
      if (r.def.kind === 'rail') {
        // Ballast; sleepers and rails are in structures.ts.
        add(this.ribbon(r, [-3.6, -2.5, -1.9, 0, 1.9, 2.5, 3.6], [0, 0.7, 1, 1, 1, 0.7, 0], 0.03, null, true), shoulder, -10);
        return;
      }
      const def = CIRCUITS.find((c) => c.map === this.map.def.id && c.road === ri);
      const circ = def ? buildCircuit(this.map, def) : null;
      // Racing line per road sample (the circuit starts elsewhere on the same road).
      const shift = circ ? Math.floor((r.def.start ?? 0) * r.n) : 0;
      const line = circ ? Float32Array.from({ length: r.n }, (_, i) => circ.line[(i - shift + r.n) % r.n]!) : null;
      const hw = r.halfW;
      const lift = 0.02 + ri * 0.0025;
      if (loose) {
        // One ribbon whose edge breaks up into the ground.
        add(this.ribbon(r, [-hw - sh - 0.8, -hw - sh * 0.4, -hw + 0.3, 0, hw - 0.3, hw + sh * 0.4, hw + sh + 0.8], [0, 0.55, 1, 1, 1, 0.55, 0], lift, line), dirt, -9);
      } else {
        add(this.ribbon(r, [-hw, -hw * 0.5, 0, hw * 0.5, hw], [1, 1, 1, 1, 1], lift, line), asphalt, 0);
        const paved = r.def.rails === 'all';
        if (paved) for (const s of [-1, 1]) add(this.ribbon(r, s > 0 ? [hw, hw + sh] : [-hw - sh, -hw], [1, 1], lift, null), asphalt, 0);
        else for (const s of [1, -1]) {
          const c = [hw - 0.05, hw + sh * 0.6, hw + sh + 0.9];
          add(this.ribbon(r, s > 0 ? c : c.map((x) => -x).reverse(), s > 0 ? [1, 0.75, 0] : [0, 0.75, 1], lift - 0.006, null, true), shoulder, -8);
        }
        paints.push(this.markings(r, ri, lift));
      }
      if (circ) {
        paints.push(...this.startLine(circ, loose));
      }
      // Bridge decks and pillars.
      let i = 0;
      while (i < r.n) {
        if (!r.bridge[i]) {
          i++;
          continue;
        }
        let j = i;
        while (j < r.n && r.bridge[j]) j++;
        solid.push(this.deck(r, Math.max(0, i - 1), Math.min(r.n - 1, j), sh));
        i = j;
      }
    });
    for (const p of this.map.piers) solid.push(strip(new THREE.CylinderGeometry(p.r - 0.1, p.r + 0.05, p.top - p.foot, 14).translate(p.x, (p.top + p.foot) / 2, p.z)));
    if (this.map.trackside.kerbs.length) {
      const g = mergeGeometries(this.map.trackside.kerbs.map((k) => this.kerb(this.map.roads[k.road]!, k.side, k.i0, k.count)));
      add(g!, kerb, 0);
    }
    const sidesOf = (w: BuiltMap['walks'][number]) => (w.side ? [w.side] : [-1, 1]);
    for (const w of this.map.walks) {
      if (!w.off) continue;
      const r = this.map.roads[w.road]!;
      for (const s of sidesOf(w)) add(this.ribbon(r, s > 0 ? [r.halfW - 0.04, r.halfW + w.off + 0.05] : [-r.halfW - w.off - 0.05, -r.halfW + 0.04], [1, 1], 0.012 + w.road * 0.0025, null, false, [w.i0, w.i1]), asphalt, 0);
    }
    const walks = this.map.walks.flatMap((w) => sidesOf(w).flatMap((side) => this.pavement(w.road, side, w.i0, w.i1, w.off)));
    if (walks.length) {
      const m = new THREE.Mesh(mergeGeometries(walks), new THREE.MeshStandardMaterial({ map: tex('+flags'), normalMap: tex('+flags_n', false), color: '#ffffff', roughness: 0.95 }));
      m.material.color.setRGB(1.5, 1.48, 1.42);
      m.receiveShadow = true;
      this.group.add(m);
    }
    if (solid.length) {
      const m = new THREE.Mesh(mergeGeometries(solid), concrete);
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    }
    const good = paints.filter((g) => g.attributes.position!.count);
    if (good.length) add(mergeGeometries(good)!, paint, 0);
  }

  /** Height of the drawn road at sample i, lateral offset lat (right +). */
  private roadY(r: BuiltRoad, i: number, x: number, z: number, lat: number): number {
    if (r.bridge[i]) return r.y[i]! - r.bank[i]! * lat;
    return this.map.hf.height(x, z);
  }

  /** Strip along the road through the given lateral offsets, with the attributes the road shaders read. */
  private ribbon(r: BuiltRoad, cols: number[], fade: number[], lift: number, line: Float32Array | null, edge = false, range: [number, number] = [0, r.n - 1 + (r.closed ? 1 : 0)]): THREE.BufferGeometry {
    const m = range[1] - range[0] + 1;
    const C = cols.length;
    const pos = new Float32Array(m * C * 3),
      road = new Float32Array(m * C * 4),
      lane = new Float32Array(m * C * 3);
    const d = r.def;
    const laneW = d.circuit ? 0 : (d.laneW ?? 3.6),
      mid = d.kind === 'highway' ? (d.median ?? 3) / 2 : 0,
      wear = d.kind === 'road' && !d.circuit && d.flatY === undefined ? 1 : 0;
    const total = r.s[r.n - 1]! + 2;
    for (let k = 0; k < m; k++) {
      const q0 = k + range[0],
        i = q0 % r.n;
      const s = q0 < r.n ? r.s[i]! : total;
      for (let c = 0; c < C; c++) {
        const lat = cols[c]!;
        const x = r.x[i]! - r.tz[i]! * lat,
          z = r.z[i]! + r.tx[i]! * lat;
        const o = k * C + c;
        pos[o * 3] = x;
        pos[o * 3 + 1] = this.roadY(r, i, x, z, lat) + lift;
        pos[o * 3 + 2] = z;
        // No gravel across a junction.
        road.set([lat, s, edge && (this.inRoad(r, x, z) || r.bridge[i]) ? -1 : fade[c]!, line ? line[i]! : 999], o * 4);
        lane.set([laneW, mid, wear], o * 3);
      }
    }
    const idx = new Uint32Array((m - 1) * (C - 1) * 6);
    let q = 0;
    for (let k = 0; k + 1 < m; k++)
      for (let c = 0; c + 1 < C; c++) {
        const a = k * C + c,
          b = a + 1,
          e = a + C,
          f = e + 1;
        idx.set([a, b, e, b, f, e], q);
        q += 6;
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('road', new THREE.BufferAttribute(road, 4));
    g.setAttribute('lane', new THREE.BufferAttribute(lane, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    return g;
  }

  /** Is a point on the carriageway of some road other than `me`? */
  private inRoad(me: BuiltRoad, x: number, z: number): boolean {
    for (const r of this.map.roads) {
      if (r === me || r.def.kind === 'dirt' || r.def.kind === 'rail') continue;
      const lim = (r.halfW + 0.3) ** 2;
      for (let j = 0; j < r.n; j += 2) if ((r.x[j]! - x) ** 2 + (r.z[j]! - z) ** 2 < lim) return true;
    }
    return false;
  }

  private quads(list: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, number[]][]): THREE.BufferGeometry {
    const pos: number[] = [],
      col: number[] = [];
    for (const [a, b, c, d, k] of list)
      for (const p of [a, b, c, b, d, c]) {
        pos.push(p.x, p.y, p.z);
        col.push(...k);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  }

  private markings(r: BuiltRoad, ri: number, lift: number): THREE.BufferGeometry {
    const lines: { lat: number; w: number; dash: boolean; col: number[] }[] = [];
    const hw = r.halfW,
      laneW = r.def.laneW ?? 3.6;
    if (r.def.kind === 'highway') {
      const md = (r.def.median ?? 3) / 2;
      for (const side of [-1, 1]) {
        lines.push({ lat: side * (hw - 0.25), w: 0.18, dash: false, col: WHITE }, { lat: side * (md + 0.45), w: 0.15, dash: false, col: YELLOW });
        for (let k = 1; k < r.def.lanes; k++) lines.push({ lat: side * (md + laneW * k), w: 0.14, dash: true, col: WHITE });
      }
    } else {
      lines.push({ lat: -hw + 0.2, w: 0.16, dash: false, col: WHITE }, { lat: hw - 0.2, w: 0.16, dash: false, col: WHITE });
      if (r.def.oneWay) for (let k = 1; k < r.def.lanes; k++) lines.push({ lat: -hw + laneW * k, w: 0.14, dash: true, col: WHITE });
      else lines.push({ lat: -0.13, w: 0.11, dash: false, col: YELLOW }, { lat: 0.13, w: 0.11, dash: false, col: YELLOW });
    }
    const cross = this.crossing[ri]!;
    const out: Parameters<WorldView['quads']>[0] = [];
    const m = r.n + (r.closed ? 1 : 0);
    for (const L of lines)
      for (let k = 0; k + 1 < m; k++) {
        const i = k % r.n,
          j = (k + 1) % r.n;
        if ((L.dash && r.s[i]! % 12 > 3) || cross[i] || cross[j]) continue;
        const at = (q: number, lat: number) => {
          const x = r.x[q]! - r.tz[q]! * lat,
            z = r.z[q]! + r.tx[q]! * lat;
          return new THREE.Vector3(x, this.roadY(r, q, x, z, lat) + lift + 0.008, z);
        };
        out.push([at(i, L.lat - L.w / 2), at(i, L.lat + L.w / 2), at(j, L.lat - L.w / 2), at(j, L.lat + L.w / 2), L.col]);
      }
    return this.quads(out);
  }

  /** Chequered line and grid boxes. */
  private startLine(c: Circuit, loose: boolean): THREE.BufferGeometry[] {
    const list: Parameters<WorldView['quads']>[0] = [];
    const at = (x: number, z: number) => new THREE.Vector3(x, this.map.hf.height(x, z) + 0.04, z);
    const rect = (ox: number, oz: number, tx: number, tz: number, l0: number, l1: number, a0: number, a1: number, col: number[]) => {
      const p = (l: number, a: number) => at(ox - tz * l + tx * a, oz + tx * l + tz * a);
      list.push([p(l0, a0), p(l1, a0), p(l0, a1), p(l1, a1), col]);
    };
    const n = Math.round(c.halfW * 2);
    const w = (c.halfW * 2) / n;
    for (let k = 0; k < n; k++) for (let q = 0; q < 2; q++) rect(c.x[0]!, c.z[0]!, c.tx[0]!, c.tz[0]!, -c.halfW + k * w, -c.halfW + (k + 1) * w, q * 0.6, (q + 1) * 0.6, (k + q) % 2 ? WHITE : [0.02, 0.02, 0.02]);
    if (!loose)
      for (let k = 0; k < 8; k++) {
        const g = gridSlot(c, k);
        const tx = -Math.sin(g.yaw),
          tz = -Math.cos(g.yaw);
        rect(g.x, g.z, tx, tz, -1.25, 1.25, 2.55, 2.7, WHITE);
        for (const s of [-1, 1]) rect(g.x, g.z, tx, tz, s * 1.25 - 0.06, s * 1.25 + 0.06, 0.9, 2.7, WHITE);
      }
    return [this.quads(list)];
  }

  /** Low sloped kerb outside the white line, tapered at both ends. */
  private kerb(r: BuiltRoad, side: number, i0: number, count: number): THREE.BufferGeometry {
    const prof = [[-0.05, 0.004], [0.1, 0.035], [0.95, 0.055], [1.2, -0.03]];
    const pos: number[] = [],
      road: number[] = [],
      lane: number[] = [],
      idx: number[] = [];
    let s = 0;
    for (let k = 0; k < count; k++) {
      const i = (((i0 + k) % r.n) + r.n) % r.n;
      const taper = Math.min(1, k / 2, (count - 1 - k) / 2);
      for (const [d, h] of prof) {
        const lat = side * (r.halfW + d! * (0.25 + 0.75 * taper));
        const x = r.x[i]! - r.tz[i]! * lat,
          z = r.z[i]! + r.tx[i]! * lat;
        pos.push(x, this.map.hf.height(x, z) + 0.02 + h! * taper, z);
        road.push(lat, s, 1, 999);
        lane.push(0, 0, 0);
      }
      s += 2;
      if (k)
        for (let q = 0; q < 3; q++) {
          const a = (k - 1) * 4 + q,
            b = k * 4 + q;
          if (side > 0) idx.push(a, a + 1, b, a + 1, b + 1, b);
          else idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('road', new THREE.Float32BufferAttribute(road, 4));
    g.setAttribute('lane', new THREE.Float32BufferAttribute(lane, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  /** Paving in town between the carriageway and the houses, broken at side roads. */
  private pavement(ri: number, side: number, i0: number, i1: number, off: number): THREE.BufferGeometry[] {
    const r = this.map.roads[ri]!;
    const cols = [[0.02, 0.0], [0.02, 0.1], [0.2, 0.11], [2.9, 0.11], [2.95, -0.1]];
    const out: THREE.BufferGeometry[] = [];
    let pos: number[] = [],
      uv: number[] = [],
      rows = 0;
    const flush = () => {
      if (rows > 1) {
        const idx: number[] = [];
        for (let k = 1; k < rows; k++)
          for (let q = 0; q < 4; q++) {
            const a = (k - 1) * 5 + q,
              b = k * 5 + q;
            if (side > 0) idx.push(a, a + 1, b, a + 1, b + 1, b);
            else idx.push(a, b, a + 1, a + 1, b, b + 1);
          }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setIndex(idx);
        out.push(strip(g));
      }
      pos = [];
      uv = [];
      rows = 0;
    };
    for (let i = i0; i <= i1; i++) {
      const x1 = r.x[i]! - r.tz[i]! * side * (r.halfW + off + 1.5),
        z1 = r.z[i]! + r.tx[i]! * side * (r.halfW + off + 1.5);
      if (this.inRoad(r, x1, z1)) {
        flush();
        continue;
      }
      cols.forEach(([d, h]) => {
        const lat = side * (r.halfW + off + d!);
        const x = r.x[i]! - r.tz[i]! * lat,
          z = r.z[i]! + r.tx[i]! * lat;
        pos.push(x, this.map.hf.height(x, z) + h!, z);
        uv.push(d! / 3, r.s[i]! / 3);
      });
      rows++;
    }
    flush();
    return out;
  }

  private deck(r: BuiltRoad, i0: number, i1: number, sh: number): THREE.BufferGeometry {
    const hw = r.halfW + Math.min(sh, 1.6) + 0.3;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = i0; i <= i1; i++) {
      const nx = -r.tz[i]!,
        nz = r.tx[i]!;
      const y = r.y[i]!;
      for (const [lat, dy] of [[-hw, 0.02], [-hw, -1.1], [hw, -1.1], [hw, 0.02]] as [number, number][]) pos.push(r.x[i]! + nx * lat, y - r.bank[i]! * lat + dy, r.z[i]! + nz * lat);
      if (i > i0) {
        const a = (i - i0 - 1) * 4,
          b = (i - i0) * 4;
        for (let q = 0; q < 3; q++) idx.push(a + q, b + q, a + q + 1, a + q + 1, b + q, b + q + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: pos.length / 3 }, (_, k) => [(k % 4) * 0.4, Math.floor(k / 4) * 0.6]).flat(), 2));
    g.setIndex(idx);
    return strip(g);
  }
}

/** Cut a side into pieces of about `cell`, from −half to +half, with narrow strips at the edges for ragged borders. */
function cuts(len: number, cell: number): number[] {
  const e = Math.min(2.6, len / 4),
    inner = len - e * 2,
    n = Math.max(1, Math.round(inner / cell));
  return [-len / 2, ...Array.from({ length: n + 1 }, (_, k) => -len / 2 + e + (inner * k) / n), len / 2];
}
/** Trees over the ground, blurred, 0 … 255 per heightfield vertex. */
function canopy(map: BuiltMap): Uint8Array {
  const { hf } = map,
    W = hf.n + 1;
  const a = new Float32Array(W * W);
  const wide = TREES.map((k) => (k === 'sage' || k === 'cactus' || k === 'dead' || k === 'palm' ? 0 : k === 'bush' || k === 'joshua' || k === 'cypress' ? 1 : 2));
  for (const t of map.trees) {
    const r = wide[t.kind]!;
    if (!r) continue;
    const ix = Math.round((t.x - hf.x0) / hf.cell),
      iz = Math.round((t.z - hf.z0) / hf.cell);
    for (let b = -r; b <= r; b++)
      for (let c = -r; c <= r; c++) {
        const x = ix + c,
          z = iz + b;
        if (x < 0 || z < 0 || x >= W || z >= W) continue;
        a[z * W + x]! += Math.max(0, 1.1 - Math.hypot(b, c) / (r + 0.6)) * t.s;
      }
  }
  return Uint8Array.from(a, (v) => Math.min(255, Math.round(v * 170)));
}
/** Unshared corners with flat normals and only the attributes concrete needs, so pieces can be merged. */
function strip(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  if (!n.attributes.normal || g.type === 'BufferGeometry') n.computeVertexNormals();
  return n;
}

/** Splat weights (grass, dirt, rock, sand/snow) at a heightfield vertex from the cells around it. */
function splat(hf: BuiltMap['hf'], ix: number, iz: number, out: Float32Array, o: number): void {
  let g = 0,
    d = 0,
    r = 0,
    s = 0;
  for (let dz = -1; dz <= 0; dz++)
    for (let dx = -1; dx <= 0; dx++) {
      const cx = Math.min(hf.n - 1, Math.max(0, ix + dx));
      const cz = Math.min(hf.n - 1, Math.max(0, iz + dz));
      const sf = hf.surf[cz * hf.n + cx]!;
      if (sf === Surf.Grass) g++;
      else if (sf === Surf.Dirt || sf === Surf.Mud || sf === Surf.Asphalt || sf === Surf.Concrete) d++;
      else if (sf === Surf.Rock || sf === Surf.Gravel) r++;
      else s++;
    }
  const t = g + d + r + s || 1;
  out[o] = g / t;
  out[o + 1] = d / t;
  out[o + 2] = r / t;
  out[o + 3] = s / t;
}
