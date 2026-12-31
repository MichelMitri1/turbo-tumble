/**
 * What leaves the body: drops of blood that fly, fall and land where they should, and lumps that tumble, bleed and lie.
 * Fixed pools, one draw call each. A drop looks ahead along its path a stretch at a time, so hundreds cost few ray casts.
 */
import * as THREE from 'three';
import type { Level, Prop, Surface } from '../sim/level';
import { flake, fleshMaterial, lump } from './flesh';
import { newSH } from './surface';

const G = 9.81;
export const MAX_DROPS = 1100;
export interface Landing {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  surface: Surface;
  prop: Prop | null;
  /** Speed at which it lands, radius of the drop, millilitres it stands for. */
  vel: THREE.Vector3;
  r: number;
  ml: number;
}
const S = 12; // px py pz vx vy vz r ml t life look stretch

export class Spray {
  private readonly d = new Float32Array(MAX_DROPS * S);
  private n = 0;
  private readonly mesh: THREE.InstancedMesh;
  private readonly ext: THREE.InstancedBufferAttribute;
  private readonly hit: (Landing | null)[] = Array(MAX_DROPS).fill(null);
  readonly light = { value: new THREE.Color(1, 1, 1) };
  onLand: (l: Landing) => void = () => undefined;

  constructor(readonly level: Level, scene: THREE.Scene) {
    const g = new THREE.PlaneGeometry(1, 1);
    g.setAttribute('aE', (this.ext = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DROPS * 4), 4)));
    this.ext.setUsage(THREE.DynamicDrawUsage);
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uL: this.light },
      // A drop is drawn as long as the way it goes while the shutter is open; a jet is many of them, end to end.
      vertexShader: 'attribute vec4 aE; varying vec2 vU; varying float vA; void main(){ vec4 c = viewMatrix*vec4(instanceMatrix[3].xyz,1.); vec3 v = mat3(viewMatrix)*aE.xyz; float r = instanceMatrix[0].x, s = length(v.xy), L = max(r, r*.6+s*aE.w); vec2 d = s > .001 ? v.xy/s : vec2(1.,0.); vU = position.xy*2.; float px = -c.z*.00085; float w = max(r, px); vA = clamp(r/px, .25, 1.); c.xy += d*position.x*2.*L+vec2(-d.y,d.x)*position.y*2.*w; gl_Position = projectionMatrix*c; }',
      fragmentShader: 'uniform vec3 uL; varying vec2 vU; varying float vA; void main(){ float r = length(vU); if (r > 1.) discard; float z = sqrt(1.-r*r); vec3 c = mix(vec3(.060,.0016,.0012), vec3(.19,.0050,.0036), 1.-z*.75)*uL*1.7; vec2 q = vU-vec2(-.25,.42); c += uL*.26*smoothstep(.10,.0,dot(q,q)); gl_FragColor = vec4(c, smoothstep(1.,.72,r)*vA*.97); }',
    });
    this.mesh = new THREE.InstancedMesh(g, m, MAX_DROPS);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.renderOrder = 7;
    this.mesh.count = 0;
    const a = this.mesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < MAX_DROPS; i++) a[i * 16 + 15] = 1;
    scene.add(this.mesh);
  }
  /** One drop. `ml` = what it adds to a pool where it lands. */
  drop(p: THREE.Vector3, v: THREE.Vector3, r: number, ml: number, stretch = 0.012): void {
    if (this.n >= MAX_DROPS) this.kill(Math.floor(Math.random() * this.n));
    const o = this.n * S, d = this.d;
    d[o] = p.x; d[o + 1] = p.y; d[o + 2] = p.z; d[o + 3] = v.x; d[o + 4] = v.y; d[o + 5] = v.z; d[o + 6] = r; d[o + 7] = ml; d[o + 8] = 0; d[o + 9] = 3; d[o + 10] = 0; d[o + 11] = stretch;
    this.hit[this.n++] = null;
  }
  private kill(i: number): void {
    const e = --this.n;
    if (i !== e) (this.d.copyWithin(i * S, e * S, e * S + S), (this.hit[i] = this.hit[e]!));
    this.hit[e] = null;
  }
  update(dt: number): void {
    const d = this.d;
    if (dt > 0)
      for (let i = this.n - 1; i >= 0; i--) {
        const o = i * S;
        if (d[o + 8]! >= d[o + 10]!) {
          // Next stretch: straight enough over this short a time.
          const T = 0.07, h = this.hit[i];
          if (h) {
            this.kill(i);
            this.onLand(h);
            continue;
          }
          _v.set(d[o + 3]! * T, d[o + 4]! * T - 0.5 * G * T * T, d[o + 5]! * T);
          const l = _v.length(), k = l > 1e-5 ? this.level.ray(_p.set(d[o]!, d[o + 1]!, d[o + 2]!), _v.divideScalar(l), l) : null;
          if (k) {
            this.hit[i] = { point: k.point.clone(), normal: k.normal.clone(), surface: k.surface, prop: k.prop, vel: new THREE.Vector3(d[o + 3]!, d[o + 4]! - G * T * (k.t / l), d[o + 5]!), r: d[o + 6]!, ml: d[o + 7]! };
            d[o + 10] = d[o + 8]! + T * (k.t / l);
          } else d[o + 10] = d[o + 8]! + T;
        }
        d[o + 8]! += dt;
        d[o]! += d[o + 3]! * dt; d[o + 1]! += d[o + 4]! * dt - 0.5 * G * dt * dt; d[o + 2]! += d[o + 5]! * dt;
        d[o + 4]! -= G * dt;
        if (d[o + 8]! > d[o + 9]!) this.kill(i);
      }
    const m = this.mesh.instanceMatrix.array as Float32Array, e = this.ext.array as Float32Array;
    for (let i = 0; i < this.n; i++) {
      const o = i * S, q = i * 16;
      m[q] = d[o + 6]!;
      m[q + 12] = d[o]!; m[q + 13] = d[o + 1]!; m[q + 14] = d[o + 2]!;
      e[i * 4] = d[o + 3]!; e[i * 4 + 1] = d[o + 4]!; e[i * 4 + 2] = d[o + 5]!; e[i * 4 + 3] = d[o + 11]!;
    }
    this.mesh.count = this.n;
    if (this.n) this.mesh.instanceMatrix.needsUpdate = this.ext.needsUpdate = true;
  }
  get count(): number {
    return this.n;
  }
  clear(): void {
    this.n = 0;
    this.hit.fill(null);
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

interface Gib {
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  w: THREE.Vector3;
  s: THREE.Vector3;
  kind: 0 | 1 | 2;
  rest: boolean;
  drip: number;
  landed: number;
}
const MAX_GIBS = 130;
export class Gibs {
  private list: Gib[] = [];
  private readonly mesh: THREE.InstancedMesh[];
  private readonly sh = newSH();
  private readonly mat: THREE.MeshStandardMaterial;
  onLand: (l: Landing, first: boolean) => void = () => undefined;
  onDrip: (p: THREE.Vector3, v: THREE.Vector3) => void = () => undefined;

  constructor(readonly level: Level, scene: THREE.Scene) {
    this.mat = fleshMaterial(this.sh);
    this.mesh = [lump(1.3), lump(4.1), flake()].map((g) => {
      const m = new THREE.InstancedMesh(g, this.mat, MAX_GIBS);
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = true;
      m.count = 0;
      scene.add(m);
      return m;
    });
  }
  lit(sh: readonly THREE.Vector3[]): void {
    this.sh.forEach((v, i) => v.copy(sh[i]!));
  }
  throw(p: THREE.Vector3, v: THREE.Vector3, size: number, bone: boolean): void {
    if (this.list.length >= MAX_GIBS) this.list.shift();
    const r = Math.random;
    this.list.push({ p: p.clone(), v: v.clone(), q: new THREE.Quaternion().random(), w: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(26), s: bone ? new THREE.Vector3(size * (1 + r()), size * 0.8, size * (0.8 + 0.6 * r())) : new THREE.Vector3(size * (0.7 + 0.8 * r()), size * (0.5 + 0.5 * r()), size * (0.7 + 0.9 * r())), kind: bone ? 2 : r() < 0.5 ? 0 : 1, rest: false, drip: 0.6, landed: 0 });
  }
  update(dt: number): void {
    const n = [0, 0, 0];
    for (const g of this.list) {
      if (!g.rest && dt > 0) {
        g.v.y -= G * dt;
        const l = g.v.length() * dt, h = l > 1e-6 ? this.level.ray(g.p, _v.copy(g.v).normalize(), l + g.s.y * 0.35) : null;
        if (h) {
          const vn = g.v.dot(h.normal);
          this.onLand({ point: h.point.clone(), normal: h.normal.clone(), surface: h.surface, prop: h.prop, vel: g.v.clone(), r: g.s.x * 0.6, ml: 0 }, g.landed++ === 0);
          g.p.copy(h.point).addScaledVector(h.normal, g.s.y * 0.32);
          g.v.addScaledVector(h.normal, -vn * 1.22).multiplyScalar(0.52);
          g.w.multiplyScalar(0.45);
          if (h.normal.y > 0.6 && (g.v.length() < 0.45 || g.landed > 6)) {
            g.rest = true;
            // It lies on its flat side.
            _v.set(0, 1, 0).applyQuaternion(g.q);
            g.q.premultiply(_q.setFromUnitVectors(_v, _p.copy(h.normal).multiplyScalar(_v.dot(h.normal) < 0 ? -1 : 1)));
          }
        } else g.p.addScaledVector(g.v, dt);
        const a = g.w.length() * dt;
        if (a > 1e-5 && !g.rest) g.q.premultiply(_q.setFromAxisAngle(_v.copy(g.w).normalize(), a));
        if (g.p.y < -20) g.rest = true;
        if (g.drip > 0 && g.kind !== 2) {
          g.drip -= dt;
          if (Math.random() < dt * 26) this.onDrip(g.p, _v.copy(g.v).multiplyScalar(0.6));
        }
      }
      this.mesh[g.kind]!.setMatrixAt(n[g.kind]!++, _m.compose(g.p, g.q, g.s));
    }
    this.mesh.forEach((m, k) => {
      m.count = n[k]!;
      if (n[k]) m.instanceMatrix.needsUpdate = true;
    });
  }
  get count(): number {
    return this.list.length;
  }
  clear(): void {
    this.list.length = 0;
  }
  dispose(): void {
    for (const m of this.mesh) (m.removeFromParent(), m.geometry.dispose(), m.dispose());
    this.mat.dispose();
  }
}
const _v = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
