/**
 * Draws a soft-body vehicle. The whole body is skinned to the physics nodes: one bone per node,
 * each vertex weighted to its four nearest nodes at rest, so when beams bend the panels follow.
 * The car root sits on the chassis frame; bones carry only the deformation on top of it.
 */
import * as THREE from 'three';
import type { Vehicle } from '../sim/vehicle';
import type { CarModel } from './procCar';
import { addDentShading, type CarMaterials } from './materials';

export class CarView {
  readonly root = new THREE.Group();
  readonly head: [number, number, number];
  readonly vehicle: Vehicle;
  private bones: THREE.Bone[] = [];
  private boneNode: number[] = [];
  readonly wheels: { outer: THREE.Group; spinner: THREE.Group }[] = [];
  private rot = new THREE.Matrix4();
  private tailMats: THREE.MeshStandardMaterial[] = [];
  private headMats: THREE.MeshStandardMaterial[] = [];
  private lights: THREE.SpotLight[] = [];
  readonly scene: THREE.Scene;
  lightsOn = false;
  private debug: THREE.LineSegments | null = null;
  private debugPos: Float32Array | null = null;
  private debugCol: Float32Array | null = null;

  constructor(scene: THREE.Scene, vehicle: Vehicle, model: CarModel, mats: CarMaterials | null, proc: boolean) {
    this.scene = scene;
    this.vehicle = vehicle;
    this.head = model.head;
    this.root.matrixAutoUpdate = false;
    scene.add(this.root);
    const v = vehicle;
    // Bones for body nodes.
    const bodyNodes: number[] = [];
    for (let i = 0; i < v.n; i++) if (!v.hubFlag[i]) bodyNodes.push(i);
    const inverses: THREE.Matrix4[] = [];
    for (const i of bodyNodes) {
      const b = new THREE.Bone();
      b.position.set(v.rest[i * 3]!, v.rest[i * 3 + 1]!, v.rest[i * 3 + 2]!);
      this.root.add(b);
      this.bones.push(b);
      this.boneNode.push(i);
      inverses.push(new THREE.Matrix4().makeTranslation(-b.position.x, -b.position.y, -b.position.z));
    }
    const skeleton = new THREE.Skeleton(this.bones, inverses);
    const restPts = bodyNodes.map((i) => [v.rest[i * 3]!, v.rest[i * 3 + 1]!, v.rest[i * 3 + 2]!] as const);
    const meshes: THREE.Mesh[] = [];
    model.body.updateMatrixWorld(true);
    model.body.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const m of meshes) {
      const geo = m.geometry.clone();
      geo.applyMatrix4(m.matrixWorld);
      bindGeometry(geo, restPts);
      const sm = new THREE.SkinnedMesh(geo, m.material);
      sm.name = m.name;
      sm.frustumCulled = false;
      sm.castShadow = m.name !== 'liner';
      sm.receiveShadow = !/glass/i.test(String((m.material as THREE.Material).name));
      sm.bind(skeleton, new THREE.Matrix4());
      this.root.add(sm);
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) addDentShading(mat);
    }
    if (mats) {
      this.tailMats.push(mats.taillight);
      this.headMats.push(mats.headlight);
    } else {
      // Concept materials by name.
      this.root.traverse((o) => {
        const mm = (o as THREE.Mesh).material;
        if (!mm) return;
        for (const mat of Array.isArray(mm) ? mm : [mm]) {
          const sm = mat as THREE.MeshStandardMaterial;
          if (/Brakelight/.test(sm.name) && !this.tailMats.includes(sm)) this.tailMats.push(sm);
          if (/Headlight/.test(sm.name) && !this.headMats.includes(sm)) this.headMats.push(sm);
        }
      });
    }
    // Wheels: outer follows steering, spinner rolls; calipers stay on the outer.
    model.wheels.forEach((w, i) => {
      const outer = new THREE.Group();
      const spinner = new THREE.Group();
      outer.add(spinner);
      const right = v.wheels[i]!.right;
      const parts = [...w.children];
      for (const c of parts) {
        if (c.name === 'caliper') outer.add(c);
        else spinner.add(c);
      }
      if (proc && !right) {
        spinner.rotation.y = Math.PI;
        for (const c of outer.children) if (c !== spinner) c.position.x *= -1;
      }
      outer.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
      });
      scene.add(outer);
      this.wheels.push({ outer, spinner });
    });
    // Headlight beams.
    for (const side of [-1, 1]) {
      const s = new THREE.SpotLight('#fff3dc', 0, 60, 0.5, 0.45, 1.4);
      s.visible = false;
      this.root.add(s);
      this.root.add(s.target);
      const fz = Math.min(...restPts.map((p) => p[2]));
      s.position.set(side * 0.6, 0.7, fz + 0.1);
      s.target.position.set(side * 0.9, 0.2, fz - 20);
      this.lights.push(s);
    }
  }

  setLights(on: boolean): void {
    this.lightsOn = on;
    for (const l of this.lights) {
      l.visible = on;
      l.intensity = on ? 60 : 0;
    }
  }

  update(): void {
    const v = this.vehicle;
    const f = v.frame;
    // Root = chassis frame: columns right, up, back.
    this.rot.set(f.rx, f.ux, -f.fx, f.ox, f.ry, f.uy, -f.fy, f.oy, f.rz, f.uz, -f.fz, f.oz, 0, 0, 0, 1);
    this.root.matrix.copy(this.rot);
    this.root.matrixWorldNeedsUpdate = true;
    const P = v.pos;
    for (let k = 0; k < this.bones.length; k++) {
      const i = this.boneNode[k]! * 3;
      const dx = P[i]! - f.ox;
      const dy = P[i + 1]! - f.oy;
      const dz = P[i + 2]! - f.oz;
      // Local = Rᵀ · (p − o), back = −fwd.
      this.bones[k]!.position.set(dx * f.rx + dy * f.ry + dz * f.rz, dx * f.ux + dy * f.uy + dz * f.uz, -(dx * f.fx + dy * f.fy + dz * f.fz));
    }
    // Wheels.
    const ax = new THREE.Vector3();
    const up = new THREE.Vector3();
    const back = new THREE.Vector3();
    const m = new THREE.Matrix4();
    v.wheels.forEach((w, i) => {
      const wv = this.wheels[i]!;
      const h = w.hub * 3;
      wv.outer.position.set(P[h]!, P[h + 1]!, P[h + 2]!);
      ax.set(w.ax, w.ay, w.az).normalize();
      up.set(f.ux, f.uy, f.uz);
      back.crossVectors(ax, up).normalize();
      up.crossVectors(back, ax).normalize();
      m.makeBasis(ax, up, back);
      wv.outer.quaternion.setFromRotationMatrix(m);
      wv.spinner.rotation.x = -w.spin;
    });
    // Brake lights.
    const braking = v.ctl.brake > 0.05 && v.gear !== -1 ? 1 : v.gear === -1 && v.ctl.throttle > 0.05 ? 1 : 0;
    for (const t of this.tailMats) t.emissiveIntensity = braking ? 3.2 : this.lightsOn ? 1.2 : 0.25;
    for (const t of this.headMats) t.emissiveIntensity = this.lightsOn ? 4 : 0.4;
    if (this.debug) this.updateDebug();
  }

  /** Node / beam overlay coloured by stress (blue = compressed, red = stretched). */
  setDebug(on: boolean): void {
    if (on && !this.debug) {
      const v = this.vehicle;
      const geo = new THREE.BufferGeometry();
      this.debugPos = new Float32Array(v.nb * 6);
      this.debugCol = new Float32Array(v.nb * 6);
      geo.setAttribute('position', new THREE.BufferAttribute(this.debugPos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(this.debugCol, 3));
      this.debug = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.85 }));
      this.debug.frustumCulled = false;
      this.debug.renderOrder = 10;
      this.scene.add(this.debug);
    } else if (!on && this.debug) {
      this.scene.remove(this.debug);
      this.debug.geometry.dispose();
      this.debug = null;
    }
  }

  private updateDebug(): void {
    const v = this.vehicle;
    const P = v.pos;
    const pos = this.debugPos!;
    const col = this.debugCol!;
    for (let i = 0; i < v.nb; i++) {
      const a = v.ba[i]! * 3;
      const b = v.bb[i]! * 3;
      const alive = v.bAlive[i]!;
      for (let k = 0; k < 3; k++) {
        pos[i * 6 + k] = P[a + k]!;
        pos[i * 6 + 3 + k] = alive ? P[b + k]! : P[a + k]!;
      }
      const s = Math.max(-1, Math.min(1, v.bStress[i]! / 2e4));
      const plastic = Math.abs(v.bL0[i]! - v.bOrig[i]!) / v.bOrig[i]! > 0.02;
      const r = plastic ? 1 : 0.35 + Math.max(0, s) * 0.65;
      const g = plastic ? 0.85 : 0.9 - Math.abs(s) * 0.7;
      const bl = plastic ? 0.1 : 0.35 + Math.max(0, -s) * 0.65;
      col.set([r, g, bl, r, g, bl], i * 6);
    }
    this.debug!.geometry.attributes.position!.needsUpdate = true;
    this.debug!.geometry.attributes.color!.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.root);
    for (const w of this.wheels) this.scene.remove(w.outer);
    this.setDebug(false);
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }
}

/** Skin weights: each vertex to its 4 nearest rest nodes (inverse-square falloff). */
function bindGeometry(geo: THREE.BufferGeometry, nodes: readonly (readonly [number, number, number])[]): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const n = pos.count;
  const si = new Uint16Array(n * 4);
  const sw = new Float32Array(n * 4);
  const N = nodes.length;
  const nx = new Float32Array(N),
    ny = new Float32Array(N),
    nz = new Float32Array(N);
  nodes.forEach((p, i) => {
    nx[i] = p[0];
    ny[i] = p[1];
    nz[i] = p[2];
  });
  const bi = [0, 0, 0, 0];
  const bd = [0, 0, 0, 0];
  for (let v = 0; v < n; v++) {
    const x = pos.getX(v),
      y = pos.getY(v),
      z = pos.getZ(v);
    bd[0] = bd[1] = bd[2] = bd[3] = Infinity;
    for (let i = 0; i < N; i++) {
      const dx = nx[i]! - x,
        dy = ny[i]! - y,
        dz = nz[i]! - z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bd[3]!) {
        let k = 3;
        while (k > 0 && d < bd[k - 1]!) {
          bd[k] = bd[k - 1]!;
          bi[k] = bi[k - 1]!;
          k--;
        }
        bd[k] = d;
        bi[k] = i;
      }
    }
    let s = 0;
    const w = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      w[k] = 1 / (bd[k]! + 0.004);
      s += w[k]!;
    }
    for (let k = 0; k < 4; k++) {
      si[v * 4 + k] = bi[k]!;
      sw[v * 4 + k] = w[k]! / s;
    }
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
}
