/**
 * Slingularity drawings, all original: Quasar Quinn (a three-eyed alien game-show host in a sequined
 * jacket whose jaw drops when he talks), the astronauts in their suit colours, and the logo.
 */
import { COLORS } from './game';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const money = (n: number) => `${Math.round(n).toLocaleString()}◈`;

export function hostSvg(): string {
  return `<svg class="host" viewBox="0 0 240 320" aria-hidden="true">
    <defs>
      <linearGradient id="qq-skin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7cf0c8"/><stop offset="1" stop-color="#35b98f"/></linearGradient>
      <linearGradient id="qq-jacket" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff3ea5"/><stop offset="1" stop-color="#7a2bd6"/></linearGradient>
      <pattern id="qq-seq" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="5" cy="5" r="2.2" fill="rgba(255,255,255,.35)"/></pattern>
    </defs>
    <path d="M30 320C30 246 70 214 120 214C170 214 210 246 210 320Z" fill="url(#qq-jacket)" stroke="#2a0a40" stroke-width="3"/>
    <path d="M30 320C30 246 70 214 120 214C170 214 210 246 210 320Z" fill="url(#qq-seq)"/>
    <path d="M120 216L96 320H144Z" fill="#160a28"/>
    <path d="M104 224L120 236L136 224L136 246L120 238L104 246Z" fill="#2de2ff" stroke="#0b5566" stroke-width="2"/>
    <g class="stalks">
      <path d="M86 70C78 44 70 30 62 22" stroke="#35b98f" stroke-width="7" fill="none" stroke-linecap="round"/>
      <path d="M154 70C162 44 170 30 178 22" stroke="#35b98f" stroke-width="7" fill="none" stroke-linecap="round"/>
      <circle cx="60" cy="20" r="14" fill="#fff" stroke="#1a6b52" stroke-width="3"/><circle class="pup" cx="62" cy="22" r="6" fill="#140a2a"/>
      <circle cx="180" cy="20" r="14" fill="#fff" stroke="#1a6b52" stroke-width="3"/><circle class="pup" cx="178" cy="22" r="6" fill="#140a2a"/>
    </g>
    <path d="M70 150C62 96 86 64 120 64C154 64 178 96 170 150C166 186 146 214 120 214C94 214 74 186 70 150Z" fill="url(#qq-skin)" stroke="#1a6b52" stroke-width="3"/>
    <path d="M78 96C84 60 112 48 140 56C168 64 170 84 164 98C150 80 128 74 112 80C98 86 88 96 78 96Z" fill="#ffe23a" stroke="#a88a00" stroke-width="3"/>
    <path d="M100 66C112 52 140 50 152 62" stroke="#fff6a8" stroke-width="4" fill="none" stroke-linecap="round"/>
    <g class="eye"><ellipse cx="120" cy="124" rx="24" ry="20" fill="#fff" stroke="#1a6b52" stroke-width="3"/><circle class="pup" cx="124" cy="126" r="10" fill="#140a2a"/><circle cx="128" cy="121" r="3.5" fill="#fff"/></g>
    <path class="lid" d="M95 118Q120 92 145 118Q120 106 95 118Z" fill="#35b98f" stroke="#1a6b52" stroke-width="2"/>
    <path d="M92 168Q120 178 148 168" stroke="#1a6b52" stroke-width="4" fill="none" stroke-linecap="round"/>
    <g class="jaw" style="transform-origin:120px 170px"><path d="M96 170Q120 176 144 170Q140 196 120 198Q100 196 96 170Z" fill="#2a0a2a" stroke="#1a6b52" stroke-width="3"/><path d="M106 174h28" stroke="#fff" stroke-width="5" stroke-linecap="round"/></g>
    <g class="mic"><rect x="190" y="210" width="10" height="60" rx="5" fill="#2b2f38" transform="rotate(-20 195 240)"/><ellipse cx="203" cy="204" rx="15" ry="19" fill="#c9cdd6" stroke="#4a4f5a" stroke-width="3" transform="rotate(-20 203 204)"/></g>
  </svg>`;
}

/** A little astronaut in a suit colour (avatars, phone, chips). */
export function astroSvg(color: number, ko = false): string {
  const c = ko ? '#8a8d9e' : COLORS[color % COLORS.length]!;
  return `<svg class="astro" viewBox="0 0 100 110" aria-hidden="true">
    <rect x="16" y="50" width="16" height="34" rx="5" fill="#d8dbe8"/>
    <path d="M38 88L30 106M62 88L70 106M30 62L14 78M70 62L88 72" stroke="${c}" stroke-width="13" stroke-linecap="round"/>
    <ellipse cx="50" cy="72" rx="24" ry="22" fill="${c}"/>
    <circle cx="50" cy="38" r="30" fill="#eef0f8" stroke="${c}" stroke-width="4"/>
    <ellipse cx="55" cy="38" rx="21" ry="16" fill="${ko ? '#3a3d4a' : '#160c2c'}"/>
    ${ko ? '<path d="M44 33l8 8M52 33l-8 8M60 33l8 8M68 33l-8 8" stroke="#fff" stroke-width="3"/>' : `<ellipse cx="64" cy="33" rx="6" ry="4" fill="${c}" opacity=".9" transform="rotate(-25 64 33)"/>`}
  </svg>`;
}

export function avatarHtml(color: number, cls = '', ko = false): string {
  return `<span class="av ${cls}" style="--pc:${COLORS[color % COLORS.length]}">${astroSvg(color, ko)}</span>`;
}

export function logoHtml(cls = ''): string {
  return `<div class="sg-logo ${cls}"><span class="l1">SLING</span><span class="l2">ULARITY</span><span class="orbit"></span></div>`;
}

/** Lives as helmets. */
export const livesHtml = (n: number, max = 3) => Array.from({ length: max }, (_, i) => `<i class="life ${i < n ? 'on' : ''}"></i>`).join('');
