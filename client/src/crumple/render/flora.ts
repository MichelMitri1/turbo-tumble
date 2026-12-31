/**
 * Trees and grass. Near the cameras trees are real branches with leaf cards; beyond that each is
 * one upright picture of the same tree, taken at start-up, so a forest of 25 000 costs a handful
 * of draw calls. Grass tufts and stones are scattered in cells around each camera.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityPreset } from '../settings';
import { Surf } from '../sim/heightfield';
import type { BuiltMap } from '../world/mapgen';
import { mulberry } from '../world/noise';
import { macroNoise } from './ground';

// ------------------------------------------------------------------ leaf atlas
/** 1024²: broadleaf spray (top left), conifer branch (top right), grass (bottom left), bark (bottom right). */
let atlas: THREE.CanvasTexture | null = null;
function leafAtlas(): THREE.CanvasTexture {
  if (atlas) return atlas;
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d')!;
  const rnd = mulberry(5);
  const shade = (h: number, s: number, l: number) => `hsl(${h + (rnd() - 0.5) * 16} ${s + (rnd() - 0.5) * 10}% ${l + (rnd() - 0.5) * 12}%)`;
  // Broadleaf spray: twigs, then leaves from the back to the front, darker underneath.
  g.save();
  g.translate(256, 256);
  g.strokeStyle = '#4b3b2a';
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * 6.28 + rnd();
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(Math.cos(a) * 90, Math.sin(a) * 90, Math.cos(a + 0.3) * 190, Math.sin(a + 0.3) * 190);
    g.stroke();
  }
  for (let i = 0; i < 620; i++) {
    const d = Math.sqrt(rnd()) * 218,
      a = rnd() * 6.283;
    const edge = 1 + 0.16 * Math.sin(a * 5 + 1) + 0.09 * Math.sin(a * 11);
    g.save();
    g.translate(Math.cos(a) * d * edge * 0.95, Math.sin(a) * d * edge * 0.95);
    g.rotate(a + (rnd() - 0.5) * 2.4);
    const s = 11 + rnd() * 10;
    g.fillStyle = shade(84, 36, 24 + (i / 620) * 17);
    g.beginPath();
    g.ellipse(0, 0, s, s * 0.52, 0, 0, 7);
    g.fill();
    g.strokeStyle = 'rgba(220,235,170,.18)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(-s, 0);
    g.lineTo(s, 0);
    g.stroke();
    g.restore();
  }
  g.restore();
  // Conifer branch, stem on the left edge growing right: side twigs with needles.
  g.save();
  g.translate(512, 256);
  g.strokeStyle = '#4a3a2b';
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(480, 0);
  g.stroke();
  const twig = (x: number, y: number, a: number, len: number) => {
    const ex = x + Math.cos(a) * len,
      ey = y + Math.sin(a) * len;
    g.strokeStyle = '#4a3a2b';
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(ex, ey);
    g.stroke();
    for (let t = 0.02; t < 1.02; t += 4.2 / len) {
      const px = x + (ex - x) * t,
        py = y + (ey - y) * t;
      for (const s of [-1, 1]) {
        const q = a + s * (0.72 + rnd() * 0.35);
        const l = (17 + rnd() * 9) * (1 - 0.35 * t);
        g.strokeStyle = shade(118, 27, 20 + rnd() * 15);
        g.lineWidth = 2.6;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + Math.cos(q) * l, py + Math.sin(q) * l);
        g.stroke();
      }
    }
  };
  for (let x = 24; x < 470; x += 27) {
    const reach = 225 * (1 - (x / 520) ** 1.5) * (x < 90 ? 0.6 + x / 225 : 1);
    for (const s of [-1, 1]) twig(x + rnd() * 10, 0, s * (0.95 - x / 1400 + rnd() * 0.16), reach * (0.85 + rnd() * 0.2));
  }
  twig(430, 0, 0, 66);
  g.restore();
  // Grass tuft.
  g.save();
  g.beginPath();
  g.rect(0, 516, 508, 508);
  g.clip();
  for (let i = 0; i < 170; i++) {
    const x = 60 + rnd() * 390,
      h = 200 + rnd() * 270,
      lean = (x - 255) * 0.55 + (rnd() - 0.5) * 190;
    const w = 5 + rnd() * 6;
    g.fillStyle = `hsl(${62 + rnd() * 30} ${26 + rnd() * 18}% ${44 + rnd() * 26}%)`;
    g.beginPath();
    g.moveTo(x - w, 1024);
    g.quadraticCurveTo(x + lean * 0.25, 1024 - h * 0.6, x + lean, 1024 - h);
    g.quadraticCurveTo(x + lean * 0.25 + w, 1024 - h * 0.55, x + w, 1024);
    g.fill();
  }
  g.restore();
  // Bark.
  g.fillStyle = '#5b4a3a';
  g.fillRect(516, 516, 508, 508);
  for (let i = 0; i < 900; i++) {
    const x = 516 + rnd() * 508,
      y = 516 + rnd() * 508;
    g.strokeStyle = rnd() > 0.5 ? 'rgba(30,22,16,.5)' : 'rgba(150,130,108,.35)';
    g.lineWidth = 1 + rnd() * 5;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 12, Math.min(1023, y + 30 + rnd() * 70));
    g.stroke();
  }
  atlas = new THREE.CanvasTexture(c);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4;
  return atlas;
}
const UV = { leaf: [0, 0.5, 0.5, 1], pine: [0.5, 0.5, 1, 1], grass: [0, 0, 0.496, 0.496], bark: [0.52, 0.02, 0.98, 0.48] } as const;

// ------------------------------------------------------------------ tree models
class Cards {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  /** Quad from a corner and two edges; normals are given (soft, pointing out of the crown). */
  quad(o: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r: readonly number[], n: (p: THREE.Vector3) => THREE.Vector3, c: (p: THREE.Vector3) => number): void {
    const P = [o, o.clone().add(a), o.clone().add(a).add(b), o.clone().add(b)];
    const T = [[r[0]!, r[1]!], [r[2]!, r[1]!], [r[2]!, r[3]!], [r[0]!, r[3]!]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = P[i]!;
      this.pos.push(p.x, p.y, p.z);
      const m = n(p);
      this.nor.push(m.x, m.y, m.z);
      this.uv.push(T[i]![0]!, T[i]![1]!);
      const k = c(p);
      this.col.push(k, k, k);
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}
/** Tapered limb between two points, mapped onto the bark tile. */
function limb(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, sides: number, shade = 1): THREE.BufferGeometry {
  const d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(rb, ra, d.length(), sides, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return tint(bark(g.toNonIndexed()), shade);
}
function bark(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const u = g.attributes.uv!;
  const [x0, y0, x1, y1] = UV.bark;
  for (let i = 0; i < u.count; i++) u.setXY(i, x0 + u.getX(i) * (x1 - x0), y0 + u.getY(i) * (y1 - y0));
  return g;
}
function tint(g: THREE.BufferGeometry, r: number, gr = r, b = r): THREE.BufferGeometry {
  const n = g.attributes.position!.count;
  g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [r, gr, b][i % 3]!), 3));
  return g;
}
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Spruce, 10.6 m. */
function pine(): THREE.BufferGeometry {
  const rnd = mulberry(31);
  const C = new Cards();
  const H = 10.6;
  for (let y = 1.3; y < H - 0.35; ) {
    const t = y / H;
    const L = 2.75 * (1 - t) ** 0.8 + 0.28;
    const n = t > 0.8 ? 4 : 6;
    const a0 = rnd() * 6.28;
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * 6.283 + (rnd() - 0.5) * 0.4;
      const l = L * (0.82 + rnd() * 0.3);
      const droop = -0.12 - 0.42 * (1 - t) + (rnd() - 0.5) * 0.14;
      const out = v(Math.cos(a), droop, Math.sin(a)).multiplyScalar(l);
      const side = v(-Math.sin(a), 0, Math.cos(a));
      const root = v(0, y, 0);
      const N = (p: THREE.Vector3) => v(p.x, 0.9 + (p.y - y) * 0.2, p.z).normalize();
      const shade = (p: THREE.Vector3) => (0.5 + 0.55 * Math.min(1, Math.hypot(p.x, p.z) / L)) * (0.78 + 0.3 * t);
      // Two leaves of a shallow roof, so a branch has depth from every direction.
      for (const s of [-1, 1]) {
        const w = side.clone().multiplyScalar(s * l * 0.4).add(v(0, -l * 0.2, 0));
        const [x0, y0, x1, y1] = UV.pine;
        C.quad(root, out, w, [x0, (y0 + y1) / 2, x1, s > 0 ? y1 : y0], N, shade);
      }
    }
    y += 0.42 + 0.36 * (1 - t);
  }
  // Leader.
  for (const a of [0, 1.57]) C.quad(v(-Math.cos(a) * 0.3, H - 1.1, -Math.sin(a) * 0.3), v(0, 1.5, 0), v(Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6), UV.pine, (p) => v(p.x, 0.6, p.z).normalize(), () => 1);
  return mergeGeometries([limb(v(0, -0.4, 0), v(0, H - 0.6, 0), 0.21, 0.03, 7, 0.75), C.geometry()])!;
}

/** Broad crown on a forked trunk, 7.5 m. */
function oak(): THREE.BufferGeometry {
  const rnd = mulberry(12);
  const C = new Cards();
  const wood = [limb(v(0, -0.4, 0), v(0.08, 2.3, 0), 0.27, 0.2, 8)];
  const crown = v(0, 4.7, 0);
  const blobs: [number, number, number, number][] = [[0, 5.5, 0, 1.7], [1.5, 4.7, 0.5, 1.45], [-1.4, 4.8, -0.6, 1.5], [0.2, 4.4, -1.6, 1.35], [-0.4, 4.3, 1.55, 1.4], [0.9, 6.2, -0.6, 1.15], [-0.7, 6.3, 0.5, 1.1]];
  for (const [x, y, z, r] of blobs) {
    wood.push(limb(v(0.08, 2.1, 0), v(x * 0.8, y - r * 0.2, z * 0.8), 0.14, 0.03, 5, 0.8));
    const n = Math.round(9 * r);
    for (let i = 0; i < n; i++) {
      // Even spread over the blob's surface.
      const u = 1 - (2 * (i + 0.5)) / n,
        a = i * 2.39996 + x;
      const d = v(Math.cos(a) * Math.sqrt(1 - u * u), u, Math.sin(a) * Math.sqrt(1 - u * u));
      const c = v(x, y, z).addScaledVector(d, r * (0.62 + rnd() * 0.2));
      const s = r * (1.15 + rnd() * 0.35);
      const e1 = v(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(d).normalize();
      const e2 = d.clone().cross(e1).normalize().addScaledVector(d, (rnd() - 0.5) * 0.9).normalize();
      const N = (p: THREE.Vector3) => p.clone().sub(crown).multiply(v(1, 1.25, 1)).normalize();
      const shade = (p: THREE.Vector3) => 0.52 + 0.5 * Math.min(1, p.distanceTo(crown) / 2.8) * (0.72 + 0.28 * Math.min(1, Math.max(0, (p.y - 2.8) / 4)));
      C.quad(c.clone().addScaledVector(e1, -s / 2).addScaledVector(e2, -s / 2), e1.clone().multiplyScalar(s), e2.clone().multiplyScalar(s), UV.leaf, N, shade);
    }
  }
  return mergeGeometries([...wood, C.geometry()])!;
}

/** Saguaro with ribs. */
function cactus(): THREE.BufferGeometry {
  const col = (h: number, r: number, bend: THREE.Vector3[]) => {
    void h;
    const path = new THREE.CatmullRomCurve3(bend);
    const segs = 14,
      sides = 18;
    const g = new THREE.TubeGeometry(path, segs, r, sides, false);
    const p = g.attributes.position!;
    const c = new Float32Array(p.count * 3);
    const q = new THREE.Vector3(),
      ctr = new THREE.Vector3();
    for (let i = 0; i <= segs; i++) {
      path.getPointAt(i / segs, ctr);
      const cap = i > segs - 3 ? Math.sqrt(Math.max(0.0004, 1 - ((i - (segs - 3)) / 3) ** 2)) : 1;
      for (let j = 0; j <= sides; j++) {
        const k = i * (sides + 1) + j;
        const rib = j % 2 ? 0.86 : 1;
        q.fromBufferAttribute(p, k).sub(ctr).multiplyScalar(rib * cap).add(ctr);
        p.setXYZ(k, q.x, q.y, q.z);
        const s = j % 2 ? 0.62 : 1;
        c.set([0.62 * s, 0.74 * s, 0.5 * s], k * 3);
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.computeVertexNormals();
    // A plain green patch of the leaf tile.
    const u = g.attributes.uv!;
    for (let i = 0; i < u.count; i++) u.setXY(i, 0.24 + u.getX(i) * 0.02, 0.74 + u.getY(i) * 0.02);
    return g.toNonIndexed();
  };
  return mergeGeometries([
    col(3.6, 0.27, [v(0, -0.3, 0), v(0.02, 1.2, 0), v(-0.02, 2.6, 0.02), v(0, 3.7, 0)]),
    col(1.6, 0.17, [v(0.1, 1.5, 0), v(0.55, 1.55, 0.05), v(0.74, 1.95, 0.06), v(0.74, 2.9, 0.06)]),
    col(1.2, 0.15, [v(-0.1, 1.9, 0), v(-0.48, 1.95, -0.08), v(-0.62, 2.3, -0.1), v(-0.62, 3.0, -0.1)]),
  ])!;
}

function shrub(): THREE.BufferGeometry {
  const rnd = mulberry(77);
  const C = new Cards();
  for (let i = 0; i < 15; i++) {
    const a = i * 2.4,
      d = 0.15 + rnd() * 0.6;
    const c = v(Math.cos(a) * d, 0.34 + rnd() * 0.42, Math.sin(a) * d);
    const s = 0.75 + rnd() * 0.45;
    const e1 = v(-Math.sin(a), rnd() - 0.5, Math.cos(a)).normalize();
    const e2 = v(Math.cos(a) * 0.5, 0.9, Math.sin(a) * 0.5).normalize();
    C.quad(c.clone().addScaledVector(e1, -s / 2).addScaledVector(e2, -s / 2), e1.multiplyScalar(s), e2.multiplyScalar(s), UV.leaf, (p) => v(p.x, p.y + 0.35, p.z).normalize(), (p) => 0.55 + 0.55 * Math.min(1, Math.max(0, p.y)));
  }
  return C.geometry();
}
const KINDS = [
  { make: pine, w: 6.4, h: 11.2 },
  { make: oak, w: 6.6, h: 8.4 },
  { make: cactus, w: 2.2, h: 4.2 },
  { make: shrub, w: 2.4, h: 1.7 },
];

/** Keep the normals we give the cards, whichever side is seen. */
function soft(sh: { fragmentShader: string }): void {
  sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
}

const TILE = 64;

/** The car this view follows, in camera space, and 1 when seen from outside. */
const uSee = { value: new THREE.Vector4() };
const CAR = new THREE.Vector3();
/** Called before each view is drawn: leaves between the camera and the car turn see-through. */
export function seeCar(x: number, y: number, z: number, cam: THREE.Camera): void {
  cam.updateMatrixWorld();
  CAR.set(x, y, z).applyMatrix4(cam.matrixWorldInverse);
  uSee.value.set(CAR.x, CAR.y, CAR.z, CAR.length() > 3.2 ? 1 : 0);
}
const seeThrough = (sh: { uniforms: Record<string, THREE.IUniform>; fragmentShader: string }) => {
  sh.uniforms.uSee = uSee;
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uSee;').replace(
    '#include <map_fragment>',
    `#include <map_fragment>
    if (uSee.w > 0.5) {
      float along = dot(-vViewPosition, uSee.xyz) / dot(uSee.xyz, uSee.xyz);
      if (along < 1.25) {
        float off = length(-vViewPosition - uSee.xyz * clamp(along, 0.0, 1.0));
        float keep = max(0.06, smoothstep(1.7, 3.2, off / mix(0.45, 1.0, clamp(along, 0.0, 1.0))));
        if (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > keep) discard;
      }
    }`,
  );
};

export class Flora {
  readonly group = new THREE.Group();
  private near: THREE.InstancedMesh[] = [];
  private far: THREE.InstancedMesh[] = [];
  private tiles = new Map<number, number[]>();
  private readonly uNear = { value: 110 };
  private readonly uFar = { value: 1300 };
  private readonly uTime = { value: 0 };
  private last: THREE.Vector3[] = [];
  private grass: THREE.InstancedMesh;
  private stones: THREE.InstancedMesh | null = null;
  private cells = new Map<string, Float32Array>();
  private grassKey = '';
  private density = 1;
  private readonly map: BuiltMap;

  constructor(map: BuiltMap, renderer: THREE.WebGLRenderer) {
    this.map = map;
    const tx = leafAtlas();
    const desert = map.def.id === 'redmesa';
    map.trees.forEach((t, i) => {
      const k = Math.floor(t.x / TILE) * 1000 + Math.floor(t.z / TILE);
      let l = this.tiles.get(k);
      if (!l) this.tiles.set(k, (l = []));
      l.push(i);
    });
    KINDS.forEach((K, kind) => {
      const count = map.trees.reduce((n, t) => n + (t.kind === kind ? 1 : 0), 0);
      if (!count) return;
      const g = K.make();
      const mat = new THREE.MeshStandardMaterial({ map: tx, vertexColors: true, roughness: 0.92, alphaTest: 0.36, alphaToCoverage: true, side: THREE.DoubleSide, envMapIntensity: 0.7 });
      const cut = this.uNear;
      const sway = kind === 2 ? 0 : kind === 0 ? 0.01 : 0.016;
      const time = this.uTime;
      const bend = (s: string) =>
        s
          .replace('#include <common>', '#include <common>\nuniform float uTime;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>\nfloat sw = uTime * 1.1 + instanceMatrix[3].x * 0.2 + instanceMatrix[3].z * 0.13;\ntransformed.xz += vec2(sin(sw), cos(sw * 0.83)) * position.y * position.y * ${sway.toFixed(3)} * 0.35;`);
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = time;
        sh.uniforms.uNear = cut;
        // Beyond the switch distance the picture takes over (measured per camera, so split screen works).
        sh.vertexShader = bend(sh.vertexShader).replace('#include <common>', '#include <common>\nuniform float uNear;').replace('#include <project_vertex>', '#include <project_vertex>\nif (distance(instanceMatrix[3].xz, cameraPosition.xz) > uNear) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
        soft(sh);
        seeThrough(sh);
      };
      mat.customProgramCacheKey = () => `cz-tree-${sway}`;
      const im = new THREE.InstancedMesh(g, mat, 700);
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = im.receiveShadow = true;
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tx, alphaTest: 0.4, side: THREE.DoubleSide });
      depth.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = time;
        sh.vertexShader = bend(sh.vertexShader);
      };
      depth.customProgramCacheKey = () => `cz-treedepth-${sway}`;
      im.customDepthMaterial = depth;
      im.userData.kind = kind;
      this.near[kind] = im;
      this.group.add(im);
      this.far[kind] = this.pictures(kind, g, tx, K.w, K.h, count, renderer);
      this.group.add(this.far[kind]!);
      if (desert && kind === 3) im.setColorAt(0, new THREE.Color(1, 1, 1));
    });
    this.grass = this.tufts(tx, desert);
    this.group.add(this.grass);
    if (desert) {
      const g = new THREE.IcosahedronGeometry(0.5, 1);
      const p = g.attributes.position!;
      for (let i = 0; i < p.count; i++) {
        const k = 0.75 + 0.35 * Math.abs(Math.sin(p.getX(i) * 9 + p.getY(i) * 7) * Math.cos(p.getZ(i) * 8));
        p.setXYZ(i, p.getX(i) * k * 1.2, p.getY(i) * k * 0.7, p.getZ(i) * k);
      }
      g.computeVertexNormals();
      this.stones = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: '#9a5b3e', roughness: 0.95, flatShading: true }), 1400);
      this.stones.count = 0;
      this.stones.frustumCulled = false;
      this.stones.receiveShadow = this.stones.castShadow = true;
      this.group.add(this.stones);
    }
  }

  quality(q: QualityPreset): void {
    this.uNear.value = 45 + 65 * Math.min(1.3, q.lod);
    this.uFar.value = q.treeFar;
    this.density = q.grass;
    this.last = [];
    this.grassKey = '';
    this.cells.clear();
    for (const m of this.near) if (m) m.castShadow = q.lod > 0.6;
  }

  private matrix(i: number, m: THREE.Matrix4): THREE.Matrix4 {
    const t = this.map.trees[i]!;
    return m.compose(P.set(t.x, t.y - 0.1, t.z), Q.setFromAxisAngle(UP, t.rot), S.set(t.s, t.s * (0.88 + ((t.rot * 7) % 1) * 0.3), t.s));
  }
  /** Individual colour: a little warmer, cooler, lighter or darker. */
  private hue(i: number, kind: number, c: THREE.Color): THREE.Color {
    const t = this.map.trees[i]!;
    const a = (t.rot * 13) % 1,
      b = (t.rot * 29) % 1;
    const dry = this.map.def.id === 'redmesa' && kind === 3;
    return c.setRGB((dry ? 1.5 : 0.9) + a * 0.35, (dry ? 1.2 : 0.92) + b * 0.22, (dry ? 1.05 : 0.8) + a * 0.12);
  }

  /** One camera-facing card per tree, painted with a picture of the model. */
  private pictures(kind: number, geo: THREE.BufferGeometry, tx: THREE.Texture, w: number, h: number, count: number, renderer: THREE.WebGLRenderer): THREE.InstancedMesh {
    const rt = new THREE.WebGLRenderTarget(256, kind === 3 ? 192 : 384, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tx, vertexColors: true, alphaTest: 0.36, side: THREE.DoubleSide, toneMapped: false })));
    const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h - 0.3, -0.3, -20, 20);
    cam.updateMatrixWorld();
    const old = renderer.getRenderTarget(),
      ca = renderer.getClearAlpha(),
      cc = renderer.getClearColor(new THREE.Color());
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(old);
    renderer.setClearColor(cc, ca);
    const g = new THREE.PlaneGeometry(w, h);
    g.translate(0, h / 2 - 0.3, 0);
    const mat = new THREE.MeshStandardMaterial({ map: rt.texture, roughness: 0.95, alphaTest: 0.3, alphaToCoverage: true, envMapIntensity: 0.7 });
    const near = this.uNear,
      far = this.uFar;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uNear = near;
      sh.uniforms.uFar = far;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uNear, uFar;\nvarying vec2 vSide;')
        .replace(
          '#include <beginnormal_vertex>',
          `vec3 at = instanceMatrix[3].xyz;
          vec3 toCam = normalize(vec3(cameraPosition.x - at.x, 0.0, cameraPosition.z - at.z));
          vec3 rightW = vec3(toCam.z, 0.0, -toCam.x);
          vec3 objectNormal = toCam;`,
        )
        .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = (viewMatrix * vec4(objectNormal, 0.0)).xyz;\nvSide = vec2(position.x / ' + (w / 2).toFixed(2) + ', uv.y);')
        .replace('#include <begin_vertex>', 'vec3 transformed = position;')
        .replace(
          '#include <project_vertex>',
          `float sx = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz);
          vec4 mvPosition = viewMatrix * vec4(at + rightW * position.x * sx + vec3(0.0, position.y * sy, 0.0), 1.0);
          float dc = distance(at.xz, cameraPosition.xz);
          gl_Position = dc <= uNear || dc > uFar ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mvPosition;`,
        )
        .replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(at + rightW * position.x * sx + vec3(0.0, position.y * sy, 0.0), 1.0);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vSide;')
        // Averaged with empty texels: undo that, and keep thin parts from vanishing far away.
        .replace('#include <map_fragment>', 'vec4 tc = texture2D(map, vMapUv);\ndiffuseColor.rgb *= tc.rgb / max(tc.a, 0.02);\ndiffuseColor.a = min(1.0, tc.a * 1.55);')
        // A round crown: normals fan out to the sides and up.
        .replace('#include <normal_fragment_begin>', 'vec3 nz = normalize(vNormal);\nvec3 upV = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));\nvec3 nx = normalize(cross(upV, nz));\nvec3 normal = normalize(nz * 0.55 + nx * vSide.x * 0.9 + upV * (0.25 + 0.6 * vSide.y));\nvec3 nonPerturbedNormal = normal;');
    };
    mat.customProgramCacheKey = () => `cz-treepic-${w}`;
    const im = new THREE.InstancedMesh(g, mat, count);
    im.frustumCulled = false;
    let n = 0;
    this.map.trees.forEach((t, i) => {
      if (t.kind !== kind) return;
      im.setMatrixAt(n, this.matrix(i, M));
      im.setColorAt(n++, this.hue(i, kind, COL));
    });
    im.userData.rt = rt;
    return im;
  }

  private tufts(tx: THREE.Texture, desert: boolean): THREE.InstancedMesh {
    const C = new Cards();
    for (const a of [0.2, 1.3, 2.4]) C.quad(v(-Math.cos(a) * 0.5, -0.03, -Math.sin(a) * 0.5), v(Math.cos(a), 0, Math.sin(a)), v(0, 0.5, 0), UV.grass, () => v(0, 1, 0), (p) => 0.5 + p.y * 1.3);
    const mat = new THREE.MeshStandardMaterial({ map: tx, vertexColors: true, roughness: 0.95, alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide, envMapIntensity: 0.6 });
    const time = this.uTime;
    const R = desert ? 60 : 46;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = time;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float gd = distance(instanceMatrix[3].xz, cameraPosition.xz);
          transformed *= 1.0 - smoothstep(${(R * 0.6).toFixed(1)}, ${R.toFixed(1)}, gd);
          transformed.xz += position.y * 0.22 * vec2(sin(uTime * 1.7 + instanceMatrix[3].x * 0.35), cos(uTime * 1.3 + instanceMatrix[3].z * 0.3));`);
      soft(sh);
    };
    mat.customProgramCacheKey = () => `cz-tuft-${desert}`;
    const im = new THREE.InstancedMesh(C.geometry(), mat, 9000);
    im.count = 0;
    im.frustumCulled = false;
    im.receiveShadow = true;
    im.setColorAt(0, COL.setRGB(1, 1, 1));
    return im;
  }

  /** On a town pavement. */
  private paved(x: number, z: number): boolean {
    for (const w of this.map.walks) {
      const r = this.map.roads[w.road]!;
      for (let i = w.i0; i <= w.i1; i += 2) {
        const k = i % r.n;
        const dx = x - r.x[k]!,
          dz = z - r.z[k]!;
        if (Math.abs(dx * r.tx[k]! + dz * r.tz[k]!) < 5 && Math.abs(-dx * r.tz[k]! + dz * r.tx[k]!) < r.halfW + 5.5) return true;
      }
    }
    return false;
  }

  /** Tufts (or stones, scale < 0) of one 12 m cell: x, y, z, scale, rotation, tint. */
  private cell(cx: number, cz: number): Float32Array {
    const key = `${cx},${cz}`;
    const old = this.cells.get(key);
    if (old) return old;
    if (this.cells.size > 900) this.cells.clear();
    const { hf, def } = this.map;
    const desert = def.id === 'redmesa';
    const rnd = mulberry(((cx * 73856093) ^ (cz * 19349663)) >>> 0);
    const out: number[] = [];
    const n = Math.round((desert ? 14 : 70) * this.density);
    for (let i = 0; i < n; i++) {
      const x = (cx + rnd()) * 12,
        z = (cz + rnd()) * 12,
        s = rnd(),
        r = rnd() * 6.28;
      const sf = hf.surfaceAt(x, z);
      if (desert ? sf === Surf.Asphalt || sf === Surf.Rock || sf === Surf.Concrete : sf !== Surf.Grass) continue;
      const ix = Math.round((x - hf.x0) / hf.cell),
        iz = Math.round((z - hf.z0) / hf.cell);
      if (!desert && this.paved(x, z)) continue;
      if (desert && this.map.roadDist[iz * (hf.n + 1) + ix]! < 8) continue;
      const y = hf.height(x, z);
      if (y < hf.water + 0.4) continue;
      const m = macroNoise(x, z);
      if (desert) out.push(x, y, z, i % 3 ? -(0.12 + s * s * 0.55) : 0.55 + s * 0.6, r, m);
      // Longer where the ground is lush.
      else out.push(x, y, z, (0.5 + s * 0.75) * (1.15 - 0.45 * m), r, m);
    }
    const a = Float32Array.from(out);
    this.cells.set(key, a);
    return a;
  }

  update(cams: THREE.Vector3[], dt: number): void {
    this.uTime.value += dt;
    const moved = cams.length !== this.last.length || cams.some((c, i) => c.distanceToSquared(this.last[i]!) > 100);
    if (moved) {
      this.last = cams.map((c) => c.clone());
      const R = this.uNear.value + 14;
      const n = [0, 0, 0, 0];
      const seen = new Set<number>();
      for (const c of cams)
        for (let tx = Math.floor((c.x - R) / TILE); tx <= Math.floor((c.x + R) / TILE); tx++)
          for (let tz = Math.floor((c.z - R) / TILE); tz <= Math.floor((c.z + R) / TILE); tz++) {
            const k = tx * 1000 + tz;
            if (seen.has(k)) continue;
            seen.add(k);
            for (const i of this.tiles.get(k) ?? []) {
              const t = this.map.trees[i]!;
              const im = this.near[t.kind]!;
              if (n[t.kind]! >= 700 || !cams.some((q) => (q.x - t.x) ** 2 + (q.z - t.z) ** 2 < R * R)) continue;
              im.setMatrixAt(n[t.kind]!, this.matrix(i, M));
              im.setColorAt(n[t.kind]!, this.hue(i, t.kind, COL));
              n[t.kind]!++;
            }
          }
      this.near.forEach((im, k) => {
        im.count = n[k]!;
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      });
    }
    // Grass cells.
    const desert = this.map.def.id === 'redmesa';
    const R = desert ? 60 : 46;
    const key = cams.map((c) => `${Math.floor(c.x / 6)},${Math.floor(c.z / 6)}`).join('|');
    if (key === this.grassKey || (!this.density && this.grass.count === 0 && !this.stones)) return;
    this.grassKey = key;
    let n = 0,
      st = 0;
    const seen = new Set<string>();
    for (const c of cams)
      for (let cx = Math.floor((c.x - R) / 12); cx <= Math.floor((c.x + R) / 12); cx++)
        for (let cz = Math.floor((c.z - R) / 12); cz <= Math.floor((c.z + R) / 12); cz++) {
          const id = `${cx},${cz}`;
          if (seen.has(id) || Math.hypot((cx + 0.5) * 12 - c.x, (cz + 0.5) * 12 - c.z) > R + 9) continue;
          seen.add(id);
          const a = this.cell(cx, cz);
          for (let i = 0; i < a.length; i += 6) {
            const s = a[i + 3]!,
              m = a[i + 5]!;
            Q.setFromAxisAngle(UP, a[i + 4]!);
            if (s < 0) {
              if (!this.stones || st >= 1400) continue;
              this.stones.setMatrixAt(st++, M.compose(P.set(a[i]!, a[i + 1]!, a[i + 2]!), Q, S.setScalar(-s)));
              continue;
            }
            if (n >= 9000) continue;
            this.grass.setMatrixAt(n, M.compose(P.set(a[i]!, a[i + 1]!, a[i + 2]!), Q, S.set(1.05 * s, s * (desert ? 0.9 : 0.8), 1.05 * s)));
            // The ground's own green, lit from above.
            if (desert) COL.setRGB(0.92, 0.66, 0.4);
            else COL.setRGB(0.2 + 0.2 * m, 0.25 + 0.13 * m, 0.13 + 0.08 * m);
            this.grass.setColorAt(n++, COL);
          }
        }
    this.grass.count = n;
    this.grass.instanceMatrix.needsUpdate = true;
    this.grass.instanceColor!.needsUpdate = true;
    if (this.stones) {
      this.stones.count = st;
      this.stones.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of [...this.near, ...this.far, this.grass, this.stones]) {
      if (!m) continue;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      (m.userData.rt as THREE.WebGLRenderTarget | undefined)?.dispose();
      m.dispose();
    }
  }
}
const M = new THREE.Matrix4(),
  P = new THREE.Vector3(),
  S = new THREE.Vector3(),
  Q = new THREE.Quaternion(),
  UP = new THREE.Vector3(0, 1, 0),
  COL = new THREE.Color();
