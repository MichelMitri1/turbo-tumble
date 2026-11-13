import { DART, GRID } from './world';
import { releasePoint, throwAt, type Launch, type V3 } from './flight';
import type { Match } from './rules';

/**
 * Bots: a target and an arc (the better ones lob higher — it sticks), then the throw's errors —
 * pace (length), line (sideways) and the dart's tilt. The good ones also go for the shots that turn
 * a game: a jumpover on the leader's dart, the jackover when they're about to lose.
 */
export type BotLevel = 'rookie' | 'regular' | 'sharp' | 'champ';
export const BOT_LEVELS: Record<BotLevel, { name: string; pace: number; line: number; tilt: number; loft: number; nerve: number; blurb: string }> = {
  rookie: { name: 'Rookie', pace: 0.045, line: 0.045, tilt: 7, loft: 26, nerve: 0, blurb: 'first time out' },
  regular: { name: 'Regular', pace: 0.028, line: 0.028, tilt: 4.5, loft: 36, nerve: 0.08, blurb: 'plays every weekend' },
  sharp: { name: 'Sharp', pace: 0.018, line: 0.018, tilt: 3, loft: 42, nerve: 0.2, blurb: 'reads the floor' },
  champ: { name: 'Champion', pace: 0.011, line: 0.011, tilt: 2, loft: 46, nerve: 0.35, blurb: 'league champion' },
};

export interface BotAim {
  x: number;
  y: number;
  loft: number;
  /** What it's going for (for the commentary). */
  intent: 'jack' | 'close' | 'jackiss' | 'jumpover' | 'jackover' | 'ring' | 'cell';
}

const gauss = (rand: () => number) => Math.sqrt(-2 * Math.log(Math.max(1e-9, rand()))) * Math.cos(2 * Math.PI * rand());

export function botAim(m: Match, level: BotLevel, rand: () => number): BotAim {
  const L = BOT_LEVELS[level];
  const s = m.surface;
  // Steeper on a table (a shallower drop).
  const loft = L.loft + (s.z > 0.3 ? 10 : 0);
  const seat = m.current;
  if (m.cfg.mode === 'classic') {
    if (m.throwingJack) {
      const [hx, hy] = s.home;
      return { x: hx + (rand() - 0.5) * 0.5, y: hy + (rand() - 0.5) * 0.5, loft, intent: 'jack' };
    }
    const j = m.jack!;
    const near = (owner: (o: number) => boolean) =>
      m.pieces.filter((p) => p.state === 'up' && p.owner >= 0 && owner(p.owner)).sort((a, b) => m.dist(a) - m.dist(b))[0];
    const theirs = near((o) => o !== seat);
    const leader = Math.max(...m.players.map((p, i) => (i === seat ? -1 : p.score)));
    // Desperate: they're about to win — go for the jackover.
    if (leader >= m.cfg.goal - 2 && m.players[seat]!.score < leader - 4 && rand() < L.nerve * 0.35) return { x: j.x, y: j.y, loft: loft + 12, intent: 'jackover' };
    // The leader's closest dart: jump it (+9 and they go back to zero).
    if (theirs && m.players[theirs.owner]!.score >= m.cfg.goal - 5 && rand() < L.nerve) return { x: theirs.x, y: theirs.y, loft: loft + 10, intent: 'jumpover' };
    // Otherwise: right in front of the jack, kissing it (+3) — or (safer) just short of it.
    const kissD = DART.cupR * 2 + 0.006;
    if (rand() < 0.45 + L.nerve) {
      // Come in on the near side (a long throw then misses past it rather than clattering the stem).
      const a = Math.atan2(-(j.y - 0.18), -j.x) + (rand() - 0.5) * 0.9;
      return { x: j.x + Math.cos(a) * kissD, y: j.y + Math.sin(a) * kissD, loft, intent: 'jackiss' };
    }
    // Short of it: a long miss still finishes near the jack instead of in its stem.
    return { x: j.x + (rand() - 0.5) * 0.05, y: j.y - 0.075, loft, intent: 'close' };
  }
  if (m.cfg.mode === 'target') {
    const need = 21 - m.players[seat]!.score;
    const [cx, cy] = m.mat;
    // Need 1 or 2: the matching ring (on the side, mid-ring); else the bull.
    const r = need === 1 ? 0.27 : need === 2 ? 0.145 : 0;
    const a = rand() < 0.5 ? 0 : Math.PI;
    return { x: cx + Math.cos(a) * r, y: cy, loft, intent: 'ring' };
  }
  // Tic-tac: win, block, else the best open square.
  const cells = m.cells();
  const n = GRID.n;
  const lines: number[][] = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]] as const) {
        const pts = [0, 1, 2].map((k) => [x + dx * k, y + dy * k]);
        if (pts.every(([a, b]) => a! >= 0 && b! >= 0 && a! < n && b! < n)) lines.push(pts.map(([a, b]) => b! * n + a!));
      }
  const pick = (who: (o: number) => boolean) => {
    for (const l of lines) {
      const own = l.filter((c) => cells[c]! >= 0 && who(cells[c]!)).length;
      const empty = l.filter((c) => cells[c] === -1);
      if (own === 2 && empty.length === 1) return empty[0]!;
    }
    return -1;
  };
  let cell = pick((o) => o === seat);
  if (cell < 0) cell = pick((o) => o !== seat);
  if (cell < 0) {
    // Score each open square: lines still open to us through it, a bit of centre preference.
    let best = -Infinity;
    for (let c = 0; c < n * n; c++) {
      if (cells[c] !== -1) continue;
      const sc = lines.filter((l) => l.includes(c) && l.every((q) => cells[q] === -1 || cells[q] === seat)).length + (c === 5 || c === 6 || c === 9 || c === 10 ? 1.5 : 0) + rand() * 0.8;
      if (sc > best) {
        best = sc;
        cell = c;
      }
    }
  }
  const [x, y] = m.cellCentre(Math.max(0, cell));
  return { x, y, loft, intent: 'cell' };
}

/** The bot's throw at its aim: the launch and its extra tilt. */
export function botThrow(m: Match, aim: BotAim, level: BotLevel, rand: () => number): { launch: Launch; wobble: [number, number] } {
  const L = BOT_LEVELS[level];
  const target: V3 = [aim.x, aim.y, m.surface.z];
  const p0 = releasePoint(1);
  const launch = throwAt(p0, target, aim.loft, 1 + gauss(rand) * L.pace, gauss(rand) * L.line * 0.4);
  const t = (L.tilt * Math.PI) / 180;
  return { launch, wobble: [gauss(rand) * t, gauss(rand) * t] };
}
