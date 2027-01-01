/**
 * Cars that stand about: a dozen models, instanced, in ordinary street colours. Close up the
 * lowest version of the real model, further off a rough one. Built by tools/crumple-parked.mts.
 */
import * as THREE from 'three';
import type { BuiltMap } from '../world/mapgen';

interface Lod {
  v: number;
  i: number;
  pos: number;
  nor: number;
  col: number;
  fin: number;
  idx: number;
}
interface Header {
  scale: number;
  cars: { id: string; paints: string[]; lods: Lod[] }[];
}
let file: Promise<{ head: Header; geo: THREE.BufferGeometry[][] }> | null = null;

function load(): NonNullable<typeof file> {
  file ??= fetch('/assets/crumple/world/parked.bin')
    .then((r) => {
      if (!r.ok || /html/.test(r.headers.get('content-type') ?? '')) throw new Error('parked cars missing');
      return r.arrayBuffer();
    })
    .then((buf) => {
      const n = new DataView(buf).getUint32(0, true);
      const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as Header;
      const at = 4 + n;
      const geo = head.cars.map((c) =>
        c.lods.map((l) => {
          const g = new THREE.BufferGeometry();
          const p = new Int16Array(buf, at + l.pos, l.v * 4);
          const pos = new Float32Array(l.v * 3);
          for (let i = 0; i < l.v; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = (p[i * 4 + k]! / 32767) * head.scale;
          g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
          g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Int8Array(buf, at + l.nor, l.v * 4), 4), 3, 0, true));
          g.setAttribute('shade', new THREE.BufferAttribute(new Uint8Array(buf, at + l.col, l.v * 4), 4, true));
          g.setAttribute('finish', new THREE.BufferAttribute(new Uint8Array(buf, at + l.fin, l.v * 4), 4, true));
          g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, at + l.idx, l.i), 1));
          return g;
        }),
      );
      return { head, geo };
    });
  file.catch(() => (file = null));
  return file;
}

/** How often each model is met, in the order of the file: everyday cars mostly. */
const SHARE = [22, 20, 16, 9, 8, 6, 4, 4, 5, 2, 3, 1];
const STREET = ['#d9dbdc', '#b4b8bb', '#7c8186', '#2b2e32', '#16181b', '#efefea', '#5a1a1c', '#1c2f4f', '#33465a', '#6b6252', '#24382f', '#8f2420', '#b9b09b', '#41566b'];

export class ParkedCars {
  readonly group = new THREE.Group();
  private sets: { near: THREE.InstancedMesh; far: THREE.InstancedMesh; list: number[] }[] = [];
  private readonly m: THREE.Matrix4[];
  private readonly paint: THREE.Color[];
  private readonly map: BuiltMap;
  private seen: THREE.Vector3[] = [];
  private gone = false;
  private hidden = new Set<number>();

  constructor(map: BuiltMap) {
    this.map = map;
    const e = new THREE.Vector3();
    this.m = map.parked.map((p) => {
      // Lie on the ground, not over it.
      const { hf } = map;
      const n = e.set(hf.height(p.x - 0.8, p.z) - hf.height(p.x + 0.8, p.z), 1.6, hf.height(p.x, p.z - 0.8) - hf.height(p.x, p.z + 0.8)).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(UP, n).multiply(new THREE.Quaternion().setFromAxisAngle(UP, p.yaw));
      return new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y + 0.025, p.z), q, ONE);
    });
    this.paint = map.parked.map((p) => new THREE.Color(STREET[(p.v * 5) % STREET.length]!));
    void load().then(
      ({ geo }) => {
        if (this.gone) return;
        const total = SHARE.reduce((a, b) => a + b);
        const lists: number[][] = geo.map(() => []);
        map.parked.forEach((p, i) => {
          let r = (p.v * 31) % total,
            k = 0;
          while (r >= SHARE[k]!) r -= SHARE[k++]!;
          lists[k % geo.length]!.push(i);
        });
        const mat = material();
        lists.forEach((list, k) => {
          if (!list.length) return;
          const make = (l: number) => {
            const im = new THREE.InstancedMesh(geo[k]![l]!, mat, list.length);
            im.setColorAt(0, WHITE);
            im.frustumCulled = false;
            im.count = 0;
            im.castShadow = im.receiveShadow = true;
            this.group.add(im);
            return im;
          };
          this.sets.push({ near: make(0), far: make(1), list });
        });
        this.seen = [];
      },
      (e2) => console.warn(e2),
    );
  }

  /** Sort them into near and far, about every ten metres driven. */
  update(cams: THREE.Vector3[], lod: number): void {
    if (!this.sets.length || (cams.length === this.seen.length && cams.every((c, i) => c.distanceToSquared(this.seen[i]!) < 90))) return;
    this.seen = cams.map((c) => c.clone());
    const near = (70 * lod) ** 2,
      far = (620 * lod) ** 2;
    for (const s of this.sets) {
      let a = 0,
        b = 0;
      for (const i of s.list) {
        if (this.hidden.has(i)) continue;
        const p = this.map.parked[i]!;
        let d = 1e18;
        for (const c of cams) d = Math.min(d, (c.x - p.x) ** 2 + (c.z - p.z) ** 2);
        if (d > far) continue;
        const im = d < near ? s.near : s.far,
          k = d < near ? a++ : b++;
        im.setMatrixAt(k, this.m[i]!);
        im.setColorAt(k, this.paint[i]!);
      }
      s.near.count = a;
      s.far.count = b;
      for (const im of [s.near, s.far]) {
        im.instanceMatrix.needsUpdate = true;
        im.instanceColor!.needsUpdate = true;
      }
    }
  }
  /** Take one away (it has become a real car) or bring it back. */
  show(i: number, on: boolean): void {
    if (on) this.hidden.delete(i);
    else this.hidden.add(i);
    this.seen = [];
  }
  /** What it looks like, for whoever takes its place. */
  look(i: number): { model: number; paint: string } {
    const total = SHARE.reduce((a, b) => a + b);
    let r = (this.map.parked[i]!.v * 31) % total,
      k = 0;
    while (r >= SHARE[k]!) r -= SHARE[k++]!;
    return { model: k, paint: STREET[(this.map.parked[i]!.v * 5) % STREET.length]! };
  }

  dispose(): void {
    this.gone = true;
    this.group.removeFromParent();
    for (const s of this.sets) {
      s.near.dispose();
      s.far.dispose();
    }
  }
}
export const PARKED_IDS = ['meridian', 'kestrel', 'atlas', 'porter', 'ridgeback', 'rs6', 'm4', 'g63', 'raptor', 'gt500', 'taycan', 'supra90'];
const UP = new THREE.Vector3(0, 1, 0),
  ONE = new THREE.Vector3(1, 1, 1),
  WHITE = new THREE.Color(1, 1, 1);

let mat: THREE.MeshStandardMaterial | null = null;
function material(): THREE.MeshStandardMaterial {
  if (mat) return mat;
  mat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.2 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 shade;\nattribute vec4 finish;\nvarying vec4 vShade;\nvarying vec2 vFinish;')
      // The instance colour is the paint, so it only counts where there is paint.
      .replace('#include <color_vertex>', 'vShade = vec4(shade.rgb * shade.rgb * mix(vec3(1.0), instanceColor, shade.a), shade.a);\nvFinish = finish.xy;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vShade;\nvarying vec2 vFinish;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vShade.rgb;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;');
  };
  mat.customProgramCacheKey = () => 'cz-parked';
  return mat;
}
