import * as THREE from 'three';
import type { Attachments, WeaponDef } from '../sim/weapons';
import { cloneModel } from './assets';
import { applyCamo } from './camo';

/**
 * A weapon with its camo and attachments, in "holder" space: the web of the right hand on the pistol grip at the
 * origin, muzzle towards −z, y up, metres. Shared by the first-person view, the menu previews and the bodies' gun.
 * Models and their sockets come from tools/blender/zh (see docs/zero-hour/art-guide.md).
 */
export type Hold = 'under' | 'vgrip' | 'pistol';
export interface GunSockets {
  hold: Hold;
  /** Half width of the handguard under the left palm. */
  foreR: number;
  muzzle: THREE.Vector3;
  eject: THREE.Vector3;
  fore: THREE.Vector3;
  /** Rear sight, at sight-line height. */
  sight: THREE.Vector3;
  rail: THREE.Vector3;
  bolt: THREE.Vector3;
  mag: THREE.Vector3;
  magDir: THREE.Vector3;
  stroke: number;
  kind: 'mag' | 'pump' | 'clip' | 'revolver' | 'hinge';
  hinge: number;
}
export interface GunBuild {
  gun: THREE.Group;
  sock: GunSockets;
  /** Moving parts, pivoted at the gun's origin (a hinged barrel at its pin). */
  mag: THREE.Object3D;
  bolt: THREE.Object3D;
  /** Reticle to show while aiming (red dot / holo). */
  reticle: THREE.Object3D | null;
  /** Eye relief for this sight. */
  relief: number;
  /** End of the barrel or suppressor. */
  muzzle: THREE.Vector3;
}

/** glTF gun axes (x muzzle, y up, z right) → holder axes. */
const conv = (a: number[] | null | undefined, d = [0, 0, 0]): THREE.Vector3 => {
  const v = a ?? d;
  return new THREE.Vector3(v[2]!, v[1]!, -v[0]!);
};

const socks = new Map<string, GunSockets>();
export function gunSockets(model: string, data: Record<string, unknown> | undefined): GunSockets {
  let s = socks.get(model);
  if (s) return s;
  const u = (data ?? {}) as Record<string, never>;
  const dir = conv(u.magDir, [0.12, -1, 0]).normalize();
  s = {
    hold: u.hold ?? 'under', foreR: u.foreR ?? 0.022, stroke: u.stroke ?? 0, hinge: u.hinge ?? 0,
    muzzle: conv(u.muzzle, [0.5, 0.04, 0]), eject: conv(u.eject, [0.1, 0.05, 0]), fore: conv(u.fore, [0.3, 0.01, 0]), sight: conv(u.sight, [0, 0.1, 0]), rail: conv(u.rail, [0.08, 0.08, 0]),
    bolt: conv(u.bolt, [0.05, 0.05, 0]), mag: conv(u.mag, [0.12, -0.08, 0]), magDir: dir,
    kind: u.pump ? 'pump' : u.clip ? 'clip' : u.revolver ? 'revolver' : u.hinge ? 'hinge' : 'mag',
  };
  if (data) socks.set(model, s);
  return s;
}

/**
 * Surface finish. Every material reads the model's baked wear map (R occlusion, G exposed edges, B crevice grime) and
 * adds fine machining / moulding grain, so metal, polymer, rubber and wood stay distinct under any light.
 * Materials are the shared cached ones: this runs once per material.
 */
const finished = new WeakSet<THREE.Material>();
const FINISH: Record<string, { edge: string; wear: number; grain: number; fine: number; lift?: number }> = {
  alu: { edge: '#8d9094', wear: 0.55, grain: 0.1, fine: 900, lift: 1.9 },
  steel: { edge: '#a6a8ab', wear: 0.6, grain: 0.14, fine: 700, lift: 1.6 },
  bright: { edge: '#d8dadd', wear: 0.4, grain: 0.1, fine: 600 },
  brass: { edge: '#e8c98a', wear: 0.3, grain: 0.1, fine: 600 },
  poly: { edge: '#5a5b5d', wear: 0.28, grain: 0.1, fine: 1500, lift: 1.7 },
  grip: { edge: '#4a4a4b', wear: 0.2, grain: 0.22, fine: 1100, lift: 1.5 },
  tan: { edge: '#cdb892', wear: 0.3, grain: 0.1, fine: 1400 },
  olive: { edge: '#8c8d72', wear: 0.35, grain: 0.1, fine: 1200 },
  wood: { edge: '#a9764a', wear: 0.4, grain: 0.0, fine: 300 },
};
export const WEAR_GLSL = `varying vec3 vGfP;
float gfHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float gfNoise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(gfHash(i), gfHash(i + vec3(1,0,0)), f.x), mix(gfHash(i + vec3(0,1,0)), gfHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(gfHash(i + vec3(0,0,1)), gfHash(i + vec3(1,0,1)), f.x), mix(gfHash(i + vec3(0,1,1)), gfHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
vec3 gfWear(){
#ifdef USE_AOMAP
  return texture2D(aoMap, vAoMapUv).rgb;
#else
  return vec3(1.0, 0.0, 0.0);
#endif
}`;
export function gunFinish(model: THREE.Object3D): void {
  model.traverse((n) => {
    const m = n as THREE.Mesh;
    if (!m.isMesh) return;
    for (const src of Array.isArray(m.material) ? m.material : [m.material]) {
      const mat = src as THREE.MeshStandardMaterial;
      if (finished.has(mat)) continue;
      finished.add(mat);
      if (mat.name === 'glass') {
        Object.assign(mat, { transparent: true, opacity: 0.16, depthWrite: false, roughness: 0.04, metalness: 0 });
        mat.color.set('#6fb4d8');
        continue;
      }
      if (mat.name === 'glow') {
        mat.emissive.copy(mat.color);
        mat.emissiveIntensity = 1.6;
        continue;
      }
      const f = FINISH[mat.name];
      if (!f) continue;
      if (f.lift) mat.color.multiplyScalar(f.lift);
      const u = { gfEdge: { value: new THREE.Color(f.edge) }, gfK: { value: new THREE.Vector4(f.wear, f.grain, f.fine, mat.name === 'wood' ? 1 : 0) } };
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, u);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGfP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGfP = position;');
        sh.fragmentShader = sh.fragmentShader
          .replace('void main() {', `${WEAR_GLSL}\nuniform vec3 gfEdge; uniform vec4 gfK;\nvoid main() {`)
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
  vec3 gfW = gfWear();
  float gfBig = gfNoise(vGfP * 55.0);
  float gfScr = smoothstep(0.62, 0.9, gfNoise(vec3(vGfP.x * 60.0, vGfP.y * 420.0, vGfP.z * 420.0)));
  float gfEdgeK = clamp(gfW.g * (0.55 + 0.9 * gfBig) * gfK.x + gfScr * 0.05 * gfK.x, 0.0, 1.0);
  if (gfK.w > 0.5) { float g = gfNoise(vec3(vGfP.x * 26.0, vGfP.y * 330.0 + gfBig * 2.0, vGfP.z * 330.0)); diffuseColor.rgb *= 0.78 + 0.34 * g; }
  diffuseColor.rgb *= 0.9 + 0.2 * gfBig;
  diffuseColor.rgb = mix(diffuseColor.rgb, gfEdge, gfEdgeK);
  diffuseColor.rgb *= mix(1.0, 0.5, gfW.b) * (0.55 + 0.45 * gfW.r);`,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            '#include <roughnessmap_fragment>\n  roughnessFactor = clamp(roughnessFactor * (0.85 + 0.3 * gfBig) + (gfNoise(vGfP * gfK.z) - 0.5) * gfK.y + gfW.b * 0.25 - gfEdgeK * 0.12, 0.1, 1.0);',
          );
      };
      mat.customProgramCacheKey = () => 'zhfinish';
    }
  });
}

const pivot = (model: THREE.Object3D, name: string): THREE.Group => {
  const g = new THREE.Group();
  const n = model.getObjectByName(name);
  if (n) {
    n.parent!.add(g);
    g.add(n);
  }
  return g;
};

export function assembleGun(def: WeaponDef, att: Attachments, camo: string): GunBuild {
  const gun = new THREE.Group();
  const model = cloneModel(def.model);
  gunFinish(model);
  applyCamo(model, camo);
  const sock = gunSockets(def.model, model.userData);
  const mag = pivot(model, 'mag');
  const bolt = pivot(model, 'bolt');
  const irons = model.getObjectByName('irons');
  model.rotation.y = Math.PI / 2; // model +x (muzzle) → −z
  gun.add(model);
  let reticle: THREE.Object3D | null = null;
  const s: GunSockets = { ...sock };
  const pistol = def.cls === 'pistol';
  let relief = pistol ? 0.36 : 0.15;
  if (!def.scoped && att.optic !== 'iron') {
    const optic = makeOptic(att.optic);
    const info = optic.userData as { eye?: number };
    optic.position.copy(sock.rail);
    gun.add(optic);
    if (irons && !pistol) irons.visible = false;
    s.sight = sock.rail.clone().add(new THREE.Vector3(0, info.eye ?? 0.035, 0));
    reticle = optic.getObjectByName('reticle') ?? null;
    relief = pistol ? 0.34 : att.optic === 'acog' ? 0.1 : 0.17;
  }
  const muzzle = sock.muzzle.clone();
  if (att.muzzle === 'suppressor') {
    const sup = part('suppressor');
    sup.position.copy(sock.muzzle);
    if (def.cls === 'shotgun') sup.scale.set(1.25, 1.25, 1);
    gun.add(sup);
    muzzle.z -= (sup.userData.length as number | undefined) ?? 0.16;
  }
  if (att.under === 'grip' && !pistol && sock.hold === 'under') {
    const grip = part('vgrip');
    grip.position.copy(sock.fore);
    // On a pump gun the grip rides with the slide.
    gun.add(grip);
    s.hold = 'vgrip';
    s.fore = sock.fore.clone().add(new THREE.Vector3(0, -0.03, 0));
    s.foreR = 0.016;
  }
  if (att.under === 'laser') {
    const laser = makeLaser();
    if (pistol) laser.position.set(0, sock.muzzle.y - 0.024, sock.muzzle.z * 0.62);
    else laser.position.set(-(sock.foreR + 0.012), sock.fore.y + sock.foreR + 0.004, sock.fore.z - 0.075);
    if (!pistol) laser.rotation.z = -Math.PI / 2;
    gun.add(laser);
  }
  return { gun, sock: s, mag, bolt, reticle, relief, muzzle };
}

/** An accessory model in holder axes (its sockets in userData). */
function part(name: string): THREE.Group {
  const g = new THREE.Group();
  const m = cloneModel(`att-${name}`);
  gunFinish(m);
  m.rotation.y = Math.PI / 2;
  g.add(m);
  g.userData = { ...m.userData };
  return g;
}

const RED = new THREE.MeshBasicMaterial({ color: '#ff2418', transparent: true, opacity: 0.96, depthWrite: false, toneMapped: false });
export function makeOptic(kind: Attachments['optic']): THREE.Group {
  if (kind === 'iron') return new THREE.Group();
  const g = part(kind);
  const u = g.userData as { eye?: number; glass?: number; front?: number };
  // The aiming mark floats on the glass; it's collimated, so it stays on target when the eye moves (viewmodel.ts).
  const r = new THREE.Group();
  r.name = 'reticle';
  if (kind === 'holo') r.add(new THREE.Mesh(new THREE.RingGeometry(0.0048, 0.0055, 40), RED), new THREE.Mesh(new THREE.CircleGeometry(0.0007, 12), RED));
  else r.add(new THREE.Mesh(new THREE.CircleGeometry(kind === 'acog' ? 0.0008 : 0.0011, 16), RED));
  r.position.set(0, u.eye ?? 0.036, -(u.front ?? 0.03));
  g.add(r);
  return g;
}

/** Laser module with its emitter. */
export function makeLaser(): THREE.Group {
  return part('laser');
}

export const makeItem = (kind: 'suppressor' | 'vgrip' | 'frag' | 'knife'): THREE.Group => part(kind);
