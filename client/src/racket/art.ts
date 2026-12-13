/**
 * Racket's look: a late-night gig poster. Sticker-cut letters with thick white outlines, hot
 * neon inks on deep indigo, and a band of eight "noise critters". All drawn here as SVG.
 */

export const INK = {
  night: '#16123a',
  deep: '#0c0a24',
  pink: '#ff2e88',
  lime: '#c6ff3d',
  cyan: '#29e0ff',
  sun: '#ffd23f',
  orange: '#ff7a29',
  violet: '#7b2ff7',
  white: '#fff8ec',
};

/** Lane colours, left to right. */
export const LANE_COLORS = [INK.lime, INK.pink, INK.cyan, INK.sun, INK.orange];
export const laneColors = (n: number) => (n === 3 ? [INK.lime, INK.pink, INK.cyan] : LANE_COLORS.slice(0, n));

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The wordmark: sticker letters, each a little crooked, with a lightning bolt through it. */
export function logoHtml(size: 'big' | 'mid' | 'tiny' = 'big'): string {
  const cols = [INK.pink, INK.lime, INK.cyan, INK.sun, INK.orange, INK.pink];
  const letters = [...'RACKET'].map((c, i) => `<span style="--c:${cols[i]};--r:${[-6, 4, -3, 5, -4, 3][i]}deg;--d:${i * 0.07}s">${c}</span>`).join('');
  return `<div class="rk-logo ${size}"><div class="word">${letters}</div><svg class="bolt" viewBox="0 0 40 80" aria-hidden="true"><path d="M26 2 L6 44 H20 L12 78 L36 30 H22 Z" fill="${INK.sun}" stroke="${INK.deep}" stroke-width="4" stroke-linejoin="round"/></svg></div>`;
}

const BODY = [INK.pink, INK.lime, INK.cyan, INK.sun, INK.orange, INK.violet, '#ff5f5f', '#5fffb0'];

/** A band member: a round critter with big eyes and a mouth that opens when it plays. */
export function critterSvg(i: number, cls = ''): string {
  const k = ((i % 8) + 8) % 8;
  const c = BODY[k]!;
  const d = INK.deep;
  const shapes = [
    '<circle cx="50" cy="56" r="36"/>',
    '<rect x="16" y="22" width="68" height="68" rx="22"/>',
    '<path d="M50 18 C80 18 88 44 86 64 C84 86 66 92 50 92 C32 92 14 86 14 62 C14 40 22 18 50 18Z"/>',
    '<path d="M50 14 L86 50 Q90 56 84 62 L58 88 Q50 94 42 88 L16 62 Q10 56 16 50 Z"/>',
    '<ellipse cx="50" cy="58" rx="40" ry="32"/>',
    '<path d="M22 30 Q50 6 78 30 L84 80 Q50 98 16 80 Z"/>',
    '<circle cx="50" cy="58" r="34"/>',
    '<rect x="14" y="28" width="72" height="60" rx="30"/>',
  ];
  const extras = [
    // mohawk
    `<path d="M40 22 L44 4 L50 18 L56 2 L60 22 Z" fill="${INK.lime}" stroke="${d}" stroke-width="3.5" stroke-linejoin="round"/>`,
    // headphones
    `<path d="M18 52 Q18 14 50 14 Q82 14 82 52" fill="none" stroke="${d}" stroke-width="6"/><rect x="8" y="44" width="16" height="24" rx="6" fill="${INK.pink}" stroke="${d}" stroke-width="3.5"/><rect x="76" y="44" width="16" height="24" rx="6" fill="${INK.pink}" stroke="${d}" stroke-width="3.5"/>`,
    // antennae
    `<path d="M38 22 Q32 8 24 6 M62 22 Q68 8 76 6" fill="none" stroke="${d}" stroke-width="3.5" stroke-linecap="round"/><circle cx="24" cy="6" r="5" fill="${INK.sun}" stroke="${d}" stroke-width="3"/><circle cx="76" cy="6" r="5" fill="${INK.sun}" stroke="${d}" stroke-width="3"/>`,
    // beanie
    `<path d="M24 34 Q50 4 76 34 Z" fill="${INK.cyan}" stroke="${d}" stroke-width="3.5"/><circle cx="50" cy="12" r="6" fill="${INK.white}" stroke="${d}" stroke-width="3"/>`,
    // horns
    `<path d="M26 36 Q16 18 24 8 Q30 22 38 28 Z M74 36 Q84 18 76 8 Q70 22 62 28 Z" fill="${INK.white}" stroke="${d}" stroke-width="3.5" stroke-linejoin="round"/>`,
    // shades
    '',
    // bow
    `<path d="M50 24 L34 14 L34 34 Z M50 24 L66 14 L66 34 Z" fill="${INK.pink}" stroke="${d}" stroke-width="3.5" stroke-linejoin="round"/><circle cx="50" cy="24" r="5" fill="${INK.sun}" stroke="${d}" stroke-width="3"/>`,
    // cap
    `<path d="M22 38 Q24 16 50 16 Q76 16 78 38 Z" fill="${INK.orange}" stroke="${d}" stroke-width="3.5"/><path d="M50 38 H94 Q92 44 78 44 H50 Z" fill="${INK.orange}" stroke="${d}" stroke-width="3.5"/>`,
  ];
  const eyes = k === 5
    ? `<rect x="24" y="44" width="52" height="14" rx="6" fill="${d}"/><rect x="30" y="47" width="10" height="4" rx="2" fill="#fff" opacity=".6"/>`
    : `<circle cx="38" cy="52" r="9" fill="#fff" stroke="${d}" stroke-width="3"/><circle cx="62" cy="52" r="9" fill="#fff" stroke="${d}" stroke-width="3"/><circle class="pupil" cx="40" cy="53" r="4.5" fill="${d}"/><circle class="pupil" cx="64" cy="53" r="4.5" fill="${d}"/>`;
  return `<svg class="critter ${cls}" viewBox="0 0 100 100" aria-hidden="true"><g class="body">
    <g fill="${c}" stroke="${d}" stroke-width="4">${shapes[k]}</g>
    ${extras[k]}
    ${eyes}
    <ellipse class="cheek" cx="28" cy="66" rx="6" ry="3.5" fill="#fff" opacity=".3"/><ellipse class="cheek" cx="72" cy="66" rx="6" ry="3.5" fill="#fff" opacity=".3"/>
    <path class="m-shut" d="M40 70 Q50 77 60 70" fill="none" stroke="${d}" stroke-width="4" stroke-linecap="round"/>
    <g class="m-open"><ellipse cx="50" cy="72" rx="10" ry="8" fill="${d}"/><ellipse cx="50" cy="76" rx="6" ry="3" fill="${INK.pink}"/></g>
  </g></svg>`;
}

/** The vaudeville hook that drags flopping performers off stage: a long pole, curled at the end. */
export function hookSvg(): string {
  const d = 'M700 104 H150 Q64 104 64 62 Q64 22 104 22 Q138 22 138 56';
  return `<svg class="hook-svg" viewBox="0 0 700 140" aria-hidden="true">
    <path d="${d}" fill="none" stroke="${INK.deep}" stroke-width="26" stroke-linecap="round"/>
    <path d="${d}" fill="none" stroke="#c98a4b" stroke-width="16" stroke-linecap="round"/>
    <path d="${d}" fill="none" stroke="#f0c08a" stroke-width="4" stroke-linecap="round" stroke-dasharray="22 30"/>
  </svg>`;
}

export const pips = (n: number) => `<span class="pips">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
