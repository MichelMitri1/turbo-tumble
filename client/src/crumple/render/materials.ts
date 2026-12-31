/**
 * Car materials. A whole car is five draw calls: clear-coated paint, one "parts" material that
 * carries colour, roughness, metalness, AO and lamp ids per vertex (trim, chrome, lamps, seats,
 * tires…), glass, the number plate and the instruments.
 */
import * as THREE from 'three';

/** Slot name in the Blender file → surface. `lamp`: 1 head, 2 tail, 3 daytime strip (4 / 5: hidden layers behind the paint). */
export const SURFACES: Record<string, { color: string; rough: number; metal: number; lamp?: number }> = {
  trim: { color: '#141517', rough: 0.62, metal: 0 },
  gloss: { color: '#08090a', rough: 0.14, metal: 0 },
  lampbowl: { color: '#2a2d31', rough: 0.24, metal: 0.8 },
  headlight: { color: '#e9eef2', rough: 0.12, metal: 0.1, lamp: 1 },
  taillight: { color: '#7a0809', rough: 0.25, metal: 0, lamp: 2 },
  drl: { color: '#dfe6ec', rough: 0.25, metal: 0, lamp: 3 },
  grille: { color: '#0a0b0c', rough: 0.6, metal: 0.2 },
  under: { color: '#0b0b0c', rough: 0.95, metal: 0 },
  chrome: { color: '#d4d8dc', rough: 0.1, metal: 1 },
  mirror: { color: '#c9d3da', rough: 0.03, metal: 1 },
  interior: { color: '#26272a', rough: 0.82, metal: 0 },
  seat: { color: '#2f2925', rough: 0.58, metal: 0 },
  liner: { color: '#55524d', rough: 0.95, metal: 0 },
  liner2: { color: '#1a1b1c', rough: 0.8, metal: 0 },
  tire: { color: '#121212', rough: 0.88, metal: 0 },
  rim: { color: '#a4a8ae', rough: 0.26, metal: 0.95 },
  disc: { color: '#7d7975', rough: 0.36, metal: 0.95 },
  caliper: { color: '#a01519', rough: 0.4, metal: 0.2 },
  metal: { color: '#6f7276', rough: 0.42, metal: 0.9 },
  accent: { color: '#c4161c', rough: 0.45, metal: 0 },
  // Finishes the real cars add: wheels, calipers, stripes, bumpers.
  carbon: { color: '#17191b', rough: 0.3, metal: 0.2 },
  satin: { color: '#1b1d20', rough: 0.42, metal: 0.1 },
  gunmetal: { color: '#3b3e43', rough: 0.35, metal: 0.8 },
  silver: { color: '#b9bdc2', rough: 0.3, metal: 0.75 },
  gold: { color: '#a8803a', rough: 0.3, metal: 0.9 },
  white: { color: '#e8e8e2', rough: 0.25, metal: 0 },
  blue: { color: '#123c86', rough: 0.25, metal: 0 },
  yellow: { color: '#e0b012', rough: 0.3, metal: 0 },
  orange: { color: '#d9560d', rough: 0.3, metal: 0 },
  tan: { color: '#8a5a34', rough: 0.6, metal: 0 },
  amber: { color: '#d9760a', rough: 0.25, metal: 0 },
};
export const GLASS: Record<string, { color: string; alpha: number }> = {
  glass: { color: '#0b1013', alpha: 0.5 },
  headlens: { color: '#dfe8ee', alpha: 0.1 },
  taillens: { color: '#5a0406', alpha: 0.62 },
  amberlens: { color: '#c46a08', alpha: 0.6 },
};

export interface CarUniforms {
  /** Lamp brightness: head, tail, daytime strip. */
  uLamp: { value: THREE.Vector3 };
  /** 1 = working, 0 = smashed: front left, front right, rear left, rear right. */
  uLampOk: { value: THREE.Vector4 };
  /** 0 = whole, 1 = crazed, 2 = fallen out: windshield, rear, left, right. */
  uCrack: { value: THREE.Vector4 };
  /** How far the metal around each bone is bent (mean strain of its beams), one texel per bone. */
  uBend: { value: THREE.DataTexture };
}

const bendTexture = (bones: number): THREE.DataTexture => {
  const t = new THREE.DataTexture(new Float32Array(bones), bones, 1, THREE.RedFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
};

export const makeUniforms = (bones = 1): CarUniforms => ({
  uLamp: { value: new THREE.Vector3(0.35, 0.25, 0.8) },
  uLampOk: { value: new THREE.Vector4(1, 1, 1, 1) },
  uCrack: { value: new THREE.Vector4(0, 0, 0, 0) },
  uBend: { value: bendTexture(bones) },
});

const NOISE = /* glsl */ `
float czHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float czNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(czHash(i), czHash(i + vec3(1,0,0)), f.x), mix(czHash(i + vec3(0,1,0)), czHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(czHash(i + vec3(0,0,1)), czHash(i + vec3(1,0,1)), f.x), mix(czHash(i + vec3(0,1,1)), czHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;

/** Flat facets that meet in sharp edges, as folded sheet metal does (round noise looks like wax). */
const FOLDS = /* glsl */ `
float czFacet(vec3 x) {
  x = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6) * x;
  vec3 i = floor(x), f = fract(x);
  return mix(mix(mix(czHash(i), czHash(i + vec3(1,0,0)), f.x), mix(czHash(i + vec3(0,1,0)), czHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(czHash(i + vec3(0,0,1)), czHash(i + vec3(1,0,1)), f.x), mix(czHash(i + vec3(0,1,1)), czHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;

/**
 * Crumpled sheet metal. Where the lattice itself is bent (not merely shoved along) the skin folds
 * (noise tied to the rest position, so neighbouring panels wrinkle together and never split) and
 * the shading normal follows the real folded surface.
 */
function dent(sh: THREE.WebGLProgramParametersWithUniforms, u: CarUniforms): void {
  sh.uniforms.uBend = u.uBend;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>\nvarying float vDent;\nvarying float vBend;\nvarying vec3 vRest;\nuniform sampler2D uBend;\n${NOISE}${FOLDS}`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vDent = 0.0; vBend = 0.0;')
    .replace(
      '#include <skinning_vertex>',
      `#include <skinning_vertex>
      #ifdef USE_SKINNING
      {
        float d = length(transformed - position);
        vDent = d;
        ivec4 bi = ivec4(skinIndex + 0.5);
        vBend = dot(skinWeight, vec4(texelFetch(uBend, ivec2(bi.x, 0), 0).r, texelFetch(uBend, ivec2(bi.y, 0), 0).r, texelFetch(uBend, ivec2(bi.z, 0), 0).r, texelFetch(uBend, ivec2(bi.w, 0), 0).r));
        float k = smoothstep(0.02, 0.15, vBend);
        if (k > 0.0) {
          // One displacement field for every layer of the skin: what lies behind a panel moves with it.
          vec3 w = vec3(czFacet(position * 6.0), czFacet(position * 6.0 + 19.1), czFacet(position * 6.0 + 41.7)) - 0.5;
          vec3 w2 = vec3(czFacet(position * 13.0 + 3.3), czFacet(position * 13.0 + 23.9), czFacet(position * 13.0 + 57.1)) - 0.5;
          transformed += (w * vec3(0.05, 0.075, 0.085) + w2 * vec3(0.02, 0.03, 0.034)) * k;
          #ifdef CZ_LAYERS
            // The hidden backing sinks away from the paint as the space between them is squeezed out.
            float layer = floor(surf.w * 255.0 + 0.5);
            if (layer == 4.0) transformed -= objectNormal * 0.075 * k;
            else if (layer == 5.0) transformed += objectNormal * 0.095 * k;
          #endif
        }
      }
      #endif`,
    );
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vDent;\nvarying float vBend;\nvarying vec3 vRest;\n${NOISE}`).replace(
    '#include <normal_fragment_begin>',
    `#include <normal_fragment_begin>
    {
      float dk = smoothstep(0.012, 0.07, vBend);
      if (dk > 0.0) {
        vec3 fn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        normal = normalize(mix(normal, fn, dk * 0.82));
        nonPerturbedNormal = normal;
      }
    }`,
  );
}

const AO_CHUNK = `
  { float ao = vAO; reflectedLight.indirectDiffuse *= ao;
    #if defined( USE_CLEARCOAT )
      // A camera balanced for sunlight takes most of the blue out of the sky a lacquer mirrors, or
      // red and orange paint turn pink on every surface that faces up.
      clearcoatSpecularIndirect = 0.8 * mix(1.0, ao, 0.8) * mix(vec3(dot(clearcoatSpecularIndirect, vec3(0.2126, 0.7152, 0.0722))), clearcoatSpecularIndirect, 0.35);
    #endif
    reflectedLight.indirectSpecular *= mix(1.0, ao, 0.85); }`;

let flake: THREE.DataTexture | null = null;
function flakeNormals(): THREE.DataTexture {
  if (flake) return flake;
  const n = 128;
  const d = new Uint8Array(n * n * 4);
  let s = 7;
  const r = () => ((s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  for (let i = 0; i < n * n; i++) d.set([128 + r() * 70, 128 + r() * 70, 230, 255], i * 4);
  flake = new THREE.DataTexture(d, n, n);
  flake.wrapS = flake.wrapT = THREE.RepeatWrapping;
  flake.repeat.set(9, 9);
  flake.generateMipmaps = true;
  flake.minFilter = THREE.LinearMipmapLinearFilter;
  flake.magFilter = THREE.LinearFilter;
  flake.needsUpdate = true;
  return flake;
}

export function paintMaterial(color: string, u: CarUniforms = makeUniforms()): THREE.MeshPhysicalMaterial {
  const c = new THREE.Color(color);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  // Pale solid colours carry little metal flake; dark and saturated ones look metallic.
  const m = new THREE.MeshPhysicalMaterial({ color: c, metalness: hsl.l > 0.75 ? 0.08 : 0.42, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.035, normalMap: flakeNormals(), normalScale: new THREE.Vector2(0.16, 0.16) });
  m.onBeforeCompile = (sh) => {
    dent(sh, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float ao;\nvarying float vAO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAO = ao;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vAO;')
      .replace('#include <aomap_fragment>', AO_CHUNK)
      // Bare metal and scratches where the skin is badly folded.
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // How sharply it folds here, not how far it has moved: a shoved panel keeps its paint.
        float czFold = smoothstep(0.3, 1.1, length(fwidth(vec2(vDent, 0.0))) / max(length(fwidth(vRest)), 1e-4)) * smoothstep(0.03, 0.12, vBend);
        float czStreak = czNoise(vRest * vec3(16.0, 90.0, 16.0)) * 0.6 + czNoise(vRest * vec3(46.0, 60.0, 46.0) + 7.3) * 0.4;
        float czScuff = czFold * smoothstep(0.60 - 0.06 * czFold, 0.68, czStreak);
        diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.18 * czFold), vec3(0.24, 0.235, 0.23), czScuff * 0.8);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.7, czScuff);');
  };
  m.customProgramCacheKey = () => 'cz-paint';
  return m;
}

/** Everything that isn't paint or glass. */
export function partsMaterial(u: CarUniforms | null): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  const un = u ?? makeUniforms();
  m.defines = { ...m.defines, CZ_LAYERS: '', ...(u ? { CZ_BODY: '' } : {}) };
  m.onBeforeCompile = (sh) => {
    dent(sh, un);
    Object.assign(sh.uniforms, un);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 surf;\nvarying vec4 vSurf;\nvarying float vAO;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf; vAO = surf.z;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vSurf;\nvarying float vAO;\nuniform vec3 uLamp;\nuniform vec4 uLampOk;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurf.x + (czNoise(vRest * 60.0) - 0.5) * 0.12 * step(0.5, vSurf.x), 0.03, 1.0);\n// Lips and sills just above the road are dull with dust, or their flat tops mirror the sky.\nfloat czLow = 0.0;\n#ifdef CZ_BODY\nczLow = (1.0 - smoothstep(0.16, 0.24, vRest.y)) * step(vSurf.y, 0.5);\n#endif\nroughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.8), czLow);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace(
        '#include <emissivemap_fragment>',
        `{
          float id = floor(vSurf.w * 255.0 + 0.5);
          bool rightSide = vRest.x > 0.0;
          float okF = rightSide ? uLampOk.y : uLampOk.x, okR = rightSide ? uLampOk.w : uLampOk.z;
          if (id == 1.0) totalEmissiveRadiance += vec3(1.0, 0.94, 0.82) * uLamp.x * okF;
          else if (id == 2.0) totalEmissiveRadiance += vec3(1.0, 0.05, 0.025) * uLamp.y * okR;
          else if (id == 3.0) totalEmissiveRadiance += vec3(0.86, 0.93, 1.0) * uLamp.z * okF;
        }`,
      )
      .replace('#include <aomap_fragment>', `${AO_CHUNK}\nreflectedLight.indirectSpecular *= 1.0 - 0.7 * czLow;\nreflectedLight.directSpecular *= 1.0 - 0.7 * czLow;`);
  };
  m.customProgramCacheKey = () => 'cz-parts';
  return m;
}

export function glassMaterial(u: CarUniforms): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.03, metalness: 0, transparent: true, depthWrite: false, envMapIntensity: 1.25, specularIntensity: 1 });
  m.onBeforeCompile = (sh) => {
    dent(sh, u);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 pane;\nvarying vec2 vPane;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPane = pane;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vPane;
        uniform vec4 uCrack;`,
      )
      .replace(
        'void main() {',
        `float czCells(vec3 p) {
          vec3 i = floor(p), f = fract(p); float a = 9.0, b = 9.0;
          for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
            vec3 o = vec3(float(x), float(y), float(z));
            vec3 h = vec3(czHash(i + o), czHash(i + o + 7.3), czHash(i + o + 13.7));
            float d = length(o + h - f);
            if (d < a) { b = a; a = d; } else if (d < b) b = d;
          }
          return b - a;
        }
        void main() {`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.a = vPane.x;
        float pid = floor(vPane.y * 255.0 + 0.5);
        float crack = pid == 1.0 ? uCrack.x : pid == 2.0 ? uCrack.y : pid == 3.0 ? uCrack.z : pid == 4.0 ? uCrack.w : 0.0;
        float czLine = 0.0;
        if (crack > 1.5) discard;
        if (crack > 0.05) {
          float e = min(czCells(vRest * 9.0), czCells(vRest * 23.0) * 1.6);
          czLine = (1.0 - smoothstep(0.02, 0.09, e)) * min(1.0, crack);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.8, 0.82), czLine * 0.9);
          diffuseColor.a = max(mix(diffuseColor.a, 0.62, crack * 0.5), czLine * 0.85);
        }`,
      )
      // Reflections stay visible however clear the glass is.
      .replace('#include <opaque_fragment>', 'diffuseColor.a = clamp(diffuseColor.a + dot(reflectedLight.indirectSpecular + reflectedLight.directSpecular, vec3(0.33)) * 0.8, 0.0, 1.0);\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'cz-glass';
  return m;
}

const plates: THREE.Texture[] = [];
export function plateTexture(k: number): THREE.Texture {
  k %= 8;
  if (plates[k]) return plates[k]!;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 112;
  const g = c.getContext('2d')!;
  g.fillStyle = '#eeeee6';
  g.fillRect(0, 0, 512, 112);
  g.strokeStyle = '#1b1e24';
  g.lineWidth = 5;
  g.strokeRect(5, 5, 502, 102);
  g.fillStyle = '#d2571b';
  g.fillRect(9, 9, 44, 94);
  g.fillStyle = '#111';
  g.font = '700 80px "Barlow Condensed", "Arial Narrow", Arial';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const L = 'ABCDEFGHJKLMNPRSTVWXYZ';
  let s = k * 7919 + 13;
  const r = (n: number) => (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) % n;
  g.fillText(`${L[r(22)]}${L[r(22)]}${L[r(22)]} ${100 + r(899)}`, 284, 60);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.flipY = false;
  return (plates[k] = t);
}
