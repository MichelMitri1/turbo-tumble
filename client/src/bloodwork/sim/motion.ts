/**
 * Motion library + motion matching. The library is real motion capture (see docs/bloodwork/REFERENCES.md).
 * Instead of a graph of named clips, the matcher looks, several times a second, for the captured moment
 * whose feet, momentum and coming path best fit what this body is doing and wants to do next, and carries
 * on from there. The jump is hidden by inertialisation: the old pose's offset and speed decay to zero.
 */
import { Quaternion, Vector3 } from 'three';
import { N, PARTS, type Body } from './body';
import { angDiff, clamp, damp, decayVec, qExp, qLog, smooth } from './math';
import type { Pose } from './pose';

export type MoveSet = 'move' | 'limpL' | 'limpR' | 'hopL' | 'hopR' | 'crouch' | 'daze' | 'dread';
export type ClipSet = MoveSet | 'idle' | 'upFront' | 'upSide' | 'upBack';
export interface Clip {
  name: string;
  set: ClipSet;
  start: number;
  n: number;
}
export interface MotionMeta {
  fps: number;
  frames: number;
  leg: number;
  joints: string[];
  clips: Clip[];
}

/** Feature layout: 3 × (path x, z, facing x, z), feet positions 6, feet velocities 6, hip velocity 3. */
const NF = 27;
const AHEAD = [10, 20, 30];
const J = 21;

export class MotionLib {
  readonly root: Float32Array;
  readonly body: Int16Array;
  readonly contact: Uint8Array;
  readonly feat: Float32Array;
  readonly scale = new Float32Array(NF);
  readonly clipOf: Int16Array;
  readonly jointOf: number[];
  readonly toe: [number, number];
  readonly clav: [number, number];
  readonly neck: number;

  constructor(readonly meta: MotionMeta, bin: ArrayBuffer) {
    const n = meta.frames;
    this.root = new Float32Array(bin, 0, n * 3);
    this.body = new Int16Array(bin, n * 12, n * (3 + J * 3));
    this.contact = new Uint8Array(bin, n * 12 + n * (3 + J * 3) * 2, n);
    const jx = (k: string): number => meta.joints.indexOf(k);
    this.jointOf = PARTS.map((p) => jx(p.joint));
    this.toe = [jx('toeL'), jx('toeR')];
    this.clav = [jx('clavL'), jx('clavR')];
    this.neck = jx('neck');
    this.clipOf = new Int16Array(n);
    meta.clips.forEach((c, i) => this.clipOf.fill(i, c.start, c.start + c.n));
    this.feat = new Float32Array(n * NF);
    this.mend();
    this.features();
  }
  private put(f: number, j: number, q: Quaternion): void {
    const o = f * (3 + J * 3) + 3 + j * 3, s = (q.w < 0 ? -32767 : 32767) / q.length();
    this.body[o] = Math.round(q.x * s);
    this.body[o + 1] = Math.round(q.y * s);
    this.body[o + 2] = Math.round(q.z * s);
  }
  /**
   * Repairs what the recordings got wrong, before anyone copies it: feet and hands that flip over for a few frames (lost
   * markers), wrists that turn where only a forearm can, and get-ups where all of a bent back is in one joint.
   */
  private mend(): void {
    const at = (k: string): number => this.meta.joints.indexOf(k), D = Math.PI / 180;
    const part = new Quaternion(), up = new Quaternion(), t = new Quaternion(), axis = new Vector3();
    /** Joint `j` against its parent `p`: frames `wrong` says are impossible are bridged from the good ones either side. */
    const bridge = (c: Clip, j: number, p: number, wrong: (rel: Quaternion) => boolean, parent: Quaternion[]): void => {
      const rel = Array.from({ length: c.n }, (_, i) => new Quaternion().copy(parent[i]!).invert().multiply(this.quat(c.start + i, j, part))), bad = rel.map((q) => wrong(q));
      if (!bad.includes(true) || !bad.includes(false)) return;
      const wide = bad.map((b, i) => b || bad[i - 1] || bad[i - 2] || bad[i + 1] || bad[i + 2]), use = wide.includes(false) ? wide : bad;
      for (let i = 0; i < c.n; i++) {
        if (!use[i]) continue;
        let a = i, b = i;
        while (a >= 0 && use[a]) a--;
        while (b < c.n && use[b]) b++;
        const q = a < 0 ? t.copy(rel[b]!) : b >= c.n ? t.copy(rel[a]!) : t.copy(rel[a]!).slerp(rel[b]!, smooth(0, 1, (i - a) / (b - a)));
        this.put(c.start + i, j, up.copy(this.quat(c.start + i, p, up)).multiply(q));
      }
    };
    const angle = (q: Quaternion): number => 2 * Math.acos(Math.min(1, Math.abs(q.w))), about = (q: Quaternion): number => 2 * Math.atan2(q.x * axis.x * Math.sign(q.w || 1), Math.abs(q.w));
    for (const c of this.meta.clips) {
      const old = (j: number): Quaternion[] => Array.from({ length: c.n }, (_, i) => this.quat(c.start + i, j, new Quaternion()));
      for (const s of ['L', 'R']) {
        const foot = at(`foot${s}`), shin = at(`shin${s}`), was = old(foot);
        bridge(c, foot, shin, (q) => angle(q) > 68 * D, old(shin));
        bridge(c, at(`toe${s}`), foot, (q) => angle(q) > 60 * D, was);
        const hand = at(`hand${s}`), fore = at(`fore${s}`);
        axis.set(s === 'L' ? 1 : -1, 0, 0);
        bridge(c, hand, fore, (q) => Math.abs(about(q)) > 88 * D || angle(q) > 105 * D, old(fore));
        for (let f = c.start; f < c.start + c.n; f++) {
          const w = about(up.copy(this.quat(f, fore, up)).invert().multiply(this.quat(f, hand, part))), much = w - clamp(w, -9 * D, 9 * D);
          if (much) this.put(f, fore, this.quat(f, fore, up).multiply(t.setFromAxisAngle(axis, much)));
        }
      }
      const hips = at('hips'), spine = at('spine'), chest = at('chest');
      for (let f = c.start; f < c.start + c.n; f++) {
        const k = smooth(24 * D, 40 * D, angle(up.copy(this.quat(f, hips, up)).invert().multiply(this.quat(f, spine, part))));
        if (k > 0) this.put(f, spine, this.quat(f, spine, part).slerp(this.quat(f, hips, up).slerp(this.quat(f, chest, t), 0.55), k));
      }
    }
  }
  clips(set: ClipSet): Clip[] {
    return this.meta.clips.filter((c) => c.set === set);
  }
  quat(f: number, j: number, out: Quaternion): Quaternion {
    const o = f * (3 + J * 3) + 3 + j * 3;
    const x = this.body[o]! / 32767, y = this.body[o + 1]! / 32767, z = this.body[o + 2]! / 32767;
    return out.set(x, y, z, Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z)));
  }
  hip(f: number, out: Vector3): Vector3 {
    const o = f * (3 + J * 3);
    return out.set(this.body[o]! / 8000, this.body[o + 1]! / 8000, this.body[o + 2]! / 8000);
  }

  /** Ankle position (root frame) of a frame, on the library's own standard legs. */
  private ankle(f: number, side: 0 | 1, out: Vector3): Vector3 {
    const m = this.meta.joints;
    const s = side ? 'R' : 'L';
    this.hip(f, out);
    out.add(_a.set(side ? -0.09 : 0.09, 0, 0).applyQuaternion(this.quat(f, 0, _q)));
    out.add(_a.set(0, -0.437, 0).applyQuaternion(this.quat(f, m.indexOf('thigh' + s), _q)));
    return out.add(_a.set(0, -0.433, 0).applyQuaternion(this.quat(f, m.indexOf('shin' + s), _q)));
  }

  private features(): void {
    const { root, feat, meta } = this;
    const p = new Vector3(), q = new Vector3();
    for (const c of meta.clips) {
      const end = c.start + c.n - 1;
      for (let f = c.start; f <= end; f++) {
        const o = f * NF;
        const x = root[f * 3]!, z = root[f * 3 + 1]!, yaw = root[f * 3 + 2]!;
        const cy = Math.cos(yaw), sy = Math.sin(yaw);
        AHEAD.forEach((a, k) => {
          // Past the end of a short take: carry on at the speed it ends with.
          const g = Math.min(end, f + a), past = f + a - g, h = Math.max(c.start, end - 5);
          const on = (k: number): number => root[g * 3 + k]! + (past ? ((root[end * 3 + k]! - root[h * 3 + k]!) / (end - h)) * past : 0);
          const dx = on(0) - x, dz = on(1) - z, dy = on(2) - yaw;
          feat[o + k * 4] = dx * cy - dz * sy;
          feat[o + k * 4 + 1] = dx * sy + dz * cy;
          feat[o + k * 4 + 2] = Math.sin(dy);
          feat[o + k * 4 + 3] = Math.cos(dy);
        });
        const g = Math.min(end, f + 1), h = Math.max(c.start, g - 1);
        const dt = 1 / meta.fps;
        const vx = ((root[g * 3]! - root[h * 3]!) * cy - (root[g * 3 + 1]! - root[h * 3 + 1]!) * sy) / dt;
        const vz = ((root[g * 3]! - root[h * 3]!) * sy + (root[g * 3 + 1]! - root[h * 3 + 1]!) * cy) / dt;
        for (const s of [0, 1] as const) {
          this.ankle(f, s, p);
          feat.set([p.x, p.y, p.z], o + 12 + s * 3);
          this.ankle(g, s, p);
          this.ankle(h, s, q);
          feat.set([(p.x - q.x) / dt + vx, (p.y - q.y) / dt, (p.z - q.z) / dt + vz], o + 18 + s * 3);
        }
        this.hip(g, p);
        this.hip(h, q);
        feat.set([(p.x - q.x) / dt + vx, (p.y - q.y) / dt, (p.z - q.z) / dt + vz], o + 24);
      }
    }
    // One scale per group, so metres and metres per second weigh sensibly against each other.
    const group: [number, number, number][] = [[0, 12, 1.5], [12, 18, 0.9], [18, 24, 0.9], [24, 27, 1.1]];
    const n = meta.frames;
    for (const [a, b, w] of group) {
      let sd = 0;
      for (let k = a; k < b; k++) {
        let m = 0, s = 0;
        for (let f = 0; f < n; f += 7) m += feat[f * NF + k]!;
        m /= Math.ceil(n / 7);
        for (let f = 0; f < n; f += 7) s += (feat[f * NF + k]! - m) ** 2;
        sd += Math.sqrt(s / Math.ceil(n / 7));
      }
      for (let k = a; k < b; k++) this.scale[k] = w / (sd / (b - a) + 1e-6);
    }
    for (let f = 0; f < n; f++) for (let k = 0; k < NF; k++) feat[f * NF + k]! *= this.scale[k]!;
  }

  /** Best frame for a (scaled) query among some sets. */
  search(sets: readonly ClipSet[], query: Float32Array): { f: number; cost: number } {
    let best = Infinity, at = -1;
    const F = this.feat;
    for (const c of this.meta.clips) {
      if (!sets.includes(c.set)) continue;
      const end = c.start + c.n - (c.n < 90 ? 12 : 24);
      for (let f = c.start; f < end; f += 2) {
        let s = 0, o = f * NF;
        for (let k = 0; k < NF && s < best; k++, o++) {
          const d = F[o]! - query[k]!;
          s += d * d;
        }
        if (s < best) (best = s), (at = f);
      }
    }
    return { f: at, cost: best };
  }
  cost(f: number, query: Float32Array): number {
    let s = 0;
    for (let k = 0, o = f * NF; k < NF; k++, o++) s += (this.feat[o]! - query[k]!) ** 2;
    return s;
  }
}
const _a = new Vector3(), _b = new Vector3(), _q = new Quaternion(), _q2 = new Quaternion(), _q3 = new Quaternion();

/** What a body wants its feet to do. */
export interface Goal {
  /** World velocity wanted (m/s). */
  vx: number;
  vz: number;
  /** World heading wanted. */
  yaw: number;
  sets: readonly ClipSet[];
}

/** One body's playhead in the library, with its own ground root. */
export class MotionPlayer {
  frame: number;
  readonly pos = new Vector3();
  yaw = 0;
  /** World velocity of the root this frame. */
  readonly vel = new Vector3();
  /** Playing a single clip from start to end (getting up) instead of matching. */
  clip: Clip | null = null;
  rate = 1;
  transitions = 0;
  /** Joint rotations relative to the root (inertialised), hips offset. */
  readonly q = Array.from({ length: J }, () => new Quaternion());
  readonly hip = new Vector3();
  contact = 3;
  private offQ = Array.from({ length: J }, () => new Vector3());
  private offV = Array.from({ length: J }, () => new Vector3());
  private offH = new Vector3();
  private offHV = new Vector3();
  private prevQ = Array.from({ length: J }, () => new Quaternion());
  private query = new Float32Array(NF);
  private t = 0;
  private sets: readonly ClipSet[] = ['idle'];
  /** Path speed the matcher plans with (accelerates towards the goal). */
  private sx = 0;
  private sz = 0;
  halfLife = 0.12;
  /** Hopping: cover less ground per hop than the capture did when a slower pace is wanted (the foot on the floor is held there by the caller). */
  short = false;
  private stretch = 1;
  /** How fast the body itself is moving along the path, when it is running on: the legs quicken to stay under it. */
  pressed = 0;
  /** Search again right now (a shove changes the plan at once). */
  urgent = false;
  /** Root speed left over from before the last cut (world), fading out: nobody changes speed in one frame. */
  private carryV = new Vector3();

  constructor(readonly lib: MotionLib, readonly k: number, seed = 0) {
    const c = lib.clips('idle').sort((a, b) => b.n - a.n)[0]!;
    this.frame = c.start + 20 + (Math.abs(seed * 97) % Math.max(1, c.n - 80));
    this.raw(this.frame, this.q, this.hip);
    this.q.forEach((q, i) => this.prevQ[i]!.copy(q));
  }

  private raw(f: number, q: Quaternion[], hip: Vector3): void {
    const L = this.lib;
    const c = L.meta.clips[L.clipOf[Math.floor(f)]!]!;
    const a = Math.floor(f), b = Math.min(c.start + c.n - 1, a + 1), t = f - a;
    for (let j = 0; j < J; j++) L.quat(a, j, q[j]!).slerp(L.quat(b, j, _q), t);
    L.hip(a, hip).lerp(L.hip(b, _a), t);
  }

  /** Jump the playhead, keeping the visible pose continuous. */
  cut(f: number, dt = 1 / 60): void {
    const oq = this.q.map((q) => q.clone()), oh = this.hip.clone();
    const vq = this.q.map((q, j) => qLog(_q.copy(q).multiply(_q2.copy(this.prevQ[j]!).invert()), new Vector3()).divideScalar(dt));
    this.frame = f;
    const nq = Array.from({ length: J }, () => new Quaternion()), nh = new Vector3(), n2 = Array.from({ length: J }, () => new Quaternion()), nh2 = new Vector3();
    this.raw(f, nq, nh);
    this.raw(Math.min(f + 1, this.lib.meta.frames - 1), n2, nh2);
    const fps = this.lib.meta.fps;
    for (let j = 0; j < J; j++) {
      qLog(_q.copy(oq[j]!).multiply(_q2.copy(nq[j]!).invert()), this.offQ[j]!);
      this.offV[j]!.copy(vq[j]!).sub(qLog(_q.copy(n2[j]!).multiply(_q2.copy(nq[j]!).invert()), _a).multiplyScalar(fps)).clampLength(0, 9);
    }
    this.offHV.set(0, 0, 0);
    this.offH.subVectors(oh, nh);
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), S = this.lib.scale, F = this.lib.feat, o = f * NF;
    const x = (F[o]! / S[0]!) * 3 * this.k, z = (F[o + 1]! / S[1]!) * 3 * this.k; // (mean speed over the next third of a second)
    this.carryV.set(this.vel.x - (x * c + z * s), 0, this.vel.z - (-x * s + z * c)).clampLength(0, 4);
    this.transitions++;
  }

  /** Start from an arbitrary body pose (a ragdoll on the floor): the first offset is whatever is needed. */
  setFrom(joint: (j: number, out: Quaternion) => boolean, hip: Vector3): void {
    for (let j = 0; j < J; j++) if (joint(j, _q)) this.q[j]!.copy(_q);
    this.hip.copy(hip);
    this.q.forEach((q, j) => this.prevQ[j]!.copy(q));
  }

  update(dt: number, g: Goal): void {
    const L = this.lib;
    this.q.forEach((q, j) => this.prevQ[j]!.copy(q));
    if (!this.clip) {
      // (A hop is a hop however short: look for one at the speed they were recorded at, and shorten it afterwards.)
      const sp = Math.hypot(g.vx, g.vz);
      if (this.short && sp > 0.08 && sp < 1) this.match(dt, { ...g, vx: g.vx / sp, vz: g.vz / sp });
      else this.match(dt, g);
    }
    const c = L.meta.clips[L.clipOf[Math.floor(this.frame)]!]!;
    const end = c.start + c.n - 1.001;
    if (!this.clip) {
      // Stretch or squeeze time a little to meet the wanted speed exactly.
      const o = Math.floor(this.frame) * NF, F = L.feat, S = L.scale;
      const v = Math.hypot(F[o]! / S[0]!, F[o + 1]! / S[1]!) * 3 * this.k, want = Math.max(Math.hypot(this.sx, this.sz), this.pressed);
      const r = v > 0.35 && want > 0.35 ? clamp(want / v, 0.86, this.pressed > v ? 1.45 : 1.22) : 1;
      this.rate += (r - this.rate) * damp(this.pressed > v ? 14 : 5, dt);
      this.stretch += ((this.short && v > 0.2 ? clamp(Math.hypot(g.vx, g.vz) / (v * this.rate), 0.15, 1) : 1) - this.stretch) * damp(9, dt);
    } else this.stretch = 1;
    const f0 = this.frame;
    this.frame = Math.min(end, this.frame + dt * L.meta.fps * this.rate);
    // Root motion, scaled to this body's legs.
    const R = L.root;
    const at = (f: number, k: number): number => {
      const a = Math.floor(f), b = Math.min(a + 1, c.start + c.n - 1);
      return R[a * 3 + k]! + (R[b * 3 + k]! - R[a * 3 + k]!) * (f - a);
    };
    const cy = at(f0, 2);
    const dx = at(this.frame, 0) - at(f0, 0), dz = at(this.frame, 1) - at(f0, 1);
    const r = this.yaw - cy, s = Math.sin(r), co = Math.cos(r);
    this.carryV.multiplyScalar(Math.exp(-dt * 4.5));
    const far = this.k * this.stretch, wx = (dx * co + dz * s) * far + this.carryV.x * dt, wz = (-dx * s + dz * co) * far + this.carryV.z * dt;
    if (dt > 0) this.vel.set(wx / dt, 0, wz / dt);
    this.pos.x += wx;
    this.pos.z += wz;
    this.yaw += at(this.frame, 2) - cy;
    if (!this.clip) {
      // Small steering corrections on top of the captured turn.
      const sp = Math.hypot(g.vx, g.vz);
      const turn = angDiff(g.yaw, this.yaw);
      this.yaw += clamp(turn, -1, 1) * damp(sp > 0.25 ? 2.2 : Math.abs(turn) > 0.35 ? 0.9 : 0.25, dt);
    }
    // Pose = captured pose + what is left of the last transition's offset.
    this.raw(this.frame, this.q, this.hip);
    for (let j = 0; j < J; j++) {
      decayVec(this.offQ[j]!, this.offV[j]!, this.halfLife, dt);
      if (this.offQ[j]!.lengthSq() > 1e-9) this.q[j]!.premultiply(qExp(this.offQ[j]!, _q));
    }
    decayVec(this.offH, this.offHV, this.halfLife, dt);
    this.hip.add(this.offH);
    this.contact = L.contact[Math.floor(this.frame)]!;
  }

  /**
   * Stay with the body: the captured motion leads by a few centimetres at most, then waits. Returns how
   * far apart they were before correcting.
   */
  follow(pelvis: Vector3, dt: number, free = 0.05, rate = 5): number {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), h = this.hip;
    const dx = pelvis.x - (this.pos.x + (h.x * c + h.z * s) * this.k), dz = pelvis.z - (this.pos.z + (-h.x * s + h.z * c) * this.k);
    const d = Math.hypot(dx, dz);
    if (d > free) {
      const m = ((d - free) * damp(rate, dt)) / d;
      this.pos.x += dx * m;
      this.pos.z += dz * m;
    }
    return d;
  }

  private match(dt: number, g: Goal): void {
    const L = this.lib, S = L.scale, q = this.query;
    // Planned path: speed eases towards the goal, facing eases towards the wanted heading.
    const acc = Math.min(1, dt * 5);
    this.sx += (g.vx - this.sx) * acc;
    this.sz += (g.vz - this.sz) * acc;
    this.t -= dt;
    const changed = g.sets.join() !== this.sets.join();
    const goalV = Math.hypot(g.vx, g.vz);
    if (this.t > 0 && !changed && !this.urgent) return;
    this.urgent = false;
    this.t = 0.12;
    this.sets = g.sets;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), dy = angDiff(g.yaw, this.yaw);
    AHEAD.forEach((a, k) => {
      const t = a / L.meta.fps, e = 1 - Math.exp(-3.2 * t);
      // Distance covered while the speed eases from the plan's to the goal's.
      const px = g.vx * t + ((this.sx - g.vx) * e) / 3.2, pz = g.vz * t + ((this.sz - g.vz) * e) / 3.2;
      const y = dy * (1 - Math.exp(-(goalV > 0.2 ? 3.4 : 2) * t));
      q[k * 4] = ((px * c - pz * s) / this.k) * S[k * 4]!;
      q[k * 4 + 1] = ((px * s + pz * c) / this.k) * S[k * 4 + 1]!;
      q[k * 4 + 2] = Math.sin(y) * S[k * 4 + 2]!;
      q[k * 4 + 3] = Math.cos(y) * S[k * 4 + 3]!;
    });
    const cur = Math.floor(this.frame);
    q.set(L.feat.subarray(cur * NF + 12, cur * NF + NF), 12);
    const clip = L.meta.clips[L.clipOf[cur]!]!;
    const ok = g.sets.includes(clip.set) && cur < clip.start + clip.n - 5;
    const now = ok ? L.cost(cur, q) : Infinity;
    const best = L.search(g.sets, q);
    if (best.f < 0) return;
    const same = ok && Math.abs(best.f - cur) < 8;
    // Standing around: let the take play on rather than hop between look-alikes.
    if (!same && best.cost < now * (goalV < 0.1 ? 0.6 : 0.86) - 0.12) this.cut(best.f, dt || 1 / 60);
  }

  /** Write the pose onto a body: rotations through the shared T-pose, joints by forward kinematics. */
  apply(pose: Pose, body: Body): void {
    const Y = _q3.set(0, Math.sin(this.yaw / 2), 0, Math.cos(this.yaw / 2));
    for (let i = 0; i < N; i++) pose.q[i]!.copy(Y).multiply(this.q[this.lib.jointOf[i]!]!).multiply(body.align[i]!);
    pose.p[0]!.copy(_b.copy(this.hip).multiplyScalar(this.k).applyQuaternion(Y)).add(this.pos);
    pose.fk();
  }
  /** Extra visual joints relative to the root: toes, collar bones, neck. */
  extra(j: number, out: Quaternion): Quaternion {
    return out.set(0, Math.sin(this.yaw / 2), 0, Math.cos(this.yaw / 2)).multiply(this.q[j]!);
  }
}
