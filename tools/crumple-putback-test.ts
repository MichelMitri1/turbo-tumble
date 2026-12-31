/**
 * Repairs off: a wrecked car is put back on the road as it is. npx tsx tools/crumple-putback-test.ts [car,…]
 * Each car is crashed three ways on a race track (into a wall, on one corner, and over on its roof),
 * then put back: same dents, same lost wheels, on its wheels, not hurt by being set down, and it drives.
 */
import { buildCircuit, circuitById, nearest, lateral } from '../client/src/crumple/race/circuits';
import { RaceSession } from '../client/src/crumple/race/session';
import { buildMap } from '../client/src/crumple/world/mapgen';
import { MAPS } from '../client/src/crumple/world/maps';
import { CARS } from '../client/src/crumple/sim/specs';
import type { Vehicle } from '../client/src/crumple/sim/vehicle';

const only = process.argv[2]?.split(',');
// The banked oval: the car has to be set down on a slope.
const def = circuitById(process.argv[3] ?? 'speedbowl');
const map = buildMap(MAPS.find((m) => m.id === def.map)!);
const c = buildCircuit(map, def);
let bad = 0;
const shape = (v: Vehicle): Float64Array => {
  v.computeFrame();
  const f = v.frame, out = new Float64Array(v.n * 3);
  for (let i = 0; i < v.n; i++) {
    const x = v.pos[i * 3]! - f.ox, y = v.pos[i * 3 + 1]! - f.oy, z = v.pos[i * 3 + 2]! - f.oz;
    out[i * 3] = x * f.rx + y * f.ry + z * f.rz;
    out[i * 3 + 1] = x * f.ux + y * f.uy + z * f.uz;
    out[i * 3 + 2] = x * f.fx + y * f.fy + z * f.fz;
  }
  return out;
};
const dent = (v: Vehicle, a: Float64Array, b: ArrayLike<number>, flip = 1): number => {
  let w = 0;
  const off = v.cameOff();
  for (let i = 0; i < v.n; i++) if (!v.hubFlag[i] && !off(i)) w = Math.max(w, Math.hypot(a[i * 3]! - b[i * 3]!, a[i * 3 + 1]! - b[i * 3 + 1]!, a[i * 3 + 2]! - b[i * 3 + 2]! * flip));
  return w;
};
for (const spec of CARS) {
  if (only && !only.includes(spec.id)) continue;
  for (const how of ['wall', 'corner', 'roof'] as const) {
    const S = new RaceSession(map, c, [{ id: 1, name: 'A', car: spec.id, paint: '#fff', skill: null }], { mode: 'race', laps: 1, countdown: 0.5 });
    const r = S.racers[0]!, v = r.v, st = S.state(1)!;
    S.start();
    S.run(30);
    // Something to hit, just for this crash.
    const statics = map.statics, at = v.frame;
    const side = how === 'corner' ? 0.95 : 0;
    const box = how === 'roof' ? -1 : statics.addBox(at.ox + at.fx * 12 + at.rx * side, at.oy + 1, at.oz + at.fz * 12 + at.rz * side, how === 'wall' ? 16 : 1.1, 4, 1.1, Math.atan2(-at.fx, -at.fz));
    statics.finalize();
    if (how === 'roof') {
      // Turned over a metre up.
      v.computeFrame();
      const f = { ...v.frame };
      for (let i = 0; i < v.n; i++) {
        const x = v.pos[i * 3]! - f.ox, y = v.pos[i * 3 + 1]! - f.oy, z = v.pos[i * 3 + 2]! - f.oz;
        const a = x * f.rx + y * f.ry + z * f.rz, b = x * f.ux + y * f.uy + z * f.uz;
        for (const [k, R, U] of [[0, f.rx, f.ux], [1, f.ry, f.uy], [2, f.rz, f.uz]] as const) v.pos[i * 3 + k] = v.pos[i * 3 + k]! - 2 * a * R - 2 * b * U + (k === 1 ? 2.6 : 0);
      }
      v.computeFrame();
    }
    v.launch(how === 'roof' ? 12 : how === 'wall' ? 75 / 3.6 : 65 / 3.6);
    S.run(50 * 3);
    if (box >= 0) {
      statics.boxes[box]!.cy = -1000;
      statics.finalize();
    }
    const kJ = v.damage / 1000, lost = v.wheels.filter((w) => w.detached).length;
    const before = shape(v), hurt = v.damage, roof = v.frame.uy;
    S.recover(1);
    const moved = dent(v, shape(v), before);
    const off = Math.abs(lateral(c, nearest(c, v.frame.ox, v.frame.oz), v.frame.ox, v.frame.oz));
    // Standing still for the hold, then flat out.
    S.run(50 * 2);
    const settle = (v.damage - hurt) / 1000, up = v.frame.uy, crept = v.speed;
    const bentStill = dent(v, shape(v), Float64Array.from(v.rest), -1);
    // Somebody steers: a bent car pulls to one side.
    S.takeOver(1, 0.95);
    const p0 = st.progress;
    let top = 0;
    for (let k = 0; k < 60 && !st.dnf; k++) {
      S.run(10);
      top = Math.max(top, v.fwdSpeed * 3.6);
    }
    const why: string[] = [];
    if (moved > 0.01) why.push(`the move changed its shape by ${(moved * 100).toFixed(1)} cm`);
    if (hurt > 2e4 && bentStill < 0.05) why.push('came back straight');
    if (v.wheels.filter((w) => w.detached).length < lost) why.push('a lost wheel came back');
    if (off > 4.5) why.push(`${off.toFixed(1)} m off the centre of the road`);
    if (settle > 6) why.push(`${settle.toFixed(0)} kJ from being set down`);
    if (up < 0.85) why.push(`not on its wheels (${up.toFixed(2)})`);
    if (crept > 1.5) why.push(`rolls away while held (${crept.toFixed(1)} m/s)`);
    if (lost < 2 && st.progress - p0 < 60) why.push(`cannot be driven (${(st.progress - p0).toFixed(0)} m)`);
    if (why.length) bad++;
    console.log(`${why.length ? 'BAD ' : 'ok  '} ${spec.id.padEnd(10)} ${how.padEnd(6)} ${kJ.toFixed(0).padStart(4)} kJ, ${lost} wheels off, up ${roof.toFixed(2)} → ${up.toFixed(2)}, still bent ${(bentStill * 100).toFixed(0)} cm, set down +${settle.toFixed(1)} kJ, then ${top.toFixed(0)} km/h and ${(st.progress - p0).toFixed(0)} m in 12 s${st.recoveries > 1 ? ` (put back ${st.recoveries - 1}× more)` : ''}${why.length ? `   ${why.join('; ')}` : ''}`);
  }
}
console.log(bad ? `FAIL: ${bad}` : 'PASS: put back as they were');
process.exit(bad ? 1 : 0);
