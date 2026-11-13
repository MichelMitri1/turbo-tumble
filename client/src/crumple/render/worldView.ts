/**
 * Draws a built map: terrain in LOD chunks (built lazily as you approach) with a texture-splat
 * shader, road ribbons with lane markings, bridge decks and pillars, guard rails, jersey-barrier
 * medians, props, instanced trees, water and the sky.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Surf } from '../sim/heightfield';
import type { BuiltMap, BuiltRoad } from '../world/mapgen';
import { mulberry } from '../world/noise';

const texCache = new Map<string, THREE.Texture>();
export function tex(name: string, srgb = true): THREE.Texture {
  const key = name + srgb;
  let t = texCache.get(key);
  if (!t) {
    t = new THREE.TextureLoader().load(`/assets/fps/tex/${name}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    texCache.set(key, t);
  }
  return t;
}

const CHUNK = 128;
const LODS = [
  { step: 1, dist: 170 },
  { step: 2, dist: 420 },
  { step: 4, dist: 1000 },
  { step: 8, dist: 1e9 },
];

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
  private chunks: Chunk[] = [];
  private terrainMat: THREE.MeshStandardMaterial;
  private treeTiles: { mesh: THREE.InstancedMesh; cx: number; cz: number }[] = [];
  readonly map: BuiltMap;

  constructor(scene: THREE.Scene, map: BuiltMap) {
    this.map = map;
    scene.add(this.group);
    this.terrainMat = makeTerrainMaterial(map);
    const hf = map.hf;
    const nC = Math.ceil(hf.size / CHUNK);
    for (let iz = 0; iz < nC; iz++)
      for (let ix = 0; ix < nC; ix++) {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.terrainMat);
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
        this.chunks.push({ ix, iz, cx: hf.x0 + (ix + 0.5) * CHUNK, cz: hf.z0 + (iz + 0.5) * CHUNK, mesh, geos: [null, null, null, null], level: -1 });
      }
    this.buildPads();
    this.buildRoads();
    this.buildRails();
    this.buildProps();
    this.buildTrees();
    if (hf.water > -1e8) {
      const w = new THREE.Mesh(
        new THREE.PlaneGeometry(hf.size, hf.size),
        new THREE.MeshStandardMaterial({ color: '#244a5c', roughness: 0.06, metalness: 0.3, transparent: true, opacity: 0.86 }),
      );
      w.rotation.x = -Math.PI / 2;
      w.position.y = hf.water;
      w.receiveShadow = true;
      this.group.add(w);
    }
  }

  /** Pick terrain LODs around the camera; builds at most a couple of new chunk meshes a frame. */
  update(cam: THREE.Vector3, force = false): void {
    let built = 0;
    const order = this.chunks.map((c) => ({ c, d: Math.hypot(c.cx - cam.x, c.cz - cam.z) })).sort((a, b) => a.d - b.d);
    for (const { c, d } of order) {
      let lvl = LODS.findIndex((l) => d - CHUNK * 0.71 < l.dist);
      if (lvl < 0) lvl = LODS.length - 1;
      if (!c.geos[lvl]) {
        if (!force && built >= 3 && c.level >= 0) continue;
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
    for (const t of this.treeTiles) {
      const d = Math.hypot(t.cx - cam.x, t.cz - cam.z);
      t.mesh.visible = d < 1300;
      t.mesh.castShadow = d < 220;
    }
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
    const vidx = (a: number, b: number) => b * (n + 1) + a;
    const get = (ix: number, iz: number) => hf.h[Math.min(hf.n, Math.max(0, iz)) * W + Math.min(hf.n, Math.max(0, ix))]!;
    for (let b = 0; b <= n; b++)
      for (let a = 0; a <= n; a++) {
        const ix = Math.min(hf.n, i0 + a * step);
        const iz = Math.min(hf.n, j0 + b * step);
        const v = vidx(a, b);
        pos[v * 3] = hf.vx(ix);
        pos[v * 3 + 1] = get(ix, iz);
        pos[v * 3 + 2] = hf.vz(iz);
        const dx = (get(ix + 1, iz) - get(ix - 1, iz)) / (2 * hf.cell);
        const dz = (get(ix, iz + 1) - get(ix, iz - 1)) / (2 * hf.cell);
        const l = Math.hypot(dx, 1, dz);
        nor[v * 3] = -dx / l;
        nor[v * 3 + 1] = 1 / l;
        nor[v * 3 + 2] = -dz / l;
        splat(hf, ix, iz, spl, v * 4);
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
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }

  private buildPads(): void {
    for (const [x0, z0, x1, z1, surf, h] of this.map.def.pads ?? []) {
      const name = surf === Surf.Concrete ? 'concrete' : surf === Surf.Asphalt ? 'asphalt' : 'dirt';
      const t = tex(name).clone();
      t.repeat.set((x1 - x0) / 6, (z1 - z0) / 6);
      t.needsUpdate = true;
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(x1 - x0, z1 - z0),
        new THREE.MeshStandardMaterial({ map: t, color: surf === Surf.Concrete ? '#c9c5bd' : surf === Surf.Asphalt ? '#8e8e8e' : '#b39c80', roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
      );
      m.rotation.x = -Math.PI / 2;
      m.position.set((x0 + x1) / 2, h + 0.015, (z0 + z1) / 2);
      m.receiveShadow = true;
      this.group.add(m);
    }
  }

  // ------------------------------------------------------------------ roads
  private buildRoads(): void {
    const asphalt = new THREE.MeshStandardMaterial({ map: tex('asphalt'), roughnessMap: tex('asphalt_r', false), color: '#9a9a9a', roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const shoulderMat = new THREE.MeshStandardMaterial({ map: tex('gravel'), color: '#a9a39a', roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    const dirtMat = new THREE.MeshStandardMaterial({ map: tex('dirt'), color: '#b8a48c', roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const white = new THREE.MeshStandardMaterial({ color: '#e8e8e2', roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    const yellow = new THREE.MeshStandardMaterial({ color: '#e0b028', roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    const concrete = new THREE.MeshStandardMaterial({ map: tex('concrete'), color: '#b9b6b0', roughness: 0.9 });
    const deckGeos: THREE.BufferGeometry[] = [];
    const pillarGeos: THREE.BufferGeometry[] = [];
    for (const r of this.map.roads) {
      const dirt = r.def.kind === 'dirt';
      const sh = r.def.shoulder ?? (r.def.kind === 'highway' ? 3 : dirt ? 0.6 : 1.4);
      const surfMat = dirt ? dirtMat : asphalt;
      const cols = [-r.halfW - sh, -r.halfW, -r.halfW * 0.5, 0, r.halfW * 0.5, r.halfW, r.halfW + sh];
      const paved = r.def.kind === 'highway' || r.def.kind === 'track';
      const g = this.ribbon(r, cols, 0.025, (k) => (k === 0 || k === cols.length - 2 ? (paved ? 0 : 1) : 0));
      this.group.add(meshGroups(g, [surfMat, dirt ? dirtMat : shoulderMat], true));
      if (!dirt) this.markings(r, white, yellow);
      // Bridge decks and pillars.
      let i = 0;
      while (i < r.n) {
        if (!r.bridge[i]) {
          i++;
          continue;
        }
        let j = i;
        while (j < r.n && r.bridge[j]) j++;
        deckGeos.push(this.deck(r, Math.max(0, i - 1), Math.min(r.n - 1, j), sh));
        for (let k = i + 6; k < j - 3; k += 16) {
          const hw = r.halfW * 0.55;
          for (const side of [-1, 1]) {
            const nx = -r.tz[k]!,
              nz = r.tx[k]!;
            const x = r.x[k]! + nx * hw * side,
              z = r.z[k]! + nz * hw * side;
            const top = r.y[k]! - 0.8;
            const ground = Math.min(this.map.hf.height(x, z), top) - 2;
            const pg = new THREE.CylinderGeometry(0.75, 0.9, top - ground, 12);
            pg.translate(x, (top + ground) / 2, z);
            pillarGeos.push(pg);
          }
        }
        i = j;
      }
    }
    if (deckGeos.length) {
      const m = new THREE.Mesh(mergeGeometries(deckGeos), concrete);
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    }
    if (pillarGeos.length) {
      const m = new THREE.Mesh(mergeGeometries(pillarGeos), concrete);
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    }
  }

  /** Height of the drawn road at sample i, lateral offset lat (right +). */
  private roadY(r: BuiltRoad, i: number, x: number, z: number, lat: number): number {
    if (r.bridge[i]) return r.y[i]! - r.bank[i]! * lat;
    return this.map.hf.height(x, z);
  }

  private ribbon(r: BuiltRoad, cols: number[], lift: number, groupOf: (col: number) => number): THREE.BufferGeometry {
    const m = r.n + (r.closed ? 1 : 0);
    const C = cols.length;
    const pos = new Float32Array(m * C * 3);
    const uv = new Float32Array(m * C * 2);
    for (let k = 0; k < m; k++) {
      const i = k % r.n;
      const nx = -r.tz[i]!,
        nz = r.tx[i]!;
      const s = k < r.n ? r.s[i]! : r.s[r.n - 1]! + 2;
      cols.forEach((lat, c) => {
        const x = r.x[i]! + nx * lat,
          z = r.z[i]! + nz * lat;
        const o = (k * C + c) * 3;
        pos[o] = x;
        pos[o + 1] = this.roadY(r, i, x, z, lat) + lift;
        pos[o + 2] = z;
        uv[(k * C + c) * 2] = lat / 4;
        uv[(k * C + c) * 2 + 1] = s / 4;
      });
    }
    const groups: number[][] = [[], []];
    for (let k = 0; k + 1 < m; k++)
      for (let c = 0; c + 1 < C; c++) {
        const a = k * C + c,
          b = a + 1,
          d = a + C,
          e = d + 1;
        groups[groupOf(c)]!.push(a, b, d, b, e, d);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const idx = [...groups[0]!, ...groups[1]!];
    g.setIndex(idx);
    g.addGroup(0, groups[0]!.length, 0);
    g.addGroup(groups[0]!.length, groups[1]!.length, 1);
    g.computeVertexNormals();
    return g;
  }

  private markings(r: BuiltRoad, white: THREE.Material, yellow: THREE.Material): void {
    const lines: { lat: number; w: number; dash: boolean; mat: THREE.Material }[] = [];
    const hw = r.halfW;
    const laneW = r.def.laneW ?? 3.6;
    if (r.def.kind === 'highway') {
      const md = (r.def.median ?? 3) / 2;
      for (const side of [-1, 1]) {
        lines.push({ lat: side * (hw - 0.25), w: 0.18, dash: false, mat: white });
        lines.push({ lat: side * (md + 0.25), w: 0.15, dash: false, mat: yellow });
        for (let k = 1; k < r.def.lanes; k++) lines.push({ lat: side * (md + laneW * k), w: 0.14, dash: true, mat: white });
      }
    } else if (r.def.oneWay) {
      lines.push({ lat: -hw + 0.25, w: 0.18, dash: false, mat: white }, { lat: hw - 0.25, w: 0.18, dash: false, mat: white });
      for (let k = 1; k < r.def.lanes; k++) lines.push({ lat: -hw + laneW * k, w: 0.14, dash: true, mat: white });
    } else {
      lines.push({ lat: -hw + 0.2, w: 0.15, dash: false, mat: white }, { lat: hw - 0.2, w: 0.15, dash: false, mat: white });
      lines.push({ lat: -0.1, w: 0.1, dash: false, mat: yellow }, { lat: 0.1, w: 0.1, dash: false, mat: yellow });
    }
    const byMat = new Map<THREE.Material, number[]>();
    const pos: number[] = [];
    for (const L of lines) {
      let list = byMat.get(L.mat);
      if (!list) byMat.set(L.mat, (list = []));
      const m = r.n + (r.closed ? 1 : 0);
      for (let k = 0; k + 1 < m; k++) {
        const i = k % r.n,
          j = (k + 1) % r.n;
        if (L.dash && r.s[i]! % 12 > 3) continue;
        const base = pos.length / 3;
        for (const [q, off] of [[i, -L.w / 2], [i, L.w / 2], [j, -L.w / 2], [j, L.w / 2]] as [number, number][]) {
          const nx = -r.tz[q]!,
            nz = r.tx[q]!;
          const lat = L.lat + off;
          const x = r.x[q]! + nx * lat,
            z = r.z[q]! + nz * lat;
          pos.push(x, this.roadY(r, q, x, z, lat) + 0.035, z);
        }
        list.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const idx: number[] = [];
    const mats: THREE.Material[] = [];
    for (const [mat, list] of byMat) {
      g.addGroup(idx.length, list.length, mats.length);
      idx.push(...list);
      mats.push(mat);
    }
    g.setIndex(idx);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mats);
    mesh.receiveShadow = true;
    this.group.add(mesh);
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
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  private buildRails(): void {
    const metal = new THREE.MeshStandardMaterial({ color: '#b8bcc0', roughness: 0.35, metalness: 0.85, side: THREE.DoubleSide });
    const postMat = new THREE.MeshStandardMaterial({ color: '#8d9196', roughness: 0.5, metalness: 0.7 });
    const concrete = new THREE.MeshStandardMaterial({ map: tex('concrete'), color: '#c9c6c0', roughness: 0.9 });
    const railGeos: THREE.BufferGeometry[] = [];
    const posts: THREE.Matrix4[] = [];
    for (const rl of this.map.rails) {
      const pos: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i < rl.n; i++) {
        const y = rl.y[i]!;
        pos.push(rl.x[i]!, y + 0.52, rl.z[i]!, rl.x[i]!, y + 0.84, rl.z[i]!);
        if (i > 0) {
          const a = (i - 1) * 2,
            b = i * 2;
          idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
        if (i % 2 === 0) posts.push(new THREE.Matrix4().makeTranslation(rl.x[i]!, y + 0.4, rl.z[i]!));
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      railGeos.push(g);
    }
    if (railGeos.length) {
      const m = new THREE.Mesh(mergeGeometries(railGeos), metal);
      m.castShadow = true;
      this.group.add(m);
      const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.8, 0.12), postMat, posts.length);
      posts.forEach((p, i) => pm.setMatrixAt(i, p));
      pm.castShadow = true;
      this.group.add(pm);
    }
    // Jersey-barrier medians: extruded profile.
    const prof: [number, number][] = [[-0.3, 0], [-0.26, 0.08], [-0.12, 0.3], [-0.08, 0.95], [0.08, 0.95], [0.12, 0.3], [0.26, 0.08], [0.3, 0]];
    const geos: THREE.BufferGeometry[] = [];
    for (const b of this.map.barriers) {
      const pos: number[] = [];
      const idx: number[] = [];
      const P = prof.length;
      for (let i = 0; i < b.n; i++) {
        const a = Math.max(0, i - 1),
          c = Math.min(b.n - 1, i + 1);
        let tx = b.x[c]! - b.x[a]!,
          tz = b.z[c]! - b.z[a]!;
        const l = Math.hypot(tx, tz) || 1;
        tx /= l;
        tz /= l;
        for (const [lat, h] of prof) pos.push(b.x[i]! - tz * lat, b.y[i]! + h - 0.02, b.z[i]! + tx * lat);
        if (i > 0)
          for (let q = 0; q + 1 < P; q++) {
            const p0 = (i - 1) * P + q,
              p1 = i * P + q;
            idx.push(p0, p0 + 1, p1, p0 + 1, p1 + 1, p1);
          }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      geos.push(g);
    }
    if (geos.length) {
      const m = new THREE.Mesh(mergeGeometries(geos), concrete);
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    }
  }

  private buildProps(): void {
    const concrete = new THREE.MeshStandardMaterial({ map: tex('concrete'), color: '#c4c0b8', roughness: 0.9 });
    const ramp = new THREE.MeshStandardMaterial({ map: tex('concrete'), color: '#9d9890', roughness: 0.85 });
    const metal = new THREE.MeshStandardMaterial({ color: '#7c8288', roughness: 0.4, metalness: 0.8 });
    const bump = new THREE.MeshStandardMaterial({ color: '#d9b21c', roughness: 0.6 });
    const cone = new THREE.MeshStandardMaterial({ color: '#ff6a12', roughness: 0.55 });
    const winTex = windowTexture();
    const coneGeo = new THREE.ConeGeometry(0.18, 0.7, 14);
    coneGeo.translate(0, 0, 0);
    for (const p of this.map.props) {
      let mesh: THREE.Mesh;
      if (p.kind === 'cone') {
        mesh = new THREE.Mesh(coneGeo, cone);
      } else {
        const g = new THREE.BoxGeometry(p.sx, p.sy, p.sz);
        let mat: THREE.Material = concrete;
        if (p.kind === 'ramp') mat = p.color ? new THREE.MeshStandardMaterial({ map: tex('dirt'), color: p.color, roughness: 1 }) : ramp;
        else if (p.kind === 'pole') mat = metal;
        else if (p.kind === 'bump') mat = bump;
        else if (p.kind === 'container') mat = new THREE.MeshStandardMaterial({ map: tex('corrugated'), color: p.color ?? '#a33', roughness: 0.6, metalness: 0.4 });
        else if (p.kind === 'building') {
          const t = winTex.clone();
          t.repeat.set(Math.max(1, Math.round(p.sz / 3.5)), Math.max(1, Math.round(p.sy / 3.2)));
          t.needsUpdate = true;
          const side = new THREE.MeshStandardMaterial({ map: t, color: p.color ?? '#ccc', roughness: 0.8 });
          const t2 = winTex.clone();
          t2.repeat.set(Math.max(1, Math.round(p.sx / 3.5)), Math.max(1, Math.round(p.sy / 3.2)));
          t2.needsUpdate = true;
          const side2 = new THREE.MeshStandardMaterial({ map: t2, color: p.color ?? '#ccc', roughness: 0.8 });
          const roof = new THREE.MeshStandardMaterial({ color: '#4a4a4c', roughness: 0.9 });
          mesh = new THREE.Mesh(g, [side2, side2, roof, roof, side, side]);
          mesh.position.set(p.cx, p.cy, p.cz);
          mesh.rotation.set(p.pitch, p.yaw, p.roll, 'YXZ');
          mesh.castShadow = mesh.receiveShadow = true;
          this.group.add(mesh);
          continue;
        }
        mesh = new THREE.Mesh(g, mat);
      }
      mesh.position.set(p.cx, p.cy, p.cz);
      mesh.rotation.set(p.pitch, p.yaw, p.roll, 'YXZ');
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  private buildTrees(): void {
    const kinds = [pineGeometry(), oakGeometry(), cactusGeometry(), shrubGeometry()];
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
    const TILE = 256;
    const tiles = new Map<string, { kind: number; list: THREE.Matrix4[]; cx: number; cz: number }>();
    const q = new THREE.Quaternion();
    for (const t of this.map.trees) {
      const key = `${Math.floor(t.x / TILE)},${Math.floor(t.z / TILE)},${t.kind}`;
      let tile = tiles.get(key);
      if (!tile) tiles.set(key, (tile = { kind: t.kind, list: [], cx: (Math.floor(t.x / TILE) + 0.5) * TILE, cz: (Math.floor(t.z / TILE) + 0.5) * TILE }));
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot);
      tile.list.push(new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y - 0.2, t.z), q, new THREE.Vector3(t.s, t.s * (0.85 + (t.rot % 0.3)), t.s)));
    }
    for (const tile of tiles.values()) {
      const im = new THREE.InstancedMesh(kinds[tile.kind]!, mat, tile.list.length);
      tile.list.forEach((m, i) => im.setMatrixAt(i, m));
      im.computeBoundingSphere();
      im.castShadow = false;
      im.receiveShadow = true;
      this.group.add(im);
      this.treeTiles.push({ mesh: im, cx: tile.cx, cz: tile.cz });
    }
  }
}

function meshGroups(g: THREE.BufferGeometry, mats: THREE.Material[], receive: boolean): THREE.Mesh {
  const m = new THREE.Mesh(g, mats);
  m.receiveShadow = receive;
  return m;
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

function makeTerrainMaterial(map: BuiltMap): THREE.MeshStandardMaterial {
  const fourth = map.def.id === 'pinecrest' ? 'snow' : 'sand';
  const desert = map.def.id === 'redmesa';
  const m = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0 });
  const uniforms = {
    tGrass: { value: tex(desert ? 'sand' : 'grass') },
    tDirt: { value: tex('dirt') },
    tRock: { value: tex(desert ? 'sand' : 'gravel') },
    tFourth: { value: tex(fourth) },
    uTint: { value: new THREE.Vector4(desert ? 1.0 : 0.82, desert ? 0.72 : 0.95, desert ? 0.6 : 0.8, 1) },
    uRockTint: { value: new THREE.Color(desert ? '#b25d3a' : '#8c8780') },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 splat;\nvarying vec4 vSplat;\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSplat = splat;\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D tGrass, tDirt, tRock, tFourth;
        uniform vec4 uTint;
        uniform vec3 uRockTint;
        varying vec4 vSplat;
        varying vec3 vWPos;
        vec3 tri(sampler2D t, vec2 p) {
          return mix(texture2D(t, p * 0.22).rgb, texture2D(t, p * 0.047 + 0.31).rgb, 0.45);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `{
          vec2 p = vWPos.xz;
          vec4 w = vSplat;
          vec3 c = tri(tGrass, p) * w.x * uTint.rgb + tri(tDirt, p) * w.y + tri(tRock, p) * w.z * uRockTint * 1.6 + tri(tFourth, p) * w.w;
          float macro = 0.82 + 0.18 * sin(p.x * 0.013 + sin(p.y * 0.009) * 2.0) * cos(p.y * 0.011 - p.x * 0.004);
          diffuseColor.rgb *= c * macro;
        }`,
      );
  };
  m.customProgramCacheKey = () => 'crumple-terrain-' + map.def.id;
  return m;
}

function windowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#3b4652';
  g.fillRect(14, 16, 36, 30);
  g.fillStyle = '#5c6b78';
  g.fillRect(16, 18, 15, 26);
  g.fillStyle = '#d8d8d8';
  g.fillRect(12, 46, 40, 4);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function colorize(g: THREE.BufferGeometry, col: string, jitter = 0.08, seed = 1): THREE.BufferGeometry {
  const n = g.attributes.position!.count;
  const c = new THREE.Color(col);
  const rnd = mulberry(seed);
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const k = 1 - jitter + rnd() * jitter * 2;
    arr.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  const ng = g.index ? g.toNonIndexed() : g;
  if (ng !== g) return colorize(ng, col, jitter, seed);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function pineGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.16, 0.24, 3, 6);
  trunk.translate(0, 1.5, 0);
  parts.push(colorize(trunk, '#4a3426'));
  const tiers = [[2.3, 4.6, 2.2], [1.8, 3.8, 4.4], [1.25, 3.2, 6.4], [0.7, 2.4, 8.2]];
  tiers.forEach(([r, h, y], i) => {
    const c = new THREE.ConeGeometry(r!, h!, 7);
    c.translate(0, y! + h! / 2 - 1, 0);
    parts.push(colorize(c, i % 2 ? '#2c4a2a' : '#25402a', 0.12, i + 3));
  });
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)).map((p) => (p.attributes.color ? p : colorize(p, '#2c4a2a'))))!;
}

function oakGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.22, 0.32, 3.4, 6);
  trunk.translate(0, 1.7, 0);
  parts.push(colorize(trunk, '#4f3a2a'));
  for (const [x, y, z, r] of [[0, 4.6, 0, 2.3], [1.2, 4.0, 0.5, 1.5], [-1.1, 4.2, -0.4, 1.6], [0.2, 5.6, -0.6, 1.4]] as number[][]) {
    const b = new THREE.IcosahedronGeometry(r!, 1);
    b.translate(x!, y!, z!);
    parts.push(colorize(b, '#3f5e2c', 0.14, Math.round(x! * 10 + 7)));
  }
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
}

function cactusGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const body = new THREE.CylinderGeometry(0.28, 0.32, 3.2, 8);
  body.translate(0, 1.6, 0);
  parts.push(colorize(body, '#4f7040'));
  const arm = new THREE.CylinderGeometry(0.18, 0.2, 1.3, 7);
  arm.translate(0.6, 2.2, 0);
  parts.push(colorize(arm, '#4a6b3c'));
  const arm2 = new THREE.CylinderGeometry(0.16, 0.18, 1.0, 7);
  arm2.translate(-0.55, 1.8, 0);
  parts.push(colorize(arm2, '#4a6b3c'));
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
}

function shrubGeometry(): THREE.BufferGeometry {
  const b = new THREE.IcosahedronGeometry(0.9, 1);
  b.scale(1.2, 0.7, 1.1);
  b.translate(0, 0.4, 0);
  return colorize(b.toNonIndexed(), '#5d6a3a', 0.16, 9);
}
