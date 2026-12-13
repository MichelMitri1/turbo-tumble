/**
 * Dead Wrong drawings, all original: Mister Stitches (a lacquered ventriloquist dummy with a hinged
 * jaw), eight battered plush-toy contestants and their bedsheet ghosts, the Wheel of Misfortune,
 * cards, cups and bulbs. Everything is inline SVG so it scales to any screen.
 */
import { AV_COLORS, type DwPlayer, type Slice } from './protocol';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Mister Stitches. `.jaw` drops while he talks (CSS), `.pupil`s glance around. */
export function hostSvg(): string {
  const skin = '#f0dcc0', shade = '#d8b994', lip = '#8e2330', ink = '#1b1416';
  const xs = (x: number, y: number, r = 4) => `<path d="M${x - r} ${y - r}L${x + r} ${y + r}M${x + r} ${y - r}L${x - r} ${y + r}" />`;
  return `<svg class="host" viewBox="0 0 240 300" aria-hidden="true">
    <path d="M22 300C24 262 66 244 120 244C174 244 216 262 218 300Z" fill="#2b1b2e" stroke="#120a14" stroke-width="3"/>
    <path d="M70 252L120 300L170 252" fill="none" stroke="#4a2f4f" stroke-width="4"/>
    <path d="M92 246L120 266L148 246Z" fill="#efe6d6"/>
    <g fill="#a81c2c" stroke="#5c0f18" stroke-width="2"><path d="M120 262L96 250L96 276Z"/><path d="M120 262L144 250L144 276Z"/><circle cx="120" cy="263" r="6"/></g>
    <rect x="90" y="184" width="60" height="54" rx="6" fill="#2a070c"/>
    <rect x="98" y="186" width="44" height="7" rx="2" fill="#efe6d6"/>
    <path d="M45 140C45 80 80 60 120 60C160 60 195 80 195 140C195 182 180 214 152 228L152 190L88 190L88 228C60 214 45 182 45 140Z" fill="${skin}" stroke="${shade}" stroke-width="3"/>
    <path d="M48 128C46 80 82 58 120 58C160 58 196 80 192 128C182 98 160 86 132 88C140 80 118 76 100 86C80 90 58 102 48 128Z" fill="${ink}"/>
    <path d="M70 88C84 76 100 72 112 74" fill="none" stroke="#4b3a44" stroke-width="3" stroke-linecap="round"/>
    <g stroke="${ink}" stroke-width="5" stroke-linecap="round" fill="none"><path d="M68 106Q88 92 106 102"/><path d="M134 102Q152 92 172 106"/></g>
    <g class="eyes">
      <ellipse cx="90" cy="128" rx="17" ry="14" fill="#fbf6ee" stroke="${shade}" stroke-width="2"/>
      <ellipse cx="150" cy="128" rx="17" ry="14" fill="#fbf6ee" stroke="${shade}" stroke-width="2"/>
      <g class="pupil"><circle cx="90" cy="130" r="8" fill="#2a1a14"/><circle cx="150" cy="130" r="8" fill="#2a1a14"/><circle cx="93" cy="127" r="2.6" fill="#fff"/><circle cx="153" cy="127" r="2.6" fill="#fff"/></g>
      <path class="lid" d="M71 129Q90 106 109 129Q90 119 71 129Z" fill="${shade}" stroke="${ink}" stroke-width="2"/>
      <path class="lid" d="M131 129Q150 106 169 129Q150 119 131 129Z" fill="${shade}" stroke="${ink}" stroke-width="2"/>
    </g>
    <path d="M120 138Q112 160 120 164Q128 163 125 158" fill="none" stroke="#b88d68" stroke-width="3" stroke-linecap="round"/>
    <circle cx="72" cy="168" r="14" fill="#d9606a" opacity=".5"/><circle cx="168" cy="168" r="14" fill="#d9606a" opacity=".5"/>
    <path d="M90 187Q120 180 150 187" fill="none" stroke="${lip}" stroke-width="6" stroke-linecap="round"/>
    <g stroke="#3a2a2e" stroke-width="2.4" stroke-linecap="round" fill="none"><path d="M150 92L184 150"/>${xs(156, 104)}${xs(164, 118)}${xs(172, 132)}${xs(180, 145, 3.5)}</g>
    <path d="M60 176L70 186L66 198" fill="none" stroke="#a88b6e" stroke-width="1.5"/>
    <g class="jaw">
      <path d="M88 190L152 190L152 228C145 240 132 247 120 247C108 247 95 240 88 228Z" fill="${skin}" stroke="${shade}" stroke-width="3"/>
      <path d="M97 196Q120 207 143 196" fill="none" stroke="${lip}" stroke-width="5" stroke-linecap="round"/>
      <path d="M88 190L88 230M152 190L152 230" stroke="#6b4a3a" stroke-width="2.5"/>
      <circle cx="120" cy="232" r="3" fill="${shade}"/>
    </g>
    <g transform="rotate(-7 120 66)">
      <ellipse cx="120" cy="66" rx="74" ry="11" fill="#151015" stroke="#000" stroke-width="2"/>
      <path d="M78 64L82 4Q120 -4 158 4L162 64Z" fill="#1d151d" stroke="#000" stroke-width="2"/>
      <rect x="80" y="44" width="80" height="13" fill="#8e2330"/>
      <g stroke="#efe6d6" stroke-width="2">${[88, 100, 112, 124, 136, 148].map((x) => `<path d="M${x} 47l6 7M${x + 6} 47l-6 7"/>`).join('')}</g>
      <path d="M96 10Q100 30 98 40" stroke="#3a2a3a" stroke-width="3" fill="none"/>
    </g>
  </svg>`;
}

/** The eight plush contestants. `i` picks the toy; colour comes from AV_COLORS. */
export function plushSvg(i: number): string {
  const c = AV_COLORS[i % 8]!, d = 'rgba(30,10,16,.75)', lt = 'rgba(255,240,220,.55)';
  let back = '', front = '', head = `<ellipse cx="50" cy="56" rx="33" ry="31" fill="${c}" stroke="${d}" stroke-width="2.5"/>`;
  let ey = 52, mouth = `<path d="M37 72l5 4 5-4 5 4 5-4 5 4" fill="none" stroke="${d}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
  let exl = 38, exr = 62;
  switch (i % 8) {
    case 0: // Teddy
      back = `<circle cx="23" cy="31" r="13" fill="${c}" stroke="${d}" stroke-width="2.5"/><circle cx="77" cy="31" r="13" fill="${c}" stroke="${d}" stroke-width="2.5"/><circle cx="23" cy="31" r="6" fill="${lt}"/><circle cx="77" cy="31" r="6" fill="${lt}"/>`;
      front = `<ellipse cx="50" cy="69" rx="14" ry="10" fill="${lt}"/><path d="M45 63h10l-5 6z" fill="${d}"/>`;
      mouth = `<path d="M43 74q7 5 14 0" fill="none" stroke="${d}" stroke-width="2.2"/>`;
      break;
    case 1: // Bun
      back = `<ellipse cx="36" cy="16" rx="8" ry="22" transform="rotate(-8 36 16)" fill="${c}" stroke="${d}" stroke-width="2.5"/><ellipse cx="36" cy="18" rx="3.5" ry="14" transform="rotate(-8 36 18)" fill="#e9a3b0"/>
        <ellipse cx="80" cy="26" rx="8" ry="20" transform="rotate(62 80 26)" fill="${c}" stroke="${d}" stroke-width="2.5"/><path d="M90 18l4 3-3 2 4 3" stroke="${d}" stroke-width="1.6" fill="none"/>`;
      front = `<path d="M47 62h6l-3 4z" fill="#e9a3b0"/><path d="M50 66v4" stroke="${d}" stroke-width="2"/>`;
      break;
    case 2: // Kitty
      back = `<path d="M20 44L26 10L48 28Z" fill="${c}" stroke="${d}" stroke-width="2.5" stroke-linejoin="round"/><path d="M80 44L74 10L52 28Z" fill="${c}" stroke="${d}" stroke-width="2.5" stroke-linejoin="round"/><path d="M27 36L29 20L40 29Z" fill="#e9a3b0"/>`;
      front = `<path d="M47 63h6l-3 4z" fill="#e9a3b0"/><g stroke="${d}" stroke-width="1.4"><path d="M18 62l16 2M18 69l16-1M82 62l-16 2M82 69l-16-1"/></g>`;
      break;
    case 3: // Croaker
      back = `<circle cx="32" cy="32" r="13" fill="${c}" stroke="${d}" stroke-width="2.5"/><circle cx="68" cy="32" r="13" fill="${c}" stroke="${d}" stroke-width="2.5"/>`;
      ey = 33; exl = 32; exr = 68;
      mouth = `<path d="M26 64q24 18 48 0" fill="none" stroke="${d}" stroke-width="2.4"/><g stroke="${d}" stroke-width="1.6"><path d="M34 69l-2 4M42 72l-1 4M50 73v4M58 72l1 4M66 69l2 4"/></g>`;
      break;
    case 4: // Hoot
      back = `<path d="M22 36L20 12L40 28Z" fill="${c}" stroke="${d}" stroke-width="2.5" stroke-linejoin="round"/><path d="M78 36L80 12L60 28Z" fill="${c}" stroke="${d}" stroke-width="2.5" stroke-linejoin="round"/>`;
      front = `<circle cx="36" cy="50" r="13" fill="${lt}"/><circle cx="64" cy="50" r="13" fill="${lt}"/><path d="M45 60h10l-5 10z" fill="#e0a13a" stroke="${d}" stroke-width="1.5"/>`;
      ey = 50; exl = 36; exr = 64;
      mouth = `<g stroke="${d}" stroke-width="1.6" fill="none"><path d="M30 76q5 3 10 0M60 76q5 3 10 0"/></g>`;
      break;
    case 5: // Monk
      back = `<circle cx="16" cy="56" r="11" fill="${c}" stroke="${d}" stroke-width="2.5"/><circle cx="84" cy="56" r="11" fill="${c}" stroke="${d}" stroke-width="2.5"/><circle cx="16" cy="56" r="5" fill="#e6c49a"/><circle cx="84" cy="56" r="5" fill="#e6c49a"/>`;
      front = `<path d="M50 40C30 36 24 52 30 60C24 72 34 84 50 84C66 84 76 72 70 60C76 52 70 36 50 40Z" fill="#e6c49a" stroke="${d}" stroke-width="1.5"/><g fill="${d}"><circle cx="46" cy="64" r="1.8"/><circle cx="54" cy="64" r="1.8"/></g>`;
      break;
    case 6: // Squid
      head = `<g fill="${c}" stroke="${d}" stroke-width="2.5" stroke-linecap="round">${[24, 38, 50, 62, 76].map((x, k) => `<path d="M${x} 70q${k % 2 ? 6 : -6} 12 0 22" fill="none" stroke="${c}" stroke-width="8"/>`).join('')}<path d="M18 62C14 26 34 8 50 8C66 8 86 26 82 62C82 74 18 74 18 62Z"/></g>
        <g stroke="${d}" stroke-width="2" fill="none">${[24, 38, 50, 62, 76].map((x, k) => `<path d="M${x - 4} 72q${k % 2 ? 6 : -6} 12 0 22M${x + 4} 72q${k % 2 ? 6 : -6} 12 0 22"/>`).join('')}</g>`;
      ey = 46;
      mouth = `<path d="M42 60q8 6 16 0" fill="none" stroke="${d}" stroke-width="2.2"/>`;
      break;
    case 7: // Bones
      back = `<path d="M12 24l14 10M88 24l-14 10" stroke="${c}" stroke-width="8" stroke-linecap="round"/><circle cx="11" cy="21" r="5" fill="${c}"/><circle cx="89" cy="21" r="5" fill="${c}"/>`;
      mouth = `<rect x="36" y="66" width="28" height="12" rx="3" fill="#2a1a1e"/><g stroke="${c}" stroke-width="2"><path d="M43 66v12M50 66v12M57 66v12M36 72h28"/></g>`;
      front = `<path d="M47 60l3-6 3 6z" fill="#2a1a1e"/><path d="M70 32l-6 8 4 5" fill="none" stroke="${d}" stroke-width="1.5"/>`;
      break;
  }
  const button = `<g><circle cx="${exl}" cy="${ey}" r="7.5" fill="#1a1418" stroke="#000" stroke-width="1"/><g fill="#5b4a55"><circle cx="${exl - 2.4}" cy="${ey - 2.4}" r="1.4"/><circle cx="${exl + 2.4}" cy="${ey - 2.4}" r="1.4"/><circle cx="${exl - 2.4}" cy="${ey + 2.4}" r="1.4"/><circle cx="${exl + 2.4}" cy="${ey + 2.4}" r="1.4"/></g><path d="M${exl - 2.4} ${ey - 2.4}L${exl + 2.4} ${ey + 2.4}M${exl + 2.4} ${ey - 2.4}L${exl - 2.4} ${ey + 2.4}" stroke="#c9b9a0" stroke-width=".9"/></g>`;
  const xeye = `<path d="M${exr - 6} ${ey - 6}L${exr + 6} ${ey + 6}M${exr + 6} ${ey - 6}L${exr - 6} ${ey + 6}" stroke="#1a1418" stroke-width="3.2" stroke-linecap="round"/>`;
  const seam = i % 8 === 6 ? '' : `<path d="M50 26V86" stroke="${d}" stroke-width="1.6" stroke-dasharray="3 3" opacity=".55"/>`;
  const patch = `<rect x="56" y="70" width="14" height="11" rx="2" transform="rotate(14 63 75)" fill="${lt}" stroke="${d}" stroke-width="1.2" stroke-dasharray="2 2"/>`;
  return `<svg class="plush" viewBox="0 0 100 100" aria-hidden="true">${back}${head}${seam}${i % 3 === 1 ? patch : ''}${front}${button}${xeye}${mouth}</svg>`;
}

/** A plush's ghost: a bedsheet in their colour's tint, with their ears poking up. */
export function ghostSvg(i: number): string {
  const c = AV_COLORS[i % 8]!;
  const ears = [
    `<circle cx="28" cy="22" r="9"/><circle cx="72" cy="22" r="9"/>`,
    `<ellipse cx="38" cy="10" rx="6" ry="16"/><ellipse cx="66" cy="14" rx="6" ry="14" transform="rotate(40 66 14)"/>`,
    `<path d="M24 34L28 6L46 22Z"/><path d="M76 34L72 6L54 22Z"/>`,
    `<circle cx="34" cy="20" r="10"/><circle cx="66" cy="20" r="10"/>`,
    `<path d="M26 30L24 6L42 22Z"/><path d="M74 30L76 6L58 22Z"/>`,
    `<circle cx="18" cy="44" r="9"/><circle cx="82" cy="44" r="9"/>`,
    ``,
    `<circle cx="16" cy="22" r="5"/><circle cx="84" cy="22" r="5"/>`,
  ][i % 8];
  return `<svg class="ghosty" viewBox="0 0 100 100" aria-hidden="true">
    <g fill="#e8e4f4" stroke="${c}" stroke-width="2.5" opacity=".9">${ears}</g>
    <path d="M18 94L18 46C18 20 34 8 50 8C66 8 82 20 82 46L82 94L72 86L61 94L50 86L39 94L28 86Z" fill="#ece8f6" stroke="${c}" stroke-width="3" stroke-linejoin="round"/>
    <path d="M18 94L18 46C18 20 34 8 50 8C66 8 82 20 82 46L82 94L72 86L61 94L50 86L39 94L28 86Z" fill="${c}" opacity=".22"/>
    <ellipse cx="38" cy="44" rx="7" ry="10" fill="#1c1024"/><ellipse cx="62" cy="44" rx="7" ry="10" fill="#1c1024"/>
    <ellipse cx="50" cy="64" rx="6" ry="8" fill="#1c1024"/>
  </svg>`;
}

/** A player's face: plush if alive, ghost if not. */
export function avatarHtml(p: Pick<DwPlayer, 'avatar' | 'alive'> | undefined, cls = ''): string {
  if (!p) return `<span class="av ${cls}"></span>`;
  return `<span class="av ${p.alive ? '' : 'is-ghost'} ${cls}">${p.alive ? plushSvg(p.avatar) : ghostSvg(p.avatar)}</span>`;
}

export function logoHtml(cls = ''): string {
  return `<div class="dw-logo ${cls}"><span class="w1">Dead</span><span class="w2">Wr<b>o</b>ng</span></div>`;
}

/** Marquee bulbs around a box (two chasing rings of light, drawn in CSS). */
export function bulbs(_n = 24): string {
  return `<div class="bulbs"></div>`;
}

const SL_FILL: Record<Slice, string> = { safe: '#efe2c8', dead: '#140b10', cash: '#e2b341' };
/** The Wheel of Misfortune. Slice i runs clockwise from the top; spin the `.spinner` group. */
export function wheelSvg(slices: Slice[]): string {
  const n = slices.length, r = 190;
  const pt = (t: number, rr: number) => `${(200 + rr * Math.sin(t * 2 * Math.PI)).toFixed(1)} ${(200 - rr * Math.cos(t * 2 * Math.PI)).toFixed(1)}`;
  const wedges = slices.map((s, i) => {
    const a0 = i / n, a1 = (i + 1) / n, mid = (i + 0.5) / n;
    const fill = s === 'safe' ? (i % 2 ? '#efe2c8' : '#a81c2c') : SL_FILL[s];
    const label = s === 'dead' ? '☠' : s === 'cash' ? '$' : '';
    const [lx, ly] = pt(mid, r * 0.72).split(' ');
    return `<path d="M200 200L${pt(a0, r)}A${r} ${r} 0 0 1 ${pt(a1, r)}Z" fill="${fill}" stroke="#2a0f14" stroke-width="3"/>
      ${label ? `<text x="${lx}" y="${ly}" transform="rotate(${mid * 360} ${lx} ${ly})" text-anchor="middle" dominant-baseline="central" font-size="44" fill="${s === 'dead' ? '#e9e2d2' : '#3a1a08'}" font-family="Creepster, serif">${label}</text>` : ''}`;
  }).join('');
  const studs = Array.from({ length: n * 2 }, (_, i) => `<circle cx="${pt(i / (n * 2), r + 8).split(' ')[0]}" cy="${pt(i / (n * 2), r + 8).split(' ')[1]}" r="5" class="stud" style="--i:${i}"/>`).join('');
  return `<svg class="wheel" viewBox="-10 -30 420 440" aria-hidden="true">
    <circle cx="200" cy="200" r="${r + 16}" fill="#3a1218" stroke="#120609" stroke-width="5"/>
    <g class="spinner" style="transform-origin:200px 200px">${wedges}<circle cx="200" cy="200" r="34" fill="#2b1b2e" stroke="#e2b341" stroke-width="5"/><text x="200" y="202" text-anchor="middle" dominant-baseline="central" font-size="34">🪡</text></g>
    <g fill="#ffd98a">${studs}</g>
    <path d="M200 30L182 -6L218 -6Z" fill="#e2b341" stroke="#3a1a08" stroke-width="4" stroke-linejoin="round"/>
  </svg>`;
}

const RANK = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUIT = ['☾', '✶', '⚰', '♆'];
export function cardHtml(v: number | null, i = 0, cls = ''): string {
  if (v === null) return `<div class="card back ${cls}"><span>?</span></div>`;
  const s = SUIT[(v + i) % 4];
  return `<div class="card ${cls}"><b class="tl">${RANK[v]}<small>${s}</small></b><span class="mid">${RANK[v]}</span><b class="br">${RANK[v]}<small>${s}</small></b></div>`;
}

export function cupSvg(n: number, poisoned = false): string {
  return `<svg class="cup ${poisoned ? 'bad' : ''}" viewBox="0 0 80 110" aria-hidden="true">
    <path d="M10 8H70Q70 52 40 60Q10 52 10 8Z" fill="#c9b37a" stroke="#4a3412" stroke-width="3"/>
    <path d="M14 16H66Q64 46 40 52Q16 46 14 16Z" fill="${poisoned ? '#5ee05a' : '#6a0f1c'}"/>
    ${poisoned ? '<circle cx="30" cy="26" r="3" fill="#b8ff9c"/><circle cx="48" cy="20" r="2" fill="#b8ff9c"/>' : ''}
    <path d="M36 60V92H44V60Z" fill="#b39a5c" stroke="#4a3412" stroke-width="3"/>
    <ellipse cx="40" cy="96" rx="22" ry="7" fill="#c9b37a" stroke="#4a3412" stroke-width="3"/>
    <text x="40" y="38" text-anchor="middle" font-family="Creepster, serif" font-size="24" fill="#f3e6c4">${n + 1}</text>
  </svg>`;
}

export const BULB_COLORS = ['#ff4a4a', '#59e36a', '#ffc94a', '#b06bff'];
export const BULB_NAMES = ['Red', 'Green', 'Gold', 'Violet'];

export const money = (n: number) => `$${n.toLocaleString()}`;
