/**
 * 3D view: the whole grid is uploaded each frame as an RGBA 3D texture and raymarched voxel by
 * voxel (DDA) in a fragment shader — lit opaque voxels with sun shadows and corner darkening,
 * translucent liquids/gases accumulated front to back, emissive fire/lava fed into bloom.
 *
 * Texture alpha encodes the voxel kind: 0 empty · 1–100 translucent (alpha/100) ·
 * 101–200 translucent emissive · 254 opaque emissive · 255 opaque lit.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ST, STATE } from './elements';
import { HEAT_LUT, VIEW, colorOf, fieldColor, heatIndex, out } from './palette';
import type { Sim } from './sim';

const BG = [0.035, 0.04, 0.055];

const VERT = /* glsl */ `
out vec3 vPos;
void main() {
  vPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler3D;
uniform sampler3D uVox;
uniform vec3 uN;
uniform vec3 uCam;
uniform vec3 uLight;
uniform vec3 uBg;
in vec3 vPos;
out vec4 outColor;

ivec3 N;
vec4 fetchV(ivec3 c) { return texelFetch(uVox, ivec3(c.x, N.y - 1 - c.y, c.z), 0); }
bool inB(ivec3 c) { return c.x >= 0 && c.y >= 0 && c.z >= 0 && c.x < N.x && c.y < N.y && c.z < N.z; }
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
float opaqueAt(ivec3 c) { return inB(c) && fetchV(c).a * 255.0 > 253.5 ? 1.0 : 0.0; }

float shadow(vec3 p) {
  vec3 rd = uLight;
  ivec3 c = ivec3(floor(p));
  ivec3 stp = ivec3(sign(rd));
  vec3 inv = 1.0 / rd;
  vec3 tD = abs(inv);
  vec3 tM = (vec3(c) + max(sign(rd), 0.0) - p) * inv;
  float trans = 1.0;
  for (int i = 0; i < SHADOW_STEPS; i++) {
    if (tM.x < tM.y && tM.x < tM.z) { c.x += stp.x; tM.x += tD.x; }
    else if (tM.y < tM.z) { c.y += stp.y; tM.y += tD.y; }
    else { c.z += stp.z; tM.z += tD.z; }
    if (!inB(c)) break;
    float a = fetchV(c).a * 255.0;
    if (a > 253.5) return 0.0;
    if (a > 0.5) {
      float al = (a > 100.5 ? a - 100.0 : a) / 100.0;
      trans *= 1.0 - al * 0.7;
      if (trans < 0.05) return 0.0;
    }
  }
  return trans;
}

void main() {
  N = ivec3(uN);
  vec3 ro = uCam;
  vec3 rd = normalize(vPos - uCam) + vec3(1e-6);
  vec3 inv = 1.0 / rd;
  vec3 ta = -ro * inv, tb = (uN - ro) * inv;
  vec3 tmn = min(ta, tb), tmx = max(ta, tb);
  float tn = max(max(tmn.x, tmn.y), tmn.z);
  float tf = min(min(tmx.x, tmx.y), tmx.z);
  if (tf < max(tn, 0.0)) discard;
  vec3 nrm = tn == tmn.x ? vec3(-sign(rd.x), 0.0, 0.0) : tn == tmn.y ? vec3(0.0, -sign(rd.y), 0.0) : vec3(0.0, 0.0, -sign(rd.z));
  tn = max(tn, 0.0);
  vec3 p = ro + rd * (tn + 1e-3);
  ivec3 c = clamp(ivec3(floor(p)), ivec3(0), N - 1);
  ivec3 stp = ivec3(sign(rd));
  vec3 tD = abs(inv);
  vec3 tM = (vec3(c) + max(sign(rd), 0.0) - p) * inv;
  vec3 acc = vec3(0.0);
  float accA = 0.0;
  for (int i = 0; i < MAX_STEPS; i++) {
    vec4 v = fetchV(c);
    float a = v.a * 255.0;
    if (a > 0.5) {
      vec3 col = lin(v.rgb);
      if (a > 253.5) {
        vec3 sc;
        if (a > 254.5) {
          float lam = max(dot(nrm, uLight), 0.0);
          vec3 fc = vec3(c) + 0.5 + nrm * 0.51;
          float sh = lam > 0.0 ? shadow(fc) : 0.0;
          ivec3 o = c + ivec3(nrm);
          ivec3 t1 = abs(nrm.y) > 0.5 ? ivec3(1, 0, 0) : ivec3(0, 1, 0);
          ivec3 t2 = abs(nrm.z) > 0.5 ? ivec3(1, 0, 0) : ivec3(0, 0, 1);
          if (abs(nrm.x) > 0.5) t2 = ivec3(0, 0, 1);
          float occ = opaqueAt(o + t1) + opaqueAt(o - t1) + opaqueAt(o + t2) + opaqueAt(o - t2);
          float ao = 1.0 - 0.14 * occ;
          float sky = 0.5 + 0.5 * nrm.y;
          sc = col * ((0.22 + 0.16 * sky) * ao + 0.85 * lam * sh);
        } else {
          sc = col * 1.7;
        }
        acc += (1.0 - accA) * sc;
        accA = 1.0;
        break;
      } else {
        bool em = a > 100.5;
        float al = (em ? a - 100.0 : a) / 100.0;
        vec3 sc = em ? col * 3.0 : col * (0.45 + 0.45 * max(dot(nrm, uLight), 0.0));
        acc += (1.0 - accA) * al * sc;
        accA += (1.0 - accA) * al;
        if (accA > 0.97) break;
      }
    }
    if (tM.x < tM.y && tM.x < tM.z) { c.x += stp.x; tM.x += tD.x; nrm = vec3(-float(stp.x), 0.0, 0.0); }
    else if (tM.y < tM.z) { c.y += stp.y; tM.y += tD.y; nrm = vec3(0.0, -float(stp.y), 0.0); }
    else { c.z += stp.z; tM.z += tD.z; nrm = vec3(0.0, 0.0, -float(stp.z)); }
    if (!inB(c)) break;
  }
  vec3 bg = lin(uBg);
  if (accA < 1.0 && rd.y < 0.0) {
    float tp = -ro.y / rd.y;
    vec3 fp = ro + rd * tp;
    if (fp.x >= 0.0 && fp.x <= uN.x && fp.z >= 0.0 && fp.z <= uN.z) {
      float chk = mod(floor(fp.x / 8.0) + floor(fp.z / 8.0), 2.0);
      vec3 fc = mix(vec3(0.15, 0.16, 0.19), vec3(0.19, 0.2, 0.24), chk);
      float sh = shadow(vec3(fp.x, 0.001, fp.z) - uLight * 0.002);
      bg = lin(fc) * (0.4 + 0.6 * sh);
    }
  }
  outColor = vec4(acc + (1.0 - accA) * bg, 1.0);
}`;

export interface Pick {
  /** Empty cell next to the surface under the cursor (sim coordinates). */
  x: number;
  y: number;
  z: number;
  /** Outward surface normal in sim coordinates (y down). */
  nx: number;
  ny: number;
  nz: number;
}

export class Render3D {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  private scene = new THREE.Scene();
  private composer: EffectComposer;
  private box: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private tex: THREE.Data3DTexture;
  private data: Uint8Array;
  private brush: THREE.LineSegments;
  private sim: Sim;
  private ray = new THREE.Raycaster();

  constructor(host: HTMLElement, sim: Sim) {
    this.sim = sim;
    const { nx, ny, nz } = sim;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    this.renderer.setClearColor(new THREE.Color(BG[0], BG[1], BG[2]));
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'fz-canvas';
    host.appendChild(this.canvas);
    this.scene.background = new THREE.Color().setRGB(BG[0], BG[1], BG[2], THREE.SRGBColorSpace);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 4000);
    const R = Math.max(nx, ny, nz);
    this.camera.position.set(R * 0.95, R * 0.75, R * 1.25);
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.target.set(0, -ny * 0.12, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minDistance = R * 0.3;
    this.controls.maxDistance = R * 4;
    this.controls.update();

    this.data = new Uint8Array(nx * ny * nz * 4);
    this.tex = new THREE.Data3DTexture(this.data, nx, ny, nz);
    this.tex.format = THREE.RGBAFormat;
    this.tex.type = THREE.UnsignedByteType;
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter;
    this.tex.unpackAlignment = 1;
    this.tex.needsUpdate = true;

    const geo = new THREE.BoxGeometry(nx, ny, nz);
    geo.translate(nx / 2, ny / 2, nz / 2);
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      defines: { MAX_STEPS: nx + ny + nz + 4, SHADOW_STEPS: Math.max(nx, ny, nz) + 8 },
      uniforms: {
        uVox: { value: this.tex },
        uN: { value: new THREE.Vector3(nx, ny, nz) },
        uCam: { value: new THREE.Vector3() },
        uLight: { value: new THREE.Vector3(0.45, 1, 0.3).normalize() },
        uBg: { value: new THREE.Vector3(...BG.map((v) => Math.pow(v, 1 / 2.2))) },
      },
    });
    this.box = new THREE.Mesh(geo, this.mat);
    this.box.position.set(-nx / 2, -ny / 2, -nz / 2);
    this.box.frustumCulled = false;
    this.scene.add(this.box);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(nx, ny, nz)), new THREE.LineBasicMaterial({ color: 0x55607a, transparent: true, opacity: 0.45 }));
    this.scene.add(edges);

    this.brush = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1, 1)), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthTest: false }));
    this.brush.renderOrder = 10;
    this.brush.visible = false;
    this.scene.add(this.brush);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(512, 512), 0.75, 0.55, 1.2));
    this.composer.addPass(new OutputPass());
  }

  dispose(): void {
    this.controls.dispose();
    this.tex.dispose();
    this.mat.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }

  resize(w: number, h: number): void {
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  setBrush(p: { x: number; y: number; z: number } | null, r: number, round: boolean, color: string): void {
    if (!p) {
      this.brush.visible = false;
      return;
    }
    const { nx, ny, nz } = this.sim;
    const want = round ? 'ico' : 'box';
    if (this.brush.userData.kind !== want) {
      this.brush.geometry.dispose();
      this.brush.geometry = new THREE.EdgesGeometry(round ? new THREE.IcosahedronGeometry(1, 1) : new THREE.BoxGeometry(2, 2, 2));
      this.brush.userData.kind = want;
    }
    this.brush.visible = true;
    this.brush.position.set(p.x + 0.5 - nx / 2, ny - p.y - 0.5 - ny / 2, p.z + 0.5 - nz / 2);
    this.brush.scale.setScalar(r + 0.5);
    (this.brush.material as THREE.LineBasicMaterial).color.set(color);
  }

  /** Sim cell at a fixed distance along the cursor ray (clamped into the world). */
  rayAt(ndcX: number, ndcY: number, dist: number): { x: number; y: number; z: number } {
    const { nx, ny, nz } = this.sim;
    this.ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const p = this.ray.ray.origin.clone().addScaledVector(this.ray.ray.direction, dist).sub(this.box.position);
    const cl = (v: number, n: number): number => Math.min(n - 1, Math.max(0, Math.floor(v)));
    return { x: cl(p.x, nx), y: ny - 1 - cl(p.y, ny), z: cl(p.z, nz) };
  }

  /** Camera distance to the centre of a sim cell. */
  distTo(x: number, y: number, z: number): number {
    const w = new THREE.Vector3(x + 0.5, this.sim.ny - 1 - y + 0.5, z + 0.5).add(this.box.position);
    return this.camera.position.distanceTo(w);
  }

  /** Surface under the cursor (NDC coordinates). */
  pick(ndcX: number, ndcY: number): Pick | null {
    const { nx, ny, nz, type } = this.sim;
    this.ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const o = this.ray.ray.origin.clone().sub(this.box.position);
    const d = this.ray.ray.direction.clone();
    const eps = 1e-7;
    const dx = d.x || eps,
      dy = d.y || eps,
      dz = d.z || eps;
    const t0x = -o.x / dx,
      t1x = (nx - o.x) / dx;
    const t0y = -o.y / dy,
      t1y = (ny - o.y) / dy;
    const t0z = -o.z / dz,
      t1z = (nz - o.z) / dz;
    const tn = Math.max(Math.min(t0x, t1x), Math.min(t0y, t1y), Math.min(t0z, t1z), 0);
    const tf = Math.min(Math.max(t0x, t1x), Math.max(t0y, t1y), Math.max(t0z, t1z));
    if (tf < tn) return null;
    const p = o.clone().addScaledVector(d, tn + 1e-3);
    let cx = Math.min(nx - 1, Math.max(0, Math.floor(p.x))),
      cy = Math.min(ny - 1, Math.max(0, Math.floor(p.y))),
      cz = Math.min(nz - 1, Math.max(0, Math.floor(p.z)));
    const sx = Math.sign(dx),
      sy = Math.sign(dy),
      sz = Math.sign(dz);
    const tdx = Math.abs(1 / dx),
      tdy = Math.abs(1 / dy),
      tdz = Math.abs(1 / dz);
    let tmx = (cx + (sx > 0 ? 1 : 0) - p.x) / dx,
      tmy = (cy + (sy > 0 ? 1 : 0) - p.y) / dy,
      tmz = (cz + (sz > 0 ? 1 : 0) - p.z) / dz;
    let px = -1,
      py = -1,
      pz = -1,
      nxv = 0,
      nyv = 0,
      nzv = 0;
    for (let k = 0; k < nx + ny + nz + 4; k++) {
      const simY = ny - 1 - cy;
      const t = type[cx + nx * (simY + ny * cz)]!;
      const s = STATE[t]!;
      if (t && s !== ST.GAS && s !== ST.ENERGY) {
        if (px < 0) return null;
        return { x: px, y: ny - 1 - py, z: pz, nx: nxv, ny: -nyv, nz: nzv };
      }
      px = cx;
      py = cy;
      pz = cz;
      if (tmx < tmy && tmx < tmz) {
        cx += sx;
        tmx += tdx;
        nxv = -sx;
        nyv = nzv = 0;
      } else if (tmy < tmz) {
        cy += sy;
        tmy += tdy;
        nyv = -sy;
        nxv = nzv = 0;
      } else {
        cz += sz;
        tmz += tdz;
        nzv = -sz;
        nxv = nyv = 0;
      }
      if (cx < 0 || cz < 0 || cx >= nx || cz >= nz || cy >= ny) return null;
      if (cy < 0) return { x: px, y: ny - 1, z: pz, nx: 0, ny: -1, nz: 0 };
    }
    return null;
  }

  draw(view: number): void {
    const sim = this.sim;
    const { nx, ny, nz, type } = sim;
    const data = this.data;
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          const i = x + nx * (y + ny * z);
          const o = i * 4;
          const t = type[i]!;
          if (view === VIEW.NORMAL || view === VIEW.HEAT) {
            if (t === 0) {
              data[o + 3] = 0;
              continue;
            }
            colorOf(sim, i, t);
            const st = STATE[t]!;
            let r = out.r,
              g = out.g,
              b = out.b;
            if (view === VIEW.HEAT) {
              const h = heatIndex(sim.temp[i]!);
              r = HEAT_LUT[h]!;
              g = HEAT_LUT[h + 1]!;
              b = HEAT_LUT[h + 2]!;
              out.glow = 0;
              out.a = st === ST.GAS ? 0.6 : 1;
            }
            data[o] = r;
            data[o + 1] = g;
            data[o + 2] = b;
            let a = out.a;
            if (st === ST.GAS) a *= 0.32;
            else if (st === ST.LIQUID && a < 1) a *= 0.4;
            else if (a < 1) a *= 0.6;
            if (st === ST.ENERGY) a = 1;
            if (a >= 0.999) data[o + 3] = out.glow > 0.35 ? 254 : 255;
            else data[o + 3] = Math.max(1, Math.round(a * 100)) + (out.glow > 0.35 ? 100 : 0);
          } else {
            if (t) {
              colorOf(sim, i, t);
              data[o] = out.r * 0.5;
              data[o + 1] = out.g * 0.5;
              data[o + 2] = out.b * 0.5;
              data[o + 3] = STATE[t] === ST.GAS ? 10 : 255;
              continue;
            }
            fieldColor(sim, view, x, y, z);
            const m = Math.max(out.r, out.g, out.b);
            if (m < 25) {
              data[o + 3] = 0;
              continue;
            }
            data[o] = out.r;
            data[o + 1] = out.g;
            data[o + 2] = out.b;
            data[o + 3] = 100 + Math.max(1, Math.round((m / 255) * 6));
          }
        }
    this.tex.needsUpdate = true;
    this.controls.update();
    (this.mat.uniforms.uCam!.value as THREE.Vector3).copy(this.camera.position).sub(this.box.position);
    this.composer.render();
  }
}
