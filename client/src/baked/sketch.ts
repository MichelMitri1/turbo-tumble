/**
 * Napkin sketches: validation (shared with the server) and rendering to SVG. Strokes are flat x,y
 * point lists in a NAP_W×NAP_H box; labels are short handwritten notes.
 */
import { HILITE, INK, MAX_LABELS, MAX_POINTS, MAX_STROKES, NAP_H, NAP_W, WIDTHS, type Drawing, type Label, type Stroke } from './protocol';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Whatever a phone sent, made safe and within limits. */
export function cleanDrawing(raw: unknown): Drawing {
  const d = (raw ?? {}) as { s?: unknown; l?: unknown };
  const s: Stroke[] = [];
  let budget = MAX_POINTS * 2;
  for (const x of Array.isArray(d.s) ? d.s.slice(0, MAX_STROKES) : []) {
    const st = x as { c?: unknown; w?: unknown; p?: unknown };
    if (!Array.isArray(st.p) || st.p.length < 2) continue;
    const c = Number.isInteger(st.c) && (st.c as number) >= 0 && (st.c as number) < INK.length ? (st.c as number) : 0;
    const w = Number.isInteger(st.w) && (st.w as number) >= 0 && (st.w as number) < WIDTHS.length ? (st.w as number) : 0;
    const p: number[] = [];
    for (let i = 0; i + 1 < st.p.length && budget > 0; i += 2, budget -= 2) {
      const a = Number(st.p[i]), b = Number(st.p[i + 1]);
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      p.push(Math.max(0, Math.min(NAP_W, Math.round(a))), Math.max(0, Math.min(NAP_H, Math.round(b))));
    }
    if (p.length >= 2) s.push({ c, w, p });
    if (budget <= 0) break;
  }
  const l: Label[] = [];
  for (const x of Array.isArray(d.l) ? d.l.slice(0, MAX_LABELS) : []) {
    const lb = x as { x?: unknown; y?: unknown; t?: unknown; c?: unknown };
    const t = String(lb.t ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 22);
    const px = Number(lb.x), py = Number(lb.y);
    if (!t || !Number.isFinite(px) || !Number.isFinite(py)) continue;
    const c = Number.isInteger(lb.c) && (lb.c as number) >= 0 && (lb.c as number) < HILITE ? (lb.c as number) : 0;
    l.push({ x: Math.max(0, Math.min(NAP_W, Math.round(px))), y: Math.max(0, Math.min(NAP_H, Math.round(py))), t, c });
  }
  return { s, l };
}

export const isBlank = (d: Drawing | undefined) => !d || (!d.s.length && !d.l.length);

function pathD(p: number[]): string {
  if (p.length === 2) return `M${p[0]} ${p[1]}l0.1 0`;
  let out = `M${p[0]} ${p[1]}`;
  for (let i = 2; i + 1 < p.length; i += 2) out += `L${p[i]} ${p[i + 1]}`;
  return out;
}

/**
 * The sketch as SVG. `animate`: strokes draw themselves one after another over `secs` seconds
 * (pathLength trick), labels pop in at the end.
 */
export function sketchSvg(d: Drawing | undefined, opts: { animate?: boolean; secs?: number; cls?: string } = {}): string {
  const dd = d ?? { s: [], l: [] };
  const n = dd.s.length;
  const secs = opts.secs ?? 4;
  const lens = dd.s.map((st) => { let L = 0; for (let i = 2; i + 1 < st.p.length; i += 2) L += Math.hypot(st.p[i]! - st.p[i - 2]!, st.p[i + 1]! - st.p[i - 1]!); return Math.max(L, 20); });
  const total = lens.reduce((a, b) => a + b, 0) || 1;
  let at = 0;
  const strokes = dd.s.map((st, i) => {
    const hl = st.c === HILITE;
    const w = WIDTHS[st.w] ?? 7;
    const dur = (lens[i]! / total) * secs * 0.85;
    const anim = opts.animate ? ` pathLength="1" style="stroke-dasharray:1 1;stroke-dashoffset:1;animation:hb-draw ${dur.toFixed(2)}s ${at.toFixed(2)}s linear forwards"` : '';
    at += dur + (secs * 0.15) / Math.max(1, n);
    return `<path d="${pathD(st.p)}" stroke="${INK[st.c] ?? INK[0]}" stroke-width="${hl ? Math.max(w, 26) : w}" ${hl ? 'stroke-opacity=".5" stroke-linecap="butt"' : ''}${anim}/>`;
  }).join('');
  const labels = dd.l.map((lb, i) => `<text x="${lb.x}" y="${lb.y}" fill="${INK[lb.c] ?? INK[0]}"${opts.animate ? ` style="opacity:0;animation:hb-pop .3s ${(secs + i * 0.15).toFixed(2)}s forwards"` : ''}>${esc(lb.t)}</text>`).join('');
  return `<svg class="sketch ${opts.cls ?? ''}" viewBox="0 0 ${NAP_W} ${NAP_H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><g fill="none" stroke-linecap="round" stroke-linejoin="round">${strokes}</g><g class="labels">${labels}</g></svg>`;
}

/** Paint a sketch onto a 2D canvas scaled to it (the phone's napkin). */
export function paintSketch(ctx: CanvasRenderingContext2D, d: Drawing, scale: number, font: string): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const st of d.s) {
    const hl = st.c === HILITE;
    ctx.globalAlpha = hl ? 0.5 : 1;
    ctx.strokeStyle = INK[st.c] ?? INK[0]!;
    ctx.lineWidth = (hl ? Math.max(WIDTHS[st.w] ?? 7, 26) : WIDTHS[st.w] ?? 7) * scale;
    ctx.lineCap = hl ? 'butt' : 'round';
    ctx.beginPath();
    ctx.moveTo(st.p[0]! * scale, st.p[1]! * scale);
    if (st.p.length === 2) ctx.lineTo(st.p[0]! * scale + 0.1, st.p[1]! * scale);
    for (let i = 2; i + 1 < st.p.length; i += 2) ctx.lineTo(st.p[i]! * scale, st.p[i + 1]! * scale);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.font = `${Math.round(40 * scale)}px ${font}`;
  ctx.textBaseline = 'alphabetic';
  for (const lb of d.l) {
    ctx.fillStyle = INK[lb.c] ?? INK[0]!;
    ctx.fillText(lb.t, lb.x * scale, lb.y * scale);
  }
  ctx.restore();
}
