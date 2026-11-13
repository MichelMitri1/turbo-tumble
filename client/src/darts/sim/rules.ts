import { label, type Hit } from './board';

/**
 * Darts rules: X01 (301 / 501 / 701 — double out, optional double in, busts), Cricket (close 15–20
 * and the bull, score on what you've closed and they haven't) and Around the Clock (1–20 then the
 * bull, in order). Three darts a visit; legs and sets, the throw alternating each leg.
 */
export type Mode = 'x01' | 'cricket' | 'clock';
export const CRICKET = [20, 19, 18, 17, 16, 15, 25] as const;

export interface MatchConfig {
  mode: Mode;
  start: 301 | 501 | 701;
  doubleIn: boolean;
  /** First to this many legs (per set, when sets > 1). */
  legs: number;
  /** First to this many sets (1 = a legs match). */
  sets: number;
}

export interface Stats {
  darts: number;
  points: number;
  /** First nine darts of each leg (the pros' "first 9 average"). */
  first9Darts: number;
  first9Points: number;
  tons: number; // 100+
  ton40s: number; // 140+
  max: number; // 180s
  checkoutTries: number;
  checkouts: number;
  highFinish: number;
  bestLeg: number; // fewest darts
}

export interface PlayerState {
  name: string;
  /** X01: what's left. */
  score: number;
  /** X01 double-in: started scoring yet. */
  inPlay: boolean;
  /** Cricket marks per number, and points. */
  marks: Record<number, number>;
  points: number;
  /** Around the clock: the next number (21 = the bull, 22 = done). */
  next: number;
  legs: number;
  sets: number;
  legDarts: number;
  stats: Stats;
}

export interface DartRecord {
  x: number;
  y: number;
  hit: Hit;
  /** It hit a wire and bounced out (scores nothing). */
  bounced?: boolean;
}

export type MatchEvent =
  | { k: 'dart'; p: number; hit: Hit; scored: number; bounced: boolean }
  | { k: 'visit'; p: number; total: number; bust: boolean }
  | { k: 'leg'; p: number; checkout: number; darts: number }
  | { k: 'set'; p: number }
  | { k: 'match'; p: number };

const emptyStats = (): Stats => ({ darts: 0, points: 0, first9Darts: 0, first9Points: 0, tons: 0, ton40s: 0, max: 0, checkoutTries: 0, checkouts: 0, highFinish: 0, bestLeg: 0 });

/** Can this score be finished in one dart? (a double, or the bull) */
export const isFinishDouble = (h: Hit) => h.mult === 2 && h.score > 0;

export class Match {
  readonly players: PlayerState[];
  current = 0;
  /** The darts of the visit in progress. */
  visit: DartRecord[] = [];
  /** X01: the score at the start of the visit (a bust goes back to it). */
  visitStart = 0;
  legStarter = 0;
  setStarter = 0;
  winner = -1;
  events: MatchEvent[] = [];

  constructor(
    readonly cfg: MatchConfig,
    names: string[],
  ) {
    this.players = names.map((name) => ({ name, score: cfg.start, inPlay: !cfg.doubleIn, marks: {}, points: 0, next: 1, legs: 0, sets: 0, legDarts: 0, stats: emptyStats() }));
    this.newLeg(0);
  }

  get me(): PlayerState {
    return this.players[this.current]!;
  }

  /** What a checkout attempt is (X01): a dart thrown when a double could finish it. */
  private onFinish(p: PlayerState): boolean {
    const s = p.score;
    return p.inPlay && (s === 50 || (s <= 40 && s % 2 === 0 && s > 0));
  }

  private newLeg(starter: number): void {
    this.legStarter = starter;
    for (const p of this.players) {
      p.score = this.cfg.start;
      p.inPlay = !this.cfg.doubleIn;
      p.marks = {};
      p.points = 0;
      p.next = 1;
      p.legDarts = 0;
    }
    this.current = starter;
    this.startVisit();
  }

  private startVisit(): void {
    this.visit = [];
    this.visitStart = this.me.score;
  }

  /** Throw a dart that landed at (x, y) scoring `hit`. Returns the events it caused. */
  dart(x: number, y: number, hit: Hit, bounced = false): MatchEvent[] {
    if (this.winner >= 0) return [];
    const ev: MatchEvent[] = [];
    const p = this.me;
    const h: Hit = bounced ? { score: 0, num: 0, mult: 0, ring: 'miss', wireDist: hit.wireDist } : hit;
    this.visit.push({ x, y, hit: h, bounced });
    p.stats.darts++;
    p.legDarts++;
    let scored = 0;
    let bust = false;
    let won = false;
    if (this.cfg.mode === 'x01') {
      if (this.onFinish(p)) p.stats.checkoutTries++;
      if (!p.inPlay && h.mult === 2) p.inPlay = true;
      if (p.inPlay) {
        const left = p.score - h.score;
        if (left < 0 || left === 1 || (left === 0 && h.mult !== 2)) bust = true;
        else {
          p.score = left;
          scored = h.score;
          if (left === 0) won = true;
        }
      }
    } else if (this.cfg.mode === 'cricket') {
      const n = h.num;
      if ((CRICKET as readonly number[]).includes(n)) {
        const have = p.marks[n] ?? 0;
        const add = h.mult;
        const toClose = Math.max(0, 3 - have);
        p.marks[n] = have + add;
        // Cricket's average is marks per round: count every mark on a cricket number.
        p.stats.points += add;
        const extra = add - Math.min(add, toClose);
        const open = this.players.some((q, i) => i !== this.current && (q.marks[n] ?? 0) < 3);
        if (extra > 0 && open) {
          scored = extra * n;
          p.points += scored;
        }
        // Points for the stats: marks count as the "score" in cricket (marks per round).
      }
      const closedAll = (CRICKET as readonly number[]).every((c) => (p.marks[c] ?? 0) >= 3);
      if (closedAll && this.players.every((q, i) => i === this.current || q.points <= p.points)) won = true;
    } else {
      // Around the clock: the next number in any bed (the bull to finish).
      const want = p.next <= 20 ? p.next : 25;
      if (h.num === want) {
        p.next++;
        scored = 1;
        if (p.next > 21) won = true;
      }
    }
    ev.push({ k: 'dart', p: this.current, hit: h, scored, bounced });
    if (bust) {
      p.score = this.visitStart;
      if (this.cfg.mode === 'x01') this.recordVisit(p, 0);
      ev.push({ k: 'visit', p: this.current, total: 0, bust: true });
      this.nextPlayer();
    } else if (won) {
      const total = this.visitTotal();
      if (this.cfg.mode === 'x01') {
        this.recordVisit(p, total);
        p.stats.checkouts++;
        p.stats.highFinish = Math.max(p.stats.highFinish, this.visitStart);
      }
      if (!p.stats.bestLeg || p.legDarts < p.stats.bestLeg) p.stats.bestLeg = p.legDarts;
      ev.push({ k: 'visit', p: this.current, total, bust: false });
      ev.push({ k: 'leg', p: this.current, checkout: this.cfg.mode === 'x01' ? this.visitStart : 0, darts: p.legDarts });
      ev.push(...this.legWon(this.current));
    } else if (this.visit.length >= 3) {
      const total = this.visitTotal();
      if (this.cfg.mode === 'x01') this.recordVisit(p, total);
      ev.push({ k: 'visit', p: this.current, total, bust: false });
      this.nextPlayer();
    }
    this.events.push(...ev);
    return ev;
  }

  private visitTotal(): number {
    if (this.cfg.mode === 'x01') return this.visitStart - this.me.score;
    return this.visit.reduce((a, d) => a + d.hit.score, 0);
  }

  private recordVisit(p: PlayerState, total: number): void {
    const darts = this.visit.length;
    const s = p.stats;
    s.points += total;
    // First nine: the first three visits of the leg.
    const before = p.legDarts - darts;
    if (before < 9) {
      s.first9Darts += Math.min(darts, 9 - before);
      s.first9Points += total;
    }
    if (total >= 100) s.tons++;
    if (total >= 140) s.ton40s++;
    if (total === 180) s.max++;
  }

  private nextPlayer(): void {
    this.current = (this.current + 1) % this.players.length;
    this.startVisit();
  }

  private legWon(i: number): MatchEvent[] {
    const ev: MatchEvent[] = [];
    const p = this.players[i]!;
    p.legs++;
    if (p.legs >= this.cfg.legs) {
      if (this.cfg.sets > 1) {
        p.sets++;
        ev.push({ k: 'set', p: i });
        for (const q of this.players) q.legs = 0;
        if (p.sets >= this.cfg.sets) {
          this.winner = i;
          ev.push({ k: 'match', p: i });
          return ev;
        }
        // The throw alternates by set too.
        this.setStarter = (this.setStarter + 1) % this.players.length;
        this.newLeg(this.setStarter);
        return ev;
      }
      this.winner = i;
      ev.push({ k: 'match', p: i });
      return ev;
    }
    this.newLeg((this.legStarter + 1) % this.players.length);
    return ev;
  }

  /** 3-dart average. */
  static average(s: Stats): number {
    return s.darts ? (s.points / s.darts) * 3 : 0;
  }

  /** "T20 T20 T20" for the visit so far. */
  visitLabels(): string[] {
    return this.visit.map((d) => (d.bounced ? 'BOUNCE' : label(d.hit.ring === 'miss' ? { num: 0, mult: 0 } : d.hit)));
  }
}
