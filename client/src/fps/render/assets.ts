import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WEAPONS } from '../sim/weapons';
import { BACKDROP_MODELS } from './backdrop';
import { GENERATED } from './props3d';
import { loadSurfaces } from './textures';

/** Loads and caches the Zero Hour models (meshopt GLBs from tools/zh-assets.mjs and tools/fps-assets.mjs). */
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<GLTF>>();
const ready = new Map<string, GLTF>();

export function load(name: string): Promise<GLTF> {
  let p = cache.get(name);
  const build = GENERATED[name];
  if (!p && build) {
    // Built from the scanned surfaces (render/props3d.ts) rather than downloaded.
    p = loadSurfaces().then(() => {
      const scene = build();
      scene.traverse((n) => {
        const m = n as THREE.Mesh;
        if (m.isMesh) m.geometry.userData.cached = true;
      });
      const g = { scene, scenes: [scene], animations: [], cameras: [], asset: {}, parser: null, userData: {} } as unknown as GLTF;
      ready.set(name, g);
      return g;
    });
    cache.set(name, p);
  }
  if (!p) {
    p = loader.loadAsync(`/assets/fps/${name}.glb`).then((g) => {
      if (/^(wpn|att)-/.test(name)) toMetres(g.scene);
      if (/^wpn-.*-lod$/.test(name)) g.scene.userData.merged = true;
      // Clones share this geometry for the page lifetime: mark it so per-match cleanup leaves it alone.
      g.scene.traverse((n) => {
        const m = n as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.userData.cached = true;
        // Transmissive glass makes three render the whole scene a second time: plain see-through glass instead.
        const glass = m.material as THREE.MeshPhysicalMaterial;
        if (glass.transmission > 0) {
          glass.transmission = 0;
          glass.transparent = true;
          glass.opacity = 0.3;
          glass.depthWrite = false;
        }
      });
      ready.set(name, g);
      return g;
    });
    cache.set(name, p);
  }
  return p;
}

/** Undo the file's quantisation: plain metres in one space, so the finish shaders and the moving parts share real units. */
function toMetres(scene: THREE.Object3D): void {
  scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  scene.traverse((n) => void ((n as THREE.Mesh).isMesh && meshes.push(n as THREE.Mesh)));
  for (const m of meshes) {
    for (const key of ['position', 'normal'] as const) {
      const a = m.geometry.getAttribute(key);
      if (!a) continue;
      const f = new Float32Array(a.count * 3);
      for (let i = 0; i < a.count; i++) {
        f[i * 3] = a.getX(i);
        f[i * 3 + 1] = a.getY(i);
        f[i * 3 + 2] = a.getZ(i);
      }
      m.geometry.setAttribute(key, new THREE.BufferAttribute(f, 3));
    }
    m.geometry.applyMatrix4(m.matrixWorld);
    m.geometry.computeBoundingSphere();
    m.geometry.computeBoundingBox();
  }
  scene.traverse((n) => {
    n.position.set(0, 0, 0);
    n.quaternion.identity();
    n.scale.set(1, 1, 1);
  });
}

export function loaded(name: string): GLTF | undefined {
  return ready.get(name);
}

/** The soldier (body + the clips it plays), first-person arms, attachments and equipment. */
export const KIT = ['soldier', 'soldier-op', 'arms', 'att-reddot', 'att-holo', 'att-acog', 'att-suppressor', 'att-vgrip', 'att-laser', 'att-frag', 'att-knife', 'att-frag-lod'];

/** Everything a match needs. */
export async function preload(props: string[], onProgress?: (f: number) => void): Promise<void> {
  const guns = [...new Set(WEAPONS.map((w) => w.model))];
  const names = [...KIT, ...guns, ...guns.map((g) => `${g}-lod`), ...new Set([...props, ...BACKDROP_MODELS])];
  let done = 0;
  // Surfaces first: the generated props are made of them.
  await loadSurfaces();
  await Promise.all(
    names.map((n) =>
      load(n)
        .catch(() => undefined)
        .finally(() => onProgress?.(++done / names.length)),
    ),
  );
}

/** A static clone (shared geometry, own materials when tinting). */
export function cloneModel(name: string, tint?: string, gritty = 0): THREE.Group {
  const g = ready.get(name);
  if (!g) return new THREE.Group();
  const o = g.scene.clone(true) as THREE.Group;
  if (tint || gritty) {
    const col = tint ? new THREE.Color(tint) : null;
    o.traverse((n) => {
      const m = n as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = (Array.isArray(m.material) ? m.material : [m.material]).map((src) => {
        const mat = (src as THREE.MeshStandardMaterial).clone();
        if (col && isPaint(mat)) mat.color.copy(col);
        if (gritty) {
          // Desaturate the toon colours a little for a grittier look.
          const hsl = { h: 0, s: 0, l: 0 };
          mat.color.getHSL(hsl);
          mat.color.setHSL(hsl.h, hsl.s * (1 - gritty * 0.5), hsl.l * (1 - gritty * 0.15));
          mat.roughness = Math.min(1, (mat.roughness ?? 0.8) + 0.15);
        }
        return mat;
      });
      m.material = Array.isArray(m.material) ? mats : mats[0]!;
    });
  }
  o.traverse((n) => {
    if ((n as THREE.Mesh).isMesh) {
      n.castShadow = !n.userData.noShadow;
      n.receiveShadow = true;
    }
  });
  return o;
}

/** The dominant (most saturated, largest) colour of a prop is its "paint". */
function isPaint(m: THREE.MeshStandardMaterial): boolean {
  const hsl = { h: 0, s: 0, l: 0 };
  m.color.getHSL(hsl);
  return hsl.s > 0.35 && hsl.l > 0.12 && hsl.l < 0.8;
}

export interface SoldierRig {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  clips: Map<string, THREE.AnimationClip>;
  bones: Record<string, THREE.Bone>;
  /** Full-detail body, and the light one for distance. */
  body: THREE.Object3D;
  low: THREE.Object3D | null;
  height: number;
}

export const TEAM_LOOK = [
  // Coalition (blue team): dark urban camo.
  { body: '#5d6b7a', dark: '#2a323b', accent: '#5b8bd4', camo: ['#2d3339', '#565e66'] },
  // Militia (red team): desert tan.
  { body: '#a48c62', dark: '#5a4a32', accent: '#d45b4b', camo: ['#58482e', '#927f5c'] },
] as const;

/**
 * The soldier and the first-person arms are many materials on one body. They draw as ONE mesh: each vertex carries its
 * material's index and the shader looks the finish up, adds two-tone camouflage to the cloth and helmet cover, weave,
 * seams from the baked occlusion, and mud on the boots and knees.
 */
const PARTS = ['uniform', 'gear', 'webbing', 'boot', 'glove', 'guard', 'helmet', 'mask', 'skinface', 'lens', 'hard', 'patch'];
const LOOK: Array<Record<string, [string, number]>> = [
  // Coalition: blue-grey urban, black kit.
  { uniform: ['#434a51', 0.92], gear: ['#2c333b', 0.9], webbing: ['#1e2328', 0.95], boot: ['#26241f', 0.7], glove: ['#25282c', 0.82], guard: ['#17191b', 0.78], helmet: ['#3c434a', 0.72], mask: ['#23282e', 0.95], skinface: ['#a9785a', 0.6], lens: ['#0d1420', 0.08], hard: ['#16181a', 0.45], patch: ['#4f8fe6', 0.8] },
  // Militia: sand and brown, tan kit.
  { uniform: ['#7d6b4b', 0.92], gear: ['#5b4a31', 0.9], webbing: ['#43371f', 0.95], boot: ['#4a3824', 0.75], glove: ['#3a3227', 0.82], guard: ['#231f19', 0.78], helmet: ['#716144', 0.75], mask: ['#4c4030', 0.95], skinface: ['#9a6b4c', 0.6], lens: ['#1c120a', 0.08], hard: ['#1c1a17', 0.45], patch: ['#e0503c', 0.8] },
];
const BODY_GLSL = `varying vec3 vClP; varying float vClM;
uniform vec3 clCol[12]; uniform float clRough[12]; uniform vec3 clA; uniform vec3 clB; uniform float clK;
float clHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float clNoise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(clHash(i), clHash(i + vec3(1,0,0)), f.x), mix(clHash(i + vec3(0,1,0)), clHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(clHash(i + vec3(0,0,1)), clHash(i + vec3(1,0,1)), f.x), mix(clHash(i + vec3(0,1,1)), clHash(i + vec3(1,1,1)), f.x), f.y), f.z); }`;
function bodyMaterial(team: 0 | 1, wear: THREE.Texture | null, k: number, close: boolean): THREE.MeshStandardMaterial {
  const look = LOOK[team]!;
  const mat = new THREE.MeshStandardMaterial({ color: '#fff', roughness: 0.9, metalness: 0, aoMap: wear });
  mat.name = 'soldier';
  const u = {
    clCol: { value: PARTS.map((p) => new THREE.Color(look[p]![0])) }, clRough: { value: PARTS.map((p) => look[p]![1]) },
    clA: { value: new THREE.Color(TEAM_LOOK[team].camo[0]) }, clB: { value: new THREE.Color(TEAM_LOOK[team].camo[1]) }, clK: { value: k },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aMat; varying vec3 vClP; varying float vClM;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvClP = position; vClM = aMat;');
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', `${BODY_GLSL}\nvoid main() {`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  int clM = int(vClM + 0.5);
  vec3 clP = vClP * clK;
  diffuseColor.rgb = clCol[clM];
  float clRg = clRough[clM];
  if (clM == 0 || clM == 6) {
    float a = smoothstep(0.52, 0.56, clNoise(clP * 7.6 + vec3(3.7)) * 0.7 + clNoise(clP * 19.0) * 0.3);
    float b = smoothstep(0.6, 0.64, clNoise(clP * 10.8 + vec3(11.3)) * 0.65 + clNoise(clP * 23.0 + vec3(5.0)) * 0.35);
    diffuseColor.rgb = mix(mix(diffuseColor.rgb, clA, a), clB, b * (1.0 - a));
  }
  bool clCloth = clM < 3 || clM == 4 || clM == 6 || clM == 7;
  ${close ? 'if (clCloth) { vec3 w = clP * 1500.0; diffuseColor.rgb *= 0.9 + 0.1 * sin(w.x + w.z) * sin(w.y); }' : ''}
  diffuseColor.rgb *= 0.86 + 0.24 * clNoise(clP * (clCloth ? 95.0 : 40.0));
#ifdef USE_AOMAP
  vec3 clW = texture2D(aoMap, vAoMapUv).rgb;
  diffuseColor.rgb *= (0.45 + 0.55 * clW.r) * mix(1.0, 0.72, clW.b);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.5 + 0.02, clW.g * 0.5);
#endif`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = clamp(clRg * (0.88 + 0.24 * clNoise(clP * 60.0)), 0.06, 1.0);');
  };
  mat.customProgramCacheKey = () => `zhbody${close ? 1 : 0}`;
  return mat;
}

interface BodyTemplate {
  scene: THREE.Group;
  mats: THREE.MeshStandardMaterial[];
}
const bodies = new Map<string, BodyTemplate>();
/** Merge a skinned GLB's materials into one mesh per body (each primitive's material becomes a vertex attribute). */
function bodyTemplate(name: string): BodyTemplate | null {
  let t = bodies.get(name);
  if (t) return t;
  const g = ready.get(name);
  if (!g) return null;
  const groups = new Map<THREE.Object3D, THREE.SkinnedMesh[]>();
  g.scene.traverse((n) => {
    const m = n as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    const key = (m.parent as THREE.Group).isGroup && m.parent!.children.every((c) => (c as THREE.SkinnedMesh).isSkinnedMesh) ? m.parent! : m;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  });
  let wear: THREE.Texture | null = null;
  let k = 1;
  for (const [key, list] of groups) {
    const geos = list.map((m) => {
      const src = m.material as THREE.MeshStandardMaterial;
      wear ??= src.aoMap;
      const geo = new THREE.BufferGeometry();
      for (const a of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) geo.setAttribute(a, m.geometry.getAttribute(a));
      geo.setIndex(m.geometry.index);
      geo.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(geo.getAttribute('position').count).fill(Math.max(0, PARTS.indexOf(src.name))), 1));
      return geo;
    });
    const merged = mergeGeometries(geos)!;
    merged.computeBoundingBox();
    const size = merged.boundingBox!.getSize(new THREE.Vector3());
    // Pattern scale: the T-pose is about 1.8 m across the arms.
    k = 1.8 / Math.max(size.x, size.y, size.z);
    merged.userData.cached = true;
    const first = list[0]!;
    const mesh = new THREE.SkinnedMesh(merged, first.material);
    mesh.name = /low/i.test(key.name + first.name) ? 'low' : 'body';
    mesh.bind(first.skeleton, first.bindMatrix);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const parent = key === first ? first.parent! : key.parent!;
    for (const m of list) m.removeFromParent();
    if (key !== first) key.removeFromParent();
    parent.add(mesh);
  }
  t = { scene: g.scene, mats: [bodyMaterial(0, wear, k, name === 'arms'), bodyMaterial(1, wear, k, name === 'arms')] };
  bodies.set(name, t);
  return t;
}

/** The first-person arms (facing −z, like a camera). Null until loaded. */
export function armsRig(team: 0 | 1): { root: THREE.Group; bones: Record<string, THREE.Bone> } | null {
  const t = bodyTemplate('arms');
  if (!t) return null;
  const inner = cloneSkinned(t.scene) as THREE.Group;
  inner.rotation.y = Math.PI;
  const root = new THREE.Group();
  root.add(inner);
  const bones: Record<string, THREE.Bone> = {};
  inner.traverse((n) => {
    if ((n as THREE.Bone).isBone) bones[n.name] = n as THREE.Bone;
    if ((n as THREE.Mesh).isMesh) {
      (n as THREE.Mesh).material = t.mats[team]!;
      n.castShadow = false;
    }
  });
  return { root, bones };
}

/** The soldier's clips, retargeted: only the hips and feet keep their translations (the body has its own proportions), and the arms are solved onto the weapon except while dying. */
let clipCache: Map<string, THREE.AnimationClip> | null = null;
function soldierClips(): Map<string, THREE.AnimationClip> {
  if (clipCache) return clipCache;
  clipCache = new Map();
  for (const src of ready.get('soldier')!.animations) {
    const dying = src.name === 'Death';
    const tracks = src.tracks.filter((t) => {
      const [bone, prop] = t.name.split('.') as [string, string];
      if (prop === 'scale' || /^(Index|Middle|Ring|Pinky|Thumb)/.test(bone)) return false;
      if (!dying && /^(UpperArm|LowerArm|Wrist)/.test(bone)) return false;
      return prop !== 'position' || /^(Root|Body|Hips|Foot|PT)/.test(bone);
    });
    clipCache.set(src.name, new THREE.AnimationClip(src.name, src.duration, tracks));
  }
  return clipCache;
}

/** Rig height (the skinned bounds walk every vertex: measure once). */
let rigHeight = 0;

/** A skinned soldier for third-person use. */
export function soldierRig(team: 0 | 1): SoldierRig {
  const t = bodyTemplate('soldier-op')!;
  const root = cloneSkinned(t.scene) as THREE.Group;
  const bones: Record<string, THREE.Bone> = {};
  let body: THREE.Object3D | null = null;
  let low: THREE.Object3D | null = null;
  root.traverse((n) => {
    if ((n as THREE.Bone).isBone) bones[n.name] = n as THREE.Bone;
    if (!(n as THREE.Mesh).isMesh) return;
    (n as THREE.Mesh).material = t.mats[team]!;
    if (n.name === 'low') low = n;
    else body = n;
  });
  if (!rigHeight) {
    const box = new THREE.Box3().setFromObject(root);
    rigHeight = box.max.y - box.min.y || 1.8;
  }
  return { root, mixer: new THREE.AnimationMixer(root), clips: soldierClips(), bones, body: body!, low, height: rigHeight };
}

/** A far-away gun: the light model as one mesh with vertex colours. */
const lods = new Map<string, THREE.Mesh>();
export function lodGun(model: string): THREE.Object3D {
  let t = lods.get(model);
  if (!t) {
    const g = ready.get(`${model}-lod`);
    if (!g) return cloneModel(model);
    const geos: THREE.BufferGeometry[] = [];
    g.scene.traverse((n) => {
      const m = n as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      const src = m.geometry;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', src.getAttribute('position'));
      geo.setAttribute('normal', src.getAttribute('normal'));
      const n3 = src.getAttribute('position').count;
      const col = new Float32Array(n3 * 3);
      for (let i = 0; i < n3; i++) mat.color.toArray(col, i * 3);
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setIndex(src.index);
      geos.push(geo);
    });
    const merged = mergeGeometries(geos)!;
    merged.userData.cached = true;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.45 });
    mat.name = 'poly';
    t = new THREE.Mesh(merged, mat);
    t.castShadow = t.receiveShadow = true;
    lods.set(model, t);
  }
  return t.clone();
}

/** Gun model info: muzzle position and sight height in model units. */
export interface GunInfo {
  min: THREE.Vector3;
  max: THREE.Vector3;
}
const gunInfo = new Map<string, GunInfo>();
export function gunBounds(model: string): GunInfo {
  let i = gunInfo.get(model);
  if (!i) {
    const g = ready.get(model);
    const box = g ? new THREE.Box3().setFromObject(g.scene) : new THREE.Box3(new THREE.Vector3(-1, -0.5, -0.2), new THREE.Vector3(3, 0.8, 0.2));
    i = { min: box.min.clone(), max: box.max.clone() };
    gunInfo.set(model, i);
  }
  return i;
}

export { cloneSkinned };
