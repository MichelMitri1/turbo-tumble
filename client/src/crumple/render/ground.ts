/**
 * Ground materials: terrain, concrete aprons, road surfaces, kerbs and paint. The photo textures
 * only supply grain (each is divided by its own average colour), so tints, wear and joints decide
 * the look, and every lookup is broken up so the tiling does not show from a moving car.
 */
import * as THREE from 'three';
import type { YardKind } from '../world/kit';
import type { Biome, BuiltMap } from '../world/mapgen';

const texCache = new Map<string, THREE.Texture>();
export function tex(name: string, srgb = true): THREE.Texture {
  const key = name + srgb;
  let t = texCache.get(key);
  if (!t) {
    // '+name': one of this game's own ground scans.
    t = new THREE.TextureLoader().load(name[0] === '+' ? `/assets/crumple/world/${name.slice(1)}.webp` : `/assets/fps/tex/${name}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    texCache.set(key, t);
  }
  return t;
}

// ------------------------------------------------------------------ tileable noise
const N = 256;
let noiseData: Float32Array | null = null;
let noiseTex: THREE.DataTexture | null = null;
/** Four channels of tileable value noise, coarse to fine, 0 … 1. */
function noise(): Float32Array {
  if (noiseData) return noiseData;
  const out = new Float32Array(N * N * 4);
  let seed = 7;
  const rnd = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  [4, 9, 23, 64].forEach((base, ch) => {
    let amp = 0.55,
      sum = 0;
    for (let o = 0, f = base; o < 3 && f <= 128; o++, f *= 2) {
      const g = Float32Array.from({ length: f * f }, rnd);
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          const u = (x / N) * f,
            v = (y / N) * f;
          const i = Math.floor(u),
            j = Math.floor(v);
          const s = (u - i) ** 2 * (3 - 2 * (u - i)),
            t = (v - j) ** 2 * (3 - 2 * (v - j));
          const q = (a: number, b: number) => g[((j + b) % f) * f + ((i + a) % f)]!;
          out[(y * N + x) * 4 + ch]! += amp * ((q(0, 0) * (1 - s) + q(1, 0) * s) * (1 - t) + (q(0, 1) * (1 - s) + q(1, 1) * s) * t);
        }
      sum += amp;
      amp *= 0.5;
    }
    for (let k = 0; k < N * N; k++) out[k * 4 + ch] = Math.max(0, Math.min(1, (out[k * 4 + ch]! / sum - 0.5) * 1.7 + 0.5));
  });
  return (noiseData = out);
}
export function noiseTexture(): THREE.DataTexture {
  if (noiseTex) return noiseTex;
  const t = new THREE.DataTexture(Uint8Array.from(noise(), (v) => Math.round(v * 255)), N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return (noiseTex = t);
}
/** The coarse channel at a world position, as the terrain shader reads it (grass colours match). */
export function macroNoise(x: number, z: number): number {
  const d = noise();
  const u = ((((x / 190) % 1) + 1) % 1) * N,
    v = ((((z / 190) % 1) + 1) % 1) * N;
  return d[((Math.floor(v) % N) * N + (Math.floor(u) % N)) * 4]!;
}

const LIB = /* glsl */ `
float sq(float x) { return x * x; }
uniform sampler2D tNoise;
varying vec3 vWPos;
// Two shifted copies blended by slow noise: no visible repeat (after I. Quilez).
vec4 noTile(sampler2D t, vec2 uv, vec2 dx, vec2 dy, float k) {
  float l = k * 8.0, i = floor(l), f = l - i;
  vec4 a = textureGrad(t, uv + sin(vec2(3.0, 7.0) * i), dx, dy);
  vec4 b = textureGrad(t, uv + sin(vec2(3.0, 7.0) * (i + 1.0)), dx, dy);
  return mix(a, b, smoothstep(0.2, 0.8, f - 0.1 * dot(a.rgb - b.rgb, vec3(1.0))));
}
vec3 mean(sampler2D t) { return max(textureLod(t, vec2(0.5), 12.0).rgb, vec3(0.004)); }
// Grain of a texture around 1.
vec3 grain(sampler2D t, vec2 uv, vec2 dx, vec2 dy, float k) { return noTile(t, uv, dx, dy, k).rgb / mean(t); }
vec3 bumpXZ = vec3(0.0);
`;
const NORMAL = /* glsl */ `#include <normal_fragment_maps>
normal = normalize(normal + mat3(viewMatrix) * bumpXZ);`;

type Patch = (sh: { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> }) => void;
function custom(params: THREE.MeshStandardMaterialParameters, key: string, uniforms: Record<string, THREE.IUniform>, o: { vHead?: string; vMain?: string; fHead?: string; color: string; rough?: string }, more?: Patch): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial(params);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, { tNoise: { value: noiseTexture() } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\n${o.vHead ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;\n${o.vMain ?? ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${LIB}\n${o.fHead ?? ''}`)
      .replace('#include <map_fragment>', o.color)
      .replace('#include <normal_fragment_maps>', NORMAL);
    if (o.rough) sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${o.rough}`);
    more?.(sh);
  };
  m.customProgramCacheKey = () => `cz-${key}`;
  return m;
}
const T = (name: string, srgb = true) => ({ value: tex(name, srgb) });

// ------------------------------------------------------------------ terrain
interface Look {
  /** Grass, dirt, bedrock, fourth ground (sand or snow), floor under trees. */
  tex: [string, string, string, string, string];
  grass: [string, string];
  dirt: [string, string];
  stones: [string, string];
  cliff: [string, string];
  fourth: [string, string];
  floor: [string, string];
}
const v3 = (a: number, b: number, c: number) => `vec3(${a.toFixed(4)}, ${b.toFixed(4)}, ${c.toFixed(4)})`;
const LOOKS: Record<Biome, Look> = {
  green: { tex: ['+meadow', 'dirt', '+crag', '+beach', '+forest'], grass: [v3(0.058, 0.082, 0.02), v3(0.16, 0.148, 0.052)], dirt: [v3(0.125, 0.092, 0.058), v3(0.21, 0.165, 0.11)], stones: [v3(0.17, 0.155, 0.135), v3(0.27, 0.25, 0.22)], cliff: [v3(0.13, 0.115, 0.1), v3(0.26, 0.235, 0.205)], fourth: [v3(0.26, 0.215, 0.145), v3(0.36, 0.31, 0.22)], floor: [v3(0.07, 0.055, 0.03), v3(0.115, 0.092, 0.05)] },
  alpine: { tex: ['+meadow', '+leafy', '+crag', 'snow', '+forest'], grass: [v3(0.05, 0.078, 0.02), v3(0.125, 0.128, 0.044)], dirt: [v3(0.115, 0.088, 0.055), v3(0.19, 0.15, 0.1)], stones: [v3(0.16, 0.15, 0.135), v3(0.26, 0.245, 0.22)], cliff: [v3(0.105, 0.1, 0.095), v3(0.25, 0.24, 0.225)], fourth: [v3(0.24, 0.2, 0.14), v3(0.34, 0.295, 0.21)], floor: [v3(0.062, 0.046, 0.026), v3(0.105, 0.08, 0.044)] },
  city: { tex: ['+meadow', 'dirt', '+crag', '+beach', '+leafy'], grass: [v3(0.055, 0.088, 0.022), v3(0.125, 0.135, 0.045)], dirt: [v3(0.13, 0.105, 0.075), v3(0.2, 0.17, 0.125)], stones: [v3(0.17, 0.16, 0.145), v3(0.25, 0.24, 0.22)], cliff: [v3(0.12, 0.115, 0.105), v3(0.25, 0.235, 0.215)], fourth: [v3(0.3, 0.255, 0.18), v3(0.42, 0.365, 0.27)], floor: [v3(0.085, 0.066, 0.038), v3(0.13, 0.1, 0.055)] },
  desert: { tex: ['+playa', '+redsand', '+strata', 'sand', '+redsand'], grass: [v3(0.47, 0.34, 0.225), v3(0.6, 0.46, 0.33)], dirt: [v3(0.31, 0.142, 0.072), v3(0.43, 0.232, 0.128)], stones: [v3(0.34, 0.165, 0.09), v3(0.48, 0.29, 0.18)], cliff: [v3(0.25, 0.092, 0.048), v3(0.5, 0.265, 0.15)], fourth: [v3(0.43, 0.24, 0.13), v3(0.58, 0.38, 0.225)], floor: [v3(0.27, 0.14, 0.075), v3(0.34, 0.19, 0.105)] },
  coast: { tex: ['+meadow', '+pebbles', '+limestone', '+beach', '+leafy'], grass: [v3(0.105, 0.108, 0.036), v3(0.235, 0.2, 0.088)], dirt: [v3(0.24, 0.195, 0.135), v3(0.36, 0.3, 0.215)], stones: [v3(0.3, 0.265, 0.21), v3(0.42, 0.38, 0.31)], cliff: [v3(0.3, 0.235, 0.165), v3(0.5, 0.43, 0.34)], fourth: [v3(0.44, 0.36, 0.25), v3(0.56, 0.48, 0.35)], floor: [v3(0.115, 0.092, 0.05), v3(0.18, 0.145, 0.082)] },
  winter: { tex: ['+snow', '+forest', '+crag', '+snow', '+snow'], grass: [v3(0.66, 0.7, 0.78), v3(0.8, 0.83, 0.88)], dirt: [v3(0.19, 0.17, 0.15), v3(0.5, 0.5, 0.52)], stones: [v3(0.3, 0.3, 0.31), v3(0.52, 0.53, 0.56)], cliff: [v3(0.075, 0.078, 0.086), v3(0.2, 0.2, 0.21)], fourth: [v3(0.7, 0.74, 0.81), v3(0.84, 0.87, 0.92)], floor: [v3(0.5, 0.53, 0.58), v3(0.66, 0.69, 0.74)] },
};

export function terrainMaterial(map: BuiltMap): THREE.MeshStandardMaterial {
  const b = map.def.biome,
    L = LOOKS[b],
    desert = b === 'desert',
    snowy = b === 'winter',
    peaks = b === 'alpine';
  const mixc = (c: [string, string], t: string) => `mix(${c[0]}, ${c[1]}, ${t})`;
  return custom(
    { roughness: 0.96, metalness: 0 },
    `terrain-${b}`,
    {
      tGrass: T(L.tex[0]), tDirt: T(L.tex[1]), tRock: T(L.tex[2]), tFourth: T(L.tex[3]), tFloor: T(L.tex[4]), tStones: T('gravel'),
      nGrass: T(L.tex[0][0] === '+' ? `${L.tex[0]}_n` : 'grass_n', false), nStones: T('gravel_n', false), nFourth: T(L.tex[3][0] === '+' ? `${L.tex[3]}_n` : 'sand_n', false),
    },
    {
      vHead: 'attribute vec4 splat;\nattribute float wood;\nvarying vec4 vSplat;\nvarying vec3 vWNor;\nvarying float vWood;',
      vMain: 'vSplat = splat;\nvWNor = normal;\nvWood = wood;',
      fHead: 'uniform sampler2D tGrass, tDirt, tRock, tFourth, tFloor, tStones, nGrass, nStones, nFourth;\nvarying vec4 vSplat;\nvarying vec3 vWNor;\nvarying float vWood;',
      color: /* glsl */ `{
        vec2 p = vWPos.xz, dx = dFdx(p), dy = dFdy(p);
        float dist = length(vWPos - cameraPosition);
        float n1 = texture2D(tNoise, p / 190.0).r, n2 = texture2D(tNoise, p / 61.0).g, n3 = texture2D(tNoise, p / 17.0).b;
        // Ragged edges between ground types instead of a soft ramp.
        // (Clamped: at the edge of a triangle the weights can come out a hair below zero, and pow() of that is NaN.)
        vec4 w = max(vSplat, 0.0) * (0.45 + 1.1 * vec4(n3, 1.0 - n3, n2, 1.0 - n2));
        w = pow(w, vec4(2.2));
        w /= max(w.x + w.y + w.z + w.w, 1e-4);
        float far = smoothstep(25.0, 140.0, dist);
        vec3 c = vec3(0.0);
        vec2 b = vec2(0.0);
        float nk = 1.0 - smoothstep(12.0, 60.0, dist);
        float up = normalize(vWNor).y;
        if (w.x > 0.01) {
          vec3 g = mix(grain(tGrass, p * 0.23, dx * 0.23, dy * 0.23, n2), grain(tGrass, p * 0.037, dx * 0.037, dy * 0.037, n1), 0.35 + 0.4 * far);
          vec3 t = ${mixc(L.grass, snowy ? 'n1 * 0.5 + n3 * 0.5' : 'smoothstep(0.25, 0.85, n1 * 0.7 + n2 * 0.4)')};
          t *= mix(vec3(1.0), g, ${snowy ? '0.35' : '0.62'});
          // Needles and leaves under the trees.
          float fl = smoothstep(0.25, 0.75, vWood + (n3 - 0.5) * 0.5);
          if (fl > 0.01) t = mix(t, ${mixc(L.floor, 'n3')} * mix(vec3(1.0), grain(tFloor, p * 0.3, dx * 0.3, dy * 0.3, n2), 0.8), fl * ${snowy ? '0.6' : '0.9'});
          c += w.x * t;
          b += w.x * (noTile(nGrass, p * 0.23, dx * 0.23, dy * 0.23, n2).xy - 0.5) * ${snowy ? '0.7' : '1.1'};
        }
        if (w.y > 0.01) {
          vec3 g = mix(grain(tDirt, p * 0.26, dx * 0.26, dy * 0.26, n2), grain(tStones, p * 0.2, dx * 0.2, dy * 0.2, n3), 0.35);
          vec3 t = ${mixc(L.dirt, 'n1 * 0.4 + n2 * 0.6')};
          c += w.y * t * mix(vec3(1.0), g, 0.7);
          b += w.y * (noTile(nStones, p * 0.2, dx * 0.2, dy * 0.2, n3).xy - 0.5) * 0.8;
        }
        if (w.z > 0.01) {
          // Loose stone on the flat, bedrock on the side: projected sideways so it never smears.
          float steep = smoothstep(0.88, 0.66, up);
          vec3 flat_ = grain(tStones, p * 0.26, dx * 0.26, dy * 0.26, n3) * ${mixc(L.stones, 'n2')};
          vec3 side = vec3(0.0);
          if (steep > 0.01) {
            vec3 q = vWPos;
            bool zy = abs(vWNor.x) > abs(vWNor.z);
            vec2 u = zy ? q.zy : q.xy;
            vec2 ux = zy ? dFdx(q.zy) : dFdx(q.xy), uy = zy ? dFdy(q.zy) : dFdy(q.xy);
            ${desert
              ? `vec3 rg = 0.5 * (textureGrad(tRock, u / 9.0, ux / 9.0, uy / 9.0).rgb + textureGrad(tRock, u / 31.0 + 0.37, ux / 31.0, uy / 31.0).rgb) / mean(tRock);
            float y = q.y + 5.0 * (n2 - 0.5) + 1.6 * (n3 - 0.5);
            float band = texture2D(tNoise, vec2(0.13, y / 46.0)).g, fine = texture2D(tNoise, vec2(0.61, y / 30.0)).b;
            side = ${mixc(L.cliff, 'smoothstep(0.3, 0.72, band)')} * (0.72 + 0.5 * fine);
            float gully = texture2D(tNoise, u.xx * vec2(0.021, 0.0) + vec2(0.0, 0.4)).b;
            side *= mix(vec3(1.0), rg, 0.7) * (0.72 + 0.45 * gully);`
              : `vec3 rg = 0.5 * (textureGrad(tRock, u / 8.0, ux / 8.0, uy / 8.0).rgb + textureGrad(tRock, u / 27.0 + 0.37, ux / 27.0, uy / 27.0).rgb) / mean(tRock);
            float seam = texture2D(tNoise, u * vec2(0.012, 0.03)).b;
            side = ${mixc(L.cliff, 'seam')} * mix(vec3(1.0), rg, 0.9);`}
          }
          vec3 rock = mix(flat_, side, steep);
          ${snowy || peaks ? `// Snow holds on ledges.
          float ledge = smoothstep(0.62, 0.8, up + (n3 - 0.5) * 0.3)${peaks ? ' * smoothstep(120.0, 190.0, vWPos.y + (n2 - 0.5) * 60.0)' : ''};
          rock = mix(rock, vec3(0.74, 0.78, 0.85), ledge);` : ''}
          c += w.z * rock;
          b += w.z * (noTile(nStones, p * 0.26, dx * 0.26, dy * 0.26, n3).xy - 0.5) * 1.2 * (1.0 - steep);
        }
        if (w.w > 0.01) {
          vec3 g = mix(grain(tFourth, p * 0.21, dx * 0.21, dy * 0.21, n2), grain(tFourth, p * 0.043, dx * 0.043, dy * 0.043, n1), 0.4);
          vec3 t = ${peaks ? `vWPos.y > 70.0 ? vec3(0.76, 0.8, 0.87) : ${mixc(L.fourth, 'n2')}` : mixc(L.fourth, 'n1 * 0.5 + n2 * 0.5')};
          ${desert ? `// Wind ripples in the dunes.
          float ph = dot(p, vec2(5.1, 2.2)) + n3 * 9.0 + n2 * 14.0;
          t *= 1.0 + 0.05 * sin(ph) * nk;
          b += w.w * vec2(0.92, 0.4) * cos(ph) * 0.13;` : 'b += w.w * (noTile(nFourth, p * 0.21, dx * 0.21, dy * 0.21, n2).xy - 0.5) * 0.8;'}
          c += w.w * t * mix(vec3(1.0), g, ${snowy || peaks ? '0.4' : '0.6'});
        }
        c *= 0.86 + 0.28 * n3;
        // Trees keep the light off the ground.
        c *= 1.0 - 0.32 * vWood;
        ${map.hf.water > -1e8 ? `// Wet along the shore.
        c *= 1.0 - 0.45 * smoothstep(1.0, 0.1, vWPos.y - ${map.hf.water.toFixed(2)} + (n3 - 0.5) * 0.5);` : ''}
        bumpXZ = vec3(b.x, 0.0, b.y) * nk;
        diffuseColor.rgb = c;
      }`,
    },
  );
}

// ------------------------------------------------------------------ aprons
/** Concrete slabs, or a plain asphalt / earth apron. */
export function padMaterial(kind: 'concrete' | 'asphalt' | 'dirt'): THREE.MeshStandardMaterial {
  const color =
    kind === 'concrete'
      ? /* glsl */ `{
        vec2 p = vWPos.xz, dx = dFdx(p), dy = dFdy(p);
        float n1 = texture2D(tNoise, p / 150.0).r, n2 = texture2D(tNoise, p / 43.0).g, n3 = texture2D(tNoise, p / 11.0).b;
        vec2 s = p / 6.0, id = floor(s), f = abs(fract(s) - 0.5);
        float slab = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
        vec3 g = clamp(grain(tMain, p * 0.19 + slab * 7.0, dx * 0.19, dy * 0.19, n2), 0.78, 1.25);
        vec3 c = mix(vec3(0.285, 0.278, 0.262), vec3(0.365, 0.358, 0.34), n1 * 0.55 + slab * 0.45) * mix(vec3(1.0), g, 0.34);
        // Sealed joints, thinner than a pixel far away.
        float d = (0.5 - max(f.x, f.y)) * 6.0, w = max(length(dx) + length(dy), 0.012);
        float j = (1.0 - smoothstep(0.018, 0.018 + w, d)) * min(1.0, 0.03 / w + 0.12);
        c *= 1.0 - 0.72 * j;
        c *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.5, d)) * n3;
        // Oil and rubber.
        c *= 1.0 - 0.22 * smoothstep(0.66, 0.92, n2 * 0.6 + n3 * 0.45);
        float dist = length(vWPos - cameraPosition);
        vec2 b = (noTile(nMain, p * 0.19, dx * 0.19, dy * 0.19, n2).xy - 0.5) * 0.35;
        bumpXZ = vec3(b.x, 0.0, b.y) * (1.0 - smoothstep(10.0, 45.0, dist));
        diffuseColor.rgb = c;
      }`
      : /* glsl */ `{
        vec2 p = vWPos.xz, dx = dFdx(p), dy = dFdy(p);
        float n1 = texture2D(tNoise, p / 150.0).r, n2 = texture2D(tNoise, p / 43.0).g, n3 = texture2D(tNoise, p / 11.0).b;
        vec3 g = ${kind === 'asphalt' ? 'clamp(grain(tMain, p * 0.27, dx * 0.27, dy * 0.27, n2), 0.7, 1.5)' : 'grain(tMain, p * 0.24, dx * 0.24, dy * 0.24, n2)'};
        vec3 c = ${kind === 'asphalt' ? 'mix(vec3(0.052, 0.053, 0.056), vec3(0.092, 0.092, 0.092), n1 * 0.5 + n3 * 0.4)' : 'mix(vec3(0.15, 0.108, 0.066), vec3(0.25, 0.19, 0.125), n1 * 0.4 + n3 * 0.6)'} * g;
        float dist = length(vWPos - cameraPosition);
        vec2 b = (noTile(nMain, p * 0.27, dx * 0.27, dy * 0.27, n2).xy - 0.5) * 0.7;
        bumpXZ = vec3(b.x, 0.0, b.y) * (1.0 - smoothstep(8.0, 40.0, dist));
        diffuseColor.rgb = c;
      }`;
  return custom({ roughness: kind === 'asphalt' ? 0.88 : 0.93, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }, `pad-${kind}`, { tMain: T(kind), nMain: T(`${kind}_n`, false) }, { fHead: 'uniform sampler2D tMain, nMain;', color });
}

// ------------------------------------------------------------------ yards
/** Yards carry `yard` = (metres along, metres across, distance from the edge). */
const YV = { vHead: 'attribute vec3 yard;\nvarying vec3 vYard;', vMain: 'vYard = yard;' };
export const SOFT_YARD = new Set<YardKind>(['gravel', 'dirt', 'lawn', 'sand', 'field', 'crop', 'ice']);
/** `raised`: a bed laid on paving, which has a stone kerb instead of a ragged edge. */
export function yardMaterial(kind: YardKind, biome: Biome, raised = false): THREE.MeshStandardMaterial {
  const L = LOOKS[biome],
    desert = biome === 'desert',
    winter = biome === 'winter';
  const soft = SOFT_YARD.has(kind);
  const head = 'uniform sampler2D tMain, nMain;\nvarying vec3 vYard;\nfloat wet = 0.0;';
  const pre = `vec2 p = vYard.xy, dx = dFdx(p), dy = dFdy(p);
    float n1 = texture2D(tNoise, vWPos.xz / 150.0).r, n2 = texture2D(tNoise, vWPos.xz / 43.0).g, n3 = texture2D(tNoise, vWPos.xz / 11.0).b;
    float dist = length(vWPos - cameraPosition);
    vec3 c = vec3(0.3);
    vec2 b = vec2(0.0);`;
  const post = `bumpXZ = vec3(b.x, 0.0, b.y) * (1.0 - smoothstep(9.0, 42.0, dist));
    ${winter && kind !== 'ice' ? 'c = mix(c, vec3(0.72, 0.76, 0.83), smoothstep(0.5, 0.75, n2 * 0.6 + n3 * 0.5 + 0.35 * smoothstep(1.6, 0.0, vYard.z)));' : ''}
    diffuseColor.rgb = c;
    ${raised ? 'float kw = 0.17 + min(0.1, fwidth(vYard.z)); diffuseColor.rgb = mix(vec3(0.3, 0.295, 0.28) * (0.8 + 0.4 * n3), diffuseColor.rgb * smoothstep(0.0, 0.5, vYard.z + 0.12), smoothstep(kw - 0.03, kw, vYard.z));' : kind === 'ice' ? 'diffuseColor.a = smoothstep(0.25, 0.75, vYard.z / 13.0 + (n3 - 0.5) * 0.9 + (n2 - 0.5) * 1.8);' : soft ? 'diffuseColor.a = smoothstep(0.1, 0.75, vYard.z / 1.5 + (n3 - 0.5) * 1.1);' : ''}`;
  const photo = (scale: number, tint: string, mixed = 0.85, bump = 0.8) => `vec3 g = noTile(tMain, p * ${scale}, dx * ${scale}, dy * ${scale}, n2).rgb;
    c = mix(mean(tMain), g, ${mixed}) * ${tint};
    b = (noTile(nMain, p * ${scale}, dx * ${scale}, dy * ${scale}, n2).xy - 0.5) * ${bump.toFixed(2)};`;
  const plain = (scale: number, tint: string, bump = 0.8) => `vec3 g = texture2D(tMain, p * ${scale}).rgb;
    c = g * ${tint} * (0.8 + 0.4 * n3);
    b = (texture2D(nMain, p * ${scale}).xy - 0.5) * ${bump.toFixed(2)};`;
  const bodies: Record<YardKind, [string, string]> = {
    asphalt: ['asphalt', `vec3 g = clamp(grain(tMain, p * 0.27, dx * 0.27, dy * 0.27, n2), 0.6, 1.5);
      c = mix(vec3(0.055, 0.056, 0.059), vec3(0.105, 0.105, 0.104), n1 * 0.5 + n3 * 0.4) * g;
      c *= 1.0 - 0.3 * smoothstep(0.62, 0.9, n3 * 0.6 + n2 * 0.4);
      b = (noTile(nMain, p * 0.27, dx * 0.27, dy * 0.27, n2).xy - 0.5) * 0.6;`],
    runoff: ['asphalt', `vec3 g = clamp(grain(tMain, p * 0.27, dx * 0.27, dy * 0.27, n2), 0.7, 1.4);
      float s = smoothstep(0.42, 0.44, abs(fract((p.x + p.y) / 7.0) - 0.5) * 2.0);
      c = mix(vec3(0.075, 0.115, 0.19), vec3(0.09, 0.09, 0.092), s) * g * (0.8 + 0.35 * n3);`],
    concrete: ['concrete', `vec2 s = p / 5.0, id = floor(s), f = abs(fract(s) - 0.5);
      float slab = fract(sin(dot(id + floor(vWPos.xz / 400.0), vec2(12.9898, 78.233))) * 43758.5453);
      vec3 g = clamp(grain(tMain, p * 0.19 + slab * 7.0, dx * 0.19, dy * 0.19, n2), 0.75, 1.28);
      c = mix(vec3(0.27, 0.262, 0.245), vec3(0.36, 0.352, 0.333), n1 * 0.5 + slab * 0.5) * mix(vec3(1.0), g, 0.34);
      float d = (0.5 - max(f.x, f.y)) * 5.0, w = max(length(dx) + length(dy), 0.012);
      c *= 1.0 - 0.7 * (1.0 - smoothstep(0.018, 0.018 + w, d)) * min(1.0, 0.03 / w + 0.12);
      c *= 1.0 - 0.22 * smoothstep(0.62, 0.9, n2 * 0.5 + n3 * 0.5);
      b = (noTile(nMain, p * 0.19, dx * 0.19, dy * 0.19, n2).xy - 0.5) * 0.35;`],
    gravel: ['gravel', `vec3 g = grain(tMain, p * 0.3, dx * 0.3, dy * 0.3, n3);
      c = mix(${L.stones[0]}, ${L.stones[1]}, n2) * mix(vec3(1.0), g, 0.85);
      b = (noTile(nMain, p * 0.3, dx * 0.3, dy * 0.3, n3).xy - 0.5);`],
    dirt: [desert ? '+redsand' : 'dirt', `vec3 g = grain(tMain, p * 0.3, dx * 0.3, dy * 0.3, n2);
      c = mix(${L.dirt[0]}, ${L.dirt[1]}, n2 * 0.5 + n3 * 0.5) * mix(vec3(1.0), g, 0.85);
      c *= 1.0 - 0.16 * smoothstep(0.55, 0.8, n3);
      b = (noTile(nMain, p * 0.3, dx * 0.3, dy * 0.3, n2).xy - 0.5) * 0.9;`],
    lawn: ['+meadow', `vec3 g = grain(tMain, p * 0.3, dx * 0.3, dy * 0.3, n2);
      float mow = smoothstep(0.46, 0.54, abs(fract(p.x / 3.6) - 0.5) * 2.0);
      c = mix(vec3(0.052, 0.098, 0.022), vec3(0.082, 0.128, 0.034), n1 * 0.5 + 0.35 * mow) * mix(vec3(1.0), g, 0.6);
      b = (noTile(nMain, p * 0.3, dx * 0.3, dy * 0.3, n2).xy - 0.5) * 0.9;`],
    flags: ['+flags', plain(0.33, 'vec3(1.35)')],
    pavers: ['+pavers', plain(0.4, 'vec3(1.5)')],
    setts: ['+setts', plain(0.4, 'vec3(0.8)')],
    sand: ['+beach', photo(0.24, desert ? 'vec3(1.5, 1.15, 0.8)' : 'vec3(1.6, 1.5, 1.35)', 0.8)],
    field: ['+furrows', plain(0.2, desert ? 'vec3(2.4, 1.6, 1.5)' : 'vec3(1.35)', 1.3)],
    crop: ['+furrows', `vec3 g = texture2D(tMain, p * 0.2).rgb / mean(tMain);
      float row = 0.5 + 0.5 * cos(p.x * 7.854);
      float leaf = texture2D(tNoise, p / 1.7).a * 0.6 + n3 * 0.4;
      vec3 plants = mix(vec3(0.05, 0.095, 0.018), vec3(0.20, 0.19, 0.05), n1) * (0.6 + 0.9 * leaf);
      c = mix(vec3(0.12, 0.088, 0.052) * g, plants, smoothstep(0.15, 0.6, row + leaf - 0.55 + smoothstep(20.0, 90.0, dist) * 0.3));
      b.x = sin(p.x * 7.854) * 0.5;`],
    boards: ['+boards', plain(0.45, 'vec3(1.7, 1.55, 1.35)', 1)],
    ice: ['+snow', `vec3 g = grain(tMain, p * 0.12, dx * 0.12, dy * 0.12, n2);
      float crack = 1.0 - smoothstep(0.0, 0.03, abs(texture2D(tNoise, p / 37.0).b - 0.5));
      crack = max(crack, 1.0 - smoothstep(0.0, 0.02, abs(texture2D(tNoise, p.yx / 23.0 + 0.3).a - 0.5)));
      float dust = smoothstep(0.42, 0.7, n2 * 0.5 + n3 * 0.5);
      c = mix(vec3(0.20, 0.33, 0.42), vec3(0.42, 0.55, 0.63), n1) + 0.12 * crack;
      c = mix(c, vec3(0.74, 0.79, 0.86) * g, dust * 0.85);
      wet = (1.0 - dust) * 0.72;`],
  };
  const [t, body] = bodies[kind];
  const scan = t[0] === '+';
  return custom(
    { roughness: kind === 'asphalt' || kind === 'runoff' ? 0.88 : 0.95, transparent: soft, depthWrite: !soft, polygonOffset: true, polygonOffsetFactor: raised ? -2.5 : soft ? -1 : -1.5, polygonOffsetUnits: raised ? -8 : soft ? -2 : -3 },
    `yard-${kind}-${biome}${raised ? '-raised' : ''}`,
    { tMain: T(t), nMain: T(scan ? `${t}_n` : `${t}_n`, false) },
    { ...YV, fHead: head, color: `{\n${pre}\n${body}\n${post}\n}`, rough: 'roughnessFactor -= wet;' },
  );
}

// ------------------------------------------------------------------ roads
/**
 * Road ribbons carry: `road` = (offset from the centreline, distance along, shoulder opacity,
 * racing line offset or 999) and `lane` = (lane width or 0, centre reservation half width, wear).
 */
const ROAD_V = { vHead: 'attribute vec4 road;\nattribute vec3 lane;\nvarying vec4 vRoad;\nvarying vec3 vLane;', vMain: 'vRoad = road;\nvLane = lane;' };
const ROAD_F = 'uniform sampler2D tMain, nMain, tSide;\nvarying vec4 vRoad;\nvarying vec3 vLane;';

export function asphaltMaterial(): THREE.MeshStandardMaterial {
  return custom({ roughness: 0.86, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }, 'asphalt', { tMain: T('asphalt'), nMain: T('asphalt_n', false), tSide: T('gravel') }, {
    ...ROAD_V,
    fHead: `${ROAD_F}\nfloat shine = 0.0;`,
    color: /* glsl */ `{
      vec2 p = vRoad.xy, dx = dFdx(p), dy = dFdy(p);
      float n1 = texture2D(tNoise, vWPos.xz / 170.0).r, n2 = texture2D(tNoise, vWPos.xz / 47.0).g, n3 = texture2D(tNoise, vWPos.xz / 9.0).b;
      float wear = vLane.z;
      // Cracks belong to old public roads; a race surface keeps only the grain.
      vec3 g = clamp(grain(tMain, p * 0.25, dx * 0.25, dy * 0.25, n2), mix(0.8, 0.3 + 0.5 * n1, wear), 1.7);
      vec3 c = mix(vec3(0.050, 0.051, 0.054), vec3(0.090, 0.090, 0.089), n1 * 0.5 + n2 * 0.25 + 0.2 * wear) * g;
      // Resurfaced patches.
      if (wear > 0.5) {
        vec2 cell = floor(vec2(p.x / 3.6 + 40.0, p.y / 23.0));
        float h = fract(sin(dot(cell, vec2(41.3, 289.1))) * 43758.5453);
        c *= h > 0.86 ? 0.74 : 1.0;
      }
      // Tyres polish two tracks in each lane and leave oil between them.
      if (vLane.x > 0.5) {
        float q = abs(vRoad.x) - vLane.y;
        float u = abs(mod(q, vLane.x) - vLane.x * 0.5);
        float track = exp(-sq((u - 0.78) / 0.3));
        c *= 1.0 - 0.13 * track - 0.12 * exp(-u * u * 9.0);
        shine += 0.10 * track;
      }
      // Rubber on the racing line.
      if (vRoad.w < 900.0) {
        float r = exp(-sq((vRoad.x - vRoad.w) / 1.25)) * (0.55 + 0.6 * n3);
        c *= 1.0 - 0.42 * r;
        shine += 0.16 * r;
      }
      float dist = length(vWPos - cameraPosition);
      vec2 b = (noTile(nMain, p * 0.25, dx * 0.25, dy * 0.25, n2).xy - 0.5) * 0.55;
      bumpXZ = vec3(b.x, 0.0, b.y) * (1.0 - smoothstep(8.0, 38.0, dist));
      diffuseColor.rgb = c;
    }`,
    rough: 'roughnessFactor -= shine;',
  });
}

export function dirtRoadMaterial(biome: Biome): THREE.MeshStandardMaterial {
  const L = LOOKS[biome];
  return custom({ roughness: biome === 'winter' ? 0.62 : 0.97, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }, `dirtroad-${biome}`, { tMain: T(biome === 'desert' ? '+redsand' : 'dirt'), nMain: T('gravel_n', false), tSide: T('gravel') }, {
    ...ROAD_V,
    fHead: ROAD_F,
    color: /* glsl */ `{
      vec2 p = vRoad.xy, dx = dFdx(p), dy = dFdy(p);
      float n2 = texture2D(tNoise, vWPos.xz / 47.0).g, n3 = texture2D(tNoise, vWPos.xz / 9.0).b;
      vec3 g = mix(grain(tMain, p * 0.3, dx * 0.3, dy * 0.3, n2), grain(tSide, p * 0.22, dx * 0.22, dy * 0.22, n3), 0.4);
      vec3 c = mix(${L.dirt[0]}, ${L.dirt[1]}, n2) * 1.14 * mix(vec3(1.0), g, 0.8);
      // Packed wheel tracks, loose stuff thrown to the edges.
      float line = vRoad.w < 900.0 ? vRoad.w : 0.0;
      float u = abs(vRoad.x - line);
      float track = exp(-sq((u - 0.85) / (vRoad.w < 900.0 ? 0.75 : 0.32))) * (0.6 + 0.6 * n3);
      ${biome === 'winter' ? `// Ploughed snow, polished to ice in the tracks.
      c = mix(vec3(0.5, 0.56, 0.63), vec3(0.66, 0.71, 0.77), n2 * 0.6 + n3 * 0.4) * mix(vec3(1.0), g, 0.3);
      c = mix(c, vec3(0.36, 0.45, 0.53), clamp(track * 0.7 + 0.35 * smoothstep(0.55, 0.75, n2), 0.0, 0.8));` : 'c *= 1.0 + 0.16 * track - 0.14 * exp(-u * u * 7.0);'}
      float dist = length(vWPos - cameraPosition);
      vec2 b = (noTile(nMain, p * 0.22, dx * 0.22, dy * 0.22, n3).xy - 0.5) * (0.9 - 0.5 * track);
      bumpXZ = vec3(b.x, 0.0, b.y) * (1.0 - smoothstep(8.0, 40.0, dist));
      diffuseColor.rgb = c;
      diffuseColor.a = smoothstep(0.12, 0.62, vRoad.z + (n3 - 0.5) * 0.75);
    }`,
  });
}

export function shoulderMaterial(biome: Biome): THREE.MeshStandardMaterial {
  const L = LOOKS[biome];
  return custom({ roughness: 0.96, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }, `shoulder-${biome}`, { tMain: T('gravel'), nMain: T('gravel_n', false), tSide: T('dirt') }, {
    ...ROAD_V,
    fHead: ROAD_F,
    color: /* glsl */ `{
      vec2 p = vRoad.xy, dx = dFdx(p), dy = dFdy(p);
      float n2 = texture2D(tNoise, vWPos.xz / 47.0).g, n3 = texture2D(tNoise, vWPos.xz / 7.0).b;
      vec3 g = grain(tMain, p * 0.3, dx * 0.3, dy * 0.3, n3);
      vec3 c = mix(${L.stones[0]}, ${L.stones[1]}, n2) * mix(vec3(1.0), g, 0.85);
      float dist = length(vWPos - cameraPosition);
      vec2 b = (noTile(nMain, p * 0.3, dx * 0.3, dy * 0.3, n3).xy - 0.5);
      bumpXZ = vec3(b.x, 0.0, b.y) * (1.0 - smoothstep(8.0, 40.0, dist));
      diffuseColor.rgb = c;
      diffuseColor.a = smoothstep(0.1, 0.75, vRoad.z + (n3 - 0.5) * 0.9);
    }`,
  });
}

/** Road paint and kerbs: vertex coloured, scuffed by noise. `road.y` runs along kerbs for their stripes. */
export function paintMaterial(): THREE.MeshStandardMaterial {
  return custom({ roughness: 0.62, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }, 'roadpaint', {}, {
    color: /* glsl */ `{
      float n = texture2D(tNoise, vWPos.xz / 13.0).b, f = texture2D(tNoise, vWPos.xz / 2.1).a;
      diffuseColor.rgb *= mix(1.0, 0.62, smoothstep(0.45, 0.95, n * 0.6 + f * 0.5));
    }`,
  });
}
export function kerbMaterial(): THREE.MeshStandardMaterial {
  return custom({ roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }, 'kerb', {}, {
    ...ROAD_V,
    fHead: 'varying vec4 vRoad;\nvarying vec3 vLane;',
    color: /* glsl */ `{
      float s = vRoad.y / 2.4, w = max(fwidth(s), 0.004);
      float k = abs(fract(s) - 0.5) * 2.0;
      float red = smoothstep(0.5 - w * 2.0, 0.5 + w * 2.0, k);
      float n = texture2D(tNoise, vWPos.xz / 6.0).b, f = texture2D(tNoise, vWPos.xz / 1.3).a;
      vec3 c = mix(vec3(0.62, 0.61, 0.58), vec3(0.50, 0.032, 0.024), red);
      // Tyre marks across the crown.
      diffuseColor.rgb = c * mix(1.0, 0.45, smoothstep(0.5, 1.0, n * 0.65 + f * 0.45));
    }`,
  });
}

/** Lake or sea: drifting ripples over a body whose colour follows the depth, with a line of foam. */
export function waterMaterial(time: THREE.IUniform<number>, map: BuiltMap): THREE.MeshStandardMaterial {
  const hf = map.hf;
  // Depth picture, at most 1024 across.
  const step = Math.max(1, Math.ceil(hf.n / 1024)),
    n = Math.floor(hf.n / step) + 1;
  const data = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) data[j * n + i] = Math.max(0, Math.min(255, Math.round((hf.water - hf.h[j * step * (hf.n + 1) + i * step]!) * 20 + 40)));
  const depth = new THREE.DataTexture(data, n, n, THREE.RedFormat);
  depth.magFilter = depth.minFilter = THREE.LinearFilter;
  depth.unpackAlignment = 1;
  depth.needsUpdate = true;
  const [deep, shallow] = ({ coast: [v3(0.004, 0.05, 0.082), v3(0.055, 0.34, 0.35)], city: [v3(0.012, 0.035, 0.042), v3(0.07, 0.12, 0.11)], winter: [v3(0.012, 0.03, 0.042), v3(0.06, 0.11, 0.13)] } as Partial<Record<Biome, [string, string]>>)[map.def.biome] ?? [v3(0.012, 0.036, 0.04), v3(0.075, 0.13, 0.1)];
  const waves = map.def.biome === 'coast' || map.def.biome === 'city' ? 1 : 0;
  return custom({ roughness: 0.05, metalness: 0, transparent: true, envMapIntensity: 1.15 }, `water-${map.def.biome}`, { uTime: time, tDepth: { value: depth } }, {
    fHead: 'uniform float uTime;\nuniform sampler2D tDepth;\nfloat foamy = 0.0;',
    color: /* glsl */ `{
      vec2 p = vWPos.xz;
      vec2 e = vec2(0.12, 0.0);
      vec2 a = p / 7.0 + uTime * vec2(0.035, 0.02), b = p / 17.0 - uTime * vec2(0.014, 0.022);
      vec2 g = vec2(texture2D(tNoise, a + e).b - texture2D(tNoise, a - e).b, texture2D(tNoise, a + e.yx).b - texture2D(tNoise, a - e.yx).b)
             + vec2(texture2D(tNoise, b + e).b - texture2D(tNoise, b - e).b, texture2D(tNoise, b + e.yx).b - texture2D(tNoise, b - e.yx).b);
      ${waves ? `vec2 k = p / 61.0 + uTime * vec2(0.012, 0.008);
      g += 1.6 * vec2(texture2D(tNoise, k + e * 0.3).g - texture2D(tNoise, k - e * 0.3).g, texture2D(tNoise, k + e.yx * 0.3).g - texture2D(tNoise, k - e.yx * 0.3).g);` : ''}
      float dist = length(vWPos - cameraPosition);
      bumpXZ = vec3(g.x, 0.0, g.y) * ${waves ? '0.16' : '0.11'} / (1.0 + dist * 0.006);
      float up = normalize(cameraPosition - vWPos).y;
      vec2 q = p / ${hf.size.toFixed(1)} + 0.5;
      float d = (texture2D(tDepth, q).r * 255.0 - 40.0) / 20.0;
      if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) d = 9.0;
      float n = texture2D(tNoise, p / 5.0 + uTime * 0.03).b, n2 = texture2D(tNoise, p / 23.0).g;
      vec3 c = mix(${shallow}, ${deep}, smoothstep(0.1, ${waves ? '7.5' : '4.0'}, d + (n2 - 0.5) * 1.5));
      // Foam that runs up the shore.
      float edge = d - 0.22 - 0.16 * sin(uTime * 0.7 + n2 * 9.0);
      foamy = smoothstep(${waves ? '0.55' : '0.2'}, 0.0, abs(edge)) * smoothstep(0.35, 0.65, n) * ${waves ? '0.9' : '0.35'};
      ${waves ? 'foamy = max(foamy, 0.2 * smoothstep(0.75, 0.84, texture2D(tNoise, p / 41.0 + uTime * 0.006).b * 0.6 + n * 0.4) * smoothstep(400.0, 60.0, dist));' : ''}
      c = mix(c, vec3(0.75, 0.8, 0.8), foamy);
      diffuseColor.rgb = c;
      diffuseColor.a = max(foamy, mix(0.97, 0.80, up * up) * smoothstep(-0.02, 0.9, d + 0.25));
    }`,
    rough: 'roughnessFactor = mix(roughnessFactor, 0.8, foamy);',
  });
}
