// Handling audit for Crumple Zone: npx tsx tools/crumple-drive-audit.ts [car...]
// Prints one row of measured numbers per car (creep, launch, braking, cornering, settling, reverse).
import { Heightfield } from '../client/src/crumple/sim/heightfield';
import { Statics } from '../client/src/crumple/sim/statics';
import { PhysicsWorld } from '../client/src/crumple/sim/world';
import { Vehicle } from '../client/src/crumple/sim/vehicle';
import { buildStructure } from '../client/src/crumple/sim/structure';
import { procShape } from '../client/src/crumple/sim/shape';
import { CARS, type CarSpec } from '../client/src/crumple/sim/specs';

import { execFile } from 'node:child_process';

const ids = process.argv.slice(2).filter((a) => a !== '--json');
const json = process.argv.includes('--json');
if (!json) {
  // One process per car, side by side.
  const cars = ids.length ? ids : CARS.map((x) => x.id);
  const out = await Promise.all(
    cars.map((id) => new Promise<Record<string, unknown>[]>((res, rej) => execFile('npx', ['tsx', 'tools/crumple-drive-audit.ts', id, '--json'], (e, so) => (e ? rej(e) : res(JSON.parse(so)))))),
  );
  const rows = out.flat();
  console.table(rows);
  // Pass / fail limits: anything here failing is a regression.
  const bad: string[] = [];
  const lim = (k: string, ok: (n: number) => boolean, why: string) => rows.forEach((r) => !ok(Number(r[k])) && bad.push(`${r.car}: ${k} = ${r[k]} (${why})`));
  lim('rest mm/s', (n) => n < 2, 'jitters at rest');
  lim('bounces', (n) => n <= 3, 'keeps bouncing after a drop');
  lim('creep auto', (n) => Math.abs(n) < 0.5, 'moves off by itself');
  lim('creep man', (n) => Math.abs(n) < 0.5, 'moves off by itself');
  lim('roll-back max', (n) => n >= -10.5, 'engine speeds it up backwards');
  lim('100-0 m', (n) => n > 28 && n < 48, 'braking distance');
  lim('rev after s', (n) => n < 0.8, 'slow to pick reverse');
  lim('80 slip°', (n) => n < 12, 'spins at 80 km/h');
  lim('140 slip°', (n) => n < 15, 'spins at 140 km/h');
  lim('140 roll°', (n) => n < 9, 'leans too far');
  lim('recover s', (n) => n < 3, 'does not recover from a slide');
  console.log(bad.length ? `FAIL\n${bad.join('\n')}` : 'PASS: all handling limits met');
  process.exit(bad.length ? 1 : 0);
}
const hf = new Heightfield(1500, 4);
hf.surf.fill(4);
const statics = new Statics();
statics.finalize();
const F = 1 / 60;
const c = new Float64Array(6);

function fresh(spec: CarSpec): { w: PhysicsWorld; v: Vehicle; run: (s: number, each?: (t: number) => void | boolean) => number } {
  const w = new PhysicsWorld(hf, statics);
  const v = new Vehicle(spec, buildStructure(spec, procShape(spec.shape)));
  v.place(0, 0.02, 2500, 0);
  w.add(v);
  const run = (s: number, each?: (t: number) => void | boolean) => {
    for (let t = 0; t < s; t += F) {
      w.step(F);
      if (each?.(t) === true) return t;
    }
    return s;
  };
  return { w, v, run };
}
const kmh = (v: Vehicle) => v.fwdSpeed * 3.6;
const yawRate = (() => {
  let last = 0;
  return (v: Vehicle) => {
    const h = Math.atan2(-v.frame.fx, -v.frame.fz);
    const d = Math.atan2(Math.sin(h - last), Math.cos(h - last)) / F;
    last = h;
    return d;
  };
})();

const rows: Record<string, string | number>[] = [];
for (const spec of CARS.filter((s) => (!ids.length || ids.includes(s.id)))) {
  const row: Record<string, string | number> = { car: spec.id };
  {
    // At rest: residual motion; then a 0.6 m drop: bounces over 5 mm and time to settle.
    const { v, run } = fresh(spec);
    run(3);
    let vy = 0;
    run(1, () => { v.centre(c); vy = Math.max(vy, Math.abs(c[4]!)); });
    row['rest mm/s'] = +(vy * 1000).toFixed(1);
    v.centre(c);
    const y0 = c[1]!;
    v.place(0, 0.6, 2500, 0);
    let last = 0, bounces = 0, prevV = 0;
    run(5, (t) => {
      v.centre(c);
      if (Math.abs(c[1]! - y0) > 0.015) last = t;
      if (prevV > 0.05 && c[4]! <= 0.05) bounces++;
      prevV = c[4]!;
    });
    row['drop settle s'] = +last.toFixed(2);
    row.bounces = bounces;
  }
  for (const [label, auto] of [['creep auto', true], ['creep man', false]] as const) {
    const { v, run } = fresh(spec);
    v.autoGearbox = auto;
    run(12);
    row[label] = +kmh(v).toFixed(1);
  }
  {
    // Rolling backwards in 1st, no throttle: must slow down, never speed up.
    const { v, run } = fresh(spec);
    run(1);
    v.launch(-10 / 3.6);
    let worst = 0;
    run(3, () => { worst = Math.min(worst, kmh(v)); });
    row['roll-back max'] = +worst.toFixed(1);
    row['roll-back 3s'] = +kmh(v).toFixed(1);
  }
  {
    const { v, run } = fresh(spec);
    run(1);
    v.ctl.throttle = 1;
    row['0-100 s'] = +run(30, () => kmh(v) >= 100).toFixed(2);
    run(45);
    row['top'] = Math.round(kmh(v));
  }
  {
    const { v, run } = fresh(spec);
    run(1);
    v.launch(100 / 3.6);
    v.gear = Math.min(4, spec.gears.length);
    run(0.5);
    v.launch(100 / 3.6);
    v.centre(c);
    const z0 = c[2]!, x0 = c[0]!;
    v.ctl.brake = 1;
    const t = run(8, () => kmh(v) < 1);
    v.centre(c);
    row['100-0 m'] = +Math.hypot(c[2]! - z0, c[0]! - x0).toFixed(1);
    // Keep the pedal down: how long until it selects reverse and backs away?
    row['rev after s'] = +run(4, () => v.gear === -1).toFixed(2);
    void t;
  }
  for (const [label, sp, st] of [['80', 80, 0.35], ['140', 140, 0.5]] as const) {
    // Step steer at speed, holding speed: peak lateral g, 63 % yaw rise, does it spin?
    const { v, run } = fresh(spec);
    run(1);
    v.launch(sp / 3.6);
    v.gear = Math.min(5, spec.gears.length);
    run(0.3);
    yawRate(v);
    v.ctl.steer = st;
    let peak = 0, spin = 0, roll = 0;
    const ys: number[] = [];
    run(3, () => {
      v.ctl.throttle = kmh(v) < sp ? 0.5 : 0.1;
      const y = yawRate(v);
      ys.push(Math.abs(y));
      peak = Math.max(peak, Math.abs(y * v.speed) / 9.81);
      v.centre(c);
      const slip = Math.atan2(c[3]! * v.frame.rx + c[5]! * v.frame.rz, c[3]! * v.frame.fx + c[5]! * v.frame.fz);
      spin = Math.max(spin, Math.abs(slip) * 57.3);
      roll = Math.max(roll, Math.abs(Math.asin(v.frame.ry)) * 57.3);
    });
    const fin = ys.slice(-30).reduce((a, b) => a + b, 0) / 30;
    const i63 = ys.findIndex((y) => y > fin * 0.63);
    row[`${label} g`] = +peak.toFixed(2);
    row[`${label} rise`] = +(i63 * F).toFixed(2);
    row[`${label} slip°`] = +spin.toFixed(0);
    row[`${label} roll°`] = +roll.toFixed(1);
  }
  {
    // Handbrake flick at 70 km/h, then hands off: does it come back straight?
    const { v, run } = fresh(spec);
    run(1);
    v.launch(70 / 3.6);
    run(0.2);
    const slip = () => {
      v.centre(c);
      return Math.abs(Math.atan2(c[3]! * v.frame.rx + c[5]! * v.frame.rz, c[3]! * v.frame.fx + c[5]! * v.frame.fz)) * 57.3;
    };
    v.ctl.steer = 0.8;
    v.ctl.handbrake = 1;
    let peak = 0;
    run(0.6, () => { peak = Math.max(peak, slip()); });
    v.ctl.steer = 0;
    v.ctl.handbrake = 0;
    v.ctl.throttle = 0.3;
    let last = 0;
    run(4, (t) => { const s = slip(); peak = Math.max(peak, s); if (s > 4) last = t; });
    row['slide°'] = +peak.toFixed(0);
    row['recover s'] = +last.toFixed(2);
  }
  rows.push(row);
}
console.log(JSON.stringify(rows));
