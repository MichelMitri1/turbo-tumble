import * as THREE from 'three';
import { NOISE } from './surface';

/** The finished picture: HDR scene, contact shadow from depth, soft bloom, then exposure, grade and sharpening. Sizes itself to hold the frame rate. */
const VERT = 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (fragmentShader: string, uniforms: Record<string, unknown>) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: `varying vec2 u;\n${fragmentShader}`, uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])), depthTest: false, depthWrite: false, toneMapped: false });
const target = (type: THREE.TextureDataType, extra: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: false, generateMipmaps: false, ...extra });

export class Post {
  private main = target(THREE.HalfFloatType, { depthBuffer: true, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
  private ao = [target(THREE.UnsignedByteType), target(THREE.UnsignedByteType)] as const;
  private chain = Array.from({ length: 5 }, () => target(THREE.HalfFloatType));
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private flat = new THREE.Scene();
  private eye = new THREE.Camera();
  private w = 0; private h = 0;
  private slow = 0; private quick = 0; private hold = 0; private avg = 16;
  /** Fraction of full resolution, moved up and down by `pace`. */
  scale = 1;
  private occ = pass(`${NOISE} uniform sampler2D tD; uniform mat4 P, I; uniform vec2 px;
// Always the middle of a depth texel: on the border between two, rounding would tilt flat walls.
vec3 at(vec2 q){ vec2 sz = vec2(textureSize(tD, 0)); q = (floor(q * sz + 0.01) + 0.5) / sz; float z = texture2D(tD, q).r; vec4 v = I * vec4(vec3(q, z) * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
void main(){ float z = texture2D(tD, u).r; if (z >= 1.0) { gl_FragColor = vec4(1.0); return; } vec3 p = at(u); float fade = smoothstep(150.0, 60.0, -p.z); if (fade <= 0.0) { gl_FragColor = vec4(1.0); return; } vec3 a = at(u + vec2(px.x, 0.0)), b = at(u - vec2(px.x, 0.0)), c = at(u + vec2(0.0, px.y)), d = at(u - vec2(0.0, px.y));
  vec3 dx = abs(a.z - p.z) < abs(b.z - p.z) ? a - p : p - b, dy = abs(c.z - p.z) < abs(d.z - p.z) ? c - p : p - d, n = normalize(cross(dx, dy));
  float R = clamp(-p.z * 0.045, 0.35, 2.4), rs = R * P[1][1] / -p.z * 0.5, turn = h21(gl_FragCoord.xy) * 6.283, s = 0.0; vec2 asp = vec2(px.x / px.y, 1.0);
  for (int i = 0; i < 12; i++) { float k = (float(i) + 0.5) / 12.0, an = turn + float(i) * 2.39996; vec3 v = at(u + vec2(cos(an), sin(an)) * asp * rs * sqrt(k)) - p; float l = length(v); s += max(0.0, dot(v, n) / (l + 1e-4) - 0.12) * smoothstep(R * 1.6, 0.0, l); }
  gl_FragColor = vec4(vec3(mix(1.0, clamp(1.0 - s / 12.0 * 2.9, 0.0, 1.0), fade)), 1.0); }`, { tD: null, P: null, I: null, px: new THREE.Vector2() });
  private blur = pass(`uniform sampler2D tA, tD; uniform vec2 px; uniform float n, f; float lin(float z){ return n * f / (f - z * (f - n)); }
void main(){ float c = lin(texture2D(tD, u).r), s = 0.0, w = 0.0; for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) { vec2 q = u + (vec2(x, y) + 0.5) * px; float k = max(0.0, 1.0 - abs(lin(texture2D(tD, q).r) - c) / (0.04 * c + 0.05)) + 1e-3; s += texture2D(tA, q).r * k; w += k; } gl_FragColor = vec4(vec3(s / w), 1.0); }`, { tA: null, tD: null, px: new THREE.Vector2(), n: 0.1, f: 3000 });
  private down = pass(`uniform sampler2D t; uniform vec2 px; uniform float first; vec3 g(vec2 o){ vec3 c = min(texture2D(t, u + o * px).rgb, 24.0); if (first > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.9, 2.2, l) / (1.0 + l * 0.12); } return c; }
void main(){ gl_FragColor = vec4((g(vec2(0)) * 4.0 + g(vec2(1, 1)) + g(vec2(-1, 1)) + g(vec2(1, -1)) + g(vec2(-1, -1))) / 8.0, 1.0); }`, { t: null, px: new THREE.Vector2(), first: 0 });
  private up = pass(`uniform sampler2D t; uniform vec2 px; void main(){ vec3 c = vec3(0.0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture2D(t, u + vec2(x, y) * px * 1.2).rgb * (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0); gl_FragColor = vec4(c / 16.0, 1.0); }`, { t: null, px: new THREE.Vector2() });
  private last = pass(`${NOISE} uniform sampler2D t, tA, tB; uniform vec2 px; uniform float ex, hurt, dust, time;
vec3 aces(vec3 v){ v = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * v; vec3 a = v * (v + 0.0245786) - 0.000090537, b = v * (0.983729 * v + 0.4329510) + 0.238081; return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * (a / b), 0.0, 1.0); }
void main(){ vec3 c = texture2D(t, u).rgb; float l = dot(c, vec3(0.3, 0.6, 0.1)), ao = texture2D(tA, u).r; c *= mix(ao, 1.0, smoothstep(0.25, 2.6, l) * 0.6);
  c += texture2D(tB, u).rgb * 0.16; c = aces(c * ex);
  vec3 a = vec3(0.0); for (int i = 0; i < 4; i++) { vec2 o = i < 2 ? vec2(float(i) * 2.0 - 1.0, 0.0) : vec2(0.0, float(i) * 2.0 - 5.0); a += aces(texture2D(t, u + o * px).rgb * ex); } float ol = dot(c, vec3(0.333)); c += clamp(c - a * 0.25, -0.08, 0.08) * 0.35 * smoothstep(0.02, 0.2, ol);
  float g = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(vec3(g), c, 1.12); c = mix(c, c * c * (3.0 - 2.0 * c), 0.20); c = mix(c * vec3(0.94, 1.0, 1.05), c * vec3(1.03, 1.0, 0.95), smoothstep(0.1, 0.75, g));
  vec2 q = u - 0.5; c *= 1.0 - dot(q, q) * 0.42; c = pow(max(c, 0.0), vec3(1.0 / 2.2)); gl_FragColor = vec4(c + (h21(gl_FragCoord.xy + time) - 0.5) / 255.0, 1.0); }`, { t: null, tA: null, tB: null, px: new THREE.Vector2(), ex: 1.1, hurt: 0, dust: 0, time: 0 });

  constructor(private r: THREE.WebGLRenderer) {
    this.flat.add(this.quad);
    this.quad.frustumCulled = false;
    for (const m of [this.up]) { m.blending = THREE.AdditiveBlending; m.transparent = true; }
  }
  set exposure(v: number) { this.last.uniforms.ex!.value = v; }
  private size(): void {
    const v = this.r.getDrawingBufferSize(new THREE.Vector2()), w = Math.max(16, Math.round(v.x * this.scale)), h = Math.max(16, Math.round(v.y * this.scale));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.main.setSize(w, h);
    for (const a of this.ao) a.setSize(w >> 1, h >> 1);
    this.chain.forEach((c, i) => c.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
  }
  private run(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void { this.quad.material = m; this.r.setRenderTarget(to); this.r.render(this.flat, this.eye); }
  /** Lower the resolution when frames run long, raise it again once there is room. */
  pace(dt: number): void {
    this.avg += (dt * 1000 - this.avg) * 0.06;
    this.hold -= dt;
    this.slow = this.avg > 19.5 ? this.slow + dt : 0;
    this.quick = this.avg < 17.4 ? this.quick + dt : 0;
    if (this.hold > 0) return;
    if (this.slow > 0.7 && this.scale > 0.55) { this.scale = Math.max(0.55, this.scale * 0.87); this.hold = 1.5; this.slow = 0; }
    else if (this.quick > 9 && this.scale < 1) { this.scale = Math.min(1, this.scale * 1.08); this.hold = 6; this.quick = 0; }
  }
  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, time: number): void {
    this.size();
    const r = this.r, auto = r.autoClear;
    r.setRenderTarget(this.main);
    r.render(scene, cam);
    const z = this.main.depthTexture!, info = { ...r.info.render };
    let q = this.occ.uniforms;
    q.tD!.value = z; q.P!.value = cam.projectionMatrix; q.I!.value = cam.projectionMatrixInverse; (q.px!.value as THREE.Vector2).set(2 / this.w, 2 / this.h);
    this.run(this.occ, this.ao[0]);
    q = this.blur.uniforms;
    q.tA!.value = this.ao[0].texture; q.tD!.value = z; q.n!.value = cam.near; q.f!.value = cam.far; (q.px!.value as THREE.Vector2).set(2 / this.w, 2 / this.h);
    this.run(this.blur, this.ao[1]);
    q = this.down.uniforms;
    this.chain.forEach((c, i) => { const src = i ? this.chain[i - 1]! : this.main; q.t!.value = src.texture; q.first!.value = i ? 0 : 1; (q.px!.value as THREE.Vector2).set(1 / src.width, 1 / src.height); this.run(this.down, c); });
    q = this.up.uniforms;
    r.autoClear = false;
    for (let i = this.chain.length - 1; i > 0; i--) { const src = this.chain[i]!; q.t!.value = src.texture; (q.px!.value as THREE.Vector2).set(1 / src.width, 1 / src.height); this.run(this.up, this.chain[i - 1]!); }
    r.autoClear = auto;
    q = this.last.uniforms;
    q.t!.value = this.main.texture; q.tA!.value = this.ao[1].texture; q.tB!.value = this.chain[0]!.texture; q.time!.value = time % 10; (q.px!.value as THREE.Vector2).set(1 / this.w, 1 / this.h);
    this.run(this.last, null);
    Object.assign(this.stats, { calls: info.calls, tris: info.triangles, scale: this.scale });
  }
  readonly stats = { calls: 0, tris: 0, scale: 1 };
}
