import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { SURFACES, U } from './surface';

/** Everything Blender made for Windfall, loaded once and shared by every match. */
const DIR = '/assets/windfall/';
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
export const kit = new Map<string, THREE.BufferGeometry[]>();
/** Per plant: detail levels, each split into bark and leaf (rocks have only bark). */
export const nature = new Map<string, Array<{ bark: THREE.BufferGeometry | null; leaf: THREE.BufferGeometry | null }>>();
export const bodies: Array<{ gltf: GLTF; n: THREE.Texture; m: THREE.Texture }> = [];
export let leaves: THREE.Texture;

/** Undo quantisation, so a geometry stands on its own and can be instanced. */
function plain(mesh: THREE.Mesh): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), src = mesh.geometry;
  for (const n of Object.keys(src.attributes)) {
    const a = src.getAttribute(n), name = n, out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  if (src.index) g.setIndex(src.index.clone());
  mesh.updateWorldMatrix(true, false);
  g.applyMatrix4(mesh.matrixWorld);
  g.computeBoundingSphere();
  return g;
}
async function pixels(url: string, size: number): Promise<Uint8ClampedArray> {
  const b = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = new OffscreenCanvas(size, size), x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(b, 0, 0, size, size);
  b.close();
  return x.getImageData(0, 0, size, size).data;
}
function array(data: Uint8Array, size: number, srgb: boolean, aniso: number): THREE.DataArrayTexture {
  const t = new THREE.DataArrayTexture(data as Uint8Array<ArrayBuffer>, size, size, SURFACES.length);
  t.format = THREE.RGBAFormat;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
async function picture(file: string, srgb: boolean): Promise<THREE.Texture> {
  const t = await new THREE.TextureLoader().loadAsync(DIR + file);
  t.flipY = false;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export const LOOKS = ['kitewright', 'marigold', 'squallwarden'] as const;

export async function loadLibrary(tick: () => void): Promise<void> {
  const A = 1024, B = 512, col = new Uint8Array(A * A * 4 * SURFACES.length), det = new Uint8Array(B * B * 4 * SURFACES.length);
  const jobs: Promise<unknown>[] = SURFACES.map(async (s, l) => {
    const [c, h, n, r] = await Promise.all([pixels(`${DIR}${s}-c.webp`, A), pixels(`${DIR}${s}-r.webp`, A), pixels(`${DIR}${s}-n.webp`, B), pixels(`${DIR}${s}-r.webp`, B)]);
    for (let i = 0, o = l * A * A * 4; i < A * A * 4; i += 4) { col[o + i] = c[i]!; col[o + i + 1] = c[i + 1]!; col[o + i + 2] = c[i + 2]!; col[o + i + 3] = h[i + 1]!; }
    for (let i = 0, o = l * B * B * 4; i < B * B * 4; i += 4) { det[o + i] = n[i]!; det[o + i + 1] = n[i + 1]!; det[o + i + 2] = n[i + 2]!; det[o + i + 3] = r[i]!; }
    let q = 0;
    const mean = [0, 0, 0];
    for (let i = 0; i < A * A * 4; i += 4 * 97) { for (let k = 0; k < 3; k++) mean[k]! += Math.pow(c[i + k]! / 255, 2.2); q++; }
    U.avg.value[l]!.set(mean[0]! / q, mean[1]! / q, mean[2]! / q);
    tick();
  });
  jobs.push(loader.loadAsync(`${DIR}kit.glb`).then((g) => {
    g.scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const [n, l] = m.name.split('-') as [string, string]; const list = kit.get(n) ?? []; list[Number(l)] = plain(m); kit.set(n, list); });
    tick();
  }), loader.loadAsync(`${DIR}nature.glb`).then((g) => {
    g.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const name = /-/.test(m.name) ? m.name : m.parent!.name, [n, l] = name.replace(/_\d+$/, '').split('-') as [string, string], list = nature.get(n) ?? [];
      const e = (list[Number(l[0])] ??= { bark: null, leaf: null });
      if ((m.material as THREE.Material).name === 'leaf') e.leaf = plain(m); else e.bark = plain(m);
      nature.set(n, list);
    });
    tick();
  }), picture('leaves-c.webp', true).then((t) => { leaves = t; tick(); }), ...LOOKS.map(async (l, i) => {
    const [gltf, n, m] = await Promise.all([loader.loadAsync(`${DIR}${l}.glb`), picture(`${l}-n.webp`, false), picture(`${l}-m.webp`, false)]);
    bodies[i] = { gltf, n, m };
    tick();
  }));
  await Promise.all(jobs);
  U.tC.value = array(col, A, true, 8);
  U.tD.value = array(det, B, false, 4);
}
export const LIBRARY_STEPS = SURFACES.length + 3 + LOOKS.length;
