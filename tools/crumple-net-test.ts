// An online race without sockets: the server's race host and several clients in one process, joined
// by a line with delay, jitter and loss. npx tsx tools/crumple-net-test.ts [delay ms] [jitter ms] [loss %] [clients] [ai] [crash] [repairs]
// Prints how far the clients' view strays from the server's and the traffic; exits 1 past the limits.
import { RaceHost } from '../client/src/crumple/net/host';
import { OnlineRace } from '../client/src/crumple/net/race';
import { stampSlack } from '../client/src/crumple/net/codec';
import type { RaceStateMsg, ResultRow } from '../client/src/crumple/net/protocol';
import { RaceDriver } from '../client/src/crumple/race/driver';
import { rivals, structureOf, type Entry } from '../client/src/crumple/race/session';
import { carById } from '../client/src/crumple/sim/specs';
import { Vehicle } from '../client/src/crumple/sim/vehicle';
import { TICK_DT } from '../client/src/crumple/sim/world';
import type { RaceEvent } from '../client/src/crumple/race/rules';

const [delay = 60, jitter = 15, loss = 2, nc = 2, ai = 2] = process.argv.slice(2, 7).map(Number);
const crash = process.argv.includes('crash'),
  repairs = process.argv.includes('repairs');
/** The deliberate crash: when, for how long, and which way it steers. */
const HIT_AT = Number(process.env.HIT_AT ?? 9),
  HIT_FOR = Number(process.env.HIT_FOR ?? 3);
let seed = 7;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

const cars = ['aurelia', 'kestrel', 'vantor', 'ridgeback', 'meridian', 'atlas', 'porter', 'aurelia'];
const grid: Entry[] = Array.from({ length: nc }, (_, k) => ({ id: k + 1, name: `P${k + 1}`, car: cars[k]!, paint: '#fff', skill: null }));
grid.push(...rivals(ai, 'aurelia', 0.94, nc + 1, 1));

let now = 0;
const wire: { at: number; run: () => void }[] = [];
/** Reliable messages keep their order and arrive late instead of never. */
const lanes = new Map<string, number>();
function post(run: () => void, reliable = '') {
  let at = now + (delay + rnd() * jitter) / 1000;
  if (rnd() * 100 < loss) {
    if (!reliable) return;
    at += (delay * 2) / 1000;
  }
  if (reliable) {
    at = Math.max(at, (lanes.get(reliable) ?? 0) + 1e-6);
    lanes.set(reliable, at);
  }
  wire.push({ at, run });
}
const bytes = { snap: 0, shape: 0, text: 0, up: 0, shapes: 0 };
const events: RaceEvent[] = [];
let rows: ResultRow[] | null = null;
let asked = false,
  broke = 0;
const dmgOff: number[] = [];
const clients: { r: OnlineRace; rows: ResultRow[] | null; got: RaceEvent[] }[] = [];
const host = new RaceHost(process.env.CIRCUIT ?? 'handling', 1, grid, {
  snap: (b, slack) =>
    clients.forEach((c, i) => {
      const mine = stampSlack(b, slack.get(i + 1) ?? 0);
      if (!i) bytes.snap += b.length;
      post(() => c.r.onSnap(mine));
    }),
  shape: (id, b, own) => {
    bytes.shape += (id === 1 ? own! : b).length;
    bytes.shapes++;
    clients.forEach((c, i) => post(() => c.r.onShape(id === i + 1 ? own! : b), `s${i}`));
  },
  events: (ev) => {
    events.push(...ev);
    bytes.text += JSON.stringify(ev).length;
    clients.forEach((c, i) => post(() => c.r.onEvents(ev), `s${i}`));
  },
  state: (s: RaceStateMsg) => {
    bytes.text += JSON.stringify(s).length;
    clients.forEach((c, i) => post(() => c.r.onState(s), `s${i}`));
  },
  done: (r) => {
    rows = r;
    clients.forEach((c, i) => post(() => (c.rows = r), `s${i}`));
  },
}, repairs);
for (let i = 0; i < nc; i++) {
  const r = new OnlineRace(host.S.map, host.S.circuit, 1, grid.map((g) => ({ id: g.id, name: g.name, v: new Vehicle(carById(g.car), structureOf(carById(g.car))) })), i + 1);
  const d = new RaceDriver(r.me, r.circuit, 0.95 - i * 0.03, i + 1);
  r.driver = (c) => {
    d.update(TICK_DT, r.state(i + 1)!, r.physics.vehicles, r.phase === 'green' && r.held(i + 1) <= 0);
    if (d.wantsRecovery) {
      d.reset();
      post(() => host.recover(i + 1), `u${i}`);
    }
    c.throttle = r.me.ctl.throttle;
    c.brake = r.me.ctl.brake;
    c.handbrake = r.me.ctl.handbrake;
    c.steer = r.me.handFor();
    // The deliberate crash: the first player holds the gas and the steering, whatever happens.
    if (crash && i === 0 && r.time > HIT_AT && r.time < HIT_AT + HIT_FOR) Object.assign(c, { throttle: 1, brake: 0, steer: Number(process.env.HIT ?? 1) });
    // ... and is put back on the road two seconds later, repaired or as it is.
    if (crash && i === 0 && !asked && r.time > HIT_AT + HIT_FOR + 2) {
      asked = true;
      broke = host.S.racer(1)!.v.damage / 1000;
      host.recover(1);
      d.reset();
    }
  };
  r.send = (t, aids, c) => {
    if (!i) bytes.up += 30 + JSON.stringify({ t, a: aids, c }).length;
    post(() => host.input(i + 1, t, aids, c));
  };
  clients.push({ r, rows: null, got: [], tr: -99 } as (typeof clients)[0]);
}
// Truth: where the server had every car at every tick.
const truth = new Map<number, Map<number, [number, number, number]>>();
const own: number[] = [],
  other: number[] = [],
  shapeOff: number[] = [];
const seen: { tick: number; id: number; mine: boolean; p: [number, number, number] }[] = [];
let fastest = 0;
let busy = 0,
  busyC = 0;
host.start();
let tNext = 0;
const cNext = clients.map((_, i) => 0.004 * i);
while (now < Number(process.env.SECS ?? 150) && !(rows && clients.every((c) => c.rows))) {
  now += 1 / 1000;
  wire.sort((a, b) => a.at - b.at);
  while (wire.length && wire[0]!.at <= now) wire.shift()!.run();
  if (now >= tNext) {
    tNext += TICK_DT;
    const t0 = performance.now();
    host.step();
    busy += performance.now() - t0;
    if (host.S.phase === 'green')
      truth.set(host.tick, new Map(host.S.racers.map((r) => [r.id, [r.v.frame.ox, r.v.frame.oy, r.v.frame.oz]])));
  }
  clients.forEach((c, i) => {
    if (now < cNext[i]!) return;
    // Uneven frames, 45 to 75 a second.
    const dt = 1 / 60 + (rnd() - 0.5) * 0.009;
    cNext[i]! += dt;
    const t0 = performance.now();
    c.r.step(dt, { throttle: 0, brake: 0, steer: 0, handbrake: 0, shiftUp: false, shiftDown: false });
    if (!i) busyC += performance.now() - t0;
    for (let k = 0; k < c.r.me.vel.length; k += 3) fastest = Math.max(fastest, Math.hypot(c.r.me.vel[k]!, c.r.me.vel[k + 1]!, c.r.me.vel[k + 2]!));
    const tick = c.r.physics.now;
    if (c.r.phase !== 'green') return;
    const near = Math.round(tick);
    if (process.env.TRACE && i === Number(process.env.WHO ?? 1) - 1 && c.r.time > (c as { tr?: number }).tr!) {
      (c as { tr?: number }).tr = c.r.time + Number(process.env.TRACE);
      const q = host.S.racer(i + 1)!.v, m = c.r.me, R = c.r as unknown as { slackAvg: number };
      console.log(`t ${c.r.time.toFixed(1)} lead ${(tick - host.tick).toFixed(1)} slack ${R.slackAvg.toFixed(1)} v ${(m.fwdSpeed * 3.6).toFixed(0)}/${(q.fwdSpeed * 3.6).toFixed(0)} gear ${m.gear}/${q.gear} steer ${m.steer.toFixed(2)}/${q.steer.toFixed(2)} thr ${m.ctl.throttle.toFixed(2)}/${q.ctl.throttle.toFixed(2)} err ${c.r.stats.err.toFixed(2)} at ${c.r.state(i + 1)!.progress.toFixed(0)} m rec ${c.r.state(i + 1)!.recoveries} hard ${c.r.stats.hard} shaped ${c.r.stats.reshaped} dmg ${(m.damage / 1000).toFixed(0)}/${(q.damage / 1000).toFixed(0)} wheels ${m.wheels.map((w, k) => `${w.detached ? 'x' : 'o'}${q.wheels[k]!.detached ? 'x' : 'o'}`).join('')} up ${m.frame.uy.toFixed(2)}/${q.frame.uy.toFixed(2)} apart ${Math.hypot(m.frame.ox - q.frame.ox, m.frame.oz - q.frame.oz).toFixed(1)} y ${m.frame.oy.toFixed(1)}/${q.frame.oy.toFixed(1)}`);
    }
    if (Math.abs(near - tick) > 0.03) return;
    for (const r of [{ id: i + 1, v: c.r.me }, ...c.r.puppets.values()]) seen.push({ tick: near, id: r.id, mine: r.id === i + 1, p: [r.v.frame.ox, r.v.frame.oy, r.v.frame.oz] });
  });
}
const when = new Map<string, number>();
for (const s of seen) {
  const p = truth.get(s.tick)?.get(s.id);
  if (!p) continue;
  const d = Math.hypot(p[0] - s.p[0], p[1] - s.p[1], p[2] - s.p[2]);
  (s.mine ? own : other).push(d);
  // WHEN=1 lists the seconds in which a car was more than a metre off.
  const k = `${s.mine ? 'own' : 'other'} ${s.id} @${Math.floor(s.tick * TICK_DT)} s`;
  if (d > 1) when.set(k, Math.max(when.get(k) ?? 0, d));
}
if (process.env.WHEN) {
  console.log(`off by more than a metre: ${[...when].map(([k, d]) => `${k} ${d.toFixed(1)} m`).join(', ') || 'never'}`);
  console.log(`rescues: ${host.S.racers.map((r) => `${r.id}: ${host.S.rules.racers.get(r.id)?.recoveries ?? 0}`).join(', ')}`);
}
// Bodies: compare the final dents.
for (const c of clients)
  for (const r of host.S.racers) {
    const v = r.id === c.r.myId ? c.r.me : c.r.puppets.get(r.id)?.v;
    if (!v || r.gone) continue;
    dmgOff.push(Math.abs(v.damage - r.v.damage) / 1000);
    let w = 0;
    const loc = (q: Vehicle, i: number) => {
      const f = q.frame,
        x = q.pos[i * 3]! - f.ox,
        y = q.pos[i * 3 + 1]! - f.oy,
        z = q.pos[i * 3 + 2]! - f.oz;
      return [x * f.rx + y * f.ry + z * f.rz, x * f.ux + y * f.uy + z * f.uz, x * f.fx + y * f.fy + z * f.fz];
    };
    v.computeFrame();
    r.v.computeFrame();
    for (let i = 0; i < v.n; i++) {
      if (v.hubFlag[i]) continue;
      const a = loc(v, i),
        b = loc(r.v, i);
      w = Math.max(w, Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!));
    }
    if (w > 0.2) console.log(`body differs: player ${c.r.myId}'s view of car ${r.id} by ${w.toFixed(2)} m, wheels ${v.wheels.map((q, k) => `${q.detached ? 'x' : 'o'}${r.v.wheels[k]!.detached ? 'x' : 'o'}`).join(' ')}, damage ${v.damage.toFixed(0)}/${r.v.damage.toFixed(0)}, repairs ${(c.r as unknown as { repairs: number }).repairs}`);
    shapeOff.push(w);
  }
const pct = (a: number[], q: number) => (a.length ? a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))]! : 0);
const cm = (x: number) => `${(x * 100).toFixed(1)} cm`;
const S = clients.map((c) => c.r.stats);
const dur = now;
console.log(`line ${delay} ms each way ± ${jitter}, ${loss} % loss; ${nc} players + ${ai} AI${crash ? ', crash' : ''}; ${dur.toFixed(0)} s raced`);
console.log(`own car      median ${cm(pct(own, 0.5))}  95 % ${cm(pct(own, 0.95))}  worst ${cm(pct(own, 1))}   hard ${S.map((s) => s.hard)}  jumps ${S.map((s) => s.jumps)}  reshaped ${S.map((s) => s.reshaped)}  reruns ${S.map((s) => `${s.reruns}/${s.snaps} (${(s.rerunMs / Math.max(1, s.reruns)).toFixed(1)} ms)`)}`);
console.log(`other cars   median ${cm(pct(other, 0.5))}  95 % ${cm(pct(other, 0.95))}  worst ${cm(pct(other, 1))}`);
console.log(`dents        worst difference ${cm(Math.max(0, ...shapeOff))}   damage ${host.S.racers.map((r) => (r.v.damage / 1000).toFixed(0)).join('/')} kJ, off by at most ${Math.max(0, ...dmgOff).toFixed(0)}${crash ? `; ${broke.toFixed(0)} kJ before being put back` : ''}`);
console.log(`per client   down ${((bytes.snap + bytes.shape + bytes.text) / dur / 1000).toFixed(1)} kB/s (snapshots ${(bytes.snap / dur / 1000).toFixed(1)}, bodies ${bytes.shapes} × ${(bytes.shape / Math.max(1, bytes.shapes)).toFixed(0)} B, state ${(bytes.text / dur / 1000).toFixed(1)})  up ${(bytes.up / dur / 1000).toFixed(1)} kB/s`);
console.log(`work         server ${((busy / dur / 1000) * 100).toFixed(0)} % of a core, client ${((busyC / dur / 1000) * 100).toFixed(0)} %`);
const res = rows as ResultRow[] | null;
console.log(res ? res.map((r) => `P${r.place} ${r.name} ${r.finish?.toFixed(2) ?? 'DNF'}`).join('  ') : 'NO RESULT');
const bad: string[] = [];
if (!res) bad.push('the race never finished');
else {
  if (!clients.every((c) => JSON.stringify(c.rows) === JSON.stringify(res))) bad.push('clients disagree about the result');
  // Without repairs a wreck may be too slow for the time limit, or out with two wheels gone; but on three it keeps going.
  const limps = (id: number) => host.S.racer(id)!.v.wheels.filter((w) => w.detached).length > 1 || host.S.state(id)!.progress > host.S.circuit.length * 0.4;
  if (res.some((r) => !r.ai && r.dnf && (repairs || !limps(r.id)))) bad.push('a player did not finish');
}
if (pct(own, 0.95) > 0.6) bad.push('own car strays');
if (fastest > 160) bad.push(`a part of a car went ${(fastest * 3.6).toFixed(0)} km/h`);
if (pct(other, 0.95) > 1.2) bad.push('other cars stray');
if (!crash && S.some((s) => s.hard > 1)) bad.push('hard corrections');
if (Math.max(0, ...shapeOff) > 0.2) bad.push('bodies differ');
if (Math.max(0, ...dmgOff) > 25) bad.push('damage differs');
if (crash && process.env.CIRCUIT === 'speedbowl' && broke < 10) bad.push('the crash did not happen');
console.log(bad.length ? `FAIL: ${bad.join('; ')}` : 'PASS');
process.exit(bad.length ? 1 : 0);
