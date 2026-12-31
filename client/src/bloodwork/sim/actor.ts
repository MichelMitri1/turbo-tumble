/**
 * One person: captured motion proposes, muscles and balance dispose.
 *
 * Every 1/60 s: decide (mind) → pick captured motion → bend it (reflexes, wound guarding, gaze) → place the
 * feet (terrain, balance steps) → hand the result to the ragdoll as a wish. Whether the wish comes true is up
 * to physics. Four phases: up, falling, down, rising. None of them is an animation of falling: a fall starts
 * when the weight leaves the feet and ends when the body has come to rest. Those who cannot get up again crawl
 * (crawl.ts); with one leg left some get up and hop.
 */
import { Quaternion, Vector3 } from 'three';
import { ARMS, LEGS, N, P, PARTS, isArm, isLeg, type Body } from './body';
import { Condition, type Hit } from './condition';
import type { Level } from './level';
import { angDiff, clamp, clamp01, damp, lerp, Rng, smooth } from './math';
import { MotionPlayer, type ClipSet, type Goal, type MotionLib } from './motion';
import { Pose } from './pose';
import { Ragdoll } from './ragdoll';
import { bendHead, bendTrunk, Reflexes } from './reactions';
import { newFace, Rig, type Face } from './rig';
import { Clear } from './clear';
import { Crawl } from './crawl';
import { jointOfPart, type Cut } from './cut';
import { Trauma } from './trauma';
import type { Nav } from './nav';

export type Phase = 'up' | 'falling' | 'down' | 'rising';
export type Mood = 'calm' | 'wary' | 'back' | 'flee' | 'cower' | 'hunt';
export type Voice = 'startle' | 'hit' | 'effort' | 'breath' | 'winded' | 'growl' | 'scream' | 'groan' | 'gurgle';
export type SimEvent =
  | { t: 'step'; who: Actor; at: Vector3; speed: number; scuff: boolean }
  | { t: 'thud'; who: Actor; part: number; at: Vector3; speed: number; handle: number }
  | { t: 'voice'; who: Actor; kind: Voice; k: number }
  | { t: 'drag'; who: Actor; hand: 0 | 1; at: Vector3; yaw: number }
  | { t: 'down' | 'up' | 'out' | 'grab'; who: Actor };

interface Swing {
  foot: 0 | 1;
  t: number;
  T: number;
  lift: number;
  from: Vector3;
  to: Vector3;
  yaw0: number;
  yaw1: number;
  urgent: boolean;
}
export interface Wound {
  part: number;
  local: Vector3;
  severity: number;
}
export interface Senses {
  /** What worries them: the player, usually. Eye position. */
  threat: Vector3 | null;
  nav: Nav | null;
  others: readonly Actor[];
  emit(e: SimEvent): void;
}

const ID = new Quaternion();
/** Joint angles of a few unposed attitudes: [flex forward, out to the side] for thigh, knee, upper arm, elbow. */
const ATT = {
  guard: { hip: 0.45, knee: 0.75, arm: 0.5, out: 0.35, elbow: 0.7, waist: 0.12, chest: 0.1, head: 0.1 },
  curl: { hip: 0.6, knee: 0.95, arm: 0.6, out: 0.14, elbow: 1.35, waist: 0.12, chest: 0.1, head: 0.2 },
  slack: { hip: 0.14, knee: 0.22, arm: 0.12, out: 0.25, elbow: 0.35, waist: 0.02, chest: 0.02, head: 0.05 },
  /** Cut down on their feet: knees unlock, everything above goes over in one piece. */
  felled: { hip: 0.1, knee: 0.42, arm: 0.16, out: 0.3, elbow: 0.4, waist: 0, chest: 0.02, head: 0.06 },
};

export class Actor {
  readonly pose: Pose;
  readonly rag: Ragdoll;
  readonly mp: MotionPlayer;
  readonly cond: Condition;
  readonly reflex = new Reflexes();
  readonly rng: Rng;
  readonly rig: Rig;
  readonly face: Face = newFace();
  readonly wounds: Wound[] = [];
  readonly trauma: Trauma;
  readonly clear: Clear;
  readonly crawl: Crawl;
  /** Blood on each hand, from holding a wound: so many more prints. */
  readonly red: [number, number] = [0, 0];
  phase: Phase = 'up';
  mood: Mood = 'calm';
  /** Seconds in the current phase / mood. */
  t = 0;
  moodT = 0;
  /** Being held up or dragged by the player's hand tool. */
  held = false;
  infected = false;
  /** How driven an infected person is, 0..1: from a drag of the feet to a run. */
  rush = 0;
  /** Balance steps taken in a row, and in total (for tests). */
  streak = 0;
  steps = 0;
  falls = 0;
  /** Why the last fall began (tests and tuning). */
  why = '';

  private base: Pose;
  private rel0 = PARTS.map(() => new Quaternion());
  private goal: Goal = { vx: 0, vz: 0, yaw: 0, sets: ['idle', 'move'] };
  private swing: Swing | null = null;
  /** Where each foot is pinned (world ankle) and how firmly the pin overrides the captured foot. */
  private plant = [new Vector3(), new Vector3()];
  private plantYaw = [0, 0];
  private pin = 0;
  private calmT = 0;
  private rootY = 0;
  private footDy: [number, number] = [0, 0];
  private wasDown = [true, true];
  private lostT = 0;
  private restT = 0;
  private restNeed = 2;
  private guardW = 0;
  private guardArm: 0 | 1 = 0;
  private guardDelay = 0;
  private path: Vector3[] = [];
  private pathT = 0;
  private aim = new Vector3();
  private wanderT = 0;
  private gaze = 0;
  private fallDir = new Vector3(0, 0, 1);
  private fallSoft = 0.18;
  private blink = 1;
  private breath: number;
  private voiceT = 0;
  private riseErr = 0;
  private riseTry = 0;
  private bored = 0;
  private startle = 0;
  /** Personality, fixed by the seed: how easily they panic, how fast they move. */
  readonly nerve: number;
  readonly pace: number;

  constructor(readonly id: number, readonly level: Level, readonly body: Body, readonly lib: MotionLib, at: Vector3, yaw: number, seed: number) {
    this.rng = new Rng(seed * 7919 + 13);
    this.nerve = this.rng.next();
    this.pace = this.rng.range(0.92, 1.08);
    this.breath = this.rng.next() * 6;
    this.pose = new Pose(body);
    this.base = new Pose(body);
    this.mp = new MotionPlayer(lib, body.legLen / 0.87, seed);
    this.mp.pos.copy(at);
    this.mp.yaw = yaw;
    this.goal.yaw = yaw;
    this.rootY = level.ground(at.x, at.y + 0.6, at.z, 2) ?? at.y;
    this.mp.pos.y = this.rootY;
    this.mp.update(0, this.goal);
    this.mp.apply(this.pose, body);
    this.rag = new Ragdoll(level, body, this.pose);
    this.cond = new Condition(body);
    this.trauma = new Trauma(body);
    this.crawl = new Crawl(body);
    this.clear = new Clear(body);
    this.rig = new Rig(body);
    this.wanderT = this.rng.range(1, 5);
    this.refreshRig();
  }

  get alive(): boolean {
    return !this.cond.gone;
  }
  get speed(): number {
    return Math.hypot(this.rag.comV.x, this.rag.comV.z);
  }
  get eye(): Vector3 {
    return this.rag.toWorld(P.head, _v.set(0, 0.17, 0.09), new Vector3());
  }

  // ───────────── things that happen to them ─────────────

  /** A hit lands: physical push now, muscle reactions over the next second, consequences after that. */
  hit(h: Hit, s: Senses): void {
    const { rag, cond } = this;
    this.shake(h);
    this.stir = 1.2;
    this.crawl.stun = Math.max(this.crawl.stun, 0.25 + 0.9 * h.severity + 0.5 * h.jolt);
    // (Something that is no longer theirs.)
    if (rag.piece[h.part] !== 0) return;
    const awake = cond.awake > 0.4 && !cond.gone;
    cond.take(h, this.infected ? 1.7 : 1);
    if (h.severity > 0.12) {
      // The struck part goes slack for a moment; its neighbours less so.
      const k = clamp01(0.2 * h.severity + 0.5 * h.jolt) * (isLeg(h.part) || isArm(h.part) ? 1.4 : 1);
      rag.shock[h.part] = Math.max(rag.shock[h.part]!, k);
      for (let i = 0; i < N; i++) if (PARTS[i]!.parent === h.part || PARTS[h.part]!.parent === i) rag.shock[i] = Math.max(rag.shock[i]!, k * (isLeg(h.part) || isArm(h.part) ? 0.6 : 0.25));
    }
    if (h.kind !== 'blunt' || h.severity > 0.45) {
      const near = this.wounds.find((w) => w.part === h.part && w.local.distanceTo(rag.toLocal(h.part, h.point, _x)) < 0.09);
      if (near) near.severity = Math.min(1, near.severity + 0.1);
      else this.wounds.push({ part: h.part, local: rag.toLocal(h.part, h.point, new Vector3()), severity: h.severity });
      if (this.wounds.length > 12) this.wounds.shift();
    }
    if (!awake) return;
    this.reflex.add(h, this.mp.yaw, this.speed, this.mp.pos.x, this.mp.pos.z);
    this.guardDelay = 0.3 + 0.25 * this.rng.next();
    this.pickGuard();
    if (this.infected) {
      if (this.voiceT <= 0) (s.emit({ t: 'voice', who: this, kind: 'growl', k: h.severity }), (this.voiceT = 1));
    } else if (this.voiceT <= 0) {
      s.emit({ t: 'voice', who: this, kind: h.region === 'abdomen' || h.region === 'chest' ? 'winded' : 'hit', k: h.severity });
      this.voiceT = 0.9 + this.rng.next() * 0.6;
    }
    if (!this.infected) this.alarm(h.severity > 0.25 ? 1 : 0.6, s);
  }
  /** The blow itself: into the struck part, and through it into its neighbours, so that a body moves as one. */
  private shake(h: Hit): void {
    const { rag } = this, i = h.part, j = h.momentum, d = h.dir;
    if (rag.piece[i] !== 0) return rag.push(i, _v.copy(d).multiplyScalar(j * Math.min(1, rag.mass[i]! / 4) * 0.5), h.point);
    if (h.kind === 'blunt' || h.kind === 'blast') return rag.push(i, _v.copy(d).multiplyScalar(j), h.point);
    const give = (k: number, w: number, at: Vector3 | null = null): void => rag.strike(k, _v.copy(d).multiplyScalar(j * w), at, h.salvo ? 0.5 : 1.5 + 4 * h.jolt);
    if (i <= P.chest) {
      give(i, 0.34, h.point);
      for (const [k, w] of [[P.pelvis, 0.27], [P.abdomen, 0.19], [P.chest, 0.15], [P.head, 0.05]] as const) give(k, w);
    } else if (i === P.head) (give(i, 0.16, h.point), give(P.chest, 0.3));
    else if (isArm(i)) (give(i, 0.13, h.point), give(P.chest, 0.24));
    else (give(i, 0.3, h.point), give(P.pelvis, 0.22));
  }
  /** Something comes off. */
  lose(c: Cut, dir: Vector3, power: number, s: Senses | null): void {
    const { rag, cond, trauma } = this, mine = rag.piece[c.part] === 0, awake = cond.awake > 0.4 && !cond.gone;
    rag.part(c);
    trauma.cuts.push(c);
    trauma.stump(c, this.rig.index.get(jointOfPart(c.holds))!);
    trauma.torn[c.part] = 0;
    this.stir = 2;
    if (c.falls >= 0) {
      const m = rag.mass[c.falls]!, at = rag.p[c.falls]!;
      rag.push(c.falls, _v.copy(dir).multiplyScalar(m * (1.2 + 2.6 * power)).add(_w.set((this.rng.next() - 0.5) * m, m * (0.7 + 1.3 * power), (this.rng.next() - 0.5) * m)), _x.copy(at).add(_y.set((this.rng.next() - 0.5) * 0.2, 0.08, (this.rng.next() - 0.5) * 0.2)));
    }
    if (!mine) return;
    const sd = PARTS[c.part]!.side === 1 ? 0 : 1;
    if (c.part === P.head) (cond.headless = true), (cond.gone = true), (cond.awake = 0);
    else if (isLeg(c.part)) (cond.lostLeg[sd] = true), (cond.leg[sd] = 0);
    else (cond.lostArm[sd] = true), (cond.arm[sd] = 0);
    cond.pain = 1;
    // What they hold is what is left of it.
    for (let k = this.wounds.length - 1; k >= 0; k--) if (rag.piece[this.wounds[k]!.part] !== 0) this.wounds.splice(k, 1);
    this.wounds.push({ part: c.holds, local: c.at.clone().sub(this.body.origin[c.holds]!).addScaledVector(c.n, -0.04), severity: 1 });
    this.pickGuard();
    if (awake && c.part !== P.head && s) (s.emit({ t: 'voice', who: this, kind: this.infected ? 'growl' : 'scream', k: 1 }), (this.voiceT = 2.2));
    // The leg they stood on is gone: down they go. Some will try the other one later, the rest stay on their bellies.
    if (isLeg(c.part)) {
      cond.hops = this.rng.next() < (this.infected ? 0.3 : 0.6);
      if (this.phase === 'up' || this.phase === 'rising') (this.why = 'lost a leg'), this.fall(0.16, s);
    }
  }
  /** Loud bang, someone hurt nearby, being pointed at. */
  alarm(k: number, s: Senses): void {
    if (this.infected || this.cond.awake < 0.4) return;
    if (this.mood === 'calm') {
      this.startle = Math.max(this.startle, 0.35 + 0.5 * k);
      if (this.phase === 'up' && this.voiceT <= 0 && this.rng.next() < 0.35 * k) (s.emit({ t: 'voice', who: this, kind: 'startle', k }), (this.voiceT = 1.4));
    }
    if (this.mood === 'flee' || this.mood === 'cower') {
      this.moodT = Math.min(this.moodT, 2);
      return;
    }
    const legs = this.cond.oneLeg ? 1 : Math.min(...this.cond.leg);
    const brave = this.nerve * (1 - this.cond.pain);
    this.setMood(k < 0.35 ? 'wary' : legs < 0.3 ? 'cower' : brave > 0.62 ? 'back' : brave < 0.16 ? 'cower' : 'flee');
  }
  private setMood(m: Mood): void {
    if (m === this.mood) return;
    this.mood = m;
    this.moodT = 0;
    this.path.length = 0;
    this.pathT = 0;
  }
  /** The nearest hand that works goes to the worst wound it can reach. */
  private pickGuard(): void {
    const w = this.worst();
    if (!w) return;
    const side = PARTS[w.part]!.side;
    const x = w.local.x;
    // An arm is held by the other hand; a leg by the hand on its own side.
    const pref: 0 | 1 = side ? ((side === 1) === isLeg(w.part) ? 0 : 1) : x > 0 ? 0 : 1;
    this.guardArm = this.cond.arm[pref] > 0.4 ? pref : pref ? 0 : 1;
  }
  private worst(): Wound | null {
    let b: Wound | null = null;
    for (const w of this.wounds) if (!b || w.severity >= b.severity * 0.8) b = w;
    return b;
  }
  heal(full = true): void {
    this.cond.treat(full);
    this.trauma.dress(full);
    this.wounds.length = 0;
    this.reflex.clear();
    this.rag.shock.fill(0);
    if (!this.infected) this.setMood('wary');
  }

  // ───────────── every 1/60 s ─────────────

  think(dt: number, s: Senses): void {
    const { cond, rag, reflex } = this;
    if (cond.awake > 0.45) rag.tone = 0;
    rag.stride[0] = rag.stride[1] = false;
    this.t += dt;
    this.moodT += dt;
    this.voiceT -= dt;
    this.startle = Math.max(0, this.startle - dt * 1.4);
    const was = cond.awake > 0.25;
    this.vitals(dt);
    if (was && cond.awake <= 0.25) s.emit({ t: 'out', who: this });
    reflex.step(dt);
    this.fitness();
    if (this.phase === 'up') this.standing(dt, s);
    else if (this.phase === 'falling') this.falling(dt, s);
    else if (this.phase === 'down') this.lying(dt, s);
    else this.rising(dt, s);
    this.pose.tidy();
    if (cond.awake > 0.2) this.clear.apply(this.pose, dt, rag.cut, rag.piece, this.phase === 'up' || this.phase === 'rising');
    this.footfalls(s);
    for (const k of rag.takeKnocks(0.9)) {
      if (isLeg(k.part) && PARTS[k.part]!.id.startsWith('foot') && this.phase !== 'falling') continue;
      s.emit({ t: 'thud', who: this, part: k.part, at: rag.p[k.part]!.clone(), speed: k.speed, handle: k.handle });
      // A hard knock on the head or trunk costs something; ordinary falls do not.
      if (k.part === P.head && k.speed > 5.6 && this.phase !== 'rising') cond.knocked = Math.max(cond.knocked, (k.speed - 5.6) * 2.2);
    }
    this.expression(dt, s);
  }

  /** Heart, blood and wounds: runs for as long as they are here. */
  vitals(dt: number): void {
    const { cond, trauma } = this, w = this.guardW > 0.55 ? this.worst() : null;
    for (const h of trauma.holes) h.held = !!w && w.part === h.part;
    this.stir = this.held ? 1 : Math.max(0, this.stir - dt);
    // Something else moves them about: they are a body with weight again, not a loose chain.
    if (this.phase === 'down' && this.stir <= 0 && Math.hypot(this.rag.bodies[0]!.linvel().x, this.rag.bodies[0]!.linvel().y, this.rag.bodies[0]!.linvel().z) > 0.35) this.stir = 0.8;
    cond.drain = trauma.step(dt, cond.gone, cond.pain) / (this.infected ? 1.25 : 1);
    cond.step(dt);
  }
  /** Seconds the body still has to be looked after once it lies still. */
  private stir = 0;

  /** What the muscles have to give right now. */
  private fitness(): void {
    const { rag, cond, reflex } = this;
    const a = smooth(0.15, 0.6, cond.awake);
    const core = 0.55 + 0.45 * cond.wind;
    for (let i = 0; i < N; i++) {
      const sd = PARTS[i]!.side === 1 ? 0 : 1;
      rag.strength[i] = a * (isLeg(i) ? 0.3 + 0.7 * cond.leg[sd] : isArm(i) ? 0.22 + 0.78 * cond.arm[sd] : core);
      rag.effort[i] = 1;
      rag.loose[i] = 0;
    }
    for (const k of [0, 1] as const) rag.legs[k] = a * clamp01(cond.leg[k] * 1.6) * (1 - 0.92 * reflex.give[k]);
  }

  private standing(dt: number, s: Senses): void {
    const { rag, mp, cond, reflex, goal, body } = this;
    this.mind(dt, s);
    // Voluntary movement waits for the reflex to pass, and pain, breath and blood loss set its pace.
    scaleGoal(goal, (1 - reflex.grip) * (0.5 + 0.5 * Math.min(cond.wind, cond.stamina)));
    const [l, r] = cond.leg;
    const worst = Math.min(l, r), bad = l < r ? 0 : 1;
    const one = cond.oneLeg;
    if (one) this.poise(dt, bad ? 0 : 1);
    const moving = Math.hypot(goal.vx, goal.vz) > 0.15 || (one && this.hopT > 0);
    // Which captured way of moving suits the legs they have.
    if (this.infected && !one) goal.sets = this.rush > 0.45 ? RUSH : this.nerve < 0.3 ? LIMPL : this.nerve < 0.5 ? LIMPR : this.nerve > 0.75 ? RAGE : DREAD;
    else if (one && !moving) goal.sets = bad === 0 ? LIMPL : LIMPR;
    else if (worst < 0.22 && moving) (goal.sets = bad === 0 ? HOPL : HOPR), scaleGoal(goal, 0.75);
    else if (worst < 0.8) (goal.sets = bad === 0 ? LIMPL : LIMPR), scaleGoal(goal, Math.min(1, 1.15 / Math.max(0.1, Math.hypot(goal.vx, goal.vz))) * (0.55 + 0.45 * worst));
    else if (this.mood === 'cower') goal.sets = CROUCH;
    else if (cond.stamina < 0.62 || cond.wind < 0.45) (goal.sets = DAZE), scaleGoal(goal, 0.6);
    else goal.sets = moving ? MOVE : IDLE;

    // Thrown off course: go with it for a moment, legs under the weight.
    const ex = rag.comV.x - mp.vel.x, ez = rag.comV.z - mp.vel.z, off = Math.hypot(ex, ez);
    const urgent = rag.reach - rag.slack;
    const awake = cond.awake > 0.5;
    const walking = Math.max(Math.hypot(mp.vel.x, mp.vel.z), Math.hypot(this.planV.x, this.planV.z)) > 0.45;
    if (walking && off > 0.55 && awake && this.pin < 0.1) {
      goal.vx = lerp(goal.vx, rag.comV.x, 0.8);
      goal.vz = lerp(goal.vz, rag.comV.z, 0.8);
      if (off > 0.9) mp.urgent = true;
    }
    // At speed, a sharp turn starts with slowing down: the legs can only bend a run so far per stride.
    const run = Math.hypot(rag.comV.x, rag.comV.z);
    if (run > 1.4) {
      const way = Math.atan2(rag.comV.x, rag.comV.z), most = 1.5 / run, gs = Math.hypot(goal.vx, goal.vz);
      const turn = angDiff(Math.atan2(goal.vx, goal.vz), way);
      if (gs > 0.2 && Math.abs(turn) > most) {
        const h = way + Math.sign(turn) * most, v = Math.min(gs, Math.max(1.1, run * 0.72));
        goal.vx = Math.sin(h) * v;
        goal.vz = Math.cos(h) * v;
      }
      if (Math.abs(angDiff(mp.yaw, way)) < 1) goal.yaw = way + clamp(angDiff(goal.yaw, way), -most * 1.2, most * 1.2);
    }
    this.wish = Math.hypot(goal.vx, goal.vz);
    if (this.swing || this.pin > 0.5) (goal.vx = goal.vz = 0), this.planV.set(0, 0, 0);
    if (this.held) goal.vx = goal.vz = 0;
    // Nobody gains or sheds speed faster than their shoes grip.
    const gx = goal.vx - this.planV.x, gz = goal.vz - this.planV.z, gl = Math.hypot(gx, gz), lim = (gl > 0 && gx * this.planV.x + gz * this.planV.z < 0 ? (run > 2 ? 2.7 : 3.6) : run > 1 ? 3 : 4) * dt;
    const kk = gl > lim ? lim / gl : 1;
    this.planV.x += gx * kk;
    this.planV.z += gz * kk;
    goal.vx = this.planV.x;
    goal.vz = this.planV.z;
    const pv = Math.hypot(mp.vel.x, mp.vel.z);
    mp.pressed = run > 1.2 && pv > 0.6 && this.pin < 0.1 ? lerp(Math.hypot(goal.vx, goal.vz), (rag.comV.x * mp.vel.x + rag.comV.z * mp.vel.z) / pv, PRESS) : 0;
    mp.short = one;
    mp.update(dt, goal);
    this.ground(dt);
    const lag = mp.follow(rag.p[0]!, dt, 0.05 + 0.02 * this.speed, this.pin > 0.1 ? 0 : 5 + off * 3);
    mp.apply(this.pose, body);
    this.base.copy(this.pose);

    // Balance on the spot: step when the weight is heading past the feet.
    if (!one) this.balance(dt, urgent, awake, walking, s);
    // A stride carries the weight outside the standing foot on purpose, as long as the body is where the stride wants it.
    const v = mp.vel.length(), stray = Math.hypot(rag.comV.x - mp.vel.x, rag.comV.z - mp.vel.z) + 2.5 * Math.hypot(rag.p[0]!.x - this.base.p[0]!.x, rag.p[0]!.z - this.base.p[0]!.z);
    rag.slack = 0.045 + (0.15 * v + 0.014 * v * v) * (1 - this.pin) * (1 - 0.75 * smooth(0.5, 1.8, stray));
    rag.brake = one && !walking && this.hopT <= 0 ? 1 : this.pin;
    rag.upright = true;
    for (const k of [0, 1] as const) rag.stride[k] = v > 0.4 && this.pin < 0.1 && !(mp.contact & (k ? 2 : 1));
    rag.floor = false;

    // Shape the wish.
    this.attitude(dt, s, true);
    this.feet(dt, reflex.sink + this.startle * 0.05);
    const t = clamp01(this.t / 0.6);
    rag.assist += (1 - rag.assist) * damp(6, dt) * t;

    // Lost it?
    const legs = Math.max(this.rag.legs[0], this.rag.legs[1]);
    const top = this.pose.p[P.chest]!.y - rag.ground, now = rag.p[P.chest]!.y - rag.ground;
    const tilt = _v.set(0, 1, 0).applyQuaternion(rag.q[P.chest]!).y;
    const air = !rag.poly.length && mp.contact !== 0;
    const bad2 = rag.over - rag.slack > 0.2 && rag.poly.length > 0;
    const why = bad2 ? 'weight past feet' : air && now < top - 0.05 ? 'no footing' : now < top * 0.72 ? 'sunk' : tilt < 0.42 ? 'tilted' : lag > 0.6 ? 'left behind' : '';
    this.lostT = why ? this.lostT + dt : 0;
    this.why = why || this.why;
    if (rag.air > 0.33 && rag.comV.y < -2) return (this.why = 'nothing underfoot'), this.fall(0.12, s);
    if (!cond.canStand || legs < 0.12) (this.why = cond.awake < 0.4 ? 'out' : 'cannot stand'), this.fall(cond.awake < 0.4 ? 0.12 : 0.3, s);
    else if (this.lostT > (air ? 0.22 : 0.09)) this.fall(0.12, s);
  }

  /** Eases the root onto the floor below it and measures the floor under each foot. */
  private ground(dt: number): void {
    const { mp, level, rag } = this;
    const g = level.ground(mp.pos.x, mp.pos.y + 0.55, mp.pos.z, 1.5);
    const f = rag.down[0] || rag.down[1] ? Math.min(rag.down[0] ? rag.footGround[0] : 9, rag.down[1] ? rag.footGround[1] : 9) : null;
    // On stairs the hips ride between the two feet rather than jumping with every tread.
    const want = g === null ? (f ?? mp.pos.y - 0.4) : f === null ? g : lerp(g, clamp(f, g - 0.3, g + 0.3), 0.5);
    this.rootY += clamp(want - this.rootY, -4 * dt, 4 * dt) * damp(14, dt) * 4 * (Math.abs(want - this.rootY) < 0.05 ? 0.5 : 1);
    if (Math.abs(want - this.rootY) > 0.02) this.rootY += (want - this.rootY) * damp(9, dt);
    mp.pos.y = this.rootY;
  }

  // ───────────── balance ─────────────

  /** Seconds left of a hop made to stay upright, and its speed. */
  private hopT = 0;
  private hopV = new Vector3();
  /** On one leg there is no other foot to put out: the only way to catch yourself is to hop after your weight. */
  private poise(dt: number, k: 0 | 1): void {
    const { rag, goal } = this, going = Math.hypot(goal.vx, goal.vz) > 0.15;
    this.hopT -= dt;
    if (going || this.held) return void (this.hopT = 0);
    if (rag.reach > (this.hopT > 0 ? 0.02 : 0.05) && rag.down[k] && this.hopT < 0.2) {
      const f = rag.p[LEGS[k][2]]!;
      this.hopV.set(rag.capture.x - f.x, 0, rag.capture.z - f.z);
      const l = this.hopV.length() + 1e-4;
      this.hopV.multiplyScalar(clamp(0.6 * this.speed + 0.8 * l, 0.12, 1.4) / l);
      this.hopT = 0.5;
      this.steps++;
    }
    if (this.hopT > 0) (goal.vx = this.hopV.x), (goal.vz = this.hopV.z);
  }

  private balance(dt: number, reach: number, awake: boolean, walking: boolean, s: Senses): void {
    const { rag, cond } = this;
    const able = (k: 0 | 1): boolean => rag.legs[k] > 0.3;
    const w = this.swing;
    if (w) {
      w.t += dt;
      if (w.urgent && w.t < w.T * 0.75) this.landing(w.foot, _t.copy(w.to)), w.to.lerp(_t, 0.5);
      if (w.t >= w.T) {
        this.plant[w.foot]!.copy(w.to);
        this.plantYaw[w.foot] = w.yaw1;
        this.swing = null;
        this.calmT = 0;
      }
      return;
    }
    if (!awake) return;
    const need = this.held ? 9 : walking ? 0.16 : 0.012;
    if (reach > need && this.pin >= 0 && (!walking || this.pin > 0.25) && this.streak < 7) {
      // Free the foot that can get there: the hurt one, the one on that side, or the trailing one.
      const cx = rag.capture.x - rag.com.x, cz = rag.capture.z - rag.com.z;
      const a = rag.p[LEGS[0][2]]!, b = rag.p[LEGS[1][2]]!;
      let foot: 0 | 1;
      if (!able(0) && able(1)) foot = 0;
      else if (!able(1) && able(0)) foot = 1;
      else {
        const c = Math.cos(this.mp.yaw), sn = Math.sin(this.mp.yaw);
        const lat = cx * c - cz * sn, l = Math.hypot(cx, cz) + 1e-4;
        const da = a.x * cx + a.z * cz, db = b.x * cx + b.z * cz;
        foot = Math.abs(lat) / l > 0.62 ? (lat > 0 ? 0 : 1) : da < db ? 0 : 1;
      }
      this.capturePins();
      const to = new Vector3();
      const v = Math.hypot(rag.comV.x, rag.comV.z);
      this.swing = { foot, t: 0, T: clamp(0.34 - v * 0.07, 0.2, 0.34) / this.pace, lift: 0.07 + 0.03 * v, from: this.plant[foot]!.clone(), to, yaw0: this.plantYaw[foot]!, yaw1: this.mp.yaw, urgent: true };
      this.landing(foot, to);
      this.streak++;
      this.steps++;
      if (this.streak === 2 && this.voiceT <= 0 && !this.infected) (s.emit({ t: 'voice', who: this, kind: 'effort', k: 0.4 }), (this.voiceT = 2));
      return;
    }
    if (this.pin <= 0) return;
    this.calmT += dt;
    if (this.speed < 0.25) this.streak = 0;
    if (this.calmT < 0.3 || this.speed > 0.3) return;
    // Settled: bring the feet back to a natural stance, one unhurried step at a time, then let go.
    let worst: 0 | 1 = 0, d = 0;
    for (const k of [0, 1] as const) {
      const e = this.stance(k).distanceTo(_v.copy(this.plant[k]!).setY(this.stance(k).y));
      if (e > d && able(k ? 0 : 1)) (d = e), (worst = k);
    }
    if (d > 0.06 && this.tidy < 2 && this.wish < 0.3) {
      this.tidy++;
      const to = this.stance(worst).clone();
      this.swing = { foot: worst, t: 0, T: 0.4 / this.pace, lift: 0.045, from: this.plant[worst]!.clone(), to, yaw0: this.plantYaw[worst]!, yaw1: this.mp.yaw, urgent: false };
    } else this.pin = Math.max(0, this.pin - dt * 3);
    void cond;
  }
  /** Where the captured stance would put a foot (ankle, on the ground). */
  private stance(k: 0 | 1): Vector3 {
    const p = this.base.p[LEGS[k][2]]!;
    return _s[k]!.set(p.x, this.floorAt(p.x, p.z) + this.body.ankle, p.z);
  }
  private floorAt(x: number, z: number): number {
    return this.level.ground(x, this.rootY + 0.5, z, 1.1) ?? this.rootY;
  }
  private capturePins(): void {
    if (this.pin > 0.5) return;
    for (const k of [0, 1] as const) {
      const f = LEGS[k][2];
      this.plant[k]!.copy(this.rag.p[f]!);
      this.plant[k]!.y = this.floorAt(this.plant[k]!.x, this.plant[k]!.z) + this.body.ankle;
      this.plantYaw[k] = headingOf(this.rag.q[f]!);
    }
    this.pin = 1;
    this.calmT = 0;
    this.tidy = 0;
  }
  /** Step target: past the point where the weight will come to rest, within reach, not through walls. */
  private landing(foot: 0 | 1, out: Vector3): void {
    const { rag, mp } = this;
    const o = this.plant[foot ? 0 : 1]!;
    const dx = rag.capture.x - rag.com.x, dz = rag.capture.z - rag.com.z, l = Math.hypot(dx, dz) + 1e-5;
    const side = foot === 0 ? 1 : -1, c = Math.cos(mp.yaw), s = Math.sin(mp.yaw);
    // The balance point keeps running away from the standing foot until the other lands: aim where it will be.
    const w = Math.sqrt(9.81 / Math.max(0.5, rag.com.y - rag.ground)), left = this.swing ? Math.max(0, this.swing.T - this.swing.t) : 0.3;
    const grow = Math.min(3, Math.exp(w * left)), px = o.x + (dx / l) * 0.09, pz = o.z + (dz / l) * 0.09;
    const over = 0.07 + 0.05 * clamp01(l / 0.3);
    let x = px + (rag.capture.x - px) * grow + (dx / l) * over + c * side * 0.09, z = pz + (rag.capture.z - pz) * grow + (dz / l) * over - s * side * 0.09;
    // Feet do not cross.
    const lat = (x - o.x) * c - (z - o.z) * s;
    if (lat * side < 0.12) {
      const m = 0.12 - lat * side;
      x += c * side * m;
      z -= s * side * m;
    }
    let ex = x - o.x, ez = z - o.z;
    const e = Math.hypot(ex, ez), max = this.body.legLen * (0.95 - 0.1 * this.cond.pain);
    if (e > max) (ex *= max / e), (ez *= max / e);
    const len = Math.hypot(ex, ez);
    const free = this.level.free(_v.set(o.x, this.rootY + 0.32, o.z), _w.set(ex / len, 0, ez / len), len + 0.2);
    if (free < len + 0.14) (ex *= Math.max(0.05, free - 0.14) / len), (ez *= Math.max(0.05, free - 0.14) / len);
    x = o.x + ex;
    z = o.z + ez;
    out.set(x, this.floorAt(x, z) + this.body.ankle, z);
  }

  /** Put the target feet where they belong: on the terrain, or on their pins, or mid-swing. */
  private feet(dt: number, sink: number): void {
    const { pose, mp, body } = this;
    const want: Vector3[] = [];
    let drop = sink;
    for (const k of [0, 1] as const) {
      const f = LEGS[k][2], a = this.base.p[f]!;
      const g = this.floorAt(a.x, a.z) - this.rootY;
      this.footDy[k] += (clamp(g, -0.42, 0.42) - this.footDy[k]) * damp(16, dt);
      const t = _f[k]!.copy(a);
      t.y += this.footDy[k];
      // A foot in the air is put down under where the weight is really going; a planted one stays put.
      const off = this.footOff[k]!, air = !(mp.contact & (k ? 2 : 1));
      if (this.pin > 0.3) off.set(0, 0, 0);
      else if (air) {
        const { rag } = this, r = rag.p[0]!, b = this.base.p[0]!;
        _v.set((r.x - b.x) * 0.9 + (rag.comV.x - mp.vel.x) * 0.24, 0, (r.z - b.z) * 0.9 + (rag.comV.z - mp.vel.z) * 0.24).clampLength(0, 0.42);
        // A hop to stay upright comes down where the weight will stop.
        if (this.hopT > 0) _v.set(rag.capture.x - a.x, 0, rag.capture.z - a.z).clampLength(0, 0.4);
        off.lerp(_v, damp(14, dt));
      } else if (this.cond.oneLeg) {
        // The one foot on the floor stays where it came down, however far the hop was meant to go.
        const r = this.rag.p[f]!;
        if (this.wasUp) this.plant[k]!.copy(r);
        else if (Math.hypot(r.x - this.plant[k]!.x, r.z - this.plant[k]!.z) > 0.09) this.plant[k]!.copy(r);
        _v.set(this.plant[k]!.x - a.x, 0, this.plant[k]!.z - a.z).clampLength(0, 0.45);
        off.lerp(_v, damp(30, dt));
      }
      if (!this.cond.lostLeg[k]) this.wasUp = air;
      t.add(off);
      if (this.pin > 0) {
        const w = this.swing;
        const q = _v.copy(this.plant[k]!);
        let yaw = this.plantYaw[k]!;
        if (w && w.foot === k) {
          const u = clamp01(w.t / w.T), e = u * u * (3 - 2 * u);
          q.lerpVectors(w.from, w.to, e);
          q.y += w.lift * Math.sin(Math.PI * u) + Math.max(0, (w.to.y - w.from.y) * (Math.sqrt(u) - e));
          yaw = w.yaw0 + angDiff(w.yaw1, w.yaw0) * e;
        }
        t.lerp(q, smooth(0, 1, this.pin));
        const lvl = _q.setFromAxisAngle(UP, yaw).slerp(_q2.copy(pose.q[f]!), 1 - this.pin);
        pose.q[f]!.copy(lvl);
      }
      want.push(t);
    }
    // Hips over the pinned feet.
    if (this.pin > 0) {
      const w = this.swing;
      const a = this.plant[0]!, b = this.plant[1]!;
      const la = w?.foot === 0 ? 0.25 : Math.max(0.05, this.rag.legs[0]), lb = w?.foot === 1 ? 0.25 : Math.max(0.05, this.rag.legs[1]);
      const mx = (a.x * la + b.x * lb) / (la + lb), mz = (a.z * la + b.z * lb) / (la + lb);
      // The hips stay with the real body and lean back over the feet by a hand's breadth at most; braking does the rest.
      const r = this.rag.p[0]!, dx = mx - r.x, dz = mz - r.z, l = Math.hypot(dx, dz) + 1e-5, k = Math.min(1, 0.12 / l);
      const calm = w && w.urgent ? 0.35 : 1, e = damp(18, dt) * this.pin;
      mp.pos.x += (r.x + dx * k * calm - this.base.p[0]!.x) * e;
      mp.pos.z += (r.z + dz * k * calm - this.base.p[0]!.z) * e;
    } else if (this.speed < 0.6 && !(this.cond.oneLeg && Math.hypot(this.planV.x, this.planV.z) > 0.12)) {
      // One leg not taking weight: lean the hips over the other. With only one left, all of the weight.
      const g = this.cond.leg[0] - this.cond.leg[1];
      if (this.cond.oneLeg) this.over(dt, g > 0 ? 0 : 1, 1);
      else if (Math.abs(g) > 0.08) {
        const good = this.base.p[LEGS[g > 0 ? 0 : 1][2]]!, k = damp(5, dt) * clamp01(Math.abs(g) * 2.2);
        mp.pos.x += (good.x - this.base.p[0]!.x) * 0.75 * k;
        mp.pos.z += (good.z - this.base.p[0]!.z) * 0.75 * k;
      }
    }
    // Hips come down far enough for the lower foot to reach the floor.
    for (const k of [0, 1] as const) {
      if (this.cond.lostLeg[k]) continue;
      const hip = pose.p[LEGS[k][0]]!, t = want[k]!;
      const flat = Math.hypot(t.x - hip.x, t.z - hip.z), L = body.legLen * 0.985;
      const maxY = t.y + Math.sqrt(Math.max(0.04, L * L - flat * flat));
      drop = Math.max(drop, Math.min(0.32, hip.y - maxY));
    }
    this.drop += (drop - this.drop) * damp(20, dt);
    for (let i = 0; i < N; i++) pose.p[i]!.y -= this.drop;
    for (const k of [0, 1] as const) {
      const f = LEGS[k][2];
      if (this.cond.lostLeg[k]) {
        this.tuck(k, 1 - smooth(0.3, 0.9, this.speed));
        continue;
      }
      // Sole follows the slope under it.
      if (this.pin > 0.3 || this.rag.down[k]) this.tiltFoot(k, want[k]!);
      const keep = pose.q[f]!.clone();
      const pole = _w.set(Math.sin(mp.yaw), 0, Math.cos(mp.yaw)).applyAxisAngle(UP, k === 0 ? 0.15 : -0.15);
      pose.reach(LEGS[k], want[k]!, 1 - 0.6 * this.reflex.give[k], this.pin > 0.3 ? pole : undefined);
      pose.q[f]!.copy(keep);
    }
  }
  private drop = 0;
  /** (One leg: was its foot in the air a moment ago?) */
  private wasUp = true;
  /** What is left of a leg is held up and a little back, out of the way. */
  private tuck(k: 0 | 1, w: number): void {
    if (w < 0.01) return;
    const { pose, body } = this, y = this.mp.yaw, h = pose.p[LEGS[k][0]]!, l = body.legLen;
    pose.reach(LEGS[k], _v.set(h.x - Math.sin(y) * 0.2 * l, h.y - 0.74 * l, h.z - Math.cos(y) * 0.2 * l), w, _w.set(Math.sin(y), 0, Math.cos(y)));
  }
  /** Bring the weight over one foot. */
  private over(dt: number, k: 0 | 1, w: number): void {
    const { rag, mp } = this, f = rag.p[LEGS[k][2]]!, h = _v.set(0, 0, 0.045).applyQuaternion(rag.q[LEGS[k][2]]!), e = damp(6, dt) * w;
    mp.pos.x += clamp(f.x + h.x - rag.com.x - 0.22 * rag.comV.x, -0.2, 0.2) * e;
    mp.pos.z += clamp(f.z + h.z - rag.com.z - 0.22 * rag.comV.z, -0.2, 0.2) * e;
  }
  /** Speed being asked of the captured motion, and how far each foot lands from where the capture had it. */
  private planV = new Vector3();
  private footOff = [new Vector3(), new Vector3()];
  private tiltFoot(k: 0 | 1, at: Vector3): void {
    const f = LEGS[k][2], h = _w.set(0, 0, 0.12).applyQuaternion(this.pose.q[f]!);
    const g0 = this.floorAt(at.x, at.z), g1 = this.floorAt(at.x + h.x, at.z + h.z);
    if (Math.abs(g1 - g0) > 0.1 || Math.abs(g1 - g0) < 0.003) return;
    const ax = _v.set(-h.z, 0, h.x).normalize();
    this.pose.q[f]!.premultiply(_q.setFromAxisAngle(ax, Math.atan2(g1 - g0, 0.12)));
  }

  // ───────────── attitude: what they do with trunk, head and arms ─────────────

  private attitude(dt: number, s: Senses, up: boolean): void {
    const { pose, mp, cond, rag } = this;
    const yaw = mp.yaw;
    if (up) {
      this.breath += dt * (1.3 + 2.4 * cond.pain + this.speed * 0.5);
      const hunch = 0.12 * (1 - cond.wind) + 0.07 * cond.pain + 0.09 * this.startle + (this.mood === 'back' ? 0.05 : 0);
      // A leg wound is out of arm's reach until they stoop for it.
      const w = this.worst(), tend = !!w && isLeg(w.part) && !cond.oneLeg && !this.infected && !this.held && this.speed < 1.4 && !this.swing?.urgent && cond.awake > 0.5 && cond.arm[this.guardArm] > 0.4 && this.guardDelay <= 0 && cond.pain > 0.09;
      this.tends = tend;
      this.stoop += ((tend ? 1 - 0.5 * smooth(0.35, 0.9, this.speed) : 0) - this.stoop) * damp(tend ? 3.2 : 4, dt);
      bendTrunk(pose, yaw, hunch + 0.4 * this.stoop + Math.sin(this.breath) * (0.006 + 0.014 * cond.pain), w && this.stoop > 0.01 ? 0.2 * PARTS[w.part]!.side * this.stoop : 0, 0);
      this.reflex.apply(pose, yaw);
    }
    // Look at what matters.
    const look = s.threat && this.mood !== 'calm' && this.mood !== 'flee' && cond.awake > 0.5 ? s.threat : null;
    this.gaze += ((look ? 1 : 0) - this.gaze) * damp(6, dt);
    if (this.gaze > 0.02 && s.threat) {
      const e = pose.p[P.head]!;
      const hd = angDiff(Math.atan2(s.threat.x - e.x, s.threat.z - e.z), yaw);
      const pit = Math.atan2(e.y + 0.15 - s.threat.y, Math.hypot(s.threat.x - e.x, s.threat.z - e.z));
      const f = Math.abs(hd) > 2.2 ? 0 : 1;
      bendHead(pose, yaw, clamp(pit, -0.4, 0.4) * this.gaze * f * 0.8, clamp(hd, -1, 1) * this.gaze * f);
      this.face.lookX = clamp(hd * 0.3, -0.35, 0.35) * f;
    } else this.face.lookX *= 0.9;
    // Hands up between them and the threat, when backing off.
    if (this.mood === 'back' && up && this.guardW < 0.2) this.ward = Math.min(1, this.ward + dt * 2.5);
    else if (this.mood === 'cower' && up && !this.tends) this.ward = Math.min(1, this.ward + dt * 3);
    else this.ward = Math.max(0, this.ward - dt * 2);
    if (this.ward > 0.01)
      for (const k of [0, 1] as const) {
        if (cond.arm[k] < 0.4) continue;
        const sd = k === 0 ? 1 : -1, low = this.mood === 'cower';
        const t = low ? _v.set(sd * 0.075, 0.33, 0.2) : _v.set(sd * (0.17 + 0.03 * this.nerve), 0.1 + 0.05 * Math.sin(this.breath * 0.5 + k), 0.36);
        t.applyQuaternion(pose.q[P.chest]!).add(pose.p[P.chest]!);
        const w = smooth(0, 1, this.ward);
        // Up in front of the body, not round the outside of it.
        t.addScaledVector(_y.set(-sd * 0.05, 0, 0.17).applyQuaternion(pose.q[P.chest]!), Math.sin(Math.PI * w));
        pose.reach(ARMS[k], t, w, _w.set(sd * 0.7, -1, -0.2).applyAxisAngle(UP, yaw), true);
        for (const i of ARMS[k]) rag.loose[i] = Math.max(rag.loose[i]!, w);
      }
    // A hand goes to the wound and stays there while it matters.
    this.guardDelay -= dt;
    const w = this.worst();
    const care = w && !this.infected && cond.awake > 0.5 && cond.arm[this.guardArm] > 0.4 && this.guardDelay <= 0 && PARTS[w.part]!.side !== (this.guardArm === 0 ? 1 : -1) * (isArm(w.part) ? 1 : 9) && (cond.pain > 0.09 || cond.drain > 0.004) ? 1 : 0;
    this.guardW += (care - this.guardW) * damp(care ? 7 : 3, dt);
    if (w && this.guardW > 0.02) {
      const at = this.woundPoint(w, _v);
      const d = at.distanceTo(pose.p[ARMS[this.guardArm][0]]!);
      const k = this.guardW * (this.stoop > 0.05 ? smooth(1.2, 1, d / (body2(this.body) + 1e-3)) : smooth(0.95, 0.72, d / (body2(this.body) + 1e-3)));
      if (k > 0.02) {
        const sd = this.guardArm === 0 ? 1 : -1;
        pose.reach(ARMS[this.guardArm], at, k, _w.set(sd, -0.9, -0.35).applyQuaternion(pose.q[P.chest]!), true);
        for (const i of ARMS[this.guardArm]) rag.loose[i] = Math.max(rag.loose[i]!, k);
      }
      if (this.guardW > 0.6 && w.severity > 0.3) this.red[this.guardArm] = 9;
    }
  }
  private ward = 0;
  private stoop = 0;
  private tends = false;
  /** Unhurried steps taken since the last stumble, and how fast they would like to be going. */
  private tidy = 0;
  private wish = 0;
  /** Wrist target so that the palm covers a wound, on the wished-for pose. */
  private woundPoint(w: Wound, out: Vector3): Vector3 {
    const { pose } = this;
    if (isLeg(w.part) && PARTS[w.part]!.parent !== 0) {
      // Below the knee is out of reach on their feet: they brace on the thigh above it.
      const k = LEGS[PARTS[w.part]!.side === 1 ? 0 : 1][0], f = _x.copy(this.body.dir[k]!).multiplyScalar(this.body.len[k]! * 0.55);
      return this.woundPoint({ part: k, local: new Vector3(f.x, f.y, f.z + 0.075), severity: w.severity }, out);
    }
    out.copy(w.local).applyQuaternion(pose.q[w.part]!).add(pose.p[w.part]!);
    const mid = _w.copy(this.body.dir[w.part]!).multiplyScalar(clamp(w.local.dot(this.body.dir[w.part]!), 0, this.body.len[w.part]!)).applyQuaternion(pose.q[w.part]!).add(pose.p[w.part]!);
    const n = _x.subVectors(out, mid);
    if (n.lengthSq() < 1e-5) n.set(0, 0, 1).applyQuaternion(pose.q[w.part]!);
    n.normalize();
    // The hand's length runs from wrist to palm, on from the forearm: the wrist stops short on the elbow's side.
    const from = this.rag.toWorld(w.part, w.local, _y).sub(this.rag.p[ARMS[this.guardArm][1]]!).normalize().negate();
    from.addScaledVector(n, -from.dot(n)).normalize();
    return out.addScaledVector(n, 0.04).addScaledVector(from, 0.085);
  }

  // ───────────── falling, lying, getting up ─────────────

  fall(soft: number, s: Senses | null): void {
    if (this.phase === 'falling' || this.phase === 'down') return;
    this.phase = 'falling';
    this.t = 0;
    this.falls++;
    this.fallSoft = soft;
    this.swing = null;
    this.pin = 0;
    this.lostT = 0;
    this.restT = 0;
    this.ward = 0;
    this.mp.clip = null;
    this.fallDir.set(this.rag.comV.x, 0, this.rag.comV.z);
    if (s && this.cond.awake > 0.5 && this.voiceT <= 0 && !this.infected) (s.emit({ t: 'voice', who: this, kind: 'effort', k: 0.7 }), (this.voiceT = 2));
  }
  /** Wish = the body as it is, with a chosen attitude laid over it. */
  private overlay(att: keyof typeof ATT, k: number, from: readonly Quaternion[] | null): void {
    const a = ATT[att], { pose, rag, body } = this;
    pose.q[0]!.copy(rag.q[0]!);
    pose.p[0]!.copy(rag.p[0]!);
    for (let i = 1; i < N; i++) {
      const d = PARTS[i]!, id = d.id.replace(/[LR]$/, ''), sd = d.side, rel = _q;
      if (id === 'thigh') rel.setFromAxisAngle(X, -a.hip).multiply(_q2.setFromAxisAngle(Z, sd * 0.08));
      else if (id === 'shin' || id === 'farm') rel.setFromAxisAngle(body.hinge[i]!, (id === 'shin' ? a.knee : a.elbow) - body.flex0[i]!);
      else if (id === 'uarm') rel.setFromUnitVectors(body.dir[i]!, _v.set(sd * Math.sin(a.out), -Math.cos(a.out) * Math.cos(a.arm), Math.sin(a.arm)).normalize());
      else if (id === 'foot') rel.setFromAxisAngle(X, 0.45);
      else if (id === 'hand') rel.identity();
      else rel.setFromAxisAngle(X, id === 'abdomen' ? a.waist : id === 'chest' ? a.chest : a.head);
      if (from) rel.copy(_q3.copy(from[i]!).slerp(rel, k));
      pose.q[i]!.copy(pose.q[d.parent]!).multiply(rel);
    }
    pose.fk();
  }
  private falling(dt: number, s: Senses): void {
    const { rag, cond, pose, level } = this;
    rag.upright = false;
    rag.floor = false;
    rag.brake = 0;
    rag.assist *= Math.exp(-dt / Math.max(0.04, this.fallSoft * 0.5));
    if (rag.assist < 0.03) rag.assist = 0;
    const awake = cond.awake > 0.45;
    if (Math.hypot(rag.comV.x, rag.comV.z) > 0.3) this.fallDir.lerp(_v.set(rag.comV.x, 0, rag.comV.z), 0.2);
    if (this.t < dt * 1.5) for (let i = 1; i < N; i++) this.rel0[i]!.copy(rag.q[PARTS[i]!.parent]!).invert().multiply(rag.q[i]!);
    if (awake) this.overlay('guard', smooth(0, 0.3, this.t) * 0.85, this.rel0);
    else this.overlay('felled', smooth(0, 0.45, this.t) * 0.8, this.rel0);
    rag.tone = awake ? 0 : 0.5 * Math.exp(-this.t / 0.7);
    const chest = rag.p[P.chest]!, h = chest.y - rag.ground;
    const d = _x.copy(this.fallDir).setY(0);
    if (d.lengthSq() < 0.01) d.set(0, 0, 1).applyQuaternion(rag.q[P.chest]!).setY(0);
    d.normalize();
    const back = d.dot(_v.set(0, 0, 1).applyQuaternion(rag.q[P.chest]!)) < -0.2;
    if (awake) {
      const lat = _y.set(d.z, 0, -d.x);
      for (const k of [0, 1] as const) {
        if (cond.arm[k] < 0.3) continue;
        const sh = rag.p[ARMS[k][0]]!, sd = k === 0 ? 1 : -1;
        const across = Math.sign(_v.set(sd, 0, 0).applyQuaternion(rag.q[P.chest]!).dot(lat)) || sd;
        // Reach for the ground (or the wall) where the trunk is about to arrive.
        const t = _w.copy(sh).addScaledVector(d, back ? 0.24 : 0.42).addScaledVector(lat, across * (back ? 0.26 : 0.1));
        t.y = Math.max(rag.ground + 0.06, sh.y - 0.5);
        const wall = level.free(_v.copy(sh), _z.subVectors(t, sh).normalize(), 0.75);
        if (wall < 0.7) t.copy(sh).addScaledVector(_z, Math.max(0.15, wall - 0.12));
        pose.reach(ARMS[k], t, smooth(0.04, 0.22, this.t) * (0.55 + 0.45 * this.rng.next() * 0 + 0.3), undefined, true);
        for (const i of ARMS[k]) rag.effort[i] = 1.15;
      }
      const hd = smooth(0, 0.18, this.t);
      pose.turn(P.head, _q.setFromAxisAngle(_v.set(1, 0, 0).applyQuaternion(rag.q[P.chest]!), (back ? 0.55 : -0.35) * hd));
    }
    // Conscious people fall in a controlled way: knees give, trunk stays braced; others just drop.
    for (let i = 1; i < N; i++) rag.strength[i] = rag.strength[i]! * (awake ? (isLeg(i) ? 0.36 : 0.62) : 0.05);
    const low = rag.com.y - rag.ground < 0.5 || h < 0.55;
    const still = rag.kinetic < 14;
    this.restT = low && still ? this.restT + dt : 0;
    if (this.restT > 0.14 || (this.t > 4 && low)) this.settleDown(s);
    // Caught themselves after all (against a wall, on a step).
    else if (this.t > 0.5 && this.t < 3 && !low && still && awake && cond.canStand && rag.poly.length && rag.over < 0.02) this.recover();
  }
  private recover(): void {
    const { rag, mp } = this;
    this.phase = 'up';
    this.t = 0;
    mp.yaw = headingOf(rag.q[0]!);
    this.goal.yaw = mp.yaw;
    this.planV.copy(rag.comV).setY(0);
    this.alignTo(null);
    rag.resync();
  }
  private settleDown(s: Senses): void {
    this.phase = 'down';
    this.t = 0;
    this.restT = 0;
    this.rag.assist = 0;
    for (let i = 1; i < N; i++) this.rel0[i]!.copy(this.rag.q[PARTS[i]!.parent]!).invert().multiply(this.rag.q[i]!);
    this.restNeed = (this.infected ? 0.8 : 1.1) + 2.6 * this.cond.pain + this.rng.next() * 1.1;
    this.riseTry = 0;
    if (this.cond.oneLeg) this.restNeed += 0.5 + 1.5 * this.rng.next();
    this.crawlAt = (this.infected ? 0.45 : 0.8 + 0.9 * this.cond.pain) + 0.7 * this.rng.next();
    this.bout = 0;
    s.emit({ t: 'down', who: this });
  }
  private lying(dt: number, s: Senses): void {
    const { rag, cond } = this;
    rag.upright = false;
    rag.floor = false;
    const awake = cond.awake > 0.45;
    if (!awake) {
      if (this.crawl.on) this.slump();
      // Nobody home: only tissue stiffness, then sleep.
      const k = Math.exp(-this.t * 2.5) * 0.1;
      rag.tone *= Math.exp(-dt * 3);
      for (let i = 0; i < N; i++) rag.strength[i] = k;
      rag.assist = 0;
      this.overlay('slack', 0.4, this.rel0);
      return;
    }
    this.breath += dt * (1.6 + 2 * cond.pain);
    if (this.crawling(dt, s)) return;
    const curl = smooth(0.2, 2.6, this.t) * (0.4 + 0.3 * cond.pain);
    this.overlay(cond.pain > 0.12 ? 'curl' : 'guard', curl, this.rel0);
    this.pose.turn(P.chest, _q.setFromAxisAngle(_v.set(1, 0, 0).applyQuaternion(rag.q[P.abdomen]!), Math.sin(this.breath) * 0.035));
    // Hurt badly, nobody lies still: heels drag, knees come up and go down again.
    if (cond.pain > 0.25)
      for (const k of [0, 1] as const) {
        if (cond.lostLeg[k]) continue;
        const u = Math.sin(this.breath * (0.62 + 0.1 * k) + k * 2.3 + this.nerve * 6), a = 0.42 * cond.pain * u;
        this.pose.turn(LEGS[k][0], _q.setFromAxisAngle(_v.set(1, 0, 0).applyQuaternion(rag.q[0]!), -a));
        this.pose.turn(LEGS[k][1], _q.setFromAxisAngle(_v.copy(this.body.hinge[LEGS[k][1]]!).applyQuaternion(rag.q[LEGS[k][0]]!), 0.9 * Math.max(0, a)));
      }
    this.attitude(dt, s, false);
    for (let i = 1; i < N; i++) rag.strength[i] = rag.strength[i]! * (isArm(i) ? 0.45 : 0.24 + 0.14 * cond.pain) * smooth(0, 0.6, this.t);
    if (this.t > this.restNeed && cond.canStand && (!cond.oneLeg || cond.stamina > 0.47) && !this.held && rag.kinetic < 25) {
      if (this.beginRise()) return;
      this.restNeed = this.t + 0.8;
      // Wedged somewhere the captured get-ups do not fit: after a few tries simply shift about first.
      this.riseTry++;
    }
  }

  // ───────────── on the belly ─────────────

  private crawlAt = 1;
  /** Seconds left of this stretch (positive) or of the rest after it (negative). */
  private bout = 0;
  private veer = 0;
  private veerT = 0;
  /** Stop crawling: whatever the body does now starts from how it lies. */
  private slump(): void {
    this.crawl.on = false;
    this.rag.floor = false;
    this.rag.assist = 0;
    this.stir = Math.max(this.stir, 1.5);
    for (let i = 1; i < N; i++) this.rel0[i]!.copy(this.rag.q[PARTS[i]!.parent]!).invert().multiply(this.rag.q[i]!);
    this.pose.p[0]!.copy(this.rag.p[0]!);
    this.rag.resync();
  }
  /** Someone who cannot get up, but is awake and has an arm to pull with. Returns whether that is what they are doing. */
  private crawling(dt: number, s: Senses): boolean {
    const { crawl, cond, rag, mp } = this, arms = Math.max(cond.arm[0], cond.arm[1]);
    const able = cond.awake > (crawl.on ? 0.46 : 0.52) && arms > 0.35 && !this.held && (this.infected || cond.wind > 0.08);
    if (!crawl.on) {
      if (!able || this.t < this.crawlAt || rag.kinetic > 40 || (cond.canStand && !cond.oneLeg && this.riseTry < 2)) return false;
      if (!s.threat && !this.infected && this.mood === 'calm') return false;
      crawl.begin(rag);
      rag.resync();
      this.path.length = 0;
      this.pathT = 0;
      this.bout = 4 + 4 * this.rng.next();
    } else if (!able) {
      this.slump();
      return false;
    }
    // Strong enough to try standing: from the belly, as the captured get-ups do.
    if (cond.canStand && (!cond.oneLeg || cond.stamina > 0.47) && this.t > this.restNeed && crawl.t > 1 && crawl.stun <= 0 && rag.kinetic < 40) {
      if (this.beginRise()) {
        crawl.on = false;
        if (!this.infected) this.setMood('flee');
        return true;
      }
      this.restNeed = this.t + 1.5;
    }
    const me = rag.p[0]!, way = this.dragWay(dt, s, me);
    // A stretch, then a breather with the head down, longer as the strength goes. The infected do not rest.
    if (!this.infected) {
      this.bout -= dt;
      if (this.bout < -(0.9 + 2.2 * (1 - cond.stamina) + (s.threat && s.threat.distanceTo(me) > 9 ? 3 : 0))) this.bout = (3 + 4 * this.rng.next()) * (0.4 + 0.6 * cond.stamina);
    } else this.bout = 1;
    const push = (cond.leg[0] > 0.3 && !cond.lostLeg[0]) || (cond.leg[1] > 0.3 && !cond.lostLeg[1]), both = Math.min(cond.arm[0], cond.arm[1]) > 0.35;
    const most = (this.infected ? 0.52 + 0.34 * this.rush : 0.5) * this.pace * (0.45 + 0.55 * Math.min(1, cond.stamina * 1.15, 0.4 + cond.wind)) * (both ? 1 : 0.62) * (push ? 1 : 0.8);
    const going = this.bout > 0 && way.pace > 0;
    crawl.step(dt, this.pose, rag, cond, this.level, way.yaw, going ? most * way.pace : 0);
    mp.yaw = this.goal.yaw = crawl.yaw;
    mp.pos.set(me.x, rag.ground, me.z);
    this.rootY = rag.ground;
    for (const p of crawl.plants) {
      s.emit({ t: 'drag', who: this, hand: p.hand, at: p.at, yaw: crawl.yaw });
      if (this.voiceT <= 0 && !this.infected && this.rng.next() < 0.3) (s.emit({ t: 'voice', who: this, kind: 'effort', k: 0.5 }), (this.voiceT = 1.6));
    }
    // Breathers: a hand goes to the wound.
    if (going || !crawl.prone) (this.guardDelay = 0.35), (this.guardW += (0 - this.guardW) * damp(5, dt));
    else this.attitude(dt, s, false);
    const stun = clamp01(crawl.stun * 2), w = smooth(0, 0.6, crawl.t) * (1 - 0.9 * stun);
    for (let i = 1; i < N; i++) rag.strength[i] = Math.max(isArm(i) || i <= P.head ? 0.55 : 0, rag.strength[i]!) * (going || !crawl.prone ? 0.9 : 0.6) * (0.25 + 0.75 * w);
    for (const k of [0, 1] as const) if (cond.lostLeg[k] || cond.leg[k] < 0.3) for (const i of LEGS[k]) (rag.strength[i] = rag.strength[i]! * 0.35), (rag.loose[i] = 0.75);
    // A hand with weight on it gives to the ground instead of wrestling with it.
    for (const k of [0, 1] as const) if (rag.touching[ARMS[k][2]]) rag.effort[ARMS[k][2]] = WRIST;
    rag.floor = true;
    rag.slack = 0.14;
    rag.brake = 0;
    rag.assist += ((going || !crawl.prone ? 0.85 : 0.4) * w - rag.assist) * damp(stun > 0 ? 18 : 7, dt);
    return true;
  }
  /** Where to drag oneself: at the player when infected, otherwise away. `pace` 0…1. */
  /** How far someone on their belly can go that way (m): along a ramp, but not up a step or over an edge. */
  private room(yaw: number, far: number): number {
    const c = this.rag.p[P.chest]!, x = Math.sin(yaw), z = Math.cos(yaw), y = this.level.ground(c.x, c.y + 0.1, c.z, 1) ?? this.rag.ground, n = this.level.ground(c.x + x * 0.5, y + 0.45, c.z + z * 0.5, 1.2);
    if (n === null || n < y - 0.22) return 0.4;
    const up = n - y < 0.22 ? (n - y) * 2 : 0;
    return this.level.free(_w.set(c.x, y + 0.16, c.z), _v.set(x, up, z).normalize(), far);
  }
  private dragWay(dt: number, s: Senses, me: Vector3): { yaw: number; pace: number } {
    const { crawl } = this, T = s.threat, o = _way;
    this.pathT -= dt;
    this.mp.pos.set(me.x, this.rag.ground, me.z);
    if (this.infected) {
      if (!T) return (o.yaw = crawl.yaw), (o.pace = 0), o;
      if (this.pathT <= 0) this.go(T, s, 0.8 + 0.4 * this.rng.next());
      if (!this.path.length) this.path.push(new Vector3(T.x, this.rag.ground, T.z));
    } else if (!this.path.length && this.pathT <= 0 && s.nav) {
      let best: Vector3 | null = null, bs = -1e9;
      const dT = T ? Math.hypot(T.x - me.x, T.z - me.z) + 0.1 : 1;
      for (let k = 0; k < 9; k++) {
        const p = s.nav.random(() => this.rng.next(), T ?? undefined, 3);
        if (!p) continue;
        const b = Math.hypot(p.x - me.x, p.z - me.z), ahead = ((p.x - me.x) * Math.sin(crawl.yaw) + (p.z - me.z) * Math.cos(crawl.yaw)) / (b + 0.1);
        const side = T ? ((p.x - me.x) * (me.x - T.x) + (p.z - me.z) * (me.z - T.z)) / (b * dT + 0.1) : 0;
        const v = side * 4 + ahead * 1.2 - Math.abs(b - 5) * 0.25;
        if (b > 1.2 && v > bs && Math.abs(p.y - this.rag.ground) < 0.3 + b * 0.36) (bs = v), (best = p);
      }
      if (best) this.go(best, s, 20);
      else this.pathT = 1;
    }
    while (this.path.length && Math.hypot(this.path[0]!.x - me.x, this.path[0]!.z - me.z) < 0.5) this.path.shift();
    const p = this.path[0];
    // Nowhere to go, or it is steeper than a ramp: far enough.
    if (!p || Math.abs(p.y - this.rag.ground) > 0.3 + Math.hypot(p.x - me.x, p.z - me.z) * 0.36) {
      if (T && !p) o.yaw = Math.atan2(me.x - T.x, me.z - T.z) + (this.infected ? Math.PI : 0);
      else o.yaw = crawl.yaw;
      return (o.pace = p || !T || !s.nav ? (s.nav ? 0 : 1) : 0.6), o;
    }
    o.yaw = Math.atan2(p.x - me.x, p.z - me.z);
    o.pace = 1;
    // Something in the way at floor height: round it, on the side with more room.
    if ((this.veerT -= dt) <= 0) {
      const f = this.room(crawl.yaw, 1);
      if (f < 0.72 || crawl.stuck > 1.5) {
        const a = this.room(crawl.yaw + 0.9, 1.5), b = this.room(crawl.yaw - 0.9, 1.5);
        this.veer = crawl.yaw + (Math.abs(a - b) < 0.05 ? (this.nerve > 0.5 ? 1 : -1) : a > b ? 1 : -1) * (f < 0.45 ? 1.5 : 1);
        this.veerT = 0.9;
        if (crawl.stuck > 1.5) (crawl.stuck = 0), (this.path.length = 0), (this.pathT = 0), (this.veerT = 1.8);
      }
    }
    if (this.veerT > 0) o.yaw = this.veer;
    return o;
  }

  /** Move the playhead's root so the captured hips lie on the real ones. */
  private alignTo(hipYaw: number | null): void {
    const { mp, rag } = this;
    if (hipYaw !== null) mp.yaw = hipYaw;
    const c = Math.cos(mp.yaw), s = Math.sin(mp.yaw), k = mp.k, h = mp.hip;
    mp.pos.set(rag.p[0]!.x - (h.x * c + h.z * s) * k, 0, rag.p[0]!.z - (-h.x * s + h.z * c) * k);
    this.rootY = this.level.ground(rag.p[0]!.x, rag.p[0]!.y + 0.25, rag.p[0]!.z, 1.6) ?? rag.ground;
    mp.pos.y = this.rootY;
  }
  private beginRise(): boolean {
    const { rag, mp, lib, body, level } = this;
    // Head room and a floor flat enough to push off from.
    if (level.free(_v.copy(rag.p[0]!).setY(rag.p[0]!.y + 0.15), UP, 1.7) < 1.55) return false;
    const spine = _x.subVectors(rag.p[P.head]!, rag.p[0]!).setY(0);
    const bodyYaw = Math.atan2(spine.x, spine.z);
    // The captured starts that look most like how they lie now.
    let best = Infinity, at = -1, yaw = 0;
    const q = new Quaternion(), r = new Quaternion(), hip = new Vector3();
    for (const set of ['upFront', 'upSide', 'upBack'] as const)
      for (const c of lib.clips(set))
        for (let f = c.start; f < c.start + c.n * 0.3; f += 6) {
          lib.hip(f, hip);
          if (hip.y > 0.45) continue;
          // Heading that lays the captured spine along the real one.
          const up = _v.set(0, 1, 0).applyQuaternion(lib.quat(f, lib.jointOf[P.abdomen]!, q));
          const y = angDiff(bodyYaw, Math.atan2(up.x, up.z));
          const Y = _q3.setFromAxisAngle(UP, y);
          let cost = 0;
          for (let i = 0; i < N; i++) {
            r.copy(Y).multiply(lib.quat(f, lib.jointOf[i]!, q)).multiply(body.align[i]!);
            cost += (i < 3 ? 3 : isLeg(i) ? 1.4 : 0.8) * r.angleTo(rag.q[i]!) ** 2;
          }
          if (cost < best) (best = cost), (at = f), (yaw = y);
        }
    if (at < 0) return false;
    const clip = lib.meta.clips[lib.clipOf[at]!]!;
    mp.clip = clip;
    mp.yaw = yaw;
    lib.hip(at, mp.hip);
    this.alignTo(null);
    // Start from the body as it lies; the difference melts into the captured motion.
    const inv = new Quaternion().setFromAxisAngle(UP, -yaw);
    const byJoint = new Map(lib.jointOf.map((j, i) => [j, i]));
    const hipNow = _w.copy(rag.p[0]!).sub(mp.pos).applyQuaternion(inv).divideScalar(mp.k);
    mp.setFrom((j, out) => {
      const i = byJoint.get(j);
      if (i === undefined) return false;
      out.copy(inv).multiply(rag.q[i]!).multiply(_q2.copy(body.align[i]!).invert());
      return true;
    }, hipNow.clone());
    mp.halfLife = 0.34;
    mp.cut(at);
    mp.rate = clamp(1.12 - 0.35 * this.cond.pain - 0.15 * (1 - this.cond.wind), 0.7, 1.1) * this.pace;
    this.phase = 'rising';
    this.t = 0;
    this.riseErr = 0;
    this.leanX = this.leanZ = this.hopT = this.waited = 0;
    if (this.cond.oneLeg) mp.rate = Math.max(0.95, mp.rate * 1.2);
    this.risePace = mp.rate;
    this.footOff[0]!.set(0, 0, 0);
    this.footOff[1]!.set(0, 0, 0);
    rag.resync();
    return true;
  }
  private rising(dt: number, s: Senses): void {
    const { rag, mp, cond, pose, body } = this;
    rag.upright = this.t > 1.6;
    rag.floor = true;
    rag.slack = 0.14;
    rag.brake = 0;
    const c = mp.clip!;
    this.goal.yaw = mp.yaw;
    mp.update(dt, this.goal);
    this.ground(dt);
    mp.follow(rag.p[0]!, dt, 0.06, 3);
    mp.apply(pose, body);
    this.base.copy(pose);
    // With one leg: the weight goes over the foot that is there as the hands come off the floor, and stays there.
    if (cond.oneLeg) {
      const k = cond.lostLeg[0] ? 1 : 0, high = pose.p[0]!.y - this.rootY, w = smooth(0.36, 0.5, high), f = LEGS[k][2];
      if (w > 0) {
        if (rag.down[k] && this.hopT <= 0) (this.hopT = 1), this.plant[k]!.copy(rag.p[f]!);
        const at = this.hopT > 0 ? this.plant[k]! : rag.p[f]!, h = _v.set(0, 0, 0.045).applyQuaternion(rag.q[f]!);
        // (From where the hips really are, a hand's breadth at a time.)
        const o = _x.set(at.x + h.x - rag.com.x - 0.2 * rag.comV.x, 0, at.z + h.z - rag.com.z - 0.2 * rag.comV.z).clampLength(0, 0.1);
        this.leanX += ((rag.p[0]!.x + o.x - pose.p[0]!.x) * w - this.leanX) * damp(16, dt);
        this.leanZ += ((rag.p[0]!.z + o.z - pose.p[0]!.z) * w - this.leanZ) * damp(16, dt);
        // Hands stay down until the foot has the weight; only then up.
        const off = Math.hypot(at.x + h.x - rag.com.x, at.z + h.z - rag.com.z), low = high < 0.72 * body.legLen;
        if (low && off > 0.1 && this.waited < 2) (this.waited += dt), (mp.rate += (0.12 - mp.rate) * damp(9, dt));
        else mp.rate += (this.risePace - mp.rate) * damp(6, dt);
        for (let i = 0; i < N; i++) (pose.p[i]!.x += this.leanX), (pose.p[i]!.z += this.leanZ);
        if (this.hopT > 0) {
          const q = pose.q[f]!.clone();
          pose.reach(LEGS[k], _w.copy(at).setY(this.floorAt(at.x, at.z) + body.ankle), w);
          pose.q[f]!.copy(q);
        }
        this.tuck(k ? 0 : 1, w);
      }
      rag.brake = w;
      if (high > 0.9 * body.legLen && this.t > 1.2 && rag.reach < 0.03 && this.speed < 0.35 && _v.set(0, 1, 0).applyQuaternion(rag.q[P.chest]!).y > 0.86) return this.upright(s);
      // Tipping over after all: hop after it.
      if (high > 0.86 * body.legLen && rag.reach > 0.1 && rag.reach < 0.6 && _v.set(0, 1, 0).applyQuaternion(rag.q[P.chest]!).y > 0.7) return this.upright(s);
    }
    // Nothing of the wish below the floor.
    for (const i of [P.handL, P.handR, P.shinL, P.shinR, P.footL, P.footR]) {
      const lim = this.floorAt(pose.p[i]!.x, pose.p[i]!.z) + (i === P.footL || i === P.footR ? 0.06 : 0.045);
      if (pose.p[i]!.y < lim) pose.p[i]!.y = lim;
    }
    rag.assist = smooth(0, 0.9, this.t);
    let e = 0;
    for (const i of [0, 1, 2]) e += rag.p[i]!.distanceTo(pose.p[i]!) / 3;
    this.riseErr = e > 0.3 ? this.riseErr + dt : 0;
    if (cond.awake < 0.45 || !cond.canStand || this.riseErr > 0.45 || (this.t > 0.6 && rag.assist > 0.5 && this.reflex.sag > 1.4 && this.reflex.active)) {
      this.phase = 'up';
      this.fall(0.1, s);
      return;
    }
    if (mp.frame >= c.start + c.n - 12) this.upright(s);
  }
  private leanX = 0;
  private waited = 0;
  private risePace = 1;
  private leanZ = 0;
  /** Up again. */
  private upright(s: Senses): void {
    const { mp } = this;
    mp.clip = null;
    this.planV.set(0, 0, 0);
    mp.halfLife = 0.16;
    mp.rate = 1;
    mp.pos.x += this.leanX;
    mp.pos.z += this.leanZ;
    this.hopT = 0;
    this.phase = 'up';
    this.t = 0;
    this.streak = 0;
    this.wasDown = [true, true];
    s.emit({ t: 'up', who: this });
    if (!this.infected && this.mood === 'calm') this.setMood('wary');
    this.pathT = 0;
  }

  // ───────────── mind ─────────────

  private mind(dt: number, s: Senses): void {
    const g = this.goal, me = this.rag.p[0]!, T = s.threat;
    g.vx = g.vz = 0;
    this.pathT -= dt;
    const toT = T ? Math.atan2(T.x - me.x, T.z - me.z) : this.mp.yaw;
    const dT = T ? Math.hypot(T.x - me.x, T.z - me.z) : 99;
    if (this.infected) {
      this.setMood('hunt');
      if (!T) return this.wander(dt, s, 0.5);
      if (dT > 0.75) this.head(T, (dT < 2 ? 1 : 1 + 1.3 * this.rush) * (0.95 * this.pace + 0.45 * this.nerve), s, 0.5);
      else g.yaw = toT;
      return;
    }
    switch (this.mood) {
      case 'calm':
        return this.wander(dt, s, 0.95);
      case 'wary':
        g.yaw = toT;
        if (T && dT < 1.7) this.away(T, 0.8);
        if (this.moodT > 9 + 6 * this.nerve) this.setMood('calm');
        return;
      case 'back':
        g.yaw = toT;
        if (T && dT < 6) this.away(T, 1.05);
        if (this.moodT > 7) this.setMood(this.cond.pain > 0.3 ? 'flee' : 'wary');
        return;
      case 'cower':
        g.yaw = toT;
        if (this.moodT > 5 + 5 * (1 - this.nerve)) this.setMood(this.cond.pain > 0.25 || dT < 4 ? 'flee' : 'wary');
        return;
      case 'flee': {
        if (!this.path.length || this.pathT <= 0) {
          let best: Vector3 | null = null, bs = -1e9;
          for (let k = 0; k < 7 && s.nav; k++) {
            const p = s.nav.random(() => this.rng.next(), T ?? me, 6);
            if (!p) continue;
            const a = T ? Math.hypot(p.x - T.x, p.z - T.z) : 0, b = Math.hypot(p.x - me.x, p.z - me.z);
            const side = T ? ((p.x - me.x) * (me.x - T.x) + (p.z - me.z) * (me.z - T.z)) / (b * dT + 0.1) : 0;
            const v = a - b * 0.35 + side * 4;
            if (v > bs) (bs = v), (best = p);
          }
          if (best) this.go(best, s, 4);
          else if (T) return this.away(T, 2.6);
        }
        this.follow(3.3 * this.pace, s);
        if (this.moodT > 6 + 5 * (1 - this.nerve) && dT > 7) this.setMood('wary');
        return;
      }
      case 'hunt':
        this.setMood('wary');
    }
  }
  private away(T: Vector3, v: number): void {
    const me = this.rag.p[0]!, dx = me.x - T.x, dz = me.z - T.z, l = Math.hypot(dx, dz) + 1e-3;
    _v.set(dx / l, 0, dz / l);
    const f = this.level.free(_w.copy(me), _v, 1.4);
    // Back against something: slide along it.
    if (f < 0.8) _v.set(-_v.z * (this.nerve > 0.8 ? -1 : 1), 0, _v.x * (this.nerve > 0.8 ? -1 : 1));
    if (this.level.free(_w.copy(me), _v, 0.8) < 0.6) return;
    this.goal.vx = _v.x * v;
    this.goal.vz = _v.z * v;
  }
  private wander(dt: number, s: Senses, v: number): void {
    this.wanderT -= dt;
    if (this.path.length) {
      this.follow(v * this.pace, s);
      if (!this.path.length) this.wanderT = this.rng.range(3, 9);
    } else if (this.wanderT < 0 && s.nav) {
      const p = s.nav.random(() => this.rng.next());
      if (p && Math.abs(p.y - this.rootY) < 3) this.go(p, s, 30);
      this.wanderT = this.rng.range(3, 9);
    }
  }
  private go(to: Vector3, s: Senses, keep: number): void {
    this.path = s.nav?.path(_v.copy(this.mp.pos), to) ?? [];
    this.path.shift();
    this.pathT = keep;
    this.bored = 0;
  }
  private head(to: Vector3, v: number, s: Senses, every: number): void {
    if (this.pathT <= 0 || this.aim.distanceTo(to) > 1.5) {
      this.aim.copy(to);
      this.go(to, s, every + this.rng.next() * 0.3);
    }
    if (this.path.length) this.follow(v, s);
    else {
      const me = this.rag.p[0]!, d = Math.hypot(to.x - me.x, to.z - me.z) + 1e-3;
      this.goal.vx = ((to.x - me.x) / d) * v;
      this.goal.vz = ((to.z - me.z) / d) * v;
      this.goal.yaw = Math.atan2(to.x - me.x, to.z - me.z);
    }
  }
  private follow(v: number, s: Senses): void {
    const me = this.mp.pos, g = this.goal;
    while (this.path.length && Math.hypot(this.path[0]!.x - me.x, this.path[0]!.z - me.z) < (this.path.length > 1 ? 0.35 + v * 0.08 : 0.3)) this.path.shift();
    const p = this.path[0];
    if (!p) return;
    let dx = p.x - me.x, dz = p.z - me.z;
    const l = Math.hypot(dx, dz) + 1e-3;
    dx /= l;
    dz /= l;
    // Loose props and other people are not on the map: steer round them.
    const hip = _w.copy(this.rag.p[0]!);
    let turn = 0, slow = 1;
    const f = this.level.free(hip.setY(this.rootY + 0.5), _v.set(dx, 0, dz), 1.1);
    if (f < 1) {
      const a = this.level.free(hip, _x.set(dx, 0, dz).applyAxisAngle(UP, 0.7), 1.3), b = this.level.free(hip, _y.set(dx, 0, dz).applyAxisAngle(UP, -0.7), 1.3);
      turn = (a >= b ? 1 : -1) * (1.1 - f) * 0.9;
    }
    for (const o of s.others) {
      if (o === this) continue;
      const ox = o.rag.p[0]!.x - me.x, oz = o.rag.p[0]!.z - me.z, d = Math.hypot(ox, oz);
      const ahead = (ox * dx + oz * dz) / (d + 1e-3);
      if (d > 2 || ahead < 0) continue;
      turn += (ox * dz - oz * dx > 0 ? -1 : 1) * (2 - d) * 1.1 * ahead;
      if (!this.infected) slow = Math.min(slow, 0.35 + 0.65 * clamp01(1 + (d - 1.1) * 1.4 * ahead));
    }
    if (turn) {
      const w = _v.set(dx, 0, dz).applyAxisAngle(UP, clamp(turn, -1.2, 1.2));
      dx = w.x;
      dz = w.z;
    }
    // Slow into corners and arrivals; leaning into a wall for a while means the way is shut.
    const face = Math.atan2(dx, dz), off = Math.abs(angDiff(face, this.mp.yaw));
    const k = slow * (off > 1.2 ? 0.35 : 1 - 0.35 * clamp01(off));
    const arrive = this.path.length === 1 ? clamp01(l / (0.5 + v * (v > 1.6 ? 0.85 : 0.4))) : 1;
    g.vx = dx * v * k * Math.max(0.35, arrive);
    g.vz = dz * v * k * Math.max(0.35, arrive);
    g.yaw = face;
    this.bored = this.speed < v * 0.25 ? this.bored + 1 / 60 : 0;
    if (this.bored > 1.4) {
      this.path.length = 0;
      this.pathT = 0;
      this.bored = 0;
    }
  }

  // ───────────── small things ─────────────

  private footfalls(s: Senses): void {
    for (const k of [0, 1] as const) {
      const d = this.rag.down[k] || false;
      if (d && !this.wasDown[k] && (this.phase === 'up' || this.phase === 'rising')) {
        const f = LEGS[k][2];
        s.emit({ t: 'step', who: this, at: this.rag.p[f]!.clone().setY(this.rag.footGround[k]), speed: clamp(this.speed * 0.6 + Math.abs(this.rag.v[f]!.y) * 0.4, 0.25, 4), scuff: this.pin > 0.3 || this.cond.leg[k] < 0.6 });
      }
      this.wasDown[k] = d;
    }
  }
  private expression(dt: number, s: Senses): void {
    const { face, cond } = this;
    const out = cond.awake < 0.3;
    this.blink -= dt;
    if (this.blink < 0) this.blink = this.rng.range(1.6, 5.2);
    const lid = this.blink < 0.14 ? 1 : 0;
    const act = this.reflex.active ? 1 : 0;
    const to = (k: 'jaw' | 'lids' | 'brow' | 'grimace', v: number, r: number): void => void (face[k] += (v - face[k]) * damp(r, dt));
    to('lids', out ? 0.8 : Math.max(lid, 0.1 + 0.55 * act * (0.4 + cond.pain) + 0.22 * cond.pain), lid || this.blink > 1.5 ? 32 : 12);
    to('grimace', out ? 0 : clamp01(0.9 * act + 0.75 * cond.pain), act ? 14 : 3);
    to('brow', out ? 0.1 : clamp01(this.startle + (this.mood === 'back' || this.mood === 'flee' ? 0.6 : 0)), 8);
    to('jaw', out ? 0.32 : clamp01(0.16 * act + 0.22 * cond.pain * (0.6 + 0.4 * Math.sin(this.breath)) + 0.2 * this.startle + (this.speed > 2 ? 0.18 : 0)), 8);
    for (const k of [0, 1] as const) {
      const guard = this.guardArm === k ? this.guardW : 0;
      const w = this.phase === 'falling' || this.ward > 0.4 ? 0.08 : guard > 0.4 ? 0.42 : out ? 0.34 : this.phase === 'rising' || this.crawl.on ? 0.16 : this.speed > 2 ? 0.55 : 0.3;
      face.curl[k] += (w - face.curl[k]) * damp(9, dt);
    }
    if (!out && !this.infected && this.voiceT <= 0 && (cond.pain > 0.25 || this.speed > 2.6)) {
      const throat = this.trauma.holes.some((h) => h.part === P.head && h.art > 0.4), bad = this.trauma.cuts.length > 0 || cond.pain > 0.45;
      const kind: Voice = throat ? 'gurgle' : bad && this.phase === 'down' ? (this.trauma.cuts.length && this.rng.next() < 0.45 ? 'scream' : 'groan') : 'breath';
      s.emit({ t: 'voice', who: this, kind, k: cond.pain * (0.4 + 0.6 * cond.stamina) });
      this.voiceT = (kind === 'breath' ? 2.4 : 1.7) + this.rng.next() * 2.5;
    } else if (this.infected && !out && this.voiceT <= 0) {
      s.emit({ t: 'voice', who: this, kind: 'growl', k: 0.3 });
      this.voiceT = 3 + this.rng.next() * 6;
    }
  }
  refreshRig(): void {
    this.rig.update(this.rag, this.face);
  }
  /** Unconscious, and come to rest: nothing left to compute but the physics engine's own sleep check. */
  get idleBody(): boolean {
    this.rag.limp = this.phase === 'down' && this.cond.awake < 0.3 && this.t > 1.5 && !this.held && this.stir <= 0;
    return this.rag.limp && this.rag.settled;
  }
  dispose(): void {
    this.rag.dispose();
  }
}
/** How much of a runaway body's extra speed the legs take up (all of it, and the two would chase each other). */
const PRESS = 0.4;
/** Wrist strength with the hand on the floor. */
const WRIST = 0.15;
const IDLE: ClipSet[] = ['idle'], MOVE: ClipSet[] = ['idle', 'move'], LIMPL: ClipSet[] = ['limpL'], LIMPR: ClipSet[] = ['limpR'], HOPL: ClipSet[] = ['hopR'], HOPR: ClipSet[] = ['hopL'], CROUCH: ClipSet[] = ['crouch'], DAZE: ClipSet[] = ['daze'], DREAD: ClipSet[] = ['dread'], RAGE: ClipSet[] = ['dread', 'daze'], RUSH: ClipSet[] = ['dread', 'daze', 'move'];
const scaleGoal = (g: Goal, k: number): void => void ((g.vx *= k), (g.vz *= k));
const headingOf = (q: Quaternion): number => Math.atan2(_h.set(0, 0, 1).applyQuaternion(q).x, _h.z);
const body2 = (b: Body): number => b.len[P.uarmL]! + b.len[P.farmL]! + 0.02;
const X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1), UP = new Vector3(0, 1, 0);
const _h = new Vector3(), _v = new Vector3(), _w = new Vector3(), _x = new Vector3(), _y = new Vector3(), _z = new Vector3();
const _t = new Vector3(), _way = { yaw: 0, pace: 0 };
const _s = [new Vector3(), new Vector3()], _f = [new Vector3(), new Vector3()];
const _q = new Quaternion(), _q2 = new Quaternion(), _q3 = new Quaternion();
void ID;
