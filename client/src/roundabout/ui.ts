/** Roundabout drawing helpers shared by the big screen and the phones. */
import { avatarHtml } from '../ooc/avatar';
import { CATS, type Cat } from './content';
import type { RbPart, RbPlayer, RbSentence } from './protocol';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The roundabout sign: a disc with three arrows chasing each other round a hub. Original drawing. */
export function signSvg(extra = ''): string {
  const arrow = (rot: number) => `<g transform="rotate(${rot} 50 50)"><path d="M50 16 A34 34 0 0 1 80.5 35" fill="none" stroke="#fff3dc" stroke-width="9" stroke-linecap="round"/><polygon points="86,27 87,45 71,38" fill="#fff3dc"/></g>`;
  return `<svg viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="48" fill="#ef5a3c"/><circle cx="50" cy="50" r="48" fill="none" stroke="#fff3dc" stroke-width="4"/>
    <circle cx="50" cy="50" r="41" fill="#0d3940"/>
    <g class="spin">${arrow(0)}${arrow(120)}${arrow(240)}</g>
    <circle cx="50" cy="50" r="11" fill="#f4b43a"/>${extra}</svg>`;
}

export function logoHtml(cls = ''): string {
  return `<div class="rb-logo ${cls}"><span class="sign">${signSvg()}</span><span class="word">Round<i>about</i></span></div>`;
}

export const catBadge = (c: Cat) => `<span class="cat" style="--c:${CATS[c].color}"><i>${CATS[c].icon}</i>${CATS[c].name}</span>`;
export const pips = (n: number) => `<span class="pips">${[1, 2, 3].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;

export const pfpOf = (players: RbPlayer[], faces: Record<string, string>, id: string | undefined) => avatarHtml(players.find((p) => p.id === id), faces);

/** A sent sentence as text with word tiles. `flip` animates the tiles in one by one. */
export function sentenceHtml(s: Pick<RbSentence, 'parts'>, players: RbPlayer[], faces: Record<string, string>, flip = false): string {
  let k = 0;
  return s.parts.map((p: RbPart) => {
    if (!p.w && !p.g) return esc(p.t);
    const d = flip ? ` style="animation-delay:${0.25 + k++ * 0.28}s"` : '';
    return p.g
      ? `<span class="tile g${flip ? ' flip' : ''}"${d}>${pfpOf(players, faces, p.g)}${esc(p.t)}</span>`
      : `<span class="tile${flip ? ' flip' : ''}"${d}>${esc(p.t)}</span>`;
  }).join('');
}
