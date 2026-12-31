/**
 * Static world colliders: oriented boxes (walls, barriers, guard rails, ramps, bridge decks,
 * buildings, tree trunks) in a uniform XZ grid. Nodes and wheels test only their cell.
 */
export interface Box {
  cx: number;
  cy: number;
  cz: number;
  /** Unit axes (rows): local x, y, z in world space. */
  ax: [number, number, number];
  ay: [number, number, number];
  az: [number, number, number];
  hx: number;
  hy: number;
  hz: number;
  grip: number;
  /** Surface id for tires driving on top (bridge decks, ramps). */
  surf: number;
  kind: string;
}

export const CELL = 16;

export class Statics {
  readonly boxes: Box[] = [];
  private grid = new Map<number, number[]>();
  // Flattened copy for the hot loop: 18 floats per box.
  data = new Float64Array(0);
  /** 1 for rails and barriers: narrow enough to slip between two nodes of a car. */
  ridge = new Uint8Array(0);

  add(b: Box): number {
    const id = this.boxes.length;
    this.boxes.push(b);
    // World AABB of the box.
    const ex = Math.abs(b.ax[0]) * b.hx + Math.abs(b.ay[0]) * b.hy + Math.abs(b.az[0]) * b.hz;
    const ez = Math.abs(b.ax[2]) * b.hx + Math.abs(b.ay[2]) * b.hy + Math.abs(b.az[2]) * b.hz;
    const x0 = Math.floor((b.cx - ex - 1) / CELL);
    const x1 = Math.floor((b.cx + ex + 1) / CELL);
    const z0 = Math.floor((b.cz - ez - 1) / CELL);
    const z1 = Math.floor((b.cz + ez + 1) / CELL);
    for (let x = x0; x <= x1; x++)
      for (let z = z0; z <= z1; z++) {
        const k = key(x, z);
        let l = this.grid.get(k);
        if (!l) this.grid.set(k, (l = []));
        l.push(id);
      }
    return id;
  }

  /** Box from a centre, size and yaw/pitch/roll (radians, applied yaw → pitch → roll). */
  addBox(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, yaw = 0, pitch = 0, roll = 0, kind = 'wall', grip = 0.6, surf = 6): number {
    const [ax, ay, az] = axesFromEuler(yaw, pitch, roll);
    return this.add({ cx, cy, cz, ax, ay, az, hx: sx / 2, hy: sy / 2, hz: sz / 2, grip, surf, kind });
  }

  finalize(): void {
    const d = new Float64Array(this.boxes.length * 18);
    this.boxes.forEach((b, i) => {
      d.set([b.cx, b.cy, b.cz, ...b.ax, ...b.ay, ...b.az, b.hx, b.hy, b.hz, b.grip, b.surf, 0], i * 18);
    });
    this.data = d;
    this.ridge = Uint8Array.from(this.boxes, (b) => ((b.kind === 'rail' || b.kind === 'barrier') && b.hx < 0.35 && b.hz > 0.9 ? 1 : 0));
  }

  cellList(x: number, z: number): number[] | undefined {
    return this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  }

  /**
   * Deepest contact of a sphere (radius r, r = 0 for a point) at p against boxes in its cell.
   * out = [pen, nx, ny, nz, grip, surf]; returns false when free.
   */
  contact(px: number, py: number, pz: number, r: number, out: Float64Array): boolean {
    const list = this.cellList(px, pz);
    if (!list) return false;
    const d = this.data;
    let best = 0;
    for (let k = 0; k < list.length; k++) {
      const o = list[k]! * 18;
      const dx = px - d[o]!;
      const dy = py - d[o + 1]!;
      const dz = pz - d[o + 2]!;
      const hx = d[o + 12]!;
      const hy = d[o + 13]!;
      const hz = d[o + 14]!;
      const lx = dx * d[o + 3]! + dy * d[o + 4]! + dz * d[o + 5]!;
      if (lx > hx + r || lx < -hx - r) continue;
      const ly = dx * d[o + 6]! + dy * d[o + 7]! + dz * d[o + 8]!;
      if (ly > hy + r || ly < -hy - r) continue;
      const lz = dx * d[o + 9]! + dy * d[o + 10]! + dz * d[o + 11]!;
      if (lz > hz + r || lz < -hz - r) continue;
      let pen: number;
      let nx: number, ny: number, nz: number;
      // Closest point on the box to the centre.
      const cx = lx > hx ? hx : lx < -hx ? -hx : lx;
      const cy = ly > hy ? hy : ly < -hy ? -hy : ly;
      const cz = lz > hz ? hz : lz < -hz ? -hz : lz;
      const ox = lx - cx;
      const oy = ly - cy;
      const oz = lz - cz;
      const dist2 = ox * ox + oy * oy + oz * oz;
      if (dist2 > 1e-12) {
        // Centre outside the box: sphere overlap.
        const dist = Math.sqrt(dist2);
        pen = r - dist;
        if (pen <= 0) continue;
        const lnx = ox / dist;
        const lny = oy / dist;
        const lnz = oz / dist;
        nx = lnx * d[o + 3]! + lny * d[o + 6]! + lnz * d[o + 9]!;
        ny = lnx * d[o + 4]! + lny * d[o + 7]! + lnz * d[o + 10]!;
        nz = lnx * d[o + 5]! + lny * d[o + 8]! + lnz * d[o + 11]!;
      } else {
        // Inside: push out through the nearest face.
        const px1 = hx - Math.abs(lx);
        const py1 = hy - Math.abs(ly);
        const pz1 = hz - Math.abs(lz);
        if (py1 <= px1 && py1 <= pz1) {
          pen = py1 + r;
          const s = ly >= 0 ? 1 : -1;
          nx = d[o + 6]! * s;
          ny = d[o + 7]! * s;
          nz = d[o + 8]! * s;
        } else if (px1 <= pz1) {
          pen = px1 + r;
          const s = lx >= 0 ? 1 : -1;
          nx = d[o + 3]! * s;
          ny = d[o + 4]! * s;
          nz = d[o + 5]! * s;
        } else {
          pen = pz1 + r;
          const s = lz >= 0 ? 1 : -1;
          nx = d[o + 9]! * s;
          ny = d[o + 10]! * s;
          nz = d[o + 11]! * s;
        }
      }
      if (pen > best) {
        best = pen;
        out[0] = pen;
        out[1] = nx;
        out[2] = ny;
        out[3] = nz;
        out[4] = d[o + 15]!;
        out[5] = d[o + 16]!;
      }
    }
    return best > 0;
  }

  /** Highest box top under (x, z) — for spawning on bridges. */
  /** First hit (fraction 0..1) of the segment o → o + d against any box, or 1 when clear. */
  segment(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, skip = 'cone'): number {
    let tMin = 1;
    const seen = new Set<number>();
    const x0 = Math.floor(Math.min(ox, ox + dx) / CELL),
      x1 = Math.floor(Math.max(ox, ox + dx) / CELL);
    const z0 = Math.floor(Math.min(oz, oz + dz) / CELL),
      z1 = Math.floor(Math.max(oz, oz + dz) / CELL);
    for (let cx = x0; cx <= x1; cx++)
      for (let cz = z0; cz <= z1; cz++) {
        const list = this.grid.get(key(cx, cz));
        if (!list) continue;
        for (const id of list) {
          if (seen.has(id)) continue;
          seen.add(id);
          const b = this.boxes[id]!;
          if (b.kind === skip) continue;
          // Slab test in box space.
          const rx = ox - b.cx,
            ry = oy - b.cy,
            rz = oz - b.cz;
          let t0 = 0,
            t1 = tMin;
          let hit = true;
          for (const [a, h] of [[b.ax, b.hx], [b.ay, b.hy], [b.az, b.hz]] as [[number, number, number], number][]) {
            const p = rx * a[0] + ry * a[1] + rz * a[2];
            const q = dx * a[0] + dy * a[1] + dz * a[2];
            if (Math.abs(q) < 1e-9) {
              if (Math.abs(p) > h) {
                hit = false;
                break;
              }
              continue;
            }
            let ta = (-h - p) / q,
              tb = (h - p) / q;
            if (ta > tb) [ta, tb] = [tb, ta];
            t0 = Math.max(t0, ta);
            t1 = Math.min(t1, tb);
            if (t0 > t1) {
              hit = false;
              break;
            }
          }
          if (hit && t0 > 0 && t0 < tMin) tMin = t0;
        }
      }
    return tMin;
  }

  topAt(x: number, z: number, below = 1e9): number {
    let best = -1e9;
    const list = this.cellList(x, z);
    if (!list) return best;
    for (const id of list) {
      const b = this.boxes[id]!;
      if (b.ay[1] < 0.8) continue;
      const dx = x - b.cx;
      const dz = z - b.cz;
      const lx = dx * b.ax[0] + dz * b.ax[2];
      const lz = dx * b.az[0] + dz * b.az[2];
      if (Math.abs(lx) > b.hx || Math.abs(lz) > b.hz) continue;
      // Top plane: (p - c)·ay = hy, solved for y.
      const top = b.cy + (b.hy - dx * b.ay[0] - dz * b.ay[2]) / b.ay[1];
      if (top > best && top < below) best = top;
    }
    return best;
  }
}

const key = (x: number, z: number): number => (x + 4096) * 8192 + (z + 4096);

export function axesFromEuler(yaw: number, pitch: number, roll: number): [[number, number, number], [number, number, number], [number, number, number]] {
  // R = Ry(yaw) * Rx(pitch) * Rz(roll); columns are the box axes.
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  // Rx*Rz
  const m = [
    [cr, -sr, 0],
    [cp * sr, cp * cr, -sp],
    [sp * sr, sp * cr, cp],
  ];
  // Ry * m
  const r = [
    [cy * m[0]![0]! + sy * m[2]![0]!, cy * m[0]![1]! + sy * m[2]![1]!, cy * m[0]![2]! + sy * m[2]![2]!],
    [m[1]![0]!, m[1]![1]!, m[1]![2]!],
    [-sy * m[0]![0]! + cy * m[2]![0]!, -sy * m[0]![1]! + cy * m[2]![1]!, -sy * m[0]![2]! + cy * m[2]![2]!],
  ];
  const col = (j: number): [number, number, number] => [r[0]![j]!, r[1]![j]!, r[2]![j]!];
  return [col(0), col(1), col(2)];
}
