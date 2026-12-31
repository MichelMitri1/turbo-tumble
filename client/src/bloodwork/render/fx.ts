/** Short-lived things in the air: dust, sparks, a brief fine mist, muzzle smoke. One draw call, fixed pool, lives under two seconds. */
import * as THREE from 'three';
import type { Surface } from '../sim/level';

const N = 320;
interface P {
  p: THREE.Vector3;
  v: THREE.Vector3;
  t: number;
  life: number;
  s0: number;
  s1: number;
  c: THREE.Color;
  a: number;
  add: number;
  g: number;
  drag: number;
  stretch: number;
}
const DUST: Record<Surface, [number, number, number]> = { tile: [0.62, 0.58, 0.52], concrete: [0.5, 0.48, 0.45], wood: [0.42, 0.33, 0.23], metal: [0.3, 0.3, 0.3], brick: [0.5, 0.33, 0.26], mat: [0.5, 0.46, 0.4], earth: [0.3, 0.25, 0.2], glass: [0.7, 0.72, 0.74], body: [0.4, 0.36, 0.33] };

export class Fx {
  private readonly ps: P[] = [];
  private readonly mesh: THREE.InstancedMesh;
  private readonly col: THREE.InstancedBufferAttribute;
  private readonly ext: THREE.InstancedBufferAttribute;
  readonly flash = new THREE.PointLight('#ffb468', 0, 9, 2);
  /** Brightness of the surroundings where a puff appears, so dust in shade is not lit like dust in sun. */
  light = 1;

  constructor(readonly scene: THREE.Scene) {
    const g = new THREE.PlaneGeometry(1, 1);
    g.setAttribute('aC', (this.col = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4)));
    g.setAttribute('aE', (this.ext = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4)));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 aC, aE; varying vec4 vC; varying vec2 vU; varying float vK; void main(){ vC = aC; vU = position.xy*2.; vK = aE.w; vec4 c = viewMatrix*instanceMatrix*vec4(0.,0.,0.,1.); float s = length(instanceMatrix[0].xyz); vec3 v = mat3(viewMatrix)*aE.xyz; vec2 d = length(v.xy) > .001 ? normalize(v.xy) : vec2(1.,0.); float st = 1.+length(v.xy)*.0; vec2 q = position.xy; if (aE.w > 1.5) { float L = min(.35, length(v.xy)*.022); c.xy += d*q.x*max(L,s)+vec2(-d.y,d.x)*q.y*s*.35; } else c.xy += q*s; gl_Position = projectionMatrix*c; }`,
      fragmentShader: `varying vec4 vC; varying vec2 vU; varying float vK; void main(){ float r = length(vU); float a = vK > 1.5 ? smoothstep(1.,0.,r) : pow(max(0.,1.-r*r),1.6); float add = vK > .5 ? 1. : 0.; gl_FragColor = vec4(vC.rgb*vC.a*a, vC.a*a*(1.-add)); }`,
    });
    this.mesh = new THREE.InstancedMesh(g, m, N);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.count = 0;
    scene.add(this.mesh, this.flash);
  }
  private put(p: THREE.Vector3, v: THREE.Vector3, life: number, s0: number, s1: number, c: [number, number, number], a: number, add = 0, g = 0, drag = 3): void {
    if (this.ps.length >= N) this.ps.shift();
    this.ps.push({ p: p.clone(), v: v.clone(), t: 0, life, s0, s1, c: new THREE.Color(...c), a, add, g, drag, stretch: 0 });
  }
  impact(at: THREE.Vector3, n: THREE.Vector3, dir: THREE.Vector3, s: Surface, energy: number): void {
    const k = Math.min(1.4, Math.sqrt(energy / 800)), c = DUST[s].map((x) => x * this.light) as [number, number, number];
    const out = _a.copy(dir).reflect(n).multiplyScalar(0.35).add(n).normalize();
    if (s !== 'metal') {
      for (let i = 0; i < 5; i++) this.put(at, _v.copy(out).multiplyScalar(0.7 + i * 0.5).add(rnd(0.35)), 0.5 + 0.35 * Math.random(), 0.02, 0.14 + 0.1 * k * Math.random(), c, 0.22);
      for (let i = 0; i < 5; i++) this.put(at, _v.copy(out).multiplyScalar(1.6 + 2 * Math.random()).add(rnd(1.2)), 0.5, 0.012, 0.008, c.map((x) => x * 0.7) as [number, number, number], 0.9, 0, 9.8, 0.6);
    }
    if (s === 'metal' || (s === 'brick' && Math.random() < 0.4)) for (let i = 0; i < 7; i++) this.put(at, _v.copy(out).multiplyScalar(3 + 4 * Math.random()).add(rnd(2.2)), 0.12 + 0.2 * Math.random(), 0.011, 0.004, [9, 4.6, 1.5], 0.9, 2, 9.8, 1);
  }
  /** A person is hit: lint from the cloth, and a red haze that grows with the blow. */
  hit(at: THREE.Vector3, dir: THREE.Vector3, n: THREE.Vector3, amount: number, skin: boolean, jolt = 0.2, exit: THREE.Vector3 | null = null): void {
    const L = this.light;
    if (!skin) for (let i = 0; i < 3; i++) this.put(at, _v.copy(n).multiplyScalar(0.5).add(rnd(0.3)), 0.35, 0.02, 0.1, [0.34 * L, 0.32 * L, 0.3 * L], 0.16);
    if (amount <= 0) return;
    const c: [number, number, number] = [0.26 * L, 0.014 * L, 0.011 * L];
    for (let i = 0; i < 3; i++) this.put(at, _v.copy(n).multiplyScalar(0.5 + 0.4 * i).addScaledVector(dir, -0.2).add(rnd(0.25)), 0.25, 0.012, 0.07 + 0.08 * jolt, c, 0.4 * amount);
    if (exit) for (let i = 0; i < 2 + 7 * jolt; i++) this.put(exit, _v.copy(dir).multiplyScalar(0.8 + 3.2 * jolt * Math.random()).add(rnd(0.3 + 0.5 * jolt)), 0.28 + 0.3 * jolt, 0.02, 0.12 + 0.24 * jolt, c, 0.42 * amount);
  }
  /** Something burst: a cloud of it. */
  burst(at: THREE.Vector3, dir: THREE.Vector3, k: number): void {
    const L = this.light, c: [number, number, number] = [0.28 * L, 0.015 * L, 0.011 * L];
    for (let i = 0; i < 24 * k; i++) this.put(at, _v.copy(dir).multiplyScalar(2.6 * Math.random()).add(rnd(1.5)).add(_a.set(0, 0.5, 0)), 0.45 + 0.4 * Math.random(), 0.04, 0.2 + 0.3 * Math.random(), c, 0.4 * k, 0, 1.5, 4);
  }
  muzzle(at: THREE.Vector3, dir: THREE.Vector3, k: number): void {
    this.flash.position.copy(at);
    this.flash.intensity = 7 * k;
    for (let i = 0; i < 3; i++) this.put(at, _v.copy(dir).multiplyScalar(0.8 + i * 0.6).add(rnd(0.15)), 0.5 + 0.3 * Math.random(), 0.03, 0.2 * k, [0.42 * this.light, 0.42 * this.light, 0.42 * this.light], 0.1);
  }
  scuff(at: THREE.Vector3, k: number): void {
    for (let i = 0; i < 3; i++) this.put(at, rnd(0.4).add(_a.set(0, 0.2, 0)), 0.8, 0.04, 0.22 * k, [0.42 * this.light, 0.38 * this.light, 0.33 * this.light], 0.07 * k);
  }
  blast(at: THREE.Vector3): void {
    this.flash.position.copy(at);
    this.flash.intensity = 120;
    for (let i = 0; i < 26; i++) this.put(at, rnd(4.2).add(_a.set(0, 1.4, 0)), 1 + Math.random() * 0.9, 0.2, 1.3 + Math.random(), [0.3 * this.light, 0.27 * this.light, 0.24 * this.light], 0.26, 0, -0.3, 3.4);
    for (let i = 0; i < 8; i++) this.put(at, rnd(3), 0.13, 0.3, 1.2, [9, 4.6, 1.8], 0.5, 1, 0, 4);
    for (let i = 0; i < 26; i++) this.put(at, rnd(11).add(_a.set(0, 2, 0)), 0.3 + Math.random() * 0.5, 0.018, 0.006, [9, 4.4, 1.4], 0.9, 2, 9.8, 1.2);
  }
  update(dt: number): void {
    this.flash.intensity *= Math.exp(-dt * 26);
    if (this.flash.intensity < 0.02) this.flash.intensity = 0;
    let n = 0;
    for (let i = this.ps.length - 1; i >= 0; i--) {
      const p = this.ps[i]!;
      p.t += dt;
      if (p.t >= p.life) {
        this.ps.splice(i, 1);
        continue;
      }
      p.v.multiplyScalar(Math.exp(-dt * p.drag));
      p.v.y -= p.g * dt;
      p.p.addScaledVector(p.v, dt);
    }
    for (const p of this.ps) {
      const k = p.t / p.life, s = p.s0 + (p.s1 - p.s0) * Math.sqrt(k);
      this.mesh.setMatrixAt(n, _m.makeScale(s, s, s).setPosition(p.p));
      this.col.setXYZW(n, p.c.r, p.c.g, p.c.b, p.a * (1 - k) * Math.min(1, p.t * 60 + 0.4));
      this.ext.setXYZW(n, p.v.x, p.v.y, p.v.z, p.add);
      n++;
    }
    this.mesh.count = n;
    if (n) this.mesh.instanceMatrix.needsUpdate = this.col.needsUpdate = this.ext.needsUpdate = true;
  }
  get count(): number {
    return this.ps.length;
  }
  clear(): void {
    this.ps.length = 0;
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.flash.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
const rnd = (k: number): THREE.Vector3 => _r.set((Math.random() - 0.5) * 2 * k, (Math.random() - 0.5) * 2 * k, (Math.random() - 0.5) * 2 * k);
const _r = new THREE.Vector3(), _v = new THREE.Vector3(), _a = new THREE.Vector3(), _m = new THREE.Matrix4();
