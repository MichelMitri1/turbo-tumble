/**
 * Loads a Blender car (assets/crumple/cars/<id>.glb) and prepares it for the soft body: three
 * LODs, merged to a handful of meshes, every vertex bound to the physics lattice. Geometry is
 * shared by all cars of a kind; see docs/crumple-zone/ASSETS.md for the file's conventions.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { CarSpec } from '../sim/specs';
import type { Structure } from '../sim/structure';
import { structureOf } from '../race/session';
import { GLASS, SURFACES } from './materials';

export type Batch = 'paint' | 'parts' | 'glass' | 'plate' | 'dash';

export interface CarLod {
  body: Partial<Record<Batch, THREE.BufferGeometry>>;
  /** Spinning wheel, and the caliper that stays with the hub. */
  wheel: THREE.BufferGeometry;
  caliper: THREE.BufferGeometry | null;
}

export interface CarTemplate {
  spec: CarSpec;
  structure: Structure;
  /** Physics nodes that drive bones, in bone order. */
  bodyNodes: number[];
  /** Rigid parts after the node bones: a point and three lattice nodes that carry it. */
  rigid: { name: string; tri: [number, number, number]; centre: THREE.Vector3 }[];
  lods: CarLod[];
  head: [number, number, number];
  steering: { geo: THREE.BufferGeometry; pivot: THREE.Vector3; tilt: number } | null;
}

interface Bucket {
  pos: number[];
  nor: number[];
  uv: number[];
  col: number[];
  surf: number[];
  bone: number[];
  weight: number[];
  idx: number[];
}
const bucket = (): Bucket => ({ pos: [], nor: [], uv: [], col: [], surf: [], bone: [], weight: [], idx: [] });

const cache = new Map<string, Promise<CarTemplate>>();
let metaP: Promise<Record<string, { head: [number, number, number]; steer: [number, number, number, number] }>> | null = null;

/** Models kept in memory (some 10 MB each). The least recently asked for go first. */
const KEEP = 14;

export function loadCar(spec: CarSpec): Promise<CarTemplate> {
  let p = cache.get(spec.id);
  if (p) cache.delete(spec.id);
  else {
    p = load(spec);
    p.catch(() => cache.delete(spec.id));
  }
  cache.set(spec.id, p);
  for (const [id, old] of cache) {
    if (cache.size <= KEEP) break;
    cache.delete(id);
    // A car still on screen keeps working: three uploads its geometry again.
    void old.then((t) => {
      for (const l of t.lods) for (const g of [...Object.values(l.body), l.wheel, l.caliper]) g?.dispose();
      t.steering?.geo.dispose();
    }, () => undefined);
  }
  return p;
}

async function load(spec: CarSpec): Promise<CarTemplate> {
  metaP ??= fetch('/assets/crumple/cars/cars.json').then((r) => {
    // A dev server answers unknown paths with a page, so check the type as well.
    if (!r.ok || !/json/.test(r.headers.get('content-type') ?? '')) throw new Error('The car models are missing on the server.');
    return r.json();
  });
  metaP.catch(() => (metaP = null));
  const [gltf, meta] = await Promise.all([new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`/assets/crumple/cars/${spec.id}.glb`), metaP]);
  return prepare(spec, gltf.scene, meta[spec.id]!);
}

function prepare(spec: CarSpec, scene: THREE.Group, meta: { head: [number, number, number]; steer: [number, number, number, number] }): CarTemplate {
  const st = structureOf(spec);
  const bodyNodes: number[] = [];
  const boneOf = new Map<number, number>();
  st.nodes.forEach((n, i) => {
    if (!n.hub) {
      boneOf.set(i, bodyNodes.length);
      bodyNodes.push(i);
    }
  });
  const bind = latticeBinder(st, boneOf);
  const rigid: CarTemplate['rigid'] = [];
  const rigidBone = (name: string, centre: THREE.Vector3): number => {
    // The cabin furniture rides on the floor pan as one piece.
    const key = /^(Mirror_[LR]|Wing|Exhaust)$/.test(name) ? name : 'Cabin';
    let k = rigid.findIndex((r) => r.name === key);
    if (k < 0) {
      k = rigid.length;
      const c = key === 'Cabin' ? new THREE.Vector3(0, 0.3, (spec.frontAxle + spec.rearAxle) / 2) : centre;
      rigid.push({ name: key, centre: c, tri: carrier(st, c) });
    }
    return bodyNodes.length + k;
  };
  scene.updateMatrixWorld(true);
  const lods: CarLod[] = [];
  let steering: CarTemplate['steering'] = null;
  for (let l = 0; l < 3; l++) {
    const root = scene.getObjectByName(`LOD${l}`);
    if (!root) throw new Error(`${spec.id}: LOD${l} missing`);
    const B: Partial<Record<Batch, Bucket>> = {};
    const wheel = bucket(),
      caliper = bucket(),
      steer = bucket();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      let owner: THREE.Object3D = mesh;
      while (owner.userData.bind === undefined && owner.parent && owner.parent !== root) owner = owner.parent;
      const how = owner.userData.bind as string;
      const name = owner.name.replace(/_L\d$/, '');
      const slot = (mesh.material as THREE.Material).name;
      if (how === 'wheel') return append(name === 'Caliper' ? caliper : wheel, mesh, mesh.matrixWorld, slot, name, null, -1);
      if (how === 'steer') {
        // Relative to the pivot: the game turns it about the column.
        if (l === 0) append(steer, mesh, new THREE.Matrix4().makeTranslation(-meta.steer[0], -meta.steer[1], -meta.steer[2]).multiply(mesh.matrixWorld), slot, name, null, -1);
        return;
      }
      const batch: Batch = slot === 'paint' ? 'paint' : GLASS[slot] ? 'glass' : slot === 'plate' ? 'plate' : slot === 'gauges' || slot === 'screen' ? 'dash' : 'parts';
      let rb = -1;
      if (how === 'rigid') {
        const c = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
        rb = rigidBone(name, c);
      }
      append((B[batch] ??= bucket()), mesh, mesh.matrixWorld, slot, name, bind, rb);
    });
    const body: CarLod['body'] = {};
    for (const k of Object.keys(B) as Batch[]) body[k] = finish(B[k]!, k);
    lods.push({ body, wheel: finish(wheel, 'parts'), caliper: caliper.idx.length ? finish(caliper, 'parts') : null });
    if (l === 0 && steer.idx.length) steering = { geo: finish(steer, 'parts'), pivot: new THREE.Vector3(meta.steer[0], meta.steer[1], meta.steer[2]), tilt: meta.steer[3] };
  }
  return { spec, structure: st, bodyNodes, rigid, lods, head: meta.head, steering };
}

const vA = new THREE.Vector3();
const lin = new THREE.Color();

function append(b: Bucket, mesh: THREE.Mesh, m: THREE.Matrix4, slot: string, name: string, bind: ((x: number, y: number, z: number, bones: number[], weights: number[]) => void) | null, rigidBone: number): void {
  const g = mesh.geometry;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute | undefined;
  const ao = g.attributes.color as THREE.BufferAttribute | undefined;
  const nm = new THREE.Matrix3().getNormalMatrix(m);
  const base = b.pos.length / 3;
  const S = SURFACES[slot] ?? SURFACES.trim!;
  const G = GLASS[slot];
  lin.set(G ? G.color : S.color);
  const id = name === 'Backing' ? 4 : name === 'Lining' ? 5 : (S.lamp ?? 0);
  const pane = !G || slot !== 'glass' ? 0 : /Windshield/.test(name) ? 1 : /Rear/.test(name) ? 2 : /L$/.test(name) ? 3 : 4;
  for (let i = 0; i < pos.count; i++) {
    vA.fromBufferAttribute(pos, i).applyMatrix4(m);
    b.pos.push(vA.x, vA.y, vA.z);
    if (bind) {
      if (rigidBone >= 0) {
        b.bone.push(rigidBone, 0, 0, 0);
        b.weight.push(1, 0, 0, 0);
      } else bind(vA.x, vA.y, vA.z, b.bone, b.weight);
    }
    vA.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
    b.nor.push(vA.x, vA.y, vA.z);
    // Instruments and centre screen share one canvas, side by side.
    if (uv) b.uv.push(slot === 'gauges' ? uv.getX(i) * 0.5 : slot === 'screen' ? 0.5 + uv.getX(i) * 0.5 : uv.getX(i), uv.getY(i));
    else b.uv.push(0, 0);
    // Baked AO, softened: raw hemisphere AO is too dark for a sunlit car.
    const a = ao ? 0.12 + 0.88 * Math.pow(Math.min(1, ao.getX(i)), 0.8) : 1;
    b.col.push(lin.r, lin.g, lin.b);
    if (G) b.surf.push(G.alpha, pane / 255);
    else b.surf.push(S.rough, S.metal, a, id / 255);
  }
  const ix = g.index!;
  for (let i = 0; i < ix.count; i++) b.idx.push(base + ix.getX(i));
}

function finish(b: Bucket, batch: Batch): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const n = b.pos.length / 3;
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  const nn = new Int16Array(n * 3);
  for (let i = 0; i < n * 3; i++) nn[i] = Math.round(Math.max(-1, Math.min(1, b.nor[i]!)) * 32767);
  g.setAttribute('normal', new THREE.BufferAttribute(nn, 3, true));
  const u8 = (src: number[], size: number) => new THREE.BufferAttribute(Uint8Array.from(src, (v) => Math.round(Math.max(0, Math.min(1, v)) * 255)), size, true);
  if (batch === 'paint') {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    g.setAttribute('ao', u8(b.surf.filter((_, i) => i % 4 === 2), 1));
  } else if (batch === 'glass') {
    g.setAttribute('color', u8(b.col, 3));
    g.setAttribute('pane', u8(b.surf, 2));
  } else if (batch === 'parts') {
    // Dark colours need more than 8 linear bits.
    g.setAttribute('color', new THREE.BufferAttribute(Uint16Array.from(b.col, (v) => Math.round(v * 65535)), 3, true));
    g.setAttribute('surf', u8(b.surf, 4));
  } else g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  if (b.bone.length) {
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(b.bone, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(b.weight, 4));
  }
  g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
  g.computeBoundingSphere();
  return g;
}

/**
 * Four weights that vary smoothly over the whole skin: the two cross-sections either side of the
 * point, and in each the edge of the section outline nearest to it. A point only ever listens to
 * lattice nodes on its own stretch of bodywork, so in a crash neighbouring parts move together and
 * a far-off part (the other fender, a lamp, the roof) can't drag it along.
 */
function latticeBinder(st: Structure, boneOf: Map<number, number>): (x: number, y: number, z: number, bones: number[], weights: number[]) => void {
  const S = st.sections;
  const near = (k: number, x: number, y: number): [number, number, number] => {
    const loop = S[k]!.loop;
    let best = 1e9,
      a = 0,
      b = 0,
      t = 0;
    for (let i = 0; i < loop.length; i++) {
      const A = st.nodes[loop[i]!]!,
        B = st.nodes[loop[(i + 1) % loop.length]!]!;
      const ex = B.x - A.x,
        ey = B.y - A.y;
      const u = Math.max(0, Math.min(1, ((x - A.x) * ex + (y - A.y) * ey) / (ex * ex + ey * ey || 1)));
      const d = (A.x + ex * u - x) ** 2 + (A.y + ey * u - y) ** 2;
      if (d < best) {
        best = d;
        a = loop[i]!;
        b = loop[(i + 1) % loop.length]!;
        t = u;
      }
    }
    return [a, b, t];
  };
  return (x, y, z, bones, weights) => {
    let k = 0;
    while (k < S.length - 2 && z > S[k + 1]!.z) k++;
    const f = Math.max(0, Math.min(1, (z - S[k]!.z) / (S[k + 1]!.z - S[k]!.z)));
    const [a0, b0, t0] = near(k, x, y);
    const [a1, b1, t1] = near(k + 1, x, y);
    bones.push(boneOf.get(a0)!, boneOf.get(b0)!, boneOf.get(a1)!, boneOf.get(b1)!);
    weights.push((1 - f) * (1 - t0), (1 - f) * t0, f * (1 - t1), f * t1);
  };
}

/** Three lattice nodes around a rigid part, spread wide enough to give it a stable orientation. */
function carrier(st: Structure, c: THREE.Vector3): [number, number, number] {
  const order = st.nodes
    .map((n, i) => ({ i, n, d: Math.hypot(n.x - c.x, n.y - c.y, n.z - c.z) }))
    .filter((q) => !q.n.hub)
    .sort((a, b) => a.d - b.d);
  const a = order[0]!;
  const b = order.find((q) => Math.hypot(q.n.x - a.n.x, q.n.y - a.n.y, q.n.z - a.n.z) > 0.25)!;
  const ab = new THREE.Vector3(b.n.x - a.n.x, b.n.y - a.n.y, b.n.z - a.n.z);
  const d = order.find((q) => q !== a && q !== b && new THREE.Vector3(q.n.x - a.n.x, q.n.y - a.n.y, q.n.z - a.n.z).cross(ab).length() > 0.06)!;
  return [a.i, b.i, d.i];
}
