/**
 * Recutting what you have built. Every piece is ruled into panels a metre or so wide: a wall is four across and three
 * high, a floor or roof four by four, a ramp four lanes. `cut` is a bit for each panel that has been sawn out.
 */
import { CELL, STOREY, type PieceKind } from './config';
import type { Rise } from './island';

export interface Bounds { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }
export interface Shape extends Bounds { piece: PieceKind; rise: Rise; cut: number }
const GRID: Record<PieceKind, [number, number]> = { wall: [4, 3], floor: [4, 4], cap: [4, 4], ramp: [4, 1] };
export const grid = (k: PieceKind): [number, number] => GRID[k];
/** Every panel gone. */
export const whole = (k: PieceKind): number => (1 << (GRID[k][0] * GRID[k][1])) - 1;
/** Runs across the panels: x, unless the piece is a wall seen edge-on along z or a ramp whose lanes lie along z. */
const alongZ = (s: Shape) => (s.piece === 'wall' ? s.x1 - s.x0 < 1 : s.piece === 'ramp' && s.rise < 3);

/** The space taken up by panels u0..u1 across and v0..v1 up (or back). */
export function patch(s: Shape, u0: number, v0: number, u1: number, v1: number): Bounds {
  const [, rows] = GRID[s.piece], a = CELL / 4, h = STOREY / rows, b: Bounds = { x0: s.x0, y0: s.y0, z0: s.z0, x1: s.x1, y1: s.y1, z1: s.z1 };
  if (alongZ(s)) { b.z0 = s.z0 + u0 * a; b.z1 = s.z0 + u1 * a; } else { b.x0 = s.x0 + u0 * a; b.x1 = s.x0 + u1 * a; }
  if (s.piece === 'wall') { b.y0 = s.y0 + v0 * h; b.y1 = s.y0 + v1 * h; }
  else if (s.piece !== 'ramp') { b.z0 = s.z0 + v0 * a; b.z1 = s.z0 + v1 * a; }
  return b;
}
/** Which panel a point on the piece falls in. */
export function panelAt(s: Shape, x: number, y: number, z: number): number {
  const [cols, rows] = GRID[s.piece], clamp = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor(v)));
  const u = clamp(alongZ(s) ? z - s.z0 : x - s.x0, cols), v = s.piece === 'wall' ? clamp(((y - s.y0) / STOREY) * rows, rows) : s.piece === 'ramp' ? 0 : clamp(z - s.z0, rows);
  return v * cols + u;
}
/** What is left, as few boxes as will cover it. */
export function remains(s: Shape): Bounds[] {
  const [cols, rows] = GRID[s.piece], out: Bounds[] = [];
  let left = whole(s.piece) & ~s.cut;
  for (let v = 0; v < rows; v++) for (let u = 0; u < cols; u++) {
    const has = (a: number, b: number) => (left >> (b * cols + a)) & 1;
    if (!has(u, v)) continue;
    let w = 1, h = 1;
    while (u + w < cols && has(u + w, v)) w++;
    const row = (b: number) => { for (let a = u; a < u + w; a++) if (!has(a, b)) return false; return true; };
    while (v + h < rows && row(v + h)) h++;
    for (let b = v; b < v + h; b++) for (let a = u; a < u + w; a++) left &= ~(1 << (b * cols + a));
    out.push(patch(s, u, v, u + w, v + h));
  }
  return out;
}

const mask = (...rows: string[]) => rows.reverse().reduce((m, r, v) => m | [...r].reduce((n, c, u) => n | (c === '.' ? 1 << (v * r.length + u) : 0), 0), 0);
/** Cuts worth having to hand, drawn as you would see them ('.' is sawn out). */
export const READY: Record<PieceKind, Array<{ name: string; cut: number }>> = {
  wall: [
    { name: 'Whole', cut: 0 },
    { name: 'Doorway', cut: mask('####', '#.##', '#.##') },
    { name: 'Window', cut: mask('####', '#..#', '####') },
    { name: 'Lookout slits', cut: mask('####', '.##.', '####') },
    { name: 'Gateway', cut: mask('####', '#..#', '#..#') },
    { name: 'Breastwork', cut: mask('....', '....', '####') },
    { name: 'Half width', cut: mask('##..', '##..', '##..') },
    { name: 'Stepped', cut: mask('#...', '##..', '####') },
  ],
  floor: [
    { name: 'Whole', cut: 0 },
    { name: 'Hatch', cut: mask('####', '#..#', '#..#', '####') },
    { name: 'Half', cut: mask('....', '....', '####', '####') },
    { name: 'Corner', cut: mask('....', '....', '##..', '##..') },
    { name: 'Gangway', cut: mask('#..#', '#..#', '#..#', '#..#') },
    { name: 'Ledge', cut: mask('....', '....', '....', '####') },
  ],
  cap: [],
  ramp: [
    { name: 'Whole', cut: 0 },
    { name: 'Left half', cut: mask('..##') },
    { name: 'Right half', cut: mask('##..') },
    { name: 'Plank', cut: mask('.#..') ^ 15 },
  ],
};
READY.cap = READY.floor;

/** The same cut the other way round: walls and ramps mirrored, floors a quarter turned. */
export function turned(k: PieceKind, cut: number): number {
  const [cols, rows] = GRID[k];
  let n = 0;
  for (let v = 0; v < rows; v++) for (let u = 0; u < cols; u++) if ((cut >> (v * cols + u)) & 1) n |= 1 << (k === 'floor' || k === 'cap' ? u * cols + (3 - v) : v * cols + (cols - 1 - u));
  return n;
}
/** Battens round every edge of what is left, so a sawn opening is finished off like the rest of it. */
export function battens(s: Shape): Bounds[] {
  const [cols, rows] = GRID[s.piece], out: Bounds[] = [], w = 0.075, d = 0.045;
  if (s.piece === 'ramp') return out;
  const has = (u: number, v: number) => u >= 0 && v >= 0 && u < cols && v < rows && !((s.cut >> (v * cols + u)) & 1);
  const add = (u0: number, v0: number, u1: number, v1: number) => {
    const b = patch(s, u0, v0, u1, v1), up = u0 === u1, z = alongZ(s), wall = s.piece === 'wall';
    // Fatten the line both ways, then proud of the face.
    if (wall ? !up : false) { b.y0 -= w; b.y1 += w; } else if (wall ? z : !up) { b.z0 -= w; b.z1 += w; } else { b.x0 -= w; b.x1 += w; }
    if (!wall) { b.y0 -= d; b.y1 += d; } else if (z) { b.x0 -= d; b.x1 += d; } else { b.z0 -= d; b.z1 += d; }
    out.push(b);
  };
  for (let u = 0; u <= cols; u++) for (let v = 0, from = -1; v <= rows; v++) { const e = v < rows && has(u - 1, v) !== has(u, v); if (e && from < 0) from = v; if (!e && from >= 0) { add(u, from, u, v); from = -1; } }
  for (let v = 0; v <= rows; v++) for (let u = 0, from = -1; u <= cols; u++) { const e = u < cols && has(u, v - 1) !== has(u, v); if (e && from < 0) from = u; if (!e && from >= 0) { add(from, v, u, v); from = -1; } }
  return out;
}

/** Gaps a door will hang in: one or two panels wide, open from the ground to two panels up, with something above and to each side. */
export function doorways(k: PieceKind, cut: number): Array<[number, number]> {
  if (k !== 'wall') return [];
  const [cols] = GRID.wall, out: Array<[number, number]> = [], bit = (u: number, v: number) => (cut >> (v * cols + u)) & 1, gap = (u: number) => u < cols && bit(u, 0) && bit(u, 1) && !bit(u, 2), shut = (u: number) => u < 0 || u >= cols || (!bit(u, 0) && !bit(u, 1));
  for (let u = 0; u < cols; u++) {
    if (!gap(u) || !shut(u - 1)) continue;
    const w = gap(u + 1) ? 2 : 1;
    if (shut(u + w)) out.push([u, u + w]);
    u += w;
  }
  return out;
}
/** The space a shut door fills: thinner than the wall it hangs in. */
export function leaf(s: Shape, [u0, u1]: [number, number]): Bounds {
  const b = patch(s, u0, 0, u1, 2);
  if (alongZ(s)) { b.x0 += 0.05; b.x1 -= 0.05; } else { b.z0 += 0.05; b.z1 -= 0.05; }
  return b;
}
