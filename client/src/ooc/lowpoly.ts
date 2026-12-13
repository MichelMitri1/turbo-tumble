/**
 * The desktop wallpaper behind the browser window: a faceted low-poly landscape (sky, far hills, green
 * fields) with faceted clouds drifting across. All generated here, so there are no image files.
 */
type P = [number, number];

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A jittered grid of points (edges pinned) split into triangles. */
function mesh(x0: number, y0: number, w: number, h: number, cols: number, rows: number, r: () => number): P[][] {
  const pts: P[][] = [];
  for (let j = 0; j <= rows; j++) {
    const row: P[] = [];
    for (let i = 0; i <= cols; i++) {
      const jx = i === 0 || i === cols ? 0 : (r() - 0.5) * (w / cols) * 0.7;
      const jy = j === 0 || j === rows ? 0 : (r() - 0.5) * (h / rows) * 0.7;
      row.push([x0 + (i * w) / cols + jx, y0 + (j * h) / rows + jy]);
    }
    pts.push(row);
  }
  const tris: P[][] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const a = pts[j]![i]!, b = pts[j]![i + 1]!, c = pts[j + 1]![i]!, d = pts[j + 1]![i + 1]!;
      if (r() < 0.5) tris.push([a, b, d], [a, d, c]);
      else tris.push([a, b, c], [b, d, c]);
    }
  return tris;
}

const poly = (t: P[], fill: string) => `<polygon points="${t.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}" fill="${fill}" stroke="${fill}" stroke-width="1.2" stroke-linejoin="round"/>`;
const mid = (t: P[]): P => [(t[0]![0] + t[1]![0] + t[2]![0]) / 3, (t[0]![1] + t[1]![1] + t[2]![1]) / 3];

/** A silhouette as a closed path under a curve. */
function ground(w: number, h: number, f: (x: number) => number): string {
  let d = `M0 ${h} `;
  for (let x = 0; x <= w; x += 20) d += `L${x} ${f(x).toFixed(1)} `;
  return `${d}L${w} ${h} Z`;
}

export function landscapeSvg(w = 1600, h = 900, seed = 11): string {
  const r = rng(seed);
  const parts: string[] = [];
  // Sky: deeper blue at the top, pale near the horizon.
  for (const t of mesh(0, 0, w, h * 0.8, 15, 7, r)) {
    const k = mid(t)[1] / (h * 0.8);
    parts.push(poly(t, `hsl(${205 - k * 6 + (r() - 0.5) * 4} ${62 - k * 14 + (r() - 0.5) * 8}% ${50 + k * 26 + (r() - 0.5) * 7}%)`));
  }
  // Far hills: hazy blue.
  const far = (x: number) => h * 0.6 + Math.sin(x / 210 + 1.3) * 42 + Math.sin(x / 83) * 14 - Math.max(0, 140 - Math.abs(x - 260)) * 0.7;
  parts.push(`<clipPath id="lp-far"><path d="${ground(w, h, far)}"/></clipPath><g clip-path="url(#lp-far)">`);
  for (const t of mesh(0, h * 0.4, w, h * 0.4, 18, 4, r)) parts.push(poly(t, `hsl(${208 + (r() - 0.5) * 8} ${26 + r() * 10}% ${62 + (r() - 0.5) * 10}%)`));
  parts.push('</g>');
  // Middle hills: blue-green.
  const midH = (x: number) => h * 0.68 + Math.sin(x / 260 + 4) * 30 + Math.sin(x / 97 + 2) * 10;
  parts.push(`<clipPath id="lp-mid"><path d="${ground(w, h, midH)}"/></clipPath><g clip-path="url(#lp-mid)">`);
  for (const t of mesh(0, h * 0.55, w, h * 0.45, 18, 4, r)) parts.push(poly(t, `hsl(${150 + (r() - 0.5) * 16} ${30 + r() * 12}% ${46 + (r() - 0.5) * 10}%)`));
  parts.push('</g>');
  // Fields: bright green, darker toward the bottom.
  const near = (x: number) => h * 0.76 + Math.sin(x / 330 + 0.4) * 34 + Math.sin(x / 120 + 1) * 9;
  parts.push(`<clipPath id="lp-near"><path d="${ground(w, h, near)}"/></clipPath><g clip-path="url(#lp-near)">`);
  for (const t of mesh(0, h * 0.64, w, h * 0.36, 20, 5, r)) {
    const k = (mid(t)[1] - h * 0.64) / (h * 0.36);
    parts.push(poly(t, `hsl(${98 + (r() - 0.5) * 18} ${52 + (r() - 0.5) * 14}% ${50 - k * 14 + (r() - 0.5) * 9}%)`));
  }
  parts.push('</g>');
  return `<svg class="land" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${parts.join('')}</svg>`;
}

/** A faceted cloud: a few puffs, each a fan of triangles lit from above. */
export function cloudSvg(seed: number): string {
  const r = rng(seed);
  const puffs: [number, number, number][] = [];
  const n = 3 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const x = 40 + (i / (n - 1)) * 180 + (r() - 0.5) * 20;
    const rad = 34 + r() * 22 + (i > 0 && i < n - 1 ? 16 : 0);
    puffs.push([x, 110 - rad * 0.55, rad]);
  }
  puffs.sort((a, b) => a[2] - b[2]);
  const out: string[] = [];
  for (const [cx, cy, rad] of puffs) {
    const k = 7 + Math.floor(r() * 3);
    const ring: P[] = [];
    for (let i = 0; i < k; i++) {
      const a = (i / k) * Math.PI * 2 + r() * 0.3;
      const rr = rad * (0.85 + r() * 0.2);
      ring.push([cx + Math.cos(a) * rr, Math.min(118, cy + Math.sin(a) * rr * 0.85)]);
    }
    const c: P = [cx + (r() - 0.5) * rad * 0.3, cy - rad * 0.15];
    for (let i = 0; i < k; i++) {
      const a = ring[i]!, b = ring[(i + 1) % k]!;
      const up = -((a[1] + b[1]) / 2 - cy) / rad; // +1 top, -1 bottom
      out.push(poly([c, a, b], `hsl(212 ${22 + (1 - up) * 10}% ${86 + up * 10 + (r() - 0.5) * 4}%)`));
    }
  }
  return `<svg viewBox="0 0 260 124" aria-hidden="true">${out.join('')}</svg>`;
}

/** Fill a `.backdrop` element with the landscape and a few drifting clouds. */
export function mountBackdrop(el: HTMLElement, clouds = 5): void {
  let html = landscapeSvg();
  for (let i = 0; i < clouds; i++) {
    const dur = 140 + i * 37;
    html += `<div class="cloud" style="top:${4 + ((i * 13) % 34)}%;width:${170 + ((i * 53) % 130)}px;animation-duration:${dur}s;animation-delay:${-((i * 0.29) % 1) * dur}s">${cloudSvg(i * 7 + 3)}</div>`;
  }
  el.innerHTML = html;
}
