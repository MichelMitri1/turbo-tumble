/**
 * Marks on the building and on props: blood, bullet marks, scuffs. A mark is laid only on a surface that is
 * really there: its outline is probed first and it shrinks to fit, or is not made at all. It multiplies the lit surface
 * under it, so it takes on that surface's light, shadow and texture. The number is fixed; the oldest make room.
 */
import * as THREE from 'three';
import type { Level, Prop, Surface } from '../sim/level';
import { SURFACE } from '../sim/level';
import { noise } from './surface';

export type MarkKind = 'splat' | 'drop' | 'pool' | 'hole' | 'spray' | 'run' | 'print' | 'palm';
const KIND: Record<MarkKind, number> = { splat: 0, drop: 1, pool: 2, hole: 3, spray: 5, run: 6, print: 7, palm: 8 };
/** Two rings: small spots only ever push out small spots. */
const BIG = 460, SMALL = 1100, GLOSS = 180;
export const MAX_MARKS = BIG + SMALL;
interface Mark {
  kind: MarkKind;
  p: THREE.Vector3;
  q: THREE.Quaternion;
  sx: number;
  sy: number;
  /** Size it is growing to. */
  gx: number;
  gy: number;
  rate: number;
  /** Furthest it can ever spread here (m). */
  max: number;
  born: number;
  age: number;
  gloss: number;
  prop: Prop | null;
  seed: number;
  absorb: number;
}

export class Marks {
  readonly mesh: THREE.InstancedMesh;
  private readonly list: (Mark | null)[] = Array(MAX_MARKS).fill(null);
  private nextBig = 0;
  private nextSmall = 0;
  private readonly clock = { value: 0 };
  private readonly wet: THREE.InstancedMesh;
  private readonly wetData: THREE.InstancedBufferAttribute;
  private nextWet = 0;
  /** A run is fixed at its top and grows downwards. */
  private place(m: Mark): THREE.Vector3 {
    return m.kind === 'run' ? _o.set(m.sx / 2, 0, 0).applyQuaternion(m.q).add(m.p) : _o.copy(m.p);
  }
  private readonly wetOf: number[] = Array(GLOSS).fill(-1);
  private readonly data: THREE.InstancedBufferAttribute;
  private dirty = new Set<number>();
  /** 0 off … 1 standard. */
  amount = 1;

  constructor(readonly level: Level, scene: THREE.Scene) {
    const g = new THREE.PlaneGeometry(1, 1);
    this.data = new THREE.InstancedBufferAttribute(new Float32Array(MAX_MARKS * 4), 4);
    this.data.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aD', this.data);
    // The outline of every kind of mark, shared by the stain and by the wet shine on top of it. d.x seed, d.y kind, d.z when it was made, d.w how much the surface drinks.
    const shape = /* glsl */ `
      float bwMark(vec2 u, vec2 S, vec4 D, out float thick){ float s = D.x*91.7, ab = D.w; int k = int(D.y+.5); float r = length(u), a = 0.; vec2 m = u*S*.5; thick = 0.;
        float n1 = bwN(vec3(u*2.1, s)), n2 = bwN(vec3(m*95., s)), n3 = bwN(vec3(u*5.5, s+7.));
        if (k == 5) { // Fine spray: hundreds of specks, dense in the middle, longer the way they flew.
          for (int g=0;g<3;g++) { float c = g==0?.0085:g==1?.017:.034; vec2 q = m/c*vec2(g==0?.8:.55,1.); vec2 i = floor(q), f = fract(q)-.5; vec3 h = vec3(i, s+float(g)*13.); float e = bwH(h), keep = (1.-smoothstep(.1,1.,r))*(g==0?.95:g==1?.55:.30); if (e < keep) { vec2 o = (vec2(bwH(h+3.1),bwH(h+5.7))-.5)*.5; float w = (.12+.30*bwH(h+9.3)*(1.-.4*r)); float l = length((f-o)/vec2(1.,1.)); a = max(a, 1.-smoothstep(w*.75,w,l)); } } thick = a*.45; return a; }
        if (k == 6) { // A run down a wall: narrow, with a bead at its lower end.
          float x = u.y*S.y*.5+(bwN(vec3(m.x*22.,s,1.))-.5)*.006, w = S.y*.5*(.34+.2*bwN(vec3(m.x*40.,s,4.))); float end = smoothstep(1.,.9,u.x)*smoothstep(-1.,-.97,u.x); float bead = 1.-smoothstep(.5,.62,length(vec2((u.x-.93)*S.x/S.y, x/(S.y*.5)))); a = max((1.-smoothstep(w*.7,w,abs(x)))*end, bead); thick = .35+.5*bead; return a; }
        if (k == 7) { // Sole and heel.
          vec2 p = vec2(u.x*1.05, u.y); float sole = length(vec2((p.x-.32)/.62, (p.y+.06*p.x)/(.78-.12*p.x))), heel = length(vec2((p.x+.68)/.29, p.y/.62)); a = max(1.-smoothstep(.86,1.,sole), 1.-smoothstep(.84,1.,heel)); a *= smoothstep(.30,.62,n2*.55+n3*.55+.12)*(.55+.45*step(.25,fract(m.x*70.))); thick = .12; return a*.85; }
        if (k == 8) { // A hand put down and pulled back under the weight: palm, fingers, thumb (seed below a half: the left one), and the drag behind it.
          vec2 p = vec2(u.x, u.y*(D.x<.5?-1.:1.)); a = 1.-smoothstep(.82,1.,length(vec2((p.x+.10)/.33, p.y/.37)));
          for (int i=0;i<5;i++) { float f = float(i); vec2 b = i==4 ? vec2(-.14,.24) : vec2(.10,-.27+.18*f), t = i==4 ? vec2(.16,.62) : vec2(.78-.10*abs(f-1.7),-.40+.27*f), q = t-b; float l = length(p-b-q*clamp(dot(p-b,q)/dot(q,q),0.,1.)); a = max(a, 1.-smoothstep(.055,.10,l)); }
          a *= smoothstep(.25,.6,n2*.5+n3*.6+.10); a = max(a, .75*(1.-smoothstep(.16,.40,abs(p.y)+(n3-.5)*.2))*smoothstep(-1.,-.35,p.x)*(1.-smoothstep(-.2,.05,p.x))*smoothstep(.35,.65,bwN(vec3(m.x*9.,m.y*150.,s)))); thick = .15*a; return a*.9; }
        float edge = k==2 ? .82 : k==1 ? .84 : .60; float d = r+(n1-.5)*(k==1?.18:k==2?.42:.62)+(n3-.5)*(k==2?.12:k==1?.1:.42)+(n2-.5)*(.03+.09*ab); a = 1.-smoothstep(edge-.03-.16*ab, edge+.02+.1*ab, d);
        if (k == 0) for (int i=0;i<9;i++) { float t = bwH(vec3(s,float(i),1.))*6.283, e = bwH(vec3(s,float(i),2.)), q = .50+.46*e, w = (.028+.075*bwH(vec3(s,float(i),3.)))*(1.25-e); vec2 o = vec2(cos(t),sin(t)), v = u-o*q; float al = dot(v,o); a = max(a, 1.-smoothstep(w*.7,w,length(v-o*clamp(al,-.10*e,.02)))); }
        thick = k==2 ? smoothstep(edge+.02,.35,d) : .6*(1.-smoothstep(0.,edge,d)); return a; }`;
    const uniforms = { uT: this.clock };
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, uniforms,
      vertexShader: 'attribute vec4 aD; varying vec2 vU; varying vec4 vD; varying vec2 vS; void main(){ vU = position.xy*2.; vD = aD; vS = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz)); gl_Position = projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.); }',
      fragmentShader: `uniform float uT; varying vec2 vU; varying vec4 vD; varying vec2 vS;${noise}${shape}
      void main(){ float s = vD.x*91.7, r = length(vU), age = uT-vD.z, ab = vD.w; vec2 m = vU*vS*.5;
        if (vD.y > 2.5 && vD.y < 3.5) { float n3 = bwN(vec3(vU*5.5, s+7.)), e = r+(n3-.5)*.5; vec3 pit = mix(vec3(1.), vec3(.16,.15,.14), 1.-smoothstep(.14,.27,e)); float dust = (1.-smoothstep(.25,.95,e))*.38; gl_FragColor = vec4(pit*(1.-dust*vec3(.5,.52,.55)), 1.); return; }
        float thick, a = bwMark(vU, vS, vD, thick); if (a < .004) discard;
        float wet = clamp(1.-age/75.,0.,1.); vec3 thin = mix(vec3(.30,.050,.034), vec3(.46,.022,.016), wet), deep = mix(vec3(.085,.020,.014), vec3(.125,.0045,.0030), wet); vec3 c = mix(thin, deep, thick*(1.-.3*ab)); c = mix(c, c*.6+.10, ab*.3); gl_FragColor = vec4(mix(vec3(1.), c, a), 1.); }`,
    });
    // The shine of what is still wet: reflections only, added on top.
    const wg = new THREE.PlaneGeometry(1, 1);
    this.wetData = new THREE.InstancedBufferAttribute(new Float32Array(GLOSS * 4), 4);
    wg.setAttribute('aD', this.wetData);
    const wm = new THREE.MeshStandardMaterial({ color: '#000000', roughness: 0.09, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, envMapIntensity: 0.8 });
    wm.onBeforeCompile = (q) => {
      q.uniforms.uT = this.clock;
      q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aD; varying vec2 vU; varying vec4 vD; varying vec2 vS;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvU = position.xy*2.; vD = aD; vS = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));');
      q.fragmentShader = q.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uT; varying vec2 vU; varying vec4 vD; varying vec2 vS; float bwA, bwTh;${noise}${shape}`)
        .replace('#include <map_fragment>', 'bwA = bwMark(vU, vS, vD, bwTh); float bwK = bwA*smoothstep(.12,.42,bwTh)*clamp(1.35-(uT-vD.z)/70.,0.,1.); if (bwK < .01) discard;')
        .replace('#include <normal_fragment_maps>', '{ vec2 q = vU*vS*.5; float e = .004; vec3 w = vec3(bwN(vec3(q*24.,vD.x*50.)), bwN(vec3((q+vec2(e,0.))*24.,vD.x*50.)), bwN(vec3((q+vec2(0.,e))*24.,vD.x*50.))); vec2 g = (w.yz-w.x)*.10+vec2(dFdx(bwTh),dFdy(bwTh))*.35; normal = normalize(normal+vec3(-g,0.)); }')
        .replace('#include <opaque_fragment>', '{ float g = 1.-clamp(dot(normal, normalize(vViewPosition)),0.,1.); float top = max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b)); outgoingLight *= bwK*(.030*top/(.35+top)+.10*smoothstep(1.4,4.,top)+.05*smoothstep(.3,.8,g)*top/(.5+top))/max(top,1e-3); } diffuseColor.a = 1.;\n#include <opaque_fragment>');
    };
    this.wet = new THREE.InstancedMesh(wg, wm, GLOSS);
    this.wet.frustumCulled = false;
    this.wet.receiveShadow = true;
    this.wet.renderOrder = 3;
    for (let i = 0; i < GLOSS; i++) this.wet.setMatrixAt(i, _none);
    scene.add(this.wet);
    this.mesh = new THREE.InstancedMesh(g, m, MAX_MARKS);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.renderOrder = 2;
    for (let i = 0; i < MAX_MARKS; i++) this.mesh.setMatrixAt(i, _none);
    scene.add(this.mesh);
  }

  /** How far a flat patch reaches round a point before the surface ends or turns (m), up to `r`. */
  private room(p: THREE.Vector3, n: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, r: number): number {
    let ok = r;
    const d = _d.copy(n).negate();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      for (const f of [1, 0.5]) {
        const s = ok * f;
        const o = _o.copy(p).addScaledVector(x, Math.cos(a) * s).addScaledVector(y, Math.sin(a) * s).addScaledVector(n, 0.04);
        const h = this.level.ray(o, d, 0.075);
        if (!h || h.normal.dot(n) < 0.94 || Math.abs(h.t - 0.04) > 0.016) ok = Math.min(ok, s * 0.62);
      }
    }
    return ok;
  }
  /** Lay a mark; `size` is its radius. `along` stretches it that way. Returns its slot or −1. */
  add(kind: MarkKind, at: THREE.Vector3, normal: THREE.Vector3, size: number, surface: Surface, opt: { prop?: Prop | null; along?: THREE.Vector3; stretch?: number; grow?: number; from?: number; seed?: number; max?: number } = {}): number {
    const blood = kind !== 'hole';
    if (blood && this.amount <= 0) return -1;
    if (blood) size *= 0.45 + 0.55 * this.amount;
    const x = _x.copy(opt.along ?? _any.set(0.36, 0.48, 0.8)), n = _n.copy(normal);
    x.addScaledVector(n, -x.dot(n));
    if (x.lengthSq() < 1e-5) x.set(n.y, n.z, n.x).addScaledVector(n, -(n.x * n.y + n.y * n.z + n.z * n.x));
    x.normalize();
    const y = _y.crossVectors(n, x), st = opt.stretch ?? 1;
    // (Spots the size of a coin are not worth feeling out the surface for.)
    const reach = Math.max(size * Math.max(1, st), opt.max ?? 0), small = kind === 'drop' || kind === 'print' || kind === 'palm' || (kind === 'splat' && size < 0.03), r = kind === 'drop' && reach < 0.022 ? reach : kind === 'run' ? size * st : this.room(at, n, x, y, reach);
    if (r < size * 0.3 || r < 0.003) return -1;
    const k = Math.min(1, r / (size * Math.max(1, st)));
    const q = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(x, y, n)), p = at.clone().addScaledVector(n, 0.0025);
    if (opt.prop) {
      const t = opt.prop.body.translation(), w = opt.prop.body.rotation(), inv = _q.set(w.x, w.y, w.z, w.w).invert();
      p.sub(_o.set(t.x, t.y, t.z)).applyQuaternion(inv);
      q.premultiply(inv);
    }
    const i = small ? BIG + this.nextSmall : this.nextBig;
    if (small) this.nextSmall = (this.nextSmall + 1) % SMALL;
    else this.nextBig = (this.nextBig + 1) % BIG;
    const gone = this.list[i];
    if (gone && gone.gloss >= 0) this.dull(gone);
    const f = opt.from ?? 1, sx = size * 2 * st * k, sy = size * 2 * k;
    this.list[i] = { kind, p, q, sx: sx * f, sy: kind === 'run' ? sy : sy * f, gx: sx, gy: sy, rate: opt.grow ?? 0, max: Math.min(r, opt.max ?? r), born: this.clock.value, age: 0, gloss: kind === 'pool' || kind === 'run' || (kind === 'splat' && size > 0.022) ? this.shine(i) : -1, prop: opt.prop ?? null, seed: opt.seed ?? Math.random(), absorb: SURFACE[surface].absorb };
    this.dirty.add(i);
    return i;
  }
  private shine(i: number): number {
    const g = this.nextWet;
    this.nextWet = (this.nextWet + 1) % GLOSS;
    const o = this.wetOf[g]!;
    if (o >= 0 && this.list[o]) this.list[o]!.gloss = -1;
    this.wetOf[g] = i;
    return g;
  }
  private dull(m: Mark): void {
    this.wet.setMatrixAt(m.gloss, _none);
    this.wet.instanceMatrix.needsUpdate = true;
    this.wetOf[m.gloss] = -1;
    m.gloss = -1;
  }
  /** The pool this point lies in, if any. */
  poolAt(p: THREE.Vector3, slack = 0): number {
    for (let i = 0; i < BIG; i++) {
      const m = this.list[i];
      if (m && m.kind === 'pool' && !m.prop && Math.abs(m.p.y - p.y) < 0.06 && Math.hypot(m.p.x - p.x, m.p.z - p.z) < m.sx * 0.42 + slack) return i;
    }
    return -1;
  }
  /** Let a growing pool spread further (up to what its surface has room for). Returns false once it is gone. */
  feed(i: number, size: number): boolean {
    const m = this.list[i];
    if (!m || m.kind !== 'pool') return false;
    m.gx = m.gy = Math.max(m.gx, Math.min(size, m.max) * 2);
    m.born = this.clock.value;
    this.dirty.add(i);
    return true;
  }
  spread(i: number): number {
    return (this.list[i]?.sx ?? 0) / 2;
  }

  update(dt: number): void {
    let any = false, shiny = false;
    this.clock.value += dt;
    for (let i = 0; i < MAX_MARKS; i++) {
      const m = this.list[i];
      if (!m) continue;
      m.age += dt;
      const growing = m.rate > 0 && m.gx - m.sx > 1e-4;
      if (growing) {
        const k = 1 - Math.exp(-dt * m.rate);
        m.sx += (m.gx - m.sx) * k;
        m.sy = m.kind === 'run' ? m.gy : m.sy + (m.gy - m.sy) * k;
      }
      const moving = m.prop && !m.prop.body.isSleeping();
      if (!growing && !moving && !this.dirty.has(i)) continue;
      if (m.prop) {
        if (!m.prop.body.isValid()) {
          if (m.gloss >= 0) this.dull(m);
          this.list[i] = null;
          this.mesh.setMatrixAt(i, _none);
          any = true;
          continue;
        }
        const t = m.prop.body.translation(), w = m.prop.body.rotation();
        _q.set(w.x, w.y, w.z, w.w);
        _m.compose(_o.copy(m.p).applyQuaternion(_q).add(_x.set(t.x, t.y, t.z)), _q.multiply(m.q), _y.set(m.sx, m.sy, 1));
      } else _m.compose(this.place(m), m.q, _y.set(m.sx, m.sy, 1));
      this.mesh.setMatrixAt(i, _m);
      this.data.setXYZW(i, m.seed, KIND[m.kind], m.born, m.absorb);
      if (m.gloss >= 0) {
        this.wet.setMatrixAt(m.gloss, _m);
        this.wetData.setXYZW(m.gloss, m.seed, KIND[m.kind], m.born, m.absorb);
        shiny = true;
      }
      any = true;
    }
    this.dirty.clear();
    if (any) this.mesh.instanceMatrix.needsUpdate = this.data.needsUpdate = true;
    if (shiny) this.wet.instanceMatrix.needsUpdate = this.wetData.needsUpdate = true;
  }
  clear(): void {
    this.list.fill(null);
    for (let i = 0; i < MAX_MARKS; i++) this.mesh.setMatrixAt(i, _none);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.wetOf.fill(-1);
    for (let i = 0; i < GLOSS; i++) this.wet.setMatrixAt(i, _none);
    this.wet.instanceMatrix.needsUpdate = true;
  }
  get count(): number {
    return this.list.filter(Boolean).length;
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
    this.wet.removeFromParent();
    this.wet.geometry.dispose();
    (this.wet.material as THREE.Material).dispose();
    this.wet.dispose();
  }
}
const _none = new THREE.Matrix4().makeScale(0, 0, 0), _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _n = new THREE.Vector3(), _o = new THREE.Vector3(), _d = new THREE.Vector3(), _any = new THREE.Vector3();
