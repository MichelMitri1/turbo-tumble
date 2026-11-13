/**
 * Sticky Jack's world, in sim metres: x to the right, y away from the toss line (you stand at y = 0),
 * z up. A suction dart: 40 mm silicone cup in front, a weighted nose, a soft stem and four fins, a
 * flat end cap on the back (what a "jumpover" sticks to). Real sets are all-silicone, ~13 cm long.
 *
 * Data only (no three.js) — the server imports this to resolve throws.
 */
export const DART = {
  /** Suction cup radius (m) — two cups touch at 2 × this. */
  cupR: 0.02,
  /** Cup height: below this two darts' cups can touch. */
  cupH: 0.011,
  stemR: 0.0075,
  /** Base of the cup to the flat back cap. */
  height: 0.128,
  /** The end cap you can stack on. */
  topR: 0.014,
};

export type SurfaceId = 'kitchen' | 'patio' | 'rooftop';

export interface Surface {
  id: SurfaceId;
  name: string;
  blurb: string;
  /** The play surface's height (a floor is 0, a table 0.74). */
  z: number;
  /** Where darts can stick: a rectangle (half sizes) or a disc, centred at (cx, cy). */
  shape: { kind: 'rect'; cx: number; cy: number; hw: number; hd: number } | { kind: 'disc'; cx: number; cy: number; r: number };
  /** How well the cups seal (glass > tiles > sealed concrete). */
  grip: number;
  /** Where your darts land when you aim at nothing in particular (the middle of the area). */
  home: [number, number];
}

export const SURFACES: Surface[] = [
  { id: 'kitchen', name: 'Kitchen Floor', blurb: 'Glossy tiles, the fridge humming — the classic.', z: 0, shape: { kind: 'rect', cx: 0, cy: 2.95, hw: 1.55, hd: 1.15 }, grip: 1, home: [0, 2.7] },
  { id: 'patio', name: 'Garden Table', blurb: 'A round glass table at golden hour. Miss it and you’re in the grass.', z: 0.74, shape: { kind: 'disc', cx: 0, cy: 2.35, r: 0.6 }, grip: 1.04, home: [0, 2.35] },
  { id: 'rooftop', name: 'Rooftop', blurb: 'A taped-off epoxy pad, string lights and the city at night.', z: 0, shape: { kind: 'rect', cx: 0, cy: 3.05, hw: 1.2, hd: 1.2 }, grip: 0.95, home: [0, 2.9] },
];
export const SURFACE_BY_ID = Object.fromEntries(SURFACES.map((s) => [s.id, s])) as Record<SurfaceId, Surface>;

/** Inside the stickable area? */
export function onSurface(s: Surface, x: number, y: number): boolean {
  const sh = s.shape;
  if (sh.kind === 'disc') return Math.hypot(x - sh.cx, y - sh.cy) <= sh.r - 0.005;
  return Math.abs(x - sh.cx) <= sh.hw && Math.abs(y - sh.cy) <= sh.hd;
}

/** The height of whatever is under (x, y): the table top, else the ground. */
export function groundZ(s: Surface, x: number, y: number): number {
  if (s.shape.kind === 'disc') return Math.hypot(x - s.shape.cx, y - s.shape.cy) <= s.shape.r ? s.z : 0;
  return s.z;
}

export interface DartColor {
  id: string;
  name: string;
  hex: string;
}
/** Player colours (the jack is always black). */
export const COLORS: DartColor[] = [
  { id: 'cherry', name: 'Cherry', hex: '#e8352b' },
  { id: 'lagoon', name: 'Lagoon', hex: '#16bfd4' },
  { id: 'sunny', name: 'Sunny', hex: '#ffbf1f' },
  { id: 'bubblegum', name: 'Bubblegum', hex: '#ff5fa8' },
  { id: 'lime', name: 'Lime', hex: '#78d23a' },
  { id: 'grape', name: 'Grape', hex: '#8a55ff' },
];
export const COLOR_BY_ID = Object.fromEntries(COLORS.map((c) => [c.id, c])) as Record<string, DartColor>;
export const JACK_HEX = '#17171a';

/** Target mat rings (radius of the cup's outer edge to score the ring), from the bull out. */
export const TARGET_RINGS: Array<{ r: number; pts: number }> = [
  { r: 0.09, pts: 3 },
  { r: 0.2, pts: 2 },
  { r: 0.33, pts: 1 },
];
/** Tic-tac grid: 4 × 4 cells of this size, centred on the area. */
export const GRID = { n: 4, cell: 0.17 };
