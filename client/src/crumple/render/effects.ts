/**
 * Restrained effects that report what the physics is doing: tire smoke and dust from slipping
 * wheels, skid marks, sparks from scraping metal, bits of glass and lamp from breakages, steam from
 * a crushed radiator.
 */
import * as THREE from 'three';
import type { BuiltMap } from '../world/mapgen';
import { surfaceY } from '../world/mapgen';
import type { CarView } from './carView';

const DUST: Record<number, [number, number, number]> = {
  0: [0.42, 0.4, 0.28],
  1: [0.52, 0.42, 0.31],
  2: [0.5, 0.46, 0.42],
  3: [0.68, 0.57, 0.42],
  5: [0.55, 0.52, 0.48],
  7: [0.9, 0.92, 0.95],
};
const MARKS = 2600;
let underMat: THREE.ShaderMaterial | null = null;

export class Effects {
  readonly points: THREE.Points;
  readonly marks: THREE.Mesh;
  private readonly max: number;
  private head = 0;
  private readonly pos: Float32Array;
  private readonly look: Float32Array;
  private readonly col: Float32Array;
  private readonly vel: Float32Array;
  /** life left, life total, start size, end size, gravity, drag, alpha */
  private readonly info: Float32Array;
  private markHead = 0;
  private readonly markPos = new Float32Array(MARKS * 12);
  private readonly markA = new Float32Array(MARKS * 4);
  private readonly last = new Map<object, { x: number; y: number; z: number; nx: number; nz: number; a: number }>();
  private readonly map: BuiltMap;
  private readonly scene: THREE.Scene;
  /** The dark under each car, where neither sun nor sky reaches. */
  private readonly under = new Map<CarView, { mesh: THREE.Mesh; seen: number }>();
  private frame = 0;
  private budget = 0;

  constructor(scene: THREE.Scene, map: BuiltMap, max: number) {
    this.map = map;
    this.scene = scene;
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.look = new Float32Array(max * 2);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.info = new Float32Array(max * 7);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('look', new THREE.BufferAttribute(this.look, 2));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uH: { value: 1080 } },
      vertexShader: `attribute vec2 look; attribute vec3 color; varying float vA; varying vec3 vC; varying float vS; uniform float uH;
        void main() { vA = look.y; vC = color; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p;
        gl_PointSize = min(420.0, look.x * uH * projectionMatrix[1][1] * 0.5 / max(0.1, -p.z)); vS = look.x; if (vA <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
      fragmentShader: `varying float vA; varying vec3 vC; varying float vS;
        void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); if (d > 1.0) discard;
        float k = vS < 0.12 ? 1.0 - d * 0.4 : (1.0 - d) * (1.0 - d) * (0.8 + 0.2 * sin(q.x * 5.0 + q.y * 7.0));
        gl_FragColor = vec4(vC, vA * k);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(this.markPos, 3));
    mg.setAttribute('a', new THREE.BufferAttribute(this.markA, 1));
    const idx = new Uint32Array(MARKS * 6);
    for (let i = 0; i < MARKS; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
    mg.setIndex(new THREE.BufferAttribute(idx, 1));
    this.marks = new THREE.Mesh(
      mg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -6,
        polygonOffsetUnits: -12,
        side: THREE.DoubleSide,
        vertexShader: 'attribute float a; varying float vA; varying float vD; void main() { vA = a; vec4 p = modelViewMatrix * vec4(position, 1.0); vD = -p.z; gl_Position = projectionMatrix * p; }',
        fragmentShader: 'varying float vA; varying float vD; void main() { gl_FragColor = vec4(0.02, 0.02, 0.022, vA * (1.0 - smoothstep(90.0, 220.0, vD))); }',
      }),
    );
    this.marks.frustumCulled = false;
    this.marks.renderOrder = 1;
    scene.add(this.points, this.marks);
  }

  private emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: readonly number[], life: number, s0: number, s1: number, alpha: number, grav = 0, drag = 1.2): void {
    const i = this.head;
    this.head = (i + 1) % this.max;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.col.set(c, i * 3);
    this.info.set([life, life, s0, s1, grav, drag, alpha], i * 7);
  }

  shards(x: number, y: number, z: number, vx: number, vz: number, glass: boolean): void {
    const n = glass ? 34 : 14;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28,
        s = Math.random() * 2.4;
      const c = glass || Math.random() < 0.7 ? [0.72, 0.8, 0.82] : [0.7, 0.12, 0.08];
      this.emit(x, y, z, vx * 0.7 + Math.cos(a) * s, 0.6 + Math.random() * 2, vz * 0.7 + Math.sin(a) * s, c, 0.9 + Math.random() * 1.2, 0.018 + Math.random() * 0.025, 0.02, 0.9, 9.8, 0.4);
    }
  }

  /** Lay the shade on the ground under a car; it fades as the car leaves the ground. */
  private shade(view: CarView): void {
    const NX = 4,
      NZ = 7;
    let u = this.under.get(view);
    if (!u) {
      const g = new THREE.PlaneGeometry(2, 2, NX - 1, NZ - 1);
      g.setAttribute('gap', new THREE.BufferAttribute(new Float32Array(NX * NZ), 1));
      underMat ??= new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -8,
        polygonOffsetUnits: -16,
        side: THREE.DoubleSide,
        vertexShader: 'attribute float gap; varying vec2 vP; varying float vG; void main() { vP = uv * 2.0 - 1.0; vG = gap; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        // Darkest between the wheels, soft over the last 35 cm; darker again where each tire meets the road.
        fragmentShader: `varying vec2 vP; varying float vG;
          void main() {
            vec2 q = abs(vP);
            float a = (1.0 - smoothstep(0.62, 1.0, q.x)) * (1.0 - smoothstep(0.80, 1.0, q.y));
            vec2 t = (q - vec2(0.66, 0.56)) / vec2(0.17, 0.10);
            a = max(a * 0.82, 0.9 * exp(-dot(t, t)) );
            gl_FragColor = vec4(0.012, 0.013, 0.016, a * (1.0 - smoothstep(0.05, 0.75, vG)));
          }`,
      });
      const mesh = new THREE.Mesh(g, underMat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      this.scene.add(mesh);
      this.under.set(view, (u = { mesh, seen: 0 }));
    }
    u.seen = this.frame;
    const f = view.vehicle.frame,
      S = view.vehicle.spec.shape;
    let w = S.halfW + 0.3,
      mid = (S.zR + S.zF) / 2,
      half = (S.zR - S.zF) / 2 + 0.32,
      side = 0;
    const v = view.vehicle;
    if (v.damage > 5000) {
      // A crushed car covers less ground: how far its lattice reaches now against new.
      let z0 = 1e9, z1 = -1e9, x0 = 1e9, x1 = -1e9, r0 = 1e9, r1 = -1e9, rx = 0;
      for (let i = 0; i < v.n; i++) {
        if (v.hubFlag[i]) continue;
        const dx = v.pos[i * 3]! - f.ox,
          dy = v.pos[i * 3 + 1]! - f.oy,
          dz = v.pos[i * 3 + 2]! - f.oz;
        const a = dx * f.rx + dy * f.ry + dz * f.rz,
          b = -(dx * f.fx + dy * f.fy + dz * f.fz);
        if (b < z0) z0 = b;
        if (b > z1) z1 = b;
        if (a < x0) x0 = a;
        if (a > x1) x1 = a;
        const q = v.rest[i * 3 + 2]!;
        if (q < r0) r0 = q;
        if (q > r1) r1 = q;
        rx = Math.max(rx, Math.abs(v.rest[i * 3]!));
      }
      const zF = S.zF + Math.max(0, z0 - r0),
        zR = S.zR - Math.max(0, r1 - z1);
      mid = (zF + zR) / 2;
      half = (zR - zF) / 2 + 0.32;
      w = Math.min(w + 0.2, (x1 - x0) / 2 + S.halfW - rx + 0.3);
      side = (x0 + x1) / 2;
    }
    // Flat on the ground whatever the car is doing: forward and right, levelled.
    let fx = f.fx,
      fz = f.fz;
    const l = Math.hypot(fx, fz) || 1;
    fx /= l;
    fz /= l;
    const P = u.mesh.geometry.attributes.position as THREE.BufferAttribute,
      G = u.mesh.geometry.attributes.gap as THREE.BufferAttribute;
    const cx = f.ox,
      cz = f.oz;
    for (let j = 0, k = 0; j < NZ; j++)
      for (let i = 0; i < NX; i++, k++) {
        const a = side + ((i / (NX - 1)) * 2 - 1) * w,
          b = -(mid + ((j / (NZ - 1)) * 2 - 1) * half);
        const x = cx - fz * a + fx * b,
          z = cz + fx * a + fz * b;
        const y = surfaceY(this.map, x, z);
        P.setXYZ(k, x, y + 0.012, z);
        // Height of the car's floor over this spot, less what it has standing on its wheels.
        const floor = f.oy + (b * (fx * f.fx + fz * f.fz) * f.fy + a * f.ry);
        G.setX(k, Math.max(0, floor - y - 0.12) + (f.uy < 0.2 ? 0.4 : 0));
      }
    P.needsUpdate = G.needsUpdate = true;
  }

  /** `near` = distance of the car from the closest camera: far cars emit less. */
  car(view: CarView, dt: number, near: number): void {
    const v = view.vehicle;
    const f = v.frame;
    for (const b of view.breaks.splice(0)) this.shards(b.x, b.y, b.z, f.fx * v.fwdSpeed, f.fz * v.fwdSpeed, b.glass);
    if (near > 160) return;
    this.shade(view);
    const rate = near < 50 ? 1 : 0.4;
    const P = v.pos,
      V = v.vel;
    for (const w of v.wheels) {
      const h = w.hub * 3;
      const paved = w.surf === 4 || w.surf === 6;
      const slip = w.contact && !w.detached ? w.slipSpeed : 0;
      const gx = P[h]!,
        gz = P[h + 2]!,
        gy = P[h + 1]! - w.radius;
      if (paved) {
        const k = Math.max(0, Math.min(1, (slip - 4) / 10));
        if (k > 0 && Math.random() < k * rate * dt * 42) this.emit(gx, gy + 0.12, gz, V[h]! * 0.25 + (Math.random() - 0.5), 0.5 + Math.random() * 0.6, V[h + 2]! * 0.25 + (Math.random() - 0.5), [0.72, 0.73, 0.75], 1.1 + Math.random() * 0.8, 0.35, 2.1 + k, 0.1 + 0.16 * k, -0.25, 1.4);
      } else {
        const c = DUST[w.surf];
        const k = Math.min(1, v.speed / 26) * 0.55 + Math.min(1, slip / 9) * 0.6;
        if (c && w.contact && k > 0.12 && Math.random() < k * rate * dt * 26) this.emit(gx, gy + 0.1, gz, V[h]! * 0.3 + (Math.random() - 0.5) * 1.6, 0.5 + Math.random() * 1.1, V[h + 2]! * 0.3 + (Math.random() - 0.5) * 1.6, c, 1.3 + Math.random() * 1.2, 0.35, 2.6 + k * 1.6, 0.16 * Math.min(1, k + 0.25), 0.1, 1.1);
      }
      this.mark(w, slip, paved, gx, gy, gz, f.rx, f.rz, v.spec.wheelW * (w.front ? 1 : (v.spec.rearW ?? 1)));
    }
    // Sparks where metal drags along the ground or a wall.
    if (v.scrape > 6 && v.speed > 5) {
      this.budget += dt * Math.min(60, v.scrape * 2) * rate;
      while (this.budget > 1) {
        this.budget--;
        let lo = 0,
          ly = 1e9;
        for (let q = 0; q < 6; q++) {
          const i = Math.floor(Math.random() * v.n);
          if (!v.hubFlag[i] && P[i * 3 + 1]! < ly) {
            ly = P[i * 3 + 1]!;
            lo = i * 3;
          }
        }
        this.emit(P[lo]!, P[lo + 1]!, P[lo + 2]!, V[lo]! * 0.6 + (Math.random() - 0.5) * 4, 1 + Math.random() * 2.5, V[lo + 2]! * 0.6 + (Math.random() - 0.5) * 4, [2.6, 1.5, 0.5], 0.25 + Math.random() * 0.4, 0.035, 0.015, 1, 9.8, 0.3);
      }
    }
    if (v.engineHealth < 0.88 && v.engineOn && Math.random() < dt * 14 * (1 - v.engineHealth) * 2) {
      const S = v.spec.shape;
      const z = v.spec.engineFront > 0.45 ? S.zF + 0.7 : S.zR - 0.7;
      const lx = (Math.random() - 0.5) * 0.8;
      this.emit(f.ox + f.rx * lx - f.fx * z + f.ux * 0.9, f.oy + f.ry * lx - f.fy * z + f.uy * 0.9, f.oz + f.rz * lx - f.fz * z + f.uz * 0.9, f.fx * v.fwdSpeed * 0.5, 1.2, f.fz * v.fwdSpeed * 0.5, [0.8, 0.82, 0.84], 1.6, 0.25, 1.8, 0.16, -0.5, 1);
    }
  }

  private mark(w: object, slip: number, paved: boolean, x: number, y: number, z: number, rx: number, rz: number, width: number): void {
    const a = paved ? Math.max(0, Math.min(0.55, (slip - 2.6) * 0.09)) : 0;
    const prev = this.last.get(w);
    if (a <= 0.02) {
      if (prev) this.last.delete(w);
      return;
    }
    if (prev && Math.hypot(x - prev.x, z - prev.z) < 0.28) return;
    const now = { x, y: y + 0.03, z, nx: rx * width * 0.5, nz: rz * width * 0.5, a };
    if (prev && Math.hypot(x - prev.x, z - prev.z) < 4) {
      const i = this.markHead;
      this.markHead = (i + 1) % MARKS;
      this.markPos.set([prev.x - prev.nx, prev.y, prev.z - prev.nz, prev.x + prev.nx, prev.y, prev.z + prev.nz, x - now.nx, now.y, z - now.nz, x + now.nx, now.y, z + now.nz], i * 12);
      this.markA.set([prev.a, prev.a, a, a], i * 4);
      const g = this.marks.geometry;
      const p = g.attributes.position as THREE.BufferAttribute,
        q = g.attributes.a as THREE.BufferAttribute;
      p.addUpdateRange(i * 12, 12);
      q.addUpdateRange(i * 4, 4);
      p.needsUpdate = q.needsUpdate = true;
    }
    this.last.set(w, now);
  }

  clearMarks(): void {
    this.markA.fill(0);
    (this.marks.geometry.attributes.a as THREE.BufferAttribute).needsUpdate = true;
    this.last.clear();
  }

  update(dt: number, height: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms.uH!.value = height;
    for (const [view, u] of this.under)
      if (u.seen !== this.frame) {
        this.scene.remove(u.mesh);
        u.mesh.geometry.dispose();
        this.under.delete(view);
      }
    this.frame++;
    const I = this.info;
    for (let i = 0; i < this.max; i++) {
      const o = i * 7;
      if (I[o]! <= 0) {
        this.look[i * 2 + 1] = 0;
        continue;
      }
      I[o] -= dt;
      const t = 1 - Math.max(0, I[o]!) / I[o + 1]!;
      const p = i * 3;
      const d = Math.max(0, 1 - I[o + 5]! * dt);
      this.vel[p] *= d;
      this.vel[p + 1] = this.vel[p + 1]! * d - I[o + 4]! * dt;
      this.vel[p + 2] *= d;
      this.pos[p] += this.vel[p]! * dt;
      this.pos[p + 1] += this.vel[p + 1]! * dt;
      this.pos[p + 2] += this.vel[p + 2]! * dt;
      if (I[o + 4]! > 5) {
        const g = surfaceY(this.map, this.pos[p]!, this.pos[p + 2]!) + 0.02;
        if (this.pos[p + 1]! < g) {
          this.pos[p + 1] = g;
          this.vel[p + 1] = Math.abs(this.vel[p + 1]!) * 0.3;
          this.vel[p] *= 0.5;
          this.vel[p + 2] *= 0.5;
        }
      }
      this.look[i * 2] = I[o + 2]! + (I[o + 3]! - I[o + 2]!) * Math.sqrt(t);
      this.look[i * 2 + 1] = I[o + 6]! * (1 - t) * Math.min(1, t * 12 + 0.2);
    }
    const g = this.points.geometry;
    for (const k of ['position', 'look', 'color']) (g.attributes[k] as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.points, this.marks);
    for (const u of this.under.values()) {
      scene.remove(u.mesh);
      u.mesh.geometry.dispose();
    }
    this.under.clear();
    this.points.geometry.dispose();
    this.marks.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
    (this.marks.material as THREE.Material).dispose();
  }
}
