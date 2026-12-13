/**
 * Spinnacle drawings, all original: the Grand Gyro (a vain, mustachioed game-show wheel whose face
 * stays upright in the hub while the wheel turns around it), the main wheel with its wedges and
 * players' slices, the smaller Winner / Answer / Rainbow wheels, and eight "planet buddy" avatars.
 */
import { AV_COLORS, SP_WEDGES, type SpPlayer, type Wedge } from './protocol';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const money = (n: number) => Math.round(n).toLocaleString();

const P = (r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return [r * Math.sin(a), -r * Math.cos(a)] as const;
};
const f = (n: number) => n.toFixed(1);
function wedgePath(r0: number, r1: number, a0: number, a1: number): string {
  const [x0, y0] = P(r1, a0), [x1, y1] = P(r1, a1), [x2, y2] = P(r0, a1), [x3, y3] = P(r0, a0);
  const big = a1 - a0 > 180 ? 1 : 0;
  return `M${f(x3)} ${f(y3)}L${f(x0)} ${f(y0)}A${r1} ${r1} 0 ${big} 1 ${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}A${r0} ${r0} 0 ${big} 0 ${f(x3)} ${f(y3)}Z`;
}

/** The Gyro's face: `.lid` blinks, `.jaw` opens while he talks, `.brow` lifts. */
export function faceSvg(r = 78): string {
  const s = r / 78;
  return `<g class="gyro-face" transform="scale(${s})">
    <circle r="78" fill="url(#hubg)" stroke="#7a4a00" stroke-width="5"/>
    <circle r="66" fill="none" stroke="#ffe9a8" stroke-width="2" opacity=".6"/>
    ${Array.from({ length: 12 }, (_, i) => { const [x, y] = P(72, i * 30); return `<circle cx="${f(x)}" cy="${f(y)}" r="2.6" fill="#7a4a00"/>`; }).join('')}
    <g class="brow"><path d="M-46 -30Q-30 -44 -12 -34" stroke="#3b2200" stroke-width="7" fill="none" stroke-linecap="round"/><path d="M46 -30Q30 -44 12 -34" stroke="#3b2200" stroke-width="7" fill="none" stroke-linecap="round"/></g>
    <g class="eyes">
      <ellipse cx="-27" cy="-12" rx="15" ry="17" fill="#fff8e8" stroke="#3b2200" stroke-width="3"/>
      <ellipse cx="27" cy="-12" rx="15" ry="17" fill="#fff8e8" stroke="#3b2200" stroke-width="3"/>
      <g class="pupils"><circle cx="-24" cy="-9" r="7" fill="#1a0f2e"/><circle cx="30" cy="-9" r="7" fill="#1a0f2e"/><circle cx="-21" cy="-12" r="2.4" fill="#fff"/><circle cx="33" cy="-12" r="2.4" fill="#fff"/></g>
      <g class="lid"><ellipse cx="-27" cy="-12" rx="16" ry="18" fill="#e8a91c"/><ellipse cx="27" cy="-12" rx="16" ry="18" fill="#e8a91c"/></g>
    </g>
    <g class="jaw"><path d="M-20 30Q0 34 20 30Q16 52 0 54Q-16 52 -20 30Z" fill="#5a1030" stroke="#3b2200" stroke-width="3"/><path d="M-10 46Q0 42 10 46Q6 52 0 52Q-6 52 -10 46Z" fill="#ff6b8b"/></g>
    <path class="stache" d="M0 18C-10 12 -26 14 -34 22C-42 30 -56 30 -62 20C-58 36 -40 42 -26 34C-16 28 -6 28 0 30C6 28 16 28 26 34C40 42 58 36 62 20C56 30 42 30 34 22C26 14 10 12 0 18Z" fill="#3b2200"/>
    <ellipse cx="0" cy="12" rx="9" ry="7" fill="#d98e10"/>
  </g>`;
}

const DEFS = `<defs>
  <radialGradient id="hubg" cx="40%" cy="35%" r="75%"><stop offset="0" stop-color="#fff2b8"/><stop offset=".5" stop-color="#ffc93c"/><stop offset="1" stop-color="#d98e10"/></radialGradient>
  <linearGradient id="rimg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe9a8"/><stop offset=".5" stop-color="#e8a91c"/><stop offset="1" stop-color="#a86a00"/></linearGradient>
  <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4"/></filter>
</defs>`;

const KIND_FILL: Record<string, [string, string]> = {
  x2: ['#ffd23f', '#3b2200'],
  share: ['#2ec4b6', '#08302c'],
  crowd: ['#e0399a', '#fff4e0'],
  skull: ['#14091f', '#f4e9ff'],
};
const OPEN = ['#3a1a6a', '#4b2390'];

function kindLabel(w: Wedge, players: SpPlayer[]): string {
  if (w.kind === 'x2') return '×2';
  if (w.kind === 'share') return 'SHARE';
  if (w.kind === 'crowd') return 'CROWD';
  if (w.kind === 'skull') return '☠';
  if (w.kind === 'power') return `⚡ ${(players.find((p) => p.id === w.owner)?.name ?? '').slice(0, 7).toUpperCase()}`;
  return '';
}

/**
 * The main wheel. `rot` is the rotating group (set its transform to turn it); the pointer and the
 * Gyro's face stay put. `pick` marks the wedges as tappable (data-w) on a phone.
 */
export function wheelSvg(wheel: Wedge[], players: SpPlayer[], o: { face?: boolean; pick?: boolean; mine?: string; hi?: number; hidden?: boolean } = {}): string {
  const n = wheel.length || SP_WEDGES;
  const d = 360 / n;
  const color = (id: string) => AV_COLORS[players.find((p) => p.id === id)?.avatar ?? 0] ?? '#fff';
  const wedges = wheel.map((w, i) => {
    const a0 = i * d, a1 = (i + 1) * d, mid = a0 + d / 2;
    const owner = w.kind === 'power' ? color(w.owner ?? '') : '';
    const [fill, ink] = w.kind === 'power' ? [owner, '#1a0f2e'] : KIND_FILL[w.kind] ?? [OPEN[i % 2]!, '#fff4e0'];
    const label = kindLabel(w, players);
    const [lx, ly] = P(w.kind === 'power' ? 206 : 232, mid);
    const text = label ? `<text x="${f(lx)}" y="${f(ly)}" transform="rotate(${f(mid)} ${f(lx)} ${f(ly)})" fill="${ink}" class="wl ${w.kind}">${esc(label)}</text>` : '';
    const ids = Object.keys(w.slices);
    const step = ids.length > 5 ? 19 : 25;
    const chips = ids.map((id, k) => {
      const [cx, cy] = P(200 - k * step, mid);
      const c = w.slices[id]!;
      return `<g class="chip ${id === o.mine ? 'mine' : ''}"><circle cx="${f(cx)}" cy="${f(cy)}" r="${ids.length > 5 ? 9.5 : 12}" fill="${color(id)}" stroke="#1a0f2e" stroke-width="2.5"/>${c > 1 ? `<text x="${f(cx)}" y="${f(cy + 4.5)}" class="cn">${c}</text>` : ''}</g>`;
    }).join('');
    return `<g class="wedge k-${w.kind} ${o.hi === i ? 'hi' : ''}" data-w="${i}"><path d="${wedgePath(84, 262, a0, a1)}" fill="${fill}" stroke="#ffe9a8" stroke-width="2"/>${text}${chips}</g>`;
  }).join('');
  const bulbs = Array.from({ length: 32 }, (_, i) => { const [x, y] = P(276, i * 11.25 + 5.6); return `<circle class="bulb" style="--i:${i}" cx="${f(x)}" cy="${f(y)}" r="5"/>`; }).join('');
  return `<svg class="wheel ${o.pick ? 'pick' : ''}" viewBox="-310 -330 620 640" aria-hidden="true">${DEFS}
    <circle r="296" fill="#1a0f2e" opacity=".55" transform="translate(0 10)" filter="url(#glow)"/>
    <g class="rot">
      <circle r="290" fill="url(#rimg)" stroke="#7a4a00" stroke-width="4"/>
      <circle r="264" fill="#1a0f2e"/>
      ${wedges}
      ${bulbs}
    </g>
    ${o.face === false ? '<circle r="84" fill="url(#hubg)" stroke="#7a4a00" stroke-width="5"/>' : faceSvg(82)}
    <g class="pointer"><path d="M0 -258L-24 -318H24Z" fill="#fff4e0" stroke="#7a4a00" stroke-width="4" stroke-linejoin="round"/><circle cy="-306" r="7" fill="#e0399a"/></g>
  </svg>`;
}

/** A smaller wheel of labelled slots (Winner, Answer, Rainbow). */
export function slotWheelSvg(labels: string[], fills: string[], inks: string[] = [], o: { face?: boolean } = {}): string {
  const n = labels.length;
  const d = 360 / n;
  const wedges = labels.map((l, i) => {
    const a0 = i * d, a1 = (i + 1) * d, mid = a0 + d / 2;
    const [lx, ly] = P(178, mid);
    const fs = l === '☠' ? 54 : l.length > 12 ? 15 : l.length > 7 ? 19 : 26;
    return `<g class="slot" data-w="${i}"><path d="${wedgePath(74, 262, a0, a1)}" fill="${fills[i % fills.length]}" stroke="#ffe9a8" stroke-width="2.5"/><text x="${f(lx)}" y="${f(ly)}" transform="rotate(${f(mid + 90)} ${f(lx)} ${f(ly)})" fill="${inks[i % Math.max(1, inks.length)] ?? '#fff4e0'}" style="font-size:${fs}px" class="sl">${esc(l)}</text></g>`;
  }).join('');
  const bulbs = Array.from({ length: 24 }, (_, i) => { const [x, y] = P(276, i * 15 + 7.5); return `<circle class="bulb" style="--i:${i}" cx="${f(x)}" cy="${f(y)}" r="5"/>`; }).join('');
  return `<svg class="wheel slots" viewBox="-310 -330 620 640" aria-hidden="true">${DEFS}
    <g class="rot"><circle r="290" fill="url(#rimg)" stroke="#7a4a00" stroke-width="4"/><circle r="264" fill="#1a0f2e"/>${wedges}${bulbs}</g>
    ${o.face ? faceSvg(72) : '<circle r="74" fill="url(#hubg)" stroke="#7a4a00" stroke-width="5"/>'}
    <g class="pointer"><path d="M0 -258L-24 -318H24Z" fill="#fff4e0" stroke="#7a4a00" stroke-width="4" stroke-linejoin="round"/><circle cy="-306" r="7" fill="#e0399a"/></g>
  </svg>`;
}

/** The Gyro on his own (question time): a slowly turning decorative wheel around his face. */
export function gyroSvg(): string {
  const n = 12, d = 30;
  const fills = ['#e0399a', '#ffd23f', '#2ec4b6', '#ff8a3d', '#7c5cff', '#5fd68a'];
  const wedges = Array.from({ length: n }, (_, i) => `<path d="${wedgePath(70, 150, i * d, (i + 1) * d)}" fill="${fills[i % fills.length]}" stroke="#ffe9a8" stroke-width="2"/>`).join('');
  const bulbs = Array.from({ length: 18 }, (_, i) => { const [x, y] = P(162, i * 20); return `<circle class="bulb" style="--i:${i}" cx="${f(x)}" cy="${f(y)}" r="4"/>`; }).join('');
  return `<svg class="gyro" viewBox="-180 -180 360 360" aria-hidden="true">${DEFS}
    <g class="rot slow"><circle r="172" fill="url(#rimg)" stroke="#7a4a00" stroke-width="4"/><circle r="152" fill="#1a0f2e"/>${wedges}${bulbs}</g>
    ${faceSvg(76)}
  </svg>`;
}

/** Eight planet buddies. */
export function buddySvg(i: number): string {
  const c = AV_COLORS[i % 8]!;
  const acc = [
    `<path d="M-8 -40C-14 -54 -2 -60 0 -70C4 -60 16 -54 8 -40Z" fill="#ffb340" stroke="#1a0f2e" stroke-width="3"/>`, // flame
    `${[0, 1, 2, 3, 4].map((k) => `<ellipse cx="${-16 + k * 8}" cy="-42" rx="5" ry="10" transform="rotate(${-40 + k * 20} ${-16 + k * 8} -42)" fill="#fff4e0" stroke="#1a0f2e" stroke-width="2.5"/>`).join('')}`, // petals
    `${[0, 1, 2, 3, 4, 5, 6].map((k) => { const a = -90 + (k - 3) * 22; const r = (a * Math.PI) / 180; return `<path d="M${f(Math.cos(r) * 38)} ${f(Math.sin(r) * 38)}L${f(Math.cos(r) * 52)} ${f(Math.sin(r) * 52)}" stroke="#ffd23f" stroke-width="5" stroke-linecap="round"/>`; }).join('')}`, // rays
    `<path d="M0 -36C0 -50 6 -58 16 -62C14 -50 8 -44 0 -36Z" fill="#2f8f4e" stroke="#1a0f2e" stroke-width="3"/><path d="M0 -36C-2 -46 -10 -52 -18 -52C-14 -42 -8 -38 0 -36Z" fill="#3fb86a" stroke="#1a0f2e" stroke-width="3"/>`, // sprout
    `<path d="M-24 -34a10 10 0 0 1 14 -12a13 13 0 0 1 22 2a9 9 0 0 1 10 10z" fill="#fff" stroke="#1a0f2e" stroke-width="3"/>`, // cloud
    `<ellipse rx="54" ry="13" fill="none" stroke="#ffd23f" stroke-width="6" transform="rotate(-18)"/>`, // ring
    `<path d="M-10 -38L-18 -60M10 -38L18 -60" stroke="#1a0f2e" stroke-width="4"/><circle cx="-18" cy="-62" r="6" fill="#ffd23f" stroke="#1a0f2e" stroke-width="3"/><circle cx="18" cy="-62" r="6" fill="#ffd23f" stroke="#1a0f2e" stroke-width="3"/>`, // antennae
    `<path d="M0 -40L-22 -52V-28ZM0 -40L22 -52V-28Z" fill="#e0399a" stroke="#1a0f2e" stroke-width="3"/><circle cy="-40" r="5" fill="#ff7ec6" stroke="#1a0f2e" stroke-width="3"/>`, // bow
  ][i % 8]!;
  const ringBack = i % 8 === 5 ? `<path d="M-52 -4A54 13 -18 0 1 52 -30" transform="rotate(0)" fill="none" stroke="#c99a10" stroke-width="6"/>` : '';
  return `<svg class="buddy" viewBox="-60 -72 120 120" aria-hidden="true">${ringBack}
    <circle r="40" fill="${c}" stroke="#1a0f2e" stroke-width="4"/>
    <ellipse cx="-12" cy="-14" rx="10" ry="6" fill="#fff" opacity=".35" transform="rotate(-30 -12 -14)"/>
    <circle cx="-13" cy="-2" r="5.5" fill="#1a0f2e"/><circle cx="13" cy="-2" r="5.5" fill="#1a0f2e"/>
    <circle cx="-11" cy="-4" r="1.8" fill="#fff"/><circle cx="15" cy="-4" r="1.8" fill="#fff"/>
    <path d="M-11 12Q0 22 11 12" stroke="#1a0f2e" stroke-width="4" fill="none" stroke-linecap="round"/>
    <circle cx="-24" cy="9" r="5" fill="#ff7ec6" opacity=".55"/><circle cx="24" cy="9" r="5" fill="#ff7ec6" opacity=".55"/>
    ${acc}
  </svg>`;
}

export function avatarHtml(p: Pick<SpPlayer, 'avatar'>, cls = ''): string {
  return `<span class="av ${cls}" style="--c:${AV_COLORS[p.avatar % 8]}">${buddySvg(p.avatar)}</span>`;
}

export function logoHtml(size: 'big' | 'mid' | 'small' = 'mid'): string {
  return `<div class="sp-logo ${size}"><span class="rays"></span><span class="w">Spinn<span class="o">a</span>cle</span><span class="sub">the Grand Gyro’s trivia spectacular</span></div>`;
}

/** Little pie-slice icons for the hand count. */
export function slicesHtml(n: number, c: string): string {
  return Array.from({ length: n }, () => `<svg class="slc" viewBox="0 0 20 20"><path d="M10 18L2 4A16 16 0 0 1 18 4Z" fill="${c}" stroke="#1a0f2e" stroke-width="2" stroke-linejoin="round"/></svg>`).join('');
}
