/**
 * All props of a map. Every model is drawn once per variant; its copies are instances in one
 * batched mesh per material, culled one by one, and small things are left out far away.
 */
import * as THREE from 'three';
import { Recorder } from './batch';
import { MODELS } from './models';
import { casts, isWall, surfaces, type Mat } from './surfaces';

interface Proto {
  parts: { mat: Mat; geo: number }[];
  size: number;
}
interface Item {
  proto: Proto;
  ids: number[];
  x: number;
  z: number;
  far: number;
  on: boolean;
}
const VARIANTS = 12;

export class Props {
  readonly group = new THREE.Group();
  private readonly protos = new Map<string, Proto>();
  private readonly geos = new Map<Mat, THREE.BufferGeometry[]>();
  private wait: { proto: Proto; m: THREE.Matrix4 }[] = [];
  private readonly items: Item[] = [];
  private readonly meshes = new Map<Mat, THREE.BatchedMesh>();
  private seen: THREE.Vector3[] = [];

  private proto(kind: string, v: number, label: string, tint?: string): Proto {
    const key = `${kind}|${v}|${label}|${tint ?? ''}`;
    let p = this.protos.get(key);
    if (p) return p;
    const r = new Recorder();
    const f = MODELS[kind];
    if (!f) throw new Error(`no model for ${kind}`);
    f(r, v, label, tint);
    p = { parts: [], size: 0 };
    for (const mat of r.parts.keys()) {
      if (!r.parts.get(mat)!.n) continue;
      const g = r.geometry(mat, isWall(mat));
      g.computeBoundingSphere();
      const s = g.boundingSphere!;
      p.size = Math.max(p.size, s.radius + s.center.length() * 0.3);
      let l = this.geos.get(mat);
      if (!l) this.geos.set(mat, (l = []));
      p.parts.push({ mat, geo: l.push(g) - 1 });
    }
    this.protos.set(key, p);
    return p;
  }

  /** Returns a handle for `move`. Call `build` once everything is in. */
  add(kind: string, m: THREE.Matrix4, v = 0, label = '', tint?: string): number {
    return this.wait.push({ proto: this.proto(kind, v % VARIANTS, label, tint), m }) - 1;
  }

  build(): void {
    const mats = surfaces();
    const count = new Map<Mat, number>();
    for (const w of this.wait) for (const p of w.proto.parts) count.set(p.mat, (count.get(p.mat) ?? 0) + 1);
    const first = new Map<Mat, number[]>();
    for (const [mat, list] of this.geos) {
      const mesh = new THREE.BatchedMesh(count.get(mat) ?? 1, list.reduce((n, g) => n + g.attributes.position!.count, 0), list.reduce((n, g) => n + g.index!.count, 0), mats[mat]);
      mesh.sortObjects = false;
      mesh.frustumCulled = false;
      mesh.castShadow = casts(mat) && mat !== 'mesh';
      mesh.receiveShadow = true;
      first.set(mat, list.map((g) => mesh.addGeometry(g)));
      for (const g of list) g.dispose();
      this.meshes.set(mat, mesh);
      this.group.add(mesh);
    }
    for (const w of this.wait) {
      const ids = w.proto.parts.map((p) => {
        const mesh = this.meshes.get(p.mat)!;
        const id = mesh.addInstance(first.get(p.mat)![p.geo]!);
        mesh.setMatrixAt(id, w.m);
        return id;
      });
      const e = w.m.elements;
      const size = w.proto.size * Math.hypot(e[0]!, e[1]!, e[2]!);
      this.items.push({ proto: w.proto, ids, x: e[12]!, z: e[14]!, far: size > 7 ? 1e9 : 90 + size * 190, on: true });
    }
    this.wait = [];
    this.geos.clear();
  }

  move(k: number, m: THREE.Matrix4): void {
    const it = this.items[k]!;
    it.proto.parts.forEach((p, i) => this.meshes.get(p.mat)!.setMatrixAt(it.ids[i]!, m));
    it.x = m.elements[12]!;
    it.z = m.elements[14]!;
  }
  show(k: number, on: boolean): void {
    const it = this.items[k]!;
    it.far = on ? 90 + it.proto.size * 190 : -1;
    it.proto.parts.forEach((p, i) => this.meshes.get(p.mat)!.setVisibleAt(it.ids[i]!, on));
    it.on = on;
  }

  /** Leave out small things far from every camera. */
  near(cams: THREE.Vector3[], lod: number): void {
    if (cams.length === this.seen.length && cams.every((c, i) => c.distanceToSquared(this.seen[i]!) < 150)) return;
    this.seen = cams.map((c) => c.clone());
    for (const it of this.items) {
      if (it.far > 1e8 || it.far < 0) continue;
      const lim = (it.far * lod) ** 2;
      const on = cams.some((c) => (c.x - it.x) ** 2 + (c.z - it.z) ** 2 < lim);
      if (on === it.on) continue;
      it.on = on;
      it.proto.parts.forEach((p, i) => this.meshes.get(p.mat)!.setVisibleAt(it.ids[i]!, on));
    }
  }
  /** Everything, for the shadows of the whole map. */
  all(): void {
    this.seen = [];
    for (const it of this.items) {
      if (it.on || it.far < 0) continue;
      it.on = true;
      it.proto.parts.forEach((p, i) => this.meshes.get(p.mat)!.setVisibleAt(it.ids[i]!, true));
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.meshes.values()) m.dispose();
  }
}
