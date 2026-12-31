/**
 * Draws a soft-body vehicle. The Blender body is skinned to the physics lattice (one bone per
 * node, see carModel.ts), so when beams bend the panels follow; mirrors, wings and the cabin
 * furniture ride on rigid bones. The car root sits on the chassis frame and the bones carry only
 * the deformation on top of it, which keeps the skinning maths near the origin.
 */
import * as THREE from 'three';
import type { Vehicle } from '../sim/vehicle';
import type { Batch, CarTemplate } from './carModel';
import { glassMaterial, makeUniforms, paintMaterial, partsMaterial, plateTexture, type CarUniforms } from './materials';

/** Distances (m, scaled by the graphics setting) at which the next LOD takes over. */
const LOD_AT = [0, 13, 42];
const FAR = 900;

let wheelMat: THREE.MeshStandardMaterial | null = null;
let plateN = 0;

const X = new THREE.Vector3(),
  Y = new THREE.Vector3(),
  Z = new THREE.Vector3(),
  T = new THREE.Vector3();
const M = new THREE.Matrix4();

interface RigidBone {
  bone: THREE.Bone;
  tri: [number, number, number];
  /** Inverse of the rest basis of the three carrier nodes, and the part's centre in it. */
  restInv: THREE.Matrix4;
  centre: THREE.Vector3;
}

/** Pairs of lattice nodes whose stretching cracks a window. */
interface Pane {
  pairs: [number, number, number][];
}

export class CarView {
  readonly root = new THREE.Group();
  readonly vehicle: Vehicle;
  readonly tpl: CarTemplate;
  readonly scene: THREE.Scene;
  readonly uniforms: CarUniforms = makeUniforms();
  readonly wheels: { outer: THREE.Group; spinner: THREE.Group }[] = [];
  /** Driver's eye in chassis space, following the cabin when it deforms. */
  readonly eye = new THREE.Vector3();
  lightsOn = false;
  braking = false;
  /** Set when a lamp or a window breaks: [x, y, z, kind]. The effects layer reads and clears it. */
  readonly breaks: { x: number; y: number; z: number; glass: boolean }[] = [];
  private readonly bones: THREE.Bone[] = [];
  private readonly rigid: RigidBone[] = [];
  private readonly lod = new THREE.LOD();
  private readonly wheelLods: THREE.LOD[] = [];
  private readonly skeleton: THREE.Skeleton;
  private paintMat: THREE.MeshPhysicalMaterial;
  private readonly partsMat: THREE.MeshStandardMaterial;
  private readonly glassMat: THREE.MeshPhysicalMaterial;
  private readonly plateMat: THREE.MeshStandardMaterial;
  private readonly dashMat: THREE.MeshBasicMaterial;
  private dash: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; next: number } | null = null;
  private steeringWheel: THREE.Mesh | null = null;
  private readonly corners: [number, number, number, number];
  private readonly panes: Pane[];
  private check = 0;
  private bent = false;
  private bendSum: Float32Array | null = null;
  private bendN: Uint16Array | null = null;
  private readonly fold: number[] = [];
  /** For bodywork that has come off: the node still on the car that its skin folds up at (else −1). */
  private readonly tornTo: Int32Array;
  private tornN = 0;
  private debug: THREE.LineSegments | null = null;
  private debugPos: Float32Array | null = null;
  private debugCol: Float32Array | null = null;

  constructor(scene: THREE.Scene, vehicle: Vehicle, tpl: CarTemplate, paint: string, lodScale = 1) {
    this.scene = scene;
    this.vehicle = vehicle;
    this.tpl = tpl;
    const v = vehicle;
    this.root.matrixAutoUpdate = false;
    this.root.name = `car-${v.spec.id}`;
    scene.add(this.root);

    this.tornTo = new Int32Array(v.n).fill(-1);
    const inverses: THREE.Matrix4[] = [];
    for (const i of tpl.bodyNodes) {
      const b = new THREE.Bone();
      b.position.set(v.rest[i * 3]!, v.rest[i * 3 + 1]!, v.rest[i * 3 + 2]!);
      this.root.add(b);
      this.bones.push(b);
      inverses.push(new THREE.Matrix4().makeTranslation(-b.position.x, -b.position.y, -b.position.z));
    }
    for (const r of tpl.rigid) {
      const b = new THREE.Bone();
      this.root.add(b);
      this.bones.push(b);
      inverses.push(new THREE.Matrix4().makeTranslation(-r.centre.x, -r.centre.y, -r.centre.z));
      const rest = new THREE.Matrix4();
      triBasis(v.rest, r.tri, null, rest);
      this.rigid.push({ bone: b, tri: r.tri, restInv: rest.clone().invert(), centre: r.centre });
    }
    this.skeleton = new THREE.Skeleton(this.bones, inverses);

    this.uniforms.uBend = makeUniforms(this.bones.length).uBend;
    this.paintMat = paintMaterial(paint, this.uniforms);
    this.partsMat = partsMaterial(this.uniforms);
    this.glassMat = glassMaterial(this.uniforms);
    this.plateMat = new THREE.MeshStandardMaterial({ map: plateTexture(plateN++), roughness: 0.45, metalness: 0 });
    this.dashMat = new THREE.MeshBasicMaterial({ color: '#0a0c0e', toneMapped: false });
    const mats: Record<Batch, THREE.Material> = { paint: this.paintMat, parts: this.partsMat, glass: this.glassMat, plate: this.plateMat, dash: this.dashMat };

    const S = v.spec.shape;
    const sphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, (S.zF + S.zR) / 2), (S.zR - S.zF) / 2 + 1.2);
    const identity = new THREE.Matrix4();
    tpl.lods.forEach((L, l) => {
      const g = new THREE.Group();
      for (const k of Object.keys(L.body) as Batch[]) {
        const m = new THREE.SkinnedMesh(L.body[k]!, mats[k]);
        m.name = `${k}${l}`;
        m.bind(this.skeleton, identity);
        m.boundingSphere = sphere;
        m.castShadow = k === 'paint' || k === 'parts';
        m.receiveShadow = k !== 'glass' && k !== 'dash';
        if (k === 'glass') m.renderOrder = 2;
        g.add(m);
      }
      if (l === 0 && tpl.steering) {
        this.steeringWheel = new THREE.Mesh(tpl.steering.geo, this.partsMat);
        this.steeringWheel.matrixAutoUpdate = false;
        g.add(this.steeringWheel);
      }
      this.lod.addLevel(g, LOD_AT[l]! * lodScale, 0.08);
    });
    this.lod.addLevel(new THREE.Group(), FAR);
    this.root.add(this.lod);

    wheelMat ??= partsMaterial(null);
    v.wheels.forEach((w) => {
      const outer = new THREE.Group();
      const spinner = new THREE.Group();
      const lod = new THREE.LOD();
      const spinLod = new THREE.LOD();
      tpl.lods.forEach((L, l) => {
        const m = new THREE.Mesh(L.wheel, wheelMat!);
        m.castShadow = m.receiveShadow = true;
        spinLod.addLevel(m, LOD_AT[l]! * lodScale, 0.08);
        const c = L.caliper ? new THREE.Mesh(L.caliper, wheelMat!) : new THREE.Group();
        lod.addLevel(c, LOD_AT[l]! * lodScale, 0.08);
      });
      spinLod.addLevel(new THREE.Group(), FAR);
      lod.addLevel(new THREE.Group(), FAR);
      // The wheel is modelled for the right-hand side (outer face +x).
      // Wider rear tires: the same wheel stretched, growing mostly inwards.
      const wide = w.front ? 1 : (v.spec.rearW ?? 1);
      const shift = -v.spec.wheelW * (wide - 1) * 0.2;
      const flip = new THREE.Group();
      if (!w.right) flip.rotation.y = Math.PI;
      flip.scale.x = wide;
      flip.position.x = w.right ? shift : -shift;
      flip.add(lod);
      const flipSpin = new THREE.Group();
      if (!w.right) flipSpin.rotation.y = Math.PI;
      flipSpin.scale.x = wide;
      flipSpin.position.x = flip.position.x;
      flipSpin.add(spinLod);
      spinner.add(flipSpin);
      outer.add(spinner, flip);
      this.wheelLods.push(lod, spinLod);
      scene.add(outer);
      this.wheels.push({ outer, spinner });
    });

    const st = tpl.structure.sections;
    const first = st[0]!.loop,
      last = st[st.length - 1]!.loop;
    // Loop: floor centre, floor right, sill right, belt right, …, belt left, sill left, floor left.
    this.corners = [first[first.length - 2]!, first[2]!, last[last.length - 2]!, last[2]!];
    this.panes = buildPanes(tpl);
    this.update(0);
  }

  /**
   * Skin that hung on a torn-off node would be stretched all the way to where that lies. It folds up at
   * the nearest node still on the car instead, which leaves a ragged hole.
   */
  private tear(): void {
    const v = this.vehicle,
      R = v.rest;
    let n = 0;
    for (const i of this.tpl.bodyNodes) if (v.scrap(i)) n++;
    if (n === this.tornN) return;
    this.tornN = n;
    this.tornTo.fill(-1);
    for (const i of this.tpl.bodyNodes) {
      if (!v.scrap(i)) continue;
      let near = 1e9;
      for (const j of this.tpl.bodyNodes) {
        if (v.scrap(j)) continue;
        const d = Math.hypot(R[i * 3]! - R[j * 3]!, R[i * 3 + 1]! - R[j * 3 + 1]!, R[i * 3 + 2]! - R[j * 3 + 2]!);
        if (d < near) {
          near = d;
          this.tornTo[i] = j;
        }
      }
    }
    this.tpl.bodyNodes.forEach((i, k) => this.bones[k]!.scale.setScalar(this.tornTo[i]! < 0 ? 1 : 0.001));
  }

  /** How far the beams around each node are bent: that, not how far it moved, folds the skin. */
  private bend(): void {
    const v = this.vehicle;
    if (v.damage < 300 && !this.bent) return;
    const n = v.n,
      P = v.pos;
    const sum = (this.bendSum ??= new Float32Array(n)).fill(0),
      count = (this.bendN ??= new Uint16Array(n)).fill(0);
    for (let i = 0; i < v.nb; i++) {
      const a = v.ba[i]!,
        b = v.bb[i]!;
      if (v.hubFlag[a] || v.hubFlag[b]) continue;
      const e = v.bAlive[i] ? Math.min(0.6, Math.abs(Math.hypot(P[b * 3]! - P[a * 3]!, P[b * 3 + 1]! - P[a * 3 + 1]!, P[b * 3 + 2]! - P[a * 3 + 2]!) / v.bOrig[i]! - 1)) : 0.6;
      sum[a] += e;
      sum[b] += e;
      count[a]!++;
      count[b]!++;
    }
    const t = this.uniforms.uBend.value,
      out = t.image.data as unknown as Float32Array;
    let change = 0;
    this.bent = false;
    this.tpl.bodyNodes.forEach((q, k) => {
      const e = count[q] ? sum[q]! / count[q]! : 0;
      change = Math.max(change, Math.abs(e - out[k]!));
      if (e > 0.01) this.bent = true;
      this.fold[k] = e;
    });
    if (change < 0.004) return;
    out.set(this.fold);
    t.needsUpdate = true;
  }

  get paint(): string {
    return `#${this.paintMat.color.getHexString()}`;
  }

  setPaint(color: string): void {
    const m = paintMaterial(color, this.uniforms);
    this.lod.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.material === this.paintMat) mesh.material = m;
    });
    this.paintMat.dispose();
    this.paintMat = m;
  }

  /** Live instruments, for cars that someone may sit in. */
  enableDash(): void {
    if (this.dash) return;
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    this.dash = { ctx: c.getContext('2d')!, tex, next: 0 };
    this.dashMat.map = tex;
    this.dashMat.color.set('#ffffff');
    this.dashMat.needsUpdate = true;
  }

  setLights(on: boolean): void {
    this.lightsOn = on;
  }

  update(dt: number): void {
    const v = this.vehicle;
    const f = v.frame;
    // Root = chassis frame: columns right, up, back.
    this.root.matrix.set(f.rx, f.ux, -f.fx, f.ox, f.ry, f.uy, -f.fy, f.oy, f.rz, f.uz, -f.fz, f.oz, 0, 0, 0, 1);
    this.root.matrixWorldNeedsUpdate = true;
    const P = v.pos;
    const nodes = this.tpl.bodyNodes;
    this.tear();
    for (let k = 0; k < nodes.length; k++) {
      const to = this.tornTo[nodes[k]!]!;
      const i = (to < 0 ? nodes[k]! : to) * 3;
      const dx = P[i]! - f.ox,
        dy = P[i + 1]! - f.oy,
        dz = P[i + 2]! - f.oz;
      // Local = Rᵀ · (p − o), back = −fwd.
      this.bones[k]!.position.set(dx * f.rx + dy * f.ry + dz * f.rz, dx * f.ux + dy * f.uy + dz * f.uz, -(dx * f.fx + dy * f.fy + dz * f.fz));
    }
    this.bend();
    for (const r of this.rigid) {
      const off = r.tri.find((i) => this.tornTo[i]! >= 0);
      if (off === undefined) {
        triBasis(P, r.tri, f, M);
        M.multiply(r.restInv);
      } else M.identity();
      r.bone.scale.setScalar(off === undefined || r === this.cabin ? 1 : 0.001);
      T.copy(r.centre).applyMatrix4(M);
      r.bone.position.copy(T);
      r.bone.quaternion.setFromRotationMatrix(M);
      if (r === this.cabin) {
        this.eye.set(...this.tpl.head).applyMatrix4(M);
        const s = this.tpl.steering;
        if (this.steeringWheel && s) {
          // Column tilt, then the wheel turning about it.
          X.set(s.pivot.x, s.pivot.y, s.pivot.z);
          Y.set(0, Math.sin(-s.tilt), Math.cos(s.tilt)).normalize();
          const m = this.steeringWheel.matrix.makeTranslation(X.x, X.y, X.z);
          m.multiply(TURN.makeRotationAxis(Y, -v.steer * 7));
          m.premultiply(M);
          this.steeringWheel.matrixWorldNeedsUpdate = true;
        }
      }
    }
    v.wheels.forEach((w, i) => {
      const wv = this.wheels[i]!;
      const h = w.hub * 3;
      wv.outer.position.set(P[h]!, P[h + 1]!, P[h + 2]!);
      X.set(w.ax, w.ay, w.az).normalize();
      Y.set(f.ux, f.uy, f.uz);
      Z.crossVectors(X, Y).normalize();
      Y.crossVectors(Z, X).normalize();
      M.makeBasis(X, Y, Z);
      wv.outer.quaternion.setFromRotationMatrix(M);
      wv.spinner.rotation.x = -w.spin;
    });
    // Lamps.
    this.braking = (v.gear !== -1 ? v.ctl.brake : v.ctl.throttle) > 0.05;
    const on = this.lightsOn;
    const electric = v.submerged > 0.6 ? 0 : 1;
    this.uniforms.uLamp.value.set((on ? 5 : 0.12) * electric, (this.braking ? 4.2 : on ? 1.1 : 0.1) * electric, (on ? 2.6 : 1.6) * electric);
    this.check -= dt;
    if (this.check <= 0) {
      this.check = 0.1;
      this.damageCheck();
    }
    if (this.dash && dt > 0) this.drawDash(dt);
    if (this.debug) this.updateDebug();
  }

  private get cabin(): RigidBone | undefined {
    const k = this.tpl.rigid.findIndex((r) => r.name === 'Cabin');
    return k < 0 ? undefined : this.rigid[k];
  }

  /** Lamps smash when their corner is pushed in; windows craze, then drop out, as their frame bends. */
  private damageCheck(): void {
    const v = this.vehicle;
    const f = v.frame,
      P = v.pos,
      R = v.rest;
    const ok = this.uniforms.uLampOk.value;
    this.corners.forEach((n, k) => {
      const i = n * 3;
      const dx = P[i]! - f.ox,
        dy = P[i + 1]! - f.oy,
        dz = P[i + 2]! - f.oz;
      const lx = dx * f.rx + dy * f.ry + dz * f.rz - R[i]!,
        ly = dx * f.ux + dy * f.uy + dz * f.uz - R[i + 1]!,
        lz = -(dx * f.fx + dy * f.fy + dz * f.fz) - R[i + 2]!;
      const d = Math.hypot(lx, ly, lz);
      const good = v.damage > 500 && d > 0.11 ? 0 : 1;
      if (good !== ok.getComponent(k)) {
        if (!good) this.breaks.push({ x: P[i]!, y: P[i + 1]! + 0.1, z: P[i + 2]!, glass: false });
        ok.setComponent(k, good);
      }
    });
    const cr = this.uniforms.uCrack.value;
    this.panes.forEach((p, k) => {
      let s = 0;
      if (v.damage > 500)
        for (const [a, b, L] of p.pairs) {
          const l = Math.hypot(P[a * 3]! - P[b * 3]!, P[a * 3 + 1]! - P[b * 3 + 1]!, P[a * 3 + 2]! - P[b * 3 + 2]!);
          s = Math.max(s, Math.abs(l - L) / L);
        }
      // Laminated windshields craze and hang on; tempered side glass bursts.
      const was = cr.getComponent(k);
      const now = v.damage < 1 ? 0 : Math.max(was, k === 0 ? Math.min(1, Math.max(0, (s - 0.02) / 0.05)) + (s > 0.3 ? 1 : 0) : s > 0.075 ? 2 : Math.min(1, Math.max(0, (s - 0.035) / 0.04)));
      if (now > 1.5 && was <= 1.5) {
        const [a, b] = p.pairs[0]!;
        this.breaks.push({ x: (P[a * 3]! + P[b * 3]!) / 2, y: (P[a * 3 + 1]! + P[b * 3 + 1]!) / 2, z: (P[a * 3 + 2]! + P[b * 3 + 2]!) / 2, glass: true });
      }
      cr.setComponent(k, now);
    });
  }

  private drawDash(dt: number): void {
    const d = this.dash!;
    d.next -= dt;
    if (d.next > 0) return;
    d.next = 0.05;
    const g = d.ctx,
      v = this.vehicle;
    g.fillStyle = '#060809';
    g.fillRect(0, 0, 512, 128);
    const dial = (cx: number, frac: number, big: string, small: string, red: number) => {
      const a0 = Math.PI * 0.78,
        a1 = Math.PI * 2.22;
      g.lineWidth = 5;
      g.strokeStyle = '#39424a';
      g.beginPath();
      g.arc(cx, 66, 50, a0, a0 + (a1 - a0) * red);
      g.stroke();
      if (red < 1) {
        g.strokeStyle = '#c62a1e';
        g.beginPath();
        g.arc(cx, 66, 50, a0 + (a1 - a0) * red, a1);
        g.stroke();
      }
      const a = a0 + (a1 - a0) * Math.min(1, frac);
      g.strokeStyle = '#ff8a3c';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * 24, 66 + Math.sin(a) * 24);
      g.lineTo(cx + Math.cos(a) * 50, 66 + Math.sin(a) * 50);
      g.stroke();
      g.fillStyle = '#f1f4f6';
      g.textAlign = 'center';
      g.font = '700 30px "Barlow Condensed", Arial';
      g.fillText(big, cx, 76);
      g.fillStyle = '#8d979e';
      g.font = '600 13px "Barlow Condensed", Arial';
      g.fillText(small, cx, 96);
    };
    const kmh = Math.abs(v.fwdSpeed) * 3.6;
    const e = v.spec.engine;
    dial(64, v.rpm / (e.redline * 1.12), v.gear === -1 ? 'R' : v.gear === 0 ? 'N' : String(v.gear), 'x1000 rpm', 1 / 1.12);
    dial(190, kmh / Math.max(280, v.spec.vmax * 1.05), String(Math.round(kmh)), 'km/h', 1);
    // Centre screen: car status.
    g.fillStyle = '#0c1216';
    g.fillRect(256, 0, 256, 128);
    g.fillStyle = '#8fa3ae';
    g.textAlign = 'left';
    g.font = '600 17px "Barlow Condensed", Arial';
    g.fillText(v.spec.name.toUpperCase(), 272, 30);
    ['FRONT', 'REAR', 'LEFT', 'RIGHT'].forEach((t, i) => {
      const k = Math.min(1, v.zoneDamage[i]! / 90000);
      g.fillStyle = '#6d7b84';
      g.font = '600 13px "Barlow Condensed", Arial';
      g.fillText(t, 272, 54 + i * 19);
      g.fillStyle = '#1f2a30';
      g.fillRect(318, 45 + i * 19, 168, 9);
      g.fillStyle = k < 0.3 ? '#5bb98a' : k < 0.7 ? '#e0a33a' : '#d8412f';
      g.fillRect(318, 45 + i * 19, 168 * Math.max(0.03, k), 9);
    });
    d.tex.needsUpdate = true;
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
      (this.debug.material as THREE.Material).dispose();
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
      col[i * 6] = col[i * 6 + 3] = r;
      col[i * 6 + 1] = col[i * 6 + 4] = g;
      col[i * 6 + 2] = col[i * 6 + 5] = bl;
    }
    this.debug!.geometry.attributes.position!.needsUpdate = true;
    this.debug!.geometry.attributes.color!.needsUpdate = true;
  }

  /** Geometry belongs to the shared template; only this car's own objects are freed. */
  dispose(): void {
    this.scene.remove(this.root);
    for (const w of this.wheels) this.scene.remove(w.outer);
    this.setDebug(false);
    this.skeleton.dispose();
    this.uniforms.uBend.value.dispose();
    for (const m of [this.paintMat, this.partsMat, this.glassMat, this.plateMat, this.dashMat]) m.dispose();
    this.dash?.tex.dispose();
  }
}

const TURN = new THREE.Matrix4();
const A = new THREE.Vector3(),
  B = new THREE.Vector3(),
  C = new THREE.Vector3();

/** Orthonormal frame of three nodes, in chassis space (or raw rest space when `f` is null). */
function triBasis(P: Float64Array, tri: [number, number, number], f: Vehicle['frame'] | null, out: THREE.Matrix4): void {
  const get = (n: number, o: THREE.Vector3) => {
    const x = P[n * 3]!,
      y = P[n * 3 + 1]!,
      z = P[n * 3 + 2]!;
    if (!f) return o.set(x, y, z);
    const dx = x - f.ox,
      dy = y - f.oy,
      dz = z - f.oz;
    return o.set(dx * f.rx + dy * f.ry + dz * f.rz, dx * f.ux + dy * f.uy + dz * f.uz, -(dx * f.fx + dy * f.fy + dz * f.fz));
  };
  get(tri[0], A);
  get(tri[1], B);
  get(tri[2], C);
  const ox = (A.x + B.x + C.x) / 3,
    oy = (A.y + B.y + C.y) / 3,
    oz = (A.z + B.z + C.z) / 3;
  B.sub(A).normalize();
  C.sub(A);
  A.crossVectors(B, C).normalize();
  C.crossVectors(A, B);
  out.makeBasis(B, C, A).setPosition(ox, oy, oz);
}

function buildPanes(tpl: CarTemplate): Pane[] {
  const { sections, nodes } = tpl.structure;
  // Cabin sections have nine nodes: …, belt right (3), roof right (4), roof left (5), belt left (6)…
  const cab = sections.map((s, i) => ({ s, i })).filter((q) => q.s.loop.length === 9);
  const L = (a: number, b: number): [number, number, number] => [a, b, Math.hypot(nodes[a]!.x - nodes[b]!.x, nodes[a]!.y - nodes[b]!.y, nodes[a]!.z - nodes[b]!.z)];
  if (!cab.length) return [{ pairs: [] }, { pairs: [] }, { pairs: [] }, { pairs: [] }];
  const a = cab[0]!.s.loop,
    z = cab[cab.length - 1]!.s.loop;
  const cross = (s: number[]) => [L(s[3]!, s[5]!), L(s[4]!, s[6]!), L(s[4]!, s[5]!)];
  const side = (belt: number, roof: number) => {
    const out: [number, number, number][] = [];
    for (let k = 1; k < cab.length; k++) {
      const p = cab[k - 1]!.s.loop,
        q = cab[k]!.s.loop;
      out.push(L(p[belt]!, q[roof]!), L(q[belt]!, p[roof]!), L(q[belt]!, q[roof]!));
    }
    return out.length ? out : [L(a[belt]!, a[roof]!)];
  };
  return [{ pairs: cross(a) }, { pairs: cross(z) }, { pairs: side(6, 5) }, { pairs: side(3, 4) }];
}
