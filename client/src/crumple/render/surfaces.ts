/**
 * Materials for everything built. Photo textures give the grain, vertex colours the paint. Walls
 * can carry windows: the shader sets them back into the wall, puts a room behind each pane, draws
 * curtains and blinds, tilts the glass a little so reflections differ, and lights some at dusk.
 * Snow lies on what faces up, dust and damp collect at the foot of walls.
 */
import * as THREE from 'three';
import { noiseTexture } from './ground';
import { signTexture } from './signs';
import { uLamps } from './stage';

export type Mat =
  | 'concrete' | 'precast' | 'brick' | 'brickold' | 'plaster' | 'stucco' | 'siding' | 'logs' | 'boards' | 'stone'
  | 'ribbed' | 'clad' | 'rust' | 'claytile' | 'slate' | 'shingle' | 'rock' | 'strata' | 'pale'
  | 'steel' | 'flat' | 'gloss' | 'glass' | 'signs' | 'rubber' | 'glow' | 'neon' | 'mesh' | 'hedge' | 'decal';

/** File, metres per tile, roughness, metalness, normal strength. */
const PHOTO: Partial<Record<Mat, [string, number, number, number, number]>> = {
  concrete: ['fps/tex/concrete', 3, 0.92, 0, 0.8],
  precast: ['crumple/world/precast', 4, 0.88, 0, 0.8],
  brick: ['crumple/world/brick', 2.1, 0.93, 0, 1],
  brickold: ['crumple/world/brickold', 2.2, 0.94, 0, 1],
  plaster: ['fps/tex/plaster', 3, 0.95, 0, 0.8],
  stucco: ['crumple/world/stucco', 2.4, 0.95, 0, 0.9],
  siding: ['crumple/world/siding', 2.4, 0.8, 0, 1.2],
  logs: ['crumple/world/logs', 3.2, 0.86, 0, 1.4],
  boards: ['crumple/world/boards', 1.8, 0.86, 0, 1],
  stone: ['crumple/world/stone', 2.2, 0.95, 0, 1.2],
  ribbed: ['crumple/world/ribbed', 2.2, 0.55, 0.1, 1.2],
  clad: ['fps/tex/corrugated', 1.5, 0.6, 0.15, 1],
  rust: ['crumple/world/rust', 1.8, 0.85, 0.1, 1],
  claytile: ['crumple/world/claytile', 2.4, 0.88, 0, 1.3],
  slate: ['crumple/world/slate', 2.6, 0.85, 0, 1.2],
  shingle: ['fps/tex/shingle', 3, 0.92, 0, 1],
  rock: ['crumple/world/crag', 5, 0.95, 0, 1.4],
  strata: ['crumple/world/strata', 7, 0.95, 0, 1.4],
  pale: ['crumple/world/limestone', 6, 0.95, 0, 1.3],
};
export const isWall = (m: Mat): boolean => m === 'brick' || m === 'brickold' || m === 'plaster' || m === 'stucco' || m === 'siding' || m === 'precast' || m === 'concrete' || m === 'stone' || m === 'ribbed' || m === 'logs' || m === 'boards' || m === 'clad';
export const casts = (m: Mat): boolean => m !== 'signs' && m !== 'decal' && m !== 'glow' && m !== 'neon' && m !== 'glass';

/** Frame colours for windows: white, bronze, black, cream, green, blue, oak, red, grey, sand. */
export const TRIM = { white: 0, bronze: 1, black: 2, cream: 3, green: 4, blue: 5, oak: 6, red: 7, grey: 8, sand: 9 } as const;

/** Snow on what faces up. */
export const uSnow = { value: 0 };

const loader = new THREE.TextureLoader();
function photo(file: string, tile: number, srgb: boolean): THREE.Texture {
  const t = loader.load(`/assets/${file}.webp`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / tile, 1 / tile);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const WINDOWS = /* glsl */ `
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 frameColour(float i) {
  if (i < 0.5) return vec3(0.66, 0.65, 0.62);
  if (i < 1.5) return vec3(0.055, 0.042, 0.032);
  if (i < 2.5) return vec3(0.018, 0.019, 0.021);
  if (i < 3.5) return vec3(0.56, 0.50, 0.39);
  if (i < 4.5) return vec3(0.045, 0.115, 0.075);
  if (i < 5.5) return vec3(0.055, 0.135, 0.26);
  if (i < 6.5) return vec3(0.16, 0.085, 0.040);
  if (i < 7.5) return vec3(0.30, 0.035, 0.026);
  if (i < 8.5) return vec3(0.25, 0.26, 0.27);
  return vec3(0.50, 0.38, 0.25);
}
// What is behind a pane: walls, ceiling and floor of a room, hit by the ray (right, up, inwards) from g.
vec3 room(vec2 g, vec3 r, vec2 cell, vec2 id, float seed, float deep, out float lit) {
  float k = h21(id + seed);
  vec2 lim = cell * 0.5;
  vec3 t = vec3((r.x > 0.0 ? lim.x - g.x : -lim.x - g.x) / (abs(r.x) < 1e-3 ? 1e-3 : r.x), (r.y > 0.0 ? lim.y - g.y : -lim.y - g.y) / (abs(r.y) < 1e-3 ? 1e-3 : r.y), deep / max(r.z, 0.02));
  float d = min(min(t.x, t.y), t.z);
  vec3 q = vec3(g, 0.0) + r * d;
  vec3 paint = mix(vec3(0.42, 0.37, 0.30), mix(vec3(0.30, 0.36, 0.38), vec3(0.45, 0.28, 0.20), h21(id.yx + 3.7)), h21(id + 9.1));
  vec3 c = d == t.z ? paint : d == t.y ? (r.y > 0.0 ? vec3(0.55) : vec3(0.16, 0.11, 0.07)) : paint * 0.75;
  // Furniture against the back wall.
  if (d == t.z) {
    float f = h21(floor(vec2(q.x / 0.7, 0.0)) + id * 7.3 + seed);
    if (q.y < -lim.y + 0.5 + 1.6 * f) c = mix(vec3(0.05, 0.035, 0.025), vec3(0.30, 0.22, 0.15), h21(id + f));
  }
  lit = k;
  return c * mix(1.0, 0.35, clamp(q.z / deep, 0.0, 1.0));
}
`;

/** Shared by all surfaces; `windows` only for walls. */
function dress(m: THREE.MeshStandardMaterial, key: string, windows: boolean, body = '', head = '', rough = ''): THREE.MeshStandardMaterial {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uLamps, uSnow, tNoise: { value: noiseTexture() } }, m.userData.uniforms ?? {});
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 tint;\nvarying vec3 vTint, vWPos, vWNor;\nvarying vec2 vUvM;${windows ? '\nattribute vec4 win, wio;\nvarying vec4 vWin, vWio;' : ''}`)
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vTint = tint.rgb * tint.rgb * 2.0;
        vUvM = uv;
        vec4 wq = vec4(transformed, 1.0);
        vec3 wn = objectNormal;
        #ifdef USE_BATCHING
          wq = batchingMatrix * wq;
          wn = mat3(batchingMatrix) * wn;
        #endif
        #ifdef USE_INSTANCING
          wq = instanceMatrix * wq;
          wn = mat3(instanceMatrix) * wn;
        #endif
        vWPos = (modelMatrix * wq).xyz;
        vWNor = normalize(wn);${windows ? '\nvWin = win;\nvWio = wio;' : ''}`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uLamps, uSnow;
        uniform sampler2D tNoise;
        varying vec3 vTint, vWPos, vWNor;
        varying vec2 vUvM;
        ${windows ? 'varying vec4 vWin, vWio;' : ''}
        float gGlass = 0.0, gFlat = 0.0, gRough = 0.0;
        vec3 gGlow = vec3(0.0), gTilt = vec3(0.0);
        ${windows ? WINDOWS : ''}${head}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb *= vTint;
        ${body}
        ${windows ? FACADE : ''}
        if (uSnow > 0.0) {
          float sn = smoothstep(0.5, 0.78, vWNor.y + (texture2D(tNoise, vWPos.xz / 9.0).b - 0.5) * 0.35) * uSnow;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.84, 0.90), sn);
          gGlass *= 1.0 - sn;
          gFlat = max(gFlat, sn);
        }`,
      )
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}\nroughnessFactor = mix(roughnessFactor + gRough, 0.06, gGlass);`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - max(gGlass, gFlat);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal + mat3(viewMatrix) * gTilt, max(gGlass, gFlat)));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gGlow;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = mix(material.specularColor, vec3(0.13, 0.14, 0.15), gGlass);\nmaterial.specularColorBlended = mix(material.specularColorBlended, vec3(0.13, 0.14, 0.15), gGlass);');
  };
  m.customProgramCacheKey = () => `cz-s-${key}`;
  return m;
}

const FACADE = /* glsl */ `
{
  float big = texture2D(tNoise, vec2(vUvM.x + vWPos.x * 0.3 + vWPos.z * 0.3, vWPos.y) / 23.0).g;
  float fine = texture2D(tNoise, vec2(vUvM.x + vWPos.x + vWPos.z, vWPos.y * 0.35) / 5.0).b;
  diffuseColor.rgb *= 0.86 + 0.24 * big;
  // Streaks under every ledge, splashes at the foot.
  diffuseColor.rgb *= 1.0 - 0.14 * smoothstep(0.55, 0.9, fine);
}
if (vWin.z > 0.0) {
  float px = max(length(vec2(dFdx(vUvM.x), dFdy(vUvM.x))), length(vec2(dFdx(vUvM.y), dFdy(vUvM.y))));
  if (vUvM.x > 0.0 && vUvM.x < vWio.w) {
    vec2 cell = vWin.xy, at = vUvM / cell, id = floor(at);
    vec2 q = (at - id - 0.5) * cell;
    q.y -= vWio.x;
    vec2 h = vWin.zw * 0.5;
    float kind = floor(vWio.y), seed = vWio.z;
    vec3 trim = frameColour(floor(fract(vWio.y) * 16.0));
    vec3 Nw = normalize(vWNor), Tw = normalize(cross(vec3(0.0, 1.0, 0.0), Nw)), Vw = normalize(vWPos - cameraPosition);
    vec3 r = vec3(dot(Vw, Tw), Vw.y, max(-dot(Vw, Nw), 0.03));
    float set = kind == 2.0 ? 0.04 : kind == 3.0 ? 0.10 : 0.17;
    vec2 g = q + r.xy / r.z * set * smoothstep(1.2, 0.3, px * 8.0);
    float aa = px * 0.8 + 0.004;
    #define COVER(p, e) (smoothstep(aa, -aa, abs(p.x) - (e).x) * smoothstep(aa, -aa, abs(p.y) - (e).y))
    float hole = COVER(q, h), pane = COVER(g, h) * hole;
    if (kind == 5.0) {
      float top = h.y - h.x;
      float round_ = q.y > top ? smoothstep(aa, -aa, length(vec2(q.x, q.y - top)) - h.x) : 1.0;
      hole *= round_;
      pane *= round_;
    }
    // Sill, lintel, surround.
    if (kind == 1.0 || kind == 4.0 || kind == 5.0) {
      float sill = COVER((q + vec2(0.0, h.y + 0.07)), vec2(h.x + 0.11, 0.055));
      float under = COVER((q + vec2(0.0, h.y + 0.19)), vec2(h.x + 0.11, 0.06));
      diffuseColor.rgb *= 1.0 - 0.35 * under;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.48, 0.44), sill);
      float round_ = COVER(q, (h + 0.09)) * (kind == 5.0 ? 0.0 : 1.0);
      diffuseColor.rgb = mix(diffuseColor.rgb, kind == 4.0 ? diffuseColor.rgb * 1.25 : trim * 0.9 + 0.03, round_ * (1.0 - sill) * 0.85);
      if (kind == 4.0) {
        vec2 s = vec2(abs(q.x) - h.x - h.x * 0.52 - 0.06, q.y);
        float sh = COVER(s, vec2(h.x * 0.5, h.y + 0.03));
        float slat = 0.72 + 0.42 * smoothstep(0.2, 0.8, fract(q.y / 0.085)) * smoothstep(0.03, 0.01, px);
        diffuseColor.rgb = mix(diffuseColor.rgb, trim * slat, sh);
        gFlat = max(gFlat, sh);
      }
    }
    // Sides of the opening, darker towards the top.
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (q.y > h.y - 0.25 ? 0.45 : 0.75), hole * (1.0 - pane));
    float k = h21(id + seed), k2 = h21(id * 1.7 + seed + 4.0);
    float lit = 0.0;
    vec3 inside = kind == 2.0 ? vec3(0.020, 0.028, 0.034) : vec3(0.05, 0.05, 0.05);
    float close_ = smoothstep(0.16, 0.05, px);
    if (close_ > 0.0) inside = mix(inside, room(g + vec2(0.0, vWio.x), r, cell, id, seed, kind == 3.0 ? 6.0 : 4.2, lit) * (kind == 2.0 ? 0.22 : 0.32), close_);
    if (kind == 3.0) {
      // Goods in the window.
      vec2 sq = vec2(q.x + r.x / r.z * 0.7, q.y + r.y / r.z * 0.7);
      vec2 b = floor(vec2(sq.x / 0.34, (sq.y + h.y) / 0.42));
      float shelf = h21(b + seed + id * 3.0);
      if (b.y < 2.0 && shelf > 0.35) inside = mix(vec3(0.24, 0.16, 0.10), vec3(h21(b + 1.0), h21(b + 2.0), h21(b + 5.0)) * 0.42, 0.7) * (0.5 + 0.5 * close_);
    } else if (kind != 2.0) {
      // Curtains to the sides, or a blind from the top.
      float cloth = k > 0.62 ? smoothstep(-aa, aa, abs(g.x) - h.x * (0.95 - 0.75 * k2)) : k > 0.36 ? smoothstep(-aa, aa, g.y - h.y * (1.0 - 1.7 * k2)) : 0.0;
      vec3 stuff = mix(vec3(0.50, 0.47, 0.42), mix(vec3(0.34, 0.20, 0.15), vec3(0.20, 0.27, 0.32), h21(id + 2.0)), step(0.72, k2)) * (0.72 + 0.2 * sin(g.x * 42.0) * close_);
      inside = mix(inside, stuff * 0.55, cloth * 0.92);
    } else {
      float blind = k > 0.7 ? smoothstep(-aa, aa, g.y - h.y * (1.0 - 1.9 * k2)) : 0.0;
      inside = mix(inside, vec3(0.16, 0.16, 0.15), blind);
    }
    // Glazing bars.
    float bar = 1.0 - COVER(g, (h - (kind == 2.0 ? 0.035 : 0.06)));
    if (kind != 3.0 && vWin.z > 0.75) bar = max(bar, smoothstep(aa, -aa, abs(g.x) - 0.028));
    if (kind == 1.0 || kind == 5.0) bar = max(bar, smoothstep(aa, -aa, abs(g.y - h.y * 0.12) - 0.025));
    bar *= smoothstep(0.5, 0.12, px);
    float glass = pane * (1.0 - bar);
    diffuseColor.rgb = mix(diffuseColor.rgb, trim, pane * bar);
    diffuseColor.rgb = mix(diffuseColor.rgb, inside, glass);
    gFlat = max(gFlat, hole * (1.0 - glass));
    gGlass = glass;
    gTilt = (Tw * (k - 0.5) + vec3(0.0, k2 - 0.5, 0.0)) * (kind == 2.0 ? 0.035 : 0.05);
    // Someone is home.
    float on = step(kind == 3.0 ? 0.25 : 0.56, h21(id * 2.3 + seed + 8.0));
    gGlow = glass * on * uLamps * mix(vec3(1.0, 0.62, 0.30), vec3(0.85, 0.90, 1.0), step(0.75, k2) * (kind == 2.0 ? 1.0 : 0.4)) * (0.25 + 1.6 * inside.r) * 1.5;
  }
}
`;

/** Rock shows no stretched texture: it is projected from the side that faces most. */
const ROCK = /* glsl */ `
{
  vec3 aN = abs(vWNor);
  float band = texture2D(tNoise, vec2(0.13, vWPos.y / 46.0)).g;
  diffuseColor.rgb *= 0.75 + 0.5 * band;
  diffuseColor.rgb *= 0.8 + 0.4 * texture2D(tNoise, (vWPos.xz + vWPos.y) / 19.0).g;
}`;

let mats: Record<Mat, THREE.MeshStandardMaterial> | null = null;
export function surfaces(): Record<Mat, THREE.MeshStandardMaterial> {
  if (mats) return mats;
  const out = {} as Record<Mat, THREE.MeshStandardMaterial>;
  for (const [k, p] of Object.entries(PHOTO) as [Mat, [string, number, number, number, number]][]) {
    const m = new THREE.MeshStandardMaterial({ map: photo(p[0], p[1], true), normalMap: photo(`${p[0]}_n`, p[1], false), roughness: p[2], metalness: p[3], normalScale: new THREE.Vector2(p[4], p[4]) });
    out[k] = dress(m, isWall(k) ? 'wall' : k === 'rock' || k === 'strata' || k === 'pale' ? 'rock' : 'photo', isWall(k), k === 'rock' || k === 'strata' || k === 'pale' ? ROCK : '');
  }
  const plain = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  const scuff = 'diffuseColor.rgb *= 0.84 + 0.3 * texture2D(tNoise, (vWPos.xz + vWPos.yy) / 7.0).b;';
  out.steel = dress(plain({ roughness: 0.45, metalness: 0.75, side: THREE.DoubleSide }), 'plain2', false, scuff);
  out.flat = dress(plain({ roughness: 0.78 }), 'plain', false, scuff);
  out.gloss = dress(plain({ roughness: 0.28, metalness: 0.15 }), 'plain', false, scuff);
  out.rubber = dress(plain({ roughness: 0.92 }), 'plain', false, scuff);
  out.glass = dress(plain({ roughness: 0.06, metalness: 0 }), 'glass', false, 'gGlass = 1.0; gTilt = vec3(0.0); gGlow = vec3(1.0, 0.68, 0.36) * uLamps * 0.35 * step(0.5, fract(floor(vWPos.x / 3.0) * 0.37 + floor(vWPos.z / 3.0) * 0.61));');
  out.signs = dress(plain({ map: signTexture(), roughness: 0.55, side: THREE.DoubleSide, alphaTest: 0.5 }), 'signs', false, 'gGlow = diffuseColor.rgb * uLamps * 0.55;');
  out.decal = dress(plain({ map: signTexture(), roughness: 0.7, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 }), 'decal', false, 'diffuseColor.a *= 0.9 - 0.45 * smoothstep(0.5, 0.95, texture2D(tNoise, vWPos.xz / 3.0).a * 0.6 + texture2D(tNoise, vWPos.xz / 13.0).b * 0.5);');
  out.glow = dress(plain({ roughness: 0.5 }), 'glow', false, 'gGlow = diffuseColor.rgb * (0.25 + 5.0 * uLamps);');
  out.neon = dress(plain({ roughness: 0.4 }), 'neon', false, 'gGlow = diffuseColor.rgb * (0.7 + 4.5 * uLamps);');
  out.mesh = dress(plain({ map: chain(), roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide, transparent: true, depthWrite: false }), 'mesh', false);
  const hedge = loader.load('/assets/crumple/world/foliage-c.webp');
  hedge.colorSpace = THREE.SRGBColorSpace;
  hedge.anisotropy = 4;
  // One cell of the plant sheet, repeated by hand.
  out.hedge = dress(plain({ roughness: 0.95 }), 'hedge', false, 'vec2 hu = fract(vUvM / 1.1); diffuseColor.rgb *= textureGrad(tHedge, vec2(0.752, 0.002) + hu * 0.246, dFdx(vUvM) * 0.22, dFdy(vUvM) * 0.22).rgb;', 'uniform sampler2D tHedge;');
  out.hedge.userData.uniforms = { tHedge: { value: hedge } };
  return (mats = out);
}

/** Chain-link netting: thin wires that fade to a grey veil far away. */
function chain(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = 'rgba(205,212,218,.95)';
  g.lineWidth = 5;
  for (const s of [1, -1])
    for (let k = -128; k <= 256; k += 32) {
      g.beginPath();
      g.moveTo(k, s > 0 ? 0 : 128);
      g.lineTo(k + 128, s > 0 ? 128 : 0);
      g.stroke();
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 4);
  t.anisotropy = 8;
  return t;
}
