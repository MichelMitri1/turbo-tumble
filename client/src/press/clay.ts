/**
 * Punchline Press, claymation edition: shared art pieces. Everything looks hand-squished from
 * plasticine: lumpy letters in mixed clay colours, a blobby host ("Gloop") with googly eyes, and a
 * "boil" (three displacement filters swapped at ~8 fps, defined in the page HTML) that makes edges
 * shimmer like frame-by-frame stop motion.
 */

/** Clay colours: [face, shade]. */
export const CLAY: Array<[string, string]> = [
  ['#ff5b3a', '#c23a20'], // tomato
  ['#ffc531', '#d18f0d'], // sunflower
  ['#38d37f', '#1c9a55'], // mint
  ['#ff7bbd', '#cf4b8d'], // bubblegum
  ['#4fb8ff', '#2381c7'], // sky
  ['#fff1d6', '#d9bf95'], // cream
];

const rot = (i: number, k = 1) => (((i * 47) % 11) - 5) * 0.9 * k;

/** Lumpy multicolour letters. `size`: 'big' animates each letter in, 'tiny' is static. */
export function logoHtml(size: 'big' | 'mid' | 'tiny' = 'big'): string {
  let n = 0;
  const word = (w: string) =>
    `<span class="w">${[...w]
      .map((ch) => {
        const i = n++;
        const [c, cd] = CLAY[(i * 2 + (i > 8 ? 1 : 0)) % 5]!;
        return `<span style="--c:${c};--cd:${cd};--r:${rot(i)}deg;--y:${(((i * 31) % 7) - 3) * 1.4}px;--d:${(i * 0.06).toFixed(2)}s">${ch}</span>`;
      })
      .join('')}</span>`;
  return `<div class="logo ${size}"><div class="boil">${word('Punchline')}${word('Press')}</div></div>`;
}

/** Big clay title text: each word in one colour, letters slightly jostled. */
export function clayTitle(text: string, start = 0): string {
  let n = 0;
  return text
    .split(' ')
    .map((w, wi) => {
      const [c, cd] = CLAY[(start + wi) % 5]!;
      return `<span class="w" style="--c:${c};--cd:${cd}">${[...w].map((ch) => `<span style="--r:${rot(n++, 0.6)}deg">${ch}</span>`).join('')}</span>`;
    })
    .join(' ');
}

/**
 * Gloop, the host: a tangerine clay blob with googly eyes, a bow tie and a tiny hat. Its mouth
 * flaps (in stop-motion steps) whenever the narrator is talking — see setHostTalking.
 */
export function hostSvg(cls = ''): string {
  return `<svg class="host ${cls}" viewBox="0 0 200 220" aria-hidden="true"><g class="boil">
    <ellipse cx="100" cy="206" rx="70" ry="10" fill="#000" opacity=".25"/>
    <path d="M100 52 C150 50 178 92 176 140 C174 186 140 204 100 204 C58 204 24 188 24 140 C24 92 52 54 100 52Z" fill="#ff8a3d"/>
    <path d="M100 52 C150 50 178 92 176 140 C174 186 140 204 100 204 C58 204 24 188 24 140 C24 92 52 54 100 52Z" fill="url(#pp-hi)"/>
    <path d="M100 52 C150 50 178 92 176 140 C174 186 140 204 100 204 C58 204 24 188 24 140 C24 92 52 54 100 52Z" fill="url(#pp-sh)"/>
    <path d="M62 170 q10 8 22 4 M118 176 q14 2 22 -8" stroke="#c9601f" stroke-width="3" fill="none" stroke-linecap="round" opacity=".6"/>
    <g class="hat"><ellipse cx="104" cy="60" rx="44" ry="10" fill="#2a1747"/><path d="M78 60 C78 30 82 18 104 18 C126 18 130 30 130 60Z" fill="#2a1747"/><path d="M79 50 h50 v8 h-50z" fill="#ff5b3a"/><ellipse cx="96" cy="30" rx="8" ry="5" fill="#fff" opacity=".18"/></g>
    <g class="eyes">
      <circle cx="74" cy="112" r="22" fill="#fff"/><circle cx="128" cy="110" r="25" fill="#fff"/>
      <circle class="pupil" cx="78" cy="116" r="10" fill="#1d1030"/><circle class="pupil" cx="132" cy="114" r="11" fill="#1d1030"/>
      <circle cx="82" cy="111" r="3" fill="#fff"/><circle cx="137" cy="108" r="3.4" fill="#fff"/>
      <g class="lids"><path d="M50 112 a24 24 0 0 1 48 0z" fill="#ff8a3d"/><path d="M102 110 a26 26 0 0 1 52 0z" fill="#ff8a3d"/></g>
    </g>
    <g class="mouth"><path d="M78 148 C88 168 116 168 126 148 C114 154 90 154 78 148Z" fill="#4a1220"/><ellipse class="tongue" cx="102" cy="160" rx="10" ry="4" fill="#ff7bbd"/></g>
    <g class="tie"><path d="M100 190 L76 178 L78 204 Z M100 190 L124 178 L122 204 Z" fill="#38d37f"/><circle cx="100" cy="191" r="7" fill="#1c9a55"/></g>
  </g></svg>`;
}

let talking = false;
/** Called from the narrator's talking hook: every host on the page flaps its mouth. */
export function setHostTalking(on: boolean): void {
  talking = on;
  document.querySelectorAll('.host').forEach((h) => h.classList.toggle('talk', on));
}
/** For hosts created mid-sentence. */
export const hostTalking = () => talking;
