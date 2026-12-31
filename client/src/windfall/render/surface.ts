import * as THREE from 'three';
import { DISTRICTS, HALF, N, STEP } from '../sim/island';

/** Windfall's painted surfaces: one texture array and one projection shared by land, buildings, props and rocks. */
export const SURFACES = ['planks', 'brick', 'copper', 'plaster', 'tiles', 'stone', 'setts', 'grass', 'straw', 'dirt', 'rock', 'sand', 'snow', 'bark', 'rubble', 'slate', 'boards', 'paper', 'panel', 'parquet', 'checker', 'thatch', 'plate', 'weave', 'joinery', 'limewash', 'pressed', 'stripe', 'flags', 'steel'] as const;
export const SUN = new THREE.Vector3(0.6, 0.52, 0.42).normalize();
const HIGH = DISTRICTS[0]!;
const v3 = (v: THREE.Vector3) => `vec3(${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)})`;

export const LAMPS = 8;
/** What rooms are lined with, by the numbers sim/rooms.ts deals out: colour and surface above the dado rail, below it, and how high the rail is. */
const LINING: Array<[number, number, number?, number?, number?]> = [[0, 25],
  [0xeadfc8, 25], [0x9db38c, 17, 0x5f7458, 18, 1.0], [0xb65b48, 27, 0x6f4030, 18, 1.0], [0x86a6b8, 17, 0xe8e2d4, 18, 1.0], [0xd4ab5c, 27, 0x8f683c, 18, 1.0], [0xa1754a, 18, 0x8f653f, 18, 1.0], [0xe6ece6, 25, 0xd2e4de, 1, 1.4], [0xefe3c4, 25, 0x9fb8a4, 16, 1.05], [0xe8e2d6, 1, 0x86a3a0, 1, 1.1],
  [0xb8745a, 1], [0xc0b39c, 14], [0xe4dcc8, 16], [0xb08c62, 0], [0xeed8b6, 25, 0xc07a52, 25, 0.95], [0xdcdfca, 25, 0x7a9a83, 25, 1.3], [0xe4d8c0, 25, 0xa4594a, 25, 1.3], [0xcabfa8, 5], [0x9aa5a3, 29], [0xd8b768, 17, 0xefe8da, 18, 1.0],
  [0xb98a58, 0], [0x80593c, 0], [0xb8834f, 19], [0xe2ddd0, 20], [0xd08a62, 20], [0xb8ad99, 28], [0xa0988c, 6], [0x9aa09c, 29], [0x9f3f3b, 23], [0xf2ecdd, 25], [0xa8845e, 0], [0xf0e9d8, 26]];
/** Shared by every material: filled in once by loadSurfaces / setLand. */
export const U = {
  tC: { value: null as THREE.Texture | null }, tD: { value: null as THREE.Texture | null },
  tH: { value: null as THREE.Texture | null }, tA: { value: null as THREE.Texture | null }, tB: { value: null as THREE.Texture | null }, tS: { value: null as THREE.Texture | null },
  /** Average colour of each surface, so a tint lands where you ask for it. */
  avg: { value: SURFACES.map(() => new THREE.Vector3(0.5, 0.5, 0.5)) },
  /** Lamps near the eye: where and how bright, and the room each one lights. */
  lampP: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4(0, -999, 0, 0)) }, lampA: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3(1, 1, 1)) }, lampB: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) },
  finA: { value: [] as THREE.Vector4[] }, finB: { value: [] as THREE.Vector4[] }, finH: { value: [] as number[] },
  time: { value: 0 }, foot: { value: new THREE.Vector3() }, mid: { value: new THREE.Vector3() },
};

for (const [a, la, b, lb, h] of LINING) { const v = (c: number, l: number) => { const k = new THREE.Color(c); return new THREE.Vector4(k.r, k.g, k.b, l); }; U.finA.value.push(v(a, la)); U.finB.value.push(v(b ?? a, lb ?? la)); U.finH.value.push(h ?? 0); }

// Haze that thickens near sea level and glows towards the sun. scene.fog: near = density, far = how fast it thins with height.
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogW;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogW = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif';
THREE.ShaderChunk.fog_pars_fragment = '#ifdef USE_FOG\n uniform vec3 fogColor; varying vec3 vFogW; uniform float fogNear; uniform float fogFar;\n#endif';
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
{ float fl = length(vFogW); vec3 fv = vFogW / max(fl, 1e-3); float ky = fogFar * vFogW.y;
  float od = fogNear * exp(-fogFar * max(cameraPosition.y, 0.0)) * fl * (abs(ky) > 1e-4 ? (1.0 - exp(-ky)) / ky : 1.0);
  float fa = 1.0 - exp(-od), sg = max(dot(fv, ${v3(SUN)}), 0.0);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * (1.0 + 0.9 * pow(sg, 5.0)) + vec3(0.55, 0.30, 0.10) * pow(sg, 9.0) * step(fogNear, 0.02), fa); }
#endif`;

export const NOISE = `
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }`;
const NS = SURFACES.length;
const ARRAYS = `
uniform highp sampler2DArray tC; uniform highp sampler2DArray tD; uniform vec3 avg[${NS}];
const float TILE[${NS}] = float[${NS}](2.4, 2.0, 2.4, 3.2, 2.2, 2.4, 3.0, 2.7, 3.1, 3.4, 6.0, 3.6, 4.0, 1.4, 2.6, 2.0, 1.6, 0.9, 1.0, 1.6, 1.2, 2.4, 2.0, 1.0, 1.3, 2.6, 1.2, 0.9, 2.4, 2.4);
const float METAL[${NS}] = float[${NS}](0.0, 0.0, 0.75, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.55, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.6);
// Pushes a normal by a painted bump on the plane it is projected along.
vec3 bump(vec3 n, vec2 d, int ax){ d = d * 2.0 - 1.0; vec3 o = ax == 1 ? vec3(d.x, 0.0, d.y) : ax == 0 ? vec3(0.0, d.y, d.x) : vec3(d.x, d.y, 0.0); return normalize(n + o); }`;
/** Lamplight, only inside the room that each lamp hangs in. */
const LAMPLIGHT = `
uniform vec4 lampP[${LAMPS}]; uniform vec3 lampA[${LAMPS}]; uniform vec3 lampB[${LAMPS}];
vec3 lamplight(vec3 p, vec3 n){ vec3 s = vec3(0.0); for (int i = 0; i < ${LAMPS}; i++) { if (lampP[i].w <= 0.0 || any(lessThan(p, lampA[i])) || any(greaterThan(p, lampB[i]))) continue;
  vec3 d = lampP[i].xyz - p; float q = dot(d, d); s += vec3(1.0, 0.66, 0.36) * lampP[i].w * (0.28 + 0.72 * max(dot(n, d) / sqrt(q + 1e-4), 0.0)) * 5.2 / (2.2 + q); } return s / (1.0 + 0.5 * s.r); }`;
const HGT = `
uniform highp sampler2D tH;
float landAt(vec2 w){ vec2 f = clamp((w + ${HALF.toFixed(1)}) / ${STEP.toFixed(1)}, vec2(0.0), vec2(${(N - 1.001).toFixed(3)})); ivec2 i = ivec2(floor(f)); vec2 u = f - vec2(i);
  float a = texelFetch(tH, i, 0).r, b = texelFetch(tH, i + ivec2(1,0), 0).r, c = texelFetch(tH, i + ivec2(0,1), 0).r, d = texelFetch(tH, i + ivec2(1,1), 0).r;
  return u.x + u.y <= 1.0 ? a + (b - a) * u.x + (c - a) * u.y : d + (c - d) * (1.0 - u.x) + (b - d) * (1.0 - u.y); }`;
type Shader = { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> };
const swap = (s: string, pairs: Array<[string, string]>) => { for (const [a, b] of pairs) { if (!s.includes(a)) throw new Error(`shader chunk missing: ${a}`); s = s.replace(a, b); } return s; };
/** Hooks shared by every painted material: `paint` fills col, nW (world normal), rgh, met, occ, glow and shade. */
function hook(m: THREE.MeshStandardMaterial, key: string, vPars: string, vMain: string, fPars: string, paint: string, bend?: string): void {
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (s: Shader) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = swap(s.vertexShader, [['#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vNW; varying vec4 vX;\n${vPars}`], ['#include <project_vertex>', `#include <project_vertex>\n{ vec4 wp = vec4(transformed, 1.0); vec3 wn = objectNormal;\n#ifdef USE_INSTANCING\n wp = instanceMatrix * wp; mat3 im = mat3(instanceMatrix); wn = im * (wn / vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2])));\n#endif\n vW = (modelMatrix * wp).xyz; vNW = mat3(modelMatrix) * wn; vX = vec4(0.0); ${vMain}
}`], ...(bend ? [['#include <begin_vertex>', bend] as [string, string]] : [])]);
    s.fragmentShader = swap(s.fragmentShader, [
      ['#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vNW; varying vec4 vX;\n${NOISE}${ARRAYS}${fPars}\nfloat occ = 1.0, rgh = 0.9, met = 0.0, shade = 1.0; vec3 nW, glow = vec3(0.0), bounce = vec3(0.0);`],
      ['#include <map_fragment>', `vec3 col = vec3(1.0); nW = normalize(vNW); if (!gl_FrontFacing) nW = -nW;\n${paint}\ndiffuseColor.rgb *= col;`],
      ['#include <color_fragment>', ''], ['#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rgh, 0.05, 1.0);'], ['#include <metalnessmap_fragment>', 'float metalnessFactor = met;'],
      ['#include <normal_fragment_maps>', 'normal = normalize(mat3(viewMatrix) * nW);'], ['#include <emissivemap_fragment>', 'totalEmissiveRadiance += glow;'],
      ['#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= shade; reflectedLight.directSpecular *= shade;'],
      ['#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= occ; reflectedLight.indirectSpecular *= occ * occ; reflectedLight.indirectDiffuse += bounce * diffuseColor.rgb;'],
    ]);
  };
}

const boxed = (layer: string) => `
  int L = ${layer}; vec3 an = abs(nW); int ax = an.y > 0.62 ? 1 : an.x > an.z ? 0 : 2; vec2 q = (ax == 1 ? vW.xz : ax == 0 ? vW.zy : vW.xy) / TILE[L];
  vec4 t = texture(tC, vec3(q, float(L))), d = texture(tD, vec3(q, float(L)));`;
const carried = (layer: string) => `
  int L = ${layer}; vec3 an = abs(normalize(vL)); int ax = an.y > 0.62 ? 1 : an.x > an.z ? 0 : 2; vec2 q = (ax == 1 ? vP.xz : ax == 0 ? vP.zy : vP.xy) / TILE[L] * 1.6;
  vec4 t = texture(tC, vec3(q, float(L))), d = texture(tD, vec3(q, float(L))); vec3 wx = dFdx(vW), wy = dFdy(vW); vec2 qx = dFdx(q), qy = dFdy(q); vec3 tx = wx * qy.y - wy * qx.y, ty = wy * qx.x - wx * qy.x; vec2 dn = d.rg * 2.0 - 1.0;`;
/** Large soft stains and rain streaks, so no wall reads as one repeated picture. */
const GRIME = `
  float big = vn(vW.xz * 0.23 + vW.y * 0.31), streak = vn(vec2((vW.x + vW.z) * 2.3, vW.y * 0.28));
  col *= mix(0.80, 1.12, big) * (ax == 1 ? 1.0 : mix(0.86, 1.04, streak));`;

/** Bends the unit block: aBox.z holds the shape (0 box, 1 sheet, 2 hipped corner, 3 filled gable), which way it is thin, and the finish on each of those two faces; aBox.w is the floor its rooms stand on. */
const BEND = `vec3 transformed = position;
  { int sh = int(mod(aBox.z + 0.1, 4.0)); if (sh > 0) { float sy = length(instanceMatrix[1].xyz), h = sh == 2 ? min(position.x, position.z) : position.x; transformed.y = position.y > 0.0 ? h : sh == 3 ? -0.5 : h - (mod(aBox.x, 64.0) > 31.5 ? 0.08 : 0.14 / sy); } }`;
export function blockDepth(): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.customProgramCacheKey = () => 'wf-block-depth';
  m.onBeforeCompile = (s: Shader) => { s.vertexShader = swap(s.vertexShader, [['#include <common>', '#include <common>\nattribute vec4 aBox;'], ['#include <begin_vertex>', BEND]]); };
  return m;
}
/** Walls, floors and roofs: size-aware bevels and worn edges outside, papered, panelled and lamplit inside. aBox.x = surface + 32 if it wears edges + 64 if it stands for a whole distant house; aBox.y = which way is indoors for plain pieces, plus damage. */
export function blockMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial();
  hook(m, 'wf-block', 'attribute vec4 aBox; varying vec3 vP; varying vec3 vS; varying vec3 vT; varying vec3 vL; flat varying vec4 vBox; flat varying vec3 vRX; flat varying vec3 vRZ;',
    'vP = transformed; vS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vT = instanceColor; vL = normal; vBox = aBox; vRX = instanceMatrix[0].xyz / vS.x; vRZ = instanceMatrix[2].xyz / vS.z;',
    `varying vec3 vP; varying vec3 vS; varying vec3 vT; varying vec3 vL; flat varying vec4 vBox; flat varying vec3 vRX; flat varying vec3 vRZ; uniform vec4 finA[32]; uniform vec4 finB[32]; uniform float finH[32];${LAMPLIGHT}`, `
  float shell = step(63.5, vBox.x), worn = step(31.5, mod(vBox.x, 64.0)); int code = int(vBox.z + 0.5), sh = code & 3, thin = (code >> 2) & 3;
  if (sh > 0 && abs(vL.y) > 0.5) { vec3 f = normalize(cross(dFdx(vW), dFdy(vW))); nW = dot(f, vNW) < 0.0 ? -f : f; }
  vec3 gn = nW; float to = thin == 1 ? gn.x : thin == 2 ? gn.y : thin == 3 ? gn.z : 0.0; int fin = to > 0.3 ? (code >> 4) & 31 : to < -0.3 ? (code >> 9) & 31 : 0;
  float up = vW.y - vBox.w; vec4 lin = fin > 0 ? (up < finH[fin] ? finB[fin] : finA[fin]) : vec4(vT, mod(vBox.x + 0.5, 32.0));${boxed('int(lin.a)')}
  vec3 dye = lin.rgb, vt = mix(vec3(dot(dye, vec3(0.3, 0.59, 0.11))), dye, fin > 0 ? 0.94 : 0.78); col = mix(vec3(dot(t.rgb / avg[L], vec3(0.34))), t.rgb / avg[L], 0.55) * vt * 0.9; rgh = d.a; met = METAL[L] * (fin > 0 ? 0.5 : 1.0); occ = d.b;
  // Mortar is paler than the brick or stone it holds.
  if (L == 1 || L == 14 || L == 28) { float mo = 1.0 - smoothstep(0.16, 0.46, t.a); col = mix(col, vec3(0.46, 0.42, 0.35) * (0.55 + 0.75 * dot(t.rgb / avg[L], vec3(0.33))), mo * (L == 1 ? 0.9 : L == 14 ? 0.62 : 0.8)); occ = mix(occ, 1.0, mo * 0.5); }
  if (fin == 0) {${GRIME}
  } else {
    // Skirting, dado rail, picture rail, and the dirt that gathers in corners.
    col *= mix(0.90, 1.06, vn(vW.xz * 0.6 + vW.y * 0.5));
    if (thin != 2 && vBox.w > -90.0) {
      float hd = finH[fin], rail = hd > 0.0 ? 1.0 - smoothstep(0.030, 0.036, abs(up - hd)) : 0.0, skirt = 1.0 - smoothstep(0.135, 0.141, up), crown = fin < 10 ? smoothstep(2.86, 2.866, up) : 0.0;
      vec3 wood = hd > 0.0 ? finB[fin].rgb * 0.8 : fin < 6 ? vec3(0.62, 0.55, 0.42) : dye * 0.62; float mould = max(rail, max(skirt * step(float(fin), 16.5), crown * step(0.5, hd)));
      col = mix(col, wood * 0.95, mould); rgh = mix(rgh, 0.45, mould); d.rg = mix(d.rg, vec2(0.5), mould);
      float lip = (hd > 0.0 ? exp(-abs(up - hd + 0.045) * 60.0) : 0.0) + exp(-abs(up - 0.145) * 70.0); col *= 1.0 - 0.35 * clamp(lip, 0.0, 1.0) * (1.0 - mould * 0.7);
      occ *= 1.0 - 0.45 * exp(-max(up, 0.0) * 5.0) - 0.30 * exp(-max(3.0 - up, 0.0) * 4.0);
    }
  }
  if (worn > 0.5) {
    vec3 e = (0.5 - abs(vP)) * vS + step(0.6, abs(vL)) * 9.0, k = 1.0 - smoothstep(0.0, 0.045, e); float m1 = max(k.x, max(k.y, k.z));
    vec3 en = sign(vP) * k; nW = normalize(nW + (vRX * en.x + vec3(0.0, en.y, 0.0) + vRZ * en.z) * 0.9);
    float chip = smoothstep(0.35, 0.8, m1 * 0.75 + (0.6 - t.a) * 0.7); col = mix(col, col * 1.45 + 0.05, chip * 0.6); occ *= 1.0 - 0.25 * m1;
  }
  if (shell > 0.5 && sh == 0 && abs(vL.y) < 0.5) {
    // Seen from afar its windows are painted on, a bay every two metres, as the real ones stand.
    vec2 w = vec2(abs(vL.x) > 0.5 ? (vP.z + 0.5) * vS.z / 2.0 : (vP.x + 0.5) * vS.x / 2.0, (0.5 - vP.y) * vS.y / 3.2), c = floor(w), f = fract(w); float is = step(h21(c + floor(vBox.w) * 0.37 + floor(vW.xz * 0.04)), 0.74);
    float glass = is * step(abs(f.x - 0.5), 0.26) * step(abs(f.y - 0.49), 0.215), rim = is * step(abs(f.x - 0.5), 0.34) * step(abs(f.y - 0.49), 0.275) - glass; float lod = 1.0 - smoothstep(0.25, 0.7, max(fwidth(w.x), fwidth(w.y)));
    col = mix(mix(col, vec3(0.62, 0.55, 0.42), rim * lod), vec3(0.035, 0.05, 0.055), glass * mix(0.35, 1.0, lod)); rgh = mix(rgh, 0.12, glass * lod); col *= 1.0 - 0.35 * step(f.y, 0.03) * lod;
  }
  nW = bump(nW, d.rg, ax);
  // Light indoors: less sky, a little warm bounce off the floorboards, and the lamps.
  int inn = int(floor(vBox.y + 0.001)); float hurt = fract(vBox.y + 0.001);
  if (hurt > 0.02) {
    // Cracks spread from a few lines to a web as it weakens.
    vec2 h = (ax == 1 ? vW.xz : ax == 0 ? vW.zy : vW.xy) * 1.55; h += (vec2(vn(h * 6.0), vn(h * 6.0 + 11.0)) - 0.5) * 0.10; vec2 ci = floor(h), cf = fract(h), near = vec2(0.0), to2 = vec2(0.0); float f1 = 9.0, edge = 9.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(float(i), float(j)), o = g + vec2(h21(ci + g), h21(ci + g + 37.0)) - cf; float q = dot(o, o); if (q < f1) { f1 = q; near = o; to2 = g; } }
    for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) { vec2 g = to2 + vec2(float(i), float(j)), o = g + vec2(h21(ci + g), h21(ci + g + 37.0)) - cf; if (dot(near - o, near - o) > 1e-4) edge = min(edge, dot(0.5 * (near + o), normalize(o - near))); }
    // Each shard's outline breaks through in its turn.
    float wide = (0.004 + 0.022 * hurt) * smoothstep(0.0, 0.35, hurt * 1.35 - vn(h * 0.9 + 3.0) * 0.95 + 0.12), line = smoothstep(wide, wide * 0.3, edge) * step(1e-4, wide); col = mix(col, col * 0.13, line); col *= 1.0 - 0.14 * hurt; occ *= 1.0 - 0.5 * line;
  }
  float indoors = fin > 0 ? 1.0 : inn == 0 ? 0.0 : inn == 1 ? step(0.5, gn.x) : inn == 2 ? step(0.5, -gn.x) : inn == 3 ? step(0.5, gn.z) : inn == 4 ? step(0.5, -gn.z) : inn == 5 ? 1.0 : step(0.5, -gn.y);
  occ *= mix(1.0, 0.34, indoors); bounce = vec3(0.17, 0.125, 0.085) * indoors; if (fin > 0) bounce += lamplight(vW, nW);`, BEND);
  return m;
}
/** Modelled trim and props: vertex colour is the tint, its alpha picks the surface. uA/uB recolour white and mid grey (kites). */
export function kitMaterial(local = false, a?: THREE.ColorRepresentation, b?: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: a === undefined ? THREE.FrontSide : THREE.DoubleSide }), A = { value: new THREE.Color(a ?? 0xffffff) }, B = { value: new THREE.Color(b ?? 0xffffff) };
  hook(m, `wf-kit-${local}-${a !== undefined}`, 'varying vec4 vT; varying vec3 vP; varying vec3 vL;', `vT = vec4(color.rgb, color.a); vP = position; vL = normal;
#ifdef USE_INSTANCING_COLOR
 // Red carries two flags on top of the colour: +2 only the white parts take it, +4 it stands indoors.
 // Window panes have no back: from indoors you look straight out.
 { float k = floor(instanceColor.r * 0.5 + 0.001); if (k < 1.5 && normal.z < -0.5 && color.a > 0.94 && color.a < 0.965 && color.b > color.r) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vec3 ic = vec3(instanceColor.r - k * 2.0, instanceColor.gb); vX.x = step(1.5, k); vT.rgb *= mod(k, 2.0) < 0.5 || min(color.r, min(color.g, color.b)) > 0.93 ? ic : vec3(1.0); }
#endif`, `varying vec4 vT; varying vec3 vP; varying vec3 vL; uniform vec3 uA; uniform vec3 uB;${local ? '' : LAMPLIGHT}`, `
  int l0 = int(floor(vT.a * 32.0));
  if (l0 >= 31) { col = vT.rgb; glow = vT.rgb * 1.6; rgh = 0.2; }
  else if (l0 == 30) { col = vT.rgb * 0.55; rgh = 0.06; met = 0.15; }
  else {${local ? carried('l0') : boxed('l0')}
    vec3 tint = vT.rgb; ${a !== undefined ? 'if (min(tint.r, min(tint.g, tint.b)) > 0.93) tint = uA; else if (abs(tint.r - 0.216) < 0.02 && abs(tint.b - 0.216) < 0.02) tint = uB;' : ''}
    tint = mix(vec3(dot(tint, vec3(0.3, 0.59, 0.11))), tint, 0.84); col = mix(vec3(dot(t.rgb / avg[L], vec3(0.34))), t.rgb / avg[L], 0.6) * tint * 0.92; rgh = d.a; met = METAL[L]; occ = d.b;
    ${local ? '' : GRIME}
    ${local ? 'float tl = max(length(tx), length(ty)); if (tl > 1e-9) nW = normalize(nW + (tx * dn.x + ty * dn.y) / tl);' : 'nW = bump(nW, d.rg, ax);'} }
  ${local ? '' : 'if (vX.x > 0.5) { occ *= 0.36; bounce = vec3(0.17, 0.125, 0.085) + lamplight(vW, nW); }'}`);
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => { base.call(m, s, r); s.uniforms.uA = A; s.uniforms.uB = B; };
  return m;
}
/** Rocks: painted from three sides at once, moss or snow settling on top. Instance colour: tint. */
export function rockMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial();
  hook(m, 'wf-rock', 'varying vec3 vT;', 'vT = instanceColor;', 'varying vec3 vT;', `
  vec3 bl = pow(abs(nW), vec3(5.0)); bl /= bl.x + bl.y + bl.z; vec3 p = vW / 3.4;
  vec4 a0 = texture(tC, vec3(p.zy, 10.0)), a1 = texture(tC, vec3(p.xz, 10.0)), a2 = texture(tC, vec3(p.xy, 10.0));
  vec4 d0 = texture(tD, vec3(p.zy, 10.0)), d1 = texture(tD, vec3(p.xz, 10.0)), d2 = texture(tD, vec3(p.xy, 10.0));
  vec4 t = a0 * bl.x + a1 * bl.y + a2 * bl.z; vec4 d = d0 * bl.x + d1 * bl.y + d2 * bl.z;
  nW = normalize(bump(nW, d0.rg, 0) * bl.x + bump(nW, d1.rg, 1) * bl.y + bump(nW, d2.rg, 2) * bl.z);
  col = t.rgb / avg[10] * 0.22 * vT * mix(0.75, 1.15, vn(vW.xz * 0.4 + vW.y)); rgh = d.a; occ = d.b;
  float cap = smoothstep(0.55, 0.85, nW.y + (t.a - 0.5) * 0.5);
  vec4 g = texture(tC, vec3(vW.xz / 2.7, vT.b > 1.0 ? 12.0 : 7.0)); if (vT.r < 1.25) col = mix(col, g.rgb * (vT.b > 1.0 ? 1.2 : 0.85), cap * (vT.b > 1.0 ? 1.0 : 0.6));`);
  return m;
}

const SPLAT = `
uniform highp sampler2D tA; uniform highp sampler2D tB; uniform highp sampler2D tS;`;
/** Golden and green drifts through the grass, shared by the land and the blades standing on it. */
const MEADOW = `vec3 meadow(vec2 p){ float a = vn(p * 0.021 + 3.0) * 0.65 + vn(p * 0.09) * 0.35; return mix(vec3(0.74, 0.92, 0.50), vec3(1.36, 1.04, 0.58), smoothstep(0.30, 0.70, a)); }
// Heather on the hook, fallen leaves under the amber woods.
vec3 country(vec3 c, vec2 z){ float l = dot(c, vec3(0.3, 0.6, 0.1)); c = mix(c, mix(c * vec3(0.92, 0.86, 0.95), l * vec3(1.42, 0.86, 1.16), z.x * 0.75), z.x); return mix(c, l * vec3(1.95, 0.80, 0.26), z.y * 0.74); }`;
/** The ground: seven surfaces blended by height, so grass grows between stones instead of fading over them. */
export function landMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial();
  hook(m, 'wf-land', '', '', `${SPLAT}${MEADOW}
vec4 gC(int l, vec2 q, vec2 dx, vec2 dy){ float s = 1.0 / TILE[l]; return textureGrad(tC, vec3(q * s, float(l)), dx * s, dy * s); }
vec4 gD(int l, vec2 q, vec2 dx, vec2 dy){ float s = 1.0 / TILE[l]; return textureGrad(tD, vec3(q * s, float(l)), dx * s, dy * s); }`, `
  vec2 suv = (vW.xz + ${HALF.toFixed(1)}) / ${(HALF * 2).toFixed(1)}; vec2 wob = (vec2(vn(vW.xz * 0.7), vn(vW.zx * 0.7 + 9.0)) - 0.5) / ${(HALF * 2).toFixed(1)} * 2.2;
  vec4 A = texture(tA, suv + wob), B = texture(tB, suv + wob), S = texture(tS, suv);
  float steep = 1.0 - nW.y, far = length(vW - cameraPosition);
  float rk = max(A.b, smoothstep(0.16, 0.34, steep + (vn(vW.xz * 0.5) - 0.5) * 0.1)) * (1.0 - B.g);
  float w[7]; w[0] = 0.0; w[1] = A.r; w[2] = A.g; w[3] = rk * 1.25; w[4] = A.a; w[5] = B.r * (1.0 - smoothstep(0.30, 0.5, steep)) * 1.3; w[6] = B.g * 1.3;
  w[0] = max(0.0, 1.0 - w[1] - w[2] - w[3] - w[4] - w[5] - w[6]);
  int id[7] = int[7](7, 8, 9, 10, 11, 12, 6);
  // Highrow: a carriageway of setts down the middle of each street, a kerb, and stone flags up to the houses.
  vec2 hp = vW.xz - vec2(${HIGH.x.toFixed(1)}, ${HIGH.z.toFixed(1)}), hs = abs(fract(hp / 24.0) - 0.5) * 24.0; float sd = min(hs.x, hs.y), town = step(max(abs(hp.x), abs(hp.y)), 98.0) * step(0.4, B.g); if (town * step(2.8, sd) > 0.5) id[6] = 28;
  // Other squares are laid out in bays, a course of flags round each.
  vec2 bay = vW.xz / 7.0, bg = abs(fract(bay) - 0.5) * 7.0; float bh = h21(floor(bay) + 3.0); if (town < 0.5 && far < 95.0 && (max(bg.x, bg.y) > 3.02 || bh > 0.86)) id[6] = 28;
  vec2 p = vW.xz, dx = dFdx(p), dy = dFdy(p), sx = vW.zy, sz = vW.xy, sxx = dFdx(sx), sxy = dFdy(sx), szx = dFdx(sz), szy = dFdy(sz);
  vec4 c[7]; float top = 0.0; vec3 bl = pow(abs(nW), vec3(4.0)); bl /= bl.x + bl.y + bl.z;
  for (int i = 0; i < 7; i++) { c[i] = vec4(0.0); if (w[i] > 0.02) {
    c[i] = i == 3 ? gC(10, sx, sxx, sxy) * bl.x + gC(10, p, dx, dy) * bl.y + gC(10, sz, szx, szy) * bl.z : gC(id[i], p, dx, dy);
    if (i != 6) { vec2 r = mat2(0.8, 0.6, -0.6, 0.8) * p * 0.27; vec4 k = i == 3 ? gC(10, sz * 0.23, szx * 0.23, szy * 0.23) * (1.0 - bl.y) + gC(10, r, dx * 0.27, dy * 0.27) * bl.y : gC(id[i], r, dx * 0.27, dy * 0.27); c[i] = mix(c[i], k, 0.40 + 0.35 * smoothstep(18.0, 90.0, far)); }
    c[i].rgb = mix(c[i].rgb, avg[id[i]] * (0.78 + 0.44 * vn(p * 0.17 + float(i) * 7.0)), (i == 3 ? 0.45 : 0.85) * smoothstep(40.0, 260.0, far));
    top = max(top, w[i] + c[i].a * 0.55); } }
  vec3 sum = vec3(0.0); vec4 det = vec4(0.0); float tot = 0.0; vec3 nn = vec3(0.0); float can = B.b;
  for (int i = 0; i < 7; i++) { float b = w[i] > 0.02 ? max(0.0, w[i] + c[i].a * 0.55 - top + 0.16) : 0.0; if (b > 0.0) {
    vec3 k = c[i].rgb;
    if (i == 0) k = country(k * meadow(p) * 1.05, S.ba); if (i == 1) k *= 1.08; if (i == 2 || i == 3 || i == 4) k *= mix(vec3(1.0), vec3(1.75, 0.86, 0.52) * (0.86 + 0.24 * sin(vW.y * 1.5 + vn(p * 0.05) * 4.0) * float(i == 3)), can);
    if (i == 6) { if (town < 0.5) { if (id[6] == 28) k *= mix(vec3(0.94), avg[6] / avg[28], smoothstep(45.0, 90.0, far)); k *= mix(0.80, 1.16, h21(floor(bay) + 8.0)) * mix(0.74, 1.10, vn(p * 0.31 + 5.0)); } k = mix(k, avg[9] * 0.72, 0.62 * smoothstep(0.60, 0.86, vn(p * 0.23) * 0.7 + (1.0 - c[i].a) * 0.42)); }
    if (i == 3) k *= 1.25; sum += k * b; tot += b;
    vec4 d; if (i == 3) { vec4 e0 = gD(10, sx, sxx, sxy), e1 = gD(10, p, dx, dy), e2 = gD(10, sz, szx, szy); d = e0 * bl.x + e1 * bl.y + e2 * bl.z; nn += (bump(nW, e0.rg, 0) * bl.x + bump(nW, e1.rg, 1) * bl.y + bump(nW, e2.rg, 2) * bl.z) * b; } else { d = gD(id[i], p, dx, dy); nn += bump(nW, d.rg, 1) * b; }
    det += d * b; } }
  col = sum / tot * 1.35; det /= tot; nW = normalize(mix(nn / tot, nW, smoothstep(60.0, 320.0, far) * 0.6)); rgh = det.a; occ = mix(det.b, 1.0, 0.2) * mix(0.35, 1.0, S.g);
  col *= mix(0.84, 1.14, vn(p * 0.045 + 20.0));
  if (town > 0.5) { float kf = 1.0 - smoothstep(60.0, 220.0, far), kerb = step(2.8, sd) * (1.0 - step(3.05, sd)), gut = smoothstep(2.1, 2.75, sd) * (1.0 - step(2.8, sd)); vec2 kd = hs.x < hs.y ? vec2(-sign(fract(hp.x / 24.0) - 0.5), 0.0) : vec2(0.0, -sign(fract(hp.y / 24.0) - 0.5));
    col = mix(col, vec3(0.42, 0.40, 0.36) * (0.8 + 0.4 * h21(floor((hs.x < hs.y ? p.yy : p.xx) * 1.1))), kerb * 0.8 * kf); col *= 1.0 - 0.42 * gut * kf; occ *= 1.0 - 0.4 * gut * kf; float lip = smoothstep(2.9, 2.8, sd) * step(2.8, sd); nW = normalize(nW + vec3(kd.x, 0.0, kd.y) * lip * 1.4 * kf); }
  float wet = 1.0 - smoothstep(-0.2, 0.9, vW.y + (vn(p * 0.6) - 0.5) * 0.5); col *= mix(1.0, 0.55, wet); rgh = mix(rgh, 0.35, wet);
  shade = mix(1.0, S.r, smoothstep(50.0, 58.0, length(vW.xz - mid.xz)));`);
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => { base.call(m, s, r); s.fragmentShader = s.fragmentShader.replace('uniform highp sampler2D tA;', 'uniform vec3 mid; uniform highp sampler2D tA;'); };
  return m;
}

/** Leaves: crown-shaped normals, sun glowing through from behind, wind by vertex colour. Instance colour: species tint. */
export function leafMaterial(map: THREE.Texture, normalMap: THREE.Texture | null): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.78, vertexColors: true }); void normalMap;
  m.alphaToCoverage = true;
  sway(m, 'wf-leaf', 1);
  return m;
}
const SWAY = `
  { vec3 base = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; float hh = length(instanceMatrix[1].xyz), ph = time * 1.4 + base.x * 0.07 + base.z * 0.05;
    vec3 off = vec3(sin(ph) + 0.6 * sin(ph * 2.3 + 1.0) + 0.7, 0.0, 0.4 * cos(ph * 1.3)) * 0.011 * color.g * position.y + vec3(sin(time * 5.0 + color.b * 40.0), cos(time * 4.3 + color.b * 60.0), 0.0) * 0.0035 * color.g; transformed += transpose(mat3(instanceMatrix)) * off / (hh * hh) * hh; }`;
function sway(m: THREE.MeshStandardMaterial, key: string, leafy: number): void {
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (s: Shader) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = swap(s.vertexShader, [['#include <common>', '#include <common>\nuniform float time; varying float vShade; varying vec3 vTint;'], ['#include <begin_vertex>', `#include <begin_vertex>\nvShade = color.r; vTint = instanceColor;${SWAY}`]]);
    s.fragmentShader = swap(s.fragmentShader, [['#include <common>', '#include <common>\nvarying float vShade; varying vec3 vTint;'],
      ['#include <color_fragment>', 'diffuseColor.rgb *= vTint * mix(0.45, 1.12, vShade);'],
      ['#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'],
      ['#include <lights_fragment_end>', `#include <lights_fragment_end>\n#if NUM_DIR_LIGHTS > 0\n{ vec3 sl = directionalLights[0].direction; float back = pow(max(dot(normalize(vViewPosition), -sl), 0.0), 2.0) * 0.9 + 0.22; reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * back * vShade * ${(0.13 * leafy).toFixed(2)}; }\n#endif`],
      ['#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= mix(0.35, 1.0, vShade); reflectedLight.indirectSpecular *= 0.25 * vShade;']]);
  };
}
/** Trees too far to need leaves: a picture of each, turned to face you, lit as if it were round. */
export function cardMaterial(map: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.45, roughness: 0.95 });
  m.alphaToCoverage = true;
  m.customProgramCacheKey = () => 'wf-card';
  m.onBeforeCompile = (s: Shader) => {
    s.vertexShader = swap(s.vertexShader, [['#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);'], ['#include <begin_vertex>', `mat3 im = mat3(instanceMatrix); float hh = dot(im[1], im[1]); vec3 at = instanceMatrix[3].xyz, to = cameraPosition - at; to.y = 0.0; to = normalize(to); vec3 rt = vec3(to.z, 0.0, -to.x);
  vec3 transformed = transpose(im) * (rt * position.x + vec3(0.0, position.y, 0.0)) / sqrt(hh);`],
      ['#include <defaultnormal_vertex>', 'mat3 im2 = mat3(instanceMatrix); vec3 t2 = cameraPosition - instanceMatrix[3].xyz; t2.y = 0.0; t2 = normalize(t2); vec3 transformedNormal = mat3(viewMatrix) * normalize(vec3(t2.z, 0.0, -t2.x) * position.x * 1.9 + vec3(0.0, position.y * 1.5 - 0.55, 0.0) + t2 * 0.55);']]);
    s.fragmentShader = swap(s.fragmentShader, [['#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'], ['#include <aomap_fragment>', 'reflectedLight.indirectSpecular *= 0.15;']]);
  };
  return m;
}
/** The same bending for a tree's shadow. */
export function leafDepth(map: THREE.Texture): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.42, side: THREE.DoubleSide });
  return m;
}
export function barkMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true });
  hook(m, 'wf-bark', 'varying vec2 vU; varying float vK;', 'vU = uv; vK = color.r;', 'varying vec2 vU; varying float vK;', 'vec4 t = texture(tC, vec3(vU * vec2(0.5, 0.6), 13.0)), d = texture(tD, vec3(vU * vec2(0.5, 0.6), 13.0)); vec3 soft = textureLod(tC, vec3(vU * vec2(0.5, 0.6), 13.0), 6.0).rgb; col = mix(soft, t.rgb, 0.52) * 1.35 * mix(0.6, 1.0, vK); rgh = 0.95; occ = d.b * vK; vec3 tx = normalize(cross(vec3(0.0, 1.0, 0.0), nW)); nW = normalize(nW + tx * (d.r * 2.0 - 1.0) * 1.2 + vec3(0.0, d.g * 2.0 - 1.0, 0.0));');
  return m;
}

/** Grass around the camera: one patch of tufts that wraps with you, planted by the land's own map. */
export function grassMaterial(map: THREE.Texture, span: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.92 });
  m.alphaToCoverage = true;
  m.customProgramCacheKey = () => `wf-grass-${span}`;
  m.onBeforeCompile = (s: Shader) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = swap(s.vertexShader, [['#include <common>', `#include <common>\nattribute vec4 aAt; uniform float time; uniform vec3 foot; uniform vec3 mid; varying float vTip; varying vec2 vG; varying float vSh; varying vec2 vZo;\n${NOISE}${HGT}${SPLAT}`],
      ['#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);'],
      ['#include <begin_vertex>', `vec2 cc = cameraPosition.xz + vec2(viewMatrix[0][2], viewMatrix[2][2]) * -${(span * 0.36).toFixed(1)}; vec2 jit = vec2(h21(aAt.zw * 91.7), h21(aAt.wz * 57.3)) * 0.02; vec2 g = cc + mod((aAt.xy + jit) * ${span.toFixed(1)} - cc, ${span.toFixed(1)}) - ${(span / 2).toFixed(1)}; vec2 guv = (g + ${HALF.toFixed(1)}) / ${(HALF * 2).toFixed(1)};
  vec4 gB = texture(tB, guv), gS = texture(tS, guv); float dd = length(g - cameraPosition.xz), keep = step(aAt.z, gB.a * 1.15 - 0.05) * (1.0 - smoothstep(${(span * 0.62).toFixed(1)}, ${(span * 0.84).toFixed(1)}, dd));
  float gh = landAt(g), sz = keep * mix(0.55, 1.15, fract(aAt.z * 7.3)) * mix(0.6, 1.25, vn(g * 0.11)); vTip = position.y; vG = g; vZo = gS.ba; vSh = mix(1.0, gS.r, smoothstep(50.0, 58.0, length(g - mid.xz))) ;
  float cs = cos(aAt.w), sn = sin(aAt.w); vec3 transformed = vec3(position.x * cs - position.z * sn, position.y, position.x * sn + position.z * cs) * vec3(sz, sz * 0.52, sz);
  float gust = vn(g * 0.06 - vec2(time * 0.9, time * 0.35)); transformed.xz += vec2(0.55, 0.22) * position.y * position.y * sz * (gust * 0.9 + 0.12 * sin(time * 4.0 + g.x * 2.0 + g.y));
  vec2 pu = g - foot.xz; float pd = length(pu); transformed.xz += pu / max(pd, 0.05) * (1.0 - smoothstep(0.2, 0.95, pd)) * 0.45 * position.y * step(abs(gh - foot.y), 1.0);
  transformed += vec3(g.x, gh - 0.03, g.y);`]]);
    s.fragmentShader = swap(s.fragmentShader, [['#include <common>', `#include <common>\nvarying float vTip; varying vec2 vG; varying float vSh; varying vec2 vZo;\n${NOISE}${MEADOW}`],
      ['#include <color_fragment>', 'diffuseColor.rgb = pow(diffuseColor.rgb, vec3(0.8)) * vec3(0.60, 0.66, 0.34) * meadow(vG) * mix(0.55, 1.55, vTip * vTip * 0.7 + vTip * 0.3); diffuseColor.rgb = country(diffuseColor.rgb, vZo);'],
      ['#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'],
      ['#include <lights_fragment_end>', `#include <lights_fragment_end>\nreflectedLight.directDiffuse *= vSh;\n#if NUM_DIR_LIGHTS > 0\n reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * pow(max(dot(normalize(vViewPosition), -directionalLights[0].direction), 0.0), 3.0) * 0.3 * vTip * vSh;\n#endif`],
      ['#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= mix(0.62, 1.15, vTip); reflectedLight.indirectSpecular *= 0.1;']]);
  };
  return m;
}

/** Sea, tarn and river: one sheet that knows how deep it is, clear at the edge, foaming on the shore. */
export function waterMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.08, metalness: 0 });
  hook(m, 'wf-water', '', '', `uniform float time;${HGT}
vec3 wave(vec2 p){ float e = 0.12; vec2 a = p * 0.35 + vec2(time * 0.32, time * 0.11), b = p * 0.93 - vec2(time * 0.25, -time * 0.34), c = p * 2.7 + vec2(-time * 0.5, time * 0.6); float h0 = vn(a) + vn(b) * 0.5 + vn(c) * 0.16; return vec3(h0 - (vn(a + vec2(e, 0)) + vn(b + vec2(e * 2.6, 0)) * 0.5 + vn(c + vec2(e * 5.0, 0)) * 0.16), h0, h0 - (vn(a + vec2(0, e)) + vn(b + vec2(0, e * 2.6)) * 0.5 + vn(c + vec2(0, e * 5.0)) * 0.16)); }`, `
  // Out past the last of the seabed it is simply deep, and that comes on gently, or the edge shows from the air.
  float inside = 1.0 - smoothstep(${(HALF - 90).toFixed(1)}, ${(HALF - 6).toFixed(1)}, max(abs(vW.x), abs(vW.z))), depth = mix(12.0, vW.y - landAt(vW.xz), inside), far = length(vW - cameraPosition); vec3 wv = wave(vW.xz);
  nW = normalize(vec3(wv.x * 0.55, 1.0, wv.z * 0.55) * vec3(mix(1.0, 0.03, smoothstep(25.0, 260.0, far)), 1.0, mix(1.0, 0.03, smoothstep(25.0, 260.0, far)))); rgh = mix(0.07, 0.24, smoothstep(40.0, 600.0, far));
  col = mix(vec3(0.075, 0.36, 0.33), vec3(0.006, 0.075, 0.105), smoothstep(0.2, 7.5, depth)) + vec3(0.0, 0.045, 0.04) * mix(wv.y, 0.8, smoothstep(25.0, 200.0, far)) * 0.4;
  float line = depth + (vn(vW.xz * 0.9) - 0.5) * 0.7, surf = smoothstep(0.75, 0.1, line) + smoothstep(0.16, 0.0, abs(fract(line * 0.55 - time * 0.13) - 0.5)) * smoothstep(2.6, 0.5, line) * 0.7;
  float foam = clamp(surf * smoothstep(0.35, 0.75, vn(vW.xz * 2.2 + time * 0.2) * 0.6 + vn(vW.xz * 6.0) * 0.4 + 0.12), 0.0, 1.0); col = mix(col, vec3(0.82, 0.86, 0.82), foam); rgh = mix(rgh, 0.8, foam);
  diffuseColor.a = max(foam, smoothstep(0.0, 1.5, depth) * 0.5 + 0.42 + 0.08 * smoothstep(2.5, 7.0, depth)) * smoothstep(-0.02, 0.10, depth) * (1.0 - smoothstep(7000.0, 13500.0, far));`);
  return m;
}

/** The sky is painted once into a picture: used behind everything and as the source of ambient light. */
export function bakeSky(r: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const rt = new THREE.WebGLRenderTarget(2048, 1024, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
  rt.texture.mapping = THREE.EquirectangularReflectionMapping;
  rt.texture.wrapS = THREE.RepeatWrapping;
  const m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: `varying vec2 u;${NOISE}
float fb(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 6; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1; a *= 0.5; } return s; }
float cl(vec2 p){ vec2 w = vec2(fb(p * 0.7 + 4.0), fb(p * 0.7 + 11.0)); return fb(p + w * 1.3); }
void main(){ float ph = (u.x - 0.5) * 6.2831853, th = (u.y - 0.5) * 3.14159265; vec3 d = vec3(cos(ph) * cos(th), sin(th), sin(ph) * cos(th)), S = ${v3(SUN)}; float y = max(d.y, 0.0), s = max(dot(d, S), 0.0);
  vec3 c = mix(vec3(0.62, 0.70, 0.74), vec3(0.085, 0.255, 0.50), pow(smoothstep(0.0, 0.85, y), 0.6)); c = mix(c, vec3(1.0, 0.74, 0.46), exp(-y * 9.0) * (0.35 + 0.65 * pow(s, 2.0))); c += vec3(1.0, 0.62, 0.28) * (pow(s, 6.0) * 0.32 + pow(s, 60.0) * 0.8);
  if (d.y > 0.012) { vec2 p = d.xz / (d.y + 0.10) * vec2(0.62, 0.85) + 7.0; float k = cl(p), k2 = cl(p + S.xz * 0.22), den = smoothstep(0.50, 0.74, k + 0.05 * (1.0 - y)), lit = clamp(0.62 + (k - k2) * 4.2, 0.12, 1.3);
    vec3 cc = mix(vec3(0.34, 0.38, 0.47), vec3(1.55, 1.28, 0.98), lit) * (1.0 + 1.3 * pow(s, 8.0)); c = mix(c, cc, den * smoothstep(0.012, 0.13, d.y) * 0.94); }
  c += vec3(1.0, 0.82, 0.56) * smoothstep(0.99925, 0.9997, s) * 26.0; if (d.y < 0.0) c = mix(c, vec3(0.20, 0.17, 0.12), smoothstep(0.0, -0.18, d.y));
  gl_FragColor = vec4(c, 1.0); }` });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m), s = new THREE.Scene();
  q.frustumCulled = false;
  s.add(q);
  r.setRenderTarget(rt);
  r.render(s, new THREE.Camera());
  r.setRenderTarget(null);
  m.dispose();
  return rt;
}
