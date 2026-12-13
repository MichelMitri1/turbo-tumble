/**
 * Tough Crowd drawings, all original: Admiral Squawk (a scarlet parrot emcee in a captain's hat whose
 * lower beak drops when he talks), eight comedians in different hats, a life-ring timer and the
 * showboat backdrop pieces. Inline SVG throughout.
 */
import { AV_COLORS, type TcPlayer } from './protocol';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const money = (n: number) => n.toLocaleString();

/** Admiral Squawk. `.jaw` (lower beak) opens while he talks, `.lid` blinks. */
export function hostSvg(): string {
  return `<svg class="host" viewBox="0 0 240 300" aria-hidden="true">
    <path d="M40 300C40 236 74 204 120 204C166 204 200 236 200 300Z" fill="#1c2c4f" stroke="#0b1428" stroke-width="3"/>
    <path d="M120 206L96 300M120 206L144 300" stroke="#0b1428" stroke-width="3"/>
    <g fill="#e2b84a" stroke="#7a5a12" stroke-width="1.5"><circle cx="108" cy="246" r="5"/><circle cx="108" cy="272" r="5"/><circle cx="132" cy="246" r="5"/><circle cx="132" cy="272" r="5"/></g>
    <g fill="#e2b84a"><rect x="40" y="214" width="34" height="10" rx="5" transform="rotate(-24 57 219)"/><rect x="166" y="214" width="34" height="10" rx="5" transform="rotate(24 183 219)"/></g>
    <g stroke="#e2b84a" stroke-width="2">${[0, 1, 2, 3].map((i) => `<path d="M${46 + i * 7} ${226 + i * 3}v10M${168 + i * 7} ${236 - i * 3}v10"/>`).join('')}</g>
    <path d="M120 206L104 222L120 230L136 222Z" fill="#fbf4e4"/>
    <path d="M120 224l-12-8v16zM120 224l12-8v16z" fill="#c23a2c"/>
    <g class="crest"><path d="M86 62C70 30 80 14 92 10C90 30 98 44 104 58Z" fill="#e2b84a"/><path d="M100 56C92 24 104 6 118 4C112 26 116 42 118 56Z" fill="#d8452f"/><path d="M114 58C114 30 128 16 142 16C132 34 130 48 128 62Z" fill="#3a8fd0"/></g>
    <ellipse cx="118" cy="134" rx="66" ry="74" fill="#d8452f" stroke="#8a2318" stroke-width="3"/>
    <path d="M62 150C70 196 100 210 130 206C104 196 86 176 80 146Z" fill="#b8362a"/>
    <ellipse cx="142" cy="112" rx="28" ry="32" fill="#fbf4e4"/>
    <g stroke="#d8452f" stroke-width="1.6" fill="none" opacity=".55"><path d="M124 100q8 4 0 8M126 118q8 4 0 8M156 92q-6 6 2 10M160 126q-6 6 2 10"/></g>
    <circle cx="144" cy="110" r="11" fill="#14110e"/><circle cx="148" cy="106" r="3.5" fill="#fff"/>
    <path class="lid" d="M131 103Q144 88 157 103Q144 98 131 103Z" fill="#fbf4e4" stroke="#8a2318" stroke-width="1.5"/>
    <g class="jaw" style="transform-origin:160px 160px"><path d="M158 158C176 160 196 168 196 178C188 190 172 192 160 186Z" fill="#2b2622" stroke="#0f0d0b" stroke-width="2"/></g>
    <path d="M150 128C170 120 206 128 214 158C218 176 210 190 200 186C204 170 196 160 156 166C148 160 146 136 150 128Z" fill="#f1e6cf" stroke="#4a3f2e" stroke-width="3" stroke-linejoin="round"/>
    <path d="M200 186C208 178 210 166 206 158" fill="none" stroke="#2b2622" stroke-width="5" stroke-linecap="round"/>
    <circle cx="170" cy="138" r="3" fill="#4a3f2e"/>
    <g transform="rotate(-9 118 64)">
      <path d="M58 72C56 44 86 30 122 30C160 30 184 44 182 72Z" fill="#fbf4e4" stroke="#8f8774" stroke-width="3"/>
      <rect x="58" y="62" width="124" height="16" rx="4" fill="#1c2c4f"/>
      <path d="M52 80Q118 66 192 80Q190 92 120 90Q56 92 52 80Z" fill="#14110e"/>
      <g transform="translate(120 52)"><circle r="12" fill="#e2b84a" stroke="#7a5a12" stroke-width="2"/><path d="M0 -7V7M-6 2Q0 9 6 2M-4 -3H4" stroke="#7a5a12" stroke-width="2" fill="none"/></g>
      <path d="M62 66C90 74 152 74 178 66" stroke="#e2b84a" stroke-width="3" fill="none" stroke-dasharray="6 5"/>
    </g>
    <g class="mic"><path d="M58 236C48 214 40 196 44 184" fill="none" stroke="#2b2622" stroke-width="7" stroke-linecap="round"/><ellipse cx="46" cy="176" rx="14" ry="17" fill="#c9cdd6" stroke="#4a4f5a" stroke-width="3"/><path d="M36 170h20M35 178h22M37 186h18" stroke="#8c93a0" stroke-width="2"/></g>
    <path d="M70 214C52 226 48 246 60 250C70 242 80 236 92 222Z" fill="#3f9a5a" stroke="#1d5a30" stroke-width="3"/>
  </svg>`;
}

/** The eight comedians: colourful round heads in different hats. */
export function comicSvg(i: number): string {
  const c = AV_COLORS[i % 8]!, d = '#20160f';
  const k = i % 8;
  const eyes = k === 7
    ? `<g fill="${d}"><ellipse cx="38" cy="55" rx="4.5" ry="5.5"/><ellipse cx="62" cy="55" rx="4.5" ry="5.5"/></g><g stroke="${d}" stroke-width="2" stroke-linecap="round"><path d="M32 49l-3-3M35 47l-2-4M68 49l3-3M65 47l2-4"/></g>`
    : `<g fill="#fff"><ellipse cx="38" cy="55" rx="7" ry="8"/><ellipse cx="62" cy="55" rx="7" ry="8"/></g><g fill="${d}"><circle cx="39.5" cy="56" r="3.8"/><circle cx="63.5" cy="56" r="3.8"/></g>`;
  const mouths = [
    `<path d="M38 74Q50 84 62 74" fill="#7a2a22" stroke="${d}" stroke-width="2.5"/>`,
    `<path d="M40 76Q50 80 60 74" fill="none" stroke="${d}" stroke-width="3" stroke-linecap="round"/>`,
    `<path d="M36 72Q50 90 64 72Z" fill="#7a2a22" stroke="${d}" stroke-width="2.5"/><path d="M40 73h20v4H40z" fill="#fff"/>`,
    `<ellipse cx="50" cy="76" rx="7" ry="5" fill="#b8323a" stroke="${d}" stroke-width="2"/>`,
    `<path d="M40 74Q50 82 60 74" fill="none" stroke="${d}" stroke-width="3" stroke-linecap="round"/>`,
    `<path d="M36 72Q50 88 64 72Z" fill="#7a2a22" stroke="${d}" stroke-width="2.5"/>`,
    `<path d="M41 75q4 5 9 0q5 5 9 0" fill="none" stroke="${d}" stroke-width="3" stroke-linecap="round"/>`,
    `<path d="M38 74Q50 86 62 74Z" fill="#7a2a22" stroke="${d}" stroke-width="2.5"/>`,
  ];
  const extras = [
    `<path d="M50 68C42 64 32 66 28 72C34 70 40 72 50 72C60 72 66 70 72 72C68 66 58 64 50 68Z" fill="#4a2c18"/>`,
    `<circle cx="62" cy="55" r="11" fill="none" stroke="#e2b84a" stroke-width="2.5"/><path d="M73 57l8 18" stroke="#e2b84a" stroke-width="1.5"/>`,
    `<path d="M38 68Q50 62 62 68Q56 72 50 70Q44 72 38 68Z" fill="#2b1a10"/>`,
    `<g fill="#e88a9a" opacity=".6"><circle cx="30" cy="66" r="5"/><circle cx="70" cy="66" r="5"/></g>`,
    `<path d="M24 64C26 86 40 96 50 96C60 96 74 86 76 64C70 78 62 84 50 84C38 84 30 78 24 64Z" fill="#6a4a2a"/>`,
    `<g fill="none" stroke="${d}" stroke-width="2.5"><circle cx="38" cy="55" r="10"/><circle cx="62" cy="55" r="10"/><path d="M48 55h4"/></g>`,
    `<g fill="#a0562e" opacity=".7"><circle cx="30" cy="64" r="1.6"/><circle cx="34" cy="68" r="1.6"/><circle cx="28" cy="69" r="1.6"/><circle cx="70" cy="64" r="1.6"/><circle cx="66" cy="68" r="1.6"/><circle cx="72" cy="69" r="1.6"/></g>`,
    `<g fill="#e88a9a" opacity=".55"><circle cx="30" cy="66" r="5"/><circle cx="70" cy="66" r="5"/></g>`,
  ];
  const hats = [
    `<path d="M24 36C24 18 38 12 50 12C62 12 76 18 76 36Z" fill="#fbf4e4" stroke="#8f8774" stroke-width="2.5"/><path d="M18 36Q50 28 82 36Q80 44 50 42Q20 44 18 36Z" fill="#fbf4e4" stroke="#8f8774" stroke-width="2.5"/><path d="M30 36Q50 32 70 36" stroke="#3a6fd0" stroke-width="2.5" fill="none"/>`,
    `<rect x="30" y="-6" width="40" height="38" rx="3" fill="#1d1a22" stroke="#000" stroke-width="2"/><rect x="30" y="22" width="40" height="7" fill="#b8323a"/><ellipse cx="50" cy="33" rx="32" ry="6" fill="#1d1a22" stroke="#000" stroke-width="2"/>`,
    `<path d="M26 34C26 14 38 8 50 8C62 8 74 14 74 34Z" fill="#2b2622" stroke="#000" stroke-width="2"/><ellipse cx="50" cy="35" rx="34" ry="6" fill="#2b2622" stroke="#000" stroke-width="2"/><path d="M27 30h46" stroke="#6a4a2a" stroke-width="4"/>`,
    `<ellipse cx="44" cy="26" rx="34" ry="12" transform="rotate(-10 44 26)" fill="#b8323a" stroke="#6a1a1e" stroke-width="2"/><path d="M44 14v-6" stroke="#6a1a1e" stroke-width="3" stroke-linecap="round"/>`,
    `<path d="M22 34C22 18 38 10 50 10C64 10 80 18 78 34Z" fill="#fbf4e4" stroke="#8f8774" stroke-width="2.5"/><rect x="22" y="28" width="56" height="8" fill="#1c2c4f"/><path d="M22 36Q50 28 82 38Q80 44 52 42Q26 44 22 36Z" fill="#14110e"/><circle cx="50" cy="22" r="5" fill="#e2b84a"/>`,
    `<rect x="30" y="14" width="40" height="18" rx="3" fill="#e6c77a" stroke="#8a6a24" stroke-width="2"/><rect x="30" y="22" width="40" height="6" fill="#1c2c4f"/><ellipse cx="50" cy="32" rx="34" ry="6" fill="#e6c77a" stroke="#8a6a24" stroke-width="2"/>`,
    `<path d="M24 38C22 16 36 8 50 8C64 8 78 16 76 38Z" fill="#3a8fd0" stroke="#1a4f80" stroke-width="2"/><path d="M28 20h44M25 28h50" stroke="#fbf4e4" stroke-width="4"/><rect x="22" y="34" width="56" height="8" rx="4" fill="#1a4f80"/><circle cx="50" cy="7" r="7" fill="#fbf4e4" stroke="#8f8774" stroke-width="1.5"/>`,
    `<g transform="translate(72 30)"><g fill="#f3d24a" stroke="#a07a12" stroke-width="1.5">${[0, 72, 144, 216, 288].map((a) => `<ellipse rx="6" ry="10" cy="-9" transform="rotate(${a})"/>`).join('')}</g><circle r="6" fill="#d8452f"/></g><path d="M26 36C30 20 40 14 50 14C60 14 70 20 74 36" fill="none" stroke="${d}" stroke-width="5" stroke-linecap="round"/>`,
  ];
  const ears = `<ellipse cx="17" cy="60" rx="6" ry="9" fill="${c}" stroke="${d}" stroke-width="2.5"/><ellipse cx="83" cy="60" rx="6" ry="9" fill="${c}" stroke="${d}" stroke-width="2.5"/>`;
  return `<svg class="comic" viewBox="0 -10 100 110" aria-hidden="true">${ears}<ellipse cx="50" cy="60" rx="34" ry="36" fill="${c}" stroke="${d}" stroke-width="2.5"/><path d="M48 58q-4 8 2 10" fill="none" stroke="${d}" stroke-width="2" opacity=".5"/>${eyes}${extras[k]}${mouths[k]}${hats[k]}</svg>`;
}

export function avatarHtml(p: Pick<TcPlayer, 'avatar'> | undefined, cls = ''): string {
  return `<span class="av ${cls}">${p ? comicSvg(p.avatar) : ''}</span>`;
}

export function logoHtml(cls = ''): string {
  return `<div class="tc-logo ${cls}"><span class="ss">THE S.S.</span><span class="w1">TOUGH</span><span class="w2">CROWD</span><span class="burst"></span></div>`;
}

/** Life-ring timer: red and white bands with a gold arc that empties. */
export function ringHtml(): string {
  const seg = Array.from({ length: 8 }, (_, i) => `<circle cx="50" cy="50" r="38" fill="none" stroke="${i % 2 ? '#fbf4e4' : '#c23a2c'}" stroke-width="16" stroke-dasharray="29.85 208.9" stroke-dashoffset="${-i * 29.85}" transform="rotate(-90 50 50)"/>`).join('');
  return `<div class="ring"><svg viewBox="0 0 100 100">${seg}<circle id="arc" cx="50" cy="50" r="48" fill="none" stroke="#e2b84a" stroke-width="3.5" stroke-dasharray="301.6" stroke-dashoffset="0" transform="rotate(-90 50 50)" stroke-linecap="round"/><circle cx="50" cy="50" r="29" fill="#0f1c33"/></svg><b id="tleft"></b></div>`;
}

/** The paddle wheel that turns at the back of the stage. */
export function paddleSvg(): string {
  const spokes = Array.from({ length: 12 }, (_, i) => `<g transform="rotate(${i * 30} 100 100)"><path d="M100 100V12" stroke="#7a3a22" stroke-width="5"/><rect x="88" y="8" width="24" height="30" rx="2" fill="#a8452e" stroke="#4a1a10" stroke-width="2"/></g>`).join('');
  return `<svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="80" fill="none" stroke="#7a3a22" stroke-width="6"/><circle cx="100" cy="100" r="50" fill="none" stroke="#7a3a22" stroke-width="4"/>${spokes}<circle cx="100" cy="100" r="14" fill="#e2b84a" stroke="#7a5a12" stroke-width="3"/></svg>`;
}
