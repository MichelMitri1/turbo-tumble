/**
 * Feelings. An appraisal-style emotion layer (after the OCC model as used by GAMYGDALA): what happens
 * to a person is judged against what they care about — staying alive, staying whole, the people around
 * them — and produces emotions that build up, compete and fade. Personality scales how strongly each
 * one fires and how fast it wears off.
 *
 *   fear      threats to life: being shot at, guns pointed, blasts, seeing others hurt, panic around them
 *   anger     being hurt by someone you're not (yet) terrified of; outrage at someone else being hurt
 *   distress  pain, helplessness, blood loss, being maimed — turns into despair when it wins
 *   shock     sudden catastrophic trauma (a limb gone) and hypovolaemia: dazed, numb, slow
 *   relief    the threat going away after a fright
 */
import { springScalar } from './spring';

export interface Personality {
  /** 0 timid … 1 brave: how much fear each threat causes. */
  bravery: number;
  /** 0 meek … 1 hot-headed: how readily pain and outrage turn to anger. */
  temper: number;
  /** 0 fragile … 1 tough: resistance to despair, shock and panic. */
  resilience: number;
  /** 0 callous … 1 caring: how much seeing others hurt affects them. */
  empathy: number;
}

export type Feeling = 'calm' | 'uneasy' | 'afraid' | 'panic' | 'angry' | 'despair' | 'shock' | 'relief';

export interface BodyState {
  alive: boolean;
  conscious: number;
  pain: number;
  /** Fraction of blood lost (0…1). */
  bloodLoss: number;
  /** Physiological (hypovolaemic) shock 0…1. */
  physShock: number;
  /** Can't stand / can't get away. */
  helpless: boolean;
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Exponential decay towards `floor` with a half-life. */
const decay = (x: number, floor: number, hl: number, dt: number): number => (x <= floor ? x : floor + (x - floor) * Math.pow(0.5, dt / hl));

/** A small deterministic RNG so the same person always has the same temperament. */
function rng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

export class Emotions {
  fear = 0;
  anger = 0;
  distress = 0;
  shock = 0;
  relief = 0;
  readonly pers: Personality;
  /** Seconds since the last threat (for relief). */
  private calmT = 99;
  private peakFear = 0;
  /** Smoothed display values for the face (spring-damped). */
  readonly face = { fear: 0, anger: 0, distress: 0, shock: 0, fv: 0, av: 0, dv: 0, sv: 0 };

  constructor(seed: number, pers?: Partial<Personality>) {
    const r = rng(seed);
    this.pers = {
      bravery: 0.15 + r() * 0.7,
      temper: r() < 0.3 ? 0.6 + r() * 0.4 : r() * 0.5,
      resilience: 0.2 + r() * 0.65,
      empathy: 0.3 + r() * 0.7,
      ...pers,
    };
  }

  /** Took a hit. `sev` ~0.1 for a graze … 1 for a terrible wound. */
  hurt(sev: number): void {
    const P = this.pers;
    sev = clamp01(sev);
    this.fear = clamp01(this.fear + 0.18 * (1 - 0.6 * P.bravery) + sev * (0.85 - 0.5 * P.bravery));
    // Pain makes the hot-headed lash out — unless they're already terrified (the brave rarely are).
    this.anger = clamp01(this.anger + (0.2 + sev * 1.0) * P.temper * (1 - 0.7 * this.fear * (1 - P.bravery)) + 0.05 * P.temper);
    this.shock = clamp01(this.shock + Math.max(0, sev - 0.45) * (1.25 - P.resilience));
    this.distress = clamp01(this.distress + sev * 0.25);
    this.threatSeen();
  }

  /** Lost a limb / a hand / blown open: the moment that breaks people. */
  maim(level: number): void {
    const P = this.pers;
    this.shock = clamp01(this.shock + 0.55 * level * (1.3 - P.resilience));
    this.distress = clamp01(this.distress + 0.35 * level);
    this.anger *= 0.4;
    this.threatSeen();
  }

  /** Ongoing threat (a gun on them, a knife close by): fear climbs towards `k`. */
  threat(k: number, dt: number): void {
    if (k <= 0.01) return;
    // (A threat alone frightens but doesn't panic — that takes shots, blood, someone going down.)
    const want = k * (0.75 - 0.45 * this.pers.bravery);
    if (this.fear < want) this.fear = Math.min(want, this.fear + dt * 1.2);
    // Brave hot-heads facing a gun get angrier rather than scared.
    this.anger = clamp01(this.anger + dt * k * 0.1 * this.pers.temper * this.pers.bravery * (this.anger > 0.2 ? 1 : 0));
    this.threatSeen();
  }

  /** A sudden fright (gunshot, blast, a bullet past the ear). k 0…1. */
  startle(k: number): void {
    this.fear = clamp01(this.fear + k * (0.6 - 0.35 * this.pers.bravery));
    this.threatSeen();
  }

  /** Saw someone hurt or killed. `near` 0…1 (1 = right next to them). */
  witness(died: boolean, near: number): void {
    const P = this.pers;
    this.fear = clamp01(this.fear + (died ? 0.42 : 0.26) * (0.55 + 0.45 * P.empathy) * (0.4 + 0.6 * near) * (1.1 - 0.5 * P.bravery));
    this.distress = clamp01(this.distress + (died ? 0.22 : 0.08) * P.empathy);
    // Outrage: the caring hot-heads.
    this.anger = clamp01(this.anger + (died ? 0.3 : 0.15) * P.empathy * P.temper * near);
    this.threatSeen();
  }

  /** Others panicking nearby (screams, people running past). */
  contagion(level: number, dt: number): void {
    // (It spreads, but on its own it won't push anyone all the way into a panic.)
    if (this.fear < 0.8) this.fear = Math.min(0.8, this.fear + level * dt * 0.15 * (1.1 - 0.6 * this.pers.bravery));
  }

  /** Being beaten back while fighting (or landing a blow) bleeds off anger. */
  vent(k: number): void {
    this.anger = clamp01(this.anger - k);
  }

  private threatSeen(): void {
    this.calmT = 0;
    this.relief = 0;
    this.peakFear = Math.max(this.peakFear, this.fear);
  }

  step(dt: number, b: BodyState): void {
    const P = this.pers;
    if (!b.alive) {
      this.fear = this.anger = this.distress = this.relief = 0;
      this.shock = decay(this.shock, 0, 2, dt);
      this.smooth(dt);
      return;
    }
    this.calmT += dt;
    const hurt = clamp01(b.pain * 0.7 + b.bloodLoss);
    // Fear wears off — slowly while you're hurt (every throb reminds you).
    this.fear = decay(this.fear, 0, 5 + 10 * hurt + 4 * (1 - P.bravery), dt);
    // Anger burns longer once they're actually going at you.
    this.anger = decay(this.anger, 0, this.fighting ? 16 : 9 - 4 * hurt, dt);
    // Despair follows how bad things are: pain, helplessness, blood loss — the tough hold out longer.
    const dT = clamp01(b.pain * 0.65 + (b.helpless ? 0.35 : 0) + b.bloodLoss * 0.9 + this.shock * 0.15 - P.resilience * 0.3);
    this.distress += (dT - this.distress) * Math.min(1, dt * (dT > this.distress ? 0.35 : 0.06));
    // Shock: the sudden kind fades over half a minute; blood-loss shock stays as long as the blood is gone.
    this.shock = Math.max(decay(this.shock, 0, 28 * (1.3 - P.resilience), dt), b.physShock * 0.9);
    // The threat's gone after a real fright: relief (once).
    if (this.peakFear > 0.45 && this.calmT > 4 && this.fear < 0.25 && b.conscious > 0.6) {
      this.relief = 1;
      this.peakFear = 0;
      this.fear *= 0.5;
    }
    this.relief = decay(this.relief, 0, 3, dt);
    // Out cold: no feelings to show (they come back on waking).
    if (b.conscious < 0.4) {
      this.fear *= Math.pow(0.5, dt / 2);
      this.anger *= Math.pow(0.5, dt / 2);
    }
    this.smooth(dt);
  }

  private smooth(dt: number): void {
    const f = this.face;
    [f.fear, f.fv] = springScalar(f.fear, f.fv, this.fear, 0.12, dt);
    [f.anger, f.av] = springScalar(f.anger, f.av, this.anger, 0.15, dt);
    [f.distress, f.dv] = springScalar(f.distress, f.dv, this.distress, 0.3, dt);
    [f.shock, f.sv] = springScalar(f.shock, f.sv, this.shock, 0.3, dt);
  }

  /** Blind panic: terrified past the point of thinking (the fragile go sooner). */
  get panic(): boolean {
    return this.fear > 0.78 + 0.2 * this.pers.resilience && this.shock < 0.5;
  }
  /** Wants to fight back. */
  get fighting(): boolean {
    return this.anger > 0.5 && this.anger > this.fear * 1.15 && this.shock < 0.4 && this.distress < 0.7;
  }
  /** Given up. */
  get despair(): boolean {
    return this.distress > 0.68 && this.fear < 0.75 && this.shock < 0.6;
  }
  get dazed(): boolean {
    return this.shock > 0.55;
  }
  /** Adrenaline (fight or flight): dulls pain, races the heart. */
  get adrenaline(): number {
    return clamp01(Math.max(this.fear, this.anger) * 0.9 + this.shock * 0.2);
  }

  feeling(): Feeling {
    if (this.dazed) return 'shock';
    if (this.fighting) return 'angry';
    if (this.panic) return 'panic';
    if (this.despair) return 'despair';
    if (this.fear > 0.4) return 'afraid';
    if (this.relief > 0.3) return 'relief';
    if (this.fear > 0.12 || this.anger > 0.3 || this.distress > 0.35) return 'uneasy';
    return 'calm';
  }

  reset(): void {
    this.fear = this.anger = this.distress = this.shock = this.relief = 0;
    this.peakFear = 0;
    this.calmT = 99;
  }
}

export const FEELING_TEXT: Record<Feeling, string> = {
  calm: 'Calm',
  uneasy: 'Uneasy',
  afraid: 'Afraid',
  panic: 'Panicking',
  angry: 'Furious',
  despair: 'Despairing',
  shock: 'In shock — dazed',
  relief: 'Relieved',
};
