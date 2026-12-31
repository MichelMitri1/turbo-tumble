/**
 * Picture pipeline: the world is drawn in linear light with 4× MSAA, ambient occlusion comes from the depth
 * buffer (half resolution), the hands and weapon go on top, then bloom, AgX tone mapping and a light grade.
 * Quality presets change resolution, shadow size, occlusion and bloom — never the content of the scene.
 */
import * as THREE from 'three';

export type Quality = 'low' | 'medium' | 'high';
export interface Preset {
  scale: number;
  msaa: number;
  ao: boolean;
  bloom: boolean;
  shadow: number;
  key: boolean;
  lod: number;
  beams: boolean;
}
export const PRESETS: Record<Quality, Preset> = {
  low: { scale: 0.75, msaa: 0, ao: false, bloom: false, shadow: 1024, key: false, lod: 0.55, beams: false },
  medium: { scale: 1, msaa: 4, ao: true, bloom: true, shadow: 2048, key: true, lod: 1, beams: true },
  high: { scale: 1.5, msaa: 4, ao: true, bloom: true, shadow: 4096, key: true, lod: 1.6, beams: true },
};

const VERT = /* glsl */ `out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const AO = /* glsl */ `
precision highp float; out vec4 o; uniform highp sampler2D tDepth; uniform vec2 uPx; uniform mat4 uInv; uniform float uNear, uFar, uScale; uniform float uSeed;
// (Whole pixels only: a half-size pixel sits on the corner of four depth values, and rounding would pick between them.)
vec3 at(vec2 uv){ ivec2 z = textureSize(tDepth, 0), i = clamp(ivec2(uv*vec2(z)), ivec2(0), z-1); vec4 p = uInv * vec4((vec2(i)+.5)/vec2(z)*2.-1., texelFetch(tDepth, i, 0).r*2.-1., 1.); return p.xyz/p.w; }
void main(){
  vec2 vUv = (floor(gl_FragCoord.xy)*2.+.5)/vec2(textureSize(tDepth, 0)); float d0 = texelFetch(tDepth, ivec2(gl_FragCoord.xy)*2, 0).r; if (d0 >= .99999) { o = vec4(1.); return; }
  vec3 p = at(vUv);
  // Face normal from the nearer neighbour on each side, so edges stay crisp.
  vec3 r = at(vUv+vec2(uPx.x,0.))-p, l = p-at(vUv-vec2(uPx.x,0.)), u = at(vUv+vec2(0.,uPx.y))-p, d = p-at(vUv-vec2(0.,uPx.y));
  vec3 n = normalize(cross(abs(r.z)<abs(l.z)?r:l, abs(u.z)<abs(d.z)?u:d)); vec3 v = normalize(-p);
  // An ordered 4x4 pattern: the 4x4 blur that follows sees every direction exactly once, so nothing is left over as bands.
  const int B[16] = int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5); ivec2 c4 = ivec2(gl_FragCoord.xy)&3; float noise = (float(B[c4.x+4*c4.y])+.5)/16., n2 = (float(B[c4.y+4*(3-c4.x)])+.5)/16.;
  const float R = .55; float rad = min(R*uScale/-p.z, .22); float few = smoothstep(4., 12., rad/uPx.y); if (few <= 0.) { o = vec4(1., -p.z, 0., 1.); return; }
  float vis = 0.;
  for (int s=0; s<2; s++){
    float a = (float(s)+noise)*1.5707963; vec2 dir = vec2(cos(a), sin(a)); vec3 sd = vec3(dir, 0.); vec3 ax = normalize(cross(sd, v)); vec3 pn = n-ax*dot(n,ax); float pl = length(pn); vec3 T = cross(v, ax);
    float g = atan(dot(pn,T), dot(pn,v)); float h1 = -1., h2 = -1.;
    for (int i=1; i<=5; i++){ float t = (float(i)-.5+n2*.5)/5.; t *= t; vec2 o2 = dir*max(rad*t, uPx.y*(.6+float(i)))*vec2(uPx.x/uPx.y,1.);
      vec3 q = at(vUv+o2)-p; float ql = max(length(q),1e-4); h1 = max(h1, mix(-1., dot(q,v)/ql, smoothstep(R, R*.45, ql))); q = at(vUv-o2)-p; ql = max(length(q),1e-4); h2 = max(h2, mix(-1., dot(q,v)/ql, smoothstep(R, R*.45, ql))); }
    float a1 = g+min(acos(clamp(h1,-1.,1.))-g, 1.5707963), a2 = g+max(-acos(clamp(h2,-1.,1.))-g, -1.5707963);
    vis += pl*.25*(-cos(2.*a1-g)+cos(g)+2.*a1*sin(g)-cos(2.*a2-g)+cos(g)+2.*a2*sin(g));
  }
  o = vec4(mix(1., clamp(vis*.5,0.,1.), few), -p.z, 0., 1.);
}`;
const BLUR = /* glsl */ `precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D t; uniform vec2 uPx;
void main(){ vec2 c = texture(t, vUv).rg; float s = 0., w = 0.; for (int x=-2;x<=1;x++) for (int y=-2;y<=1;y++){ vec2 q = texture(t, vUv+(vec2(x,y)+.5)*uPx).rg; float k = exp(-abs(q.g-c.g)*7./max(.6,c.g*.25)); s += q.r*k; w += k; } o = vec4(s/max(w,1e-3), c.g, 0., 1.); }`;
const JOIN = /* glsl */ `precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tScene, tAO; uniform float uAO;
void main(){ vec3 c = texture(tScene, vUv).rgb; float a = mix(1., texture(tAO, vUv).r, uAO); vec3 x = min(c, vec3(1.)); /* light bounces back out of bright corners */ vec3 m = max(vec3(a), ((a*(2.0404*x-.3324)+(-4.7951*x+.6417))*a+(2.7552*x+.6903))*a); o = vec4(max(c, 0.)*m, 1.); }`;
const DOWN = /* glsl */ `precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D t; uniform vec2 uPx; uniform float uT;
void main(){ vec3 s = texture(t,vUv).rgb*4.; for (int i=0;i<4;i++){ vec2 d = vec2(i<2?-1.:1., (i&1)==0?-1.:1.); s += texture(t,vUv+d*uPx).rgb; } s /= 8.; s = min(s, vec3(24.)); float l = max(s.r,max(s.g,s.b)); if (uT > 0.) s *= smoothstep(uT, uT*3., l); o = vec4(s,1.); }`;
const UP = /* glsl */ `precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D t, u; uniform vec2 uPx;
void main(){ vec3 s = vec3(0.); for (int x=-1;x<=1;x++) for (int y=-1;y<=1;y++) s += texture(t,vUv+vec2(x,y)*uPx).rgb*(x==0?2.:1.)*(y==0?2.:1.); o = vec4(s/16.*.85+texture(u,vUv).rgb, 1.); }`;
const FINAL = /* glsl */ `precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D t, tB; uniform float uExp, uBloom, uHurt, uSat, uT, uFade; uniform vec2 uRes;
vec3 agx(vec3 v){ const mat3 A = mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104); v = A*v; v = clamp(log2(max(v,1e-10)),-12.47393,4.026069); v = (v+12.47393)/16.5; vec3 x2 = v*v, x4 = x2*x2; return 15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232; }
vec3 eotf(vec3 v){ const mat3 I = mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); return I*v; }
void main(){ vec2 q = vUv-.5; vec3 c = texture(t,vUv).rgb; c += texture(tB,vUv).rgb*uBloom; c *= uExp; c = agx(c);
  // Grade: a little contrast, warm lights over cool-green shade.
  float l = dot(c, vec3(.2126,.7152,.0722)); vec3 off = mix(vec3(-.006,.004,.004), vec3(.012,.003,-.012), smoothstep(.2,.8,l)); c = pow(max(c+off,0.), vec3(1.16)); l = dot(c, vec3(.2126,.7152,.0722)); c = l+(c-l)*uSat; c = eotf(c);
  c *= 1.-dot(q,q)*.42; c = mix(c, vec3(l*.55,l*.12,l*.1), uHurt*smoothstep(.18,.72,length(q*vec2(1.,.8)))); c *= uFade;
  float n = fract(sin(dot(gl_FragCoord.xy+uT, vec2(12.9898,78.233)))*43758.5453); o = vec4(c+(n-.5)/200., 1.); }`;

const mat = (f: string, u: Record<string, unknown>): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: f, uniforms: Object.fromEntries(Object.entries(u).map(([k, v]) => [k, { value: v }])), depthTest: false, depthWrite: false, toneMapped: false });

export class Gfx {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(72, 1, 0.04, 260);
  preset: Preset = PRESETS.medium;
  exposure = 1;
  hurt = 0;
  fade = 1;
  /** Milliseconds the graphics card spent on recent frames, when the browser lets us measure it. */
  gpuMs = 0;
  private world!: THREE.WebGLRenderTarget;
  private stage!: THREE.WebGLRenderTarget;
  private aoA!: THREE.WebGLRenderTarget;
  private aoB!: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private ups: THREE.WebGLRenderTarget[] = [];
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly flat = new THREE.Scene();
  private readonly ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mAO = mat(AO, { tDepth: null, uPx: new THREE.Vector2(), uInv: new THREE.Matrix4(), uNear: 0.04, uFar: 260, uScale: 1, uSeed: 0 });
  private readonly mBlur = mat(BLUR, { t: null, uPx: new THREE.Vector2() });
  private readonly mJoin = mat(JOIN, { tScene: null, tAO: null, uAO: 1 });
  private readonly mDown = mat(DOWN, { t: null, uPx: new THREE.Vector2(), uT: 0 });
  private readonly mUp = mat(UP, { t: null, u: null, uPx: new THREE.Vector2() });
  private readonly mFinal = mat(FINAL, { t: null, tB: null, uExp: 1, uBloom: 0, uHurt: 0, uSat: 1.12, uT: 0, uFade: 1, uRes: new THREE.Vector2() });
  private readonly white: THREE.DataTexture;
  private frame = 0;
  private timer: { ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }; gl: WebGL2RenderingContext; open: WebGLQuery[]; free: WebGLQuery[] } | null = null;
  w = 1;
  h = 1;

  constructor(host: HTMLElement) {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false }));
    r.toneMapping = THREE.NoToneMapping;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.info.autoReset = false;
    host.appendChild(r.domElement);
    this.quad.frustumCulled = false;
    this.flat.add(this.quad);
    this.white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    this.white.needsUpdate = true;
    const gl = r.getContext() as WebGL2RenderingContext;
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
    if (ext) this.timer = { ext, gl, open: [], free: [] };
  }

  setQuality(q: Quality): void {
    this.preset = PRESETS[q];
    this.resize(true);
  }
  resize(force = false): void {
    const cw = window.innerWidth, ch = window.innerHeight, k = Math.min(this.preset.scale, Math.max(1, window.devicePixelRatio) * this.preset.scale);
    const w = Math.max(320, Math.round(cw * k)), h = Math.max(180, Math.round(ch * k));
    if (!force && w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    const s = this.renderer.domElement.style;
    s.width = `${cw}px`;
    s.height = `${ch}px`;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    for (const t of [this.world, this.stage, this.aoA, this.aoB, ...this.mips, ...this.ups]) t?.dispose();
    const half = { type: THREE.HalfFloatType, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false } as const;
    const samples = this.preset.msaa;
    this.world = new THREE.WebGLRenderTarget(w, h, { ...half, samples, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
    this.stage = new THREE.WebGLRenderTarget(w, h, { ...half, samples, depthBuffer: true });
    const rg = { ...half, format: THREE.RGFormat, depthBuffer: false } as const;
    this.aoA = new THREE.WebGLRenderTarget(w >> 1, h >> 1, rg);
    this.aoB = new THREE.WebGLRenderTarget(w >> 1, h >> 1, rg);
    this.mips = [];
    this.ups = [];
    if (this.preset.bloom)
      for (let i = 1; i <= 5; i++) {
        this.mips.push(new THREE.WebGLRenderTarget(Math.max(2, w >> i), Math.max(2, h >> i), { ...half, depthBuffer: false }));
        if (i < 5) this.ups.push(new THREE.WebGLRenderTarget(Math.max(2, w >> i), Math.max(2, h >> i), { ...half, depthBuffer: false }));
      }
  }
  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null, set: Record<string, unknown>): void {
    for (const k in set) m.uniforms[k]!.value = set[k];
    this.quad.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.flat, this.ortho);
  }

  /** Draw a frame: the world, then (optionally) a second scene with its own camera on top — hands and weapon. */
  render(scene: THREE.Scene, over?: { scene: THREE.Scene; camera: THREE.Camera } | null, air?: THREE.Scene): void {
    const r = this.renderer, p = this.preset;
    this.frame++;
    r.info.reset();
    const q = this.begin();
    r.autoClear = true;
    r.setRenderTarget(this.world);
    r.render(scene, this.camera);
    let ao: THREE.Texture = this.white;
    if (p.ao) {
      const c = this.camera, px = (this.mAO.uniforms.uPx!.value as THREE.Vector2).set(2 / this.w, 2 / this.h);
      this.pass(this.mAO, this.aoA, { tDepth: this.world.depthTexture, uInv: c.projectionMatrixInverse, uScale: 0.5 / Math.tan((c.fov * Math.PI) / 360), uSeed: 0 });
      (this.mBlur.uniforms.uPx!.value as THREE.Vector2).copy(px);
      this.pass(this.mBlur, this.aoB, { t: this.aoA.texture });
      ao = this.aoB.texture;
    }
    this.pass(this.mJoin, this.stage, { tScene: this.world.texture, tAO: ao, uAO: p.ao ? 1 : 0 });
    if (air?.children[0]?.visible) {
      const u = ((air.children[0] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms;
      u.tDepth!.value = this.world.depthTexture;
      u.uInv!.value = this.camera.projectionMatrixInverse;
      (u.uPx!.value as THREE.Vector2).set(1 / this.w, 1 / this.h);
      r.autoClear = false;
      r.render(air, this.camera);
      r.autoClear = true;
    }
    if (over) {
      r.autoClear = false;
      r.clearDepth();
      r.render(over.scene, over.camera);
      r.autoClear = true;
    }
    if (p.bloom) {
      let src = this.stage;
      const size = this.mDown.uniforms.uPx!.value as THREE.Vector2;
      this.mips.forEach((m, i) => {
        size.set(1 / src.width, 1 / src.height);
        this.pass(this.mDown, m, { t: src.texture, uT: i === 0 ? 1.6 : 0 });
        src = m;
      });
      for (let i = this.ups.length - 1; i >= 0; i--) {
        (this.mUp.uniforms.uPx!.value as THREE.Vector2).set(1 / src.width, 1 / src.height);
        this.pass(this.mUp, this.ups[i]!, { t: src.texture, u: this.mips[i]!.texture });
        src = this.ups[i]!;
      }
    }
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.pass(this.mFinal, null, { t: this.stage.texture, tB: p.bloom ? this.ups[0]!.texture : this.white, uExp: this.exposure, uBloom: p.bloom ? 0.045 : 0, uHurt: this.hurt, uT: this.frame % 97, uFade: this.fade });
    this.end(q);
  }

  private begin(): WebGLQuery | null {
    const t = this.timer;
    if (!t) return null;
    // Collect finished measurements.
    while (t.open.length && t.gl.getQueryParameter(t.open[0]!, t.gl.QUERY_RESULT_AVAILABLE)) {
      const q = t.open.shift()!;
      if (!t.gl.getParameter(t.ext.GPU_DISJOINT_EXT)) this.gpuMs += ((t.gl.getQueryParameter(q, t.gl.QUERY_RESULT) as number) / 1e6 - this.gpuMs) * 0.1;
      t.free.push(q);
    }
    if (t.open.length > 5) return null;
    const q = t.free.pop() ?? t.gl.createQuery()!;
    t.gl.beginQuery(t.ext.TIME_ELAPSED_EXT, q);
    return q;
  }
  private end(q: WebGLQuery | null): void {
    if (!q || !this.timer) return;
    this.timer.gl.endQuery(this.timer.ext.TIME_ELAPSED_EXT);
    this.timer.open.push(q);
  }
}
