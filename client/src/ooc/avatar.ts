import { HUES, type OcPlayer } from './protocol';

/**
 * Default profile pictures: eight little internet critters (cursor, egg, cloud, ghost, blob, cube,
 * moon, cactus), each on its own colour. A player's selfie replaces it when they take one.
 */
const FACE = (x: number, y: number, s = 1) => `
  <ellipse cx="${x - 7 * s}" cy="${y}" rx="${3.6 * s}" ry="${4.6 * s}" fill="#0c0a1f"/>
  <ellipse cx="${x + 7 * s}" cy="${y}" rx="${3.6 * s}" ry="${4.6 * s}" fill="#0c0a1f"/>
  <circle cx="${x - 6 * s}" cy="${y - 1.6 * s}" r="${1.2 * s}" fill="#fff"/>
  <circle cx="${x + 8 * s}" cy="${y - 1.6 * s}" r="${1.2 * s}" fill="#fff"/>
  <path d="M${x - 5 * s} ${y + 8 * s} q${5 * s} ${4.5 * s} ${10 * s} 0" stroke="#0c0a1f" stroke-width="${2.4 * s}" fill="none" stroke-linecap="round"/>`;

const BODIES: string[] = [
  // cursor
  `<path d="M34 16 L34 76 L48 63 L57 84 L67 79 L58 59 L77 58 Z" fill="#fff" stroke="#0c0a1f" stroke-width="3.5" stroke-linejoin="round"/>${FACE(46, 46, 0.8)}`,
  // egg
  `<path d="M50 14 C70 14 80 44 80 60 C80 78 67 88 50 88 C33 88 20 78 20 60 C20 44 30 14 50 14Z" fill="#fff6de" stroke="#0c0a1f" stroke-width="3.5"/>${FACE(50, 56)}`,
  // cloud
  `<path d="M24 74 C10 74 10 54 24 52 C22 36 42 30 50 42 C56 28 80 32 78 50 C92 52 90 74 76 74 Z" fill="#fff" stroke="#0c0a1f" stroke-width="3.5" stroke-linejoin="round"/>${FACE(50, 58)}`,
  // ghost
  `<path d="M24 86 L24 44 C24 24 38 14 50 14 C62 14 76 24 76 44 L76 86 L67 78 L58 86 L50 78 L42 86 L33 78 Z" fill="#f0ecff" stroke="#0c0a1f" stroke-width="3.5" stroke-linejoin="round"/>${FACE(50, 46)}`,
  // blob
  `<path d="M18 62 C14 36 34 18 54 20 C76 22 88 40 84 60 C80 82 62 88 46 86 C30 84 20 76 18 62Z" fill="#ffe3f1" stroke="#0c0a1f" stroke-width="3.5"/>${FACE(50, 54)}`,
  // cube
  `<path d="M22 36 L50 22 L78 36 L78 70 L50 84 L22 70 Z" fill="#e6fbff" stroke="#0c0a1f" stroke-width="3.5" stroke-linejoin="round"/><path d="M22 36 L50 50 L78 36 M50 50 L50 84" stroke="#0c0a1f" stroke-width="2.5" fill="none" opacity=".35"/>${FACE(50, 62, 0.8)}`,
  // moon
  `<path d="M66 16 C44 16 26 32 26 54 C26 74 42 88 62 88 C72 88 80 84 84 78 C60 80 46 66 46 48 C46 34 54 22 66 16Z" fill="#fff8c4" stroke="#0c0a1f" stroke-width="3.5" stroke-linejoin="round"/>${FACE(44, 56, 0.75)}`,
  // cactus
  `<path d="M40 88 L40 26 C40 14 60 14 60 26 L60 88 Z M40 58 L28 58 C22 58 20 52 20 46 L20 38 C20 32 30 32 30 38 L30 48 L40 48 M60 50 L72 50 L72 40 C72 34 80 34 80 40 L80 50 C80 58 76 60 70 60 L60 60" fill="#e9ffd0" stroke="#0c0a1f" stroke-width="3.5" stroke-linejoin="round"/>${FACE(50, 40, 0.7)}`,
];

export const hueOf = (avatar: number) => HUES[avatar % HUES.length]!;

/** A profile picture: the player's selfie if they took one, else their critter. */
export function avatarHtml(p: Pick<OcPlayer, 'id' | 'avatar'> | undefined, faces: Record<string, string>, cls = ''): string {
  if (!p) return `<span class="pfp ${cls}"></span>`;
  const face = faces[p.id];
  if (face) return `<span class="pfp ${cls}" style="--hue:${hueOf(p.avatar)}"><img src="${face}" alt=""/></span>`;
  return `<span class="pfp ${cls}" style="--hue:${hueOf(p.avatar)}">${critter(p.avatar)}</span>`;
}

export function critter(avatar: number): string {
  return `<svg viewBox="0 0 100 100" aria-hidden="true">${BODIES[avatar % BODIES.length]}</svg>`;
}

/** Shrink a photo the player picked to a square ~160px JPEG data URL (selfies). */
export async function shrinkPhoto(file: File, size = 160): Promise<string> {
  const bmp = await createImageBitmap(file);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const s = Math.min(bmp.width, bmp.height);
  g.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size);
  bmp.close();
  for (const q of [0.78, 0.65, 0.5, 0.4]) {
    const d = c.toDataURL('image/jpeg', q);
    if (d.length < 22_000) return d;
  }
  return c.toDataURL('image/jpeg', 0.3);
}
