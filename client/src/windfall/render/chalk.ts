import * as THREE from 'three';
import { grid, patch, type Shape } from '../sim/cuts';
import { box, slope, TURN } from './shapes';

/** The fitter's marks: chalk lines round every panel, a scrawled cross on what is to be sawn out, planks pencilled in where they go back. */
const VERT = 'varying vec2 u; varying float f; uniform vec3 thin; void main(){ u = uv; f = abs(dot(normalize(normal), thin)); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const FRAG = `varying vec2 u; varying float f; uniform vec2 size; uniform float state, hot, t;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5); }
float n(vec2 p){ vec2 i = floor(p), k = fract(p); k = k * k * (3.0 - 2.0 * k); return mix(mix(h(i), h(i + vec2(1, 0)), k.x), mix(h(i + vec2(0, 1)), h(i + 1.0), k.x), k.y); }
void main(){
  if (f < 0.5) discard;
  vec2 m = u * size, q = min(u, 1.0 - u) * size;
  float rough = n(m * 42.0), wob = (n(m * 5.0 + 3.0) - 0.5) * 0.035;
  float edge = smoothstep(0.035 + hot * 0.03, 0.012, min(q.x, q.y) - 0.028 + wob) * (0.45 + 0.55 * rough);
  vec2 c = m - size * 0.5; float reach = step(max(abs(c.x) / size.x, abs(c.y) / size.y), 0.33);
  float cross = (1.0 - smoothstep(0.020, 0.044, min(abs(c.x * size.y - c.y * size.x), abs(c.x * size.y + c.y * size.x)) / length(size) + wob)) * reach * (0.5 + 0.5 * rough);
  float grain = 0.5 + 0.5 * smoothstep(0.35, 0.65, n(vec2(m.x * 1.5, m.y * 16.0)));
  float gone = state == 1.0 ? 1.0 : 0.0, back = state == 2.0 ? 1.0 : 0.0;
  vec3 chalk = mix(vec3(0.92, 0.86, 0.72), vec3(1.0, 0.56, 0.12), hot) * (1.0 + hot * 0.5);
  vec3 fill = gone > 0.5 ? vec3(0.42, 0.07, 0.03) : back > 0.5 ? vec3(0.62, 0.42, 0.20) * grain : chalk;
  float body = gone * 0.42 + back * 0.55 + hot * (0.13 + 0.04 * sin(t * 7.0)), line = max(edge * (0.62 + 0.38 * hot), cross * gone * 0.95);
  gl_FragColor = vec4(mix(fill, chalk, clamp(line / max(line + body, 0.001), 0.0, 1.0)), clamp(line + body, 0.0, 0.96));
}`;
/** The two triangular sides of a ramp in a unit cube, rising towards +x: shown when it is to be turned, as the sheet itself can be edge-on. */
function sides(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), p: number[] = [];
  for (const z of [-0.5, 0.5]) p.push(-0.5, -0.5, z, 0.5, -0.5, z, 0.5, 0.5, z);
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return g;
}
export class Chalk {
  private skirt = new THREE.Mesh(sides(), new THREE.MeshBasicMaterial({ color: 0xffb45a, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }));
  private rim = new THREE.LineSegments(new THREE.EdgesGeometry(this.skirt.geometry), new THREE.LineBasicMaterial({ color: 0xfff0d0 }));
  readonly group = new THREE.Group();
  private flats: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  constructor() {
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(box, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: VERT, fragmentShader: FRAG, uniforms: { size: { value: new THREE.Vector2(1, 1) }, thin: { value: new THREE.Vector3(0, 1, 0) }, state: { value: 0 }, hot: { value: 0 }, t: { value: 0 } } }));
      m.renderOrder = 3;
      this.flats.push(m);
      this.group.add(m);
    }
    this.skirt.renderOrder = 3; this.rim.renderOrder = 4;
    this.group.add(this.skirt, this.rim);
    this.group.visible = false;
  }
  /** `s.cut` is what is wanted; `now` is what it looks like at present. */
  show(s: Shape | null, now: { cut: number; rise: number }, hot: number, t: number): void {
    this.group.visible = !!s;
    if (!s) return;
    this.skirt.visible = this.rim.visible = s.piece === 'ramp' && s.rise !== now.rise;
    if (this.skirt.visible) for (const m of [this.skirt, this.rim]) { m.position.set((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, (s.z0 + s.z1) / 2); m.rotation.y = TURN[s.rise]!; m.scale.set(4, s.y1 - s.y0, 4); }
    const [cols, rows] = grid(s.piece), g = 0.05;
    this.flats.forEach((m, i) => {
      if (!(m.visible = i < cols * rows)) return;
      const u = i % cols, v = Math.floor(i / cols), b = patch(s, u, v, u + 1, v + 1), sx = b.x1 - b.x0, sy = b.y1 - b.y0, sz = b.z1 - b.z0, q = m.material.uniforms as { size: { value: THREE.Vector2 }; thin: { value: THREE.Vector3 }; state: { value: number }; hot: { value: number }; t: { value: number } }, off = (s.cut >> i) & 1, was = (now.cut >> i) & 1;
      m.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      m.rotation.y = TURN[s.rise]!;
      m.geometry = s.piece === 'ramp' ? slope : box;
      if (s.piece === 'ramp') { const side = s.rise > 2; m.position.y += 0.04; m.scale.set(side ? sz : sx, sy, side ? sx : sz); q.size.value.set(side ? sz : sx, 1); q.thin.value.set(0, 1, 0); }
      else if (s.piece !== 'wall') { m.scale.set(sx, sy + g * 2, sz); q.size.value.set(sx, sz); q.thin.value.set(0, 1, 0); }
      else if (sx < 0.5) { m.scale.set(sx + g * 2, sy, sz); q.size.value.set(sz, sy); q.thin.value.set(1, 0, 0); }
      else { m.scale.set(sx, sy, sz + g * 2); q.size.value.set(sx, sy); q.thin.value.set(0, 0, 1); }
      q.state.value = off ? 1 : was ? 2 : 0;
      q.hot.value = i === hot ? 1 : 0;
      q.t.value = t;
    });
  }
}
