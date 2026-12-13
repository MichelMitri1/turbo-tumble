/**
 * Bar Fight drawings, all original inline SVG: the eight Beatbots (appliance robots: boombox, jukebox,
 * toaster, vending machine, arcade cabinet, washing machine, microwave, fridge), Glitch the house MC
 * (a dented trash-can bot), DJ Static (a wood-panel CRT television in headphones behind the decks),
 * the midnight skyline with tonight's signs, and a neon timer ring.
 * Each robot's `.mouth` opens while it raps (CSS: `.bot.rap .mouth`).
 */
import { BOTS, type BfPlayer } from './protocol';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const pts = (n: number) => n.toLocaleString();

const INK = '#120a1e';

/** Screen-style face: glowing eyes (they blink) and a mouth that opens. */
function face(x: number, y: number, s: number, glow: string, kind = 0): string {
  const eye = (ex: number) => kind === 1
    ? `<rect x="${ex - 7}" y="-6" width="14" height="12" rx="3" fill="${glow}"/>`
    : kind === 2
      ? `<path d="M${ex - 8} 3Q${ex} -9 ${ex + 8} 3" fill="none" stroke="${glow}" stroke-width="5" stroke-linecap="round"/>`
      : `<circle cx="${ex}" cy="0" r="7" fill="${glow}"/><circle cx="${ex + 2}" cy="-2" r="2.4" fill="#fff"/>`;
  return `<g transform="translate(${x} ${y}) scale(${s})">
    <g class="eyes" style="filter:drop-shadow(0 0 4px ${glow})">${eye(-15)}${eye(15)}</g>
    <g class="mouth" style="transform-origin:0 20px"><rect x="-13" y="15" width="26" height="10" rx="5" fill="${INK}" stroke="${glow}" stroke-width="2.5"/><rect x="-9" y="17" width="18" height="3" rx="1.5" fill="#fff" opacity=".85"/></g>
  </g>`;
}

const legs = (c: string, y = 140, gap = 22) => `<g class="legs"><rect x="${60 - gap - 7}" y="${y}" width="14" height="16" rx="3" fill="#3a3550" stroke="${INK}" stroke-width="2.5"/><rect x="${60 + gap - 7}" y="${y}" width="14" height="16" rx="3" fill="#3a3550" stroke="${INK}" stroke-width="2.5"/><rect x="${60 - gap - 12}" y="${y + 12}" width="24" height="8" rx="4" fill="${c}" stroke="${INK}" stroke-width="2.5"/><rect x="${60 + gap - 12}" y="${y + 12}" width="24" height="8" rx="4" fill="${c}" stroke="${INK}" stroke-width="2.5"/></g>`;
const arms = (y: number, l = 16, r = 104) => `<g class="arm l"><path d="M${l} ${y}q-14 8 -12 26" fill="none" stroke="#3a3550" stroke-width="7" stroke-linecap="round"/><circle cx="${l - 12}" cy="${y + 28}" r="6" fill="#3a3550"/></g><g class="arm r"><path d="M${r} ${y}q14 -6 14 -24" fill="none" stroke="#3a3550" stroke-width="7" stroke-linecap="round"/><g transform="translate(${r + 14} ${y - 30})"><rect x="-4" y="0" width="8" height="18" rx="3" fill="#222"/><circle r="8" fill="#9aa0b0" stroke="${INK}" stroke-width="2"/><path d="M-6 -2h12M-6 2h12" stroke="#5a6070" stroke-width="1.5"/></g></g>`;

function body(i: number): string {
  const c = i === 8 ? '#8d99ae' : BOTS[i % 8]!.color;
  switch (i) {
    case 0: // Boombox: speaker eyes, a tape deck mouth.
      return `<path d="M34 34Q60 10 86 34" fill="none" stroke="#3a3550" stroke-width="7" stroke-linecap="round"/>
        <rect x="8" y="32" width="104" height="70" rx="12" fill="${c}" stroke="${INK}" stroke-width="3"/>
        <circle cx="32" cy="64" r="20" fill="#2b2238" stroke="${INK}" stroke-width="3"/><circle cx="88" cy="64" r="20" fill="#2b2238" stroke="${INK}" stroke-width="3"/>
        <circle class="woof" cx="32" cy="64" r="10" fill="#4a3d5e"/><circle class="woof" cx="88" cy="64" r="10" fill="#4a3d5e"/>
        <rect x="44" y="38" width="32" height="8" rx="2" fill="#fff8" />
        ${face(60, 60, 0.7, '#ffe066', 1)}
        <rect x="16" y="104" width="88" height="34" rx="8" fill="${c}" stroke="${INK}" stroke-width="3" opacity=".9"/><path d="M26 116h68M26 126h68" stroke="${INK}" stroke-width="2" opacity=".4"/>`;
    case 1: // Jukebox: arched top with bubble lights.
      return `<path d="M14 138V58Q14 14 60 14Q106 14 106 58V138Z" fill="${c}" stroke="${INK}" stroke-width="3"/>
        <path d="M24 60Q24 26 60 26Q96 26 96 60" fill="none" stroke="#ff4d6d" stroke-width="6"/><path d="M30 62Q30 34 60 34Q90 34 90 62" fill="none" stroke="#48cae4" stroke-width="5"/>
        <rect x="26" y="58" width="68" height="46" rx="10" fill="#1d1430" stroke="${INK}" stroke-width="3"/>
        ${face(60, 76, 0.8, '#ffd166', 0)}
        <g fill="#fff6" >${[0, 1, 2, 3, 4].map((k) => `<rect x="${30 + k * 13}" y="112" width="8" height="20" rx="3"/>`).join('')}</g>`;
    case 2: // Toaster: toast popping out of the slots.
      return `<g class="toast"><rect x="30" y="12" width="24" height="30" rx="6" fill="#e9b872" stroke="${INK}" stroke-width="2.5"/><rect x="66" y="16" width="24" height="26" rx="6" fill="#d9a05b" stroke="${INK}" stroke-width="2.5"/></g>
        <rect x="10" y="34" width="100" height="98" rx="26" fill="${c}" stroke="${INK}" stroke-width="3"/>
        <path d="M30 36h24M66 36h24" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
        <rect x="104" y="64" width="14" height="10" rx="3" fill="#3a3550" stroke="${INK}" stroke-width="2"/>
        <path d="M18 52Q20 44 32 42" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" opacity=".6"/>
        ${face(58, 80, 0.9, '#ff595e', 0)}`;
    case 3: // Vending machine: snack rows behind glass.
      return `<rect x="16" y="8" width="88" height="132" rx="8" fill="${c}" stroke="${INK}" stroke-width="3"/>
        <rect x="24" y="16" width="52" height="78" rx="4" fill="#1d2b3a" stroke="${INK}" stroke-width="2.5"/>
        ${[0, 1, 2].map((r) => [0, 1, 2].map((k) => `<rect x="${29 + k * 16}" y="${46 + r * 16}" width="10" height="11" rx="2" fill="${['#ff4d6d', '#ffd166', '#06d6a0', '#118ab2'][(r + k) % 4]}"/>`).join('')).join('')}
        ${face(50, 28, 0.6, '#caffbf', 1)}
        <rect x="82" y="20" width="16" height="30" rx="3" fill="#2b2238"/><g fill="#caffbf">${[0, 1, 2, 3].map((k) => `<circle cx="${86 + (k % 2) * 8}" cy="${26 + Math.floor(k / 2) * 9}" r="2.4"/>`).join('')}</g><rect x="86" y="44" width="8" height="3" rx="1" fill="#000"/>
        <rect x="28" y="104" width="64" height="22" rx="4" fill="#2b2238" stroke="${INK}" stroke-width="2.5"/>`;
    case 4: // Arcade cabinet: marquee and a screen face.
      return `<path d="M18 30L24 8H96L102 30V140H18Z" fill="${c}" stroke="${INK}" stroke-width="3"/>
        <rect x="26" y="12" width="68" height="16" rx="3" fill="#ffd166" stroke="${INK}" stroke-width="2"/><path d="M34 20h52" stroke="#ff4d6d" stroke-width="4" stroke-dasharray="6 4"/>
        <rect x="26" y="34" width="68" height="54" rx="6" fill="#0d0a1f" stroke="${INK}" stroke-width="3"/>
        <g opacity=".25">${[0, 1, 2, 3, 4, 5].map((k) => `<path d="M28 ${40 + k * 8}h64" stroke="#7cf" stroke-width="1"/>`).join('')}</g>
        ${face(60, 56, 0.85, '#7df9ff', 0)}
        <path d="M18 92h84v14H18z" fill="#3a3550" stroke="${INK}" stroke-width="2.5"/>
        <circle cx="38" cy="99" r="4" fill="#ff4d6d"/><circle cx="72" cy="99" r="4.5" fill="#06d6a0"/><circle cx="84" cy="99" r="4.5" fill="#ffd166"/><path d="M38 99v-10" stroke="#222" stroke-width="3"/><circle cx="38" cy="88" r="4" fill="#ff4d6d"/>`;
    case 5: // Washing machine: the porthole is the face.
      return `<rect x="12" y="14" width="96" height="124" rx="12" fill="#f1f4f8" stroke="${INK}" stroke-width="3"/>
        <rect x="12" y="14" width="96" height="22" rx="10" fill="${c}" stroke="${INK}" stroke-width="3"/>
        <circle cx="26" cy="25" r="5" fill="#fff"/><rect x="62" y="20" width="36" height="10" rx="3" fill="#1d1430"/>
        <circle cx="60" cy="86" r="40" fill="#cfd6e0" stroke="${INK}" stroke-width="3"/><circle cx="60" cy="86" r="31" fill="#1b3a5c" stroke="${INK}" stroke-width="3"/>
        <path class="water" d="M30 92Q45 82 60 92T90 92V116H30Z" fill="${c}" opacity=".55"/>
        ${face(60, 80, 0.75, '#e0fbfc', 0)}`;
    case 6: // Microwave: window face and a keypad.
      return `<rect x="4" y="40" width="112" height="78" rx="10" fill="${c}" stroke="${INK}" stroke-width="3"/>
        <rect x="12" y="48" width="70" height="62" rx="6" fill="#2b1a10" stroke="${INK}" stroke-width="3"/>
        <ellipse class="glowin" cx="47" cy="79" rx="30" ry="24" fill="#ffb347" opacity=".18"/>
        ${face(47, 74, 0.8, '#ffe8a3', 2)}
        <rect x="88" y="50" width="22" height="12" rx="2" fill="#1d1430"/><text x="99" y="59.5" text-anchor="middle" font-size="8" font-family="monospace" fill="#7fff7f">0:30</text>
        <g fill="#fff8">${[0, 1, 2, 3, 4, 5].map((k) => `<rect x="${89 + (k % 2) * 11}" y="${68 + Math.floor(k / 2) * 11}" width="8" height="7" rx="2"/>`).join('')}</g>`;
    case 7: // Fridge: freezer face, magnets below.
      return `<rect x="20" y="4" width="80" height="136" rx="12" fill="${c}" stroke="${INK}" stroke-width="3"/>
        <path d="M20 54h80" stroke="${INK}" stroke-width="3"/><rect x="88" y="18" width="5" height="24" rx="2.5" fill="#8d99ae"/><rect x="88" y="64" width="5" height="40" rx="2.5" fill="#8d99ae"/>
        ${face(54, 26, 0.72, '#4cc9f0', 0)}
        <circle cx="40" cy="80" r="6" fill="#ff4d6d"/><rect x="56" y="88" width="16" height="12" rx="2" fill="#ffd166" transform="rotate(-8 64 94)"/><path d="M34 112l8-6 6 8" stroke="#06d6a0" stroke-width="4" fill="none"/>
        <g class="frost" fill="#fff" opacity=".9"><circle cx="30" cy="10" r="3"/><circle cx="80" cy="9" r="2"/></g>`;
    default: // Glitch: a dented trash-can bot with an antenna.
      return `<path d="M60 14V-4" stroke="#3a3550" stroke-width="4"/><circle class="tip" cx="60" cy="-6" r="6" fill="#ff4d6d"/>
        <path d="M18 34Q60 22 102 34L96 138H24Z" fill="${c}" stroke="${INK}" stroke-width="3"/>
        <rect x="12" y="24" width="96" height="14" rx="6" fill="#6c7a91" stroke="${INK}" stroke-width="3"/>
        <path d="M36 50v80M60 48v84M84 50v80" stroke="${INK}" stroke-width="2" opacity=".25"/>
        <path d="M76 100l8 6-6 6" fill="none" stroke="${INK}" stroke-width="2" opacity=".5"/>
        <rect x="28" y="52" width="64" height="40" rx="8" fill="#0d0a1f" stroke="${INK}" stroke-width="3"/>
        ${face(60, 66, 0.72, '#b5ff6b', 1)}`;
  }
}

/** A Beatbot. `i` 0..7, 8 = Glitch. */
export function botSvg(i: number, withArms = false): string {
  const c = i === 8 ? '#8d99ae' : BOTS[i % 8]!.color;
  return `<svg class="botsvg k${i}" viewBox="-14 -14 148 182" aria-hidden="true">${withArms ? arms(78) : ''}${legs(c)}<g class="torso">${body(i)}</g></svg>`;
}

export function avatarHtml(p: Pick<BfPlayer, 'avatar'> | undefined, cls = ''): string {
  return `<span class="av ${cls}">${p ? botSvg(p.avatar) : ''}</span>`;
}

/** DJ Static: a wood-panel CRT with rabbit ears, a face in the static and headphones on. `.jaw` talks. */
export function djSvg(): string {
  return `<svg class="dj" viewBox="0 0 260 230" aria-hidden="true">
    <path d="M104 40L70 -4M156 40L190 -4" stroke="#c9ced8" stroke-width="5" stroke-linecap="round"/><circle cx="70" cy="-4" r="7" fill="#ff4d6d"/><circle cx="190" cy="-4" r="7" fill="#ff4d6d"/>
    <path d="M40 90Q30 20 130 22Q230 20 220 90" fill="none" stroke="#1d1430" stroke-width="14"/>
    <rect x="44" y="40" width="172" height="132" rx="18" fill="#8a5a33" stroke="${INK}" stroke-width="4"/>
    <path d="M52 50h156M52 162h156" stroke="#6a4325" stroke-width="3"/>
    <rect x="58" y="54" width="118" height="102" rx="22" fill="#163a32" stroke="${INK}" stroke-width="4"/>
    <g class="static" opacity=".18">${Array.from({ length: 12 }, (_, k) => `<path d="M64 ${62 + k * 8}h106" stroke="#bfffe0" stroke-width="2"/>`).join('')}</g>
    <g style="filter:drop-shadow(0 0 5px #6bffb8)"><g class="lid"><rect x="84" y="82" width="20" height="14" rx="4" fill="#9bffcf"/><rect x="130" y="82" width="20" height="14" rx="4" fill="#9bffcf"/></g>
      <path d="M80 74l26 4M154 74l-26 4" stroke="#9bffcf" stroke-width="5" stroke-linecap="round"/>
      <g class="jaw" style="transform-origin:117px 120px"><path d="M94 116Q117 132 140 116Q138 138 117 140Q96 138 94 116Z" fill="#0b1f1a" stroke="#9bffcf" stroke-width="4"/></g>
      <path d="M92 108q8-6 16 0" fill="none" stroke="#9bffcf" stroke-width="4" stroke-linecap="round" opacity=".6"/></g>
    <g fill="#d9b382" stroke="${INK}" stroke-width="2.5"><circle cx="196" cy="80" r="11"/><circle cx="196" cy="112" r="11"/></g><path d="M196 74v12M190 112h12" stroke="${INK}" stroke-width="3"/>
    <g fill="#3a3550"><rect x="186" y="132" width="22" height="18" rx="3"/></g><g stroke="#8a8fa0" stroke-width="2"><path d="M189 137h16M189 141h16M189 145h16"/></g>
    <rect x="22" y="74" width="34" height="56" rx="14" fill="#ff2e88" stroke="${INK}" stroke-width="4"/><rect x="204" y="74" width="34" height="56" rx="14" fill="#ff2e88" stroke="${INK}" stroke-width="4"/>
    <rect x="30" y="84" width="10" height="36" rx="5" fill="#fff5"/>
    <path d="M70 172l-10 24M190 172l10 24" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>
    <g transform="translate(0 186)"><rect x="0" y="10" width="260" height="34" rx="6" fill="#1d1430" stroke="${INK}" stroke-width="3"/><rect x="8" y="0" width="244" height="14" rx="4" fill="#2b2238" stroke="${INK}" stroke-width="3"/>
      <g class="deck"><ellipse cx="62" cy="6" rx="44" ry="8" fill="#0d0a1f" stroke="#3a3550" stroke-width="2"/><ellipse cx="62" cy="6" rx="10" ry="2.5" fill="#ff2e88"/></g>
      <g class="deck"><ellipse cx="198" cy="6" rx="44" ry="8" fill="#0d0a1f" stroke="#3a3550" stroke-width="2"/><ellipse cx="198" cy="6" rx="10" ry="2.5" fill="#48cae4"/></g>
      <g fill="#ffd166">${[0, 1, 2, 3, 4].map((k) => `<circle cx="${112 + k * 9}" cy="26" r="2.5"/>`).join('')}</g><path d="M118 34h24" stroke="#7df9ff" stroke-width="3"/></g>
  </svg>`;
}

/** The skyline behind the rooftop: buildings with lit windows, water towers, and tonight's signs. */
export function skylineSvg(signs: string[]): string {
  const rnd = mulberry(signs.join('').length * 977 + 13);
  const W = 1600;
  let x = -20;
  const far: string[] = [];
  const near: string[] = [];
  let k = 0;
  while (x < W) {
    const w = 70 + rnd() * 90;
    const h = 160 + rnd() * 260;
    const y = 520 - h;
    const hue = ['#1d1640', '#221a4d', '#1a1438', '#271c52'][Math.floor(rnd() * 4)]!;
    const win: string[] = [];
    for (let wy = y + 16; wy < 510; wy += 22) for (let wx = x + 10; wx < x + w - 14; wx += 18) {
      if (rnd() < 0.42) win.push(`<rect class="win" x="${wx.toFixed(0)}" y="${wy.toFixed(0)}" width="9" height="12" fill="${rnd() < 0.8 ? '#ffd88a' : '#9be7ff'}" style="--d:${(rnd() * 6).toFixed(2)}s"/>`);
    }
    const sign = k < signs.length && rnd() < 0.75 ? signs[k++]! : '';
    const signW = Math.min(w - 8, Math.max(60, sign.length * 9));
    near.push(`<g class="bld" data-i="${near.length}"><rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${w.toFixed(0)}" height="${h + 40}" fill="${hue}"/>${win.join('')}
      ${sign ? `<g class="sign"><rect x="${(x + w / 2 - signW / 2).toFixed(0)}" y="${(y - 26).toFixed(0)}" width="${signW.toFixed(0)}" height="22" rx="4" fill="#0b0716" stroke="#ff2e88" stroke-width="2"/><text x="${(x + w / 2).toFixed(0)}" y="${(y - 10).toFixed(0)}" text-anchor="middle" font-size="12.5" font-family="'Bungee', sans-serif" fill="#ff8fc7">${esc(sign)}</text></g>` : ''}
      ${rnd() < 0.3 ? `<g transform="translate(${(x + w * 0.6).toFixed(0)} ${(y - 46).toFixed(0)})"><path d="M-4 46L0 22M24 46L20 22" stroke="#0b0716" stroke-width="3"/><path d="M-4 24Q10 -4 24 24Z" fill="#2a1f55"/><rect x="-6" y="10" width="32" height="16" rx="3" fill="#2a1f55"/></g>` : ''}</g>`);
    far.push(`<rect x="${(x + 30).toFixed(0)}" y="${(y - 60 - rnd() * 80).toFixed(0)}" width="${(w * 0.8).toFixed(0)}" height="700" fill="#140f2e"/>`);
    x += w + 4 + rnd() * 14;
  }
  return `<svg class="skyline" viewBox="0 0 1600 560" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><g>${far.join('')}</g><g>${near.join('')}</g></svg>`;
}

function mulberry(a: number): () => number {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function logoHtml(cls = ''): string {
  return `<div class="bf-logo ${cls}"><span class="w1">BAR</span><span class="w2">FIGHT</span><span class="mic">🎤</span></div>`;
}

/** Neon timer ring. */
export function ringHtml(): string {
  return `<div class="ring"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" fill="#0b0716" stroke="#2b2238" stroke-width="8"/><circle id="arc" cx="50" cy="50" r="44" fill="none" stroke="#ff2e88" stroke-width="8" stroke-dasharray="276.5" stroke-dashoffset="0" transform="rotate(-90 50 50)" stroke-linecap="round" style="filter:drop-shadow(0 0 6px #ff2e88)"/></svg><b id="tleft"></b></div>`;
}
