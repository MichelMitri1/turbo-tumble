/**
 * A test subject: the active ragdoll + physiology + behaviour. Humans stand, watch you, put their
 * hands up when you aim at them, flinch and cower when hit, stagger, fall when a leg or their
 * consciousness goes, writhe and clutch at their wounds on the floor, and try to get back up.
 * Zombies ignore pain and walk at you until their brain, spine or legs stop them.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PARTS, PART_INDEX, bodyPlan, type PartId } from './anatomy';
import type { Template } from './assets';
import { Physiology, type Wound } from './physiology';
import { Animator, Ragdoll, poseFromAnimator } from './ragdoll';
import type { WoundHost } from './blood';
import { BodyMesh, LOOKS } from './body';
import { BloodSkin, Brush } from './skin';
import { Emotions, type Feeling } from './emotion';
import { Stepper } from './balance';
import { quatExp, quatLog, springScalar, springVec } from './spring';
import type { VoiceKind } from '../giant/body/audio';
import { POSTURES, PoseBuilder, ease, type Posture } from './motion';
import { RELAXED } from './hands';

export type State = 'stand' | 'fall' | 'down' | 'getup' | 'sit';

/** One step of a posture sequence: blend to `to` (a posture, or 'anim' = back to the animation) over `dur`, then hold. */
interface Stage {
  to: string;
  dur: number;
  hold: number;
}
interface Seq {
  kind: 'getup' | 'sitdown' | 'situp' | 'standup' | 'lieback' | 'buckle' | 'writhe';
  stages: Stage[];
  k: number;
  t: number;
  yaw: number;
  spot: THREE.Vector3;
  done: boolean;
  /** Collapse partway: stage index and time into it (−1 = no). */
  failK: number;
  failT: number;
}
type HandTag = '' | 'press' | 'brace' | 'guard' | 'cover' | 'face' | 'up' | 'fist' | 'open' | 'claw' | 'flat' | 'knee';

const P = (id: PartId): number => PART_INDEX.get(id)!;
const I = {
  pelvis: P('pelvis'),
  abdomen: P('abdomen'),
  chest: P('chest'),
  head: P('head'),
  uarmL: P('uarmL'),
  farmL: P('farmL'),
  uarmR: P('uarmR'),
  farmR: P('farmR'),
  thighL: P('thighL'),
  shinL: P('shinL'),
  thighR: P('thighR'),
  shinR: P('shinR'),
  footL: P('footL'),
  footR: P('footR'),
};

const _pelv = new THREE.Vector3(),
  _lf = new THREE.Vector3(),
  _ll = new THREE.Vector3(),
  _lq = new THREE.Quaternion(),
  _lq2 = new THREE.Quaternion();
const _hv = new THREE.Vector3(),
  _v7 = new THREE.Vector3();
const _v = new THREE.Vector3(),
  _v2 = new THREE.Vector3(),
  _v3 = new THREE.Vector3(),
  _v4 = new THREE.Vector3(),
  _v5 = new THREE.Vector3(),
  _v6 = new THREE.Vector3(),
  _q = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _q3 = new THREE.Quaternion(),
  _q4 = new THREE.Quaternion();
const angDiff = (a: number, b: number): number => {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};
const UP = new THREE.Vector3(0, 1, 0);

let nextId = 1;
const NAMES = ['Dale', 'Gary', 'Doug', 'Steve', 'Ron', 'Kevin', 'Barry', 'Phil', 'Terry', 'Neil', 'Carl-Otto', 'Mitch'];
const NAMES_F = ['Karen', 'Denise', 'Linda', 'Tammy', 'Brenda', 'Gail', 'Sharon', 'Wendy'];

export interface SubjectEvents {
  pain?(s: Subject, level: number): void;
  attack?(s: Subject): void;
  died?(s: Subject): void;
  beat?(s: Subject): void;
  thud?(s: Subject, part: number, dv: number): void;
  crack?(s: Subject): void;
  /** A blunt impact opened a wound (scalp laceration, open fracture) or left a bruise. */
  wound?(s: Subject, w: Wound): void;
  /** Took a hit (others nearby may see it). */
  hurt?(s: Subject): void;
  /** Begging (cornered, held at gunpoint). */
  plead?(s: Subject): void;
  /** Screaming in panic, sobbing, shouting at you, a sigh of relief… */
  vocal?(s: Subject, kind: VoiceKind, level: number): void;
  /** A breath you can hear (panting, laboured, agonal): in or out, how hard (0…1). */
  breath?(s: Subject, out: boolean, level: number): void;
  /** A foot coming down (walking, running, hopping). */
  step?(s: Subject, foot: number, speed: number): void;
}

/** What a person is up to (for the HUD and tests). Zombies are always 'hunt'. */
export type Mode = 'calm' | 'flee' | 'hide' | 'surrender' | 'hunt' | 'fight' | 'despair' | 'dazed';

const VOICE_MOUTH: Partial<Record<VoiceKind, [number, number]>> = {
  scream: [1.1, 1],
  shout: [0.6, 0.75],
  sob: [1.2, 0.45],
  sigh: [1.0, 0.18],
  whimper: [0.55, 0.28],
  cry: [0.6, 0.6],
  gasp: [0.35, 0.5],
  groan: [1.0, 0.3],
};

export class Subject implements WoundHost {
  readonly id = nextId++;
  readonly name: string;
  readonly rag: Ragdoll;
  readonly phys: Physiology;
  readonly anim: Animator;
  readonly zombie: boolean;
  state: State = 'stand';
  stateT = 0;
  yaw: number;
  /** Where the player is (looked at, walked to by zombies). */
  readonly look = new THREE.Vector3();
  aimedAt = 0;
  private flinchT = 0;
  private flinchPart = -1;
  private cowerT = 0;
  private unsupportedT = 0;
  private deathT = -1;
  private twitch = new Float32Array(PARTS.length);
  private attackT = 0;
  painCd = 0;
  events: SubjectEvents = {};
  speed = 1.25;
  frozen = false;
  /** Where the animation stands (moves when walking; drifts after the body when shoved). */
  readonly anchor = new THREE.Vector3();
  /** Seconds since anyone hurt this subject (for the monitor). */
  lastHurt = -1e9;
  time = 0;
  /** The visible body, and the blood painted on its skin. */
  readonly body: BodyMesh;
  readonly skin: BloodSkin;
  /** Seconds of fright left: hurt people run from whoever is hurting them. */
  fear = 0;
  /** What the legs are doing (for the HUD / tests): idle, walk, run, limp, hobble, crawl. */
  gait = 'idle';
  private hopPh = 0;
  private hopAir = false;
  private hopMoving = false;
  /** Why the subject last went down (for tests). */
  fallReason = '';
  private fleeYaw = 0;
  /** Flinch before running (seconds), and the current travel speed (ramps up). */
  private startleT = 0;
  private prevLimp = 0;
  private moveV = 0;
  private steerT = 0;
  private stanceInj = false;
  private lastStanceInj = false;
  private stumble = false;
  /** Why the next fall happens, when it's on purpose (hit the deck) or a trip. */
  private fallWhy = '';
  private glanceT = 0;
  private getupFails = 0;
  private noGetupT = 0;
  private crawlPhase = 0;
  private clutchW = 0;
  private shrugS = 0;
  /** Behaviour: what they're doing and where they're heading. */
  mode: Mode = 'calm';
  /** Everyone in the scene (for keeping apart, seeing others get hurt). Set by the game. */
  crowd: Subject[] = [];
  goal: THREE.Vector3 | null = null;
  private goalT = 0;
  private wanderT = 4 + Math.random() * 6;
  readonly home = new THREE.Vector3();
  private zigT = 0;
  private zig = 0;
  private pleadT = 1;
  private aimedLong = 0;
  /** The player can see this subject's chest (updated a few times a second). */
  exposed = true;
  private exposedT = 0;
  /** Feelings (people only): fear, anger, distress, shock, relief — they drive the behaviour and the face. */
  readonly emo: Emotions;
  /** Catch steps when shoved. */
  readonly stepper = new Stepper();
  /** Something about to hit them (0…1: a knife coming, a swing) and where from. Set by the game. */
  incoming = 0;
  readonly incomingFrom = new THREE.Vector3();
  /** A live grenade nearby (set by the game), or null. */
  grenade: THREE.Vector3 | null = null;
  private grenadeT = 0;
  private deckT = 0;
  private fleeFrom: THREE.Vector3 | null = null;
  private panicJit = 0;
  private sinkT = 0;
  private maimed = 0;
  private vocalCd = 1;
  private sighed = false;
  private mouthT = 0;
  private mouthAmp = 0;
  private mouthKind: VoiceKind = 'gasp';
  private blinkT = 2;
  private face = new Float32Array(10);
  /** Pose blending (critically damped springs on each part's offset from the animation). */
  private hl = new Float32Array(PARTS.length).fill(0.07);
  private pinLock = new Uint8Array(PARTS.length);
  private offX = PARTS.map(() => new THREE.Vector3());
  private offV = PARTS.map(() => new THREE.Vector3());
  private wS = new Float32Array(PARTS.length);
  private wV = new Float32Array(PARTS.length);
  private crouch = 0;
  // ── Posture sequences (getting up, sitting down, lying back) and the living-body layer.
  private pb: PoseBuilder;
  private seq: Seq | null = null;
  private seqQ = PARTS.map(() => new THREE.Quaternion());
  private seqP = new THREE.Vector3();
  private sitSlump = 0;
  private nod = 0;
  private nodV = 0;
  private nodT = 3;
  private breathPh = Math.random() * 6;
  private breathAmp = 0;
  private gaspT = 0;
  private breathIn = false;
  /** Writhing on the floor (0…1 blended in) and what it's doing. */
  private writheW = 0;
  private writheLast = '';
  /** Dragging themselves along: on (a burst of effort) / resting. */
  private crawlOn = false;
  private crawlT = 0;
  private stepPh = [false, false];
  /** Winded / hurt in the trunk: how much it slows them (0 fine … 1 can barely move). */
  hurtSlow = 0;
  private collapseT = 0;
  private dizzy = 0;
  private dizzyHandT = 0;
  private swayPh = Math.random() * 100;
  private prevMV = 0;
  private prevYaw = 0;
  private leanS = 0;
  private bankS = 0;
  private glanceHold = 0;
  private glanceP = new THREE.Vector3();
  private stuckT = 0;
  private prevC = 1;
  /** How fast consciousness is changing (/s, smoothed). */
  private cRate = 0;
  /** What each hand (0 = left, 1 = right) is doing this frame. */
  private handTag: [HandTag, HandTag] = ['', ''];
  /** Per-person build of movement: posture lean, head carriage, sway. */
  private vary = { lean: (Math.random() - 0.5) * 0.08, tilt: (Math.random() - 0.5) * 0.1, sway: 0.6 + Math.random() * 0.8, pace: 0.88 + Math.random() * 0.24 };

  constructor(world: RAPIER.World, scene: THREE.Scene, t: Template, pos: THREE.Vector3, yaw: number, look = t.id) {
    const plan = bodyPlan(t);
    this.zombie = t.zombie;
    const names = (LOOKS[look] ?? LOOKS.casual!).female ? NAMES_F : NAMES;
    this.name = this.zombie ? `Zombie #${this.id}` : names[(this.id - 1) % names.length]!;
    this.yaw = yaw;
    this.anim = new Animator(plan);
    this.pb = new PoseBuilder(plan);
    const pose = poseFromAnimator(plan, this.anim, pos, yaw, this.zombie ? 'Idle' : 'Idle');
    const shape = BodyMesh.shapeFor(plan, look);
    this.rag = new Ragdoll(world, plan, pose, shape);
    this.anchor.copy(pos);
    this.home.copy(pos);
    this.rag.ground = pos.y;
    this.phys = new Physiology(plan);
    this.skin = new BloodSkin(shape);
    this.skin.owner = this.rag.slotBit;
    this.body = new BodyMesh(plan, look, this.skin.texture, scene);
    this.phys.onWound = (w) => this.body.addWound(w);
    this.syncBody();
    this.phys.onBeat = () => this.events.beat?.(this);
    this.phys.onDeath = () => {
      this.deathT = 0;
      this.events.died?.(this);
    };
    this.mode = this.zombie ? 'hunt' : 'calm';
    this.emo = new Emotions(this.id * 7919 + look.length * 131);
    if (this.zombie) {
      // The walking dead: tougher, numb, slower to bleed out.
      this.phys.blood = this.phys.bloodFull = 5.5;
      this.speed = 0.9 + Math.random() * 0.6;
    }
  }

  get wounds() {
    return this.phys.wounds;
  }
  get map(): number {
    return this.phys.map;
  }
  get alive(): boolean {
    return this.phys.alive;
  }
  partMatrix(part: number, out: THREE.Matrix4): THREE.Matrix4 {
    const b = this.rag.bodies[part]!;
    const t = b.translation(),
      r = b.rotation();
    return out.compose(_v.set(t.x, t.y, t.z), _q.set(r.x, r.y, r.z, r.w), _v2.set(1, 1, 1));
  }
  headPos(out = new THREE.Vector3()): THREE.Vector3 {
    return this.rag.toWorld(I.head, this.rag.plan.fits[I.head]!.capsule!.b, out);
  }

  /** Skin torn open around a blown-out crater (the crater itself is the wound's stencil bowl). */
  carve(part: number, pW: THREE.Vector3, nW: THREE.Vector3, r: number, depth: number, holeR = 0): void {
    void nW;
    void holeR;
    if (r < 0.012 && depth < 0.01) return;
    const k = this.body.skinnedBody ? 0.6 : 1.25;
    this.skin.paintAt(part, pW, r * k, r * k * (0.85 + Math.random() * 0.3), Math.random() * 6.3, Brush.Torn, [1, 1, 1], 0.95);
  }

  /** Move the visible body onto the physics bodies. */
  syncBody(): void {
    this.body.ground = this.rag.ground;
    this.body.sync((i, m) => this.rag.partMatrix(i, m), this.rag.severed);
  }

  dispose(scene: THREE.Object3D): void {
    this.rag.dispose();
    this.body.dispose(scene);
    this.skin.dispose();
  }

  /** Med kit full heal: physiology and skin (lost limbs stay lost). */
  heal(): void {
    this.phys.heal();
    this.skin.clear();
    this.body.clearWounds();
    this.fear = 0;
    this.emo.reset();
  }

  /** What they're feeling (for the HUD and tests). */
  get feeling(): Feeling | 'mindless' {
    return this.zombie ? 'mindless' : this.emo.feeling();
  }

  /** Bullet / blow landed. */
  onHit(part: number, energy: number, blunt = false): void {
    this.lastHurt = this.time;
    if (!this.alive) return;
    if (!this.zombie) {
      if (this.fear <= 0 && !this.emo.fighting) this.startleT = 0.6 + Math.random() * 0.4;
      this.emo.hurt(Math.min(1, energy / (blunt ? 2500 : 1600) + 0.08));
      if (!this.emo.fighting) this.fear = Math.max(this.fear, 14 + Math.random() * 8);
    }
    this.flinchT = 0.35;
    this.flinchPart = part;
    if (!blunt) this.events.hurt?.(this);
    if (!this.zombie && this.phys.consciousness > 0.5) this.cowerT = 2.2;
    if (!this.zombie && this.painCd <= 0 && this.phys.consciousness > 0.35) {
      const lv = Math.min(1, energy / 1500 + this.phys.pain * 0.5);
      this.events.pain?.(this, lv);
      this.mouthT = 0.6;
      this.mouthAmp = 0.4 + lv * 0.6;
      this.mouthKind = 'scream';
      this.painCd = 0.6;
    }
  }

  private setState(s: State): void {
    this.state = s;
    this.stateT = 0;
    if (s === 'down' || s === 'stand' || s === 'fall') this.seq = null;
    if (s === 'getup') {
      const p = this.rag.pos(I.pelvis);
      this.anchor.set(p.x, this.rag.ground, p.z);
    }
  }

  private canStand(): boolean {
    const p = this.phys;
    if (this.zombie) {
      if (!p.alive || p.consciousness < 0.45 || p.paralysis) return false;
      const l = p.legState(1),
        r = p.legState(-1);
      return Math.max(l, r) < 3 && Math.min(l, r) < 2;
    }
    return p.canStand;
  }

  // ───────────── senses ─────────────

  /** A gunshot / blast at `at` (loudness ~1 for a gun). `near` = the bullet went close by. */
  hear(at: THREE.Vector3, loud: number, near: boolean): void {
    if (!this.alive || this.zombie || this.phys.consciousness < 0.5) return;
    const d = this.rag.pos(I.chest, _v).distanceTo(at);
    const k = (loud * (near ? 3 : 1)) / Math.max(1, d / 10);
    if (k < 0.3) return;
    this.scare(Math.min(20, 5 + k * 6));
  }

  /** Saw someone get hurt (or die) nearby. */
  witness(victim: Subject, died: boolean): void {
    if (victim === this || !this.alive || this.zombie || victim.zombie || this.phys.consciousness < 0.5) return;
    const h = this.headPos(_v);
    const c = victim.rag.pos(I.chest, _v2);
    const d = h.distanceTo(c);
    if (d > 22) return;
    const dir = _v3.subVectors(c, h).normalize();
    if (this.rag.clearAhead(h, dir, d) < d - 0.4) return; // didn't see it
    this.emo.witness(died, Math.max(0, 1 - d / 22));
    this.scare(died ? 16 : 11);
  }

  private scare(f: number): void {
    this.emo.startle(f / 30);
    if (this.emo.fighting) return;
    if (this.fear <= 0 && this.mode !== 'surrender') {
      this.startleT = 0.25 + Math.random() * 0.4;
      this.cowerT = Math.max(this.cowerT, 0.7);
    }
    this.fear = Math.max(this.fear, f);
    this.goalT = 0;
  }

  /** Can the player (eyes at look + 1.55) see this point? */
  private visibleFrom(eye: THREE.Vector3, p: THREE.Vector3): boolean {
    const d = _v4.subVectors(p, eye);
    const L = d.length();
    return this.rag.clearAhead(eye, d.divideScalar(L), L) >= L - 0.3;
  }

  /**
   * Somewhere to hide: a reachable spot out of the player's sight (behind a wall, pillar or stacked
   * crates), not past the player, not too far, not where someone else is already hiding.
   */
  private findCover(pelv: THREE.Vector3, dist: number): THREE.Vector3 | null {
    const rag = this.rag;
    const eye = new THREE.Vector3(this.look.x, this.look.y + 1.55, this.look.z);
    const away = Math.atan2(pelv.x - this.look.x, pelv.z - this.look.z);
    const from = new THREE.Vector3(pelv.x, rag.ground + 0.45, pelv.z);
    let best: THREE.Vector3 | null = null,
      bs = -1e9;
    const c = new THREE.Vector3(),
      t = new THREE.Vector3(),
      dir = new THREE.Vector3();
    for (const r of [2.5, 4.5, 7, 10, 14])
      for (let k = 0; k < 14; k++) {
        const a = away + ((k + (r % 2) * 0.5) / 14) * Math.PI * 2;
        const da = Math.abs(angDiff(a, away));
        c.set(pelv.x + Math.sin(a) * r, 0, pelv.z + Math.cos(a) * r);
        const g = rag.groundAt(c.x, rag.ground + 1.2, c.z, 2.5);
        if (g === null || Math.abs(g - rag.ground) > 0.5) continue;
        c.y = g;
        // A clear way there (at knee height — crates in the way would trip them).
        dir.set(c.x - pelv.x, g + 0.45 - from.y, c.z - pelv.z);
        const L = dir.length();
        if (rag.clearAhead(from, dir.divideScalar(L), L) < L - 0.25) continue;
        // Out of sight at hip, chest and head height.
        let hid = 0;
        for (const h of [0.8, 1.25, 1.6]) if (!this.visibleFrom(eye, t.set(c.x, g + h, c.z))) hid++;
        const td = Math.hypot(c.x - this.look.x, c.z - this.look.z);
        // Path passing close to the player?
        const ux = c.x - pelv.x,
          uz = c.z - pelv.z;
        const tt = Math.max(0, Math.min(1, ((this.look.x - pelv.x) * ux + (this.look.z - pelv.z) * uz) / (ux * ux + uz * uz)));
        const pass = Math.hypot(pelv.x + ux * tt - this.look.x, pelv.z + uz * tt - this.look.z);
        let crowd = 0;
        for (const o of this.crowd) if (o !== this && o.alive && o.goal && o.goal.distanceTo(c) < 1.2) crowd += 2;
        const score = hid * 3 + (hid === 3 ? 4 : 0) + Math.min(td, 18) * 0.3 - r * 0.22 - (td < dist ? (dist - td) * 1.5 : 0) - (pass < 2.5 ? 6 : 0) - (da > 1.9 ? 2 : 0) - crowd;
        if (score > bs) {
          bs = score;
          best = c.clone();
        }
      }
    return best;
  }

  /**
   * Decide what to do (people). Calm: stand around, wander a little, hands up if a gun is pointed at
   * them (and make a run for it if it's pointed from far away). Scared: run for cover out of the
   * player's sight, hide there, run again if found; cornered at gunpoint, give up and beg.
   */
  private think(dt: number, pelv: THREE.Vector3, dist: number, able: boolean): void {
    if (this.zombie) {
      this.mode = 'hunt';
      return;
    }
    this.goalT -= dt;
    this.aimedLong = this.aimedAt > 0.5 ? this.aimedLong + dt : 0;
    this.exposedT -= dt;
    if (this.exposedT <= 0) {
      this.exposedT = 0.2;
      this.exposed = this.visibleFrom(_v5.set(this.look.x, this.look.y + 1.55, this.look.z), this.rag.pos(I.chest, _v6));
    }
    if (!able) {
      if (this.fear <= 0) this.mode = 'calm';
      this.goal = null;
      return;
    }
    const flat = (g: THREE.Vector3): number => Math.hypot(g.x - pelv.x, g.z - pelv.z);
    // A grenade at their feet: get away from it — or, too close to outrun it, hit the deck.
    this.fleeFrom = null;
    if (this.grenade && flat(this.grenade) < 8) {
      this.grenadeT += dt;
      if (flat(this.grenade) < 2.6 && this.grenadeT > 0.3) {
        this.deckT = 4;
        this.stumble = true;
        this.fallWhy = 'hit the deck';
        return;
      }
      this.mode = 'flee';
      this.fleeFrom = this.grenade;
      this.goal = null;
      this.fear = Math.max(this.fear, 6);
      return;
    }
    this.grenadeT = 0;
    // Feelings first: dazed people just stand there; the furious come at you; the broken give up.
    const E = this.emo;
    if (E.dazed) {
      this.mode = 'dazed';
      this.goal = null;
      return;
    }
    if (E.fighting && Math.max(this.phys.legState(1), this.phys.legState(-1)) <= 1 && dist < 16 && (this.armOk(1) || this.armOk(-1))) {
      if (this.mode !== 'fight') this.vocalCd = 0;
      this.mode = 'fight';
      this.goal = null;
      return;
    }
    if (E.despair) {
      this.mode = 'despair';
      this.goal = null;
      return;
    }
    if (this.mode === 'fight' || this.mode === 'despair' || this.mode === 'dazed') this.mode = this.fear > 0 ? 'flee' : 'calm';
    if (this.fear <= 0) {
      if (this.mode === 'hide' || this.mode === 'flee') this.home.set(pelv.x, this.rag.ground, pelv.z);
      if (this.aimedAt > 0.3) {
        // Held at gunpoint: from far away it's worth running; up close, hands up.
        // (and the panicky bolt whatever the distance).
        if ((dist > 8 && this.aimedLong > 1.0 + (this.id % 3) * 0.4) || (E.panic && this.aimedLong > 0.4)) this.scare(9);
        else {
          this.mode = 'surrender';
          this.goal = null;
          return;
        }
      } else {
        this.mode = 'calm';
        if (this.goal) {
          if (flat(this.goal) < 0.45 || this.goalT < -8) {
            this.goal = null;
            this.wanderT = 5 + Math.random() * 9;
          }
        } else if ((this.wanderT -= dt) <= 0) {
          this.wanderT = 2;
          const a = Math.random() * Math.PI * 2,
            r = 0.8 + Math.random() * 2.2;
          const gx = this.home.x + Math.sin(a) * r,
            gz = this.home.z + Math.cos(a) * r;
          const dir = _v5.set(gx - pelv.x, 0, gz - pelv.z);
          const L = dir.length();
          const g = this.rag.groundAt(gx, this.rag.ground + 1, gz, 2);
          if (L > 0.5 && g !== null && Math.abs(g - this.rag.ground) < 0.3 && this.rag.clearAhead(_v6.set(pelv.x, this.rag.ground + 0.45, pelv.z), dir.divideScalar(L), L + 0.5) > L + 0.4) {
            this.goal = new THREE.Vector3(gx, g, gz);
            this.goalT = 0;
          }
        }
        return;
      }
    }
    // Scared. In plain sight and close, fright doesn't fade.
    if (this.exposed && dist < 10) this.fear = Math.max(this.fear, 3);
    // Cornered at gunpoint, or too hurt to get away from someone right there: give up.
    if (this.aimedAt > 0.3 && dist < 4.5 && (this.mode === 'surrender' || !this.goal || this.phys.legState(1) + this.phys.legState(-1) >= 2)) {
      this.mode = 'surrender';
      return;
    }
    if (this.mode === 'surrender' && this.aimedAt < 0.05) this.goalT = 0;
    // Blind panic: no plan, no cover — just run.
    if (E.panic) {
      this.mode = 'flee';
      this.goal = null;
      return;
    }
    if (this.mode === 'hide' && this.goal && !this.exposed && this.goalT > -30) return;
    if (this.goalT <= 0 || !this.goal) {
      this.goalT = 1.4;
      this.goal = this.findCover(pelv, dist);
    }
    if (this.goal && flat(this.goal) < 0.7) {
      if (!this.exposed) {
        this.mode = 'hide';
        this.goalT = 0;
      } else {
        this.mode = 'flee';
        this.goalT = Math.min(this.goalT, 0.4);
      }
    } else this.mode = 'flee';
  }

  /** Pick a running direction near `want` that isn't into a wall or off a ledge. */
  private steer(want: number, pelv: THREE.Vector3): number {
    const rag = this.rag;
    const from = _v3.set(pelv.x, rag.ground + 1.0, pelv.z);
    let best = want,
      bs = -1e9;
    for (const off of [0, 0.4, -0.4, 0.8, -0.8, 1.25, -1.25, 1.8, -1.8, 2.4, -2.4, Math.PI]) {
      const a = want + off;
      const d = _v4.set(Math.sin(a), 0, Math.cos(a));
      const free = rag.clearAhead(from, d, 3.5);
      const g = rag.groundAt(pelv.x + d.x * 1.1, rag.ground + 0.6, pelv.z + d.z * 1.1, 1.6);
      const ledge = g === null || g < rag.ground - 0.45;
      // Don't run into other people.
      let bump = 0;
      for (const o of this.crowd) {
        if (o === this || o.state !== 'stand') continue;
        const q = o.rag.pos(I.pelvis, _v5);
        const ox = q.x - pelv.x,
          oz = q.z - pelv.z;
        const od = Math.hypot(ox, oz);
        if (od < 2.2 && od > 0.01) bump += Math.max(0, (ox * d.x + oz * d.z) / od) * (2.2 - od) * 1.6;
      }
      const score = Math.min(free, 3.5) * 1.2 - Math.abs(off) * 0.55 - Math.abs(angDiff(a, this.fleeYaw)) * 0.35 - (ledge ? 20 : 0) - bump;
      if (score > bs) {
        bs = score;
        best = a;
      }
    }
    return best;
  }

  /** Effective target rotation of a part this frame (animation blended with its override). */
  private effT(i: number, out: THREE.Quaternion): THREE.Quaternion {
    const ov = this.rag.override[i]!;
    out.copy(this.rag.targetW[i]!);
    if (ov.w > 0) out.slerp(ov.q, Math.min(1, ov.w));
    return out;
  }

  private armOk(side: 1 | -1): boolean {
    const u = side === 1 ? I.uarmL : I.uarmR,
      f = side === 1 ? I.farmL : I.farmR;
    return !this.rag.severedFromRoot(u) && !this.rag.severedFromRoot(f) && this.phys.partStrength(u) > 0.3 && this.phys.partStrength(f) > 0.3;
  }

  private armLen(side: 1 | -1): [number, number] {
    const fits = this.rag.plan.fits;
    const u = side === 1 ? I.uarmL : I.uarmR,
      f = side === 1 ? I.farmL : I.farmR;
    return [fits[f]!.origin.distanceTo(fits[u]!.origin), fits[f]!.t1 * 0.86];
  }

  /**
   * Two-bone IK: put this hand on a world point. Solves shoulder → elbow → hand with the elbow
   * swung down/out/back, twists the upper arm so the elbow hinge bends in that plane, and writes
   * the result as muscle targets relative to the chest's actual pose. Returns false if out of reach.
   * With `face` (a world direction), the elbow is swung round to whichever side turns the palm to face
   * that way — a hand pressed flat on a wound, not its knuckles or the back of the wrist.
   */
  private reach(side: 1 | -1, T: THREE.Vector3, w: number, slack = 0.3, face?: THREE.Vector3): boolean {
    const rag = this.rag;
    const u = side === 1 ? I.uarmL : I.uarmR,
      f = side === 1 ? I.farmL : I.farmR;
    const [Lu, Lf] = this.armLen(side);
    const S = rag.pos(u, _v3);
    const toT = _v4.subVectors(T, S);
    let d = toT.length();
    if (d > Lu + Lf + slack || d < 0.05) return false;
    // Out of reach (but close): the hand goes as far as it can along the line.
    d = Math.min(d, Lu + Lf - 0.005);
    if (toT.length() > d) T = _v.copy(S).addScaledVector(toT, d / toT.length());
    const sh = toT.normalize().clone();
    const qc = rag.rot(I.chest, _q3);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(qc);
    const pole0 = new THREE.Vector3(side * 0.55, -1, -0.45).applyQuaternion(qc);
    pole0.addScaledVector(sh, -pole0.dot(sh));
    if (pole0.lengthSq() < 1e-6) pole0.set(0, -1, 0);
    pole0.normalize();
    // Rest frame of the upper arm: long axis and the elbow hinge axis (perpendicular to it).
    const fitU = rag.plan.fits[u]!;
    const lim = PARTS[f]!.limit as { kind: 'hinge'; flex: [number, number, number] };
    const hingeR = new THREE.Vector3().crossVectors(rag.plan.fits[f]!.axis, _v2.set(...lim.flex).normalize());
    hingeR.addScaledVector(fitU.axis, -hingeR.dot(fitU.axis)).normalize();
    const restB = new THREE.Matrix4().makeBasis(fitU.axis, hingeR, _v2.crossVectors(fitU.axis, hingeR)).transpose();
    // The rest pose already has the elbow a little bent: flex only by what's missing.
    const axF = rag.plan.fits[f]!.axis;
    const theta0 = Math.atan2(_v2.crossVectors(fitU.axis, axF).dot(hingeR), fitU.axis.dot(axF));
    const ca = Math.max(-1, Math.min(1, (Lu * Lu + d * d - Lf * Lf) / (2 * Lu * d)));
    const al = Math.acos(ca);
    const cphi = Math.max(-1, Math.min(1, (Lu * Lu + Lf * Lf - d * d) / (2 * Lu * Lf)));
    const theta = Math.min(2.5, Math.PI - Math.acos(cphi));
    const palm = face ? this.body.palmRest(side) : null;
    const qU = new THREE.Quaternion(),
      qF = new THREE.Quaternion(),
      bU = new THREE.Quaternion(),
      bF = new THREE.Quaternion();
    const pole = new THREE.Vector3(),
      uDir = new THREE.Vector3(),
      E = new THREE.Vector3(),
      fDir = new THREE.Vector3(),
      hingeW = new THREE.Vector3(),
      pw = new THREE.Vector3();
    const m4 = new THREE.Matrix4();
    let best = -Infinity;
    const steps = 8;
    const floor = rag.ground + 0.07;
    for (let k = -steps; k <= steps; k++) {
      const ang = k * 0.2;
      pole.copy(pole0).applyAxisAngle(sh, ang);
      uDir.copy(sh).multiplyScalar(Math.cos(al)).addScaledVector(pole, Math.sin(al)).normalize();
      E.copy(S).addScaledVector(uDir, Lu);
      fDir.subVectors(T, E).normalize();
      hingeW.crossVectors(uDir, fDir);
      if (hingeW.lengthSq() < 1e-6) hingeW.crossVectors(uDir, pole);
      hingeW.normalize();
      m4.makeBasis(uDir, hingeW, _v2.crossVectors(uDir, hingeW));
      qU.setFromRotationMatrix(m4.multiply(restB));
      qF.setFromAxisAngle(hingeW, Math.max(0, theta - theta0)).multiply(qU);
      // The less twist the better; never an elbow through the floor (lying down, "down and back" is
      // into the ground — the elbow rests beside the body instead).
      let score = -0.12 * Math.abs(ang) - 6 * Math.max(0, floor - E.y);
      // Palm towards `face`; elbows don't go up and in for this.
      if (palm && face) score += pw.copy(palm).applyQuaternion(qF).dot(face) - 0.8 * Math.max(0, pole.dot(up) - 0.15);
      if (score > best) {
        best = score;
        bU.copy(qU);
        bF.copy(qF);
      }
    }
    // As targets: relative to the chest as it actually is, re-based on the chest's target.
    const ovU = rag.override[u]!,
      ovF = rag.override[f]!;
    ovU.q.copy(this.effT(I.chest, _q4)).multiply(_q.copy(qc).invert().multiply(bU));
    ovU.w = w;
    ovF.q.copy(ovU.q).multiply(_q2.copy(bU).invert().multiply(bF));
    ovF.w = w;
    return true;
  }

  /** Wounds worth holding, most urgent first, with where they are now. */
  private clutchList(): { part: number; p: THREE.Vector3; n: THREE.Vector3; v: number; w: Wound }[] {
    const out: { part: number; p: THREE.Vector3; n: THREE.Vector3; v: number; w: Wound }[] = [];
    const m = new THREE.Matrix4();
    for (const w of this.phys.wounds) {
      if (w.kind === 'bruise' || this.rag.severedFromRoot(w.part)) continue;
      const v = w.bleed * (1 - w.clot) + (w.kind === 'stump' ? 0.4 : w.kind === 'cut' ? 0.06 : 0.12) + (PARTS[w.part]!.id === 'head' ? 0.1 : 0);
      this.partMatrix(w.part, m);
      const p = w.local.clone().applyMatrix4(m);
      const n = w.normal.clone().transformDirection(m);
      // The back is hard to reach: a hole in front (or the flank) gets the hand first, even if the
      // exit wound behind is bleeding more.
      const trunk = w.part <= I.chest;
      const back = trunk ? -n.dot(_v.set(0, 0, 1).applyQuaternion(this.rag.rot(I.chest, _q))) : 0;
      out.push({ part: w.part, p, n, v: v * (back > 0.35 ? 0.3 : 1), w });
    }
    return out.sort((a, b) => b.v - a.v);
  }

  /** Put hands on the worst wounds (one hand while moving, both on a bad trunk / head wound otherwise). */
  private clutch(dt: number, moving: boolean, both: boolean, weak = false): void {
    const list = this.clutchList();
    this.clutchW = list.length ? Math.min(1, this.clutchW + dt * 2.5) : 0;
    this.releasePressure(dt);
    if (!list.length) return;
    const w = (weak ? 0.45 : 0.92) * this.clutchW;
    // Pressing: a hand that's actually on the wound slows the bleeding (and gets bloody).
    const press = (sd: 1 | -1, c: { p: THREE.Vector3; w: Wound; part: number }): void => {
      const f = sd === 1 ? I.farmL : I.farmR;
      const hp = this.handPos(f, _v6);
      if (hp.distanceTo(c.p) > 0.09 || weak) return;
      c.w.pressure = Math.min(1, (c.w.pressure ?? 0) + dt * 4);
      const flow = c.w.bleed * (1 - c.w.clot);
      if (flow > 0.04 && Math.random() < dt * 4) this.skin.splash(f, hp, 0.04 + Math.min(0.08, flow * 0.1), 0.3);
    };
    const free = new Set<1 | -1>(([1, -1] as const).filter((sd) => this.armOk(sd)));
    const sideOf = (part: number): number => PARTS[part]!.side;
    const isArm = (part: number): boolean => PARTS[part]!.id.startsWith('uarm') || PARTS[part]!.id.startsWith('farm');
    const top = list[0]!;
    for (const c of list.slice(0, 3)) {
      if (!free.size) break;
      const hands = [...free].filter((sd) => !(isArm(c.part) && sideOf(c.part) === sd));
      hands.sort((a, b) => this.rag.pos(a === 1 ? I.uarmL : I.uarmR, _v).distanceTo(c.p) - this.rag.pos(b === 1 ? I.uarmL : I.uarmR, _v2).distanceTo(c.p));
      for (const sd of hands) {
        if (this.reach(sd, _v.copy(c.p).addScaledVector(c.n, 0.022), w, 0.3, _v5.copy(c.n).negate())) {
          this.rag.armBoost[sd === 1 ? I.uarmL : I.uarmR] = this.rag.armBoost[sd === 1 ? I.farmL : I.farmR] = weak ? 1.2 : 1.9;
          free.delete(sd);
          this.handTag[sd === 1 ? 0 : 1] = 'press';
          press(sd, c);
          break;
        }
      }
      if (moving) break; // one hand on the wound, the other swings for balance
    }
    // A bad trunk / head wound gets both hands pressed on it.
    if (both && free.size && !isArm(top.part)) {
      const sd = [...free][0]!;
      const lat = _v2.set(sd * 0.06, 0.02, 0).applyQuaternion(this.rag.rot(I.chest, _q));
      if (this.reach(sd, _v.copy(top.p).addScaledVector(top.n, 0.03).add(lat), w, 0.3, _v5.copy(top.n).negate())) {
        this.rag.armBoost[sd === 1 ? I.uarmL : I.uarmR] = this.rag.armBoost[sd === 1 ? I.farmL : I.farmR] = weak ? 1.2 : 1.9;
        press(sd, top);
        this.handTag[sd === 1 ? 0 : 1] = 'press';
      }
    }
  }

  /** Hands off the wounds: the pressure eases. */
  private releasePressure(dt: number): void {
    for (const w of this.phys.wounds) if (w.pressure) w.pressure = Math.max(0, w.pressure - dt * 2);
  }

  /** Where a hand is (the palm, just past the wrist). */
  private handPos(farm: number, out: THREE.Vector3): THREE.Vector3 {
    const fit = this.rag.plan.fits[farm]!;
    return this.rag.toWorld(farm, _v4.copy(fit.axis).multiplyScalar(fit.t1 * 0.95), out);
  }

  // ───────────── feelings ─────────────

  /** Appraise what's going on, update the emotions, and let them drive the body. */
  private feel(dt: number, dist: number): void {
    const E = this.emo,
      p = this.phys;
    if (this.frozen) return;
    if (this.aimedAt > 0.3) E.threat(this.aimedAt * (dist < 8 ? 0.85 : 0.6), dt);
    if (this.incoming > 0.2) E.threat(this.incoming * 0.75, dt);
    if (this.grenade) E.threat(0.95, dt);
    // Panic spreads: people screaming and running about nearby.
    if (p.consciousness > 0.5) {
      const me = this.rag.pos(I.chest, _v5);
      for (const o of this.crowd) {
        if (o === this || o.zombie || !o.alive || !o.emo.panic) continue;
        const d = o.rag.pos(I.chest, _v6).distanceTo(me);
        if (d < 12) E.contagion(1 - d / 12, dt);
      }
    }
    // Losing a limb or a hand.
    let maimed = 0;
    for (let i = 1; i < PARTS.length; i++) maimed += this.rag.severed[i]! + (p.handLoss[i]! > 0 ? p.handLoss[i]! : 0);
    if (maimed > this.maimed && p.alive) E.maim(Math.min(1, (maimed - this.maimed) * 0.8));
    this.maimed = maimed;
    E.step(dt, { alive: p.alive, conscious: p.consciousness, pain: p.pain, bloodLoss: Math.max(0, 1 - p.blood / p.bloodFull), physShock: p.shock, helpless: !p.canStand });
    p.adrenaline = E.adrenaline;
    // Frightened enough to want out: keeps the flight going while the fear lasts. (A gun held on
    // them is handled by the gunpoint logic — they don't bolt the moment it's raised.)
    // (Above what a threat alone causes: being held up and let go doesn't by itself send them running.)
    if (E.fear > 0.6 && !E.fighting && this.aimedAt < 0.3) this.fear = Math.max(this.fear, E.fear * 15);
  }

  /** Make a sound (and open the mouth for it). */
  private say(kind: VoiceKind, level: number): void {
    const p = this.phys;
    if (!p.alive || p.consciousness < 0.5 || !p.breathing) return;
    this.events.vocal?.(this, kind, level);
    const m = VOICE_MOUTH[kind] ?? [0.5, 0.4];
    this.mouthT = m[0];
    this.mouthAmp = m[1];
    this.mouthKind = kind;
  }

  /** What they say, by how they feel: screams in a panic, shouts when they come at you, sobs in despair. */
  private vocalize(dt: number, conscious: boolean): void {
    const E = this.emo;
    if (E.relief > 0.85 && !this.sighed && conscious) {
      this.sighed = true;
      this.say('sigh', 0.5);
    } else if (E.relief < 0.1) this.sighed = false;
    if ((this.vocalCd -= dt) > 0) return;
    this.vocalCd = 0.5;
    if (!conscious || this.phys.consciousness < 0.55 || this.frozen) return;
    const down = this.state === 'down';
    if (this.mode === 'fight' && this.state === 'stand') {
      this.say('shout', 0.6 + E.anger * 0.4);
      this.vocalCd = 1.8 + Math.random() * 1.6;
    } else if (E.panic && this.mode !== 'hide') {
      this.say('scream', 0.55 + E.fear * 0.4);
      this.vocalCd = 1.3 + Math.random() * 1.7;
    } else if (this.phys.pain > 0.45 && (down || this.state === 'sit' || this.state === 'getup' || this.hurtSlow > 0.4)) {
      // Hurting: it comes in waves — a cry when it peaks, groaning and whimpering between.
      const pn = this.phys.pain;
      const r = Math.random();
      if (pn > 0.78 && r < 0.4) this.say('scream', 0.5 + pn * 0.5);
      else if (r < 0.75) this.say('groan', 0.3 + pn * 0.6);
      else this.say(E.fear > 0.4 || E.distress > 0.4 ? 'sob' : 'whimper', 0.4 + pn * 0.3);
      this.vocalCd = (1.4 + Math.random() * 3.2) * (1.5 - 0.6 * pn) * (1 + this.phys.shock);
    } else if (E.despair && (this.mode === 'despair' || down)) {
      if (this.aimedAt > 0.3) {
        this.events.plead?.(this);
        this.mouthT = 0.6;
        this.mouthAmp = 0.5;
        this.mouthKind = 'cry';
      } else this.say('sob', 0.45 + E.distress * 0.3);
      this.vocalCd = 2.4 + Math.random() * 2.2;
    } else if (E.feeling() === 'afraid' && this.mode !== 'hide' && (down || this.mode === 'flee') && Math.random() < 0.5) {
      this.say('whimper', 0.35);
      this.vocalCd = 2.5 + Math.random() * 3;
    } else if (E.dazed && Math.random() < 0.15) {
      this.say('groan', 0.25);
      this.vocalCd = 5 + Math.random() * 4;
    }
  }

  /** The face: brows, eyelids, mouth — from the feelings, pain, voice and consciousness. */
  private expression(dt: number, C: number, alive: boolean): void {
    const f = this.emo.face,
      pain = Math.min(1, this.phys.pain);
    let brow: number, inner: number, eyes: number, mouth: number, corners: number;
    if (this.zombie) {
      brow = -0.7;
      inner = -0.9;
      eyes = 1.15;
      mouth = 0.3 + (this.mode === 'hunt' && this.state === 'stand' ? 0.25 + 0.2 * Math.sin(this.time * 3.1) : 0);
      corners = -0.4;
    } else {
      const rel = this.emo.relief;
      brow = f.fear * 1.0 - f.anger * 0.95 - pain * 0.3 + f.shock * 0.25 + rel * 0.15;
      inner = f.fear * 0.5 + f.distress * 0.9 + pain * 0.8 - f.anger * 1.2;
      eyes = 1 + 0.32 * f.fear + 0.18 * f.shock - 0.32 * f.anger - 0.62 * pain * (1 - 0.6 * f.fear) - 0.25 * f.distress;
      mouth = 0.1 * f.fear + 0.2 * pain + 0.25 * f.shock;
      corners = -0.9 * f.distress - 0.45 * pain + 0.4 * rel - 0.25 * f.fear - 0.3 * f.anger;
      if (this.mouthT > 0) {
        this.mouthT -= dt;
        const sob = this.mouthKind === 'sob' ? 0.55 + 0.45 * Math.abs(Math.sin(this.mouthT * 12)) : 1;
        mouth = Math.max(mouth, this.mouthAmp * sob * Math.min(1, this.mouthT * 6));
      }
      // Blinking (more often when scared).
      this.blinkT -= dt;
      if (this.blinkT < -0.14) this.blinkT = 1.5 + Math.random() * 4 * (1 - 0.6 * f.fear);
      if (this.blinkT < 0) eyes *= 0.1;
      // Fading: heavy lids, the eyes drifting shut (and closing as the head nods).
      if (alive && C < 0.92) eyes *= 0.28 + 0.72 * Math.max(0, Math.min(1, (C - 0.45) / 0.47));
      eyes *= 1 - Math.min(0.85, this.nod * 1.4);
      if (alive && C < 0.75) mouth = Math.max(mouth, 0.12 * (0.75 - C) / 0.3);
    }
    eyes = Math.max(0, Math.min(1.35, eyes));
    if (!alive) {
      // Dead: eyes half open, jaw slack.
      brow = inner = corners = 0;
      eyes = 0.42;
      mouth = 0.32;
    } else if (C < 0.45) {
      brow = inner = corners = 0;
      eyes = 0.06;
      mouth = 0.2;
    }
    const F = this.face;
    const cl = (x: number, m: number): number => Math.max(-m, Math.min(m, x));
    const goal = [cl(brow, 1), cl(inner, 1.15), eyes, Math.min(1, mouth), cl(corners, 1)];
    for (let k = 0; k < 5; k++) [F[k], F[k + 5]] = springScalar(F[k]!, F[k + 5]!, goal[k]!, k === 2 ? 0.025 : k === 3 ? 0.04 : 0.09, dt);
    this.body.setExpression(F[0]!, F[1]!, F[2]!, F[3]!, F[4]!);
  }

  // ───────────── reflexes ─────────────

  /** A blow coming: forearms up in front of the face, head turned away and down. */
  private guard(k: number): void {
    const rag = this.rag;
    const hp = this.headPos(_v5);
    const to = _v6.subVectors(this.incomingFrom, hp).setY(0);
    if (to.lengthSq() < 1e-6) to.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    to.normalize();
    const left = _v3.set(to.z, 0, -to.x);
    for (const sd of [1, -1] as const) {
      if (!this.armOk(sd)) continue;
      const T = _v.copy(hp).addScaledVector(to, 0.2).addScaledVector(left, sd * 0.075);
      T.y += 0.02;
      this.reach(sd, T, 0.95 * Math.min(1, k * 1.3), 0.4);
      this.handTag[sd === 1 ? 0 : 1] = 'guard';
      this.hl[sd === 1 ? I.uarmL : I.uarmR] = this.hl[sd === 1 ? I.farmL : I.farmR] = 0.035;
    }
    // Turn the face away (chin down, to one side).
    const ov = rag.override[I.head]!;
    const yawAway = Math.atan2(to.x, to.z) + (this.id % 2 ? 0.75 : -0.75);
    ov.q.setFromAxisAngle(UP, yawAway).multiply(_q2.setFromAxisAngle(_v.set(1, 0, 0), 0.45));
    ov.w = 0.8 * k;
    this.hl[I.head] = 0.04;
  }

  /** Falling: hands go out towards where the body is going to land; going over backwards, chin tucked. */
  private brace(): void {
    const rag = this.rag;
    const v = rag.comVel(_v5);
    let dx = v.x,
      dz = v.z;
    const hv = Math.hypot(dx, dz);
    if (hv < 0.3) {
      // Not moving much yet: the way the chest is tipping.
      const up = _v6.set(0, 1, 0).applyQuaternion(rag.rot(I.chest, _q));
      dx = up.x;
      dz = up.z;
    }
    const L = Math.hypot(dx, dz) || 1;
    dx /= L;
    dz /= L;
    const cf = _v6.set(0, 0, 1).applyQuaternion(rag.rot(I.chest, _q));
    const cfl = Math.hypot(cf.x, cf.z) || 1;
    const along = (dx * cf.x + dz * cf.z) / cfl;
    const ground = rag.ground;
    for (const sd of [1, -1] as const) {
      if (!this.armOk(sd)) continue;
      const S = rag.pos(sd === 1 ? I.uarmL : I.uarmR, _v3);
      // Body-left in world.
      const lx = cf.z / cfl,
        lz = -cf.x / cfl;
      const lat = dx * lx + dz * lz;
      let T: THREE.Vector3;
      if (along > -0.35) {
        // Forwards / sideways: palms to the floor ahead, the arm on the falling side further out.
        const out = sd * lat > 0.3 ? 0.18 : 0.08;
        T = _v.set(S.x + dx * 0.42 + lx * sd * out, Math.max(ground + 0.06, S.y - 0.8), S.z + dz * 0.42 + lz * sd * out);
      } else {
        // Backwards: arms back and out to take the landing.
        T = _v.set(S.x + dx * 0.3 + lx * sd * 0.3, Math.max(ground + 0.08, S.y - 0.75), S.z + dz * 0.3 + lz * sd * 0.3);
      }
      this.reach(sd, T, 0.95, 0.6);
      this.handTag[sd === 1 ? 0 : 1] = 'brace';
      this.hl[sd === 1 ? I.uarmL : I.uarmR] = this.hl[sd === 1 ? I.farmL : I.farmR] = 0.04;
    }
    if (along < -0.35) {
      // Chin to the chest so the back of the head doesn't hit first.
      const ov = rag.override[I.head]!;
      ov.q.copy(rag.targetW[I.chest]!).multiply(_q2.setFromAxisAngle(_v.set(1, 0, 0), 0.6));
      ov.w = 0.85;
    }
  }

  /** Flat on the floor with a grenade about to go: hands over the back of the head. */
  private coverHead(): void {
    const hp = this.headPos(_v5);
    const up = _v6.set(0, 1, 0).applyQuaternion(this.rag.rot(I.head, _q));
    const left = _v3.set(1, 0, 0).applyQuaternion(_q);
    for (const sd of [1, -1] as const) if (this.armOk(sd) && this.reach(sd, _v.copy(hp).addScaledVector(up, 0.09).addScaledVector(left, sd * 0.05), 0.9, 0.3)) this.handTag[sd === 1 ? 0 : 1] = 'cover';
    this.pose(I.thighL, I.pelvis, [0.1, -0.6, 0.75], 0.5);
    this.pose(I.thighR, I.pelvis, [-0.1, -0.6, 0.75], 0.5);
  }

  /** Foetal curl, face hidden. */
  private curlUp(): void {
    const t = this.time;
    this.pose(I.thighL, I.pelvis, [0.08, -0.25, 0.97], 0.8);
    this.pose(I.thighR, I.pelvis, [-0.08, -0.3, 0.95], 0.8);
    this.pose(I.shinL, I.pelvis, [0, -0.9, -0.2], 0.7);
    this.pose(I.shinR, I.pelvis, [0, -0.9, -0.25], 0.7);
    this.pose(I.abdomen, I.pelvis, [0, 0.85, 0.45 + 0.04 * Math.sin(t * 5)], 0.7);
    this.pose(I.chest, I.abdomen, [0, 0.85, 0.4], 0.6);
    this.handsToFace(0.8);
    const ov = this.rag.override[I.head]!;
    ov.q.copy(this.rag.targetW[I.chest]!).multiply(_q2.setFromAxisAngle(_v.set(1, 0, 0), 0.55));
    ov.w = 0.7;
  }

  /** Head down, shoulders forward. */
  private slump(k: number): void {
    const rag = this.rag;
    const left = _v.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    for (const i of [I.abdomen, I.chest]) {
      const ov = rag.override[i]!;
      ov.q.setFromAxisAngle(left, k * (i === I.chest ? 0.9 : 0.5)).multiply(rag.targetW[i]!);
      ov.w = 1;
    }
    const ov = rag.override[I.head]!;
    ov.q.setFromAxisAngle(left, k * 2).multiply(rag.targetW[I.head]!);
    ov.w = 1;
  }

  private handsToFace(w: number): void {
    const hp = this.headPos(_v5);
    const q = this.rag.rot(I.head, _q);
    for (const sd of [1, -1] as const) if (this.armOk(sd) && this.reach(sd, _v.set(sd * 0.035, -0.045, 0.1).applyQuaternion(q).add(hp), w, 0.3)) this.handTag[sd === 1 ? 0 : 1] = 'face';
  }

  /**
   * Blend every pose change in (inertialization-style): each part's offset from the animation is a
   * critically damped spring towards what the behaviour wants, so hands don't teleport to wounds,
   * flinches don't snap, and letting go eases back into the animation.
   */
  private smoothPoses(dt: number): void {
    const rag = this.rag;
    for (let i = 0; i < PARTS.length; i++) {
      const T = rag.targetW[i]!;
      const ov = rag.override[i]!;
      const w = Math.min(1, ov.w);
      if (w > 0) {
        _q.copy(T).slerp(ov.q, w).multiply(_q2.copy(T).invert());
        quatLog(_q, _v);
      } else _v.set(0, 0, 0);
      if (dt > 0) {
        springVec(this.offX[i]!, this.offV[i]!, _v, this.hl[i]!, dt);
        [this.wS[i], this.wV[i]] = springScalar(this.wS[i]!, this.wV[i]!, w, this.hl[i]!, dt);
      }
      quatExp(this.offX[i]!, _q);
      ov.q.copy(_q).multiply(T);
      ov.w = 1;
      rag.pinFade[i] = this.pinLock[i] ? 0 : Math.max(0, Math.min(1, this.wS[i]!));
      this.hl[i] = 0.07;
      this.pinLock[i] = 0;
    }
  }

  /** Pose a limb by the direction its bone should point, in its anchor part's frame. */
  private pose(part: number, anchor: number, dir: [number, number, number], w: number): void {
    const fit = this.rag.plan.fits[part]!;
    _v.set(...dir).normalize();
    _q.setFromUnitVectors(fit.axis, _v);
    const ov = this.rag.override[part]!;
    ov.q.copy(this.rag.targetW[anchor]!).multiply(_q);
    ov.w = w;
  }

  // ───────────── posture sequences ─────────────

  /** How slow and laboured moving is right now (1 = fit; pain, blood loss, a bad leg, grogginess). */
  private effort(): number {
    const p = this.phys;
    const legs = Math.max(p.legState(1), p.legState(-1));
    return (1 + 0.9 * p.pain + 1.6 * p.shock + 0.3 * Math.min(2, legs) + 1.6 * Math.max(0, 0.9 - p.consciousness)) * (this.zombie ? 0.8 : this.vary.pace);
  }

  /**
   * Start a posture sequence from the body as it is now. `keep`: the pelvis stays where it is in the
   * first posture (lying → sitting up); otherwise the posture is laid out round the pelvis's spot.
   */
  private startSeq(kind: Seq['kind'], stages: Stage[], yaw: number, keep = false, shift = 0): void {
    const rag = this.rag;
    for (let i = 0; i < PARTS.length; i++) rag.rot(i, this.seqQ[i]!);
    rag.pos(I.pelvis, this.seqP);
    const spot = new THREE.Vector3(this.seqP.x + Math.sin(yaw) * shift, rag.ground, this.seqP.z + Math.cos(yaw) * shift);
    const first = POSTURES[stages[0]!.to]?.at;
    if (keep && first) {
      const c = Math.cos(yaw),
        s = Math.sin(yaw);
      spot.x -= first[0] * c + first[1] * s;
      spot.z -= -first[0] * s + first[1] * c;
    }
    this.seq = { kind, stages, k: 0, t: 0, yaw, spot, done: false, failK: -1, failT: 0 };
    this.yaw = this.fleeYaw = yaw;
    this.stuckT = 0;
  }

  /** Get up off the floor the way people do: roll over, push up, hands and knees, one knee, stand. */
  private startGetup(): void {
    const rag = this.rag;
    const p = this.phys;
    const qc = rag.rot(I.chest, _q);
    const front = _v.set(0, 0, 1).applyQuaternion(qc);
    const left = _v2.set(1, 0, 0).applyQuaternion(qc);
    const h = rag.pos(I.chest, _v3).sub(rag.pos(I.pelvis, _v4));
    const yaw = Math.atan2(h.x, h.z);
    const k = this.effort();
    const legL = p.legState(1),
      legR = p.legState(-1);
    // The good leg goes forward (it does the work standing up).
    const fwdLeg = legL !== legR ? (legL < legR ? 'L' : 'R') : Math.random() < 0.5 ? 'L' : 'R';
    const rest = (base: number): number => base * k + Math.random() * 0.5 * p.pain + (this.zombie ? 0 : 0.6 * p.shock);
    const tail: Stage[] = [
      { to: 'quad', dur: 0.85 * k, hold: rest(0.2) },
      { to: 'halfKneel' + fwdLeg, dur: 0.9 * k, hold: rest(0.15) },
      { to: 'anim', dur: 1.0 * k, hold: 0 },
    ];
    let stages: Stage[];
    if (front.y < -0.45) stages = [{ to: 'pushup', dur: 0.7 * k, hold: 0.08 }, ...tail];
    else if (front.y > 0.45) {
      // On the back: roll onto the side whose top arm can push.
      const side = this.armOk(-1) ? 'L' : 'R';
      stages = [{ to: 'side' + side, dur: 0.8 * k, hold: 0.05 }, { to: 'pushup', dur: 0.75 * k, hold: 0.08 }, ...tail];
    } else stages = [{ to: 'pushup', dur: 0.85 * k, hold: 0.08 }, ...tail];
    void left;
    this.startSeq('getup', stages, yaw);
    // Hurt or weak: it may not work this time (the arms or the leg give out partway).
    const legs = Math.max(legL, legR);
    const pf = this.zombie ? 0.05 : 0.04 + 0.45 * p.pain * p.pain + 0.55 * p.shock + (legs >= 2 ? 0.15 : 0) + Math.max(0, 0.75 - p.consciousness);
    for (let i = stages.length - 3; i < stages.length; i++)
      if (Math.random() < pf / 2) {
        this.seq!.failK = i;
        this.seq!.failT = stages[i]!.dur * (0.35 + Math.random() * 0.5);
        break;
      }
  }

  /** Lightheaded from blood loss: get down before you fall down — squat, a hand to the floor, sit. */
  private startSitDown(): void {
    const k = this.effort();
    const side = this.armOk(1) ? 'L' : 'R';
    this.startSeq('sitdown', [
      { to: 'crouch' + side, dur: 1.1 * k, hold: 0.2 * k },
      { to: 'sit', dur: 1.2 * k, hold: Infinity },
    ], this.yaw);
  }

  /** On the floor but too weak (or too hopeless) to stand: sit up. */
  private startSitUp(): void {
    const rag = this.rag;
    const qc = rag.rot(I.chest, _q);
    const front = _v.set(0, 0, 1).applyQuaternion(qc);
    const h = rag.pos(I.chest, _v3).sub(rag.pos(I.pelvis, _v4));
    const yaw = Math.atan2(-h.x, -h.z);
    const k = this.effort();
    const stages: Stage[] = [];
    // Face down: roll onto the back first (head ends up behind, so face the other way).
    if (front.y < -0.3) {
      this.startGetup();
      return;
    }
    stages.push({ to: 'sit', dur: 1.6 * k, hold: Infinity });
    this.startSeq('situp', stages, yaw, true);
  }

  /** Sitting and fading: lie back down (slowly, a hand going down first). */
  private startLieBack(): void {
    this.startSeq('lieback', [{ to: 'lie', dur: 2.6 * this.effort(), hold: 0.2 }], this.yaw, true);
  }

  /** Sitting and feeling better: up again (lean forward, feet under, stand). */
  private startStandUp(): void {
    const k = this.effort();
    this.startSeq('standup', [
      { to: 'crouch' + (this.armOk(1) ? 'L' : 'R'), dur: 1.2 * k, hold: 0.25 * k },
      { to: 'anim', dur: 1.0 * k, hold: 0 },
    ], this.yaw, false, 0.62);
  }

  /** Fainting on your feet: the knees go first, then the body folds and tips. */
  private startBuckle(): void {
    this.startSeq('buckle', [{ to: 'kneel', dur: 0.75 + Math.random() * 0.3, hold: 0 }], this.yaw);
  }

  /** Advance the sequence and write its pose over the animation's targets. */
  private runSeq(dt: number): void {
    const S = this.seq;
    if (!S) return;
    const rag = this.rag;
    S.t += dt;
    let st = S.stages[S.k]!;
    while (S.t > st.dur + st.hold && S.k < S.stages.length - 1) {
      S.t -= st.dur + st.hold;
      S.k++;
      st = S.stages[S.k]!;
      if (st.to === 'anim') {
        // Standing up into the animation: it stands over the feet as they are in the last posture.
        const fl = this.pb.p[I.footL]!,
          fr = this.pb.p[I.footR]!;
        this.anchor.set((fl.x + fr.x) / 2, rag.ground, (fl.z + fr.z) / 2);
        this.anim.place(this.anchor);
      }
    }
    if (S.t >= st.dur + st.hold) S.done = true;
    let u = ease(st.dur > 0 ? S.t / st.dur : 1);
    // Held in pain: rocking — the body keeps easing off the posture and clenching back into it.
    if (S.kind === 'writhe' && S.t > st.dur) u = 1 - 0.16 * Math.min(1, this.phys.pain * 1.2) * (0.5 - 0.5 * Math.cos((S.t - st.dur) * (3.2 + 2.5 * this.phys.pain)));
    const prevTo = S.k > 0 ? S.stages[S.k - 1]!.to : null;
    const from: Posture | THREE.Quaternion[] = prevTo ? POSTURES[prevTo]! : this.seqQ;
    let w = 1;
    const slump = this.state === 'sit' ? this.sitSlump : 0;
    if (st.to === 'anim') {
      this.pb.build(from, null, 0, S.yaw, S.spot, rag.ground, 0, this.seqP);
      w = 1 - u;
    } else if (st.to === 'sit' && S.t > st.dur) {
      // Sitting it out: sags as they fade (hands into the lap, head going down).
      this.pb.build(POSTURES.sit!, POSTURES.sitLap!, Math.min(1, slump * 1.3) * ease((S.t - st.dur) / 1.5), S.yaw, S.spot, rag.ground, slump * 0.6);
    } else this.pb.build(from, POSTURES[st.to]!, u, S.yaw, S.spot, rag.ground, 0, this.seqP);
    // Nodding off.
    if (this.nod > 0.01) this.pb.q[I.head]!.multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), this.nod));
    for (let i = 0; i < PARTS.length; i++) {
      if (w >= 0.999) {
        rag.targetW[i]!.copy(this.pb.q[i]!);
        rag.targetP[i]!.copy(this.pb.p[i]!);
      } else {
        rag.targetW[i]!.slerp(this.pb.q[i]!, w);
        rag.targetP[i]!.lerp(this.pb.p[i]!, w);
      }
    }
  }

  /** Is a hand of this stage on the floor (pushing / propping)? */
  private seqHands(): [HandTag, HandTag] | null {
    const S = this.seq;
    if (!S) return null;
    const st = S.stages[S.k]!;
    const to = st.to === 'anim' ? (S.k > 0 ? S.stages[S.k - 1]!.to : '') : st.to;
    if (to === 'pushup' || to === 'quad') return ['flat', 'flat'];
    if (to === 'sit') return this.sitSlump > 0.45 ? ['', ''] : ['flat', 'flat'];
    if (to === 'halfKneelL') return ['knee', 'flat'];
    if (to === 'halfKneelR') return ['flat', 'knee'];
    if (to === 'crouchL') return ['flat', 'knee'];
    if (to === 'crouchR') return ['knee', 'flat'];
    if (to === 'sideL') return ['', 'flat'];
    if (to === 'sideR') return ['flat', ''];
    if (to === 'kneel') return ['', ''];
    if (to === 'prone') return ['flat', 'flat'];
    return null;
  }

  // ───────────── living body ─────────────

  /**
   * On top of the animation: lean into speeding up / braking, bank into turns, breathe, shift the
   * weight about when idle, sway when lightheaded — the small motion that makes a body look alive.
   */
  private living(dt: number, moving: boolean): void {
    const rag = this.rag;
    if (dt <= 0) return;
    const acc = (this.moveV - this.prevMV) / dt;
    this.prevMV = this.moveV;
    const yr = angDiff(this.yaw, this.prevYaw) / dt;
    this.prevYaw = this.yaw;
    if (this.state !== 'stand') {
      this.leanS = this.bankS = 0;
      return;
    }
    // Lean: forward accelerating (and at speed), back when braking; bank into a turn at a run.
    const leanT = Math.max(-0.16, Math.min(0.22, acc * 0.045 + Math.min(0.08, this.moveV * 0.02))) + this.vary.lean;
    const bankT = Math.max(-0.22, Math.min(0.22, -yr * this.moveV * 0.05));
    this.leanS += (leanT - this.leanS) * Math.min(1, dt * 6);
    this.bankS += (bankT - this.bankS) * Math.min(1, dt * 5);
    const fwd = _lf.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const left = _ll.set(fwd.z, 0, -fwd.x);
    // Lightheaded: slow drunken sway of the trunk, the head lolling.
    const dz = this.dizzy;
    const t = this.time + this.swayPh;
    const sw = dz * (0.05 * Math.sin(t * 1.3) + 0.035 * Math.sin(t * 2.17 + 1)) * (moving ? 0.6 : 1);
    const swF = dz * 0.04 * Math.sin(t * 0.9 + 2);
    for (const [i, k] of [[I.pelvis, 0.3], [I.abdomen, 0.7], [I.chest, 1], [I.head, 0.75]] as const) {
      _lq.setFromAxisAngle(left, (this.leanS + swF) * k).premultiply(_lq2.setFromAxisAngle(fwd, (this.bankS + sw) * k));
      rag.targetW[i]!.premultiply(_lq);
    }
    // Head carriage (some people hold their head a little to one side), more lolling when dizzy.
    rag.targetW[I.head]!.premultiply(_lq.setFromAxisAngle(fwd, this.vary.tilt * 0.5 + dz * 0.12 * Math.sin(t * 0.7)));
  }

  /** Breathing: rate and depth from exertion, fear and blood loss; agonal gasps near the end. */
  private breathe(dt: number): void {
    const p = this.phys;
    let rate: number, depth: number;
    if (!p.alive || p.consciousness < 0.3) this.body.shrug = this.shrugS *= Math.exp(-dt * 3);
    if (!p.alive) {
      this.breathAmp += (0 - this.breathAmp) * Math.min(1, dt * 0.6);
      this.body.breath *= Math.exp(-dt * 0.8);
      return;
    }
    if (!p.breathing || p.arrest) {
      // Agonal: a gasp every few seconds, nothing in between.
      this.gaspT -= dt;
      if (this.gaspT <= 0) {
        this.gaspT = 3.5 + Math.random() * 5;
        // The gasp itself: a snatched, snoring breath.
        if (p.paralysis < 3 && p.dmgOf('trachea') < 0.8 && !this.zombie) this.events.vocal?.(this, 'gasp', 0.75);
      }
      const g = this.gaspT > 0.0 && this.gaspT < 0.9 ? Math.sin((this.gaspT / 0.9) * Math.PI) : 0;
      this.body.breath = g * 1.1;
      if (g > 0.6) this.mouthT = Math.max(this.mouthT, 0.2), (this.mouthAmp = 0.45), (this.mouthKind = 'gasp');
      return;
    }
    const ex = Math.min(1, this.moveV / 3);
    const air = Math.max(0, 1 - p.spo2 / 0.97);
    rate = 13 + 20 * p.shock + 14 * ex + 8 * Math.min(1, this.fear / 4) + 10 * p.pain + 30 * air + 16 * p.wind;
    depth = 0.35 + 0.45 * p.shock + 0.4 * ex + 0.25 * p.pain + 0.4 * air + 0.3 * p.wind;
    // Fading out: shallow and slow.
    if (p.consciousness < 0.5) {
      rate = 8 + rate * p.consciousness;
      depth *= 0.5 + p.consciousness;
    }
    this.breathAmp += (depth - this.breathAmp) * Math.min(1, dt * 1.5);
    this.breathPh += (dt * rate) / 60;
    const ph = this.breathPh % 1;
    // In for ~40% of the cycle, out, then a short pause.
    const b = ph < 0.4 ? Math.sin((ph / 0.4) * Math.PI * 0.5) : ph < 0.85 ? Math.cos(((ph - 0.4) / 0.45) * Math.PI * 0.5) : 0;
    const inNow = ph < 0.4;
    if (inNow !== this.breathIn) {
      this.breathIn = inNow;
      const lvl = Math.min(1, Math.max(0, this.breathAmp - 0.45) * 1.3 + p.wind * 0.6);
      if (lvl > 0.12 && !this.zombie && p.consciousness > 0.25) this.events.breath?.(this, !inNow, lvl);
    }
    this.body.breath = (b * 1.15 - 0.15) * this.breathAmp;
    // Fear and pain hunch the shoulders up; heavy breathing lifts them a touch on each breath in.
    const hunch = Math.min(1, (this.fear > 0 ? 0.7 * this.emo.fear : 0) + 0.5 * p.pain + (this.dizzy > 0.4 ? -0.3 : 0));
    this.shrugS += (Math.max(0, hunch) - this.shrugS) * Math.min(1, dt * 3);
    this.body.shrug = this.shrugS + Math.max(0, b) * Math.max(0, this.breathAmp - 0.5) * 0.25;
    // Out of breath: through the mouth.
    if (this.breathAmp > 0.75 && b > 0.5 && !this.zombie) {
      this.mouthAmp = Math.max(this.mouthT > 0 ? this.mouthAmp : 0, 0.18 * this.breathAmp);
      this.mouthT = Math.max(this.mouthT, 0.08);
      if (this.mouthKind !== 'scream') this.mouthKind = 'gasp';
    }
  }

  /** Fingers, thumb and wrist for what each hand is doing. */
  private handPoses(conscious: boolean): void {
    const H = this.body.hands;
    if (!H) return;
    const p = this.phys;
    const C = p.consciousness;
    const trem = Math.min(1, Math.max(this.fear > 0 ? 0.35 * this.emo.fear : 0, 0.7 * p.shock, 0.3 * p.pain, this.zombie ? 0.15 : 0));
    const seqT = this.seqHands();
    for (let s = 0; s < 2; s++) {
      const h = H[s]!;
      Object.assign(h, RELAXED);
      h.tremor = trem;
      if (!p.alive) {
        h.limp = 1;
        h.curl = 0.45;
        h.thumb = 0.35;
        h.tremor = 0;
        continue;
      }
      if (!conscious) {
        h.limp = 0.85;
        h.curl = 0.4 + (C < 0.2 ? 0.2 : 0);
        h.tremor = 0;
        continue;
      }
      let tag: HandTag = this.handTag[s]!;
      if (!tag && seqT) tag = seqT[s]!;
      switch (tag) {
        case 'press':
          // Flat and hard on the wound.
          Object.assign(h, { curl: 0.12, thumb: 0.15, spread: 0.15, flex: -0.25 });
          break;
        case 'brace':
        case 'flat':
          // Palm to the floor: fingers out and spread, wrist bent right back.
          Object.assign(h, { curl: 0.06, thumb: 0.1, spread: tag === 'brace' ? 0.7 : 0.45, flex: -0.95 });
          break;
        case 'guard':
          Object.assign(h, { curl: 0.55, thumb: 0.45, spread: 0.05, flex: 0.1 });
          break;
        case 'fist':
          Object.assign(h, { curl: 1, thumb: 0.9, spread: 0, flex: 0.05 });
          break;
        case 'cover':
          Object.assign(h, { curl: 0.35, thumb: 0.3, spread: 0.2, flex: 0.25 });
          break;
        case 'face':
          Object.assign(h, { curl: 0.22, thumb: 0.25, spread: 0.12, flex: 0.2 });
          break;
        case 'up':
        case 'open':
          Object.assign(h, { curl: 0.08, thumb: 0.08, spread: 0.65, flex: -0.25 });
          break;
        case 'claw':
          Object.assign(h, { curl: 0.55, thumb: 0.35, spread: 0.35, flex: -0.55 });
          break;
        case 'knee':
          Object.assign(h, { curl: 0.5, thumb: 0.55, spread: 0.1, flex: -0.15 });
          break;
        default:
          if (this.zombie) Object.assign(h, { curl: 0.6, thumb: 0.4, spread: 0.3, flex: 0.35 });
          else if (this.gait === 'run') Object.assign(h, { curl: 0.62, thumb: 0.45, spread: 0.02, flex: 0.05 });
          else if (this.state === 'down') {
            // On the floor hurting: clenched.
            const c = Math.min(1, 0.35 + 0.65 * p.pain);
            Object.assign(h, { curl: c, thumb: 0.3 + 0.5 * c, spread: 0.05, flex: 0.25 });
          } else if (this.state === 'sit' && this.sitSlump > 0.45) Object.assign(h, { curl: 0.48, thumb: 0.35, spread: 0.08, flex: 0.2, limp: 0.4 });
          else if (this.emo.anger > 0.5 && this.state === 'stand') Object.assign(h, { curl: 0.85, thumb: 0.75, spread: 0, flex: 0.05 });
          else if (this.fear > 0 && this.emo.fear > 0.5) Object.assign(h, { curl: 0.25, thumb: 0.2, spread: 0.35 });
      }
      // Weak with blood loss: the grip goes.
      if (C < 0.7) {
        const k = (0.7 - C) / 0.25;
        h.limp = Math.max(h.limp, Math.min(0.8, k * 0.8));
      }
    }
  }

  update(dt: number): void {
    this.time += dt;
    const p = this.phys;
    const rag = this.rag;
    // Which way each wound faces (blood inside runs out of the low ones).
    for (const w of p.wounds) if (w.kind !== 'bruise' && w.kind !== 'orifice') w.down = 0.5 - 0.5 * _v.copy(w.normal).applyQuaternion(rag.rot(w.part, _q)).y;
    if (!this.frozen) p.step(dt);
    this.painCd -= dt;
    this.flinchT = Math.max(0, this.flinchT - dt);
    this.cowerT = Math.max(0, this.cowerT - dt);
    this.stateT += dt;
    const C = p.consciousness;
    const alive = p.alive;
    this.handTag[0] = this.handTag[1] = '';
    rag.armBoost.fill(1);
    // Lightheaded (blood loss, a knock to the head): sways, slows down, and wants to sit before falling.
    const dzT = this.zombie || !alive ? 0 : Math.min(1, Math.max(0, (0.92 - C) / 0.3) + Math.max(0, p.shock - 0.25) * 1.4 + p.concussion * 0.8);
    this.dizzy += (dzT - this.dizzy) * Math.min(1, dt * 0.8);
    if (dt > 0) this.cRate += ((C - this.prevC) / dt - this.cRate) * Math.min(1, dt * 4);
    this.prevC = C;
    // Slowly going (blood loss): time to sit down. Going fast (a knock, a sudden bleed): no time — they drop.
    const faint = !this.zombie && alive && (C < 0.68 || p.shock > 0.62 || this.collapseT > 2.2 + 2 * this.emo.pers.resilience) && this.cRate > -0.12;
    // Muscle tone.
    let tone = alive ? 0.05 + 0.95 * Math.min(1, C * 1.15) : 0;
    if (!alive && this.deathT >= 0) {
      // Post-mortem twitching: brief random spasms for a few seconds.
      this.deathT += dt;
      tone = 0;
      if (this.deathT < 4)
        for (let i = 0; i < PARTS.length; i++) {
          this.twitch[i] = Math.max(0, this.twitch[i]! - dt * 6);
          if (Math.random() < dt * 1.6 * (1 - this.deathT / 4)) this.twitch[i] = 0.25 + Math.random() * 0.3;
        }
      else this.twitch.fill(0);
    }
    this.fear = Math.max(0, this.fear - dt);
    this.startleT = Math.max(0, this.startleT - dt);
    this.noGetupT = Math.max(0, this.noGetupT - dt);
    const pelv = rag.pos(I.pelvis, _pelv);
    const toX = this.look.x - pelv.x,
      toZ = this.look.z - pelv.z;
    const dist = Math.hypot(toX, toZ);
    // Legs: 0 fine, 1 hurt (limp), 2 broken / nerve cut (hobble), 3 unusable.
    const legL = p.legState(1),
      legR = p.legState(-1);
    const injSide: 1 | -1 = legL >= legR ? 1 : -1;
    const limp = Math.min(2, Math.max(legL, legR));
    // Hurt in the trunk, winded, in pain, bled down: everything gets slower and smaller.
    {
      const trunk = p.partDmg[I.chest]! + p.partDmg[I.abdomen]! + p.partDmg[I.pelvis]!;
      const hs = alive && !this.zombie ? Math.min(1, p.wind * 0.9 + Math.max(0, p.pain - 0.3) * 0.95 * (1 - 0.45 * p.adrenaline) + Math.min(0.45, trunk * 0.22) + p.shock * 0.8) : 0;
      this.hurtSlow += (hs - this.hurtSlow) * Math.min(1, dt * (hs > this.hurtSlow ? 0.9 : 0.3));
      this.collapseT = this.state === 'stand' && this.hurtSlow > 0.72 ? this.collapseT + dt : Math.max(0, this.collapseT - dt * 0.5);
    }
    const able = this.state === 'stand' && alive && C > 0.6 && !faint;
    if (!this.zombie) this.feel(dt, dist);
    this.deckT = Math.max(0, this.deckT - dt);
    this.think(dt, pelv, dist, able);
    const flee = !this.zombie && able && this.mode === 'flee' && this.startleT <= 0 && this.goal !== null;
    // Scared with nowhere to hide: just get away (from you, or from the grenade).
    const panic = !this.zombie && this.emo.panic;
    const bolt = !this.zombie && able && this.fear > 0 && this.startleT <= 0 && this.mode === 'flee' && !this.goal && (dist < 20 || this.fleeFrom !== null || panic);
    const wander = !this.zombie && able && this.mode === 'calm' && this.goal !== null && this.aimedAt < 0.3;
    // Furious: come at you.
    const fight = !this.zombie && able && this.mode === 'fight';
    // Heading: to cover / away (scared), around (calm), at you (zombies), or watch you.
    if (able) {
      let want: number | null = null;
      let turn = this.zombie ? 2.5 : 1.2;
      const g = this.goal;
      if (flee || bolt || wander || this.zombie || fight) {
        this.steerT -= dt;
        if (this.steerT <= 0) {
          this.steerT = 0.25;
          let aim: number;
          if (fight) aim = Math.atan2(toX, toZ);
          else if (this.zombie) {
            // Spread out and come at you from different sides; straight in once close.
            const fa = this.id * 2.39996;
            const r = dist > 4 ? Math.min(3.5, (dist - 3) * 0.6) : 0;
            aim = Math.atan2(this.look.x + Math.sin(fa) * r - pelv.x, this.look.z + Math.cos(fa) * r - pelv.z);
          } else if (g) aim = Math.atan2(g.x - pelv.x, g.z - pelv.z);
          else if (this.fleeFrom) aim = Math.atan2(pelv.x - this.fleeFrom.x, pelv.z - this.fleeFrom.z);
          else aim = Math.atan2(-toX, -toZ);
          // Panic: running blind, veering about.
          if (bolt && panic) {
            this.panicJit = Math.max(-0.65, Math.min(0.65, this.panicJit + (Math.random() - 0.5) * 0.8));
            aim += this.panicJit;
          }
          this.fleeYaw = dist < 1.5 && (this.zombie || fight) ? aim : this.steer(aim, pelv);
        }
        want = this.fleeYaw;
        // Zig-zag while a gun follows them.
        if ((flee || bolt) && this.exposed && this.aimedAt > 0.2 && limp === 0) {
          if ((this.zigT -= dt) <= 0) {
            this.zigT = 0.45 + Math.random() * 0.45;
            this.zig = (this.zig > 0 ? -1 : 1) * (0.35 + Math.random() * 0.3);
          }
          want += this.zig;
        }
        turn = this.zombie ? 2.5 : wander ? 1.6 : limp === 2 ? 1.6 : 3.2;
        if (fight) turn = dist < 2 ? 4 : 3;
        // Can't turn on a dime at a run.
        turn = Math.min(turn, 1.2 + 4.2 / Math.max(1, this.moveV * 1.6));
      } else if (this.mode === 'hide') want = Math.atan2(-toX, -toZ);
      else if (this.mode === 'despair' || this.mode === 'dazed') want = null;
      else if (dist > 0.3) want = Math.atan2(toX, toZ);
      if (want !== null) {
        const d = angDiff(want, this.yaw);
        this.yaw += Math.sign(d) * Math.min(Math.abs(d), dt * turn);
      }
    } else this.fleeYaw = this.yaw;
    rag.yaw = this.yaw;
    // Animation and how fast the animation's anchor travels.
    rag.anchorVel.set(0, 0, 0);
    let clip = this.zombie ? 'Idle' : this.state === 'stand' ? 'Idle' : 'Idle_Neutral';
    let rate = 1,
      move = 0;
    if (this.zombie && this.state === 'stand' && alive) {
      if (dist < 1.25) {
        clip = 'Punch';
        this.attackT += dt;
        if (this.attackT > 0.9) {
          this.attackT = 0;
          this.events.attack?.(this);
        }
      } else {
        this.attackT = 0.4;
        clip = 'Walk';
        move = this.speed * (limp === 2 ? 0.45 : limp === 1 ? 0.75 : 1) * (dist < 2.6 ? 1.3 : 1);
        rate = move / 1.2;
      }
    } else if (wander) {
      clip = 'Walk';
      move = limp ? 0.6 : 0.95;
      rate = move / 1.2;
    } else if (fight) {
      if (dist < 1.15) {
        clip = 'Punch';
        this.attackT += dt;
        if (this.attackT > 0.85) {
          this.attackT = 0;
          this.events.attack?.(this);
          this.emo.vent(0.05);
        }
      } else {
        this.attackT = 0.45;
        if (dist > 3 && limp === 0 && p.pain < 0.7) {
          clip = 'Run';
          move = 3.0;
          rate = 0.95;
        } else {
          clip = 'Walk';
          move = limp ? 0.95 : 1.4;
          rate = move / 1.2;
        }
      }
    } else if (flee || bolt) {
      const vr = p.blood / p.bloodFull;
      if (limp === 0 && vr > 0.8 && p.pain < 0.7 && !p.arrest && this.hurtSlow < 0.38) {
        clip = 'Run';
        move = panic ? 3.35 : 3.1;
        rate = panic ? 1.02 : 0.95;
        // Running blind, they trip.
        if (panic && this.moveV > 2.5 && Math.random() < dt * 0.045) {
          this.stumble = true;
          this.fallWhy = 'tripped in a panic';
        }
      } else {
        clip = 'Walk';
        move = limp === 2 ? 0.55 : limp === 1 ? 0.95 : 1.3;
        rate = (move / 1.2) * (limp === 2 ? 1.25 : 1);
      }
    }
    // Coming up on the spot they're heading for: ease off.
    if ((flee || wander) && this.goal && move > 0) move = Math.min(move, 0.5 + Math.hypot(this.goal.x - pelv.x, this.goal.z - pelv.z) * 1.6);
    // Stopping: keep going (and slow down) rather than plant the feet at a run — the body can't stop dead.
    const braking = move <= 0 && this.moveV > 0.08 && this.state === 'stand' && alive;
    if (braking) clip = this.moveV > 1.6 ? 'Run' : 'Walk';
    // Turn to face the way you're going before setting off; speed up gradually.
    if ((flee || bolt || wander || fight) && Math.abs(angDiff(this.fleeYaw, this.yaw)) > 0.9) move = Math.min(move, 0.4);
    if (move > 0 && this.dizzy > 0) move *= 1 - 0.4 * this.dizzy;
    if (move > 0 && this.hurtSlow > 0.1 && !this.zombie) {
      const k = 1 - 0.62 * this.hurtSlow;
      move *= k;
      rate *= 0.55 + 0.45 * k;
      // Staggering along: a foot catches, a knee gives.
      if (this.hurtSlow > 0.5 && this.moveV > 0.5 && Math.random() < dt * 0.09 * this.hurtSlow) {
        this.stumble = true;
        this.fallWhy = 'staggered and fell';
      }
    }
    this.moveV += Math.max(-3 * dt, Math.min(2.2 * dt, move - this.moveV));
    if (move > 0) {
      rate *= Math.max(0.35, this.moveV / move);
      move = this.moveV;
    } else if (braking) {
      move = this.moveV;
      rate = Math.max(0.35, move / (clip === 'Run' ? 3.26 : 1.2));
    }
    // Limp: hurry through the stance on the bad leg, linger on the good one.
    if (move > 0 && limp > 0) {
      const k = this.stanceInj ? (limp === 2 ? 2.4 : 1.65) : limp === 2 ? 0.6 : 0.78;
      rate *= k;
      move *= k;
    }
    // Hopping: one leg can't take weight (broken, shattered knee or hip, nerve cut) — stand on the
    // other and hop, the bad leg held up off the floor. Each landing can go wrong.
    const hop = this.state === 'stand' && alive && Math.max(legL, legR) >= 2 && Math.min(legL, legR) <= 1;
    let hopLift = 0;
    this.hopMoving = hop && move > 0;
    if (hop) {
      if (move > 0) {
        this.hopPh += dt * (this.zombie ? 1.4 : 1.7);
        const u = this.hopPh % 1;
        const air = u < 0.38;
        if (!air && this.hopAir && Math.random() < 0.012 + 0.05 * p.pain + (Math.max(legL, legR) >= 3 ? 0.012 : 0)) this.stumble = true;
        if (!air && this.hopAir) this.events.step?.(this, injSide === 1 ? 1 : 0, 2.5);
        this.hopAir = air;
        hopLift = air ? 0.055 * Math.sin((Math.PI * u) / 0.38) : -0.03 * Math.sin((Math.PI * (u - 0.38)) / 0.62);
        move = air ? 0.26 / (0.38 / 1.7) : 0;
      } else {
        this.hopPh = 0;
        this.hopAir = false;
      }
      clip = 'Idle';
      rate = 1;
    }
    this.gait = hop ? (this.hopMoving ? 'hop' : 'idle') : move <= 0 ? (clip === 'Punch' ? 'punch' : 'idle') : clip === 'Run' ? 'run' : limp === 2 ? 'hobble' : limp === 1 ? 'limp' : 'walk';
    this.anim.play(clip, 0.3, rate);
    if (move > 0) rag.anchorVel.set(Math.sin(this.yaw) * move, 0, Math.cos(this.yaw) * move);
    // The animation's anchor: walks, and drifts after the body when it is shoved (a stagger).
    if (this.state === 'stand' || this.state === 'getup') {
      this.anchor.addScaledVector(rag.anchorVel, dt);
      // (How far the body is from where the animation wants the pelvis — not from the anchor itself,
      // which sits a little behind the pelvis in the idle pose: chasing that made people creep.)
      const tp = this.time > dt * 1.5 ? rag.targetP[I.pelvis]! : pelv;
      const dx = pelv.x - tp.x,
        dz = pelv.z - tp.z;
      const off = Math.hypot(dx, dz);
      if (off > 0.06) {
        const mv = Math.min(off - 0.06, dt * (this.stepper.active ? 2.2 : 0.9));
        this.anchor.x += (dx / off) * mv;
        this.anchor.z += (dz / off) * mv;
      }
      this.anchor.y += (rag.ground - this.anchor.y) * Math.min(1, dt * 10);
      // Walking never drags the animation more than a stride ahead of the body.
      const sp = Math.hypot(rag.anchorVel.x, rag.anchorVel.z);
      if (sp > 0.01) {
        const ux = rag.anchorVel.x / sp,
          uz = rag.anchorVel.z / sp;
        const lead = (this.anchor.x - pelv.x) * ux + (this.anchor.z - pelv.z) * uz;
        if (lead > 0.16) {
          this.anchor.x -= ux * (lead - 0.16);
          this.anchor.z -= uz * (lead - 0.16);
        }
        // Turning at speed: the body carves round behind the animation — don't let that sideways lag
        // build up into "knocked off balance".
        if (sp > 1.2) {
          const lat = (this.anchor.x - pelv.x) * -uz + (this.anchor.z - pelv.z) * ux;
          const cap = 0.12;
          if (Math.abs(lat) > cap) {
            const k = lat - Math.sign(lat) * cap;
            this.anchor.x -= -uz * k;
            this.anchor.z -= ux * k;
          }
        }
      }
    }
    // Shoved standing still: catch steps (moves the anchor with each step).
    const stepCan = this.time > 0.2 && this.state === 'stand' && alive && C > 0.5 && !hop && move <= 0 && !braking && this.moveV < 0.2 && legL <= 1 && legR <= 1 && this.sinkT <= 0 && !this.frozen && this.canStand();
    rag.hSoft = this.stepper.active ? 0.3 : 1;
    const stepsBefore = this.stepper.total;
    this.stepper.plan(this, dt, stepCan, (f) => {
      const th = f === 0 ? I.thighL : I.thighR,
        sh = f === 0 ? I.shinL : I.shinR,
        ft = f === 0 ? I.footL : I.footR;
      return !rag.severedFromRoot(ft) && p.partStrength(th) > 0.45 && p.partStrength(sh) > 0.45;
    });
    // Shoved off their feet: a fright, and (for some) a flash of anger.
    if (this.stepper.total > stepsBefore && this.stepper.steps === 1 && !this.zombie) {
      this.emo.startle(0.35);
      this.emo.anger = Math.min(1, this.emo.anger + 0.25 * this.emo.pers.temper);
    }
    // Ducking under a blow.
    this.crouch += ((this.state === 'stand' && this.incoming > 0.3 ? 0.07 * this.incoming : 0) - this.crouch) * Math.min(1, dt * 10);
    if (hop) {
      // Weight over the good leg, bobbing with each hop.
      const sh = -injSide * 0.06;
      this.anim.place(_hv.set(this.anchor.x + Math.cos(this.yaw) * sh, this.anchor.y + hopLift, this.anchor.z - Math.sin(this.yaw) * sh));
    } else {
      // Idle weight shifts (slow, side to side), and a lightheaded sway.
      const t = this.time + this.swayPh;
      const idle = this.moveV < 0.2 && this.state === 'stand' && !this.stepper.active ? 1 : 0;
      const lat = idle * this.vary.sway * 0.02 * Math.sin(t * 0.55) + this.dizzy * (0.04 * Math.sin(t * 1.3) + 0.025 * Math.sin(t * 2.17 + 1));
      const fw = this.dizzy * 0.025 * Math.sin(t * 0.9 + 2);
      const c = Math.cos(this.yaw),
        sn = Math.sin(this.yaw);
      this.anim.place(_hv.set(this.anchor.x + c * lat + sn * fw, this.anchor.y - this.crouch, this.anchor.z - sn * lat + c * fw));
    }
    this.anim.sample(dt, this.yaw, rag.targetW);
    for (let i = 0; i < PARTS.length; i++) this.anim.jointPos(i, rag.targetP[i]!);
    this.living(dt, move > 0.2);
    for (const o of rag.override) o.w = 0;
    this.stepper.apply(this, this.hl, this.pinLock);
    // Which foot is planted in the animation (the lower one).
    const fi = injSide === 1 ? I.footL : I.footR,
      fo = injSide === 1 ? I.footR : I.footL;
    this.stanceInj = rag.targetP[fi]!.y < rag.targetP[fo]!.y - 0.004;
    {
      // Footfalls: the planted foot changes.
      const lLow = rag.targetP[I.footL]!.y < rag.targetP[I.footR]!.y;
      if (lLow !== this.stepPh[0] && this.moveV > 0.35 && this.state === 'stand' && !hop) this.events.step?.(this, lLow ? 0 : 1, this.moveV);
      this.stepPh[0] = lLow;
    }
    // A leg that's just been broken drops you; once up, it sometimes gives way again.
    if (limp === 2 && this.prevLimp < 2 && this.state === 'stand') this.stumble = true;
    this.prevLimp = limp;
    // Aim at someone you've already hurt and they run again.
    if (!this.zombie && this.aimedAt > 0.5 && this.lastHurt > this.time - 90 && this.fear < 4) this.fear = 8;
    if (limp === 2 && move > 0 && this.stanceInj && !this.lastStanceInj && Math.random() < (this.zombie ? 0.06 : 0.1)) this.stumble = true;
    this.lastStanceInj = this.stanceInj;

    // State machine.
    const chestUp = _v.set(0, 1, 0).applyQuaternion(rag.rot(I.chest, _q));
    const tilt = Math.acos(Math.max(-1, Math.min(1, chestUp.dot(UP))));
    const hgt = pelv.y - rag.ground;
    const speed = Math.hypot(rag.bodies[I.pelvis]!.linvel().x, rag.bodies[I.pelvis]!.linvel().z);
    const can = this.canStand();
    switch (this.state) {
      case 'stand': {
        // Giving up: the legs just fold.
        rag.balance = can ? (this.sinkT > 0 ? Math.max(0, 1 - this.sinkT / 1.6) : 1) : 0;
        this.unsupportedT = rag.supported ? 0 : this.unsupportedT + dt;
        const shoved = Math.hypot(pelv.x - rag.targetP[I.pelvis]!.x, pelv.z - rag.targetP[I.pelvis]!.z);
        if (!can || this.stumble || tilt > 0.9 || shoved > 0.3 || hgt < rag.standHeight * 0.6 || this.unsupportedT > 0.35) {
          this.fallReason = !can ? 'cannot stand' : this.stumble ? this.fallWhy || 'leg gave way' : this.sinkT > 0 ? 'sank to the floor' : tilt > 0.9 ? 'tipped over' : shoved > 0.3 ? 'knocked off balance' : hgt < rag.standHeight * 0.6 ? 'buckled' : 'lost footing';
          this.setState('fall');
          // Fainting on your feet (not a leg, not a shove): the knees buckle first, then the body folds.
          if (!can && alive && !this.zombie && p.consciousness < 0.55 && !p.legGone(1) && !p.legGone(-1)) this.startBuckle();
          this.sinkT = 0;
        } else if (faint && this.stateT > 0.8 && !hop && this.moveV < 1.0 && !this.stepper.active) {
          this.setState('sit');
          this.startSitDown();
        }
        else if (this.stateT > 2) this.getupFails = 0;
        this.stumble = false;
        this.fallWhy = '';
        break;
      }
      case 'fall': {
        const S = this.seq;
        if (S?.kind === 'buckle' && !S.done) rag.balance = 0.7 * (1 - ease(S.t / S.stages[0]!.dur));
        else {
          rag.balance = 0;
          this.seq = null;
        }
        if (!this.seq && this.stateT > 0.7 && speed < 0.5) this.setState('down');
        break;
      }
      case 'down': {
        rag.balance = 0.62 * this.writheW;
        const wait = this.zombie ? 1.2 : 2.2 + limp * 1.2;
        // Not while a grenade's about to go, and not when they've given up.
        // Not while a grenade's about to go. Dazed or in despair they lie there a while, then sit up.
        const stayDown = !this.zombie && (this.deckT > 0 || this.grenade !== null || (this.emo.despair && this.emo.fear < 0.5 && this.stateT < 7) || (this.emo.dazed && this.stateT < 4.5));
        if (can && !stayDown && this.noGetupT <= 0 && p.pain < (this.zombie ? 2 : 0.93) && this.stateT > wait && speed < 0.6) {
          if (faint || (!this.zombie && this.emo.despair && this.emo.fear < 0.5) || (!this.zombie && this.emo.dazed && Math.random() < 0.5)) {
            this.setState('sit');
            this.startSitUp();
          } else {
            this.setState('getup');
            this.startGetup();
          }
        }
        if (this.state === 'down') this.agony(dt, can);
        break;
      }
      case 'getup': {
        rag.balance = can ? Math.min(1, 0.55 + this.stateT * 1.5) : 0;
        const S = this.seq;
        let failed = !S || !can;
        if (S && can) {
          // The arms or the bad leg give out partway.
          if (S.failK === S.k && S.t > S.failT) failed = true;
          // Knocked out of it (shot, shoved, something in the way).
          const off = S.stages[S.k]!.to === 'anim' ? 0 : pelv.distanceTo(this.pb.p[I.pelvis]!);
          this.stuckT = off > 0.4 ? this.stuckT + dt : Math.max(0, this.stuckT - dt);
          if (this.stuckT > 0.7) failed = true;
          if (S.done) {
            if (tilt < 0.6 && hgt > rag.standHeight * 0.72) this.setState('stand');
            else failed = true;
          }
        }
        if (failed && !can) this.setState('down');
        else if (failed) {
          this.setState('down');
          this.fallReason = 'collapsed getting up';
          // Keeps failing: give up for a while (and crawl instead).
          if (++this.getupFails >= 3) {
            this.getupFails = 0;
            this.noGetupT = 15;
          }
        }
        break;
      }
      case 'sit': {
        const S = this.seq;
        const lie = S?.kind === 'lieback';
        rag.balance = !alive || !S ? 0 : lie ? 1 - 0.8 * ease(S.t / S.stages[0]!.dur) : Math.min(1, 0.6 + this.stateT * 1.5);
        // Fading: sagging, nodding off.
        const slT = Math.min(1, Math.max(0, (0.85 - C) / 0.3) + (this.emo.despair ? 0.35 : 0));
        this.sitSlump += (slT - this.sitSlump) * Math.min(1, dt * 0.5);
        const drowsy = alive ? Math.max(0, Math.min(1, (0.8 - C) / 0.3)) : 0;
        this.nodT -= dt;
        if (drowsy > 0 && !lie) {
          // The head sinks… and jerks back up.
          if (this.nodT > 0) this.nod = Math.min(0.8, this.nod + dt * 0.3 * drowsy);
          else {
            [this.nod, this.nodV] = springScalar(this.nod, this.nodV, 0, 0.06, dt);
            if (this.nodT < -0.5) this.nodT = 1.2 + Math.random() * 2 + drowsy * 3;
          }
        } else this.nod *= Math.exp(-dt * 2);
        const off = S && S.stages[S.k]!.to !== 'anim' ? pelv.distanceTo(this.pb.p[I.pelvis]!) : 0;
        this.stuckT = off > 0.38 ? this.stuckT + dt : Math.max(0, this.stuckT - dt);
        if (S && S.kind === 'sitdown' && S.k === 0 && !can) {
          // Passed out on the way down: crumple from the squat.
          this.setState('fall');
          this.startBuckle();
        } else if (!S || !alive || this.stuckT > 0.6 || (tilt > 1.3 && !lie) || (S.kind === 'situp' && !can && this.stateT < 1)) {
          this.setState(alive && C > 0.45 && S ? 'fall' : 'down');
        } else if (lie && S.done) this.setState('down');
        else if (!lie && (C < 0.48 || p.arrest || !can)) this.startLieBack();
        else if (!lie && this.stateT > 6 && C > 0.85 && p.shock < 0.35 && this.hurtSlow < 0.55 && !this.emo.despair && !this.zombie && S.k === S.stages.length - 1) {
          this.setState('getup');
          this.startStandUp();
        }
        break;
      }
    }
    if (this.state !== 'down') {
      this.writheW = 0;
      this.crawlOn = false;
    }
    if (this.seq && (this.state === 'getup' || this.state === 'sit' || this.state === 'fall' || this.seq.kind === 'writhe')) this.runSeq(dt);
    rag.floorPose = !!this.seq && (this.state === 'getup' || this.state === 'sit' || this.seq.kind === 'writhe');
    if (this.state !== 'sit') this.nod *= Math.exp(-dt * 3);

    // Behaviour poses.
    const conscious = alive && C > 0.45;
    const moving = move > 0.2 || this.hopMoving;
    if (hop) {
      const th = injSide === 1 ? I.thighL : I.thighR,
        sh = injSide === 1 ? I.shinL : I.shinR,
        ft = injSide === 1 ? I.footL : I.footR;
      const bad = Math.max(legL, legR);
      // The bad leg held up: hip a little flexed, knee bent so the foot clears the floor.
      this.pose(th, I.pelvis, [injSide * 0.06, -0.86, 0.5], 0.95);
      this.pose(sh, I.pelvis, [injSide * 0.04, -0.62, -0.78], bad >= 3 ? 0.35 : 1);
      this.pose(ft, I.pelvis, [0, -0.6, 0.8], 0.95);
      const fwd = _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      for (const i of [I.abdomen, I.chest]) {
        const ov = rag.override[i]!;
        ov.q.setFromAxisAngle(fwd, injSide * (i === I.chest ? 0.1 : 0.06)).multiply(rag.targetW[i]!);
        ov.w = 1;
      }
      // Arms out for balance.
      if (this.hopMoving) {
        if (this.armOk(1)) this.pose(I.uarmL, I.chest, [0.7, -0.68, 0.15], 0.45);
        if (this.armOk(-1)) this.pose(I.uarmR, I.chest, [-0.7, -0.68, 0.15], 0.45);
      }
    }
    if (this.state === 'stand' && alive && !this.zombie && this.hurtSlow > 0.2 && !hop) this.slump(0.42 * this.hurtSlow);
    if (this.state === 'stand' && limp > 0 && alive && !hop) {
      // Lean the trunk off the bad leg while it's planted; keep that knee stiff when it's broken.
      const fwd = _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const ang = injSide * (this.stanceInj ? 0.06 + 0.08 * limp : 0.03) * (moving ? 1 : 0.6);
      for (const i of [I.abdomen, I.chest]) {
        const ov = rag.override[i]!;
        ov.q.setFromAxisAngle(fwd, ang * (i === I.chest ? 1.2 : 0.8)).multiply(rag.targetW[i]!);
        ov.w = 1;
      }
      // Guarding: the bad knee barely bends.
      const sh = injSide === 1 ? I.shinL : I.shinR,
        th = injSide === 1 ? I.thighL : I.thighR;
      rag.override[sh]!.q.copy(rag.targetW[th]!);
      rag.override[sh]!.w = limp === 2 ? 0.6 : 0.35;
    }
    let handsBusy = false;
    let lookAt: THREE.Vector3 | null = null;
    if (!(this.state === 'stand' && this.mode === 'despair' && !moving)) this.sinkT = 0;
    if (conscious && !this.zombie) {
      const E = this.emo;
      if (this.state === 'stand' && this.incoming > 0.3 && this.moveV < 1) {
        // Something's about to hit them: forearms up in front of the face, head turned away.
        this.guard(this.incoming);
        handsBusy = true;
      } else if (this.state === 'stand' && (this.cowerT > 0 || this.mode === 'hide') && !moving) {
        // Hands in front of the face (flinching, or hiding).
        const w = this.mode === 'hide' ? 0.8 : Math.min(1, this.cowerT * 2) * 0.85;
        const hp = this.headPos(_v5);
        for (const sd of [1, -1] as const) if (this.armOk(sd) && this.reach(sd, _v.set(sd * 0.07, -0.02, 0.2).applyQuaternion(rag.rot(I.chest, _q)).add(hp), w)) this.handTag[sd === 1 ? 0 : 1] = 'open';
      } else if (this.state === 'stand' && (this.aimedAt > 0.3 || this.mode === 'surrender') && !moving) {
        // Hands up: palms beside the head, elbows bent out and down.
        const w = Math.max(this.mode === 'surrender' ? 0.8 : 0, Math.min(1, this.aimedAt)) * 0.9;
        if (this.mode === 'surrender' && this.fear > 0 && (this.pleadT -= dt) <= 0) {
          this.pleadT = 2.2 + Math.random() * 2;
          this.events.plead?.(this);
        }
        for (const sd of [1, -1] as const) if (this.armOk(sd) && this.reach(sd, _v.set(sd * 0.3, 0.42, 0.08).applyQuaternion(rag.rot(I.chest, _q)).add(rag.pos(sd === 1 ? I.uarmL : I.uarmR, _v6)), w)) this.handTag[sd === 1 ? 0 : 1] = 'up';
      } else if (this.state === 'fall') {
        // Hands out to break the fall — towards where they're going down.
        this.brace();
        handsBusy = true;
      } else if (this.state === 'sit' && E.despair && this.seq?.kind !== 'lieback') {
        // Sat on the floor, head in their hands.
        this.handsToFace(0.75);
        handsBusy = true;
      } else if (this.state === 'down' && (this.deckT > 0 || this.grenade)) {
        this.coverHead();
        handsBusy = true;
      } else if (this.state === 'down' && this.seq?.kind === 'writhe') {
        // Writhing (the posture sequence moves the body; the arms go to the wounds below —
        // or, given up, over the face).
        if (E.despair && E.fear < 0.5 && !this.clutchList().length) {
          this.handsToFace(0.7);
          handsBusy = true;
        }
      } else if (this.state === 'down' && E.despair && E.fear < 0.5) {
        // Given up: curled up on the floor, face in their hands.
        this.curlUp();
        handsBusy = true;
      } else if (this.state === 'down' && !this.crawlOn) {
        // Curl up and writhe while in pain (arms go to the wounds below).
        const t = this.time;
        const wr = Math.min(1, p.pain * 1.4);
        const k = 0.75;
        this.pose(I.thighL, I.pelvis, [0.12, -0.45 + Math.sin(t * 2.1) * 0.25 * wr, 0.9], k * (0.5 + 0.5 * wr));
        this.pose(I.thighR, I.pelvis, [-0.12, -0.55 + Math.sin(t * 1.7 + 1) * 0.25 * wr, 0.85], k * (0.5 + 0.5 * wr));
        this.pose(I.shinL, I.pelvis, [0, -0.8, -0.3 + Math.sin(t * 2.4) * 0.3 * wr], k * 0.6);
        this.pose(I.shinR, I.pelvis, [0, -0.8, -0.35 + Math.sin(t * 2.0 + 2) * 0.3 * wr], k * 0.6);
        this.pose(I.uarmL, I.chest, [0.25, -0.65, 0.7], k * 0.6);
        this.pose(I.farmL, I.chest, [-0.75, 0.05, 0.65], k * 0.6);
        this.pose(I.uarmR, I.chest, [-0.25, -0.65, 0.7], k * 0.6);
        this.pose(I.farmR, I.chest, [0.75, 0.05, 0.65], k * 0.6);
        this.pose(I.abdomen, I.pelvis, [0, 0.9, 0.35 + 0.15 * Math.sin(t * 1.3) * wr], 0.6);
      }
      if (this.state === 'stand' && !handsBusy) {
        if (this.mode === 'despair' && !moving) {
          // Despair: slumped, face in their hands; past a point the legs just go.
          this.slump(0.3);
          this.handsToFace(0.85);
          handsBusy = true;
          if (E.distress > 0.8) this.sinkT += dt;
        } else if (this.mode === 'fight' && dist > 1.15) {
          // Fists up coming in.
          const hp = this.headPos(_v5);
          const qc = rag.rot(I.chest, _q);
          for (const sd of [1, -1] as const) if (this.armOk(sd) && this.reach(sd, _v.set(sd * 0.11, -0.13, 0.3).applyQuaternion(qc).add(hp), 0.75)) this.handTag[sd === 1 ? 0 : 1] = 'fist';
          handsBusy = true;
        } else if (this.dizzy > 0.35 && !moving && this.mode !== 'fight') {
          // Lightheaded: a hand goes to the forehead now and then.
          this.dizzyHandT -= dt;
          if (this.dizzyHandT < -2.6) this.dizzyHandT = 1.5 + Math.random() * 3;
          const sd = this.id % 2 ? 1 : -1;
          if (this.dizzyHandT < 0 && this.armOk(sd)) {
            const hq = rag.rot(I.head, _q);
            if (this.reach(sd, _v.set(sd * 0.02, 0.06, 0.1).applyQuaternion(hq).add(this.headPos(_v5)), 0.8, 0.3)) {
              this.handTag[sd === 1 ? 0 : 1] = 'face';
              handsBusy = true;
            }
          }
        } else if (this.mode === 'dazed') {
          // Shock: staring at what's happened to them, arms hanging.
          lookAt = this.clutchList()[0]?.p ?? null;
          this.slump(0.12);
        }
      }
      // Hands on the wounds: pressing on a bleeding hole is the first thing anyone does.
      const sitClutch = this.state === 'sit' && this.seq?.kind !== 'lieback' && this.sitSlump < 0.6;
      if (!handsBusy && (this.state === 'stand' || this.state === 'down' || sitClutch)) this.clutch(dt, moving, this.state === 'down' || (!moving && p.pain > 0.45), this.mode === 'dazed' || (sitClutch && this.sitSlump > 0.3));
      else this.releasePressure(dt);
      // Look at the player (running away: the odd glance back over the shoulder).
      let lookW = this.state === 'stand' ? 0.75 : this.state === 'getup' ? (this.seq?.stages[this.seq.k]?.to === 'anim' ? 0.4 : 0.1) : this.state === 'sit' ? (C > 0.7 && this.nod < 0.1 ? 0.5 : 0) : 0.4;
      // Calm and idle: glance about now and then rather than stare.
      if (this.state === 'stand' && this.mode === 'calm' && this.aimedAt < 0.2 && !lookAt && !moving) {
        this.glanceHold -= dt;
        if (this.glanceHold < -(2.5 + (this.id % 3) * 1.3)) {
          this.glanceHold = 0.7 + Math.random() * 1.6;
          const gy = this.yaw + (Math.random() - 0.5) * 2.2;
          const hp0 = this.headPos(_v);
          this.glanceP.set(hp0.x + Math.sin(gy) * 4, hp0.y + (Math.random() - 0.6) * 1.2, hp0.z + Math.cos(gy) * 4);
        }
        if (this.glanceHold > 0) lookAt = this.glanceP;
      }
      if (moving && this.mode !== 'fight') {
        this.glanceT -= dt;
        if (this.glanceT < -2.4) this.glanceT = 0.6;
        lookW = this.glanceT > 0 ? 0.55 : 0;
      }
      if (this.state === 'stand' && this.incoming > 0.3 && this.moveV < 1) lookW = 0;
      if (this.state === 'stand' && this.mode === 'despair') lookW = 0;
      if (lookW > 0 && (this.state !== 'down' || C > 0.7)) {
        const hp = this.headPos(_v);
        const tgt = lookAt ?? _v7.set(this.look.x, this.look.y + 1.55, this.look.z);
        const dx = tgt.x - hp.x,
          dy = tgt.y - hp.y,
          dz = tgt.z - hp.z;
        const yawL = Math.atan2(dx, dz);
        const pitch = -Math.atan2(dy, Math.hypot(dx, dz));
        _q.setFromAxisAngle(UP, yawL).multiply(_q2.setFromAxisAngle(_v.set(1, 0, 0), Math.max(-0.6, Math.min(lookAt ? 0.9 : 0.6, pitch))));
        const ov = rag.override[I.head]!;
        ov.q.copy(_q);
        ov.w = lookW;
      }
    } else if (!conscious) {
      this.clutchW = 0;
      this.releasePressure(dt);
    }
    if (this.zombie && conscious && this.state === 'stand') {
      // Arms reaching forward.
      this.pose(I.uarmL, I.chest, [0.15, 0.1, 1], 0.6);
      this.pose(I.uarmR, I.chest, [-0.15, 0.1, 1], 0.6);
    }
    // Crawling: legs gone but still awake — drag yourself away (or, if you're a zombie, at them).
    this.crawl(dt, can, conscious && C > 0.6, toX, toZ, dist);

    if (!this.zombie) {
      this.vocalize(dt, conscious);
    }
    this.expression(dt, C, alive);
    this.smoothPoses(dt);

    // Strength per part.
    const flinch = this.flinchT > 0 ? 0.35 : 1;
    const stateK = this.state === 'stand' || this.state === 'getup' || this.state === 'sit' ? 1 : this.state === 'fall' ? 0.55 : conscious ? 0.4 + 0.5 * this.writheW : 0.15;
    for (let i = 0; i < PARTS.length; i++) {
      let s = tone * p.partStrength(i) * stateK;
      if (this.flinchT > 0 && (i === this.flinchPart || PARTS[i]!.parent === PARTS[this.flinchPart]?.id)) s *= PARTS[i]!.id.match(/^(thigh|shin|foot)/) ? 0.6 : 0.2;
      else s *= flinch > 0.9 ? 1 : 0.7;
      if (this.zombie && alive) s = Math.max(s, 0.25 * p.partStrength(i) * (C > 0.3 ? 1 : 0));
      // Bracing for the floor: the arms stiffen.
      if (this.state === 'fall' && conscious && !this.zombie && i >= I.uarmL && i <= I.farmR) s = Math.min(tone * p.partStrength(i), s * 1.6);
      if (this.mode === 'dazed' && this.state === 'stand' && i >= I.uarmL && i <= I.farmR) s *= 0.75;
      // An arm pressing on a wound is working, whatever the rest of the body is doing (lying there).
      if (rag.armBoost[i]! > 1.5 && conscious) s = Math.max(s, tone * p.partStrength(i) * 0.85);
      s = Math.max(s, this.twitch[i]!);
      rag.strength[i] = s;
      rag.loose[i] = Math.min(1, Math.max(0, p.joint[i]! - 0.25) / 0.6);
    }
    this.breathe(dt);
    this.handPoses(conscious);
    if ((this as { __handOverride?: object }).__handOverride) for (const h of this.body.hands ?? []) Object.assign(h, (this as { __handOverride?: object }).__handOverride);
    // Blood loss shows in the skin: grey and waxy, the lips going blue; death finishes it.
    if (!this.zombie) {
      const pale = Math.min(1, p.shock * 0.95 + (alive ? 0 : 0.3 + Math.min(0.4, Math.max(0, this.deathT) / 60)));
      const blue = Math.min(1, Math.max(0, (0.9 - p.spo2) / 0.4) + (p.arrest ? 0.35 : 0) + (alive ? 0 : 0.3));
      this.body.setPallor(pale, blue);
    }
    if (this.frozen) rag.balance = 0;
  }

  /**
   * On the floor and hurting: nobody lies still. They roll onto a side and curl round the wound, draw a knee
   * up, arch, roll back — faster and harder the worse the pain, slower and smaller as they fade. If they
   * can't stand but want away, they get onto their front and drag themselves in bursts, resting between.
   */
  private agony(dt: number, can: boolean): void {
    const p = this.phys,
      E = this.emo,
      rag = this.rag;
    const C = p.consciousness;
    if (this.zombie) return;
    const awake = p.alive ? Math.max(0, Math.min(1, (C - 0.45) / 0.3)) : 0;
    // Given up: curled on their side, hardly moving.
    const despair = E.despair && E.fear < 0.5;
    const a = Math.max(despair ? 0.3 : 0, Math.min(1, p.pain * 1.3 + 0.3 * E.fear + (p.wind > 0.5 ? 0.25 : 0)) * (despair ? 0.45 : 1)) * awake;
    const busy = this.deckT > 0 || this.grenade !== null || p.paralysis >= 3 || this.frozen;
    const front = _v.set(0, 0, 1).applyQuaternion(rag.rot(I.chest, _q));
    const left = _v2.set(1, 0, 0).applyQuaternion(_q);
    const prone = front.y < -0.45,
      supine = front.y > 0.45;
    // Wanting away from whoever did this, but unable to stand: crawl (arms willing).
    const wantCrawl = !can && !despair && awake > 0.6 && (this.fear > 0 || this.lastHurt > this.time - 30) && !E.dazed && p.pain < 0.9 && (this.armOk(1) || this.armOk(-1));
    this.crawlT -= dt;
    if (wantCrawl && prone && !busy) {
      if (!this.crawlOn && this.crawlT <= 0) {
        this.crawlOn = true;
        // A burst of effort: shorter the weaker they are.
        this.crawlT = (2.5 + Math.random() * 3.5) * (1 - 0.6 * p.shock) * (1 - 0.5 * p.pain);
      } else if (this.crawlOn && this.crawlT <= 0) {
        this.crawlOn = false;
        this.crawlT = 1.5 + Math.random() * 2.5 + 4 * p.shock;
      }
    } else this.crawlOn = false;
    if (a < 0.18 || busy || this.crawlOn) {
      if (this.seq?.kind === 'writhe') this.seq = null;
      this.writheW += (0 - this.writheW) * Math.min(1, dt * 3);
      return;
    }
    this.writheW += (1 - this.writheW) * Math.min(1, dt * 2.5);
    let S = this.seq;
    // Dragged or knocked away from where they were lying: start again from where they are now.
    if (S && S.kind === 'writhe' && rag.pos(I.pelvis, _v3).distanceTo(this.pb.p[I.pelvis]!) > 0.4) S = this.seq = null;
    if (S && S.kind === 'writhe' && !S.done) return;
    // What next, from how they're lying now.
    const sideDown = left.y < 0 ? 'L' : 'R';
    const opts: string[] = [];
    if (despair) opts.push(prone || supine ? 'fetal' + (Math.random() < 0.5 ? 'L' : 'R') : 'fetal' + sideDown);
    else if (wantCrawl) opts.push(prone ? 'prone' : supine ? 'fetal' + (Math.random() < 0.5 ? 'L' : 'R') : 'prone');
    else if (prone) opts.push('fetalL', 'fetalR');
    else if (supine) opts.push('fetalL', 'fetalR', 'supKneeL', 'supKneeR', 'arch', 'arch');
    else opts.push('fetal' + sideDown, 'supKneeL', 'supKneeR', a > 0.6 ? 'arch' : 'fetal' + sideDown);
    let to = opts[(Math.random() * opts.length) | 0]!;
    if (to === this.writheLast && opts.length > 1) to = opts[(opts.indexOf(to) + 1) % opts.length]!;
    // Curling up is where they end up when it's bad and they're tiring: favour it as they weaken.
    if (!wantCrawl && !despair && !prone && Math.random() < 0.35 + 0.4 * p.shock) to = supine && this.writheLast.startsWith('fetal') ? this.writheLast : 'fetal' + (supine ? (Math.random() < 0.5 ? 'L' : 'R') : sideDown);
    const same = to === this.writheLast;
    this.writheLast = to;
    const slow = (1 + 1.4 * p.shock + 1.2 * (1 - awake)) * this.vary.pace;
    const st: Stage = { to, dur: (same ? 0.5 : 1.5 - 0.85 * a + Math.random() * 0.35) * slow, hold: (0.25 + Math.random() * (2.6 - 1.9 * a)) * slow * (despair ? 2.5 : 1) };
    if (S && S.kind === 'writhe') {
      S.stages.push(st);
      S.done = false;
      if (S.stages.length > 6) {
        // (Keep the list short: only the stage before the current one is ever read.)
        const cut = S.stages.length - 3;
        S.stages.splice(0, cut);
        S.k -= cut;
      }
    } else {
      const h = rag.pos(I.chest, _v3).sub(rag.pos(I.pelvis, _v4));
      this.startSeq('writhe', [st], Math.atan2(h.x, h.z));
    }
  }

  private crawl(dt: number, can: boolean, awake: boolean, toX: number, toZ: number, dist: number): void {
    const rag = this.rag;
    const want = this.zombie ? true : this.crawlOn;
    if (this.state !== 'down' || can || !awake || !want || !this.phys.alive || dist < 0.05) {
      if (this.state === 'down') this.gait = 'idle';
      return;
    }
    const chestH = rag.pos(I.chest, _v).y - rag.ground;
    if (chestH > 0.5) return;
    if (this.zombie && dist < 1.0) {
      this.attackT += dt;
      if (this.attackT > 1.3) {
        this.attackT = 0;
        this.events.attack?.(this);
      }
      return;
    }
    this.gait = 'crawl';
    const k = this.zombie ? 1 : -1;
    const dx = (toX / dist) * k,
      dz = (toZ / dist) * k;
    this.crawlPhase += dt * (this.zombie ? 2.6 : 2.1);
    // Pull with the arms: surges of speed on each pull, sliding to a stop in between.
    const pull = Math.max(0, Math.sin(this.crawlPhase));
    const vT = (this.zombie ? 0.55 : 0.38) * (0.25 + 1.5 * pull) * Math.min(1, this.phys.consciousness * 1.2);
    // (The arms' pull stands in for real hand-ground friction: strong enough to drag the whole body.)
    for (const i of [I.chest, I.abdomen, I.pelvis, I.uarmL, I.uarmR]) {
      if (rag.severedFromRoot(i)) continue;
      const b = rag.bodies[i]!;
      const v = b.linvel();
      const m = rag.mass[i]!;
      const along = v.x * dx + v.z * dz;
      const J = Math.max(0, vT - along) * m * 0.55 + m * 6.5 * dt * Math.min(1, pull * 2 + 0.3);
      b.applyImpulse({ x: dx * J, y: m * 2 * dt, z: dz * J }, true);
    }
    // Arms reach ahead and pull back, alternating.
    for (const sd of [1, -1] as const) {
      if (!this.armOk(sd)) continue;
      const S = rag.pos(sd === 1 ? I.uarmL : I.uarmR, _v3);
      const ph = Math.sin(this.crawlPhase + (sd === 1 ? 0 : Math.PI));
      const T = _v.set(S.x + dx * (ph > 0 ? 0.48 : 0.08) - dz * sd * 0.12, rag.ground + 0.05, S.z + dz * (ph > 0 ? 0.48 : 0.08) + dx * sd * 0.12);
      this.reach(sd, T.clone(), 0.85, 0.3);
      this.handTag[sd === 1 ? 0 : 1] = ph > 0 ? 'claw' : 'flat';
    }
  }

  /** Turn measured jolts into blunt injuries (call once per frame). */
  impacts(): void {
    const rag = this.rag;
    let worst = 0,
      wp = -1;
    for (let i = 0; i < PARTS.length; i++) {
      const dv = rag.jolt[i]!;
      rag.jolt[i] = 0;
      // Feet planting while he stands kick the contact solver a little — that's walking, not an injury.
      if (this.state === 'stand' && PARTS[i]!.id.startsWith('foot') && dv < 9) continue;
      if (dv > 3) {
        const brokenBefore = this.countBroken();
        this.phys.impact(i, dv);
        const broke = this.countBroken() > brokenBefore;
        if (broke) this.events.crack?.(this);
        // Skin: bruises from hard knocks; split scalp and open fractures from violent ones.
        const id = PARTS[i]!.id;
        const open = (id === 'head' && dv > 8.5) || (broke && dv > 12 && Math.random() < 0.6);
        if (open || dv > 6.5) this.bluntWound(i, open ? 'cut' : 'bruise', dv);
        if (dv > 5) this.lastHurt = this.time;
        if (dv > worst) {
          worst = dv;
          wp = i;
        }
      }
    }
    if (wp >= 0) {
      this.events.thud?.(this, wp, worst);
      if (worst > 6.5 && this.alive) this.onHit(wp, worst * 120, true);
    }
  }

  /** A wound on the side of the part that hit (the lowest point, for a fall). */
  private bluntWound(part: number, kind: 'cut' | 'bruise', dv: number): void {
    if (this.phys.wounds.filter((w) => w.part === part && w.kind === kind).length >= (kind === 'cut' ? 2 : 3)) return;
    const fit = this.rag.plan.fits[part]!;
    const c = fit.box ? fit.box.center.clone() : fit.capsule!.a.clone().lerp(fit.capsule!.b, Math.random());
    const down = this.rag.dirToLocal(part, _v.set((Math.random() - 0.5) * 0.6, -1, (Math.random() - 0.5) * 0.6).normalize());
    const r = fit.box ? Math.min(fit.box.half.x, fit.box.half.z) : fit.capsule!.r;
    const local = c.addScaledVector(down, r);
    const head = PARTS[part]!.id === 'head';
    const w: Wound = {
      part,
      local,
      normal: down.clone(),
      kind,
      size: kind === 'cut' ? 0.03 + Math.min(0.05, (dv - 8) * 0.006) : 0.05 + Math.min(0.06, (dv - 6) * 0.01),
      bleed: kind === 'cut' ? (head ? 0.35 : 0.25) + Math.min(0.4, (dv - 8) * 0.04) : 0,
      arterial: false,
      clot: 0,
      soaked: 0,
    };
    this.phys.addWound(w);
    if (kind === 'cut') this.phys.note(head ? 'Scalp laceration' : `Open fracture (${PARTS[part]!.name.toLowerCase()})`, 2);
    this.events.wound?.(this, w);
  }

  private countBroken(): number {
    let n = 0;
    for (const list of this.phys.st) for (const s of list) if (s.broken) n++;
    return n;
  }
}
