/**
 * Frame pipeline: shadow pass → HDR scene (sky, terrain, entities, water, clouds) → first-person
 * hand → bloom + god rays → tone-map. Also owns chunk meshes and the day/night environment.
 */
import * as T from 'three';
import * as SH from './shaders';
import { U } from './shaders';
import { buildArrayTexture } from './atlas';
import { meshChunk, type MeshData, KIND } from '../mesher';
import { L, FLUID_FRAMES } from '../textures';
import { H, ckey, type World, type Chunk } from '../world';
import type { Box } from '../blocks';
import { hashI } from '../noise';

export type Settings = { radius: number; fov: number; shaders: boolean; shadows: number; clouds: boolean; bobbing: boolean; sensitivity: number; volume: number; music: number; gamma: number;
  /** Scroll wheel picks the hotbar slot (off for touch mice that scroll by accident). */
  wheel: boolean;
  /** Keep your items and experience when you die. */
  keepInventory: boolean;
  /** Weather, each on its own switch. */
  wxRain: boolean; wxThunder: boolean; wxSandstorm: boolean; wxHurricane: boolean; wxHail: boolean; wxBlizzard: boolean; wxFog: boolean; wxQuake: boolean; wxMeteors: boolean;
  wxTornado: boolean; wxVolcano: boolean; wxFlood: boolean; wxSinkhole: boolean; wxAvalanche: boolean; wxWildfire: boolean; wxHeatwave: boolean; wxAcid: boolean; wxLocusts: boolean; wxLightning: boolean; wxBloodMoon: boolean; wxEclipse: boolean; wxAurora: boolean;
};
export const DEFAULTS: Settings = { radius: 8, fov: 70, shaders: true, shadows: 2048, clouds: true, bobbing: true, sensitivity: 1, volume: 0.8, music: 0.5, gamma: 1, wheel: true, keepInventory: false, wxRain: true, wxThunder: true, wxSandstorm: true, wxHurricane: true, wxHail: true, wxBlizzard: true, wxFog: true, wxQuake: true, wxMeteors: true, wxTornado: true, wxVolcano: true, wxFlood: true, wxSinkhole: true, wxAvalanche: true, wxWildfire: true, wxHeatwave: true, wxAcid: true, wxLocusts: true, wxLightning: true, wxBloodMoon: true, wxEclipse: true, wxAurora: true };

const tmp = new T.Vector3(), tmp2 = new T.Vector3(), col = new T.Color();
const hex = (c: number): T.Color => new T.Color(c);
const PAL = {
  zenithDay: hex(0x4f8fff), horizonDay: hex(0xb4d2ff), zenithNight: hex(0x02040a), horizonNight: hex(0x070b18),
  zenithRain: hex(0x596673), horizonRain: hex(0x8492a0), sunset: hex(0xff7a2e), sunDay: new T.Color(1, 0.94, 0.84), sunLow: new T.Color(1, 0.5, 0.2),
  moon: new T.Color(0.42, 0.55, 0.95), ambDay: new T.Color(0.55, 0.7, 1.0), ambNight: new T.Color(0.11, 0.16, 0.34),
};

export function geometryFrom(d: MeshData): T.BufferGeometry {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(d.pos, 3));
  g.setAttribute('aTex', new T.BufferAttribute(d.tex, 3));
  g.setAttribute('aLight', new T.BufferAttribute(d.light, 4, true));
  g.setAttribute('aTint', new T.BufferAttribute(d.tint, 4, true));
  g.setIndex(new T.BufferAttribute(d.idx, 1));
  return g;
}

export class Renderer {
  three: T.WebGLRenderer;
  scene = new T.Scene(); handScene = new T.Scene();
  camera = new T.PerspectiveCamera(70, 1, 0.05, 1200); handCam = new T.PerspectiveCamera(70, 1, 0.02, 20);
  tex: T.DataArrayTexture;
  terrainMat: T.ShaderMaterial; transMat: T.ShaderMaterial; depthMat: T.ShaderMaterial;
  settings: Settings = { ...DEFAULTS };
  /** uFx: x underwater wobble, y vignette, z damage, w blackout. */
  fx = new T.Vector4(0, 0.55, 0, 0);
  time = 0; sunHeight = 1; dayLight = 1; rain = 0;
  private meshes = new Map<number, { solid?: T.Mesh; trans?: T.Mesh }>();
  private shadowCam = new T.OrthographicCamera(-56, 56, 56, -56, 1, 420);
  private shadowRT: T.WebGLRenderTarget;
  private rtMain!: T.WebGLRenderTarget; private rtBloom: T.WebGLRenderTarget[] = []; private rtRays!: T.WebGLRenderTarget; private rtTmp: T.WebGLRenderTarget[] = [];
  private fsScene = new T.Scene(); private fsCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); private fsMesh: T.Mesh;
  private passBright: T.ShaderMaterial; private passBlur: T.ShaderMaterial; private passRays: T.ShaderMaterial; private passFinal: T.ShaderMaterial;
  private sky: T.Mesh; private skyMat: T.ShaderMaterial; private sun: T.Mesh; private moon: T.Mesh; private eclipseDisc?: T.Mesh; private moonTex: T.CanvasTexture;
  private clouds = new T.Group(); private cloudMat: T.ShaderMaterial;
  private outline: T.LineSegments; private crack: T.Mesh; private crackKey = '';
  private rotM = new T.Matrix4(); private rotI = new T.Matrix4();
  private black = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);

  constructor(host: HTMLElement) {
    this.three = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.three.autoClear = false; this.three.setClearColor(0x000000, 1);
    host.append(this.three.domElement);
    this.black.needsUpdate = true;
    this.tex = buildArrayTexture(); U.uTex.value = this.tex;
    this.terrainMat = this.makeMaterial(false);
    this.transMat = this.makeMaterial(true);
    this.depthMat = new T.ShaderMaterial({ vertexShader: SH.DEPTH_VERT, fragmentShader: SH.DEPTH_FRAG, uniforms: { uTex: U.uTex, uTime: U.uTime, uRain: U.uRain }, side: T.DoubleSide });
    this.shadowRT = this.makeShadowTarget(2048);
    this.shadowCam.layers.set(1);
    this.camera.rotation.order = 'YXZ';

    // Sky dome, sun, moon
    this.skyMat = new T.ShaderMaterial({
      vertexShader: SH.SKY_VERT, fragmentShader: SH.SKY_FRAG, side: T.BackSide, depthWrite: false, depthTest: false,
      uniforms: { ...U, uStarRot: { value: new T.Matrix3() } },
    });
    this.sky = new T.Mesh(new T.BoxGeometry(2, 2, 2), this.skyMat); this.sky.frustumCulled = false; this.sky.renderOrder = -10; this.scene.add(this.sky);
    const body = (tex: T.Texture, size: number): T.Mesh => {
      const m = new T.Mesh(new T.PlaneGeometry(size, size), new T.MeshBasicMaterial({ map: tex, transparent: true, blending: T.AdditiveBlending, depthTest: true, depthWrite: false, fog: false, toneMapped: false }));
      m.renderOrder = -9; m.frustumCulled = false; this.scene.add(m); return m;
    };
    this.sun = body(this.sunTexture(), 270);
    this.moonTex = this.moonTexture(); this.moon = body(this.moonTex, 216);

    // Clouds
    this.cloudMat = new T.ShaderMaterial({
      vertexShader: SH.CLOUD_VERT, fragmentShader: SH.CLOUD_FRAG, transparent: true, side: T.DoubleSide,
      uniforms: { ...U, uCloudCol: { value: new T.Color(1, 1, 1) }, uCloudFar: { value: 380 } },
      blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor,
    });
    const cg = this.cloudGeometry();
    for (let i = 0; i < 4; i++) { const m = new T.Mesh(cg, this.cloudMat); m.frustumCulled = false; m.renderOrder = 5; this.clouds.add(m); }
    this.scene.add(this.clouds);

    // Block outline + mining cracks
    this.outline = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.42, depthWrite: false }));
    this.outline.frustumCulled = false; this.outline.visible = false; this.outline.renderOrder = 3; this.scene.add(this.outline);
    const crackMat = this.makeObjectMaterial(true); crackMat.polygonOffset = true; crackMat.polygonOffsetFactor = -2; crackMat.polygonOffsetUnits = -2; crackMat.depthWrite = false;
    this.crack = new T.Mesh(new T.BufferGeometry(), crackMat); this.crack.visible = false; this.crack.frustumCulled = false; this.crack.renderOrder = 2; this.scene.add(this.crack);

    // Post
    const fs = (frag: string, uniforms: Record<string, T.IUniform>): T.ShaderMaterial => new T.ShaderMaterial({ vertexShader: SH.FS_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    this.passBright = fs(SH.BRIGHT_FRAG, { uSrc: { value: null }, uTexel: { value: new T.Vector2() } });
    this.passBlur = fs(SH.BLUR_FRAG, { uSrc: { value: null }, uTexel: { value: new T.Vector2() }, uSpread: { value: 1 } });
    this.passRays = fs(SH.RAYS_FRAG, { uSrc: { value: null }, uSun: { value: new T.Vector2() }, uAmount: { value: 0 } });
    this.passFinal = fs(SH.FINAL_FRAG, {
      uSrc: { value: null }, uBloom: { value: null }, uRays: { value: null }, uRayCol: { value: new T.Color() }, uTint: { value: new T.Color(1, 1, 1) },
      uFx: { value: this.fx }, uTime: U.uTime, uExposure: { value: 1 }, uBloomAmt: { value: 0.42 }, uGamma: U.uGamma,
    });
    this.fsMesh = new T.Mesh(new T.PlaneGeometry(2, 2), this.passFinal); this.fsMesh.frustumCulled = false; this.fsScene.add(this.fsMesh);
    this.resize();
  }

  private makeMaterial(trans: boolean): T.ShaderMaterial {
    const m = new T.ShaderMaterial({
      vertexShader: SH.TERRAIN_VERT, fragmentShader: SH.TERRAIN_FRAG, defines: trans ? { TRANSLUCENT: 1 } : {},
      uniforms: { ...U, uLightOv: { value: new T.Vector3(-1, 0, 0) }, uOpacity: { value: 1 }, uFlash: { value: new T.Vector4(1, 1, 1, 0) }, uGlint: { value: 0 } },
      transparent: trans, depthWrite: !trans,
    });
    if (trans) { m.blending = T.CustomBlending; m.blendSrc = T.SrcAlphaFactor; m.blendDst = T.OneMinusSrcAlphaFactor; m.blendSrcAlpha = T.ZeroFactor; m.blendDstAlpha = T.OneMinusSrcAlphaFactor; }
    return m;
  }
  /** Terrain shader with a per-object light override (items, drops, falling blocks, overlays). */
  makeObjectMaterial(trans = false): T.ShaderMaterial {
    const m = this.makeMaterial(trans);
    m.uniforms.uLightOv.value.set(1, 0, 0);
    return m;
  }
  makeEntityMaterial(map: T.Texture): T.ShaderMaterial {
    return new T.ShaderMaterial({
      vertexShader: SH.ENTITY_VERT, fragmentShader: SH.ENTITY_FRAG,
      uniforms: { ...U, uMap: { value: map }, uEyes: { value: 0 }, uLightOv: { value: new T.Vector2(1, 0) }, uFlash: { value: new T.Vector4(1, 0, 0, 0) }, uNoFog: { value: 0 } },
    });
  }
  private makeShadowTarget(size: number): T.WebGLRenderTarget {
    const rt = new T.WebGLRenderTarget(size, size, { depthBuffer: true });
    const dt = new T.DepthTexture(size, size); dt.type = T.UnsignedIntType; dt.compareFunction = T.LessEqualCompare; dt.minFilter = dt.magFilter = T.LinearFilter;
    rt.depthTexture = dt;
    return rt;
  }
  private sunTexture(): T.Texture {
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d')!;
    g.fillStyle = '#ffd98a'; g.fillRect(8, 8, 16, 16); g.fillStyle = '#fff2c4'; g.fillRect(9, 9, 14, 14); g.fillStyle = '#ffffff'; g.fillRect(10, 10, 12, 12);
    const t = new T.CanvasTexture(c); t.magFilter = T.NearestFilter; t.minFilter = T.NearestFilter; t.colorSpace = T.SRGBColorSpace; return t;
  }
  private moonTexture(): T.CanvasTexture {
    // Eight phases in a 4×2 sheet, each 16×16 with hand-placed craters.
    const c = document.createElement('canvas'); c.width = 64; c.height = 32;
    const g = c.getContext('2d')!;
    for (let ph = 0; ph < 8; ph++) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (x < 4 || x > 11 || y < 4 || y > 11) continue;
      const lx = x - 4, ly = y - 4, crater = [[1, 1], [2, 1], [5, 2], [5, 3], [6, 3], [2, 5], [3, 6], [6, 6]].some(([a, b]) => a === lx && b === ly);
      // Phase 0 = full; the shadow sweeps across in whole pixel columns.
      const litCols = ph <= 4 ? 8 - ph * 2 : (ph - 4) * 2, lit = ph <= 4 ? lx < litCols : lx >= 8 - litCols;
      const edge = lx === 0 || ly === 0 || lx === 7 || ly === 7;
      g.fillStyle = lit ? (crater ? '#b8c2d6' : edge ? '#dfe6f2' : '#f4f7fc') : '#141a26';
      g.fillRect((ph % 4) * 16 + x, Math.floor(ph / 4) * 16 + y, 1, 1);
    }
    const t = new T.CanvasTexture(c); t.magFilter = T.NearestFilter; t.minFilter = T.NearestFilter; t.colorSpace = T.SRGBColorSpace; t.repeat.set(0.25, 0.5); return t;
  }
  private cloudGeometry(): T.BufferGeometry {
    const N = 64, CELL = 12, TH = 4, on = new Uint8Array(N * N);
    const hsh = (x: number, y: number, p: number): number => hashI(((x % p) + p) % p, ((y % p) + p) % p, p, 1337) / 4294967296;
    const noise = (x: number, y: number, p: number): number => {
      const gx = (x * p) / N, gy = (y * p) / N, x0 = Math.floor(gx), y0 = Math.floor(gy), tx = gx - x0, ty = gy - y0, s = (t: number): number => t * t * (3 - 2 * t);
      const a = hsh(x0, y0, p) + (hsh(x0 + 1, y0, p) - hsh(x0, y0, p)) * s(tx), b = hsh(x0, y0 + 1, p) + (hsh(x0 + 1, y0 + 1, p) - hsh(x0, y0 + 1, p)) * s(tx);
      return a + (b - a) * s(ty);
    };
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) on[z * N + x] = noise(x, z, 8) * 0.6 + noise(x, z, 16) * 0.3 + noise(x, z, 32) * 0.1 > 0.56 ? 1 : 0;
    const at = (x: number, z: number): number => on[((z + N) % N) * N + ((x + N) % N)];
    const pos: number[] = [], shade: number[] = [], idx: number[] = [];
    const quad = (p: number[][], s: number): void => { const b = pos.length / 3; for (const q of p) { pos.push(q[0], q[1], q[2]); shade.push(s); } idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
      if (!at(x, z)) continue;
      const x0 = x * CELL, x1 = x0 + CELL, z0 = z * CELL, z1 = z0 + CELL;
      quad([[x0, TH, z1], [x1, TH, z1], [x1, TH, z0], [x0, TH, z0]], 1);
      quad([[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]], 0.72);
      if (!at(x + 1, z)) quad([[x1, 0, z1], [x1, 0, z0], [x1, TH, z0], [x1, TH, z1]], 0.86);
      if (!at(x - 1, z)) quad([[x0, 0, z0], [x0, 0, z1], [x0, TH, z1], [x0, TH, z0]], 0.86);
      if (!at(x, z + 1)) quad([[x0, 0, z1], [x1, 0, z1], [x1, TH, z1], [x0, TH, z1]], 0.8);
      if (!at(x, z - 1)) quad([[x1, 0, z0], [x0, 0, z0], [x0, TH, z0], [x1, TH, z0]], 0.8);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('aShade', new T.Float32BufferAttribute(shade, 1)); g.setIndex(idx);
    return g;
  }

  // ── Settings / sizing ──────────────────────────────────────────────────────────────────────────
  apply(s: Settings): void {
    const shadowChanged = s.shadows !== this.settings.shadows, shaderChanged = s.shaders !== this.settings.shaders;
    this.settings = { ...s };
    if (shadowChanged && s.shadows > 0) { this.shadowRT.depthTexture?.dispose(); this.shadowRT.dispose(); this.shadowRT = this.makeShadowTarget(s.shadows); }
    if (shaderChanged) this.resize();
    this.clouds.visible = s.clouds;
    U.uGamma.value = s.gamma;
  }
  resize(): void {
    const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio, 2);
    this.three.setPixelRatio(dpr); this.three.setSize(w, h);
    this.camera.aspect = this.handCam.aspect = w / h; this.camera.updateProjectionMatrix(); this.handCam.updateProjectionMatrix();
    const pw = Math.floor(w * dpr), ph = Math.floor(h * dpr);
    for (const rt of [this.rtMain, this.rtRays, ...this.rtBloom, ...this.rtTmp]) rt?.dispose();
    const opt = { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false };
    this.rtMain = new T.WebGLRenderTarget(pw, ph, { ...opt, depthBuffer: true, samples: this.settings.shaders ? 4 : 0 });
    this.rtBloom = []; this.rtTmp = [];
    for (let i = 0, bw = pw >> 1, bh = ph >> 1; i < 4; i++, bw >>= 1, bh >>= 1) { this.rtBloom.push(new T.WebGLRenderTarget(Math.max(2, bw), Math.max(2, bh), opt)); this.rtTmp.push(new T.WebGLRenderTarget(Math.max(2, bw), Math.max(2, bh), opt)); }
    this.rtRays = new T.WebGLRenderTarget(Math.max(2, pw >> 1), Math.max(2, ph >> 1), opt);
  }

  // ── Chunk meshes ───────────────────────────────────────────────────────────────────────────────
  private setMesh(c: Chunk, which: 'solid' | 'trans', d: MeshData | null): void {
    const k = ckey(c.cx, c.cz);
    let slot = this.meshes.get(k);
    if (!slot) this.meshes.set(k, (slot = {}));
    const old = slot[which];
    if (old) { this.scene.remove(old); old.geometry.dispose(); slot[which] = undefined; }
    if (!d) return;
    const g = geometryFrom(d);
    let y0 = H, y1 = 0;
    for (let i = 1; i < d.pos.length; i += 3) { const y = d.pos[i]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    g.boundingBox = new T.Box3(new T.Vector3(0, y0, 0), new T.Vector3(16, y1, 16));
    g.boundingSphere = new T.Sphere(new T.Vector3(8, (y0 + y1) / 2, 8), Math.hypot(11.4, (y1 - y0) / 2) + 0.5);
    const m = new T.Mesh(g, which === 'solid' ? this.terrainMat : this.transMat);
    m.position.set(c.cx * 16, 0, c.cz * 16); m.updateMatrix(); m.matrixAutoUpdate = false; m.updateMatrixWorld(true);
    if (which === 'solid') m.layers.enable(1); else m.renderOrder = 4;
    this.scene.add(m); slot[which] = m;
  }
  dropChunk(c: Chunk): void {
    const k = ckey(c.cx, c.cz), slot = this.meshes.get(k);
    if (!slot) return;
    for (const m of [slot.solid, slot.trans]) if (m) { this.scene.remove(m); m.geometry.dispose(); }
    this.meshes.delete(k);
  }
  clearChunks(): void { for (const slot of this.meshes.values()) for (const m of [slot.solid, slot.trans]) if (m) { this.scene.remove(m); m.geometry.dispose(); } this.meshes.clear(); }
  /** Re-mesh dirty chunks, nearest first, within a time budget. Returns how many are still waiting. */
  meshChunks(world: World, px: number, pz: number, budgetMs: number): number {
    const pcx = Math.floor(px) >> 4, pcz = Math.floor(pz) >> 4, R = this.settings.radius, t0 = performance.now();
    const todo: Chunk[] = [];
    for (const c of world.chunks.values()) {
      const d = Math.max(Math.abs(c.cx - pcx), Math.abs(c.cz - pcz));
      if (d > R) { if (c.meshed) { this.dropChunk(c); c.meshed = false; c.dirty = true; } continue; }
      if (c.lit && c.dirty && world.neighbours(c.cx, c.cz, true)) todo.push(c);
    }
    const prio = (c: Chunk): number => (c.urgent ? -1000 : 0) + Math.hypot(c.cx - pcx, c.cz - pcz) + (c.meshed ? 4 : 0);
    todo.sort((a, b) => prio(a) - prio(b));
    let done = 0;
    for (const c of todo) {
      if (done > 0 && !c.urgent && performance.now() - t0 > budgetMs) break;
      const r = meshChunk(world, c);
      this.setMesh(c, 'solid', r.solid); this.setMesh(c, 'trans', r.trans);
      c.dirty = false; c.urgent = false; c.meshed = true; done++;
    }
    return todo.length - done;
  }
  get chunkCount(): number { return this.meshes.size; }

  // ── Target outline + cracks ────────────────────────────────────────────────────────────────────
  setTarget(x: number, y: number, z: number, boxes: Box[] | null, stage: number): void {
    if (!boxes) { this.outline.visible = false; this.crack.visible = false; this.crackKey = ''; return; }
    const key = `${x},${y},${z},${stage},${boxes.length},${boxes[0].join()}`;
    if (key === this.crackKey) return;
    this.crackKey = key;
    const e = 0.002, lines: number[] = [];
    for (const b of boxes) {
      const [x0, y0, z0, x1, y1, z1] = [b[0] / 16 - e, b[1] / 16 - e, b[2] / 16 - e, b[3] / 16 + e, b[4] / 16 + e, b[5] / 16 + e];
      const c = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
      for (const [a, d] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) lines.push(...c[a], ...c[d]);
    }
    this.outline.geometry.dispose();
    this.outline.geometry = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(lines, 3));
    this.outline.position.set(x, y, z); this.outline.visible = true;
    this.crack.visible = stage >= 0;
    if (stage >= 0) {
      const layer = L(`destroy_${Math.min(9, stage)}`), pos: number[] = [], tex: number[] = [], light: number[] = [], tint: number[] = [], idx: number[] = [];
      for (const b of boxes) {
        const lo = [b[0] / 16, b[1] / 16, b[2] / 16], hi = [b[3] / 16, b[4] / 16, b[5] / 16];
        const F = [[[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]];
        F.forEach((cs, f) => {
          const base = pos.length / 3;
          for (const p of cs) {
            const px = p[0] ? hi[0] : lo[0], py = p[1] ? hi[1] : lo[1], pz = p[2] ? hi[2] : lo[2];
            pos.push(px, py, pz);
            tex.push(f === 0 ? 1 - pz : f === 1 ? pz : f === 5 ? 1 - px : px, f === 2 || f === 3 ? pz : 1 - py, layer);
            light.push(255, 0, 255, f); tint.push(255, 255, 255, KIND.plain);
          }
          idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        });
      }
      this.crack.geometry.dispose();
      this.crack.geometry = geometryFrom({ pos: new Float32Array(pos), tex: new Float32Array(tex), light: new Uint8Array(light), tint: new Uint8Array(tint), idx: new Uint32Array(idx) });
      this.crack.position.set(x, y, z);
    }
  }

  // ── Environment ────────────────────────────────────────────────────────────────────────────────
  /** `t` in [0,1): 0 sunrise, 0.25 noon, 0.5 sunset, 0.75 midnight. */
  /** Sky events, applied after setEnvironment: a solar eclipse (the moon over the sun, day turned to dusk) or a blood moon. */
  skyEvent(kind: 'eclipse' | 'bloodmoon', k: number): void {
    const cp = this.camera.position, sd = U.uSunDir.value, mm = this.moon.material as T.MeshBasicMaterial;
    if (kind === 'eclipse') {
      if (sd.y < 0) return;
      // The moon's dark disc over the sun, leaving a ring of light round it.
      (this.sun.material as T.MeshBasicMaterial).color.multiplyScalar(1 - 0.4 * k); this.sun.scale.setScalar(1 + k * 0.25);
      if (!this.eclipseDisc) { this.eclipseDisc = new T.Mesh(new T.PlaneGeometry(112, 112), new T.MeshBasicMaterial({ color: 0x020203, transparent: true, depthTest: true, depthWrite: false, fog: false, toneMapped: false })); this.eclipseDisc.renderOrder = -8; this.eclipseDisc.frustumCulled = false; this.scene.add(this.eclipseDisc); }
      const d = this.eclipseDisc; d.visible = this.sun.visible && k > 0.05; d.position.copy(cp).addScaledVector(sd, 880); d.lookAt(cp); d.scale.setScalar(Math.min(1, k * 1.3)); d.quaternion.copy(this.sun.quaternion);
      this.moon.visible = false;
      const night = new T.Color(0.004, 0.006, 0.018);
      U.uZenith.value.lerp(night, k); U.uHorizon.value.lerp(night.setRGB(0.05, 0.035, 0.05), k * 0.95);
      U.uSunCol.value.multiplyScalar(1 - 0.92 * k); U.uAmbient.value.multiplyScalar(1 - 0.8 * k);
      (this.cloudMat.uniforms.uCloudCol.value as T.Color).multiplyScalar(1 - 0.88 * k); U.uStars.value = Math.max(U.uStars.value, 0.75 * k); U.uSunset.value *= 1 - k;
      this.dayLight *= 1 - 0.85 * k;
    } else {
      this.moon.scale.setScalar(1 + 0.5 * k); mm.color.lerp(new T.Color(2.2, 0.28, 0.16), k);
      if (sd.y < 0) U.uSunCol.value.lerp(new T.Color(0.35, 0.05, 0.03), k * 0.8);
      U.uAmbient.value.lerp(new T.Color(0.28, 0.08, 0.08), k * 0.5);
    }
  }
  setEnvironment(t: number, day: number, rain: number, under: number, underCol: T.Color | null, held: number, dt: number, dimension='overworld', biome=''): void {
    this.time += dt; this.rain = rain;
    U.uTime.value = this.time; U.uFrame.value = Math.floor(this.time * 5) % FLUID_FRAMES; U.uRain.value = rain;
    const a = t * Math.PI * 2, tilt = 0.42, s = Math.sin(a);
    const sunDir = U.uSunDir.value.set(Math.cos(a), s * Math.cos(tilt), s * Math.sin(tilt)).normalize();
    this.sunHeight = sunDir.y;
    const dayF = T.MathUtils.smoothstep(sunDir.y, -0.14, 0.22), low = 1 - T.MathUtils.smoothstep(Math.abs(sunDir.y), 0.0, 0.32);
    const sunI = T.MathUtils.smoothstep(sunDir.y, -0.04, 0.14), moonI = T.MathUtils.smoothstep(-sunDir.y, 0.04, 0.2);
    const phase = day % 8, moonBright = 0.35 + 0.65 * (Math.abs(4 - phase) / 4);
    this.dayLight = dayF;
    const dry = 1 - rain;
    U.uZenith.value.copy(PAL.zenithNight).lerp(PAL.zenithDay, dayF).lerp(PAL.zenithRain.clone().multiplyScalar(0.12 + dayF * 0.88), rain * 0.92);
    U.uHorizon.value.copy(PAL.horizonNight).lerp(PAL.horizonDay, dayF).lerp(PAL.horizonRain.clone().multiplyScalar(0.12 + dayF * 0.88), rain * 0.92);
    U.uSunset.value = low * T.MathUtils.smoothstep(sunDir.y, -0.22, 0.02) * dry;
    U.uHorizon.value.lerp(col.copy(PAL.sunset).multiplyScalar(0.75), U.uSunset.value * 0.35);
    if (sunDir.y > -0.04) {
      U.uLightDir.value.copy(sunDir);
      U.uSunCol.value.copy(PAL.sunDay).lerp(PAL.sunLow, low * 0.9).multiplyScalar(2.5 * sunI * (1 - rain * 0.82));
    } else {
      U.uLightDir.value.copy(sunDir).negate();
      U.uSunCol.value.copy(PAL.moon).multiplyScalar(0.34 * moonI * moonBright * (1 - rain * 0.8));
    }
    U.uAmbient.value.copy(PAL.ambNight).multiplyScalar(0.62).lerp(col.copy(PAL.ambDay).multiplyScalar(0.92), dayF).multiplyScalar(1 - rain * 0.42);
    if (rain > 0) U.uAmbient.value.lerp(col.setRGB(0.5, 0.52, 0.56).multiplyScalar(U.uAmbient.value.g), rain * 0.7);
    U.uStars.value = T.MathUtils.smoothstep(-sunDir.y, -0.05, 0.2) * dry;
    const far = this.settings.radius * 16 - 6;
    U.uFog.value.set(far * 0.8, far, 0.0007 + rain * 0.006 + low * dayF * 0.0006, 0);
    U.uUnder.value = under; if (underCol) U.uUnderCol.value.copy(underCol);
    U.uHeld.value += (held - U.uHeld.value) * Math.min(1, dt * 12);
    U.uFlicker.value = 0.965 + Math.sin(this.time * 11) * 0.02 + Math.sin(this.time * 23.7) * 0.015;
    // Sky bodies
    const cp = this.camera.position;
    // Beyond terrain/clouds, preserving their original angular size. Depth
    // testing lets opaque terrain and cutout foliage occlude both sky bodies.
    this.sun.position.copy(cp).addScaledVector(sunDir, 900); this.sun.lookAt(cp);
    (this.sun.material as T.MeshBasicMaterial).color.setRGB(1, 0.95, 0.8).multiplyScalar(4.2 * dry * dry);
    this.moon.position.copy(cp).addScaledVector(sunDir, -900); this.moon.lookAt(cp); this.moon.scale.setScalar(1); this.sun.scale.setScalar(1); if (this.eclipseDisc) this.eclipseDisc.visible = false;
    this.moonTex.offset.set((phase % 4) * 0.25, phase < 4 ? 0.5 : 0);
    (this.moon.material as T.MeshBasicMaterial).color.setRGB(0.9, 0.95, 1.1).multiplyScalar(1.6 * dry * dry * (1 - dayF * 0.75));
    this.sun.visible = this.moon.visible = under < 1.5;
    const m = new T.Matrix4().makeRotationZ(a).premultiply(new T.Matrix4().makeRotationX(tilt));
    (this.skyMat.uniforms.uStarRot.value as T.Matrix3).setFromMatrix4(m).transpose();
    // Clouds drift west, re-centred on a repeating 768-block sheet.
    const SPAN = 768, drift = this.time * 0.6, bx = Math.floor((cp.x + drift) / SPAN - 0.5), bz = Math.floor(cp.z / SPAN - 0.5);
    this.clouds.children.forEach((c, i) => c.position.set((bx + (i & 1)) * SPAN - drift, 150, (bz + (i >> 1)) * SPAN));
    const cc = this.cloudMat.uniforms.uCloudCol.value as T.Color;
    cc.setRGB(0.035, 0.045, 0.08).lerp(col.setRGB(1.25, 1.25, 1.28), dayF).lerp(col.setRGB(1.1, 0.6, 0.4), U.uSunset.value * 0.55).multiplyScalar(1 - rain * 0.6);
    this.clouds.visible = this.settings.clouds && under < 1.5;
    if(dimension!=='overworld'){
      this.dayLight=.5;this.sun.visible=this.moon.visible=this.clouds.visible=false;
      U.uSunCol.value.setRGB(0,0,0);U.uSunset.value=0;U.uStars.value=dimension==='end'?.6:0;
      const fog=dimension==='end'?0x161021:biome==='Soul Sand Valley'?0x234c50:biome==='Warped Forest'?0x174947:biome==='Basalt Deltas'?0x47403f:biome==='Crimson Forest'?0x4c131c:0x4c1915;
      U.uZenith.value.setHex(fog);U.uHorizon.value.setHex(fog);
      U.uAmbient.value.setRGB(dimension==='end'?.32:.38,dimension==='end'?.28:.3,dimension==='end'?.42:.26);
      U.uFog.value.set(far*.65,far,dimension==='nether'?.013:.002,0);
    }
  }

  // ── Frame ──────────────────────────────────────────────────────────────────────────────────────
  private pass(mat: T.ShaderMaterial, target: T.WebGLRenderTarget | null): void {
    this.fsMesh.material = mat; this.three.setRenderTarget(target); this.three.render(this.fsScene, this.fsCam);
  }
  render(): void {
    const r = this.three, s = this.settings, cam = this.camera;
    cam.updateMatrixWorld();
    U.uCamPos.value.copy(cam.position);
    this.sky.position.copy(cam.position);
    const shadows = s.shaders && s.shadows > 0 && U.uSunCol.value.g > 0.004;
    if (shadows) {
      // Snap all light-space axes: sub-texel camera motion must not change
      // either the raster grid or its depth comparisons (including view bob).
      const sc = this.shadowCam, dir = U.uLightDir.value, size = 56, texel = (size * 2) / s.shadows;
      sc.position.copy(dir).multiplyScalar(200); sc.up.set(0, 1, 0); if (Math.abs(dir.y) > 0.99) sc.up.set(0, 0, 1);
      sc.lookAt(0, 0, 0); sc.updateMatrixWorld();
      const rot = this.rotM.extractRotation(sc.matrixWorld), inv = this.rotI.copy(rot).transpose();
      const ls = tmp2.copy(cam.position).applyMatrix4(inv);
      ls.x = Math.round(ls.x / texel) * texel; ls.y = Math.round(ls.y / texel) * texel;
      ls.z = Math.round(ls.z / texel) * texel;
      sc.position.copy(ls.applyMatrix4(rot)).addScaledVector(dir, 200);
      sc.updateMatrixWorld(); sc.matrixWorldInverse.copy(sc.matrixWorld).invert();
      U.uShadowMat.value.multiplyMatrices(sc.projectionMatrix, sc.matrixWorldInverse);
      this.scene.overrideMaterial = this.depthMat;
      r.setRenderTarget(this.shadowRT); r.clear();
      r.render(this.scene, sc);
      this.scene.overrideMaterial = null;
      U.uShadowMap.value = this.shadowRT.depthTexture; U.uShadowTexel.value = 1 / s.shadows; U.uShadowOn.value = 1;
    } else U.uShadowOn.value = 0;

    r.setRenderTarget(this.rtMain); r.clear();
    r.render(this.scene, cam);
    r.clearDepth();
    this.handCam.position.copy(cam.position); this.handCam.quaternion.copy(cam.quaternion); this.handCam.updateMatrixWorld();
    r.render(this.handScene, this.handCam);

    const fin = this.passFinal.uniforms;
    if (s.shaders) {
      const b = this.rtBloom, tm = this.rtTmp;
      this.passBright.uniforms.uSrc.value = this.rtMain.texture; (this.passBright.uniforms.uTexel.value as T.Vector2).set(0.5 / b[0].width, 0.5 / b[0].height);
      this.pass(this.passBright, b[0]);
      for (let i = 1; i < b.length; i++) { this.passBlur.uniforms.uSrc.value = b[i - 1].texture; (this.passBlur.uniforms.uTexel.value as T.Vector2).set(1 / b[i - 1].width, 1 / b[i - 1].height); this.passBlur.uniforms.uSpread.value = 1; this.pass(this.passBlur, b[i]); }
      // Upsample back, accumulating each level into the next larger temp target.
      let src = b[b.length - 1].texture;
      for (let i = b.length - 2; i >= 0; i--) {
        this.passBlur.uniforms.uSrc.value = src; (this.passBlur.uniforms.uTexel.value as T.Vector2).set(1 / b[i + 1].width, 1 / b[i + 1].height); this.passBlur.uniforms.uSpread.value = 1.5;
        this.pass(this.passBlur, tm[i]);
        r.setRenderTarget(tm[i]);
        this.passBlur.uniforms.uSrc.value = b[i].texture; this.passBlur.uniforms.uSpread.value = 0.5; this.passBlur.blending = T.AdditiveBlending; this.passBlur.transparent = true;
        this.fsMesh.material = this.passBlur; r.render(this.fsScene, this.fsCam);
        this.passBlur.blending = T.NormalBlending; this.passBlur.transparent = false;
        src = tm[i].texture;
      }
      fin.uBloom.value = src;
      // God rays from the sun/moon's screen position.
      const p = tmp.copy(cam.position).addScaledVector(U.uLightDir.value, 100).project(cam), facing = tmp2.set(0, 0, -1).applyQuaternion(cam.quaternion).dot(U.uLightDir.value);
      const amount = Math.max(0, facing) ** 1.5 * (1 - this.rain) * (U.uUnder.value > 0.5 ? 0 : 1);
      if (amount > 0.01) {
        (this.passRays.uniforms.uSun.value as T.Vector2).set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5); this.passRays.uniforms.uAmount.value = amount; this.passRays.uniforms.uSrc.value = this.rtMain.texture;
        this.pass(this.passRays, this.rtRays);
        fin.uRays.value = this.rtRays.texture;
        (fin.uRayCol.value as T.Color).copy(U.uSunCol.value).multiplyScalar(this.sunHeight > -0.04 ? 0.085 : 0.5);
      } else { fin.uRays.value = this.black; }
    } else { fin.uBloom.value = this.black; fin.uRays.value = this.black; }
    fin.uSrc.value = this.rtMain.texture;
    this.pass(this.passFinal, null);
  }
}
