/**
 * Blood wiped along the floor by a body that is dragged or drags itself. Each trail is one unbroken ribbon that follows the
 * very spot that touches the floor: solid where there is a lot of blood, breaking up into fine streaks along its length as it
 * runs out. Like the other marks it multiplies the lit floor under it. The number of pieces is fixed; the oldest make room.
 */
import * as THREE from 'three';
import { SURFACE, type Surface } from '../sim/level';
import { noise } from './surface';

const MAX = 2600;
/** Length of a piece (m). */
const STEP = 0.045;
/** A trail comes in over this length and runs out over it (m). */
const FADE = 0.17;
interface Node { p: THREE.Vector3; n: THREE.Vector3; w: number; load: number; s: number }
export interface Trail { a: Node; b: Node | null; /** Direction of the piece before. */ t: THREE.Vector3 | null; /** The piece being drawn, the one before it, and the last few laid. */ q: number; prev: number; tail: number[]; seed: number; absorb: number; done: boolean }

export class Trails {
  readonly mesh: THREE.Mesh;
  private readonly pos: THREE.BufferAttribute;
  private readonly at: THREE.BufferAttribute;
  private readonly how: THREE.BufferAttribute;
  private readonly clock = { value: 0 };
  private next = 0;
  private lo = MAX;
  private hi = -1;
  amount = 1;

  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry(), ix = new Uint16Array(MAX * 6), attr = (n: number): THREE.BufferAttribute => new THREE.BufferAttribute(new Float32Array(MAX * 4 * n), n).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    for (let i = 0; i < MAX; i++) ix.set([0, 1, 2, 2, 1, 3].map((k) => i * 4 + k), i * 6);
    g.setIndex(new THREE.BufferAttribute(ix, 1));
    g.setAttribute('position', (this.pos = attr(3)));
    // x: metres along the trail, y: −1…1 across, z: half its width (m).
    g.setAttribute('aAt', (this.at = attr(3)));
    // x: how much blood, y: seed, z: when, w: how much the surface drinks.
    g.setAttribute('aHow', (this.how = attr(4)));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, uniforms: { uT: this.clock },
      vertexShader: 'attribute vec3 aAt; attribute vec4 aHow; varying vec3 vAt; varying vec4 vHow; varying vec3 vP; void main(){ vAt = aAt; vHow = aHow; vP = position; gl_Position = projectionMatrix*viewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform float uT; varying vec3 vAt; varying vec4 vHow; varying vec3 vP;${noise}
      void main(){ float s = vAt.x, v = vAt.y, x = v*vAt.z, L = clamp(vHow.x,0.,1.), sd = vHow.y*61.3, ab = vHow.w; if (L < .01) discard;
        // The outline wanders a little, never in step on both sides.
        float side = v < 0. ? 0. : 40.; float edge = .74+(bwN(vec3(s*5.,sd,side))-.5)*.46+(bwN(vec3(s*21.,sd,side+5.))-.5)*.20; float e = abs(v)/max(edge,.2);
        // Streaks: long along the way it went, fine across it.
        float broad = bwN(vec3(s*1.3, x*48., sd)), fine = bwN(vec3(s*3.1, x*170., sd+9.)), patchy = bwN(vec3(s*8., x*15., sd+17.)), grain = bwN(vP*210.);
        float cloth = broad*.46+fine*.30+patchy*.24+(grain-.5)*(.16+.22*ab);
        float need = mix(.74,.20,pow(L,.75))+.34*smoothstep(.45,1.,e); float a = smoothstep(need-.09, need+.13, cloth)*(1.-smoothstep(.86,1.,e+(fine-.5)*.16));
        a *= smoothstep(0.,.10,L); if (a < .004) discard;
        // Pushed aside, it gathers along the edges and in the deeper streaks.
        float thick = clamp(L*(.30+.75*smoothstep(.45,.75,cloth))+.35*L*smoothstep(.55,.80,e)*(1.-smoothstep(.86,.98,e)),0.,1.);
        float wet = clamp(1.-(uT-vHow.z)/75.,0.,1.); vec3 thin = mix(vec3(.36,.075,.050), vec3(.50,.040,.028), wet), deep = mix(vec3(.085,.020,.014), vec3(.135,.0060,.0040), wet); vec3 c = mix(thin, deep, thick*(1.-.3*ab)); c = mix(c, c*.6+.10, ab*.3);
        gl_FragColor = vec4(mix(vec3(1.), c, a*(.72+.28*L)), 1.); }`,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  begin(p: THREE.Vector3, n: THREE.Vector3, w: number, surface: Surface): Trail {
    return { a: { p: p.clone(), n: n.clone(), w: w * 0.7, load: 0, s: 0 }, b: null, t: null, q: -1, prev: -1, tail: [], seed: Math.random(), absorb: SURFACE[surface].absorb, done: false };
  }
  /** On to `p`. The last piece stretches along until it is long enough to stay. Returns the way gone since the last call (m). */
  to(t: Trail, p: THREE.Vector3, n: THREE.Vector3, w: number, load: number): number {
    if (t.done || this.amount <= 0) return 0;
    const d = _d.subVectors(p, t.a.p), l = d.length();
    if (l < 0.012) return 0;
    load *= Math.min(1, 0.25 + (t.a.s + l) / FADE);
    if (t.b) (t.b.p.copy(p), t.b.n.copy(n), (t.b.w = w), (t.b.load = load), (t.b.s = t.a.s + l));
    else {
      t.b = { p: p.clone(), n: n.clone(), w, load, s: t.a.s + l };
      t.q = this.next;
      this.next = (this.next + 1) % MAX;
    }
    const way = d.divideScalar(l);
    // The joint with the piece before: both share one edge, square to the mean direction.
    const mean = t.t ? _m.addVectors(t.t, way).normalize() : _m.copy(way);
    this.edge(t, t.q, 0, t.a, mean);
    if (t.t) this.edge(t, t.prev, 1, t.a, mean);
    this.edge(t, t.q, 1, t.b, way);
    if (l < STEP) return 0;
    t.prev = t.q;
    t.tail.push(t.q);
    if (t.tail.length > 5) t.tail.shift();
    t.t = (t.t ?? new THREE.Vector3()).copy(way);
    t.a = t.b;
    t.b = null;
    return l;
  }
  /** Lifted off: it thins out over the last piece. */
  end(t: Trail): void {
    if (t.done) return;
    t.done = true;
    const last = (t.b ?? t.a).s, all = t.b ? [...t.tail, t.q] : t.tail;
    for (const q of all) {
      for (let i = q * 4; i < q * 4 + 4; i++) this.how.setX(i, this.how.getX(i) * Math.min(1, (last - this.at.getX(i)) / FADE));
      this.touch(q);
    }
  }
  private edge(t: Trail, q: number, end: 0 | 1, o: Node, way: THREE.Vector3): void {
    if (q < 0) return;
    const across = _x.crossVectors(o.n, way).normalize();
    for (const k of [0, 1] as const) {
      const i = q * 4 + end * 2 + k, v = k ? 1 : -1;
      this.pos.setXYZ(i, o.p.x + across.x * o.w * v + o.n.x * 0.0022, o.p.y + across.y * o.w * v + o.n.y * 0.0022, o.p.z + across.z * o.w * v + o.n.z * 0.0022);
      this.at.setXYZ(i, o.s, v, o.w);
      this.how.setXYZW(i, o.load * (0.4 + 0.6 * this.amount), t.seed, this.clock.value, t.absorb);
    }
    this.touch(q);
  }
  private touch(q: number): void {
    this.lo = Math.min(this.lo, q);
    this.hi = Math.max(this.hi, q);
  }
  /** Metres of trail on the floor, and whether every piece is where it should be (for the tests). */
  get length(): number {
    const a = this.at.array as Float32Array, h = this.how.array as Float32Array, p = this.pos.array as Float32Array;
    let m = 0;
    for (let q = 0; q < MAX; q++) if (h[q * 16 + 8]! > 0) m += p.subarray(q * 12, q * 12 + 12).every(Number.isFinite) ? a[q * 12 + 6]! - a[q * 12]! : NaN;
    return m;
  }
  update(dt: number): void {
    this.clock.value += dt;
    if (this.hi < 0) return;
    for (const a of [this.pos, this.at, this.how]) {
      a.clearUpdateRanges();
      a.addUpdateRange(this.lo * 4 * a.itemSize, (this.hi - this.lo + 1) * 4 * a.itemSize);
      a.needsUpdate = true;
    }
    this.lo = MAX;
    this.hi = -1;
  }
  clear(): void {
    (this.how.array as Float32Array).fill(0);
    (this.pos.array as Float32Array).fill(0);
    this.lo = 0;
    this.hi = MAX - 1;
    this.next = 0;
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
const _d = new THREE.Vector3(), _m = new THREE.Vector3(), _x = new THREE.Vector3();
