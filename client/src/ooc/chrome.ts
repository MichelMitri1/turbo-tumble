/**
 * Retro desktop-browser dressing shared by the big screen and phones: the logo, the window's toolbar
 * icons, and the tiled icon patterns behind each "site" the game visits. All drawn here (original).
 */

/** The logo: a faceted speech bubble with a cursor, chunky outlined lettering over it. */
export function logoHtml(cls = ''): string {
  return `<div class="oc-logo ${cls}"><svg class="badge" viewBox="0 0 300 220" aria-hidden="true">
    <polygon points="40,20 150,6 262,22 288,96 262,166 170,176 120,214 128,174 40,164 12,94" fill="#16103a"/>
    <polygon points="46,28 150,14 150,92 20,94" fill="#ff4fa0"/><polygon points="150,14 256,30 280,96 150,92" fill="#e2308a"/>
    <polygon points="20,94 150,92 128,168 46,158" fill="#c4227a"/><polygon points="150,92 280,96 256,160 128,168" fill="#a6196b"/>
    <polygon points="128,168 166,170 126,204" fill="#8a1559"/>
    <polygon points="46,28 150,14 92,52" fill="#ff7ab9" opacity=".8"/><polygon points="150,14 256,30 200,48" fill="#ff5fab" opacity=".6"/>
    <g transform="translate(222 112) rotate(-14)"><polygon points="0,0 0,58 14,45 24,68 34,63 24,41 42,40" fill="#fff" stroke="#16103a" stroke-width="5" stroke-linejoin="round"/></g>
  </svg><div class="words"><span class="w1">out of</span><span class="w2">CONTEXT</span></div></div>`;
}

export const miniLogo = () => `<svg viewBox="0 0 32 32" aria-hidden="true"><polygon points="4,4 28,3 30,20 16,22 9,30 10,22 2,20" fill="#ff4fa0" stroke="#16103a" stroke-width="2" stroke-linejoin="round"/><polygon points="17,8 17,19 20,16 22,21 24,20 22,15 26,15" fill="#fff" stroke="#16103a" stroke-width="1.4" stroke-linejoin="round"/></svg>`;

/** Back / forward / stop / reload / home, chunky and shaded. */
export const navIcons = () => `
  <span class="nb"><svg viewBox="0 0 40 40"><polygon points="4,20 20,6 20,14 36,14 36,26 20,26 20,34" fill="#b9bcc4" stroke="#55585f" stroke-width="2" stroke-linejoin="round"/><polygon points="4,20 20,6 20,14 36,14 36,20" fill="#e2e4ea"/></svg></span>
  <span class="nb"><svg viewBox="0 0 40 40"><polygon points="36,20 20,6 20,14 4,14 4,26 20,26 20,34" fill="#b9bcc4" stroke="#55585f" stroke-width="2" stroke-linejoin="round"/><polygon points="36,20 20,6 20,14 4,14 4,20" fill="#e2e4ea"/></svg></span>
  <span class="nb"><svg viewBox="0 0 40 40"><path d="M9 6 L20 15 L31 6 L35 10 L25 20 L35 30 L31 34 L20 25 L9 34 L5 30 L15 20 L5 10 Z" fill="#e8322b" stroke="#7a1310" stroke-width="2" stroke-linejoin="round"/><path d="M9 6 L20 15 L31 6 L35 10 L25 20 L20 16 L15 20 L5 10 Z" fill="#ff6a55"/></svg></span>
  <span class="nb"><svg viewBox="0 0 40 40"><path d="M8 26 C8 12 26 8 32 18 L36 12 L36 28 L21 26 L27 21 C23 15 14 16 14 26 Z" fill="#4cbb34" stroke="#1d5a12" stroke-width="2" stroke-linejoin="round"/><path d="M8 26 C8 12 26 8 32 18 L29 19 C24 12 14 14 14 26 Z" fill="#87e061"/></svg></span>
  <span class="nb"><svg viewBox="0 0 40 40"><polygon points="20,4 37,19 32,19 32,35 8,35 8,19 3,19" fill="#2f7fe0" stroke="#123a70" stroke-width="2" stroke-linejoin="round"/><polygon points="20,4 37,19 20,19" fill="#5aa4ff"/><rect x="16" y="24" width="8" height="11" fill="#123a70"/></svg></span>`;

export const globeIcon = () => `<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="#3d8fe0" stroke="#163f73" stroke-width="1.5"/><path d="M5 6 C8 5 9 8 7 10 C5 12 7 14 9 15 M12 4 C14 7 12 8 14 10 C16 11 15 13 13 15" stroke="#5cc64a" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`;

/** Tiled outline icons for the page backgrounds. */
const PAT: Record<string, string> = {
  camera: '<rect x="6" y="14" width="36" height="24" rx="4"/><circle cx="24" cy="26" r="7"/><path d="M16 14 L19 9 L29 9 L32 14"/>',
  bubble: '<path d="M8 10 H40 V32 H22 L14 39 V32 H8 Z"/>',
  pencil: '<path d="M10 38 L12 30 L32 10 L38 16 L18 36 Z M28 14 L34 20"/>',
  question: '<path d="M17 17 C17 9 31 9 31 17 C31 23 24 23 24 30"/><circle cx="24" cy="37" r="1.5"/>',
  heart: '<path d="M24 38 C8 28 8 14 17 13 C21 13 23 16 24 18 C25 16 27 13 31 13 C40 14 40 28 24 38 Z"/>',
  trophy: '<path d="M15 9 H33 V20 C33 26 29 29 24 29 C19 29 15 26 15 20 Z M15 13 H9 C9 20 12 22 15 22 M33 13 H39 C39 20 36 22 33 22 M24 29 V35 M17 39 H31"/>',
  star: '<path d="M24 7 L29 18 L41 19 L32 27 L35 39 L24 33 L13 39 L16 27 L7 19 L19 18 Z"/>',
  news: '<rect x="8" y="9" width="32" height="30" rx="2"/><path d="M13 16 H35 M13 22 H24 M13 28 H24 M13 34 H24"/><rect x="28" y="22" width="7" height="12"/>',
  cursor: '<path d="M16 8 L16 36 L23 29 L28 40 L32 38 L27 27 L36 27 Z"/>',
};

export type Pattern = keyof typeof PAT;

export function patternUrl(p: Pattern, color = 'rgba(255,255,255,0.09)'): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='96' height='96' viewBox='0 0 96 96'><g fill='none' stroke='${color}' stroke-width='2.6' stroke-linejoin='round' stroke-linecap='round'>${PAT[p]}<g transform='translate(48 48) rotate(-12 24 24)'>${PAT[p]}</g></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** What each phase of the game "browses": a URL, a page colour and a tiled icon. */
export interface Site { path: string; bg: string; pat: Pattern }
export const SITES: Record<string, Site> = {
  home: { path: '', bg: '#2f6f8f', pat: 'cursor' },
  lobby: { path: '/signup', bg: '#1f7a84', pat: 'cursor' },
  intro: { path: '/welcome', bg: '#3a2f7a', pat: 'star' },
  answer: { path: '/survey', bg: '#244b8c', pat: 'question' },
  twist: { path: '/compose', bg: '#7a2f5e', pat: 'pencil' },
  twistPhoto: { path: '/photosharing/upload', bg: '#5b2b52', pat: 'camera' },
  show: { path: '/feed', bg: '#5b2b52', pat: 'bubble' },
  showPhoto: { path: '/photosharing', bg: '#5b2b52', pat: 'camera' },
  vote: { path: '/feed/vote', bg: '#4b2a5e', pat: 'heart' },
  results: { path: '/context', bg: '#1f5e70', pat: 'news' },
  scores: { path: '/leaderboard', bg: '#2a3f7a', pat: 'trophy' },
  final: { path: '/trending', bg: '#7a2b3e', pat: 'heart' },
  podium: { path: '/hall-of-fame', bg: '#6b4a12', pat: 'trophy' },
};
