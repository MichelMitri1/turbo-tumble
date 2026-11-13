import { ARM, turn, type LiveArm, type V3 } from '../sim/arm';

/**
 * Phone-only arm: from the racket's angle alone, where your arm must be — with the full freedom of a
 * real arm. The racket and arm swing as one, so the hand goes the way the racket points: overhead for
 * a smash, out wide and back for a big forehand, across the body for a backhand, low for a pick-up —
 * reaching further the further you swing from the ready position. A two-bone IK places the elbow
 * (down and out, as an elbow sits). Every piece is continuous over all directions: there's nowhere
 * the arm can stick or flip.
 */
const unit3 = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Ready position: racket forward and a little up. */
const REST_DIR: V3 = unit3([0, 0.45, 1]);

/**
 * `armDir`: where the *arm* points (see Wrist) — the racket's own direction minus what the wrist
 * takes up. The hand is placed from it; the racket keeps its own exact angle in the hand.
 */
export function armModel(dir: V3, normal: V3, hand: 1 | 2, len?: [number, number], armDir: V3 = dir): LiveArm {
  const side = hand === 2 ? -1 : 1;
  const racketDir = dir;
  dir = armDir;
  const l1 = len?.[0] ?? ARM.upper;
  const l2 = len?.[1] ?? ARM.fore;
  // Shoulders turn with the racket: out to your racket side turns them back, across turns them through
  // (asin of the sideways part: smooth everywhere, no flip when the racket points straight back).
  const yaw = Math.max(-1.15, Math.min(1.15, 0.85 * Math.asin(Math.max(-1, Math.min(1, dir[0])))));
  const [sr, sf] = turn(ARM.shoulder.r * side, ARM.shoulder.f, yaw);
  const S: V3 = [sr, ARM.shoulder.u, sf];
  // Where the hand goes: mostly the racket's way (anchored a little towards the ready hand, in front of
  // the hip), further out the further from ready — a stretch for the big swings.
  const restHand = unit3([0.22 * side, -0.62, 0.75]);
  const dev = (1 - dot(dir, REST_DIR)) / 2;
  // Near ready the hand stays relaxed (waist height); the bigger the swing, the more it goes with the racket.
  const wd = 0.3 + 0.55 * smoothstep(0.02, 0.4, dev);
  const hdir = unit3([dir[0] * wd + restHand[0] * (1 - wd), dir[1] * wd + restHand[1] * (1 - wd), dir[2] * wd + restHand[2] * (1 - wd)]);
  const reach = (l1 + l2) * (0.7 + 0.28 * smoothstep(0.02, 0.45, dev));
  const { upper, fore } = solveArm(S, [S[0] + hdir[0] * reach, S[1] + hdir[1] * reach, S[2] + hdir[2] * reach], l1, l2, unit3([0.85 * side, -0.75, -0.35]));
  return { side: hand, yaw, upper, fore, dir: racketDir, normal, vel: [0, 0, 0], len };
}

/**
 * Two-bone IK: upper-arm and forearm directions putting the wrist at `H` from the shoulder `S`, the
 * elbow in the plane of the arm and `pole` (a second pole takes over smoothly where the first lines up
 * with the arm, so it never flips).
 */
export function solveArm(S: V3, H: V3, l1: number, l2: number, pole: V3): { upper: V3; fore: V3 } {
  const toH: V3 = [H[0] - S[0], H[1] - S[1], H[2] - S[2]];
  const dist = Math.hypot(...toH) || 1e-6;
  const u: V3 = [toH[0] / dist, toH[1] / dist, toH[2] / dist];
  const d = Math.max(Math.abs(l1 - l2) + 1e-3, Math.min(l1 + l2 - 1e-3, dist));
  const proj = (p: V3): V3 => {
    const k = dot(p, u);
    return [p[0] - u[0] * k, p[1] - u[1] * k, p[2] - u[2] * k];
  };
  const p1 = proj(unit3(pole));
  const p2 = proj(unit3([0, -0.6, -1]));
  const w = smoothstep(0.08, 0.3, Math.hypot(...p1));
  const perp = unit3([p1[0] * w + p2[0] * (1 - w), p1[1] * w + p2[1] * (1 - w), p1[2] * w + p2[2] * (1 - w)]);
  const cosA = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const sinA = Math.sqrt(1 - cosA * cosA);
  const E: V3 = [S[0] + u[0] * l1 * cosA + perp[0] * l1 * sinA, S[1] + u[1] * l1 * cosA + perp[1] * l1 * sinA, S[2] + u[2] * l1 * cosA + perp[2] * l1 * sinA];
  const Hd: V3 = [S[0] + u[0] * d, S[1] + u[1] * d, S[2] + u[2] * d];
  return { upper: unit3([E[0] - S[0], E[1] - S[1], E[2] - S[2]]), fore: unit3([Hd[0] - E[0], Hd[1] - E[1], Hd[2] - E[2]]) };
}

/**
 * The wrist: a real one takes up the small turns of the racket on its own (a flick, laying the racket
 * back, closing the face) — the arm doesn't move for those. Only past what the wrist can comfortably
 * do (~30°) does the racket drag the forearm round; and a held wrist angle slowly relaxes (the arm
 * settles in behind the racket, as it does when you hold a position).
 */
export class Wrist {
  /** Where the arm points (unit, body frame). */
  arm: V3 | null = null;
  slack = 0.5;
  settle = 0.7;

  /** The arm's direction for a racket pointing `dir`, `dt` seconds on (no change: dt 0). */
  follow(dir: V3, dt: number): V3 {
    if (!this.arm) {
      this.arm = [...dir];
      return this.arm;
    }
    this.arm = Wrist.toward(this.arm, dir, this.slack, dt, this.settle);
    return this.arm;
  }

  /** Where the arm would be (without moving it): for a look a few ms ahead. */
  peek(dir: V3, dt: number): V3 {
    return this.arm ? Wrist.toward(this.arm, dir, this.slack, dt, this.settle) : dir;
  }

  private static toward(a: V3, b: V3, slack: number, dt: number, settle: number): V3 {
    const ang = Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
    if (ang < 1e-6) return [...b];
    // Past the wrist's range the arm comes along — eased in (a soft limit, no kink where the arm starts
    // to move); within it, it relaxes towards the racket slowly.
    const x = ang / slack;
    let keep = slack * (x < 0.7 ? x : 0.7 + 0.3 * Math.tanh((x - 0.7) / 0.3));
    if (dt > 0) keep *= Math.exp(-dt / settle);
    return slerpDir(b, a, keep / ang);
  }
}

/** From a towards b by fraction t of the angle between them. */
function slerpDir(a: V3, b: V3, t: number): V3 {
  const d = Math.max(-1, Math.min(1, dot(a, b)));
  const th = Math.acos(d);
  if (th < 1e-6) return [...a];
  const s0 = Math.sin((1 - t) * th) / Math.sin(th);
  const s1 = Math.sin(t * th) / Math.sin(th);
  return unit3([a[0] * s0 + b[0] * s1, a[1] * s0 + b[1] * s1, a[2] * s0 + b[2] * s1]);
}
