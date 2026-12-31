/**
 * Catch steps. A standing person who gets shoved doesn't pivot on planted feet — they step to catch
 * themselves. Each frame we find the capture point (where the centre of mass would come to rest over:
 * com + v/ω, ω = √(g/h), the linear-inverted-pendulum model also behind SIMBICON-style foot placement)
 * and, once it leaves the feet, swing the better foot out to land just beyond it while the other stays
 * planted. Several steps if needed; then the feet are tidied back under the hips. Shoved harder than a
 * stride can save, they go down anyway.
 */
import * as THREE from 'three';
import { PARTS, PART_INDEX } from './anatomy';
import type { Ragdoll } from './ragdoll';

const FOOT = [PART_INDEX.get('footL')!, PART_INDEX.get('footR')!];
const SHIN = [PART_INDEX.get('shinL')!, PART_INDEX.get('shinR')!];
const THIGH = [PART_INDEX.get('thighL')!, PART_INDEX.get('thighR')!];
/** Which way is each foot's own side (+1 left: body +X is left). */
const SIDE = [1, -1];

const _a = new THREE.Vector3(),
  _b = new THREE.Vector3(),
  _c = new THREE.Vector3(),
  _d = new THREE.Vector3(),
  _q = new THREE.Quaternion();

export interface StepHost {
  rag: Ragdoll;
  anchor: THREE.Vector3;
  yaw: number;
}

interface Step {
  foot: 0 | 1;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  dur: number;
  lift: number;
  anchorFrom: THREE.Vector3;
  anchorTo: THREE.Vector3;
  settle: boolean;
}

export class Stepper {
  /** Planted ankle positions while the feet are held where they landed. */
  private planted = [new THREE.Vector3(), new THREE.Vector3()];
  private holding = false;
  private step: Step | null = null;
  private lastFoot = -1;
  private calmT = 0;
  private cool = 0;
  /** Steps taken in this stagger (for tests / the HUD). */
  steps = 0;
  /** Total catch steps ever (for tests). */
  total = 0;
  /** Capture-point distance outside the feet (m), last frame. */
  err = 0;

  get active(): boolean {
    return this.holding;
  }

  /** Let go (walking, falling, hopping): the animation owns the legs again. */
  release(): void {
    this.holding = false;
    this.step = null;
    this.steps = 0;
  }

  /**
   * Before the animation is placed: decide on / advance a step and move the anchor with it.
   * `can` = standing still on two working legs. `legOk(f)` = that foot may swing.
   */
  plan(h: StepHost, dt: number, can: boolean, legOk: (f: 0 | 1) => boolean): void {
    const rag = h.rag;
    this.cool -= dt;
    if (!can) {
      if (this.holding) this.release();
      rag.peakV.set(0, 0, 0);
      return;
    }
    const fwd = _a.set(Math.sin(h.yaw), 0, Math.cos(h.yaw));
    const left = _b.set(Math.cos(h.yaw), 0, -Math.sin(h.yaw));
    // Capture point.
    const com = rag.com(_c);
    const v = rag.comVel(_d);
    // The shove as it landed (before the standing pins braked it). Kept through a step in progress.
    if (rag.peakV.lengthSq() > v.x * v.x + v.z * v.z) v.set(rag.peakV.x, v.y, rag.peakV.z);
    if (!this.step) rag.peakV.set(0, 0, 0);
    const hh = Math.max(0.5, com.y - rag.ground);
    const w = Math.sqrt(9.81 / hh);
    const cpx = com.x + v.x / w,
      cpz = com.z + v.z / w;
    // Support: the segment between the two foot centres (a little ahead of the ankles), ~a foot wide.
    const fc = FOOT.map((f, k) => {
      const p = this.holding ? this.planted[k]! : rag.pos(f, new THREE.Vector3());
      return { x: p.x + fwd.x * 0.05, z: p.z + fwd.z * 0.05 };
    });
    const segD = (px: number, pz: number): number => {
      const ax = fc[0]!.x,
        az = fc[0]!.z,
        bx = fc[1]!.x - ax,
        bz = fc[1]!.z - az;
      const t = Math.max(0, Math.min(1, ((px - ax) * bx + (pz - az) * bz) / (bx * bx + bz * bz + 1e-9)));
      return Math.hypot(px - ax - bx * t, pz - az - bz * t);
    };
    this.err = segD(cpx, cpz) - 0.1;
    const st = this.step;
    if (st) {
      st.t += dt;
      const s = Math.min(1, st.t / st.dur);
      const e = s * s * (3 - 2 * s);
      h.anchor.x = st.anchorFrom.x + (st.anchorTo.x - st.anchorFrom.x) * e;
      h.anchor.z = st.anchorFrom.z + (st.anchorTo.z - st.anchorFrom.z) * e;
      if (s >= 1) {
        this.planted[st.foot]!.copy(st.to);
        this.lastFoot = st.foot;
        this.step = null;
        this.cool = st.settle ? 0.08 : 0.04;
      }
      return;
    }
    if (this.err > 0.035 && this.cool <= 0) {
      // Out of balance: pick the foot whose step best catches the capture point.
      if (!this.holding) {
        FOOT.forEach((f, k) => rag.pos(f, this.planted[k]!));
        this.holding = true;
        this.steps = 0;
      }
      let best: { foot: 0 | 1; to: THREE.Vector3; cost: number } | null = null;
      for (const k of [0, 1] as const) {
        if (!legOk(k)) continue;
        const o = this.planted[1 - k]!;
        const oc = { x: o.x + fwd.x * 0.05, z: o.z + fwd.z * 0.05 };
        let dx = cpx - oc.x,
          dz = cpz - oc.z;
        const L = Math.hypot(dx, dz) || 1;
        // Land a little beyond the capture point (away from the standing foot).
        let tx = cpx + (dx / L) * 0.07 - oc.x,
          tz = cpz + (dz / L) * 0.07 - oc.z;
        // Never cross over the standing foot: stay at least a hip-width to its own side.
        let lat = tx * left.x + tz * left.z;
        const minLat = 0.12;
        let cross = 0;
        if (SIDE[k]! * lat < minLat) {
          cross = minLat - SIDE[k]! * lat;
          const nl = SIDE[k]! * minLat;
          tx += left.x * (nl - lat);
          tz += left.z * (nl - lat);
          lat = nl;
        }
        // A stride is only so long.
        const sl = Math.hypot(tx, tz);
        let over = 0;
        if (sl > 0.72) {
          over = sl - 0.72;
          tx *= 0.72 / sl;
          tz *= 0.72 / sl;
        }
        dx = tx;
        dz = tz;
        const to = new THREE.Vector3(oc.x + dx - fwd.x * 0.05, this.planted[k]!.y, oc.z + dz - fwd.z * 0.05);
        const cost = to.distanceTo(this.planted[k]!) + cross * 3 + over * 2 + (k === this.lastFoot ? 0.12 : 0);
        if (!best || cost < best.cost) best = { foot: k, to, cost };
      }
      if (best) this.begin(h, best.foot, best.to, false);
      this.calmT = 0;
      return;
    }
    if (!this.holding) {
      // Turning on the spot: the feet would slide round under him — step them round instead.
      for (const k of [0, 1] as const) {
        if (!legOk(k)) continue;
        const tp = rag.targetP[FOOT[k]!]!;
        const p = rag.pos(FOOT[k]!, _d);
        if (Math.hypot(tp.x - p.x, tp.z - p.z) > 0.13) {
          FOOT.forEach((f, j) => rag.pos(f, this.planted[j]!));
          this.holding = true;
          this.steps = 0;
          this.calmT = 0.2;
          this.cool = 0;
          break;
        }
      }
      if (!this.holding) return;
    }
    // Back in balance: tidy the feet back under the hips (the animation's stance), one at a time.
    this.calmT += dt;
    if (this.calmT < 0.2 || this.cool > 0) return;
    let worst = -1,
      wd = 0.07;
    for (const k of [0, 1] as const) {
      if (!legOk(k)) continue;
      const tp = rag.targetP[FOOT[k]!]!;
      const d = Math.hypot(tp.x - this.planted[k]!.x, tp.z - this.planted[k]!.z);
      if (d > wd + (k === this.lastFoot ? 0.03 : 0)) {
        wd = d;
        worst = k;
      }
    }
    if (worst < 0) {
      this.release();
      return;
    }
    const tp = rag.targetP[FOOT[worst]!]!;
    this.begin(h, worst as 0 | 1, new THREE.Vector3(tp.x, this.planted[worst]!.y, tp.z), true);
  }

  private begin(h: StepHost, foot: 0 | 1, to: THREE.Vector3, settle: boolean): void {
    const from = this.planted[foot]!.clone();
    const dist = Math.hypot(to.x - from.x, to.z - from.z);
    // The hips follow the step: they end up between the feet.
    // (Tidying / turning steps don't move the hips: the feet come back under them.)
    const shift = new THREE.Vector3(to.x - from.x, 0, to.z - from.z).multiplyScalar(settle ? 0 : 0.5);
    this.step = {
      foot,
      from,
      to,
      t: 0,
      dur: settle ? 0.32 + dist * 0.25 : 0.2 + Math.min(0.14, dist * 0.2),
      lift: settle ? 0.045 : 0.06 + Math.min(0.04, dist * 0.06),
      anchorFrom: h.anchor.clone(),
      anchorTo: h.anchor.clone().add(shift),
      settle,
    };
    if (!settle) {
      this.steps++;
      this.total++;
    }
  }

  /**
   * After the animation is sampled: legs to the planted / swinging ankles (2-bone IK, knees forward),
   * written as exact position pins (`lock`) and rotation overrides, with fast blend half-lives (`hl`).
   */
  apply(h: StepHost, hl: Float32Array, lock: Uint8Array): void {
    if (!this.holding) return;
    const rag = h.rag;
    const fwd = _a.set(Math.sin(h.yaw), 0, Math.cos(h.yaw));
    const plan = rag.plan;
    for (const k of [0, 1] as const) {
      const th = THIGH[k]!,
        sh = SHIN[k]!,
        ft = FOOT[k]!;
      if (rag.severedFromRoot(sh)) continue;
      const A = _c.copy(this.planted[k]!);
      const st = this.step;
      if (st && st.foot === k) {
        const s = Math.min(1, st.t / st.dur);
        const e = s * s * (3 - 2 * s);
        A.lerpVectors(st.from, st.to, e);
        A.y += st.lift * Math.sin(Math.PI * s);
      }
      const H = rag.targetP[th]!;
      const a = plan.fits[sh]!.origin.distanceTo(plan.fits[th]!.origin);
      const b = plan.fits[ft]!.origin.distanceTo(plan.fits[sh]!.origin);
      const toA = _d.subVectors(A, H);
      let d = toA.length();
      if (d > (a + b) * 0.995) {
        // Out of reach: the hip is too high for that foot — drop the ankle along the line.
        d = (a + b) * 0.995;
        A.copy(H).addScaledVector(toA.normalize(), d);
        toA.subVectors(A, H);
      }
      const u = toA.normalize();
      const ca = Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d)));
      const pole = new THREE.Vector3().copy(fwd).addScaledVector(u, -fwd.dot(u));
      if (pole.lengthSq() < 1e-6) pole.set(0, 0, 1);
      pole.normalize();
      const K = new THREE.Vector3().copy(H).addScaledVector(u, a * ca).addScaledVector(pole, a * Math.sqrt(1 - ca * ca));
      rag.targetP[sh]!.copy(K);
      rag.targetP[ft]!.copy(A);
      this.aim(rag, th, _b.subVectors(K, H).normalize());
      this.aim(rag, sh, _b.subVectors(A, K).normalize());
      const ov = rag.override[ft]!;
      ov.q.copy(rag.targetW[ft]!);
      ov.w = 1;
      for (const i of [th, sh, ft]) {
        hl[i] = 0.025;
        lock[i] = 1;
      }
    }
  }

  /** Rotate a part's animated target so its bone points along `dir` (world), keeping its twist. */
  private aim(rag: Ragdoll, i: number, dir: THREE.Vector3): void {
    const fit = rag.plan.fits[i]!;
    const cur = _d.copy(fit.axis).applyQuaternion(rag.targetW[i]!);
    _q.setFromUnitVectors(cur, dir);
    const ov = rag.override[i]!;
    ov.q.copy(_q).multiply(rag.targetW[i]!);
    ov.w = 1;
  }
}

void PARTS;
