import { FACES, INKS } from './protocol';

/**
 * Player avatars: lumps of modelling clay with faces. Each seat has its own wobble so no two lumps
 * are the same shape; shading and a fingerprint smudge come from the shared defs in the page HTML.
 */
function blobPath(seed: number): string {
  const pts: Array<[number, number]> = [];
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    // A pebble: slightly egg-shaped (wider at the bottom), with gentle lumps.
    const r = 39 + Math.sin(seed * 12.9898 + i * 78.233) * 2.2 + Math.cos(seed * 3.1 + i * 1.7) * 1.4 + Math.sin(a) * 2.5;
    pts.push([50 + Math.cos(a) * r * 1.02, 53 + Math.sin(a) * r * 0.9]);
  }
  // Smooth closed curve through the points (Catmull-Rom → Bézier).
  let d = `M${pts[0]![0].toFixed(1)},${pts[0]![1].toFixed(1)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n]!, p1 = pts[i]!, p2 = pts[(i + 1) % n]!, p3 = pts[(i + 2) % n]!;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]!.toFixed(1)},${c1[1]!.toFixed(1)} ${c2[0]!.toFixed(1)},${c2[1]!.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d + 'Z';
}

const INK = '#1d1030';

function face(kind: (typeof FACES)[number]): string {
  const eye = (x: number, y = 44, r = 6) => `<circle cx="${x}" cy="${y}" r="${r + 4}" fill="#fff"/><circle cx="${x + 1.5}" cy="${y + 1.5}" r="${r}" fill="${INK}"/><circle cx="${x + 3}" cy="${y - 1}" r="1.8" fill="#fff"/>`;
  switch (kind) {
    case 'grin':
      return eye(38) + eye(62) + `<path d="M34 60 Q50 76 66 60" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`;
    case 'smug':
      return `<path d="M31 44 h13 M56 44 h13" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><path d="M40 64 Q54 70 64 58" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`;
    case 'shock':
      return eye(37, 42, 7) + eye(63, 42, 7) + `<ellipse cx="50" cy="66" rx="7" ry="9" fill="${INK}"/>`;
    case 'wink':
      return eye(38) + `<path d="M56 45 Q62 39 68 45" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><path d="M36 60 Q50 72 64 60" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`;
    case 'teeth':
      return eye(38) + eye(62) + `<rect x="33" y="57" width="34" height="14" rx="5" fill="#fff" stroke="${INK}" stroke-width="4"/><path d="M44 57v14 M56 57v14" stroke="${INK}" stroke-width="3"/>`;
    case 'sleepy':
      return `<path d="M31 46 Q38 50 45 46 M55 46 Q62 50 69 46" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><path d="M42 64 h16" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`;
    case 'tongue':
      return eye(38) + eye(62) + `<path d="M36 59 Q50 69 64 59" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/><path d="M47 64 q3 10 8 0" fill="#ff6b8b" stroke="${INK}" stroke-width="3"/>`;
    case 'monocle':
      return eye(38) + `<circle cx="62" cy="44" r="10" fill="none" stroke="${INK}" stroke-width="4"/>` + eye(62, 44, 4) + `<path d="M70 52 q4 14 -2 22" fill="none" stroke="${INK}" stroke-width="2"/><path d="M38 64 Q50 60 62 64" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`;
  }
}

/** An avatar as an SVG string. */
export function avatarSvg(index: number, cls = ''): string {
  const i = ((index % 8) + 8) % 8;
  const d = blobPath(i + 1);
  return `<svg class="pp-av ${cls}" viewBox="0 0 100 100" aria-hidden="true"><g class="boil"><ellipse cx="50" cy="95" rx="34" ry="5" fill="#000" opacity=".25"/><path d="${d}" fill="${INKS[i]}"/><path d="${d}" fill="url(#pp-hi)"/><path d="${d}" fill="url(#pp-sh)"/><path d="${d}" fill="#000" filter="url(#pp-tex)" opacity=".18"/><g opacity=".14" fill="none" stroke="#000" stroke-width="1.2"><ellipse cx="${30 + i * 5}" cy="74" rx="5" ry="7"/><ellipse cx="${30 + i * 5}" cy="74" rx="9" ry="11"/></g>${face(FACES[i]!)}</g></svg>`;
}

export const inkOf = (index: number) => INKS[((index % 8) + 8) % 8]!;
