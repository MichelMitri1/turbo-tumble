import { DART, GRID, TARGET_RINGS, onSurface, type Surface } from './world';
import type { Outcome, Piece } from './physics';

/**
 * The games (the official suction-dart rules, rewritten):
 *
 *  classic   The original. The round's starter throws the black jack (miss it and the next player
 *            tries). Then everyone takes turns throwing their darts (3 each). Closest to the jack
 *            wins the round and scores 1 for each of their darts closer than anyone else's best.
 *            Bonuses (they must stay stuck): Kiss +2 (your cup touches another dart), Jackiss +3
 *            (touches the jack), French kiss +3 (wraps round a stem), Jumpover +9 and the dart's
 *            owner goes back to 0 (stuck on top of another dart), Jackover — stuck on top of the
 *            jack — wins the game outright. Knock the jack flat and the round ends: closest +1, and
 *            +1 to you if your dart stuck (a Jackquake). First to the goal (13) wins.
 *  target    The silicone target mat: 3 / 2 / 1 rings (straddling a line scores the lower). Visits of
 *            three; reach exactly 21 — over and the visit doesn't count. +1 if all three stick,
 *            kiss +1, French kiss +2, jumpover +3.
 *  tictac    A 4 × 4 grid, one dart each in turn: three in a row wins the game. A dart in a taken
 *            square is removed. Kiss an opponent's dart and it's removed; a jumpover removes all of
 *            theirs. First to win `goal` games.
 */
export type Mode = 'classic' | 'target' | 'tictac';

export interface MatchConfig {
  mode: Mode;
  /** classic: points to win (7 / 13 / 21); tictac: games to win; target: always 21. */
  goal: number;
  /** Darts per player per round (classic) or visit (target). */
  darts: number;
}

export type Bonus = 'kiss' | 'jackiss' | 'french' | 'jumpover' | 'jackover' | 'jackquake' | 'allstuck';
export const BONUS_NAME: Record<Bonus, string> = {
  kiss: 'KISS',
  jackiss: 'JACKISS',
  french: 'FRENCH KISS',
  jumpover: 'JUMPOVER',
  jackover: 'JACKOVER',
  jackquake: 'JACKQUAKE',
  allstuck: 'ALL STUCK',
};

export type MatchEvent =
  | { k: 'throw'; seat: number; jack: boolean; stuck: boolean; peel: boolean; outcome: Outcome }
  | { k: 'jack'; seat: number; ok: boolean }
  | { k: 'bonus'; seat: number; bonus: Bonus; pts: number }
  | { k: 'reset'; seat: number; by: number }
  | { k: 'removed'; ids: number[]; why: string }
  | { k: 'claim'; seat: number; cell: number }
  | { k: 'round'; winner: number; pts: number; closest: Array<{ seat: number; id: number; dist: number; x: number; y: number }>; jackFell: boolean; jack: { x: number; y: number } | null; scoring: number[] }
  | { k: 'visit'; seat: number; pts: number; bust: boolean; total: number }
  | { k: 'game'; winner: number; draw: boolean }
  | { k: 'match'; winner: number };

export interface PlayerState {
  name: string;
  score: number;
  /** Darts thrown this round / visit. */
  thrown: number;
  /** tictac: games won. */
  games: number;
  stats: { throws: number; stuck: number; bonuses: number; roundsWon: number; best: number };
}

export class Match {
  readonly players: PlayerState[];
  pieces: Piece[] = [];
  current = 0;
  /** classic: whose round it is to throw the jack; tictac: who starts the game. */
  starter = 0;
  phase: 'jack' | 'play' = 'play';
  winner = -1;
  round = 1;
  /** target: the score when this visit began (a bust goes back to it). */
  visitStart = 0;
  visitPts = 0;
  private nextId = 1;

  constructor(
    readonly cfg: MatchConfig,
    names: string[],
    readonly surface: Surface,
    /** Where the target mat / grid is centred. */
    readonly mat: [number, number] = surface.home,
  ) {
    this.players = names.map((name) => ({ name, score: 0, thrown: 0, games: 0, stats: { throws: 0, stuck: 0, bonuses: 0, roundsWon: 0, best: 0 } }));
    if (cfg.mode === 'classic') this.phase = 'jack';
  }

  /** The id the next piece will get (the view keys its meshes by it). */
  get nextPieceId(): number {
    return this.nextId;
  }
  get me(): PlayerState {
    return this.players[this.current]!;
  }
  get jack(): Piece | undefined {
    return this.pieces.find((p) => p.owner === -1 && p.state === 'up');
  }
  /** Is this throw the jack? */
  get throwingJack(): boolean {
    return this.cfg.mode === 'classic' && this.phase === 'jack';
  }
  dartsLeft(seat: number): number {
    return this.cfg.mode === 'tictac' ? 99 : this.cfg.darts - this.players[seat]!.thrown;
  }

  /** Distance from a piece to the jack (centre to centre, across the surface). */
  dist(p: Piece, j = this.jack): number {
    if (!j) return Infinity;
    return Math.hypot(p.x - j.x, p.y - j.y);
  }

  /** Ring score of a standing dart on the target mat (straddling a line scores the lower ring). */
  ringAt(x: number, y: number): number {
    const r = Math.hypot(x - this.mat[0], y - this.mat[1]) + DART.cupR;
    for (const ring of TARGET_RINGS) if (r <= ring.r) return ring.pts;
    return 0;
  }

  /** Tic-tac cell (0 … 15) under (x, y), or -1. */
  cellAt(x: number, y: number): number {
    const n = GRID.n;
    const half = (n * GRID.cell) / 2;
    const cx = Math.floor((x - this.mat[0] + half) / GRID.cell);
    // Row 0 is the far row.
    const cy = Math.floor((this.mat[1] + half - y) / GRID.cell);
    if (cx < 0 || cy < 0 || cx >= n || cy >= n) return -1;
    return cy * n + cx;
  }
  cellCentre(c: number): [number, number] {
    const n = GRID.n;
    const half = (n * GRID.cell) / 2;
    return [this.mat[0] - half + ((c % n) + 0.5) * GRID.cell, this.mat[1] + half - (Math.floor(c / n) + 0.5) * GRID.cell];
  }
  /** tictac: who holds each cell (-1 empty). */
  cells(): number[] {
    const out = new Array<number>(GRID.n * GRID.n).fill(-1);
    for (const p of this.pieces) if (p.state === 'up' && p.owner >= 0 && p.on < 0) {
      const c = this.cellAt(p.x, p.y);
      if (c >= 0 && out[c] === -1) out[c] = p.owner;
    }
    return out;
  }

  /** Apply a resolved throw by the current player. */
  apply(o: Outcome): MatchEvent[] {
    const ev: MatchEvent[] = [];
    if (this.winner >= 0) return ev;
    const seat = this.current;
    const me = this.players[seat]!;
    const jackThrow = this.throwingJack;
    const counts = o.stuck && !o.peel;
    // The new piece.
    const piece: Piece = {
      id: this.nextId++,
      owner: jackThrow ? -1 : seat,
      x: o.stuck ? o.x : o.rest.x,
      y: o.stuck ? o.y : o.rest.y,
      base: o.base,
      on: o.on,
      state: counts ? 'up' : 'down',
      lean: o.lean,
      rest: counts ? undefined : o.peel ? { x: o.x + o.lean[0] * 0.5, y: o.y + o.lean[1] * 0.5, z: o.base, yaw: Math.atan2(o.lean[1], o.lean[0]) } : o.rest,
    };
    // Knocked pieces go down first (they were hit before this one settled).
    const jackBefore = this.jack;
    for (const k of o.knocked) {
      const p = this.pieces.find((q) => q.id === k.id);
      if (p && p.state === 'up') {
        p.state = 'down';
        p.rest = k.rest;
      }
    }
    this.pieces.push(piece);
    ev.push({ k: 'throw', seat, jack: jackThrow, stuck: o.stuck, peel: !!o.peel, outcome: o });
    if (!jackThrow) {
      me.stats.throws++;
      if (counts) me.stats.stuck++;
    }

    if (jackThrow) {
      const ok = counts && onSurface(this.surface, o.x, o.y) && o.on < 0;
      if (!ok && piece.state === 'up') piece.state = 'down';
      ev.push({ k: 'jack', seat, ok });
      if (ok) this.phase = 'play';
      else this.current = (this.current + 1) % this.players.length;
      return ev;
    }

    if (this.cfg.mode === 'classic') this.applyClassic(o, seat, counts, jackBefore, ev);
    else if (this.cfg.mode === 'target') this.applyTarget(o, piece, seat, counts, ev);
    else this.applyTictac(o, piece, seat, counts, ev);
    return ev;
  }

  private award(seat: number, bonus: Bonus, pts: number, ev: MatchEvent[]): void {
    const p = this.players[seat]!;
    p.score += pts;
    p.stats.bonuses++;
    ev.push({ k: 'bonus', seat, bonus, pts });
  }

  private applyClassic(o: Outcome, seat: number, counts: boolean, jackBefore: Piece | undefined, ev: MatchEvent[]): void {
    const me = this.players[seat]!;
    me.thrown++;
    const jackFell = !!jackBefore && o.knocked.some((k) => k.id === jackBefore.id);
    if (counts) {
      const target = this.pieces.find((p) => p.id === o.on);
      if (target) {
        if (target.owner === -1) {
          // Jackover: on top of the jack — the game.
          ev.push({ k: 'bonus', seat, bonus: 'jackover', pts: 0 });
          me.stats.bonuses++;
          this.winner = seat;
          ev.push({ k: 'match', winner: seat });
          return;
        }
        this.award(seat, 'jumpover', 9, ev);
        if (target.owner !== seat) {
          this.players[target.owner]!.score = 0;
          ev.push({ k: 'reset', seat: target.owner, by: seat });
        }
      }
      if (o.french >= 0) {
        const f = this.pieces.find((p) => p.id === o.french);
        this.award(seat, f?.owner === -1 ? 'jackiss' : 'french', 3, ev);
      }
      const kissed = o.kiss.map((id) => this.pieces.find((p) => p.id === id)).filter((p): p is Piece => !!p && p.state === 'up');
      if (o.french < 0 && kissed.some((p) => p.owner === -1)) this.award(seat, 'jackiss', 3, ev);
      if (o.french < 0 && kissed.some((p) => p.owner >= 0)) this.award(seat, 'kiss', 2, ev);
      if (jackFell) this.award(seat, 'jackquake', 1, ev);
    }
    if (jackFell) {
      this.endRound(ev, true, jackBefore);
      return;
    }
    // Next thrower with darts left, in turn.
    const n = this.players.length;
    for (let k = 1; k <= n; k++) {
      const c = (seat + k) % n;
      if (this.dartsLeft(c) > 0) {
        this.current = c;
        return;
      }
    }
    this.endRound(ev, false, this.jack);
  }

  /** Classic round end: closest to the jack scores. */
  private endRound(ev: MatchEvent[], jackFell: boolean, jack: Piece | undefined): void {
    const n = this.players.length;
    const closest: Array<{ seat: number; id: number; dist: number; x: number; y: number }> = [];
    for (let s = 0; s < n; s++) {
      let best: Piece | null = null;
      let bd = Infinity;
      for (const p of this.pieces)
        if (p.owner === s && p.state === 'up') {
          const d = this.dist(p, jack);
          if (d < bd) {
            bd = d;
            best = p;
          }
        }
      if (best) closest.push({ seat: s, id: best.id, dist: bd, x: best.x, y: best.y });
    }
    closest.sort((a, b) => a.dist - b.dist);
    let winner = -1;
    let pts = 0;
    let scoring: number[] = [];
    const first = closest[0];
    const second = closest[1];
    // Too close to call (within a millimetre): nobody scores.
    if (first && !(second && second.dist - first.dist < 0.001)) {
      winner = first.seat;
      if (jackFell) pts = 1;
      else {
        const others = second ? second.dist : Infinity;
        scoring = this.pieces.filter((p) => p.owner === winner && p.state === 'up' && this.dist(p, jack) < others).map((p) => p.id);
        pts = scoring.length;
      }
      const w = this.players[winner]!;
      w.score += pts;
      w.stats.roundsWon++;
      w.stats.best = Math.max(w.stats.best, pts);
    }
    ev.push({ k: 'round', winner, pts, closest, jackFell, jack: jack ? { x: jack.x, y: jack.y } : null, scoring });
    // The match: someone at the goal with the outright lead.
    const top = Math.max(...this.players.map((p) => p.score));
    const leaders = this.players.map((p, i) => (p.score === top ? i : -1)).filter((i) => i >= 0);
    if (top >= this.cfg.goal && leaders.length === 1) {
      this.winner = leaders[0]!;
      ev.push({ k: 'match', winner: this.winner });
      return;
    }
    // Next round: the winner throws the jack (no winner: the next player along).
    this.round++;
    this.starter = winner >= 0 ? winner : (this.starter + 1) % n;
    this.current = this.starter;
    this.phase = 'jack';
    for (const p of this.players) p.thrown = 0;
    this.pieces = [];
  }

  private applyTarget(o: Outcome, piece: Piece, seat: number, counts: boolean, ev: MatchEvent[]): void {
    const me = this.players[seat]!;
    me.thrown++;
    if (counts) {
      const pts = piece.on >= 0 ? this.ringAt(this.pieces.find((p) => p.id === piece.on)?.x ?? piece.x, this.pieces.find((p) => p.id === piece.on)?.y ?? piece.y) : this.ringAt(piece.x, piece.y);
      this.visitPts += pts;
      me.score = this.visitStart + this.visitPts;
      if (piece.on >= 0) this.bonusTarget(seat, 'jumpover', 3, ev);
      else if (o.french >= 0) this.bonusTarget(seat, 'french', 2, ev);
      else if (o.kiss.length) this.bonusTarget(seat, 'kiss', 1, ev);
    }
    const allIn = me.thrown >= this.cfg.darts;
    if (allIn && this.pieces.filter((p) => p.owner === seat && p.state === 'up').length === this.cfg.darts) this.bonusTarget(seat, 'allstuck', 1, ev);
    const total = this.visitStart + this.visitPts;
    if (total === 21) {
      me.score = 21;
      ev.push({ k: 'visit', seat, pts: this.visitPts, bust: false, total: 21 });
      this.winner = seat;
      ev.push({ k: 'match', winner: seat });
      return;
    }
    if (total > 21 || allIn) {
      const bust = total > 21;
      me.score = bust ? this.visitStart : total;
      ev.push({ k: 'visit', seat, pts: this.visitPts, bust, total: me.score });
      if (!bust) me.stats.best = Math.max(me.stats.best, this.visitPts);
      // Darts off the mat; next player.
      me.thrown = 0;
      this.pieces = [];
      this.current = (seat + 1) % this.players.length;
      this.visitStart = this.players[this.current]!.score;
      this.visitPts = 0;
      if (this.current === 0) this.round++;
    }
  }

  private bonusTarget(seat: number, bonus: Bonus, pts: number, ev: MatchEvent[]): void {
    this.visitPts += pts;
    this.players[seat]!.score = this.visitStart + this.visitPts;
    this.players[seat]!.stats.bonuses++;
    ev.push({ k: 'bonus', seat, bonus, pts });
  }

  private applyTictac(o: Outcome, piece: Piece, seat: number, counts: boolean, ev: MatchEvent[]): void {
    const me = this.players[seat]!;
    me.thrown++;
    if (counts) {
      const removed: number[] = [];
      const remove = (p: Piece, why: string) => {
        if (p.state !== 'up') return;
        p.state = 'gone';
        removed.push(p.id);
        ev.push({ k: 'removed', ids: [p.id], why });
      };
      const target = this.pieces.find((p) => p.id === o.on);
      if (target) {
        // Jumpover: every one of their darts comes off (and this one with them, stacked on a dart that's gone).
        const victim = target.owner;
        if (victim !== seat) for (const p of this.pieces) if (p.owner === victim) remove(p, 'jumpover');
        this.award(seat, 'jumpover', 0, ev);
        remove(piece, 'stacked');
      } else {
        // Kiss an opponent's dart: it comes off.
        const kissed = o.kiss.map((id) => this.pieces.find((p) => p.id === id)).filter((p): p is Piece => !!p && p.owner >= 0 && p.owner !== seat);
        if (kissed.length) {
          this.award(seat, 'kiss', 0, ev);
          for (const p of kissed) remove(p, 'kissed');
        }
        // In a taken square (or off the grid), this dart comes off.
        const cell = this.cellAt(piece.x, piece.y);
        const holder = this.pieces.find((p) => p !== piece && p.state === 'up' && p.on < 0 && p.owner >= 0 && this.cellAt(p.x, p.y) === cell);
        if (cell < 0 || holder) remove(piece, cell < 0 ? 'off the grid' : 'square taken');
        else ev.push({ k: 'claim', seat, cell });
      }
    }
    // Three in a row?
    const line = this.lineWinner();
    const n = this.players.length;
    if (line >= 0) {
      const w = this.players[line]!;
      w.games++;
      w.score = w.games;
      ev.push({ k: 'game', winner: line, draw: false });
      if (w.games >= this.cfg.goal) {
        this.winner = line;
        ev.push({ k: 'match', winner: line });
        return;
      }
      this.newGame((line + 1) % n);
      return;
    }
    // A full grid or 12 darts each without a line: a draw, play again.
    if (this.cells().every((c) => c >= 0) || this.players.every((p) => p.thrown >= 12)) {
      ev.push({ k: 'game', winner: -1, draw: true });
      this.newGame((this.starter + 1) % n);
      return;
    }
    this.current = (seat + 1) % n;
  }

  private newGame(starter: number): void {
    this.round++;
    this.pieces = [];
    this.starter = starter;
    this.current = starter;
    for (const p of this.players) p.thrown = 0;
  }

  /** Three in a row on the 4 × 4 grid. */
  lineWinner(): number {
    const c = this.cells();
    const n = GRID.n;
    const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < n && y < n ? c[y * n + x]! : -1);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const o = at(x, y);
        if (o < 0) continue;
        for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]] as const) if (at(x + dx, y + dy) === o && at(x + 2 * dx, y + 2 * dy) === o) return o;
      }
    return -1;
  }
}
