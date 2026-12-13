import type { ChartNote, Judge } from './music';
import { INK, laneColors } from './art';

/**
 * The note highway, drawn on a canvas: lanes, beat lines, falling notes and hold tails, hit pads.
 * The phone draws a big one you play on; the screen draws a skinny one per band member.
 */
export interface HighwayView {
  chart: ChartNote[];
  lanes: number;
  /** Song time now (s). */
  t: number;
  /** Seconds of notes visible above the pads. */
  look: number;
  spb: number;
  /** Judgement per note, if judged. */
  judged: ArrayLike<Judge | undefined>;
  /** Hold notes being held right now: note index → true. */
  holding?: Set<number>;
  /** Pads currently pressed. */
  pressed?: boolean[];
  /** Recent hits: lane → time (s) of the hit, for the pad flash. */
  flash?: number[];
  /** Grey everything out (hooked). */
  dead?: boolean;
  mini?: boolean;
}

/** Index of the first note that could still be on screen (charts are sorted by time). */
function firstVisible(chart: ChartNote[], t: number): number {
  let lo = 0, hi = chart.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (chart[m]!.t + chart[m]!.h < t - 1) lo = m + 1;
    else hi = m;
  }
  return lo;
}

export function drawHighway(ctx: CanvasRenderingContext2D, w: number, h: number, v: HighwayView): void {
  const cols = laneColors(v.lanes);
  const lw = w / v.lanes;
  const hitY = h * (v.mini ? 0.9 : 0.84);
  const px = hitY / v.look;
  const yOf = (t: number) => hitY - (t - v.t) * px;
  ctx.clearRect(0, 0, w, h);

  // Lanes.
  for (let l = 0; l < v.lanes; l++) {
    ctx.fillStyle = l % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(255,255,255,0.07)';
    ctx.fillRect(l * lw, 0, lw, h);
  }
  // Beat lines (bars brighter).
  const first = Math.ceil((v.t - (h - hitY) / px) / v.spb);
  for (let b = first; ; b++) {
    const y = yOf(b * v.spb);
    if (y < 0) break;
    ctx.fillStyle = b % 4 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, y, w, b % 4 === 0 ? 2 : 1);
  }

  // Hit pads.
  const r = Math.min(lw * 0.36, v.mini ? 9 : 34);
  for (let l = 0; l < v.lanes; l++) {
    const cx = l * lw + lw / 2;
    const fl = v.flash?.[l] ?? -9;
    const glow = Math.max(0, 1 - (v.t - fl) / 0.18);
    ctx.beginPath();
    ctx.arc(cx, hitY, r * (1 + glow * 0.25), 0, Math.PI * 2);
    ctx.fillStyle = v.pressed?.[l] ? cols[l]! : glow > 0 ? cols[l]! : 'rgba(12,10,36,0.8)';
    ctx.globalAlpha = v.pressed?.[l] ? 0.9 : glow > 0 ? 0.4 + glow * 0.6 : 1;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = v.mini ? 2 : 5;
    ctx.strokeStyle = cols[l]!;
    ctx.stroke();
  }

  // Notes, back to front.
  const i0 = firstVisible(v.chart, v.t);
  for (let i = i0; i < v.chart.length; i++) {
    const n = v.chart[i]!;
    const y = yOf(n.t);
    if (y + n.h * px < -40) break;
    const j = v.judged[n.i];
    const held = v.holding?.has(n.i);
    if (j !== undefined && j > 0 && !held && (!n.h || v.t > n.t + n.h)) continue;
    const cx = n.l * lw + lw / 2;
    const missed = j === 0 || v.dead;
    const col = missed ? '#59557a' : cols[n.l]!;
    // Hold tail.
    if (n.h) {
      const top = yOf(n.t + n.h);
      const bottom = held ? hitY : y;
      if (bottom > top) {
        ctx.fillStyle = col;
        ctx.globalAlpha = held ? 0.95 : missed ? 0.35 : 0.6;
        const tw = Math.max(3, r * 0.55);
        ctx.fillRect(cx - tw / 2, top, tw, bottom - top);
        ctx.globalAlpha = 1;
      }
      if (held) continue;
      if (j !== undefined && j > 0) continue;
    }
    if (y > h + r) continue;
    // Sticker gem: white outline, colour fill, dark ring.
    ctx.beginPath();
    ctx.arc(cx, y, r * 0.92, 0, Math.PI * 2);
    ctx.fillStyle = missed ? '#3b3858' : INK.white;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, y, r * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    if (!v.mini) {
      ctx.beginPath();
      ctx.arc(cx - r * 0.22, y - r * 0.25, r * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fill();
    }
  }
}

/** Size a canvas to its box at device resolution; returns the CSS size. */
export function fitCanvas(c: HTMLCanvasElement): { w: number; h: number; ctx: CanvasRenderingContext2D } {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = c.clientWidth, h = c.clientHeight;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const ctx = c.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h, ctx };
}
