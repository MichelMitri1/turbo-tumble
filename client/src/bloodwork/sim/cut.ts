/**
 * Taking a body apart: where a cut runs through the skin, and the skin split along it. Works on plain arrays, so the
 * simulation (for hits) and the renderer (for looks) cut the very same line.
 */
import { Vector3 } from 'three';
import { N, P, PARTS, type Body } from './body';
import { clamp } from './math';

export interface Cut {
  /** The part the cut runs through, what stays on the body's side of it, and what comes away (−1: nothing, it burst). */
  part: number;
  holds: number;
  falls: number;
  /** A point on the cut and its direction, away from the body (bind pose). */
  at: Vector3;
  n: Vector3;
  /** Which way the blow came from (bind pose, roughly): the far side is torn lower. */
  tilt: Vector3;
  seed: number;
  ragged: number;
}
export interface SkinArrays {
  pos: ArrayLike<number>;
  joint: ArrayLike<number>;
  weight: ArrayLike<number>;
  index: ArrayLike<number>;
}
const PART_OF = new Map<string, number>();
/** Physical part that carries a rig joint. */
export function partOfJoint(n: string): number {
  let k = PART_OF.get(n);
  if (k !== undefined) return k;
  const id = (s: string): number => PARTS.findIndex((p) => p.id === s), s = n[0];
  k = /Finger|Hand/.test(n) ? id(`hand${s}`) : n.endsWith('Forearm') ? id(`farm${s}`) : n.endsWith('UpperArm') ? id(`uarm${s}`) : n.endsWith('Thigh') ? id(`thigh${s}`) : n.endsWith('Calf') ? id(`shin${s}`) : /Foot|Toe/.test(n) ? id(`foot${s}`) : n === 'Pelvis' ? 0 : n === 'Spine' ? 1 : n === 'Spine1' || n === 'Spine2' || n.endsWith('Clavicle') ? 2 : 3;
  PART_OF.set(n, k);
  return k;
}
const JOINT: Record<string, string> = { pelvis: 'Pelvis', abdomen: 'Spine', chest: 'Spine1', head: 'Head', uarm: 'UpperArm', farm: 'Forearm', hand: 'Hand', thigh: 'Thigh', shin: 'Calf', foot: 'Foot' };
export const jointOfPart = (i: number): string => {
  const p = PARTS[i]!, n = JOINT[p.id.replace(/[LR]$/, '')]!;
  return p.side ? `${p.id.slice(-1)} ${n}` : n;
};
const inSub = (k: number, i: number): boolean => {
  for (let j = k; j >= 0; j = PARTS[j]!.parent) if (j === i) return true;
  return false;
};

/** Where a part that has had enough comes apart. `t` = how far along the bone the damage sits. */
export function planCut(body: Body, part: number, rest: Vector3, dir: Vector3, burst: boolean, seed: number): Cut {
  const d = body.dir[part]!, o = body.origin[part]!, L = body.len[part]!;
  const tilt = dir.clone().addScaledVector(d, -dir.dot(d));
  if (tilt.lengthSq() > 1e-6) tilt.normalize();
  if (part === P.head) {
    // Neck: the head comes off whole. Skull: what is above the jaw is gone.
    const up = new Vector3(0, 1, 0), y = burst ? 0.075 + 0.02 * ((seed * 7) % 1) : 0.045;
    return { part, holds: burst ? P.head : P.chest, falls: burst ? -1 : P.head, at: new Vector3(o.x, o.y + y * (body.height / 1.78), o.z + (burst ? 0.008 : -0.004)), n: up, tilt, seed, ragged: burst ? 0.016 : 0.006 };
  }
  const child = PARTS.findIndex((p) => p.parent === part);
  let t = clamp(rest.clone().sub(o).dot(d) / L, 0, 1);
  if (child < 0) t = clamp(t, 0, 0.12);
  const far = child >= 0 && t > 0.22;
  t = far ? clamp(t, 0.22, 0.9) : clamp(t, 0.06, 0.22);
  return { part, holds: far ? part : PARTS[part]!.parent, falls: far ? child : part, at: o.clone().addScaledVector(d, t * L), n: d.clone(), tilt, seed, ragged: 0.007 };
}

/** Signed distance past the cut, with a torn edge. */
export function past(c: Cut, x: number, y: number, z: number): number {
  const dx = x - c.at.x, dy = y - c.at.y, dz = z - c.at.z, s = c.seed * 17;
  const w = c.ragged * (Math.sin(x * 91 + s) + Math.sin(z * 113 + s * 2.3) + 0.6 * Math.sin((x + z) * 211 + s * 3.1) + 0.6 * Math.sin(y * 170 + s));
  return dx * c.n.x + dy * c.n.y + dz * c.n.z + w + c.ragged * 14 * (dx * c.tilt.x + dy * c.tilt.y + dz * c.tilt.z) * (c.falls < 0 ? 1 : 0.35);
}

export interface Split {
  joint: Uint16Array;
  weight: Float32Array;
  index: Uint32Array;
}
/** Split a skin along a cut: each side follows its own joints only, and nothing stretches between them. */
export function splitSkin(m: SkinArrays, names: readonly string[], c: Cut): Split {
  const n = m.pos.length / 3, joint = Uint16Array.from(m.joint as ArrayLike<number>), weight = Float32Array.from(m.weight as ArrayLike<number>);
  const own = names.map((s) => inSub(partOfJoint(s), c.part));
  const stays = names.indexOf(c.holds === P.head ? 'Neck' : jointOfPart(c.holds)), goes = c.falls < 0 ? -1 : names.indexOf(jointOfPart(c.falls));
  const falls = c.falls < 0 ? null : names.map((s) => inSub(partOfJoint(s), c.falls));
  const side = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (own[joint[i * 4 + k]!]) w += weight[i * 4 + k]!;
    if (w > 0.5 && past(c, m.pos[i * 3]!, m.pos[i * 3 + 1]!, m.pos[i * 3 + 2]!) > 0) side[i] = 1;
    if (!falls) continue;
    for (let k = 0; k < 4; k++) {
      const o = i * 4 + k;
      if (weight[o]! <= 0) continue;
      if (side[i] && !falls[joint[o]!]) joint[o] = goes;
      else if (!side[i] && falls[joint[o]!]) joint[o] = stays;
    }
  }
  const keep: number[] = [];
  for (let k = 0; k < m.index.length; k += 3) {
    const a = m.index[k]!, b = m.index[k + 1]!, d = m.index[k + 2]!, s = side[a]! + side[b]! + side[d]!;
    if (s === 0 || (s === 3 && falls)) keep.push(a, b, d);
  }
  return { joint, weight, index: new Uint32Array(keep) };
}

/** How wide the flesh is all the way round, where the cut goes through (bins by angle; metres). */
export const BINS = 28;
export function outline(meshes: readonly SkinArrays[], names: readonly string[], c: Cut, x: Vector3, y: Vector3): Float32Array {
  const own = names.map((s) => inSub(partOfJoint(s), c.part)), r = new Float32Array(BINS), a = new Vector3(), b = new Vector3();
  for (const m of meshes) {
    const d = new Float32Array(m.pos.length / 3), o = new Uint8Array(d.length);
    for (let i = 0; i < d.length; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (own[m.joint[i * 4 + k]!]) w += m.weight[i * 4 + k]!;
      o[i] = w > 0.3 ? 1 : 0;
      d[i] = (m.pos[i * 3]! - c.at.x) * c.n.x + (m.pos[i * 3 + 1]! - c.at.y) * c.n.y + (m.pos[i * 3 + 2]! - c.at.z) * c.n.z;
    }
    for (let k = 0; k < m.index.length; k++) {
      const i = m.index[k]!, j = m.index[k % 3 === 2 ? k - 2 : k + 1]!;
      if (!o[i] || !o[j] || d[i]! > 0 === d[j]! > 0) continue;
      const t = d[i]! / (d[i]! - d[j]!);
      a.fromArray(m.pos as number[], i * 3).lerp(b.fromArray(m.pos as number[], j * 3), t).sub(c.at);
      const u = a.dot(x), v = a.dot(y), g = Math.floor(((Math.atan2(v, u) / (Math.PI * 2) + 1) % 1) * BINS) % BINS;
      r[g] = Math.max(r[g]!, Math.hypot(u, v));
    }
  }
  const some = [...r].filter((q) => q > 0).sort((p, q) => p - q), mid = some[some.length >> 1] ?? 0.03;
  // Folds of cloth and gaps are evened out.
  for (let k = 0; k < BINS; k++) r[k] = clamp(r[k]! || mid, mid * 0.6, mid * 1.5);
  return Float32Array.from(r, (_, k) => (r[(k + BINS - 1) % BINS]! + 2 * r[k]! + r[(k + 1) % BINS]!) / 4);
}

/** The collision hull on either side of a cut, in the frames of the parts that keep it. */
export function splitHull(body: Body, c: Cut): { stays: Float32Array; goes: Float32Array | null; share: number } {
  const o = body.origin[c.part]!, h = body.hull[c.part]!, near: number[] = [], far: number[] = [], v = new Vector3();
  let lo = 0, hi = 0;
  for (let k = 0; k < h.length; k += 3) {
    v.set(h[k]! + o.x, h[k + 1]! + o.y, h[k + 2]! + o.z);
    const d = v.clone().sub(c.at).dot(c.n);
    lo = Math.min(lo, d);
    hi = Math.max(hi, d);
    const on = v.clone().addScaledVector(c.n, -d);
    near.push(...(d > 0 ? on : v).toArray());
    far.push(...(d < 0 ? on : v).toArray());
  }
  const into = (pts: number[], part: number, extra: Float32Array | null): Float32Array => {
    const q = body.origin[part]!, out = pts.map((x, k) => x - [q.x, q.y, q.z][k % 3]!);
    return new Float32Array(extra ? [...out, ...extra] : out);
  };
  const moved = c.falls >= 0 && c.falls !== c.part;
  return { stays: into(near, c.holds, c.holds === c.part ? null : body.hull[c.holds]!), goes: c.falls < 0 ? null : into(far, c.falls, moved ? body.hull[c.falls]! : null), share: clamp(-lo / (hi - lo + 1e-6), 0.05, 0.95) };
}
void N;
