/**
 * What is under the skin: one shared look (skin edge, fat, muscle, bone, blood in the hollows) used by craters in the
 * body, by the faces of a cut and by loose pieces. All of it is procedural; there is no anatomy model behind it.
 */
import * as THREE from 'three';
import { BINS, type Cut } from '../sim/cut';
import { P, PARTS } from '../sim/body';
import { LIT, noise, probeEnd, probeMaps, shGLSL } from './surface';

/** k: 0 at the torn rim … 1 in the middle; R: size of the wound (m); p: where. Gives colour; h = fine relief (m). */
export const fleshGLSL = /* glsl */ `
vec3 bwFlesh(float k, float R, vec3 p, out float h, out float wet){
  float n1 = bwN(p*150.), n2 = bwN(p*390.), n3 = bwN(p*52.), n4 = bwN(vec3(p.x*60., p.y*420., p.z*60.));
  float f = k + (n3-.5)*.3;
  vec3 fat = vec3(.56,.27,.10)*(.65+.55*n2), meat = mix(vec3(.34,.022,.016), vec3(.17,.009,.008), n1)*(.7+.65*n4), deep = vec3(.045,.0028,.0022), bone = vec3(.60,.47,.31);
  vec3 c = mix(fat, meat, smoothstep(.05,.17,f)); c = mix(c, deep, smoothstep(.42,.95,f)*.82);
  float b = R > .024 ? smoothstep(.60,.68, bwN(p*64.+3.7))*smoothstep(.16,.3,f)*(1.-smoothstep(.72,.92,f)) : 0.;
  c = mix(c, bone*(.55+.6*n2), b*.92);
  float pool = smoothstep(.45,.62, n3*.6+n1*.4)*(1.-b*.7); c = mix(c, vec3(.10,.0045,.0035), pool*.62);
  h = n1*.0016+n4*.0009+n2*.0004+b*.0018-pool*.0007; wet = mix(.34,.13,pool); return c; }
vec3 bwBump(vec3 p, vec3 n, float dx, float dy, float side){ vec3 sx = dFdx(p), sy = dFdy(p), a = cross(sy,n), b = cross(n,sx); float d = dot(sx,a)*side; return normalize(abs(d)*n-sign(d)*(dx*a+dy*b)); }`;

/** Faces of cuts and loose pieces. aK: rim → middle, aT: 0 flesh, 1 bone, 2 marrow. */
export function fleshMaterial(sh: THREE.Vector3[]): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uEnvAvg = LIT.env;
    s.uniforms.uSH = { value: sh };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aK, aT; varying vec3 vP; varying float vK, vT;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vK = aK; vT = aT;\n#ifdef USE_INSTANCING\nvP += instanceMatrix[3].xyz*0. + vec3(float(gl_InstanceID)*.37);\n#endif');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vP; varying float vK, vT; uniform float uEnvAvg; float bwH1, bwW1;${shGLSL}${noise}${fleshGLSL}`)
      .replace('#include <map_fragment>', '{ vec3 c = bwFlesh(vK, .05, vP, bwH1, bwW1); float n = bwN(vP*210.); vec3 b = mix(vec3(.66,.53,.36), vec3(.30,.05,.03), smoothstep(.42,.72,bwN(vP*80.)))*(.7+.45*n), mr = vec3(.24,.03,.018)*(.6+.7*n); float t1 = smoothstep(.4,.6,vT), t2 = smoothstep(1.4,1.6,vT); diffuseColor.rgb = mix(mix(c, b, t1), mr, t2); bwW1 = mix(bwW1, .38, t1); }')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = bwW1;')
      .replace('#include <normal_fragment_maps>', 'normal = bwBump(-vViewPosition, normal, dFdx(bwH1), dFdy(bwH1), faceDirection);')
      .replace('#include <lights_fragment_maps>', probeMaps)
      .replace('#include <lights_fragment_end>', probeEnd);
  };
  m.customProgramCacheKey = () => 'flesh';
  return m;
}

/** Round bones seen in a cut: offset (share of the flesh's radius, across / forward) and radius (m). */
const BONES: Record<string, [number, number, number][]> = { head: [[0, -0.32, 0.017]], uarm: [[0, 0, 0.0115]], farm: [[0.3, 0, 0.0075], [-0.32, 0, 0.007]], hand: [[0.2, 0, 0.009], [-0.25, 0, 0.007]], thigh: [[0, 0.05, 0.0155]], shin: [[0.05, 0.28, 0.0135], [-0.4, -0.12, 0.006]], foot: [[0, 0, 0.015]] };
export const across = (n: THREE.Vector3): [THREE.Vector3, THREE.Vector3] => {
  const x = new THREE.Vector3(1, 0, 0).addScaledVector(n, -n.x);
  if (x.lengthSq() < 0.1) x.set(0, 0, 1).addScaledVector(n, -n.z);
  x.normalize();
  return [x, new THREE.Vector3().crossVectors(n, x)];
};

class Shape {
  pos: number[] = [];
  k: number[] = [];
  t: number[] = [];
  ix: number[] = [];
  add(p: THREE.Vector3, k: number, t: number): number {
    this.pos.push(p.x, p.y, p.z);
    this.k.push(k);
    this.t.push(t);
    return this.k.length - 1;
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aK', new THREE.Float32BufferAttribute(this.k, 1));
    g.setAttribute('aT', new THREE.Float32BufferAttribute(this.t, 1));
    g.setIndex(this.ix);
    g.computeVertexNormals();
    return g;
  }
}
const hash = (a: number, b: number, s: number): number => {
  const x = Math.sin(a * 127.1 + b * 311.7 + s * 74.7) * 43758.5453;
  return x - Math.floor(x);
};
/**
 * The raw face of a cut, in the bind pose. `side` 1 looks away from the body (the stump), −1 back at it (the piece that
 * came off). It starts a little inside the skin, so the torn edge of the skin always has flesh behind it.
 */
export function cutFace(c: Cut, r: Float32Array, x: THREE.Vector3, y: THREE.Vector3, side: 1 | -1): THREE.BufferGeometry {
  const s = new Shape(), p = new THREE.Vector3(), burst = c.falls < 0, n = c.n;
  const rings: [number, number][] = burst
    ? [[0.93, -0.03], [0.96, -0.008], [0.93, 0.008], [0.84, 0.006], [0.68, -0.006], [0.48, -0.019], [0.26, -0.026], [0.02, -0.028]]
    : side > 0
      ? [[0.92, -0.028], [0.955, -0.009], [0.9, 0.004], [0.74, 0.009], [0.52, 0.005], [0.28, 0.001], [0.02, 0]]
      : [[0.92, -0.024], [0.95, -0.007], [0.88, 0.003], [0.7, 0], [0.48, -0.005], [0.26, -0.007], [0.02, -0.007]];
  const rough = burst ? 0.011 : 0.0045, seg = BINS * 2;
  rings.forEach(([f, h], j) => {
    for (let i = 0; i < seg; i++) {
      const u = i / 2, a = r[Math.floor(u) % BINS]!, b = r[Math.ceil(u) % BINS]!, R = (a + b) / 2, w = ((u + 0.5) / BINS) * Math.PI * 2;
      const q = hash(i, j, c.seed) - 0.5, z = hash(Math.floor(i / 3), j, c.seed + 5) - 0.5;
      const rr = R * f * (1 + 0.05 * q), hh = (h + rough * (j > 1 ? q * 0.9 + z * 1.3 : z)) * (burst ? 1 : Math.min(1, R / 0.045)) - (burst ? (Math.cos(w) * R * f * c.tilt.dot(x) + Math.sin(w) * R * f * c.tilt.dot(y)) * c.ragged * 14 : 0);
      s.add(p.copy(c.at).addScaledVector(x, Math.cos(w) * rr).addScaledVector(y, Math.sin(w) * rr).addScaledVector(n, side * hh), Math.max(0, (1 - f) * 1.02 - 0.03), 0);
    }
  });
  for (let j = 0; j + 1 < rings.length; j++)
    for (let i = 0; i < seg; i++) {
      const a = j * seg + i, b = j * seg + ((i + 1) % seg), d = a + seg, e = b + seg;
      side > 0 ? s.ix.push(a, b, e, a, e, d) : s.ix.push(a, e, b, a, d, e);
    }
  const mid = r.reduce((q, v) => q + v, 0) / BINS, id = PARTS[c.part]!.id.replace(/[LR]$/, '');
  for (const [bx, by, br0] of BONES[id] ?? []) {
    const br = Math.min(br0, mid * 0.45), o = new THREE.Vector3().copy(c.at).addScaledVector(x, bx * mid).addScaledVector(y, -by * mid), tall = burst ? 0.004 : side > 0 ? 0.013 + 0.016 * hash(bx * 9, by, c.seed) : 0.007, m = 11;
    const ring = (f: number, h: number, t: number, rag: number): number => {
      const at = s.k.length;
      for (let i = 0; i < m; i++) {
        const w = (i / m) * Math.PI * 2;
        s.add(p.copy(o).addScaledVector(x, Math.cos(w) * br * f).addScaledVector(y, Math.sin(w) * br * f).addScaledVector(n, side * (h + rag * hash(i, bx * 7 + by, c.seed + 2))), 0.3, t);
      }
      return at;
    };
    const rs = [ring(1.05, -0.012, 1, 0), ring(1, tall * 0.6, 1, 0.004), ring(0.92, tall * 0.8, 1, 0.012), ring(0.55, tall * 0.6, 1, 0.009), ring(0.5, tall * 0.35, 2, 0), ring(0.05, tall * 0.3, 2, 0)];
    for (let j = 0; j + 1 < rs.length; j++) for (let i = 0; i < m; i++) { const a = rs[j]! + i, b = rs[j]! + ((i + 1) % m), d = rs[j + 1]! + i, e = rs[j + 1]! + ((i + 1) % m); side > 0 ? s.ix.push(a, b, e, a, e, d) : s.ix.push(a, e, b, a, d, e); }
  }
  if (burst)
    // What is left of the skull stands up round the edge in splinters.
    for (let i = 0; i < 15; i++) {
      const w = ((i + 0.7 * hash(i, 1, c.seed)) / 15) * Math.PI * 2, R = r[Math.floor((w / (Math.PI * 2)) * BINS) % BINS]! * 0.88, half = 0.007 + 0.011 * hash(i, 2, c.seed), up = 0.008 + 0.034 * hash(i, 3, c.seed) ** 1.6, lean = 0.5 + 0.7 * hash(i, 4, c.seed);
      const out = new THREE.Vector3().addScaledVector(x, Math.cos(w)).addScaledVector(y, Math.sin(w)), along = new THREE.Vector3().addScaledVector(x, -Math.sin(w)).addScaledVector(y, Math.cos(w));
      const at = (a: number, h: number, d: number): THREE.Vector3 => p.copy(c.at).addScaledVector(out, R + d + h * (lean - 0.6)).addScaledVector(along, a).addScaledVector(n, h - 0.012 - out.dot(c.tilt) * R * c.ragged * 14);
      const q = [at(-half, 0, 0).clone(), at(half, 0, 0).clone(), at(half * 0.55, up * 0.75, 0).clone(), at(-half * 0.2, up + 0.012, 0).clone(), at(-half * 0.8, up * 0.6, 0).clone()];
      for (const [d, t] of [[0.0022, 1], [-0.0022, 0.55]] as const) {
        const b = s.k.length;
        q.forEach((v) => s.add(p.copy(v).addScaledVector(out, d), 0.35, t));
        for (let k = 1; k < 4; k++) d > 0 ? s.ix.push(b, b + k, b + k + 1) : s.ix.push(b, b + k + 1, b + k);
      }
    }
  return s.geometry();
}

/** A ragged lump of flesh, and a curved flake of bone; both about 1 across, scaled per piece. */
export function lump(seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.5, 2), a = g.getAttribute('position') as THREE.BufferAttribute, k: number[] = [], t: number[] = [], v = new THREE.Vector3();
  for (let i = 0; i < a.count; i++) {
    v.fromBufferAttribute(a, i);
    const q = 1 + 0.55 * Math.sin(v.x * 9 + seed) * Math.sin(v.y * 8 + seed * 2) + 0.35 * Math.sin(v.z * 15 + seed * 3) * Math.sin(v.x * 13);
    v.multiplyScalar(q);
    a.setXYZ(i, v.x, v.y * 0.7, v.z);
    k.push(0.12 + 0.35 * hash(Math.round(v.x * 9), Math.round(v.y * 9), seed));
    t.push(0);
  }
  g.setAttribute('aK', new THREE.Float32BufferAttribute(k, 1));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(t, 1));
  g.computeVertexNormals();
  return g;
}
export function flake(): THREE.BufferGeometry {
  const s = new Shape(), p = new THREE.Vector3(), rim = [[-0.5, -0.1], [-0.25, -0.42], [0.2, -0.38], [0.5, 0.02], [0.3, 0.34], [-0.1, 0.46], [-0.4, 0.22]] as const;
  for (const [d, t] of [[0.05, 1], [-0.05, 0.4]] as const) {
    const b = s.add(p.set(0, 0.14 + d, 0), 0.4, t);
    for (const [x, z] of rim) s.add(p.set(x, d, z), 0.4, t);
    for (let i = 0; i < 7; i++) d > 0 ? s.ix.push(b, b + 1 + ((i + 1) % 7), b + 1 + i) : s.ix.push(b, b + 1 + i, b + 1 + ((i + 1) % 7));
  }
  for (let i = 0; i < 7; i++) { const j = (i + 1) % 7; s.ix.push(1 + i, 1 + j, 9 + j, 1 + i, 9 + j, 9 + i); }
  return s.geometry();
}
void P;
