import * as THREE from 'three';

/**
 * How Windfall's people move. No recorded clips: every pose is worked out from what the body is doing, for the joints and
 * proportions of our own three sculpts. Feet are placed first and stay where they land; the hips ride over them; the spine
 * counters the hips; the head stays level. Space: the figure's own, metres, +z forward, +y up, +x its left.
 */
type V3 = THREE.Vector3;
type Quat = THREE.Quaternion;
const TAU = Math.PI * 2;
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** What sets one character's walk apart from another's. */
export interface Manner { stance: number; stride: number; bounce: number; sway: number; roll: number; lean: number; arms: number; heavy: number }
export const MANNERS: Manner[] = [
  // Kitewright: loose and springy, like someone used to catching the wind.
  { stance: 1, stride: 1, bounce: 1.1, sway: 1, roll: 1, lean: 0, arms: 1, heavy: 0.9 },
  // Marigold: narrow, quick steps with the hips leading.
  { stance: 0.78, stride: 0.93, bounce: 0.95, sway: 1.5, roll: 1.5, lean: -0.02, arms: 0.9, heavy: 0.75 },
  // Squallwarden: wide, low and heavy, shoulders rolling under the mantle.
  { stance: 1.28, stride: 1.05, bounce: 0.75, sway: 1.1, roll: 0.8, lean: 0.05, arms: 1.15, heavy: 1.3 },
];

/** Measured points of the gait at a few speeds, blended between. */
interface Key { v: number; cycle: number; duty: number; lift: number; heel: number; strike: number; bob: number; low: number; lean: number; twist: number; arm: number; width: number; front: number }
const KEYS: Key[] = [
  { v: 0.0, cycle: 0.9, duty: 0.70, lift: 0.05, heel: 0.30, strike: -0.10, bob: 0.006, low: 0.022, lean: 0.02, twist: 0.05, arm: 0.10, width: 0.105, front: 0.50 },
  { v: 1.7, cycle: 1.45, duty: 0.61, lift: 0.09, heel: 0.85, strike: -0.34, bob: 0.020, low: 0.026, lean: 0.03, twist: 0.12, arm: 0.42, width: 0.080, front: 0.50 },
  { v: 3.2, cycle: 2.10, duty: 0.42, lift: 0.20, heel: 0.95, strike: -0.20, bob: 0.030, low: 0.055, lean: 0.10, twist: 0.17, arm: 0.66, width: 0.066, front: 0.42 },
  { v: 4.6, cycle: 2.75, duty: 0.32, lift: 0.36, heel: 1.05, strike: -0.12, bob: 0.042, low: 0.075, lean: 0.21, twist: 0.23, arm: 0.86, width: 0.054, front: 0.38 },
  { v: 6.9, cycle: 3.75, duty: 0.235, lift: 0.52, heel: 1.20, strike: 0.10, bob: 0.050, low: 0.095, lean: 0.42, twist: 0.31, arm: 1.15, width: 0.044, front: 0.36 },
];
const CROUCHED: Key = { v: 2.5, cycle: 1.45, duty: 0.56, lift: 0.11, heel: 0.70, strike: -0.14, bob: 0.010, low: 0.335, lean: 0.50, twist: 0.13, arm: 0.35, width: 0.120, front: 0.56 };
const FIELDS = Object.keys(CROUCHED) as Array<keyof Key>;
function mix(out: Key, a: Key, b: Key, t: number): Key { for (const f of FIELDS) out[f] = lerp(a[f], b[f], t); return out; }

/** What the body is doing this frame. Speeds are along and across the way it faces. */
export interface Doing {
  fwd: number; side: number; vy: number; floor: boolean; crouch: boolean;
  mode: 'ground' | 'dive' | 'kite' | 'out' | 'ride';
  yaw: number; pitch: number;
  /** Chest held square to the sights. */
  aiming: number;
  /** How far the gun is held out past the right shoulder, where you can see it from behind. */
  show?: number;
  /** −1…1: how far through a swing of the hook, + wound up. */
  swing: number;
  sprint: boolean;
  /** Height of the ground at a point in the figure's space, relative to its feet; null to assume flat. */
  floorAt: ((x: number, z: number) => number) | null;
  /** In the air: −1…1 to its right, and how steeply it dives (0…1). */
  steer?: number; steep?: number;
  /** 0…1: curled up for a roll or a somersault; down on one hip in a slide. */
  tuck?: number; slide?: number;
  /** 0…1: winded, down on hands and knees; half way is upright on the knees. */
  low?: number;
  /** Seated: which way the knees point against the way the body faces. */
  knees?: number;
  /** A turn for the crowd (1 wave, 2 jig, 3 bow, 4 cheer) and how long it has been going. */
  emote?: number; et?: number;
}
interface Foot { at: V3; pitch: number; yaw: number; down: number }
interface Bone { b: THREE.Bone; q: Quat; p: V3; parent: string }

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const e = new THREE.Euler(), q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
const a0 = new THREE.Vector3(), a1 = new THREE.Vector3(), a2 = new THREE.Vector3(), a3 = new THREE.Vector3(), a4 = new THREE.Vector3(), a5 = new THREE.Vector3();
const KNEE = new THREE.Vector3(), SHIN = new THREE.Vector3(), POLE = new THREE.Vector3(), FWD = new THREE.Vector3(0, 0, 1), Q = new THREE.Quaternion();
const mA = new THREE.Matrix4(), mB = new THREE.Matrix4();
/** Turn from pitch (forward positive), yaw (to its left positive) and roll (towards its right shoulder down positive). */
const turn = (out: Quat, pitch: number, yaw: number, roll: number) => out.setFromEuler(e.set(pitch, yaw, roll, 'YXZ'));
function frame(out: THREE.Matrix4, along: V3, pole: V3): THREE.Matrix4 {
  a3.copy(along).normalize();
  a4.copy(pole).addScaledVector(a3, -pole.dot(a3)).normalize();
  return out.makeBasis(a5.crossVectors(a3, a4), a3, a4);
}

/** Ankle above the sole, and the sole's heel and ball ahead of the ankle. */
const ANKLE = 0.1, BALL = 0.125, HEEL = -0.055;

export class Gait {
  /** 0…1 through a full stride; the left foot lands at 0. */
  phase = Math.random();
  /** 0…1: how much of the pose is stride rather than standing. */
  moving = 0;
  crouch = 0;
  /** Seconds off the ground, and how strongly the last landing is still being absorbed. */
  air = 0;
  drop = 0;
  /** Chest turn and tilt after everything, for whoever poses the arms. */
  readonly chest = new THREE.Quaternion();
  readonly key: Key = { ...KEYS[0]! };
  /** Swings from −1 to 1 with the arms: + is right arm forward. */
  armSwing = 0;
  private dropV = 0;
  private bones = new Map<string, Bone>();
  private hip: Record<'L' | 'R', V3> = { L: new THREE.Vector3(), R: new THREE.Vector3() };
  private knee: Record<'L' | 'R', V3> = { L: new THREE.Vector3(), R: new THREE.Vector3() };
  private foot: Record<'L' | 'R', V3> = { L: new THREE.Vector3(), R: new THREE.Vector3() };
  /** Rest directions of thigh and shin, undone before a new one is applied. */
  private rest = new Map<string, Quat>();
  private L1 = 0.43; private L2 = 0.43;
  private feet: Record<'L' | 'R', Foot> = { L: { at: new THREE.Vector3(), pitch: 0, yaw: 0, down: 1 }, R: { at: new THREE.Vector3(), pitch: 0, yaw: 0, down: 1 } };
  private vf = 0; private vs = 0; private t = Math.random() * 20;
  private wasFloor = true; private lastVy = 0;
  private hipsYaw = 0; private back = 0; private short = 1;
  private turnFrom = 0; private turnT = 1; private planted: number | null = null;
  private lean = 0; private bank = 0; private lastF = 0; private lastS = 0;
  private lead = 1; private jumpRun = 0; private airK = 0; private away = 0; private outT = 0;
  private body = new THREE.Vector3(); private bodyTurn = new THREE.Quaternion();
  private sink = 0;
  private sit = 0; private tuck = 0; private slide = 0; private steer = 0; private steep = 0; private show = 0;
  /** How far down on all fours it is, for whoever poses the arms. */
  low = 0;
  /** Chest knocked about by blows: pitch and roll on a spring. */
  readonly jolt = { x: 0, z: 0, vx: 0, vz: 0 };
  private world = new Map<string, Quat>();
  private key2: Key = { ...KEYS[0]! };

  /** `root` in its bind pose; bones by name without dots. */
  constructor(root: THREE.Object3D, bones: Record<string, THREE.Bone>, readonly manner: Manner) {
    root.updateMatrixWorld(true);
    mA.copy(root.matrixWorld).invert();
    const names = ['Root', 'Body', 'Hips', 'Abdomen', 'Torso', 'Chest', 'Neck', 'Head', 'UpperLegL', 'LowerLegL', 'FootL', 'UpperLegR', 'LowerLegR', 'FootR'];
    for (const n of names) {
      const b = bones[n]!, p = new THREE.Vector3(), q = new THREE.Quaternion();
      mB.multiplyMatrices(mA, b.matrixWorld).decompose(p, q, a0);
      this.bones.set(n, { b, q, p, parent: (b.parent as THREE.Bone).name });
      this.world.set(n, new THREE.Quaternion());
    }
    for (const s of ['L', 'R'] as const) {
      const k = s === 'L' ? 1 : -1;
      this.hip[s].copy(this.bones.get(`UpperLeg${s}`)!.p);
      this.knee[s].copy(this.bones.get(`LowerLeg${s}`)!.p);
      this.foot[s].set(0.122 * k, ANKLE, -0.012);
      this.L1 = this.hip[s].distanceTo(this.knee[s]);
      this.L2 = this.knee[s].distanceTo(this.foot[s]);
      for (const [n, a, b] of [[`UpperLeg${s}`, this.hip[s], this.knee[s]], [`LowerLeg${s}`, this.knee[s], this.foot[s]]] as const) this.rest.set(n, new THREE.Quaternion().setFromRotationMatrix(frame(mA, new THREE.Vector3().subVectors(b, a), FWD)).invert());
    }
  }

  /** Where the ankle goes when the foot is tipped about its heel or its ball. */
  private place(f: Foot, x: number, y: number, z: number, pitch: number, yaw: number): void {
    // The boot is stiff, so it rolls on from its ball to its toe.
    const p = pitch > 0 ? BALL + 0.075 * smooth(0.15, 1.0, pitch) : HEEL, c = Math.cos(pitch), s = Math.sin(pitch), up = ANKLE * c + p * s, fw = p + ANKLE * s - p * c;
    f.at.set(x + Math.sin(yaw) * fw, y + up, z + Math.cos(yaw) * fw);
    f.pitch = pitch; f.yaw = yaw;
  }

  update(d: Doing, dt: number): void {
    const m = this.manner, k = this.key;
    this.t += dt;
    const ease = (r: number) => 1 - Math.exp(-dt * r);
    // ---- the state of motion
    this.vf += (d.fwd - this.vf) * ease(16); this.vs += (d.side - this.vs) * ease(16);
    const speed = Math.hypot(this.vf, this.vs), want = Math.hypot(d.fwd, d.side);
    this.crouch += ((d.crouch ? 1 : 0) - this.crouch) * ease(11);
    this.moving += ((d.mode === 'ground' && want > 0.35 ? 1 : 0) - this.moving) * ease(want > 0.35 ? 12 : 9);
    const land = d.floor && !this.wasFloor && d.mode === 'ground';
    if (land) this.dropV += clamp(-this.lastVy / 15) * 3.1 * m.heavy * (speed > 3 ? 0.62 : 1);
    if (!d.floor && this.wasFloor && d.mode === 'ground') { this.lead = this.phase < 0.5 ? 1 : -1; this.jumpRun = clamp(speed / 4.6); this.air = 0; }
    this.wasFloor = d.floor; this.lastVy = d.vy;
    this.air = d.floor || d.mode !== 'ground' ? 0 : this.air + dt;
    // Steps down a kerb are not jumps: the air pose waits until a push or a real drop.
    const flying = d.mode === 'ground' && !d.floor && (d.vy > 1.5 || this.air > 0.12);
    this.airK += ((flying ? 1 : 0) - this.airK) * ease(flying ? 20 : 16);
    // Landing sinks the hips on a damped spring.
    this.dropV += (-this.drop * 190 - this.dropV * 21) * dt; this.drop = clamp(this.drop + this.dropV * dt, -0.05, 0.42);
    const accel = (this.vf - this.lastF) / Math.max(dt, 1e-3), turnA = (this.vs - this.lastS) / Math.max(dt, 1e-3); this.lastF = this.vf; this.lastS = this.vs;
    this.lean += (clamp(accel * 0.011, -0.22, 0.20) - this.lean) * ease(7); this.bank += (clamp(turnA * 0.010 + this.vs * 0.012, -0.16, 0.16) - this.bank) * ease(7);
    this.away += ((d.mode === 'dive' || d.mode === 'kite' ? 1 : 0) - this.away) * ease(6);
    this.sit += ((d.mode === 'ride' ? 1 : 0) - this.sit) * ease(12);
    this.tuck += ((d.tuck ?? 0) - this.tuck) * ease(22); this.slide += ((d.slide ?? 0) - this.slide) * ease(d.slide ? 16 : 11);
    this.steer += ((d.steer ?? 0) - this.steer) * ease(5); this.steep += ((d.steep ?? 0) - this.steep) * ease(4);
    this.show += ((d.emote ? 1 : 0) - this.show) * ease(9);
    this.low += ((d.low ?? 0) - this.low) * ease(d.low ? 6.5 : 5); if (this.low < 0.001) this.low = 0;
    const j = this.jolt, h = Math.min(dt, 0.03);
    j.vx += (-j.x * 230 - j.vx * 17) * h; j.vz += (-j.z * 230 - j.vz * 17) * h; j.x += j.vx * h; j.z += j.vz * h;
    const { sit, tuck, slide, steer, steep, show, low } = this, em = d.emote ?? 0, et = d.et ?? 0;

    // ---- which gait
    let i = 0; while (i < KEYS.length - 2 && speed > KEYS[i + 1]!.v) i++;
    mix(k, KEYS[i]!, KEYS[i + 1]!, clamp((speed - KEYS[i]!.v) / (KEYS[i + 1]!.v - KEYS[i]!.v)));
    if (this.crouch > 0.001) mix(k, Object.assign(this.key2, k), CROUCHED, this.crouch);
    const cycle = k.cycle * m.stride * (this.crouch > 0.5 ? clamp(0.55 + speed / 5.5, 0.6, 1) : 1) * this.short * (1 - 0.30 * low);
    if (d.floor || !flying) this.phase = (this.phase + (speed * dt) / cycle) % 1;

    // ---- which way the legs point: along the run up to a side-step, then backwards
    const way = speed > 0.2 ? Math.atan2(-this.vs, this.vf) : 0;
    if (Math.abs(way) > 1.92) this.back = 1; else if (Math.abs(way) < 1.7) this.back = 0;
    const face = this.back ? wrap(way + Math.PI) : way;
    // Backwards and sideways take shorter, quicker steps.
    this.short += ((this.back ? 0.66 : 1 - 0.26 * Math.abs(Math.sin(way))) - this.short) * ease(8);
    this.hipsYaw += wrap(clamp(face, -1.0, 1.0) * 0.86 * this.moving - this.hipsYaw) * ease(11);
    const dirX = speed > 0.05 ? -this.vs / speed : 0, dirZ = speed > 0.05 ? this.vf / speed : 1;

    // ---- standing still: feet stay planted while the body turns, then step round one after the other
    if (this.planted === null || this.moving > 0.5 || !d.floor) this.planted = d.yaw;
    if (this.turnT >= 1) { this.turnFrom = wrap(this.planted - d.yaw); if (Math.abs(this.turnFrom) > 0.62) this.turnT = 0; }
    // Which foot leads round depends on which way the body went.
    const round = (s: 'L' | 'R') => (this.turnT >= 1 ? 0 : clamp(this.turnT * 2 - ((s === 'L') === this.turnFrom > 0 ? 1 : 0)));
    if (this.turnT < 1) { this.turnT = Math.min(1, this.turnT + dt * 2.6); if (this.turnT >= 1) { this.planted = d.yaw; this.turnFrom = 0; } }
    const off = this.turnFrom * (1 - smooth(0, 1, this.turnT < 1 ? this.turnT : 0));
    const still = 1 - this.moving, breath = Math.sin(this.t * 1.7), shift = Math.sin(this.t * 0.37) * 0.6 + Math.sin(this.t * 0.23 + 1) * 0.4;

    // ---- feet
    let reach = 1e9;
    for (const s of ['L', 'R'] as const) {
      const f = this.feet[s], sg = s === 'L' ? 1 : -1, ph = (this.phase + (s === 'L' ? 0 : 0.5)) % 1;
      // The stride, as a path along the direction of travel. Backwards is the same path run in reverse.
      const u = this.back ? 1 - ph : ph, duty = k.duty, span = cycle * duty, front = span * k.front, rear = front - span;
      let along: number, high = 0, tip: number, down: number;
      if (u < duty) {
        const t = u / duty; along = front - span * t; down = 1;
        tip = t < 0.2 ? k.strike * (1 - smooth(0, 0.2, t)) : k.heel * smooth(0.50, 1.02, t) ** 1.25;
      } else {
        const t = (u - duty) / (1 - duty), h = t * t, c = h * t, pull = (-span * (1 - duty)) / duty * 0.55;
        // Leaves the ground still travelling back, swings through, and is already coming back when it lands.
        along = (2 * c - 3 * h + 1) * rear + (c - 2 * h + t) * pull + (-2 * c + 3 * h) * front + (c - h) * pull; down = 0;
        high = k.lift * (this.back ? 0.62 : 1) * Math.sin(Math.PI * Math.pow(t, 0.78)) ** 1.25 + 0.10 * clamp((speed - 3.5) / 3.4) * Math.exp(-((t - 0.70) ** 2) / 0.02);
        tip = lerp(lerp(k.heel, k.heel + 0.42 * clamp(speed / 5), smooth(0, 0.28, t)), k.strike - 0.10, smooth(0.30, 0.82, t)); tip = lerp(tip, k.strike, smooth(0.86, 1, t));
      }
      if (this.back) tip *= tip > 0 ? 0.75 : 0.4;
      const w = k.width * m.stance * sg, gx = w + dirX * along, gz = dirZ * along - 0.012, gy = this.hipsYaw + 0.10 * sg;
      // Standing: feet a little apart, one slightly ahead; crouched, the front foot flat and the back one up on its ball.
      const c = this.crouch, ix = (0.125 + 0.05 * c) * m.stance * sg, iz = (s === 'L' ? 0.085 : -0.105) + c * (s === 'L' ? 0.20 : -0.24), it = s === 'R' ? 0.72 * c : 0, rt = round(s), own = this.turnFrom * (1 - smooth(0, 1, rt)), iy = (s === 'L' ? 0.16 : -0.30) + own;
      const cs = Math.cos(own), sn = Math.sin(own), sx = ix * cs + iz * sn, sz = iz * cs - ix * sn, step = Math.sin(Math.PI * rt) * 0.07;
      const mv = smooth(0, 1, this.moving), x = lerp(sx, gx, mv), z = lerp(sz, gz, mv);
      const lay = d.floorAt && this.airK < 0.5 && !this.away ? clamp(d.floorAt(x, z), -0.42, 0.42) : 0;
      this.place(f, x, lay + lerp(step, high, mv), z, lerp(it, tip, mv), lerp(iy, gy, mv));
      f.down = lerp(1, down, mv);
      // Off the ground: push off, tuck, then reach for the landing.
      if (this.airK > 0.001) {
        const run = this.jumpRun, first = sg === this.lead, up = clamp(d.vy / 7.4, -1, 1), rise = smooth(0.15, 0.95, up), fall = smooth(-0.05, -0.75, up), hang = 1 - rise - fall;
        const sy = (0.02 * rise + 0.30 * hang + 0.05 * fall), szz = -0.10 * rise + 0.02 * hang + 0.07 * fall, sp = 0.95 * rise + 0.70 * hang + 0.05 * fall;
        const ry = first ? 0.46 * rise + 0.42 * hang + 0.13 * fall : 0.03 * rise + 0.42 * hang + 0.20 * fall, rz = first ? 0.30 * rise + 0.27 * hang + 0.25 * fall : -0.50 * rise - 0.40 * hang - 0.16 * fall, rp = first ? 0.20 * rise + 0.15 * hang - 0.14 * fall : 1.15 * rise + 1.10 * hang + 0.45 * fall;
        const q = this.airK, px = 0.115 * sg * m.stance + this.vs * -0.01;
        f.at.lerp(a0.set(px, ANKLE + lerp(sy, ry, run), lerp(szz, rz, run) * (this.back ? -0.5 : 1)), q); f.pitch = lerp(f.pitch, lerp(sp, rp, run), q); f.yaw = lerp(f.yaw, this.hipsYaw * 0.6 + 0.12 * sg, q); f.down *= 1 - q;
      }
      if (this.away > 0.001) {
        const kite = d.mode === 'kite', q = this.away, sw = Math.sin(this.t * 2.1 + sg) * 0.05;
        // Under the kite the legs trail behind the turn, one after the other; in a dive they spread, or close up when it steepens.
        if (kite) { const kick = Math.sin(this.t * 3.1 + sg * 1.4) * 0.05, trail = steer * 0.30; a0.set(0.13 * sg + trail * (sg * steer > 0 ? 1.15 : 0.75), 0.17 + (s === 'L' ? 0.12 : 0) + Math.abs(trail) * (sg * steer > 0 ? 0.42 : 0.12) + kick * 0.5, (s === 'L' ? 0.12 : -0.22) - clamp(this.vf, -6, 18) * 0.012 + sw + kick); }
        else a0.set(lerp(0.30, 0.10, steep) * sg + steer * 0.10, lerp(0.30, 0.10, steep) + sw * 0.5 + (sg * steer < 0 ? Math.abs(steer) * 0.22 : 0), lerp(-0.36, -0.10, steep) + sw * (1 - steep * 0.5));
        f.at.lerp(a0, q); f.pitch = lerp(f.pitch, kite ? 0.75 : 1.25, q); f.yaw = lerp(f.yaw, 0.15 * sg, q); f.down *= 1 - q;
      }
      if (sit > 0.001) {
        // Seated, knees up, feet on the boards; the knees keep facing forward while the body turns.
        const w = d.knees ?? 0, cs = Math.cos(w), sn = Math.sin(w), fx = 0.12 * sg, fz = 0.40;
        f.at.lerp(a0.set(fx * cs + fz * sn, ANKLE + 0.01, fz * cs - fx * sn), sit); f.pitch = lerp(f.pitch, -0.12, sit); f.yaw = lerp(f.yaw, w + 0.12 * sg, sit); f.down *= 1 - sit;
      }
      if (slide > 0.001) {
        const lead = s === 'L';
        f.at.lerp(a0.set(lead ? 0.13 : -0.17, lead ? 0.17 : 0.13, lead ? 0.74 : 0.10), slide); f.pitch = lerp(f.pitch, lead ? -0.55 : 1.0, slide); f.yaw = lerp(f.yaw, lead ? 0.1 : -0.7, slide); f.down *= 1 - slide;
      }
      if (low > 0.001) {
        // On the knees, toes under: each leg drawn up in turn as it crawls.
        const w = TAU * this.phase + (s === 'L' ? 0 : Math.PI), on = this.moving, k = smooth(0, 0.45, low);
        f.at.lerp(a0.set(0.13 * sg, 0.205 + Math.max(0, Math.cos(w)) * 0.03 * on, lerp(-0.44, -0.60, smooth(0.5, 1, low)) + Math.sin(w) * 0.15 * on), k);
        f.pitch = lerp(f.pitch, 1.02, k); f.yaw = lerp(f.yaw, 0.10 * sg, k); f.down *= 1 - k;
      }
      if (tuck > 0.001) { f.at.lerp(a0.set(0.12 * sg, 0.44, 0.20), tuck); f.pitch = lerp(f.pitch, 0.5, tuck); f.down *= 1 - tuck; }
      if (show > 0.001) {
        // Two hops to each side for the jig; a bow puts one foot back; a cheer bounces on both.
        const bt = (et * 2.7) % 1, bar = Math.floor(et * 2.7), out = (bar % 2 ? 1 : -1) === sg, hop = Math.sin(bt * Math.PI);
        if (em === 2) { f.at.y += show * (out ? hop * 0.22 : hop * 0.05); f.at.z += show * (out ? hop * 0.26 : -hop * 0.05); f.at.x += show * sg * (out ? hop * 0.10 : 0.02); f.pitch += show * (out ? -hop * 0.5 : hop * 0.35); f.yaw += show * sg * 0.25; }
        if (em === 3 && s === 'R') { const k = show * smooth(0, 0.35, et % 3) * (1 - smooth(1.7, 2.2, et % 3)); f.at.z -= 0.30 * k; f.at.x -= 0.04 * k; f.at.y += 0.045 * k; f.pitch += 0.55 * k; }
        if (em === 4) { const up = Math.max(0, Math.sin(et * 8.4)); f.at.y += show * up * 0.17; f.pitch += show * up * 0.8; }
      }
      if (f.down > 0.4) { const flat = Math.hypot(f.at.x - this.hip[s].x * 0.8, f.at.z), full = (this.L1 + this.L2) * 0.992; reach = Math.min(reach, f.at.y + Math.sqrt(Math.max(0.05, full * full - flat * flat))); }
    }

    // ---- hips: ride the stance leg, drop with the knees, swing with the stride
    const run = clamp((speed - 2.4) / 1.6), beat = Math.cos(TAU * 2 * (this.phase - k.duty * 0.5)), wide = Math.cos(TAU * (this.phase - k.duty * 0.5));
    const mv = this.moving * (1 - this.airK);
    let y = -lerp(0.022, k.low, mv) - (this.crouch * 0.405) * (1 - mv) + lerp(1, -1, run) * k.bob * m.bounce * beat * mv + still * breath * 0.0025 - this.drop * (1 - 0.35 * this.crouch) - 0.05 * this.airK * (1 - clamp(d.vy / 7.4));
    const top = reach < 1e8 ? reach - this.hip.L.y : 1;
    this.sink += (clamp(top - y, -0.10 - 0.1 * this.crouch, 0) - this.sink) * ease(top < y ? 40 : 14);
    y = Math.max(y + this.sink * (1 - this.airK) * (1 - this.away), -0.62) * (1 - this.away) - 0.02 * this.away;
    y = lerp(lerp(lerp(y, -0.50, sit), -0.66, slide), -0.40, tuck);
    const beat2 = Math.sin(((et * 2.7) % 1) * Math.PI);
    if (show > 0.001) y += show * (em === 2 ? beat2 * 0.05 - 0.07 : em === 4 ? Math.max(0, Math.sin(et * 8.4)) * 0.17 - Math.max(0, -Math.sin(et * 8.4)) * 0.07 : 0);
    const swayX = wide * 0.022 * m.sway * mv * (1 - 0.55 * run) + shift * 0.018 * m.sway * still * (1 - this.crouch) + 0.02 * this.crouch * still;
    const hipTwist = -Math.cos(TAU * this.phase) * k.twist * 0.55 * (this.back ? -0.6 : 1) * mv, hipRoll = wide * 0.060 * m.roll * mv + shift * 0.035 * m.roll * still * (1 - this.crouch);
    const lean = (k.lean + m.lean * (0.4 + 0.6 * mv)) * lerp(this.crouch, 1, mv) * (this.back ? -0.35 : Math.cos(way) * 0.75 + 0.25) + this.lean * (1 - 0.6 * d.aiming);
    const bow = em === 3 ? show * smooth(0.05, 0.45, et % 3) * (1 - smooth(1.5, 2.1, et % 3)) : 0, jig = em === 2 ? show : 0, wig = Math.sin(et * 2.7 * Math.PI);
    this.body.set(swayX + jig * wig * 0.045, y, (-0.05 * this.crouch - 0.10 * this.drop + 0.01 * mv) * (1 - sit) * (1 - slide) - 0.06 * bow);
    turn(this.bodyTurn, lean * 0.42 + this.crouch * 0.10 * (1 - sit) * (1 - slide) + this.drop * 0.25 - 0.16 * this.airK * clamp(-d.vy / 7) - 0.42 * slide + 0.55 * tuck + 0.45 * bow - 0.10 * sit, this.hipsYaw * 0.62 + hipTwist + off * 0.45 * still + jig * wig * 0.30 + (d.knees ?? 0) * 0.45 * sit + 0.25 * slide, hipRoll + this.bank * 0.5 - this.away * steer * 0.14 + jig * wig * 0.10);

    // ---- spine: the chest answers the hips; the head looks where you look
    const calm = 1 - 0.72 * d.aiming, counter = Math.cos(TAU * this.phase) * k.twist * calm * (this.back ? -0.6 : 1) * mv, pitch = d.pitch * (1 - this.away);
    turn(this.chest, lean + this.crouch * lerp(0.50, 0.16, mv) * (1 - 0.25 * d.aiming) * (1 - sit) * (1 - slide) * (1 - tuck) - pitch * 0.62 + this.drop * 1.0 + 0.10 * this.airK * clamp(d.vy / 7.4) + 0.12 * this.airK * clamp(-d.vy / 9) + breath * 0.010 * still + Math.cos(TAU * 2 * this.phase) * 0.018 * mv - 0.26 * Math.min(0, d.swing) - 0.10 * Math.max(0, d.swing) - 0.34 * slide * (1 - 0.7 * d.aiming) + 1.05 * tuck + 0.95 * bow + j.x,
      counter + d.swing * -0.50 + d.aiming * -0.14 - (d.show ?? 0) * 0.40 - jig * wig * 0.22 + this.away * steer * -0.18, this.bank - wide * 0.032 * m.roll * mv * calm - shift * 0.02 * still + j.z + this.away * steer * 0.20 - jig * wig * 0.12);
    const swim = this.away * (d.mode === 'kite' ? 0.05 : -0.16);
    this.chest.multiply(turn(q0, swim, 0, 0));
    turn(q2, -pitch * 0.92 + this.crouch * 0.05 + this.drop * 0.35 - this.away * (d.mode === 'dive' ? lerp(0.75, 0.30, steep) : 0.10) + 0.75 * tuck + 0.55 * bow + 0.10 * slide + j.x * 0.6 + Math.cos(TAU * 2 * this.phase + 0.6) * 0.012 * mv, this.hipsYaw * 0.05 + shift * 0.06 * still * (1 - d.aiming) - this.away * steer * 0.42, this.bank * 0.35 + this.away * steer * 0.16 + jig * wig * 0.12 + d.aiming * 0.07);
    this.armSwing = Math.cos(TAU * this.phase) * (this.back ? -0.5 : 1);

    if (low > 0.001) {
      // Fighting for breath: the back heaves; a touch more upright when still, with the weight on the heels.
      const heave = Math.sin(this.t * 4.3), on = this.moving, k = smooth(0, 0.45, low), deep = smooth(0.5, 1, low), rock = Math.sin(TAU * this.phase) * on;
      this.body.lerp(a0.set(rock * 0.025, lerp(-0.42, lerp(-0.485, -0.455, on), deep) + heave * 0.007, lerp(-0.10, lerp(-0.32, -0.24, on), deep)), k);
      this.bodyTurn.slerp(turn(q0, lerp(0.05, lerp(1.02, 1.18, on), deep), rock * 0.13, rock * 0.07), k);
      this.chest.slerp(turn(q0, lerp(0.22, lerp(1.24, 1.34, on), deep) + heave * 0.035 + j.x, -rock * 0.16 + (1 - on) * 0.16 * deep, j.z - rock * 0.05), k);
      q2.slerp(turn(q0, lerp(0.10, lerp(0.95, 0.50, on), deep) - pitch * 0.4 + heave * 0.05, (1 - on) * 0.10, rock * 0.04), k);
    }

    // ---- knocked out: the knees go, then over backwards
    if (d.mode === 'out') this.fallDown(dt); else this.outT = 0;

    this.world.get('Root')!.copy(this.bones.get('Root')!.q);
    this.set('Body', this.bodyTurn);
    const B = this.bones.get('Body')!, R = this.bones.get('Root')!;
    B.b.position.copy(a0.copy(B.p).add(this.body).sub(R.p)).applyQuaternion(q0.copy(R.q).invert());
    this.set('Hips', this.bodyTurn);
    this.set('Abdomen', q0.copy(this.bodyTurn).slerp(this.chest, 0.36));
    this.set('Torso', q0.copy(this.bodyTurn).slerp(this.chest, 0.74));
    this.set('Chest', this.chest);
    this.set('Neck', q0.copy(this.chest).slerp(q2, 0.5));
    this.set('Head', q2);
    this.leg('L'); this.leg('R');
  }
  private fallDown(dt: number): void {
    this.outT += dt;
    const t = this.outT, buckle = smooth(0, 0.30, t), over = smooth(0.22, 0.78, t), rest = smooth(0.62, 0.95, t), settle = over - 0.05 * Math.sin(clamp((t - 0.78) / 0.3) * Math.PI);
    this.body.set(0, -0.36 * buckle - 0.31 * over, -0.06 * buckle - 0.34 * over);
    turn(this.bodyTurn, 0.25 * buckle * (1 - over) - 1.46 * settle, 0.12 * over, 0.05 * over);
    turn(this.chest, 0.55 * buckle * (1 - over) - 1.50 * settle, 0.22 * over, -0.10 * over);
    turn(q2, 0.75 * buckle * (1 - over) - 1.36 * settle, 0.55 * over, 0.12 * over);
    const L = this.feet.L, R = this.feet.R;
    a0.set(0.17, 0.10 + 0.02 * rest, 0.10 + 0.46 * over); L.at.lerp(a0, buckle); L.pitch = lerp(0, -1.15, rest); L.yaw = 0.35;
    a0.set(-0.16, 0.10, -0.10 + 0.26 * over); R.at.lerp(a0, buckle); R.pitch = lerp(0.5 * buckle, -0.05, rest); R.yaw = -0.40;
  }
  /** Turn one bone to face `d` away from its rest pose, in the figure's space. */
  private set(name: string, d: Quat): void {
    const n = this.bones.get(name)!, w = this.world.get(name)!.copy(d).multiply(n.q), p = this.world.get(n.parent)!;
    n.b.quaternion.copy(q1.copy(p).invert()).multiply(w);
  }
  private leg(s: 'L' | 'R'): void {
    const f = this.feet[s], sg = s === 'L' ? 1 : -1, body = this.bones.get('Body')!, foot = this.bones.get(`Foot${s}`)!, root = this.bones.get('Root')!;
    const hip = a0.copy(this.hip[s]).sub(body.p).applyQuaternion(this.bodyTurn).add(body.p).add(this.body), to = a1.copy(f.at).sub(hip);
    // Bend at the knee just enough to reach, never quite straight.
    const full = (this.L1 + this.L2) * 0.997, len = clamp(to.length(), 0.18, full);
    to.normalize();
    const c = clamp((this.L1 ** 2 + len ** 2 - this.L2 ** 2) / (2 * this.L1 * len), -1, 1), out = Math.sqrt(1 - c * c);
    // Knees point where the feet do, a touch outwards.
    const pole = a2.set(Math.sin(f.yaw * 0.7 + this.hipsYaw * 0.3) + 0.12 * sg * (0.4 + this.crouch), 0.12, Math.cos(f.yaw * 0.7)).normalize().addScaledVector(to, -a2.dot(to)).normalize();
    const kx = to.x * c + pole.x * out, ky = to.y * c + pole.y * out, kz = to.z * c + pole.z * out, thigh = KNEE.set(kx, ky, kz), shin = SHIN.copy(to).multiplyScalar(len).addScaledVector(thigh, -this.L1).normalize(), P = POLE.copy(pole);
    this.set(`UpperLeg${s}`, Q.setFromRotationMatrix(frame(mA, thigh, P)).multiply(this.rest.get(`UpperLeg${s}`)!));
    this.set(`LowerLeg${s}`, Q.setFromRotationMatrix(frame(mA, shin, P)).multiply(this.rest.get(`LowerLeg${s}`)!));
    // The foot hangs off the root, so it is carried to wherever the shin really ends.
    const end = a1.copy(hip).addScaledVector(thigh, this.L1).addScaledVector(shin, this.L2);
    Q.setFromAxisAngle(Y, f.yaw).multiply(q0.setFromAxisAngle(X, f.pitch));
    this.set(`Foot${s}`, Q);
    foot.b.position.copy(a3.copy(foot.p).sub(this.foot[s]).applyQuaternion(Q).add(end).sub(root.p)).applyQuaternion(q0.copy(root.q).invert());
  }
}
