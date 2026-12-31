/**
 * Physiology of a test subject: blood volume, bleeding (external through wounds, internal into body
 * cavities), blood pressure and heart rate with compensation and collapse, breathing and oxygen,
 * brain perfusion → consciousness, hypoxic brain death, pain, concussion, and what each injury does
 * to the muscles (fractures, nerve and spinal-cord damage).
 */
import * as THREE from 'three';
import { PARTS, PART_INDEX, type BodyPlan, type PartId, type Structure } from './anatomy';

export interface Wound {
  part: number;
  /** Body-frame position on the surface and outward normal. */
  local: THREE.Vector3;
  normal: THREE.Vector3;
  kind: 'entry' | 'exit' | 'stab' | 'cut' | 'stump' | 'bruise' | 'orifice';
  /** Visible size (m). */
  size: number;
  /** External bleed at normal blood pressure, L/min. */
  bleed: number;
  arterial: boolean;
  clot: number;
  /** Blood that has soaked the clothes around it (L) — grows the stain. */
  soaked: number;
  /** Flesh blown out: radius (m) and depth of the open crater, if any. */
  crater?: number;
  depth?: number;
  /** Current external flow (L/min), for the visuals. */
  rate?: number;
  /** Distance the shot was fired from (m): powder tattooing and soot up close. */
  range?: number;
  /** Which opening an 'orifice' wound bleeds from. */
  hole?: 'nose' | 'mouth' | 'earL' | 'earR' | 'eyeL' | 'eyeR';
  /** Drawn by the skinned body itself (no decal). */
  onSkin?: boolean;
  /** A hand pressed on it (0…1): direct pressure slows the bleeding. */
  pressure?: number;
  /** How far the wound faces the floor (0 up … 1 straight down) — set by the subject; blood inside runs out of low holes. */
  down?: number;
  /** Visual handle (set by the gore renderer). */
  view?: unknown;
}

export interface LogEntry {
  t: number;
  text: string;
  sev: 0 | 1 | 2 | 3;
}

interface SState {
  dmg: number;
  broken: boolean;
}

export const BLOOD0 = 5.0;
const LIMB_PARTS: Record<string, number[]> = {};
PARTS.forEach((p, i) => {
  if (p.parent) (LIMB_PARTS[p.parent] ??= []).push(i);
});

export class Physiology {
  readonly plan: BodyPlan;
  readonly st: SState[][];
  wounds: Wound[] = [];
  log: LogEntry[] = [];
  /** Per-part accumulated damage (0..1+) for the body chart. */
  partDmg = new Float32Array(PARTS.length);
  severed = new Uint8Array(PARTS.length);
  /** Joint wreckage (0..1+) of the joint each part hangs from: hip, knee, ankle, shoulder, elbow. */
  joint = new Float32Array(PARTS.length);
  /** Hand lost on a forearm part: 0 intact, 1 fingers gone, 2 hand gone. */
  handLoss = new Float32Array(PARTS.length);
  /** Torn / missing muscle per part (0..1) from wound channels and craters. */
  muscle = new Float32Array(PARTS.length);
  /** Blood loose inside each part (L): a chest or belly filling up. It runs out of any hole that's low enough. */
  cavity = new Float32Array(PARTS.length);
  /** Heart destroyed: seconds until it stops (it keeps pumping blood out until then). */
  heartFailT = -1;
  /** Seconds since the heart stopped. */
  arrestT = 0;

  blood = BLOOD0;
  /** Blood volume at full health (L). */
  bloodFull = BLOOD0;
  map = 90;
  hr = 72;
  spo2 = 0.98;
  breathing = true;
  arrest = false;
  consciousness = 1;
  pain = 0;
  painTarget = 0;
  /** Fight-or-flight (0…1, from the emotions): dulls felt pain, races the heart. */
  adrenaline = 0;
  concussion = 0;
  brainDmg = 0;
  hypoxia = 0;
  alive = true;
  causeOfDeath = '';
  /** Loss rates this tick (L/min) for the monitor. */
  extRate = 0;
  intRate = 0;
  /** Paralysis from cord damage: 0 none, 1 legs, 2 trunk + legs, 3 everything below the neck. */
  paralysis = 0;
  time = 0;
  beat = 0;
  /** Seconds since the last heart beat started (for spurting wounds and the monitor). */
  beatT = 0;
  onBeat: (() => void) | null = null;
  onDeath: (() => void) | null = null;
  shock = 0;

  constructor(plan: BodyPlan) {
    this.plan = plan;
    this.st = plan.structures.map((list) => list.map(() => ({ dmg: 0, broken: false })));
  }

  state(s: Structure): SState {
    return this.st[s.part]![this.plan.structures[s.part]!.indexOf(s)]!;
  }

  private find(id: string): Structure | undefined {
    for (const list of this.plan.structures) for (const s of list) if (s.id === id) return s;
    return undefined;
  }
  dmgOf(id: string): number {
    const s = this.find(id);
    return s ? this.state(s).dmg : 0;
  }
  brokenOf(id: string): boolean {
    const s = this.find(id);
    return s ? this.state(s).broken : false;
  }

  note(text: string, sev: 0 | 1 | 2 | 3): void {
    this.log.unshift({ t: this.time, text, sev });
    if (this.log.length > 40) this.log.length = 40;
  }

  /**
   * Damage one internal structure. `amount` 0..1 is how much of it the wound channel took out;
   * `energy` (J) is what the projectile / blow still carried there.
   */
  hit(s: Structure, amount: number, energy: number, blunt = false): void {
    const ss = this.state(s);
    const part = PARTS[s.part]!.name.toLowerCase();
    const before = ss.dmg;
    if (s.kind === 'bone') {
      if (!ss.broken && energy >= (s.breakJ ?? 100) * (s.shell ? 1 : 0.6 + 0.4 * (1 - amount))) {
        ss.broken = true;
        ss.dmg = 1;
        this.painTarget += s.id === 'ribs' ? 0.2 : 0.35;
        this.note(`${s.name} fractured${blunt ? '' : ''} (${part})`, s.id.includes('spine') || s.id === 'skull' ? 3 : 2);
        if (s.id === 'skull') this.concussion = Math.min(1, this.concussion + 0.6);
      } else ss.dmg = Math.min(1, ss.dmg + amount * 0.3);
      return;
    }
    ss.dmg = Math.min(1, ss.dmg + amount);
    if (s.kind === 'brain') {
      const w = s.id === 'brainstem' ? 3 : s.id === 'cerebellum' ? 1.2 : 1;
      this.brainDmg = Math.min(1, this.brainDmg + amount * w);
      if (before < 0.05) this.note(s.id === 'brainstem' ? 'Brainstem destroyed' : `${s.name}: penetrating injury`, 3);
      if (s.id === 'brainstem' && ss.dmg > 0.25) this.die('Brainstem destroyed');
      else if (this.brainDmg > 0.7) this.die('Catastrophic brain injury');
      return;
    }
    if (s.kind === 'nerve') {
      if (ss.dmg > 0.45 && before <= 0.45) {
        const lvl = s.id === 'ccord' ? 3 : s.id === 'tcord' ? 2 : s.id === 'lcord' ? 1 : 0;
        if (lvl) {
          this.paralysis = Math.max(this.paralysis, lvl);
          this.note(`${s.name} severed — ${lvl === 3 ? 'paralysed from the neck down, cannot breathe' : 'paralysed from the waist down'}`, 3);
        } else this.note(`${s.name} cut (${part})`, 2);
      }
      return;
    }
    if (before < 0.08 && ss.dmg >= 0.08) {
      if (s.kind === 'vessel') this.note(`${s.name} ${ss.dmg > 0.6 ? 'severed' : 'torn'}`, s.bleed! > 1.5 ? 3 : 2);
      else this.note(`${s.name} ${blunt ? 'ruptured' : ss.dmg > 0.5 ? 'destroyed' : 'perforated'}`, s.id === 'heart' ? 3 : 2);
    }
    if (s.id === 'heart' && ss.dmg > 0.6 && this.heartFailT < 0 && !this.arrest) {
      // A shredded heart still beats a few more times, pumping blood straight out of the chest.
      this.heartFailT = 4.5 + 5 * (1 - Math.min(1, ss.dmg));
      this.painTarget += 0.5;
    }
    if (s.id === 'eyeL' || s.id === 'eyeR') this.painTarget += 0.2;
    this.painTarget += amount * (s.kind === 'organ' ? 0.25 : 0.1);
  }

  /** Called for every new wound (the body cuts it into the skin). */
  onWound: ((w: Wound) => void) | null = null;

  addWound(w: Wound): void {
    this.wounds.push(w);
    this.onWound?.(w);
    if (this.wounds.length > 60) this.wounds.shift();
    if (w.kind === 'orifice') return;
    this.partDmg[w.part] = (this.partDmg[w.part] ?? 0) + (w.kind === 'bruise' ? 0.05 : 0.25);
    this.painTarget += w.kind === 'bruise' ? 0.04 : w.kind === 'stump' ? 0.6 : 0.18;
  }

  /** Damage the joint a part hangs from (0..1 per hit: 0.3 damaged, 0.7 shattered). */
  hitJoint(part: number, amount: number): void {
    if (amount <= 0.02) return;
    const before = this.joint[part]!;
    const after = (this.joint[part] = Math.min(1.5, before + amount));
    const id = PARTS[part]!.id;
    const side = PARTS[part]!.side === 1 ? 'Left' : 'Right';
    const name = { thigh: 'hip', shin: 'knee', foot: 'ankle', uarm: 'shoulder', farm: 'elbow' }[id.replace(/[LR]$/, '')] ?? 'joint';
    this.painTarget += Math.min(0.2, amount * 0.15);
    if (before < 0.7 && after >= 0.7) this.note(`${side} ${name} shattered`, 3);
    else if (before < 0.3 && after >= 0.3) this.note(`${side} ${name} damaged`, 2);
  }

  /** Blunt impact on a part: dv = sudden change of speed (m/s). */
  impact(part: number, dv: number): void {
    if (dv < 3) return;
    const id = PARTS[part]!.id;
    this.partDmg[part] = (this.partDmg[part] ?? 0) + Math.max(0, dv - 4) * 0.04;
    this.painTarget += Math.max(0, dv - 4) * 0.015;
    const J = 0.5 * 4 * dv * dv; // effective energy into a ~4 kg segment
    const list = this.plan.structures[part]!;
    if (id === 'head') {
      if (dv > 4.5) {
        const c = Math.min(1, (dv - 4.5) / 6);
        this.concussion = Math.min(1, this.concussion + c);
        if (c > 0.15 && this.concussion > 0.3) this.note(dv > 9 ? 'Severe head trauma' : 'Concussion', dv > 9 ? 3 : 1);
      }
      if (dv > 9) {
        for (const s of list) if (s.id === 'skull') this.hit(s, 1, J * 2, true);
        this.brainDmg = Math.min(1, this.brainDmg + (dv - 9) * 0.06);
        if (dv > 14) {
          const cs = list.find((s) => s.id === 'cspine');
          if (cs) this.hit(cs, 1, 999, true);
          const cc = list.find((s) => s.id === 'ccord');
          if (cc && dv > 16) this.hit(cc, 1, 999, true);
        }
        if (this.brainDmg > 0.7) this.die('Massive head trauma');
      }
      return;
    }
    // Bones break above a speed change that depends on the segment.
    const limit = id.startsWith('foot') ? 9 : id.startsWith('shin') ? 9.5 : id.startsWith('thigh') ? 11 : id === 'pelvis' ? 11 : id.startsWith('farm') ? 8 : id.startsWith('uarm') ? 9 : id === 'chest' ? 9 : 11;
    if (dv > limit) {
      for (const s of list) if (s.kind === 'bone' && !this.state(s).broken && Math.random() < 0.6 + (dv - limit) * 0.1) this.hit(s, 1, 9999, true);
    }
    // Organs rupture in hard trunk impacts.
    if ((id === 'abdomen' || id === 'chest' || id === 'pelvis') && dv > 10) {
      for (const s of list)
        if (s.kind === 'organ' && Math.random() < 0.35 + (dv - 10) * 0.08) this.hit(s, Math.min(1, (dv - 10) * 0.12 + 0.2), J, true);
        else if (s.kind === 'vessel' && dv > 15 && Math.random() < 0.2) this.hit(s, 0.5, J, true);
    }
    if (id === 'chest' && dv > 13) for (const s of list) if (s.id === 'tcord' && Math.random() < 0.3) this.hit(s, 1, J, true);
  }

  goArrest(why: string): void {
    if (this.arrest) return;
    this.arrest = true;
    this.note(`Cardiac arrest — ${why}`, 3);
  }

  die(why: string): void {
    if (!this.alive) return;
    this.alive = false;
    this.causeOfDeath = why;
    this.arrest = true;
    this.breathing = false;
    this.consciousness = 0;
    this.note(`DEAD — ${why}`, 3);
    this.onDeath?.();
  }

  /** Is this part cut off from the trunk (itself or a part above it)? */
  detached(part: number): boolean {
    let k: number | null = part;
    while (k !== null && k >= 0) {
      if (this.severed[k]) return true;
      const par: PartId | null = PARTS[k]!.parent;
      k = par ? PART_INDEX.get(par)! : null;
    }
    return false;
  }

  /** Fully patch someone up (sandbox "heal" tool). */
  heal(): void {
    for (const list of this.st) for (const s of list) (s.dmg = 0), (s.broken = false);
    this.wounds = [];
    this.partDmg.fill(0);
    this.cavity.fill(0);
    this.muscle.fill(0);
    this.joint.fill(0);
    this.heartFailT = -1;
    this.blood = this.bloodFull;
    this.arrest = false;
    this.breathing = true;
    this.consciousness = 1;
    this.pain = this.painTarget = 0;
    this.concussion = this.brainDmg = this.hypoxia = 0;
    this.paralysis = 0;
    this.alive = true;
    this.causeOfDeath = '';
    this.spo2 = 0.98;
    this.note('Healed', 0);
  }

  /** Stop the bleeding without fixing anything else (tourniquets / packing). */
  stopBleeding(): void {
    for (const w of this.wounds) (w.bleed = 0), (w.clot = 1);
    for (const list of this.plan.structures) for (const s of list) if (s.kind === 'vessel' || s.kind === 'organ') this.state(s).dmg = Math.min(this.state(s).dmg, 0.05);
  }

  // ───────────────────────────── per-tick ─────────────────────────────

  step(dt: number): void {
    this.time += dt;
    const vr = this.blood / BLOOD0;
    // Bleeding.
    // After the heart stops, open wounds still drain by gravity for a while (heavily from the head and big vessels).
    if (this.arrest) this.arrestT += dt;
    else this.arrestT = 0;
    const pressure = this.arrest ? 0.06 + 0.3 * Math.exp(-this.arrestT / 45) : Math.max(0.1, this.map / 90);
    let ext = 0;
    for (const w of this.wounds) {
      if (w.bleed <= 0) continue;
      if (this.detached(w.part)) {
        // A severed piece drains what it holds, then stops; it isn't this body's blood any more.
        w.bleed *= Math.exp(-dt / 6);
        w.rate = w.bleed * 0.5;
        continue;
      }
      if (!w.arterial && w.bleed < 0.2) w.clot = Math.min(1, w.clot + dt / (70 + w.bleed * 400));
      // Direct pressure: a hand on a venous wound nearly stops it; on an artery it only slows it.
      const press = 1 - (w.pressure ?? 0) * (w.arterial ? 0.45 : 0.7);
      const r = w.bleed * (1 - w.clot) * pressure * press;
      w.rate = r;
      ext += r;
      w.soaked += (r / 60) * dt;
    }
    let int = 0;
    this.plan.structures.forEach((list, pi) =>
      list.forEach((s, k) => {
        const d = this.st[pi]![k]!.dmg;
        if (!d || !s.bleed || s.external) return;
        // A holed heart bleeds at the rate it pumps, not at the (collapsing) arterial pressure.
        // After it stops, the opened chest still drains by gravity.
        const pr = s.id === 'heart' || s.id === 'aorta' ? (this.arrest ? 0.18 : Math.max(pressure, 0.85)) : pressure;
        const q = s.bleed * Math.min(1, d * 1.4) * pr;
        int += q;
        if (this.blood > 0) this.cavity[pi] = this.cavity[pi]! + (q / 60) * dt;
      }),
    );
    if (this.severed[PART_HEAD]) int += 3 * pressure;
    // What has pooled inside drains through the holes: fast from a big one underneath, a trickle from a small one on top.
    for (const w of this.wounds) {
      const cv = this.cavity[w.part]!;
      if (cv < 0.01 || w.kind === 'bruise' || w.kind === 'orifice' || this.detached(w.part)) continue;
      const hole = Math.min(1, (w.size + (w.crater ?? 0) * 2.5) / 0.045);
      const q = 3.6 * hole * Math.min(1, cv / 0.45) * (0.12 + 0.88 * (w.down ?? 0.3)) * (1 - 0.6 * (w.pressure ?? 0));
      const d = Math.min(cv, (q / 60) * dt);
      this.cavity[w.part] = cv - d;
      w.rate = (w.rate ?? 0) + (dt > 0 ? (d * 60) / dt : 0);
      w.soaked += d;
    }
    this.extRate = ext;
    this.intRate = int;
    this.blood = Math.max(0, this.blood - ((ext + int) / 60) * dt);

    // Heart.
    if (this.heartFailT >= 0 && !this.arrest) {
      this.heartFailT -= dt;
      if (this.heartFailT <= 0) this.goArrest('Heart destroyed');
    }
    const heart = 1 - this.dmgOf('heart');
    const hypoVol = Math.max(0, 0.88 - vr) / 0.43;
    const failing = this.heartFailT >= 0 && !this.arrest;
    if (!this.arrest && (vr < 0.42 || (heart < 0.3 && !failing) || this.hypoxia > 0.75 || (this.spo2 < 0.45 && Math.random() < dt * 0.05))) this.goArrest(vr < 0.42 ? 'blood loss' : heart < 0.3 ? 'heart damage' : 'lack of oxygen');
    const targetMap = this.arrest ? 0 : 90 * (failing ? 0.62 : Math.pow(heart, 0.7)) * Math.max(0, 1.05 - Math.pow(hypoVol, 1.5)) * (1 + this.shock * 0.1);
    this.map += (targetMap - this.map) * Math.min(1, dt * (this.arrest ? 0.8 : 0.5));
    const targetHr = this.arrest ? 0 : Math.min(185, 72 + 110 * Math.min(1, Math.max(0, 1 - vr) / 0.4) + 30 * this.pain + 20 * this.shock + 35 * this.adrenaline - (this.map < 35 ? (35 - this.map) * 2.5 : 0));
    this.hr += (targetHr - this.hr) * Math.min(1, dt * 0.8);
    if (this.hr > 20) {
      this.beatT += dt;
      if (this.beatT >= 60 / this.hr) {
        this.beatT = 0;
        this.beat++;
        this.onBeat?.();
      }
    }

    // Breathing.
    const lungL = this.dmgOf('lungL'),
      lungR = this.dmgOf('lungR');
    this.breathing = this.alive && this.paralysis < 3 && this.dmgOf('brainstem') < 0.2 && this.dmgOf('trachea') < 0.8 && !this.arrest;
    // Collapsed lungs get worse (air / blood filling the chest).
    for (const id of ['lungL', 'lungR']) {
      const s = this.find(id);
      if (s) {
        const ss = this.state(s);
        if (ss.dmg > 0.15 && ss.dmg < 1) ss.dmg = Math.min(1, ss.dmg + dt * 0.004);
      }
    }
    const lungFn = 1 - lungL * 0.5 - lungR * 0.5;
    const spoTarget = this.breathing ? 0.98 * (0.5 + 0.5 * lungFn) - this.dmgOf('trachea') * 0.2 : 0.2;
    this.spo2 += (spoTarget - this.spo2) * Math.min(1, dt * (this.breathing ? 0.15 : 0.03));

    // Brain.
    const perf = this.arrest ? 0 : (this.map / 90) * (this.spo2 / 0.98);
    // Brain death: ~20 s with no circulation after a destroyed heart or massive blood loss, ~50 s otherwise.
    const tDie = this.arrest && (this.dmgOf('heart') > 0.6 || vr < 0.5) ? 20 : 50;
    if (perf < 0.45) this.hypoxia += (dt * (0.45 - perf)) / 0.45 / tDie;
    else this.hypoxia = Math.max(0, this.hypoxia - dt / 900);
    if (this.alive && this.hypoxia >= 1) this.die(this.arrest ? (this.dmgOf('heart') > 0.6 ? 'Heart destroyed — bled out into the chest' : vr < 0.5 ? 'Bled out' : 'Cardiac arrest') : 'Brain starved of oxygen');
    this.concussion = Math.max(0, this.concussion - dt * 0.004);

    // Pain and shock.
    this.painTarget = Math.max(0, this.painTarget - dt * 0.002);
    // Pain saturates: a smashed forearm hurts like hell but doesn't by itself put you on the floor —
    // it takes a lot of injuries (or one terrible one) to get to collapse.
    // Adrenaline masks some of it (people often don't feel a wound until the danger's past).
    const pt = this.painTarget * (1 - 0.35 * this.adrenaline);
    const felt = pt < 0.6 ? pt : 0.6 + 0.4 * (1 - Math.exp(-(pt - 0.6) * 1.5));
    this.pain += (felt - this.pain) * Math.min(1, dt * 0.8);
    this.shock = Math.max(0, Math.min(1, (1 - vr) * 2.2 - 0.2));

    // Consciousness.
    let cT = 0;
    if (this.alive) {
      cT = Math.min(1, Math.max(0, (perf - 0.3) / 0.35));
      cT *= Math.max(0, 1 - this.brainDmg * 1.6);
      cT *= 1 - this.concussion * 0.9;
      if (this.pain > 0.92 && Math.random() < dt * 0.03) this.consciousness *= 0.3; // passes out from pain
    }
    const rate = cT < this.consciousness ? 0.7 : 0.05;
    this.consciousness += (cT - this.consciousness) * Math.min(1, dt * rate);
    if (!this.alive) this.consciousness = 0;
  }

  // ───────────────────────────── derived ─────────────────────────────

  /** Air hunger (0…1): holed or collapsing lungs, blood in the airway, not enough oxygen getting round. */
  get wind(): number {
    if (!this.alive) return 0;
    return Math.min(1, (this.dmgOf('lungL') + this.dmgOf('lungR')) * 0.75 + this.dmgOf('trachea') * 0.8 + Math.max(0, 0.95 - this.spo2) * 3 + (this.brokenOf('ribs') ? 0.15 : 0) + (this.brokenOf('sternum') ? 0.1 : 0));
  }

  /** Muscle strength available to a part (0..1), before consciousness. */
  partStrength(i: number): number {
    if (!this.alive || this.severed[i]) return 0;
    let k = 1 - 0.65 * Math.min(1, this.muscle[i]!);
    const id = PARTS[i]!.id;
    const leg = id.startsWith('thigh') || id.startsWith('shin') || id.startsWith('foot');
    if (this.paralysis >= 3 && id !== 'head') return 0;
    if (this.paralysis >= 2 && (leg || id === 'pelvis' || id === 'abdomen')) return 0;
    if (this.paralysis >= 1 && leg) return 0;
    // A broken bone in this part or any part above it in the limb.
    let p: number | null = i;
    while (p !== null) {
      const pd: (typeof PARTS)[number] = PARTS[p]!;
      if (pd.side === 0 && p !== i) break;
      for (const [k2, s] of this.plan.structures[p]!.entries()) {
        if (s.kind === 'bone' && this.st[p]![k2]!.broken && !s.shell && !s.id.includes('spine') && s.id !== 'jaw' && s.id !== 'sternum' && !s.id.startsWith('clav')) k *= p === i ? 0.12 : 0.4;
        if (s.kind === 'nerve' && !s.id.includes('cord') && this.st[p]![k2]!.dmg > 0.45) k *= 0.2;
      }
      // A wrecked joint: what hangs from it goes limp (and the next one down is weakened).
      const j = Math.min(1, this.joint[p]! / 0.8);
      if (j > 0) k *= p === i ? 1 - 0.92 * j : 1 - 0.45 * j;
      const par: string | null = pd.parent;
      p = par ? PARTS.findIndex((x) => x.id === par) : null;
    }
    return k;
  }

  /** Can this leg (side 1 left / −1 right) hold weight? */
  legOk(side: 1 | -1): boolean {
    return this.legState(side) < 2;
  }

  /**
   * How usable a leg is: 0 fine, 1 hurt (limps), 2 broken / nerve cut / shredded (hobbles, can't
   * really bear weight), 3 gone or paralysed (can't stand on it at all).
   */
  legState(side: 1 | -1): number {
    const ids = side === 1 ? ['thighL', 'shinL', 'footL'] : ['thighR', 'shinR', 'footR'];
    const idx = ids.map((id) => PART_INDEX.get(id as PartId)!);
    if (!this.alive || this.paralysis > 0 || idx.some((i) => this.detached(i))) return 3;
    // Hip or knee shattered: the leg can't take any weight at all.
    if (this.joint[idx[0]!]! >= 0.7 || this.joint[idx[1]!]! >= 0.7) return 3;
    const str = Math.min(...idx.map((i) => this.partStrength(i)));
    if (str < 0.5 || this.brokenOf('pelvisBone') || idx.some((i) => this.joint[i]! >= 0.3)) return 2;
    if (str < 0.97 || this.wounds.some((w) => idx.includes(w.part) && w.kind !== 'bruise')) return 1;
    return 0;
  }

  /** Can get up / stay up: conscious, spine intact, and at least one good leg to stand on. */
  get canStand(): boolean {
    if (!this.alive || this.consciousness < 0.55 || this.pain > 0.97 || this.paralysis) return false;
    const l = this.legState(1),
      r = this.legState(-1);
    // One good leg is enough to hop on — unless the other is gone (shock, balance).
    return Math.min(l, r) < 2 && !this.legGone(1) && !this.legGone(-1);
  }

  /** Is a leg missing (or paralysed)? */
  legGone(side: 1 | -1): boolean {
    if (this.paralysis > 0) return true;
    const ids = side === 1 ? ['thighL', 'shinL', 'footL'] : ['thighR', 'shinR', 'footR'];
    return ids.some((id) => this.detached(PART_INDEX.get(id as PartId)!));
  }

  get status(): string {
    if (!this.alive) return 'DEAD';
    if (this.arrest) return 'CARDIAC ARREST';
    if (this.consciousness < 0.25) return 'UNCONSCIOUS';
    if (this.consciousness < 0.6) return 'SEMI-CONSCIOUS';
    if (this.shock > 0.5) return 'IN SHOCK';
    if (this.pain > 0.6) return 'IN AGONY';
    if (this.blood < BLOOD0 - 0.05 || this.pain > 0.15) return 'INJURED';
    return 'HEALTHY';
  }

  get bpText(): string {
    if (this.map < 5) return '—';
    const sys = Math.round(this.map * 1.33);
    const dia = Math.round(this.map * 0.83);
    return `${sys}/${dia}`;
  }
}

const PART_HEAD = PARTS.findIndex((p) => p.id === 'head');
export { LIMB_PARTS };
