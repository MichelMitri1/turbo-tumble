/**
 * Gore rendering: blood droplets (ballistic, splatting on the static world as stretched decals),
 * mist puffs from bullet hits, growing pools under bleeding wounds, arterial spurts in time with
 * the heartbeat, and wound holes / soaked-cloth stains that ride on the body parts.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { World } from './world';
import type { Wound } from './physiology';
import type { BloodSkin } from './skin';
import { groups } from './ragdoll';
import { BloodField } from './bloodfield';

function tex(draw: (g: CanvasRenderingContext2D, s: number) => void, s = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  draw(g, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function blob(g: CanvasRenderingContext2D, x: number, y: number, r: number, n = 14): void {
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (0.75 + Math.random() * 0.4);
    const px = x + Math.cos(a) * rr,
      py = y + Math.sin(a) * rr;
    if (i === 0) g.moveTo(px, py);
    else g.quadraticCurveTo(x + Math.cos(a - Math.PI / n) * rr * 1.15, y + Math.sin(a - Math.PI / n) * rr * 1.15, px, py);
  }
  g.fill();
}

const SPLATS = Array.from({ length: 4 }, (_, k) =>
  tex((g, s) => {
    g.clearRect(0, 0, s, s);
    const c = s / 2;
    // Darker, thicker core and lighter thin edge come from alpha.
    g.fillStyle = 'rgba(255,255,255,0.85)';
    blob(g, c, c, s * (0.2 + k * 0.03), 18);
    g.fillStyle = 'rgba(255,255,255,1)';
    blob(g, c, c, s * (0.13 + k * 0.02), 12);
    // Satellite droplets and streaks thrown outwards.
    for (let i = 0; i < 26 + k * 8; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = s * (0.22 + Math.random() * 0.25);
      const r = s * (0.006 + Math.random() * 0.025) * (1 - d / s);
      g.fillStyle = `rgba(255,255,255,${0.6 + Math.random() * 0.4})`;
      g.beginPath();
      g.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, r, 0, 7);
      g.fill();
      if (Math.random() < 0.3) {
        g.strokeStyle = 'rgba(255,255,255,0.7)';
        g.lineWidth = r * 1.2;
        g.beginPath();
        g.moveTo(c + Math.cos(a) * s * 0.15, c + Math.sin(a) * s * 0.15);
        g.lineTo(c + Math.cos(a) * d, c + Math.sin(a) * d);
        g.stroke();
      }
    }
  }),
);
const HOLE_TEX = tex((g, s) => {
  const c = s / 2;
  const grd = g.createRadialGradient(c, c, 0, c, c, c);
  grd.addColorStop(0, 'rgba(20,0,0,1)');
  grd.addColorStop(0.18, 'rgba(45,2,2,1)');
  grd.addColorStop(0.32, 'rgba(120,10,10,0.95)');
  grd.addColorStop(0.55, 'rgba(110,8,8,0.55)');
  grd.addColorStop(1, 'rgba(90,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  g.fillStyle = 'rgba(160,40,40,0.8)';
  for (let i = 0; i < 9; i++) {
    const a = Math.random() * 7;
    g.beginPath();
    g.arc(c + Math.cos(a) * s * 0.2, c + Math.sin(a) * s * 0.2, s * 0.03, 0, 7);
    g.fill();
  }
}, 128);
/** Raw muscle: dark red with fibres, glistening clots, flecks of fat and bone. */
const MEAT_TEX = tex((g, s) => {
  g.fillStyle = '#5a0a08';
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 260; i++) {
    const a = Math.random() * 0.5 - 0.25 + (i % 2 ? Math.PI / 2 : 0);
    const x = Math.random() * s,
      y = Math.random() * s,
      L = s * (0.05 + Math.random() * 0.2);
    g.strokeStyle = `rgba(${150 + Math.random() * 70},${20 + Math.random() * 30},${20 + Math.random() * 20},${0.25 + Math.random() * 0.4})`;
    g.lineWidth = 1 + Math.random() * 3;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L);
    g.stroke();
  }
  for (let i = 0; i < 40; i++) {
    g.fillStyle = Math.random() < 0.6 ? `rgba(25,0,0,${0.5 + Math.random() * 0.4})` : Math.random() < 0.6 ? 'rgba(230,200,140,0.7)' : 'rgba(240,235,220,0.8)';
    blob(g, Math.random() * s, Math.random() * s, s * (0.01 + Math.random() * 0.035), 8);
  }
});
MEAT_TEX.wrapS = MEAT_TEX.wrapT = THREE.RepeatWrapping;

/**
 * Blood dragged along the floor (along x): a band that tapers in from the start, thins out where
 * the drag ran dry, fine parallel striations (cloth / skin pulled through it) and a soft bead at the
 * leading edge. Everything soft-edged and smooth — it's a liquid, not brush strokes.
 */
const SMEAR_TEX = [0.95, 0.6, 0.32].map((k) =>
  tex((g, s) => {
    g.clearRect(0, 0, s, s);
    const c = s / 2;
    const ph = Math.random() * 10;
    const width = (u: number): number => s * 0.2 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u))), 0.6) * (0.85 + 0.15 * Math.sin(u * 9 + ph));
    g.filter = 'blur(2.5px)';
    g.fillStyle = `rgba(255,255,255,${0.55 + 0.4 * k})`;
    g.beginPath();
    const x0 = s * 0.08,
      x1 = s * 0.92;
    for (let i = 0; i <= 40; i++) {
      const u = i / 40;
      g.lineTo(x0 + (x1 - x0) * u, c - width(u) * (1 + 0.12 * Math.sin(u * 23 + ph)));
    }
    for (let i = 40; i >= 0; i--) {
      const u = i / 40;
      g.lineTo(x0 + (x1 - x0) * u, c + width(u) * (1 + 0.12 * Math.sin(u * 19 + ph * 2)));
    }
    g.fill();
    // Striations: thin lighter / heavier lines along the drag.
    g.lineCap = 'round';
    g.filter = 'blur(1.2px)';
    for (let i = 0; i < 22; i++) {
      const y = c + (Math.random() - 0.5) * s * 0.34;
      const a0 = x0 + Math.random() * s * 0.3,
        a1 = x1 - Math.random() * s * 0.3;
      g.lineWidth = 1 + Math.random() * 3.5;
      const thin = Math.random() < 0.55;
      g.globalCompositeOperation = thin ? 'destination-out' : 'source-over';
      g.strokeStyle = `rgba(255,255,255,${thin ? (0.25 + Math.random() * 0.35) * (1.2 - k) : 0.2 + 0.3 * k})`;
      g.beginPath();
      g.moveTo(a0, y);
      g.bezierCurveTo(a0 + (a1 - a0) * 0.33, y + (Math.random() - 0.5) * 6, a0 + (a1 - a0) * 0.66, y + (Math.random() - 0.5) * 6, a1, y + (Math.random() - 0.5) * 4);
      g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
    // The leading bead, where the dragged blood piles up.
    g.filter = 'blur(3px)';
    g.fillStyle = `rgba(255,255,255,${0.7 + 0.3 * k})`;
    g.beginPath();
    g.ellipse(x1 - s * 0.1, c + (Math.random() - 0.5) * s * 0.06, s * 0.06, s * 0.17 * (0.6 + 0.4 * k), 0, 0, 7);
    g.fill();
    g.filter = 'none';
  }, 256),
);

const MARK_TEX = tex((g, s) => {
  const c = s / 2;
  const grd = g.createRadialGradient(c, c, 0, c, c, c);
  grd.addColorStop(0, 'rgba(0,0,0,1)');
  grd.addColorStop(0.25, 'rgba(10,10,10,0.95)');
  grd.addColorStop(0.45, 'rgba(40,40,40,0.5)');
  grd.addColorStop(1, 'rgba(60,60,60,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
}, 64);

const BLOOD = new THREE.Color('#4e0404');
const MAX_DROPS = 6000;
const _m = new THREE.Matrix4(),
  _q = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _v = new THREE.Vector3(),
  _v2 = new THREE.Vector3(),
  _n = new THREE.Vector3(),
  _s = new THREE.Vector3(),
  _c = new THREE.Color();
const Z = new THREE.Vector3(0, 0, 1);

interface Drop {
  p: THREE.Vector3;
  v: THREE.Vector3;
  size: number;
  life: number;
  vol: number;
  /** Collision bit of the body it came from (skipped for the first moments), 0 = none. */
  owner: number;
  age: number;
}
interface Jet {
  h: WoundHost;
  w: Wound;
  t: number;
  dur: number;
  strength: number;
  acc: number;
  vol: number;
  owner: number;
}
/** A body part a drop hit, and the skin to paint. */
export interface BodyHit {
  skin: BloodSkin;
  part: number;
}
interface Puff {
  p: THREE.Vector3;
  v: THREE.Vector3;
  size: number;
  grow: number;
  life: number;
  max: number;
  a: number;
}

/** Shared clock for decal drying. */
const DECAL_TIME = { value: 0 };

/**
 * Instanced decals that are kept (the buffer grows; only past `max` does the oldest get reused —
 * floor ones are baked into the blood field as well, so nothing visibly vanishes). They dry: dark
 * glossy red → matte brown over a minute or two.
 */
class Decals {
  mesh: THREE.InstancedMesh;
  private next = 0;
  private born: Float32Array;
  private mat: THREE.MeshStandardMaterial;
  private parent: THREE.Object3D | null = null;
  constructor(texture: THREE.Texture, private cap: number, mat: Partial<THREE.MeshStandardMaterialParameters> = {}, private max = 16384, dryT = 90, field?: BloodField) {
    this.mat = new THREE.MeshStandardMaterial({ map: texture, color: '#ffffff', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, roughness: 0.3, metalness: 0, ...mat });
    if (dryT > 0)
      this.mat.onBeforeCompile = (sh) => {
        sh.uniforms.uDTime = DECAL_TIME;
        if (field) Object.assign(sh.uniforms, field.uniforms);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aBorn;\nvarying float vBorn;\nvarying vec3 vDW;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBorn = aBorn;')
          .replace('#include <project_vertex>', '#include <project_vertex>\nvDW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader
          .replace(
            '#include <common>',
            '#include <common>\nuniform float uDTime;\nvarying float vBorn;\nvarying vec3 vDW;' + (field ? '\nuniform sampler2D uBwNear, uBwMid;\nuniform vec4 uBwNearWin, uBwMidWin;' : ''),
          )
          .replace(
            '#include <alphamap_fragment>',
            '#include <alphamap_fragment>' +
              (field
                ? `\n{ vec2 u = (vDW.xz - uBwNearWin.xy) / uBwNearWin.z; vec2 m = (vDW.xz - uBwMidWin.xy) / uBwMidWin.z; bool n = u.x > 0.0 && u.y > 0.0 && u.x < 1.0 && u.y < 1.0; vec4 f = n ? texture2D(uBwNear, u) : (m.x > 0.0 && m.y > 0.0 && m.x < 1.0 && m.y < 1.0) ? texture2D(uBwMid, m) : vec4(0.0); if (f.a > 0.01 && abs(vDW.y - f.g / f.r) < 0.06) diffuseColor.a *= 1.0 - smoothstep(0.25, 0.8, 1.5 * (1.0 - exp(-f.a / 1.5))); }`
                : ''),
          )
          .replace('#include <color_fragment>', `#include <color_fragment>\nfloat bwDry = clamp((uDTime - vBorn) / ${dryT.toFixed(1)}, 0.0, 1.0);\ndiffuseColor.rgb *= mix(vec3(1.0), vec3(0.62, 0.95, 0.85), bwDry);`)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.7, bwDry);');
      };
    this.born = new Float32Array(cap);
    this.mesh = this.make(cap);
  }
  private make(cap: number): THREE.InstancedMesh {
    const g = new THREE.PlaneGeometry(1, 1);
    const ab = new THREE.InstancedBufferAttribute(this.born, 1);
    ab.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aBorn', ab);
    const m = new THREE.InstancedMesh(g, this.mat, cap);
    m.count = 0;
    m.frustumCulled = false;
    m.receiveShadow = true;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, BLOOD);
    return m;
  }
  attach(parent: THREE.Object3D): void {
    this.parent = parent;
    parent.add(this.mesh);
  }
  private grow(): void {
    const cap = Math.min(this.max, this.cap * 2);
    const old = this.mesh;
    const born = new Float32Array(cap);
    born.set(this.born);
    this.born = born;
    const m = this.make(cap);
    (m.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
    if (old.instanceColor && m.instanceColor) (m.instanceColor.array as Float32Array).set(old.instanceColor.array as Float32Array);
    m.count = old.count;
    this.parent?.remove(old);
    old.geometry.dispose();
    this.parent?.add(m);
    this.mesh = m;
    this.cap = cap;
  }
  add(pos: THREE.Vector3, normal: THREE.Vector3, sx: number, sy: number, spin: number, color: THREE.Color, along?: THREE.Vector3): number {
    if (this.next >= this.cap && this.cap < this.max) this.grow();
    const i = this.next % this.cap;
    this.next = this.next + 1 >= this.max ? 0 : this.next + 1;
    this.mesh.count = Math.max(this.mesh.count, i + 1);
    _q.setFromUnitVectors(Z, normal);
    if (along && along.lengthSq() > 1e-6) {
      // Rotate so the plane's x axis lines up with the travel direction across the surface.
      const xw = _v2.set(1, 0, 0).applyQuaternion(_q);
      const ang = Math.atan2(_v.crossVectors(xw, along).dot(normal), xw.dot(along));
      _q.multiply(_q2.setFromAxisAngle(Z, ang));
    } else _q.multiply(_q2.setFromAxisAngle(Z, spin));
    _m.compose(_v.copy(pos).addScaledVector(normal, 0.003 + Math.random() * 0.002), _q, _s.set(sx, sy, 1));
    this.mesh.setMatrixAt(i, _m);
    this.mesh.setColorAt(i, color);
    this.born[i] = DECAL_TIME.value;
    (this.mesh.geometry.getAttribute('aBorn') as THREE.BufferAttribute).needsUpdate = true;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    return i;
  }
  clear(): void {
    this.mesh.count = 0;
    this.next = 0;
  }
}

export interface WoundHost {
  /** Body-frame → world for a part. */
  partMatrix(part: number, out: THREE.Matrix4): THREE.Matrix4;
  wounds: Wound[];
  map: number;
  alive: boolean;
}

export class Gore {
  level = 1;
  private drops: Drop[] = [];
  private jets: Jet[] = [];
  private smears: Decals[];
  /** Resolve a collider to a subject's body part (set by the game). */
  bodyOf: ((handle: number) => BodyHit | null) | null = null;
  /** Rapier world for drops hitting bodies. */
  phys: RAPIER.World | null = null;
  /** Where the subjects are (drops only test bodies near one). */
  near: THREE.Vector3[] = [];
  private puffs: Puff[] = [];
  /** Blood on level ground: a persistent liquid film (pools, spatter, smears). */
  readonly field: BloodField;
  /** Game clock (drying). */
  private time = 0;
  /** Blood that couldn't be shown in flight (too many drops): poured where blood last landed. */
  private landLater = 0;
  private lastPour = new THREE.Vector3();
  private lastPourOk = false;
  private _world: World | null = null;
  /** Bits of flesh blown out of wounds: fly, bounce once, lie where they land. */
  private bits: { p: THREE.Vector3; v: THREE.Vector3; s: number; q: THREE.Quaternion; w: THREE.Vector3; rest: boolean; c: THREE.Color }[] = [];
  private bitMesh: THREE.InstancedMesh;
  private dropMesh: THREE.InstancedMesh;
  private puffMesh: THREE.InstancedMesh;
  private puffAlpha: THREE.InstancedBufferAttribute;
  private splats: Decals[];
  private marks: Decals;
  private holeMat: THREE.MeshStandardMaterial;
  private woundGeo = new THREE.PlaneGeometry(1, 1);
  /** Crater: a disc on the skin marks the stencil, then a meat bowl is drawn only inside it (so it looks sunk into the body). */
  private discGeo = new THREE.CircleGeometry(1, 14);
  private bowlGeo = (() => {
    const g = new THREE.SphereGeometry(1, 16, 10);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const k = 0.8 + Math.random() * 0.35;
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i));
    }
    g.computeVertexNormals();
    return g;
  })();
  private stencilRef = 0;
  readonly group = new THREE.Group();
  get world(): World | null {
    return this._world;
  }
  /** The static world: its surfaces get the blood film. */
  set world(w: World | null) {
    this._world = w;
    if (!w) return;
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    const m = new THREE.Matrix4();
    for (const b of w.statics) {
      // (Rotated box: world extents = |R|·half.)
      const e = m.makeRotationFromQuaternion(b.q).elements;
      v.set(
        Math.abs(e[0]!) * b.half.x + Math.abs(e[4]!) * b.half.y + Math.abs(e[8]!) * b.half.z,
        Math.abs(e[1]!) * b.half.x + Math.abs(e[5]!) * b.half.y + Math.abs(e[9]!) * b.half.z,
        Math.abs(e[2]!) * b.half.x + Math.abs(e[6]!) * b.half.y + Math.abs(e[10]!) * b.half.z,
      );
      box.expandByPoint(b.center.clone().sub(v)).expandByPoint(b.center.clone().add(v));
    }
    if (box.isEmpty()) box.set(new THREE.Vector3(-10, 0, -10), new THREE.Vector3(10, 6, 10));
    // (The ground is y = 0: the floor slab below it isn't part of the room.)
    box.min.y = Math.max(box.min.y, 0);
    this.field.setWorld(box, w.outdoor, this.scene, w.group);
    w.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || o.userData.prop) return;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial || (mat as THREE.MeshBasicMaterial).isMeshBasicMaterial) this.field.patch(mat);
    });
  }

  constructor(private scene: THREE.Scene) {
    scene.add(this.group);
    this.field = new BloodField(
      SPLATS.map((t) => t.image as HTMLCanvasElement),
      SMEAR_TEX.map((t) => t.image as HTMLCanvasElement),
    );
    // In flight: glossy, nearly black-red beads (blood is opaque), stretched along their path.
    this.dropMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: '#4a0303', roughness: 0.08, metalness: 0.0 }), MAX_DROPS);
    this.dropMesh.count = 0;
    this.dropMesh.frustumCulled = false;
    this.dropMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.dropMesh);
    // Mist: camera-facing soft quads with per-instance alpha.
    const pg = new THREE.PlaneGeometry(1, 1);
    this.puffAlpha = new THREE.InstancedBufferAttribute(new Float32Array(600), 1);
    this.puffAlpha.setUsage(THREE.DynamicDrawUsage);
    pg.setAttribute('aAlpha', this.puffAlpha);
    const pm = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: new THREE.Color('#6a0a0a') } },
      vertexShader: `attribute float aAlpha; varying float vA; varying vec2 vUv;
        void main(){ vUv = uv; vA = aAlpha; vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0,0.0,0.0,1.0);
          float s = length(instanceMatrix[0].xyz); c.xy += position.xy * s; gl_Position = projectionMatrix * c; }`,
      fragmentShader: `uniform vec3 uColor; varying float vA; varying vec2 vUv;
        void main(){ float d = length(vUv - 0.5) * 2.0; float a = smoothstep(1.0, 0.2, d) * vA; if (a < 0.01) discard; gl_FragColor = vec4(uColor, a); }`,
    });
    this.puffMesh = new THREE.InstancedMesh(pg, pm, 600);
    this.puffMesh.count = 0;
    this.puffMesh.frustumCulled = false;
    this.group.add(this.puffMesh);
    // Irregular lumps of meat (a jittered low-poly ball), wet and dark.
    const bg = mergeVertices(new THREE.IcosahedronGeometry(1, 1).deleteAttribute('normal').deleteAttribute('uv'));
    const bp = bg.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < bp.count; i++) {
      const k = 0.75 + Math.random() * 0.45;
      bp.setXYZ(i, bp.getX(i) * k, bp.getY(i) * k * 0.6, bp.getZ(i) * k * 1.2);
    }
    bg.computeVertexNormals();
    this.bitMesh = new THREE.InstancedMesh(bg, new THREE.MeshStandardMaterial({ color: '#ffffff', map: MEAT_TEX, roughness: 0.45, metalness: 0 }), 400);
    this.bitMesh.count = 0;
    this.bitMesh.frustumCulled = false;
    this.bitMesh.castShadow = true;
    this.bitMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bitMesh.setColorAt(0, new THREE.Color());
    this.group.add(this.bitMesh);
    // (Spatter on the floor fades out where a pool has spread over it.)
    this.splats = SPLATS.map((t) => new Decals(t, 512, { roughness: 0.12 }, 16384, 90, this.field));
    this.marks = new Decals(MARK_TEX, 256, { roughness: 0.9 }, 4096, 0);
    this.smears = SMEAR_TEX.map((t) => new Decals(t, 256, { roughness: 0.2 }));
    for (const d of [...this.splats, this.marks, ...this.smears]) d.attach(this.group);
    this.holeMat = new THREE.MeshStandardMaterial({ map: HOLE_TEX, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, roughness: 0.35 });
  }

  clear(): void {
    this.drops = [];
    this.jets = [];
    this.puffs = [];
    this.field.clear();
    this.bits = [];
    this.bitMesh.count = 0;
    this.dropMesh.count = 0;
    this.puffMesh.count = 0;
    for (const d of [...this.splats, this.marks, ...this.smears]) d.clear();
    for (const c of [...this.group.children]) if (c.userData.wound) this.group.remove(c);
  }

  /** Droplets. */
  spray(pos: THREE.Vector3, dir: THREE.Vector3, n: number, speed: number, spread: number, size = 1, vol = 0, owner = 0): void {
    if (!this.level) return;
    n = Math.round(n * (this.level === 2 ? 2 : 1));
    for (let i = 0; i < n; i++) {
      if (this.drops.length >= MAX_DROPS) break;
      const v = dir
        .clone()
        .add(_v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(spread * 2))
        .normalize()
        .multiplyScalar(speed * (0.35 + Math.random() * 0.75));
      this.drops.push({ p: pos.clone(), v, size: (0.004 + Math.random() * 0.01) * size * (this.level === 2 ? 1.3 : 1), life: 4, vol: vol / n, owner, age: 0 });
    }
  }

  /** One drop of blood falling off a body (ml). */
  drip(p: THREE.Vector3, v: THREE.Vector3, vol: number, owner = 0): void {
    if (!this.level) return;
    if (this.drops.length >= MAX_DROPS) {
      // Too many in the air: this one goes straight into the pool below rather than being lost.
      this.landLater += vol;
      return;
    }
    this.drops.push({ p: p.clone(), v: v.clone(), size: 0.0028 + Math.min(0.004, vol * 0.012), life: 6, vol, owner, age: 0 });
  }

  /** How much pooled blood is under a floor point (0..1). */
  poolAt(p: THREE.Vector3): number {
    return this.field.poolAt(p);
  }

  /** Blood dragged along the floor. */
  smear(p: THREE.Vector3, n: THREE.Vector3, along: THREE.Vector3, w: number, l: number, strength: number): void {
    if (!this.level) return;
    const tile = strength > 0.6 ? 0 : strength > 0.3 ? 1 : 2;
    if (n.y > 0.95) {
      // On level ground the smear is part of the film (it stays, merges with the pools, dries).
      this.field.stamp('smear', p, l / 2, w / 2, Math.atan2(along.z, along.x), 0.45 + 0.9 * strength, tile, this.time);
      return;
    }
    _c.copy(BLOOD).multiplyScalar(0.8 + Math.random() * 0.4);
    this.smears[tile]!.add(p, n, l, w, 0, _c, along);
  }

  /**
   * An arterial jet: one heartbeat's worth of blood squirting out of a wound as a stream — fast at
   * the start of the beat, dying away — instead of a single burst.
   */
  jet(h: WoundHost, w: Wound, owner = 0): void {
    if (!this.level) return;
    const strength = Math.max(0, h.map / 90) * (1 - w.clot);
    if (strength < 0.08) return;
    const vol = ((w.rate ?? w.bleed) / 60) * 1000 * 0.55;
    this.jets.push({ h, w, t: 0, dur: 0.22 + Math.random() * 0.08, strength, acc: 0, vol, owner });
  }

  /** Chunks of flesh torn out of a wound. `size` scales the lumps (1 ≈ 1–2.5 cm). */
  chunks(pos: THREE.Vector3, dir: THREE.Vector3, n: number, speed: number, size = 1, kind: 'meat' | 'brain' | 'bone' = 'meat'): void {
    if (!this.level || n <= 0) return;
    n = Math.round(n * (this.level === 2 ? 1.6 : 1));
    for (let i = 0; i < n; i++) {
      if (this.bits.length >= 395) this.bits.shift();
      const v = dir
        .clone()
        .add(_v.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).multiplyScalar(0.9))
        .normalize()
        .multiplyScalar(speed * (0.3 + Math.random() * 0.8));
      const c = new THREE.Color().setHSL(0, 0.3, 0.55 + Math.random() * 0.3);
      if (kind === 'brain') c.setRGB(2.2 + Math.random() * 0.4, 1.5 + Math.random() * 0.3, 1.5 + Math.random() * 0.3); // grey-pink brain
      else if (kind === 'bone' || Math.random() < 0.15) c.setRGB(1.6, 1.4, 1.1); // fat / bone
      else if (Math.random() < 0.15) c.setRGB(0.5, 0.25, 0.25); // clotted
      this.bits.push({
        p: pos.clone().addScaledVector(dir, 0.02),
        v,
        s: (kind === 'bone' ? 0.003 + Math.random() * 0.006 : 0.007 + Math.random() * 0.014) * size,
        q: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6)),
        w: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(30),
        rest: false,
        c,
      });
    }
  }

  mist(pos: THREE.Vector3, dir: THREE.Vector3, amount: number): void {
    if (!this.level) return;
    const n = Math.round((3 + amount * 6) * (this.level === 2 ? 1.5 : 1));
    for (let i = 0; i < n; i++) {
      if (this.puffs.length >= 590) this.puffs.shift();
      const v = dir
        .clone()
        .multiplyScalar(0.5 + Math.random() * 1.5 * amount)
        .add(_v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.8));
      const max = 0.35 + Math.random() * 0.4;
      this.puffs.push({ p: pos.clone().addScaledVector(dir, Math.random() * 0.1), v, size: 0.04 + Math.random() * 0.05 * amount, grow: 0.25 + amount * 0.35, life: max, max, a: 0.35 + Math.random() * 0.3 });
    }
  }

  /** A decal on the static world (blood). */
  splat(pos: THREE.Vector3, normal: THREE.Vector3, size: number, along?: THREE.Vector3, stretch = 1): void {
    if (!this.level) return;
    const ti = (Math.random() * this.splats.length) | 0;
    const d = this.splats[ti]!;
    const k = 0.75 + Math.random() * 0.5;
    const spin = Math.random() * 7;
    if (normal.y > 0.95) {
      // Spatter on level ground is part of the liquid film (it's there for good, and shades, merges
      // and dries like the rest of the blood there) — no sticker on top.
      const rot = along && along.lengthSq() > 1e-6 ? Math.atan2(along.z, along.x) : spin;
      this.field.stamp('spatter', pos, (size * k * stretch) / 2, (size * k) / 2, rot, 2.2 + Math.min(1, size * 12), ti, this.time);
      return;
    }
    _c.copy(BLOOD).multiplyScalar(0.7 + Math.random() * 0.5);
    d.add(pos, normal, size * k * stretch, size * k, spin, _c, along);
  }

  bulletHole(pos: THREE.Vector3, normal: THREE.Vector3): void {
    _c.set('#ffffff');
    this.marks.add(pos, normal, 0.06, 0.06, Math.random() * 7, _c);
  }

  /** Add blood to the pool at this spot (or start one). */
  pour(pos: THREE.Vector3, normal: THREE.Vector3, vol: number): void {
    if (!this.level) return;
    if (normal.y > 0.95) {
      this.field.pour(pos, vol * (this.level === 2 ? 1.6 : 1), this.time);
      this.lastPour.copy(pos);
      this.lastPourOk = true;
    }
    // A slope or a wall: it can't pool there — a run of blood.
    else this.splat(pos, normal, Math.min(0.12, 0.02 + Math.sqrt(vol) * 0.01), _v.set(0, -1, 0).addScaledVector(normal, -normal.y), 1.6);
  }

  /** Thickness-map pass for the blood film (call before rendering the scene). */
  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    if (!this.level) return;
    camera.getWorldPosition(_v);
    camera.getWorldDirection(_n);
    this.field.render(renderer, _v, _n);
  }

  /** Visual for a new wound on a subject. */
  addWound(w: Wound): void {
    if (!this.level || w.kind === 'orifice' || w.kind === 'bruise' || w.onSkin) return;
    // The skin layer paints the wound itself; the decal keeps a crisp dark hole in the middle.
    const hole = new THREE.Mesh(this.woundGeo, this.holeMat);
    hole.matrixAutoUpdate = false;
    hole.userData.wound = true;
    hole.renderOrder = 2;
    hole.visible = w.kind !== 'stump' && w.kind !== 'cut';
    this.group.add(hole);
    let disc: THREE.Mesh | undefined, bowl: THREE.Mesh | undefined;
    if ((w.crater ?? 0) > 0.007) {
      const ref = (this.stencilRef = (this.stencilRef % 250) + 1);
      const dm = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, stencilWrite: true, stencilRef: ref, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
      const bm = new THREE.MeshStandardMaterial({ map: MEAT_TEX, color: '#ffffff', roughness: 0.28, metalness: 0.05, side: THREE.BackSide, depthTest: false, depthWrite: false, stencilWrite: true, stencilRef: ref, stencilFunc: THREE.EqualStencilFunc, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp });
      disc = new THREE.Mesh(this.discGeo, dm);
      bowl = new THREE.Mesh(this.bowlGeo, bm);
      for (const m of [disc, bowl]) {
        m.matrixAutoUpdate = false;
        m.userData.wound = true;
        m.frustumCulled = false;
      }
      disc.renderOrder = 3;
      bowl.renderOrder = 4;
      this.group.add(disc, bowl);
    }
    w.view = { hole, disc, bowl, spin: Math.random() * 7 };
  }

  removeWounds(ws: Wound[]): void {
    for (const w of ws) {
      const v = w.view as { hole: THREE.Mesh; disc?: THREE.Mesh; bowl?: THREE.Mesh } | undefined;
      if (!v) continue;
      this.group.remove(v.hole);
      for (const m of [v.disc, v.bowl]) if (m) {
        this.group.remove(m);
        (m.material as THREE.Material).dispose();
      }
    }
  }

  private _pm = new THREE.Matrix4();

  /** A drop of blood hit something (for the sound of it). */
  onLand: ((p: THREE.Vector3, vol: number, speed: number) => void) | null = null;

  update(dt: number, camera: THREE.Camera, hosts: WoundHost[]): void {
    const world = this.world;
    this.time += dt;
    DECAL_TIME.value = this.time;
    if (this.landLater > 0.5 && this.lastPourOk) {
      this.field.pour(this.lastPour, this.landLater, this.time);
      this.landLater = 0;
    }
    this.field.update(dt, this.time);
    // Wounds: follow the body, drip, spurt.
    for (const h of hosts) {
      for (const w of h.wounds) {
        const v = w.view as { hole: THREE.Mesh; disc?: THREE.Mesh; bowl?: THREE.Mesh; spin: number } | undefined;
        if (!v) continue;
        h.partMatrix(w.part, this._pm);
        const wp = _v.copy(w.local).addScaledVector(w.normal, 0.004).applyMatrix4(this._pm);
        const wn = _n.copy(w.normal).transformDirection(this._pm);
        _q.setFromUnitVectors(Z, wn).multiply(_q2.setFromAxisAngle(Z, v.spin));
        const hs = w.size * 0.75;
        v.hole.matrix.compose(wp, _q, _s.set(hs, hs, 1));
        if (v.disc && v.bowl) {
          const cr = w.crater!,
            dp = w.depth ?? cr;
          v.disc.matrix.compose(_v2.copy(wp).addScaledVector(wn, 0.003), _q, _s.set(cr, cr, 1));
          v.bowl.matrix.compose(_v2.copy(wp).addScaledVector(wn, -0.004), _q, _s.set(cr * 1.05, cr * 1.05, dp));
        }
      }
    }
    // Arterial jets.
    for (let i = this.jets.length - 1; i >= 0; i--) {
      const j = this.jets[i]!;
      j.t += dt;
      if (j.t > j.dur) {
        this.jets.splice(i, 1);
        continue;
      }
      // Pressure through the beat: a sharp rise, then falling away.
      const u = j.t / j.dur;
      const prof = u < 0.15 ? u / 0.15 : Math.exp(-(u - 0.15) * 2.6);
      j.acc += dt * 260;
      let n = Math.floor(j.acc);
      j.acc -= n;
      if (!n) continue;
      j.h.partMatrix(j.w.part, this._pm);
      const wp = _v.copy(j.w.local).addScaledVector(j.w.normal, 0.008).applyMatrix4(this._pm);
      const wn = _n.copy(j.w.normal).transformDirection(this._pm);
      const sp = (0.8 + 3.6 * j.strength * Math.min(1.6, Math.sqrt(j.w.bleed))) * prof;
      const vol = j.vol / (j.dur * 260);
      while (n-- > 0) {
        if (this.drops.length >= MAX_DROPS) {
          this.landLater += vol * n;
          break;
        }
        const v = wn.clone().add(_v2.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.12)).normalize().multiplyScalar(sp * (0.9 + Math.random() * 0.2));
        this.drops.push({ p: wp.clone().addScaledVector(v, Math.random() * dt), v, size: 0.0035 + Math.random() * 0.003, life: 4, vol, owner: j.owner, age: 0 });
      }
    }
    void hosts;
    // Drops.
    // Drops.
    const g = 9.81;
    let k = 0;
    const dm = this.dropMesh;
    const up = _v2.set(0, 1, 0);
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i]!;
      d.life -= dt;
      d.age += dt;
      d.v.y -= g * dt;
      d.v.multiplyScalar(1 - 0.4 * dt);
      const step = d.v.length() * dt;
      if (world && step > 0) {
        const dir = _v.copy(d.v).divideScalar(step / dt);
        const t = world.rayStatic(d.p, dir, step, _n);
        // People in the way: the drop lands on their skin.
        if (this.phys && this.bodyOf && this.near.some((c) => c.distanceToSquared(d.p) < 2.6)) {
          const mask = 0xfff0 & ~(d.age < 0.1 ? d.owner : 0);
          const hit = this.phys.castRay(new RAPIER.Ray(d.p, dir), t >= 0 ? t : step, true, undefined, groups(0xffff, mask));
          const bh = hit ? this.bodyOf(hit.collider.handle) : null;
          if (hit && bh) {
            const hp = _v2.copy(d.p).addScaledVector(dir, hit.timeOfImpact);
            bh.skin.splash(bh.part, hp, Math.max(0.02, d.vol), d.v.length());
            continue;
          }
        }
        if (t >= 0) {
          const hp = d.p.clone().addScaledVector(dir, t);
          const spd = d.v.length();
          if (d.vol > 0 || d.size > 0.004) this.onLand?.(hp, d.vol, spd);
          const tang = _v.copy(d.v).addScaledVector(_n, -d.v.dot(_n));
          const stretch = 1 + Math.min(3, tang.length() * 0.35);
          if (d.vol > 0 && _n.dot(up) > 0.7) {
            const inPool = _n.y > 0.95 ? this.field.poolAt(hp) : 0;
            this.pour(hp, _n, d.vol);
            if (inPool > 0.3) {
              // Into liquid: a little crown of droplets jumps back up.
              if (spd > 2 && this.drops.length < MAX_DROPS - 8 && Math.random() < 0.6)
                for (let c = 0, nc = 1 + ((Math.random() * 3) | 0); c < nc; c++) {
                  const a = Math.random() * 6.283;
                  const vs = 0.4 + Math.random() * 0.5;
                  this.drops.push({ p: hp.clone().addScaledVector(_n, 0.004), v: new THREE.Vector3(Math.cos(a) * vs, 0.6 + Math.random() * 0.8, Math.sin(a) * vs), size: 0.0015 + Math.random() * 0.0015, life: 1.5, vol: 0, owner: 0, age: 0 });
                }
            }
            // A drop falling from height bursts into a crown of little spots around where it lands.
            else if (spd > 2.6 && d.vol < 1.5) this.splat(hp, _n, 0.012 + spd * 0.0035, tang.normalize(), stretch);
          } else if (Math.random() < 0.7 || spd > 2) this.splat(hp, _n, d.size * (5 + spd * 2.2), tang.normalize(), stretch);
          d.life = -1;
        } else d.p.addScaledVector(d.v, dt);
      } else d.p.addScaledVector(d.v, dt);
      if (d.life <= 0 || d.p.y < -2) continue;
      this.drops[k++] = d;
      // Stretch along velocity.
      const sp = d.v.length();
      _q.setFromUnitVectors(Z, sp > 0.01 ? _v.copy(d.v).divideScalar(sp) : Z);
      _m.compose(d.p, _q, _s.set(d.size, d.size, d.size * (1 + Math.min(4, sp * 0.4))));
      if (k - 1 < MAX_DROPS) dm.setMatrixAt(k - 1, _m);
    }
    this.drops.length = k;
    dm.count = Math.min(MAX_DROPS, k);
    dm.instanceMatrix.needsUpdate = true;
    // Flesh chunks.
    const bm = this.bitMesh;
    for (let i = 0; i < this.bits.length; i++) {
      const b = this.bits[i]!;
      if (!b.rest) {
        b.v.y -= g * dt;
        const step = b.v.length() * dt;
        const dir = _v.copy(b.v).divideScalar(Math.max(1e-6, step / dt));
        const t = world && step > 0 ? world.rayStatic(b.p, dir, step + b.s * 0.5, _n) : -1;
        if (t >= 0) {
          b.p.addScaledVector(dir, Math.max(0, t - b.s * 0.4));
          if (_n.y > 0.6) {
            if (b.v.length() > 2.5 && Math.random() < 0.5) {
              // One wet bounce.
              b.v.reflect(_n).multiplyScalar(0.25);
            } else {
              b.rest = true;
              b.p.addScaledVector(_n, b.s * 0.3);
            }
          } else b.v.reflect(_n).multiplyScalar(0.2);
          this.splat(b.p.clone(), _n.clone(), b.s * 4);
        } else b.p.addScaledVector(b.v, dt);
        if (!b.rest) b.q.multiply(_q2.setFromEuler(new THREE.Euler(b.w.x * dt, b.w.y * dt, b.w.z * dt)));
        if (b.p.y < -5) b.rest = true;
      }
      _m.compose(b.p, b.q, _s.set(b.s, b.s, b.s));
      bm.setMatrixAt(i, _m);
      bm.setColorAt(i, b.c);
    }
    bm.count = this.bits.length;
    bm.instanceMatrix.needsUpdate = true;
    if (bm.instanceColor) bm.instanceColor.needsUpdate = true;
    // Mist.
    let j = 0;
    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i]!;
      p.life -= dt;
      if (p.life <= 0) continue;
      p.v.multiplyScalar(1 - 3 * dt);
      p.v.y -= 0.6 * dt;
      p.p.addScaledVector(p.v, dt);
      p.size += p.grow * dt;
      this.puffs[j] = p;
      _m.compose(p.p, _q.identity(), _s.set(p.size, p.size, p.size));
      this.puffMesh.setMatrixAt(j, _m);
      this.puffAlpha.setX(j, p.a * (p.life / p.max));
      j++;
    }
    this.puffs.length = j;
    this.puffMesh.count = j;
    this.puffMesh.instanceMatrix.needsUpdate = true;
    this.puffAlpha.needsUpdate = true;
    void camera;
  }
}
