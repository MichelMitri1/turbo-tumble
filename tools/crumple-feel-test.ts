// How a car answers a keyboard player: npx tsx tools/crumple-feel-test.ts [car...]
// Key presses only (0 or 1, no easing by the test). One process per car; prints a table and checks limits.
import { execFile } from 'node:child_process';
import { Heightfield } from '../client/src/crumple/sim/heightfield';
import { Statics } from '../client/src/crumple/sim/statics';
import { PhysicsWorld } from '../client/src/crumple/sim/world';
import { Vehicle } from '../client/src/crumple/sim/vehicle';
import { buildStructure } from '../client/src/crumple/sim/structure';
import { procShape } from '../client/src/crumple/sim/shape';
import { CARS, type CarSpec } from '../client/src/crumple/sim/specs';

const ids = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!process.argv.includes('--json')) {
  const cars = ids.length ? ids : CARS.map((x) => x.id);
  const rows = (await Promise.all(cars.map((id) => new Promise<Record<string, number | string>>((res, rej) => execFile('npx', ['tsx', 'tools/crumple-feel-test.ts', id, '--json'], (e, so) => (e ? rej(e) : res(JSON.parse(so)))))))) as Record<string, number | string>[];
  // Cars across, measurements down: easier to compare.
  const table: Record<string, Record<string, number | string>> = {};
  for (const k of Object.keys(rows[0]!)) if (k !== 'car') table[k] = Object.fromEntries(rows.map((r) => [r.car, r[k]!]));
  console.table(table);
  const bad: string[] = [];
  const lim = (k: string, ok: (n: number, car: string) => boolean, why: string) => rows.forEach((r) => !ok(Number(r[k]), String(r.car)) && bad.push(`${r.car}: ${k} = ${r[k]} (${why})`));
  const sporty = (c: string) => ['aurelia', 'kestrel', 'vantor'].includes(c);
  lim('50 rise s', (n, c) => n < (sporty(c) ? 0.35 : 0.42), 'slow to turn in');
  lim('100 rise s', (n, c) => n < (sporty(c) ? 0.45 : 0.5), 'slow to turn in');
  // Some overshoot is real: the tail has to step out a little before the car settles into the bend.
  lim('100 over %', (n) => n < 50, 'darts in, then settles');
  lim('150 over %', (n) => n < 60, 'darts in, then settles');
  lim('100 lat g', (n, c) => n > (sporty(c) ? 1.5 : 1.18), 'barely turns');
  lim('100 settle s', (n) => n < 0.75, 'keeps weaving after the key is let go');
  lim('150 settle s', (n) => n < 0.9, 'keeps weaving after the key is let go');
  lim('U-turn m', (n) => n < 14, 'too wide a turning circle');
  lim('40 radius m', (n) => n < 11, 'too wide in a tight bend');
  lim('70: 90° in s', (n, c) => n < (sporty(c) ? 2.2 : 2.75), 'takes too long round a corner');
  lim('gas turn slip', (n) => n < 25, 'spins under power with the assists on');
  lim('tc ripple', (n) => n < 0.12, 'traction control pulses');
  lim('hb turn s', (n) => n < 1.9, 'handbrake does not turn it round');
  console.log(bad.length ? `FAIL\n${bad.join('\n')}` : 'PASS: every car answers the keys as it should');
  process.exit(bad.length ? 1 : 0);
}

const hf = new Heightfield(1500, 4);
hf.surf.fill(4);
const statics = new Statics();
statics.finalize();
const F = 1 / 60;
const spec = CARS.find((s) => s.id === ids[0])! as CarSpec;
const row: Record<string, number | string> = { car: spec.id };
const c = new Float64Array(6);

function at(kmh: number, assists = true): { v: Vehicle; run: (s: number, each?: (t: number) => void | boolean) => number } {
  const w = new PhysicsWorld(hf, statics);
  const v = new Vehicle(spec, buildStructure(spec, procShape(spec.shape)));
  v.place(0, 0.02, 0, 0);
  v.abs = v.tcs = v.esc = v.steerAssist = assists;
  w.add(v);
  for (let i = 0; i < 60; i++) w.step(F);
  if (kmh) v.launch(kmh / 3.6);
  return {
    v,
    run: (s, each) => {
      for (let t = 0; t < s; t += F) {
        // Hold the speed the way a player's thumb on W would: on or off.
        w.step(F);
        if (each?.(t) === true) return t;
      }
      return s;
    },
  };
}
const slip = (v: Vehicle) => {
  v.centre(c);
  const f = v.frame;
  return Math.atan2(c[3]! * f.rx + c[5]! * f.rz, c[3]! * f.fx + c[5]! * f.fz);
};
const r2 = (n: number, d = 2) => +n.toFixed(d);

// Step steer: press D, hold, let go.
for (const kmh of [50, 100, 150]) {
  if (kmh > spec.vmax * 0.95) {
    for (const k of ['rise s', 'over %', 'lat g', 'settle s', 'slip°']) row[`${kmh} ${k}`] = 0;
    continue;
  }
  const { v, run } = at(kmh);
  const hold = () => { v.ctl.throttle = v.fwdSpeed * 3.6 < kmh ? 1 : 0; };
  run(0.6, hold);
  const yaw: number[] = [],
    g: number[] = [];
  let pv = [0, 0];
  let lat = 0, n = 0, maxSlip = 0;
  v.ctl.steer = 1;
  run(2.2, (t) => { hold(); const y = v.yawRate(); yaw.push(y); v.centre(c); const f = v.frame; g.push(((c[3]! - pv[0]!) * f.rx + (c[5]! - pv[1]!) * f.rz) / F / 9.81); pv = [c[3]!, c[5]!]; if (t > 1.4) { lat += Math.abs(y) * v.speed; n++; } maxSlip = Math.max(maxSlip, Math.abs(slip(v))); });
  const end = yaw.slice(-36).reduce((a, b) => a + b, 0) / 36;
  // Time until the car is really changing direction: 80 % of the settled cornering force.
  const ge = g.slice(-36).reduce((a, b) => a + b, 0) / 36;
  row[`${kmh} rise s`] = r2(g.findIndex((_, i) => i > 1 && (g[i - 1]! + g[i]! + (g[i + 1] ?? 0)) / 3 >= 0.8 * ge) * F);
  row[`${kmh} over %`] = r2((Math.max(...yaw) / end - 1) * 100, 0);
  row[`${kmh} lat g`] = r2(lat / n / 9.81);
  row[`${kmh} slip°`] = r2((maxSlip * 180) / Math.PI, 1);
  // Release: last moment the yaw rate is still more than 6 % of the turn.
  v.ctl.steer = 0;
  let last = 0;
  run(2.5, (t) => { hold(); if (Math.abs(v.yawRate()) > 0.06 * end) last = t; });
  row[`${kmh} settle s`] = r2(last);
}
{
  // Turning circle at a walking pace, and a tight bend at 40 km/h.
  for (const [kmh, name] of [[14, 'U-turn m'], [40, '40 radius m']] as [number, string][]) {
    const { v, run } = at(kmh);
    v.ctl.steer = 1;
    let y = 0, s = 0, n = 0;
    run(4, (t) => { v.ctl.throttle = v.fwdSpeed * 3.6 < kmh ? 0.6 : 0; if (t > 1.5) { y += v.yawRate(); s += v.speed; n++; } });
    row[name] = r2((s / y) * (kmh === 14 ? 2 : 1), 1);
  }
}
{
  // What the player notices: key held, how long and how wide is a 90 degree corner?
  for (const kmh of [40, 70, 110, 160]) {
    if (kmh > spec.vmax * 0.95) continue;
    const { v, run } = at(kmh);
    run(0.4, () => { v.ctl.throttle = v.fwdSpeed * 3.6 < kmh ? 1 : 0; });
    const h0 = Math.atan2(v.frame.fx, -v.frame.fz), x0 = v.frame.ox;
    v.ctl.steer = 1;
    const t = run(8, () => { v.ctl.throttle = v.fwdSpeed * 3.6 < kmh ? 1 : 0; const h = Math.atan2(v.frame.fx, -v.frame.fz) - h0; return Math.atan2(Math.sin(h), Math.cos(h)) > Math.PI / 2; });
    row[`${kmh}: 90° in s`] = r2(t);
    row[`${kmh}: width m`] = r2(Math.abs(v.frame.ox - x0), 0);
  }
}
{
  // Floor it in second-gear bend, assists on, then off.
  for (const on of [true, false]) {
    const { v, run } = at(60, on);
    run(0.4);
    v.ctl.steer = 1;
    run(0.7);
    v.ctl.throttle = 1;
    let m = 0;
    run(2.5, () => { m = Math.max(m, Math.abs(slip(v))); });
    row[on ? 'gas turn slip' : 'no-aid slip'] = r2((m * 180) / Math.PI, 0);
  }
}
{
  // Launch: 0–100, and how much the traction control's cut ripples.
  const { v, run } = at(0);
  v.ctl.throttle = 1;
  let prev = 0, rip = 0, n = 0, sp0 = 0;
  const t100 = run(16, (t) => {
    const a = (v.fwdSpeed - sp0) / F; sp0 = v.fwdSpeed;
    // Gear changes are meant to be felt; the traction control is not.
    if (t > 0.4 && t < 2.2 && v.gear === 1 && v.rpm < spec.engine.redline * 0.88) { rip += Math.abs(a - prev); n++; }
    prev = a;
    return v.fwdSpeed * 3.6 >= 100;
  });
  row['0-100 s'] = r2(t100, 1);
  row['tc ripple'] = r2(rip / n / 9.81, 3);
}
{
  // Handbrake turn from 55 km/h: time to have swung 90 degrees, gas after.
  const { v, run } = at(55);
  const h0 = Math.atan2(-v.frame.fx, -v.frame.fz);
  v.ctl.steer = 1; run(0.15);
  v.ctl.handbrake = 1;
  row['hb turn s'] = r2(run(4, () => Math.abs(Math.atan2(Math.sin(Math.atan2(-v.frame.fx, -v.frame.fz) - h0), Math.cos(Math.atan2(-v.frame.fx, -v.frame.fz) - h0))) > Math.PI / 2));
}
{
  // Slalom by tapping A and D every 0.9 s at 80 km/h: does the tail build up a swing?
  const { v, run } = at(80);
  let m = 0;
  run(5.4, (t) => { v.ctl.steer = Math.floor(t / 0.9) % 2 ? 1 : -1; v.ctl.throttle = v.fwdSpeed * 3.6 < 80 ? 1 : 0; m = Math.max(m, Math.abs(slip(v))); });
  row['slalom slip°'] = r2((m * 180) / Math.PI, 1);
  row['slalom end km/h'] = r2(v.speed * 3.6, 0);
}
{
  // Body motion: roll and pitch angles in hard use.
  const { v, run } = at(80);
  v.ctl.steer = 1;
  run(1.5);
  row['roll°'] = r2((Math.asin(v.frame.ry) * -180) / Math.PI, 1);
  const b = at(80);
  b.v.ctl.brake = 1;
  b.run(0.8);
  row['dive°'] = r2((Math.asin(b.v.frame.fy) * 180) / Math.PI, 1);
}
console.log(JSON.stringify(row));
