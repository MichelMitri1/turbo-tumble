/**
 * Ground materials: terrain, concrete aprons, road surfaces, kerbs and paint. The photo textures
 * only supply grain (each is divided by its own average colour), so tints, wear and joints decide
 * the look, and every lookup is broken up so the tiling does not show from a moving car.
 */
import * as THREE from 'three';
import type { BuiltMap } from '../world/mapgen';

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
export function terrainMaterial(map: BuiltMap): THREE.MeshStandardMaterial {
  const desert = map.def.id === 'redmesa',
    snow = map.def.id === 'pinecrest';
  return custom(
    { roughness: 0.96, metalness: 0 },
    `terrain-${desert ? 'desert' : snow ? 'snow' : 'green'}`,
    {
      tGrass: T(desert ? 'sand' : 'grass'), tDirt: T(desert ? 'sand' : 'dirt'), tRock: T('concrete'), tFourth: T(snow ? 'snow' : 'sand'), tStones: T('gravel'),
      nGrass: T('grass_n', false), nStones: T('gravel_n', false), nRock: T('concrete_n', false),
    },
    {
      vHead: 'attribute vec4 splat;\nvarying vec4 vSplat;\nvarying vec3 vWNor;',
      vMain: 'vSplat = splat;\nvWNor = normal;',
      fHead: 'uniform sampler2D tGrass, tDirt, tRock, tFourth, tStones, nGrass, nStones, nRock;\nvarying vec4 vSplat;\nvarying vec3 vWNor;',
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
        if (w.x > 0.01) {
          vec3 g = mix(grain(tGrass, p * 0.23, dx * 0.23, dy * 0.23, n2), grain(tGrass, p * 0.037, dx * 0.037, dy * 0.037, n1), 0.35 + 0.4 * far);
          ${desert
            ? 'vec3 t = mix(vec3(0.36, 0.17, 0.085), vec3(0.47, 0.27, 0.15), n1);'
            : 'vec3 t = mix(vec3(0.062, 0.088, 0.022), vec3(0.150, 0.142, 0.052), smoothstep(0.25, 0.85, n1 * 0.7 + n2 * 0.4));'}
          c += w.x * t * mix(vec3(1.0), g, 0.62);
          b += w.x * (noTile(nGrass, p * 0.23, dx * 0.23, dy * 0.23, n2).xy - 0.5) * 1.1;
        }
        if (w.y > 0.01) {
          vec3 g = mix(grain(tDirt, p * 0.26, dx * 0.26, dy * 0.26, n2), grain(tStones, p * 0.2, dx * 0.2, dy * 0.2, n3), 0.35);
          ${desert
            ? 'vec3 t = mix(vec3(0.33, 0.145, 0.07), vec3(0.46, 0.25, 0.135), n1 * 0.6 + n2 * 0.4);'
            : 'vec3 t = mix(vec3(0.125, 0.092, 0.058), vec3(0.21, 0.165, 0.11), n2);'}
          c += w.y * t * mix(vec3(1.0), g, 0.7);
          b += w.y * (noTile(nStones, p * 0.2, dx * 0.2, dy * 0.2, n3).xy - 0.5) * 0.8;
        }
        if (w.z > 0.01) {
          // Loose stone on the flat, bedrock on the side: projected sideways so it never smears.
          float steep = smoothstep(0.86, 0.62, normalize(vWNor).y);
          vec3 flat_ = grain(tStones, p * 0.26, dx * 0.26, dy * 0.26, n3) * ${desert ? 'mix(vec3(0.36, 0.17, 0.09), vec3(0.50, 0.31, 0.19), n2)' : 'mix(vec3(0.17, 0.155, 0.135), vec3(0.27, 0.25, 0.22), n2)'};
          vec3 side = vec3(0.0);
          if (steep > 0.01) {
            vec3 q = vWPos;
            vec2 u = abs(vWNor.x) > abs(vWNor.z) ? q.zy : q.xy;
            vec2 ux = dFdx(q.zy), uy = dFdy(q.zy);
            vec3 rg = 0.5 * (textureGrad(tRock, u * vec2(0.05, 0.11), ux * 0.08, uy * 0.08).rgb + textureGrad(tRock, u.yx * 0.021 + 0.37, ux * 0.021, uy * 0.021).rgb) / mean(tRock);
            ${desert
              ? `float y = q.y + 5.0 * (n2 - 0.5) + 1.6 * (n3 - 0.5);
            float band = texture2D(tNoise, vec2(0.13, y / 46.0)).g, fine = texture2D(tNoise, vec2(0.61, y / 30.0)).b;
            side = mix(vec3(0.27, 0.10, 0.052), vec3(0.50, 0.27, 0.155), smoothstep(0.3, 0.72, band)) * (0.72 + 0.5 * fine);
            float gully = texture2D(tNoise, u.xx * vec2(0.021, 0.0) + vec2(0.0, 0.4)).b;
            side *= mix(vec3(1.0), rg, 0.55) * (0.72 + 0.45 * gully);`
              : `float seam = texture2D(tNoise, u * vec2(0.012, 0.05)).b;
            side = mix(vec3(0.115, 0.108, 0.10), vec3(0.27, 0.255, 0.235), seam) * mix(vec3(1.0), rg, 0.8);`}
          }
          c += w.z * mix(flat_, side, steep);
          b += w.z * (noTile(nStones, p * 0.26, dx * 0.26, dy * 0.26, n3).xy - 0.5) * 1.2 * (1.0 - steep);
        }
        if (w.w > 0.01) {
          vec3 g = mix(grain(tFourth, p * 0.21, dx * 0.21, dy * 0.21, n2), grain(tFourth, p * 0.043, dx * 0.043, dy * 0.043, n1), 0.4);
          vec3 t = ${snow ? 'vWPos.y > 60.0 ? vec3(0.78, 0.82, 0.88) : mix(vec3(0.26, 0.215, 0.145), vec3(0.36, 0.31, 0.22), n2)' : 'mix(vec3(0.44, 0.27, 0.15), vec3(0.60, 0.42, 0.26), n1 * 0.5 + n2 * 0.5)'};
          // Wind ripples in the dunes.
          float r = sin(dot(p, vec2(5.1, 2.2)) + n3 * 9.0 + n2 * 14.0);
          c += w.w * t * mix(vec3(1.0), g, 0.6) * (1.0 + 0.05 * r * nk);
          b += w.w * vec2(0.92, 0.4) * cos(dot(p, vec2(5.1, 2.2)) + n3 * 9.0 + n2 * 14.0) * ${snow ? '0.0' : '0.13'};
        }
        c *= 0.86 + 0.28 * n3;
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
        vec3 c = mix(vec3(0.285, 0.278, 0.262), vec3(0.365, 0.358, 0.34), n1 * 0.55 + slab * 0.45) * mix(vec3(1.0), g, 0.75);
        // Sealed joints, thinner than a pixel far away.
        float d = (0.5 - max(f.x, f.y)) * 6.0, w = max(length(dx) + length(dy), 0.012);
        float j = (1.0 - smoothstep(0.018, 0.018 + w, d)) * min(1.0, 0.03 / w + 0.12);
        c *= 1.0 - 0.72 * j;
        c *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.5, d)) * n3;
        // Oil and rubber.
        c *= 1.0 - 0.34 * smoothstep(0.66, 0.92, n2 * 0.6 + n3 * 0.45);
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

export function dirtRoadMaterial(desert: boolean): THREE.MeshStandardMaterial {
  return custom({ roughness: 0.97, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }, `dirtroad-${desert}`, { tMain: T('dirt'), nMain: T('gravel_n', false), tSide: T('gravel') }, {
    ...ROAD_V,
    fHead: ROAD_F,
    color: /* glsl */ `{
      vec2 p = vRoad.xy, dx = dFdx(p), dy = dFdy(p);
      float n2 = texture2D(tNoise, vWPos.xz / 47.0).g, n3 = texture2D(tNoise, vWPos.xz / 9.0).b;
      vec3 g = mix(grain(tMain, p * 0.3, dx * 0.3, dy * 0.3, n2), grain(tSide, p * 0.22, dx * 0.22, dy * 0.22, n3), 0.4);
      vec3 c = ${desert ? 'mix(vec3(0.36, 0.175, 0.095), vec3(0.50, 0.30, 0.18), n2)' : 'mix(vec3(0.16, 0.12, 0.076), vec3(0.25, 0.195, 0.13), n2)'} * mix(vec3(1.0), g, 0.8);
      // Packed wheel tracks, loose stuff thrown to the edges.
      float line = vRoad.w < 900.0 ? vRoad.w : 0.0;
      float u = abs(vRoad.x - line);
      float track = exp(-sq((u - 0.85) / (vRoad.w < 900.0 ? 0.75 : 0.32))) * (0.6 + 0.6 * n3);
      c *= 1.0 + 0.16 * track - 0.14 * exp(-u * u * 7.0);
      float dist = length(vWPos - cameraPosition);
      vec2 b = (noTile(nMain, p * 0.22, dx * 0.22, dy * 0.22, n3).xy - 0.5) * (0.9 - 0.5 * track);
      bumpXZ = vec3(b.x, 0.0, b.y) * (1.0 - smoothstep(8.0, 40.0, dist));
      diffuseColor.rgb = c;
      diffuseColor.a = smoothstep(0.12, 0.62, vRoad.z + (n3 - 0.5) * 0.75);
    }`,
  });
}

export function shoulderMaterial(desert: boolean): THREE.MeshStandardMaterial {
  return custom({ roughness: 0.96, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }, `shoulder-${desert}`, { tMain: T('gravel'), nMain: T('gravel_n', false), tSide: T('dirt') }, {
    ...ROAD_V,
    fHead: ROAD_F,
    color: /* glsl */ `{
      vec2 p = vRoad.xy, dx = dFdx(p), dy = dFdy(p);
      float n2 = texture2D(tNoise, vWPos.xz / 47.0).g, n3 = texture2D(tNoise, vWPos.xz / 7.0).b;
      vec3 g = grain(tMain, p * 0.3, dx * 0.3, dy * 0.3, n3);
      vec3 c = ${desert ? 'mix(vec3(0.33, 0.20, 0.125), vec3(0.43, 0.29, 0.19), n2)' : 'mix(vec3(0.165, 0.150, 0.128), vec3(0.245, 0.225, 0.195), n2)'} * mix(vec3(1.0), g, 0.85);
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

/** Lake: two drifting ripple layers over a dark body, clearer at a steep look. */
export function waterMaterial(time: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  return custom({ color: '#16323a', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.9, envMapIntensity: 1.3 }, 'water', { uTime: time }, {
    fHead: 'uniform float uTime;',
    color: /* glsl */ `{
      vec2 p = vWPos.xz;
      vec2 e = vec2(0.12, 0.0);
      vec2 a = p / 7.0 + uTime * vec2(0.035, 0.02), b = p / 17.0 - uTime * vec2(0.014, 0.022);
      vec2 g = vec2(texture2D(tNoise, a + e).b - texture2D(tNoise, a - e).b, texture2D(tNoise, a + e.yx).b - texture2D(tNoise, a - e.yx).b)
             + vec2(texture2D(tNoise, b + e).b - texture2D(tNoise, b - e).b, texture2D(tNoise, b + e.yx).b - texture2D(tNoise, b - e.yx).b);
      float dist = length(vWPos - cameraPosition);
      bumpXZ = vec3(g.x, 0.0, g.y) * 0.11 / (1.0 + dist * 0.01);
      float up = normalize(cameraPosition - vWPos).y;
      diffuseColor.a = mix(0.96, 0.72, up * up);
    }`,
  });
}
