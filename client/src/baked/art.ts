/**
 * Half-Baked drawings, all original: Mister Moolah (a monocled pink piggy-bank tycoon in a top hat
 * whose mouth drops open when he talks), eight inventors in different headgear, the logo, an atomic
 * stopwatch timer and a funding thermometer. Inline SVG throughout.
 */
import { AV_COLORS, type HbPlayer } from './protocol';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Mister Moolah. `.jaw` (mouth) opens while he talks, `.lid` blinks, `.mono` glints. */
export function hostSvg(): string {
  const pink = '#f5a3b5', pink2 = '#e07d95', line = '#7a2e44';
  return `<svg class="host" viewBox="0 0 240 300" aria-hidden="true">
    <path d="M36 300C36 238 72 208 120 208C168 208 204 238 204 300Z" fill="#1f2a3a" stroke="#0c121c" stroke-width="3"/>
    <path d="M120 210L98 300M120 210L142 300" stroke="#0c121c" stroke-width="3"/>
    <path d="M120 210L100 230L120 300L140 230Z" fill="#fdf6e3"/>
    <path d="M120 230l-20-10v20zM120 230l20-10v20z" fill="#e9c46a" stroke="#8a6a12" stroke-width="2"/>
    <circle cx="120" cy="230" r="5" fill="#c99a1a"/>
    <g fill="#e9c46a" stroke="#8a6a12" stroke-width="1.5"><circle cx="120" cy="256" r="4"/><circle cx="120" cy="276" r="4"/></g>
    <path d="M150 238q16 4 18 16" stroke="#e9c46a" stroke-width="3" fill="none"/><circle cx="168" cy="258" r="7" fill="#e9c46a" stroke="#8a6a12" stroke-width="2"/>
    <g class="ears"><path d="M58 70L44 26L96 52Z" fill="${pink2}" stroke="${line}" stroke-width="3" stroke-linejoin="round"/><path d="M182 70L196 26L144 52Z" fill="${pink2}" stroke="${line}" stroke-width="3" stroke-linejoin="round"/></g>
    <ellipse cx="120" cy="128" rx="80" ry="78" fill="${pink}" stroke="${line}" stroke-width="3"/>
    <ellipse cx="84" cy="150" rx="14" ry="9" fill="#ef7f9a" opacity=".55"/><ellipse cx="156" cy="150" rx="14" ry="9" fill="#ef7f9a" opacity=".55"/>
    <path d="M58 92Q66 74 86 70" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".45" fill="none"/>
    <g fill="#fff" stroke="${line}" stroke-width="2"><ellipse cx="92" cy="112" rx="13" ry="14"/><ellipse cx="148" cy="112" rx="13" ry="14"/></g>
    <g fill="#1b1414"><circle cx="94" cy="114" r="6.5"/><circle cx="146" cy="114" r="6.5"/></g>
    <g fill="#fff"><circle cx="96" cy="111" r="2"/><circle cx="148" cy="111" r="2"/></g>
    <g class="lid"><path d="M78 108Q92 90 106 108Q92 102 78 108Z" fill="${pink}" stroke="${line}" stroke-width="1.5"/><path d="M134 108Q148 90 162 108Q148 102 134 108Z" fill="${pink}" stroke="${line}" stroke-width="1.5"/></g>
    <g class="mono"><circle cx="148" cy="113" r="18" fill="rgba(200,230,255,.18)" stroke="#e9c46a" stroke-width="3.5"/><path d="M166 118Q178 160 168 196" stroke="#e9c46a" stroke-width="1.5" fill="none"/><path class="glint" d="M138 104l8-4" stroke="#fff" stroke-width="3" stroke-linecap="round"/></g>
    <path d="M78 94q14-8 26 0M136 94q14-8 26 0" stroke="${line}" stroke-width="3.5" fill="none" stroke-linecap="round"/>
    <ellipse cx="120" cy="150" rx="30" ry="21" fill="${pink2}" stroke="${line}" stroke-width="3"/>
    <g fill="${line}"><ellipse cx="110" cy="150" rx="5" ry="8"/><ellipse cx="130" cy="150" rx="5" ry="8"/></g>
    <path d="M86 172Q100 166 120 172Q140 166 154 172Q148 182 132 178Q124 176 120 179Q116 176 108 178Q92 182 86 172Z" fill="#5a3a2a" stroke="#2e1d14" stroke-width="2"/>
    <g class="jaw" style="transform-origin:120px 182px"><path d="M100 182Q120 206 140 182Q130 188 120 188Q110 188 100 182Z" fill="#7a1e2e" stroke="${line}" stroke-width="2.5"/><path d="M110 192Q120 198 130 192" stroke="#f08a9a" stroke-width="4" stroke-linecap="round" fill="none"/></g>
    <g class="hat" transform="rotate(-8 120 40)">
      <ellipse cx="120" cy="58" rx="66" ry="12" fill="#1b1d24" stroke="#000" stroke-width="2"/>
      <path d="M80 56V4Q120 -6 160 4V56Q120 64 80 56Z" fill="#23262f" stroke="#000" stroke-width="2"/>
      <path d="M80 44Q120 52 160 44V54Q120 62 80 54Z" fill="#e76f51"/>
      <rect x="108" y="12" width="24" height="6" rx="3" fill="#0a0a0c" stroke="#e9c46a" stroke-width="1.5"/>
      <g transform="translate(120 -2)"><circle r="9" fill="#e9c46a" stroke="#8a6a12" stroke-width="2"/><text y="4.5" text-anchor="middle" font-size="12" font-weight="900" fill="#8a6a12" font-family="Georgia,serif">$</text></g>
    </g>
  </svg>`;
}

/** The eight inventors: round heads, each in its own headgear. */
export function inventorSvg(i: number): string {
  const k = ((i % 8) + 8) % 8;
  const c = AV_COLORS[k]!, d = '#1d1a1f';
  const eyesBase = `<g fill="#fff" stroke="${d}" stroke-width="2"><ellipse cx="38" cy="56" rx="7.5" ry="8.5"/><ellipse cx="62" cy="56" rx="7.5" ry="8.5"/></g><g fill="${d}"><circle cx="39.5" cy="57" r="3.8"/><circle cx="63.5" cy="57" r="3.8"/></g>`;
  const mouths = [
    `<path d="M38 75Q50 86 62 75" fill="#7a2a22" stroke="${d}" stroke-width="2.5"/>`,
    `<path d="M40 77Q50 82 60 76" fill="none" stroke="${d}" stroke-width="3" stroke-linecap="round"/>`,
    `<path d="M37 73Q50 90 63 73Z" fill="#7a2a22" stroke="${d}" stroke-width="2.5"/><path d="M41 74h18v4H41z" fill="#fff"/>`,
    `<ellipse cx="50" cy="77" rx="6" ry="5" fill="#9a2a3a" stroke="${d}" stroke-width="2"/>`,
    `<path d="M40 75Q50 83 60 75" fill="none" stroke="${d}" stroke-width="3" stroke-linecap="round"/>`,
    `<path d="M38 74Q50 88 62 74Z" fill="#7a2a22" stroke="${d}" stroke-width="2.5"/>`,
    `<path d="M41 76q4 5 9 0q5 5 9 0" fill="none" stroke="${d}" stroke-width="3" stroke-linecap="round"/>`,
    `<path d="M39 75Q50 85 61 75Z" fill="#7a2a22" stroke="${d}" stroke-width="2.5"/>`,
  ];
  const gear = [
    // goggles on the forehead
    `<path d="M20 38Q50 28 80 38" stroke="#5a3a1a" stroke-width="6" fill="none"/><g stroke="${d}" stroke-width="2.5"><circle cx="38" cy="36" r="11" fill="#a8d8e8"/><circle cx="62" cy="36" r="11" fill="#a8d8e8"/></g><g fill="#fff" opacity=".8"><circle cx="34" cy="32" r="3"/><circle cx="58" cy="32" r="3"/></g>`,
    // propeller beanie
    `<path d="M22 40C22 18 38 12 50 12C62 12 78 18 78 40Z" fill="#e63946" stroke="${d}" stroke-width="2.5"/><path d="M36 14Q40 30 38 40M64 14Q60 30 62 40" stroke="#f1c40f" stroke-width="5" fill="none"/><path d="M50 12V2" stroke="${d}" stroke-width="3"/><g class="prop"><ellipse cx="36" cy="0" rx="14" ry="4" fill="#3a86ff" stroke="${d}" stroke-width="2"/><ellipse cx="64" cy="0" rx="14" ry="4" fill="#f1c40f" stroke="${d}" stroke-width="2"/></g>`,
    // hard hat
    `<path d="M22 38C22 16 36 8 50 8C64 8 78 16 78 38Z" fill="#f4c430" stroke="${d}" stroke-width="2.5"/><path d="M50 8V36" stroke="#c99a10" stroke-width="5"/><rect x="14" y="34" width="72" height="8" rx="4" fill="#f4c430" stroke="${d}" stroke-width="2.5"/>`,
    // headlamp
    `<path d="M18 42Q50 30 82 42" stroke="#2b2d42" stroke-width="7" fill="none"/><rect x="40" y="24" width="20" height="14" rx="4" fill="#8d99ae" stroke="${d}" stroke-width="2"/><circle cx="50" cy="31" r="5" fill="#fff6b0" stroke="${d}" stroke-width="1.5"/><path d="M40 20L28 4M60 20L72 4M50 18V0" stroke="#fff6b0" stroke-width="2.5" opacity=".8"/><path d="M26 30C30 18 40 14 50 14C60 14 70 18 74 30" stroke="#4a2c18" stroke-width="7" fill="none" stroke-linecap="round"/>`,
    // wild hair
    `<path d="M16 50C6 30 22 26 20 14C34 22 34 4 48 10C56 0 66 12 72 6C76 20 92 20 84 36C96 42 86 52 84 52C80 36 70 30 50 30C30 30 20 38 16 50Z" fill="#e8e8f0" stroke="${d}" stroke-width="2.5" stroke-linejoin="round"/>`,
    // pencil behind the ear + round glasses
    `<path d="M24 40C26 20 38 14 50 14C62 14 74 20 76 40C70 28 60 24 50 24C40 24 30 28 24 40Z" fill="#3a2414"/><g fill="none" stroke="${d}" stroke-width="2.5"><circle cx="38" cy="56" r="11"/><circle cx="62" cy="56" r="11"/><path d="M49 56h2"/></g><g transform="rotate(-35 86 40)"><rect x="70" y="36" width="34" height="7" fill="#f4c430" stroke="${d}" stroke-width="1.5"/><path d="M104 36l8 3.5-8 3.5Z" fill="#f2d6a2" stroke="${d}" stroke-width="1.5"/><rect x="66" y="36" width="5" height="7" fill="#e76f51" stroke="${d}" stroke-width="1.5"/></g>`,
    // tinfoil hat
    `<path d="M24 40L50 -6L76 40Z" fill="#c9ced6" stroke="${d}" stroke-width="2.5" stroke-linejoin="round"/><path d="M36 18L46 22L42 30M58 10L56 24L66 28" stroke="#fff" stroke-width="2" fill="none"/><path d="M50 -6V-14" stroke="${d}" stroke-width="2"/><circle cx="50" cy="-16" r="4" fill="#e63946"/>`,
    // eyeshade visor
    `<path d="M22 44C24 24 38 16 50 16C62 16 76 24 78 44" fill="#6a3d1a"/><path d="M18 40Q50 30 82 40L76 50Q50 42 24 50Z" fill="#2a9d8f" stroke="${d}" stroke-width="2.5" opacity=".92"/><path d="M18 40Q50 30 82 40" stroke="#173a40" stroke-width="4" fill="none"/>`,
  ];
  const cheeks = `<g fill="#ff8a9a" opacity=".45"><circle cx="28" cy="68" r="5"/><circle cx="72" cy="68" r="5"/></g>`;
  const ears = `<ellipse cx="16" cy="62" rx="6" ry="9" fill="${c}" stroke="${d}" stroke-width="2.5"/><ellipse cx="84" cy="62" rx="6" ry="9" fill="${c}" stroke="${d}" stroke-width="2.5"/>`;
  return `<svg class="inventor" viewBox="0 -18 100 118" aria-hidden="true">${ears}<ellipse cx="50" cy="62" rx="34" ry="35" fill="${c}" stroke="${d}" stroke-width="2.5"/>${eyesBase}${cheeks}${mouths[k]}${gear[k]}</svg>`;
}

export function avatarHtml(p: Pick<HbPlayer, 'avatar'> | undefined, cls = ''): string {
  return `<span class="av ${cls}">${p ? inventorSvg(p.avatar) : ''}</span>`;
}

export function logoHtml(cls = ''): string {
  return `<div class="hb-logo ${cls}"><span class="star"></span><span class="w1">HALF</span><span class="w2">BAKED</span><span class="sub">The Expo of Tomorrow</span></div>`;
}

/** Atomic stopwatch: a dial whose arc empties, with orbiting electrons. */
export function timerHtml(): string {
  return `<div class="ring"><svg viewBox="0 0 100 100"><g class="orbits" fill="none" stroke="#e9c46a" stroke-width="1.5" opacity=".6"><ellipse cx="50" cy="50" rx="48" ry="16"/><ellipse cx="50" cy="50" rx="48" ry="16" transform="rotate(60 50 50)"/><ellipse cx="50" cy="50" rx="48" ry="16" transform="rotate(120 50 50)"/></g><circle cx="50" cy="50" r="36" fill="#173a40" stroke="#fdf6e3" stroke-width="4"/><circle id="arc" cx="50" cy="50" r="30" fill="none" stroke="#e76f51" stroke-width="7" stroke-dasharray="188.5" stroke-dashoffset="0" transform="rotate(-90 50 50)" stroke-linecap="round"/></svg><b id="tleft"></b></div>`;
}

/** Funding thermometer: fill fraction `f` (0..1+), with the goal line at the top. */
export function thermoHtml(f: number, funded: boolean): string {
  return `<div class="thermo ${funded ? 'funded' : ''}"><div class="tube"><i style="--f:${Math.min(1.08, f).toFixed(3)}"></i><span class="goal"></span></div><div class="bulb"></div></div>`;
}
