/**
 * Motion Sickness drawings, all original: Mayor Honkworth (a white goose in a top hat and a gold
 * mayoral sash, holding a gavel; his beak opens when he talks), eight townsfolk with different hats
 * (head-only for chips, full-body runners for the hall floor), the logo, a timer, inline SVG throughout.
 */
import { AV_COLORS, type MsPlayer } from './protocol';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Mayor Honkworth. `.beak-lo` opens while he talks, `.lid` blinks, `.gavel` bangs. */
export function hostSvg(): string {
  const line = '#3b3a46';
  return `<svg class="host" viewBox="0 0 240 300" aria-hidden="true">
    <path d="M40 300C40 236 72 196 120 196C168 196 200 236 200 300Z" fill="#f7f4ee" stroke="${line}" stroke-width="3"/>
    <path d="M70 214L172 300" stroke="#d9a520" stroke-width="22"/>
    <path d="M70 214L172 300" stroke="#f3c54a" stroke-width="15"/>
    <text x="116" y="262" transform="rotate(40 116 262)" font-family="Georgia,serif" font-size="13" font-weight="700" fill="#7a5a08" text-anchor="middle">MAYOR</text>
    <path d="M94 148C86 182 92 204 120 212C148 204 154 182 146 148Z" fill="#f7f4ee" stroke="${line}" stroke-width="3"/>
    <ellipse cx="120" cy="112" rx="50" ry="46" fill="#fbfaf6" stroke="${line}" stroke-width="3"/>
    <ellipse cx="92" cy="122" rx="9" ry="6" fill="#f6b8b0" opacity=".6"/><ellipse cx="148" cy="122" rx="9" ry="6" fill="#f6b8b0" opacity=".6"/>
    <g><circle cx="100" cy="104" r="8" fill="#20202a"/><circle cx="102" cy="101" r="2.6" fill="#fff"/></g>
    <g><circle cx="140" cy="104" r="8" fill="#20202a"/><circle cx="142" cy="101" r="2.6" fill="#fff"/></g>
    <g class="lid"><rect x="90" y="94" width="20" height="18" rx="9" fill="#fbfaf6"/><rect x="130" y="94" width="20" height="18" rx="9" fill="#fbfaf6"/><path d="M91 106h18M131 106h18" stroke="${line}" stroke-width="2.5" stroke-linecap="round"/></g>
    <path d="M88 88q12-8 22-2M130 86q10-6 22 2" stroke="${line}" stroke-width="3.5" fill="none" stroke-linecap="round"/>
    <g class="beak-lo"><path d="M98 132Q120 160 142 132Q120 142 98 132Z" fill="#e8892e" stroke="#9a4f12" stroke-width="2.5" stroke-linejoin="round"/></g>
    <path d="M94 128Q120 112 146 128Q138 138 120 138Q102 138 94 128Z" fill="#f7a23a" stroke="#9a4f12" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="112" cy="124" r="1.8" fill="#9a4f12"/><circle cx="128" cy="124" r="1.8" fill="#9a4f12"/>
    <g class="hat"><rect x="72" y="60" width="96" height="10" rx="5" fill="#26242e" stroke="#111" stroke-width="2"/><rect x="88" y="16" width="64" height="48" rx="6" fill="#2e2c38" stroke="#111" stroke-width="2"/><rect x="88" y="48" width="64" height="9" fill="#c8413a"/></g>
    <g class="gavel"><rect x="168" y="196" width="10" height="64" rx="4" fill="#8a5a2b" stroke="#4b2f12" stroke-width="2" transform="rotate(-30 173 228)"/><rect x="176" y="168" width="44" height="24" rx="6" fill="#a8733d" stroke="#4b2f12" stroke-width="2.5" transform="rotate(-30 198 180)"/></g>
  </svg>`;
}

const SKIN = ['#f3c9a8', '#d9a07a', '#a8704a', '#f0d3b6', '#7c4f32', '#e8b48e', '#c48a62', '#f6dcc4'];

function hat(i: number, c: string): string {
  switch (i % 8) {
    case 0: return `<path d="M20 34Q24 14 52 16Q78 18 78 30Q60 26 20 34Z" fill="#2d2d3a"/><circle cx="58" cy="15" r="3" fill="#2d2d3a"/>`; // beret
    case 1: return `<path d="M22 34Q24 12 50 12Q76 12 78 34Z" fill="${c}"/><path d="M50 32Q72 30 92 36Q74 40 50 36Z" fill="${c}" stroke="#0003" stroke-width="1.5"/><circle cx="50" cy="12" r="3" fill="#fff8"/>`; // ball cap
    case 2: return `<circle cx="50" cy="8" r="12" fill="#5a3a22"/><path d="M22 34Q26 16 50 16Q74 16 78 34Q64 24 50 24Q36 24 22 34Z" fill="#5a3a22"/>`; // top bun
    case 3: return `<path d="M40 30L44 4L50 22L54 2L58 22L64 6L62 30Z" fill="${c}"/>`; // mohawk
    case 4: return `<path d="M30 30Q30 6 50 6Q70 6 70 30Z" fill="#3a2b22"/><rect x="18" y="28" width="64" height="7" rx="3.5" fill="#3a2b22"/><rect x="30" y="24" width="40" height="5" fill="#b33"/>`; // bowler
    case 5: return `<path d="M24 34Q24 8 50 8Q76 8 76 34Z" fill="${c}"/><path d="M24 30h52" stroke="#fff" stroke-width="5"/><circle cx="50" cy="4" r="7" fill="#fff"/>`; // bobble hat
    case 6: return `${[22, 32, 42, 52, 62, 72, 78].map((x, k) => `<circle cx="${x}" cy="${k % 2 ? 18 : 24}" r="9" fill="#2b1d14"/>`).join('')}`; // curls
    default: return `<path d="M22 30Q50 22 78 30L78 37Q50 29 22 37Z" fill="${c}"/><path d="M78 32l10-6v12z" fill="${c}"/>`; // headband
  }
}

/** A townsperson's head (chips, lists). */
export function headSvg(i: number): string {
  const c = AV_COLORS[i % 8]!;
  const skin = SKIN[i % 8]!;
  return `<svg viewBox="0 -4 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="34" fill="${skin}" stroke="#2a2633" stroke-width="3"/>
    <ellipse cx="38" cy="50" rx="4" ry="5.5" fill="#2a2633"/><ellipse cx="62" cy="50" rx="4" ry="5.5" fill="#2a2633"/>
    <ellipse cx="31" cy="62" rx="6" ry="4" fill="#e88" opacity=".45"/><ellipse cx="69" cy="62" rx="6" ry="4" fill="#e88" opacity=".45"/>
    <path d="M40 66Q50 74 60 66" stroke="#2a2633" stroke-width="3" fill="none" stroke-linecap="round"/>
    ${hat(i, c)}
  </svg>`;
}

/** A full townsperson for the hall floor: legs swing while `.run`, arms wave while `.cheer`. */
export function runnerSvg(i: number): string {
  const c = AV_COLORS[i % 8]!;
  return `<svg class="runner-svg" viewBox="0 0 100 170" aria-hidden="true">
    <g class="legs"><path class="leg l" d="M42 128L38 162" stroke="#2a2633" stroke-width="8" stroke-linecap="round"/><path class="leg r" d="M58 128L62 162" stroke="#2a2633" stroke-width="8" stroke-linecap="round"/></g>
    <g class="arms"><path class="arm l" d="M28 100L14 122" stroke="${c}" stroke-width="9" stroke-linecap="round"/><path class="arm r" d="M72 100L86 122" stroke="${c}" stroke-width="9" stroke-linecap="round"/></g>
    <path d="M26 132Q24 96 50 92Q76 96 74 132Z" fill="${c}" stroke="#2a2633" stroke-width="3"/>
    <g transform="translate(10 14) scale(.8)">${headSvg(i).replace(/^<svg[^>]*>|<\/svg>$/g, '')}</g>
  </svg>`;
}

export function avatarHtml(p: Pick<MsPlayer, 'avatar'> | undefined, cls = ''): string {
  return `<span class="av ${cls}">${headSvg(p?.avatar ?? 0)}</span>`;
}

export function logoHtml(size: 'big' | 'mid' | 'small' = 'big'): string {
  return `<div class="ms-logo ${size}"><span class="w1">Motion</span><span class="w2">Sickness</span><span class="sub">A town hall debate</span></div>`;
}

/** Round timer: `#arc` dash offset and `#tleft` text are driven by the screen's frame loop. */
export function timerHtml(): string {
  return `<div class="timer"><svg viewBox="0 0 70 70"><circle cx="35" cy="35" r="30" class="tbg"/><circle id="arc" cx="35" cy="35" r="30" class="tfg" stroke-dasharray="188.5" stroke-dashoffset="0" transform="rotate(-90 35 35)"/></svg><b id="tleft"></b></div>`;
}
