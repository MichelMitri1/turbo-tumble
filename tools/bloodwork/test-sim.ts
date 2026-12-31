/**
 * Regression tests for the Bloodwork simulation: fixed seeds, no browser. test-sim.ts <group>
 * Groups: stand move turn wounded impact aim fall settle soak-hall soak-yard repeat firm gore crawl joints-0 … joints-3
 */
import fs from 'node:fs';
import { Quaternion, Vector3 } from 'three';
import { init, KINDS, LEVELS, ROOT, shape } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
import type { Actor } from '../../client/src/bloodwork/sim/actor';
import type { LevelData, PropDef } from '../../client/src/bloodwork/sim/level';
import { ROUNDS } from '../../client/src/bloodwork/sim/ballistics';
import { N, P, PARTS } from '../../client/src/bloodwork/sim/body';
import { Rng } from '../../client/src/bloodwork/sim/math';
import { through } from './strain';

const lib = await init(), group = process.argv[2] ?? 'stand', ALL = ['m08', 'f08', 'm12', 'f14', 'm05', 'm06', 'f05', 'm14'];
let bad = 0;
const shapes: ReturnType<typeof shape>[] = [];
const check = (name: string, ok: boolean, got: string): void => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${group.padEnd(9)} ${name.padEnd(58)} ${got}`); };
const real = (id: string): LevelData => JSON.parse(fs.readFileSync(`${ROOT}/client/public/assets/bloodwork/level/${id}.json`, 'utf8')) as LevelData;
const props = JSON.parse(fs.readFileSync(`${ROOT}/client/public/assets/bloodwork/level/props.json`, 'utf8')) as Record<string, PropDef>;
const cm = (x: number): string => `${(x * 100).toFixed(1)} cm`;

/** Widest open joint, deepest point under the floor, and whether every number is a number. */
const _v = new Vector3();
function gap(a: Actor): number { let g = 0; for (let i = 1; i < N; i++) if (!a.rag.cut[i]) g = Math.max(g, a.rag.toWorld(PARTS[i]!.parent, a.body.offset[i]!, new Vector3()).distanceTo(a.rag.p[i]!)); return g; }
/** Deepest overlap between a body and the scenery or props it touches, from the solver's own shapes. */
function sunk(s: Sim, a: Actor, say?: (part: number, d: number, on: string) => void): number {
  let d = 0;
  a.rag.colliders.forEach((c, i) => s.level.world.contactPairsWith(c, (o) => {
    const on = s.level.surface.get(o.handle); if (!on || on === 'body') return;
    const t = c.contactCollider(o, 0); if (t && -t.distance > d) (d = -t.distance, say?.(i, d, `${on}${s.level.propOf.get(o.handle)?.kind ?? ''}`));
  }));
  return d;
}
/** On a level floor: how far the lowest corner of the feet is under it. (The solver's own distance is wrong at times for a sole that lies flush.) */
function under(a: Actor): number { let y = 0; for (const f of [12, 15]) { const h = a.body.hull[f]!; for (let k = 0; k < h.length; k += 3) y = Math.min(y, _v.set(h[k]!, h[k + 1]!, h[k + 2]!).applyQuaternion(a.rag.q[f]!).y + a.rag.p[f]!.y); } return -y; }
const sane = (a: Actor): boolean => a.rag.p.every((p) => Number.isFinite(p.x + p.y + p.z)) && a.rag.q.every((q: Quaternion) => Number.isFinite(q.x + q.y + q.z + q.w));
const com = (a: Actor): Vector3 => { const c = new Vector3(); let m = 0; a.rag.bodies.forEach((b) => { const w = b.worldCom(), k = b.mass(); c.add(_v.set(w.x, w.y, w.z).multiplyScalar(k)); m += k; }); return c.divideScalar(m); };
const comV = (a: Actor): Vector3 => { const c = new Vector3(); let m = 0; a.rag.bodies.forEach((b) => { const w = b.linvel(), k = b.mass(); c.add(_v.set(w.x, w.y, w.z).multiplyScalar(k)); m += k; }); return c.divideScalar(m); };
const aim = (s: Sim, part: number, up: number, from: Vector3, r = ROUNDS.pistol): void => { const t = s.people[0]!.rag.p[part]!.clone().add(new Vector3(0, up, 0)); s.fire(from, t.sub(from).normalize(), r, 0); };

const G: Record<string, () => void> = {
  stand() {
    let g = 0, turn = 0, drift = 0, falls = 0, slip = 0;
    for (const id of ALL) {
      const s = new Sim(LEVELS.flat!, KINDS, lib, 4), a = s.spawn(shape(id), new Vector3(), 0); let n = 0, w = 0; const at = new Vector3();
      for (let f = 0; f < 600; f++) { a.setMood('calm'); (a as unknown as { wanderT: number }).wanderT = 9; s.tick(); if (f === 90) at.copy(com(a)); if (f > 90) { g = Math.max(g, gap(a)); w += a.rag.w[P.head]!.length() + a.rag.w[6]!.length(); n++; drift = Math.max(drift, com(a).setY(0).distanceTo(at.clone().setY(0))); slip = Math.max(slip, under(a)); } }
      turn = Math.max(turn, w / n); falls += a.falls; s.dispose();
    }
    check('eight people stand ten seconds without falling', falls === 0, `${falls} falls`); check('joints stay closed at rest', g < 0.01, cm(g)); check('no shaking (head + hand turning rate)', turn < 4, `${turn.toFixed(2)} rad/s`); check('no sliding about', drift < 0.12, cm(drift)); check('feet do not sink into the floor', slip < 0.02, cm(slip));
  },
  move() {
    let falls = 0, g = 0, deep = 0, dist = 0, mins = 0; const rows: string[] = [];
    for (const [k, id] of ALL.entries()) for (const mood of ['calm', 'flee'] as const) {
      const s = new Sim(LEVELS.flat!, KINDS, lib, 11 + k), a = s.spawn(shape(id), new Vector3(), k), T = new Vector3(3, 1.6, 0); s.threat = T; let p = com(a);
      for (let f = 0; f < 900; f++) { if (f % 240 === 0) T.set(Math.sin(f + k) * 6, 1.6, Math.cos(f * 1.7 + k) * 6); a.mood = mood; a.moodT = 0.5; s.tick(); s.drain(); g = Math.max(g, gap(a)); if (a.phase === 'up') deep = Math.max(deep, under(a)); const q = com(a); if (mood === 'flee') dist += Math.hypot(q.x - p.x, q.z - p.z); p = q; }
      if (mood === 'calm') falls += a.falls; else { mins += 0.25; rows.push(String(a.falls)); } s.dispose();
    }
    const run = rows.reduce((x, y) => x + Number(y), 0);
    check('nobody falls while walking about', falls <= 1, `${falls} falls in 2 minutes`); check('running flat out with sharp turns: rare falls', run / mins <= 2.5, `${(run / mins).toFixed(1)} per minute, mean speed ${(dist / (mins * 60)).toFixed(1)} m/s`); check('joints stay closed on the move', g < 0.06, cm(g)); check('feet meet the floor, not pass it', deep < 0.05, cm(deep));
  },
  turn() {
    let worst = 0, falls = 0, crouch = 0;
    for (const id of ['m08', 'f08', 'm12', 'f05']) {
      const s = new Sim(LEVELS.flat!, KINDS, lib, 6), a = s.spawn(shape(id), new Vector3(), 0), T = new Vector3(0, 1.6, 3); s.threat = T; for (let f = 0; f < 60; f++) s.tick();
      T.set(0, 1.6, -3); for (let f = 0; f < 240; f++) { a.mood = 'back'; a.moodT = 0.5; s.tick(); } const h = new Vector3(0, 0, 1).applyQuaternion(a.rag.q[0]!); worst = Math.max(worst, Math.abs(Math.atan2(h.x, -h.z)) * 57.3);
      for (let f = 0; f < 240; f++) { a.mood = 'cower'; a.moodT = 0.5; s.tick(); } crouch = Math.max(crouch, a.rag.p[P.head]!.y / a.body.height); falls += a.falls; s.dispose();
    }
    check('turns to face someone behind within four seconds', worst < 45, `${worst.toFixed(0)}° off`); check('gets down low when cowering', crouch < 0.8, `head at ${(crouch * 100).toFixed(0)}% of its height`); check('without falling', falls === 0, `${falls}`);
  },
  wounded() {
    // The reaction belongs to the place that was struck: a hand goes there, a hurt leg limps, the person still gets away.
    let far = 9, held = 0, n = 0, falls = 0, off = 0; const T = new Vector3(0, 1.6, 3);
    for (const [part, up] of [[P.thighL, -0.18], [P.thighR, -0.18], [P.shinL, -0.12], [P.shinR, -0.12]] as const) for (const id of ['m08', 'f08', 'm12']) {
      const s = new Sim(LEVELS.flat!, KINDS, lib, 5), a = s.spawn(shape(id), new Vector3(), 0); s.threat = T; for (let f = 0; f < 60; f++) s.tick(); const from = a.rag.p[part]!.clone().add(new Vector3(0, up + 0.25, 3)); aim(s, part, up, from); let path = 0, p = com(a), near = 9;
      for (let f = 0; f < 480; f++) { s.tick(); s.drain(); const q = com(a); path += Math.hypot(q.x - p.x, q.z - p.z); p = q; if (f > 90) { const side = part === P.thighL || part === P.shinL ? P.handL : P.handR, k = part === P.shinL ? P.thighL : part === P.shinR ? P.thighR : part, at = a.rag.toWorld(k, a.body.dir[k]!.clone().multiplyScalar(k === part ? 0.18 : a.body.len[k]! * 0.55), new Vector3()); near = Math.min(near, a.rag.p[side]!.distanceTo(at)); } }
      n++; far = Math.min(far, path); if (near < 0.24) held++; if (process.env.LOG) console.log(id, part, near.toFixed(2), 'guard', (a as unknown as { guardArm: number }).guardArm, a.wounds.map((w) => `${w.part}:${w.severity.toFixed(2)}`).join(' '), a.mood); off = Math.max(off, near); falls += a.falls; s.dispose();
    }
    check('someone hit in the leg still limps away', far > 2, `at least ${far.toFixed(1)} m in eight seconds`); check('and holds the leg that was hit', held >= n - 2, `${held}/${n}, wrist within ${cm(off)}`); check('mostly on their feet', falls <= 4, `${falls} falls in ${n}`);
  },
  impact() {
    // What a hit does to the whole body at once is momentum, no more: adults are not thrown. (Compared with a twin who is not hit.)
    let up = 0, kick = 0, more = 0, n = 0; const dirs: string[] = [];
    for (const [round, part, lift] of [['pistol', P.chest, 0.1], ['rifle', P.chest, 0.1], ['pistol', P.abdomen, 0], ['pistol', P.thighL, -0.2], ['shot', P.chest, 0.05], ['rifle', P.head, 0.12]] as const) for (const yaw of [0, 1.57, 3.14, 4.71]) {
      const make = (): { s: Sim; a: Actor } => { const s = new Sim(LEVELS.flat!, KINDS, lib, 3), a = s.spawn(shapes[0] ??= shape('m08'), new Vector3(), 0); for (let f = 0; f < 60; f++) s.tick(); s.drain(); return { s, a }; };
      const { s, a } = make(), twin = make(), from = new Vector3(Math.sin(yaw) * 4, 1.6, Math.cos(yaw) * 4); aim(s, part, lift, from, ROUNDS[round]); twin.s.noise(from, 0.8); let J = 0, dv = 0;
      for (let f = 0; f < 4 && !J; f++) { s.tick(); twin.s.tick(); for (const e of s.drain()) if (e.t === 'person') J += e.hit.momentum; dv = comV(a).sub(comV(twin.a)).length(); }
      if (J) (n++, (more = Math.max(more, dv - J / a.body.mass))); kick = Math.max(kick, dv); const y0 = com(a).y; for (let f = 0; f < 240; f++) { s.tick(); s.drain(); if (f < 45) up = Math.max(up, com(a).y - y0); }
      if (round === 'rifle' && part === P.chest) dirs.push(`${a.phase}@${Math.round((Math.atan2(com(a).x, com(a).z) * 57.3 + 360) % 360)}`); s.dispose(); twin.s.dispose();
    }
    check('every aimed shot arrives', n === 24, `${n}/24`); check('a hit changes the body’s speed by its momentum, no more', more < 0.08, `largest change ${kick.toFixed(2)} m/s, ${Math.max(0, more).toFixed(3)} above momentum / mass`); check('a hit does not lift anyone', up < 0.03, `rises ${cm(up)} at most in the next 0.75 s`); check('not the same outcome from every side', new Set(dirs).size > 1, dirs.join(' '));
  },
  aim() {
    // The part named by the hit is the part that was struck, from every side, standing and lying. (7 cm: skin over the shoulder
    // belongs to the chest, while the upper arm's shape fills that corner.)
    let n = 0, right = 0, near = 0, off = 0, offAt = '', wrong = 0; const r = new Rng(3);
    for (const id of ['m08', 'f14']) for (const low of [false, true]) { const s = new Sim(LEVELS.flat!, KINDS, lib, 5), a = s.spawn(shape(id), new Vector3(), 0); if (low) a.fall(0.4, null); for (let f = 0; f < 150; f++) s.tick(); a.hit = () => undefined; s.mild = a.trauma.mild = true; s.drain();
      for (let k = 0; k < 120; k++) { const i = [P.chest, P.head, P.thighL, 13, P.uarmL, 7, P.abdomen, 11][k % 8]!, c = a.rag.bodies[i]!.worldCom(), y = r.next() * 6.28, e = new Vector3(c.x + Math.sin(y) * 4, low ? 1.8 : 1.5, c.z + Math.cos(y) * 4); s.guns.fire(e, new Vector3(c.x, c.y, c.z).sub(e).normalize(), { ...ROUNDS.rifle, drag: 0, v: 5000 }, () => 0, 0); s.guns.step(1 / 120); s.guns.shots.length = 0; for (const x of s.drain()) if (x.t === 'person') { n++; const dir = x.hit.dir; if (x.skin.normal.dot(dir) > 0.01 || (x.skin.exit && x.skin.exit.normal.dot(dir) < -0.01)) wrong++; if (x.hit.part === i) right++; const pr = a.rag.colliders[x.hit.part]!.projectPoint(x.hit.point, true)!; const o = new Vector3(pr.point.x, pr.point.y, pr.point.z).distanceTo(x.hit.point); if (o > off) (off = o, offAt = PARTS[x.hit.part]!.name); const d = x.hit.point.distanceTo(new Vector3(c.x, c.y, c.z)); if (d < 0.75) near++; break; } } s.dispose(); }
    check('entry marks face the shooter, exit marks face away', wrong === 0, `${wrong} the wrong way round`);
    check('shots land where the body is drawn', near === n && n > 440, `${n} of 480 on a body, ${near} near the aim point`); check('the part that reacts is the part that was struck', off < 0.07, `hit points are within ${cm(off)} of that part’s own shape (${offAt}); ${((right / n) * 100).toFixed(0)}% on the part aimed at, the rest on one in front of it`);
  },
  fall() {
    const rows: [string, number, number, number, string][] = []; let g = 0, deep = 0, done = 0, rose = 0, n = 0;
    for (const [lv, at, dir, j] of [['flat', [0, 0, 0], [0, 0, -1], 190], ['flat', [0, 0, 0], [0, 0, 1], 190], ['flat', [0, 0, 0], [1, 0, 0.2], 190], ['slope', [0, 2.2, -1.5], [0, 0, 1], 190], ['stairs', [0, 1.71, -2], [0, 0, 1], 190], ['wall', [0, 0, 0], [0, 0, -1], 190], ['props', [0, 0, 0], [0, 0, -1], 190]] as const) for (const id of ['m08', 'f05']) {
      const s = new Sim(LEVELS[lv]!, KINDS, lib, 3), a = s.spawn(shape(id), new Vector3(...at), 0), d = new Vector3(...dir).normalize(); n++; let still = -1;
      for (let f = 0; f < 60 * 14; f++) { if (f === 60) s.shove(a.rag.p[P.chest]!.clone().add(new Vector3(0, 0.18, 0)).addScaledVector(d, -0.9), d, j); s.tick(); s.drain(); g = Math.max(g, gap(a)); if (f > 60 && a.phase === 'down') { if (a.t > 0.6) deep = Math.max(deep, sunk(s, a)); if (still < 0 && a.rag.kinetic < 3) still = f / 60 - 1; } if (!sane(a)) { check(`numbers stay finite (${lv})`, false, 'NaN'); break; } }
      if (a.falls === 0 || still > 0) done++; if (a.phase === 'up' || a.phase === 'rising') rose++; rows.push([`${lv}-${id}`, a.falls, still, a.rag.kinetic, a.phase]); s.dispose();
    }
    check('hard shoves on floor, slope, stairs, wall and crates: all settle', done === n, `${done}/${n}`); check('joints hold through the falls', g < 0.09, `${cm(g)} at most`); check('bodies lie on the ground, not in it', deep < 0.04, cm(deep)); check('the uninjured get back up', rose >= n - 3, `${rose}/${n} up or rising after 13 s: ${rows.filter((r) => r[4] !== 'up' && r[4] !== 'rising').map((r) => `${r[0]} ${r[4]}`).join(', ')}`);
  },
  settle() {
    // Someone unconscious gains no energy, comes to rest, stays there, and a resting body keeps quiet.
    let gain = 0, rest = 0, thuds = 0, moved = 0, slept = 0; const L = ['flat', 'slope', 'stairs', 'wall'], who = ['m08', 'f08', 'm05', 'f14'];
    for (const [k, lv] of L.entries()) { const s = new Sim(LEVELS[lv]!, KINDS, lib, 8 + k), a = s.spawn(shape(who[k]!), lv === 'slope' ? new Vector3(0, 2.2, -1.5) : lv === 'stairs' ? new Vector3(0, 1.71, -2) : new Vector3(), 0); for (let f = 0; f < 60; f++) s.tick();
      aim(s, P.head, 0.12, new Vector3(0, 2.2, 4)); a.cond.gone = true; a.cond.awake = 0; let last = 1e9, at: Vector3 | null = null;
      for (let f = 0; f < 60 * 12; f++) { s.tick(); const ev = s.drain(); if (f > 30) { let E = 0; a.rag.bodies.forEach((b) => { const v = b.linvel(), w = b.worldCom(); E += b.mass() * (0.5 * (v.x ** 2 + v.y ** 2 + v.z ** 2) + 9.81 * w.y); }); if (last < 1e8) gain = Math.max(gain, E - last); last = E; } if (f === 420) at = com(a); if (f > 420) { rest = Math.max(rest, a.rag.kinetic); thuds += ev.filter((e) => e.t === 'thud').length; moved = Math.max(moved, com(a).distanceTo(at!)); } }
      if (a.idleBody) slept++; s.dispose(); }
    check('an unconscious body never gains energy', gain < 6, `${gain.toFixed(1)} J in one tick at most`); check('it comes to rest', rest < 1, `${rest.toFixed(2)} J after seven seconds`); check('and stays put', moved < 0.05, cm(moved)); check('lying still makes no repeated contact sounds', thuds === 0, `${thuds}`); check('resting bodies are put to sleep', slept === 4, `${slept}/4`);
  },
  firm() {
    // Bodies hold their shape: they keep to the motion they are asked for, do not fold up when hit, and the dead lie stretched out.
    const off = { calm: 0, flee: 0 }, n = { calm: 0, flee: 0 };
    for (const mood of ['calm', 'flee'] as const) for (const id of ['m08', 'f08', 'm12', 'f05']) { const s = new Sim(LEVELS.flat!, KINDS, lib, 4), a = s.spawn(shape(id), new Vector3(), 0); s.threat = new Vector3(0, 1.6, 3); const x = new Quaternion(), y = new Quaternion();
      for (let f = 0; f < 420; f++) { a.mood = mood; a.moodT = 0.5; if (mood === 'calm' && !a.path.length) (a as unknown as { wanderT: number }).wanderT = -1; s.tick(); s.drain(); if (f > 90 && a.phase === 'up') for (let i = 1; i < N; i++) { const p = PARTS[i]!.parent; off[mood] += x.copy(a.pose.q[p]!).invert().multiply(a.pose.q[i]!).angleTo(y.copy(a.rag.q[p]!).invert().multiply(a.rag.q[i]!)) * 57.3; n[mood]++; } } s.dispose(); }
    let fold = 0, len = 0, feet = 0; const lean = (a: Actor): number => new Vector3(0, 1, 0).applyQuaternion(a.rag.q[0]!).angleTo(_v.set(0, 1, 0).applyQuaternion(a.rag.q[2]!)) * 57.3;
    for (const id of ['m08', 'f08', 'm12', 'f05']) {
      { const s = new Sim(LEVELS.flat!, KINDS, lib, 4), a = s.spawn(shape(id), new Vector3(), 0); for (let f = 0; f < 60; f++) s.tick(); aim(s, P.chest, 0.08, new Vector3(0, 1.6, 4)); for (let f = 0; f < 90; f++) (s.tick(), s.drain(), (fold = Math.max(fold, lean(a)))); s.dispose(); }
      for (const w of ['pistol', 'heavy'] as const) { const s = new Sim(LEVELS.flat!, KINDS, lib, 4), a = s.spawn(shape(id), new Vector3(), 0); for (let f = 0; f < 60; f++) s.tick(); aim(s, P.head, 0.13, new Vector3(0, 1.75, 4), ROUNDS[w]); a.cond.gone = true; a.cond.awake = 0; for (let f = 0; f < 240; f++) (s.tick(), s.drain(), (feet = Math.max(feet, Math.max(a.rag.p[12]!.y, a.rag.p[15]!.y) - a.rag.p[0]!.y))); len += a.rag.p[P.head]!.distanceTo(_v.addVectors(a.rag.p[12]!, a.rag.p[15]!).multiplyScalar(0.5)) / a.body.height / 8; s.dispose(); }
    }
    check('walking: joints keep to the captured motion', off.calm / n.calm < 5, `${(off.calm / n.calm).toFixed(1)}° off on average`); check('running: joints keep to the captured motion', off.flee / n.flee < 8, `${(off.flee / n.flee).toFixed(1)}° off on average`);
    check('a pistol shot does not fold anyone in half', fold < 50, `trunk bends ${fold.toFixed(0)}° at most`); check('the dead do not end up in a heap', len > 0.55, `head to feet ${(len * 100).toFixed(0)}% of height`); check('and do not somersault', feet < 0.6, `a foot ${cm(feet)} above the hips at most`);
  },
  gore() {
    // Damage by weapon, distance and place.
    const hit = (w: keyof typeof ROUNDS, part: number, up: number, d: number, opt: { mild?: boolean; t?: number; x?: number } = {}): { off: string[]; r: number; art: number; lost: number; v: number }[] => ['m08', 'f08', 'm12', 'f14'].map((id, k) => { const s = new Sim(LEVELS.flat!, KINDS, lib, 6 + k); s.mild = !!opt.mild; const a = s.spawn(shape(id), new Vector3(), 0); for (let f = 0; f < 60; f++) s.tick(); s.drain(); const off: string[] = []; let v = 0, r = 0, art = 0;
      const t = a.rag.p[part]!.clone().add(new Vector3(opt.x ?? 0, up, 0)), o = t.clone().add(new Vector3(0, 0.05, d)); s.fire(o, t.sub(o).normalize(), ROUNDS[w], w === 'shot' ? 1 : 0);
      for (let f = 0; f < (opt.t ?? 5) * 60; f++) { s.tick(); for (const e of s.drain()) if (e.t === 'cut') off.push(e.cut.falls < 0 ? 'burst' : PARTS[e.cut.falls]!.id); if (f < 40) v = Math.max(v, comV(a).setY(0).length()); if (f === 12) { r = Math.max(0, ...a.trauma.holes.filter((h) => h.kind !== 'stump').map((h) => h.r)); art = Math.max(0, ...a.trauma.holes.map((h) => h.art)); } }
      const lost = 1 - a.trauma.blood; s.dispose(); return { off, r, art, lost, v }; });
    const mean = (x: { lost: number; r: number; v: number }[], k: 'lost' | 'r' | 'v'): number => x.reduce((p, q) => p + q[k], 0) / x.length, count = (x: { off: string[] }[], w = ''): number => x.filter((q) => q.off.some((y) => y.includes(w))).length;
    const near = hit('shot', P.head, 0.12, 1.3), far = hit('shot', P.head, 0.12, 9), pistol = hit('pistol', P.head, 0.12, 1.3), mild = hit('shot', P.head, 0.12, 1.3, { mild: true });
    check('a shotgun up close bursts the head', count(near, 'burst') === 4, `${count(near, 'burst')}/4`); check('from nine metres it does not, nor does a pistol up close', count(far) + count(pistol) === 0, `${count(far)} and ${count(pistol)} of 4`); check('reduced: nothing ever comes off', count(mild) + count(hit('shot', P.shinL, 0, 1.2, { mild: true })) === 0, '0/8');
    const leg = hit('shot', P.shinL, 0, 1.2); check('a shotgun up close takes a leg off', count(leg) >= 3, `${count(leg)}/4: ${leg.map((x) => x.off.join('+') || '-').join(' ')}`);
    const C = (['pistol', 'rifle', 'heavy', 'shot'] as const).map((w) => hit(w, P.chest, 0.06, w === 'shot' ? 1.3 : 3)), rs = C.map((x) => mean(x, 'r') * 100), ls = C.map((x) => mean(x, 'lost') * 100);
    check('bigger guns make bigger holes', rs[0]! < rs[1]! && rs[1]! < rs[2]! && rs[2]! < rs[3]!, `pistol ${rs[0]!.toFixed(1)}, rifle ${rs[1]!.toFixed(1)}, heavy ${rs[2]!.toFixed(1)}, shotgun ${rs[3]!.toFixed(1)} cm`); check('and bigger holes bleed more', ls[0]! < ls[1]! * 0.7 && ls[0]! < ls[3]! * 0.6, `blood lost in five seconds: ${ls.map((x) => `${x.toFixed(0)}%`).join(', ')}`);
    const neck = hit('pistol', P.head, 0.02, 3, { x: 0.03 }), arm = hit('pistol', P.farmL, -0.1, 3); check('a neck wound opens an artery', neck.filter((x) => x.art > 0.4).length >= 3, neck.map((x) => x.art.toFixed(1)).join(' ')); check('and loses more than one in the forearm', mean(neck, 'lost') > mean(arm, 'lost'), `${(mean(neck, 'lost') * 100).toFixed(0)}% against ${(mean(arm, 'lost') * 100).toFixed(0)}%`);
    const V = [1.3, 6, 14].map((d) => mean(hit('shot', P.chest, 0.06, d, { t: 1 }), 'v')), pv = mean(C[0]!, 'v'); check('the closer the shotgun, the harder it throws', V[0]! > V[2]! * 1.7 && V[0]! > pv * 2.5, `${V.map((x) => x.toFixed(1)).join(', ')} m/s from 1.3, 6 and 14 m; pistol ${pv.toFixed(1)}`);
  },
  'soak-hall': () => soak('hall'), 'soak-yard': () => soak('yard'),
  repeat() {
    // Same seed, same story; and nothing is left behind by people who leave.
    const play = (): string => { const s = new Sim(LEVELS.props!, KINDS, lib, 77), a = s.spawn(shape('m08'), new Vector3(), 0); s.threat = new Vector3(0, 1.6, 4); for (let f = 0; f < 240; f++) { if (f === 60) aim(s, P.thighL, -0.2, new Vector3(0, 1.6, 4)); s.tick(); } const c = com(a), r = `${c.x.toFixed(6)} ${c.y.toFixed(6)} ${c.z.toFixed(6)} ${a.phase} ${a.steps}`; s.dispose(); return r; };
    const [x, y] = [play(), play()]; check('the same seed plays out the same way', x === y, x);
    const s = new Sim(LEVELS.props!, KINDS, lib, 2), who = shape('f08'), w = s.level.world, size = (): string => `${w.bodies.len()} bodies, ${w.colliders.len()} colliders, ${w.impulseJoints.len()} joints, ${s.level.surface.size} surfaces, ${s.level.props.length} props`;
    const gc = (globalThis as { gc?: () => void }).gc, heap = (): number => { gc?.(); return process.memoryUsage().heapUsed / 1e6; }; const before = size(); let h0 = 0;
    for (let k = 0; k < 60; k++) { const a = s.spawn(who, new Vector3((k % 3) - 1, 0, 1.5), k), p = s.level.addProp('crate', new Vector3(2, 0.4, 2)); for (let f = 0; f < 20; f++) { if (f === 5) aim(s, P.chest, 0.1, new Vector3(0, 1.6, 6)); s.tick(); s.drain(); } s.remove(a); if (p) s.level.removeProp(p); if (k === 14) h0 = heap(); }
    const h1 = heap(); check('sixty people come and go: the world is as it was', size() === before, size()); check('memory does not creep up', h1 - h0 < 6, `${h0.toFixed(1)} → ${h1.toFixed(1)} MB over 45 more`); s.dispose();
  },
  /** Losing the use of a leg: dragging themselves along, or getting up on the other one. */
  crawl() {
    const cut = (s: Sim, a: Actor, i: number, u: number): void => s.sever(a, i, a.body.origin[i]!.clone().addScaledVector(a.body.dir[i]!, a.body.len[i]! * u), a.rag.p[i]!.clone(), new Vector3(0.2, 0, -1).normalize(), 0.6, false);
    /** `secs` seconds of one person after `hurt`; the threat stands at `T`. */
    const go = (id: string, level: string, T: Vector3, seed: number, secs: number, hurt: (s: Sim, a: Actor) => void) => {
      const s = new Sim(LEVELS[level]!, KINDS, lib, seed), a = s.spawn(shape(id), new Vector3(0, s.level.ground(0, 4, 0, 9) ?? 0, 0), seed), r = { from: -1, crawl: 0, up: 0, hop: 0, g: 0, turn: 0, n: 0, before: 0, after: 0, drags: 0, lost: false, bad: 0 }; s.threat = T;
      for (let f = 0; f < 60; f++) s.tick();
      hurt(s, a); r.before = Math.hypot(a.rag.com.x - T.x, a.rag.com.z - T.z); const p = a.rag.com.clone();
      for (let f = 0; f < 60 * secs; f++) {
        s.tick(); for (const e of s.drain()) if (e.t === 'drag') r.drags++; if (!sane(a)) r.bad++; const d = Math.hypot(a.rag.com.x - p.x, a.rag.com.z - p.z); p.copy(a.rag.com);
        if (a.crawl.on) { if (r.from < 0) r.from = f / 60; r.crawl += d; r.turn += a.rag.w[P.head]!.length(); r.n++; r.g = Math.max(r.g, gap(a)); } if (a.phase === 'up' && a.cond.oneLeg) (r.up += 1 / 60), (r.hop += d);
      }
      r.after = Math.hypot(a.rag.com.x - T.x, a.rag.com.z - T.z); r.lost = a.cond.lostLeg[0] || a.cond.lostLeg[1]; s.dispose(); return r;
    };
    const away = new Vector3(0, 1.6, 3), four = ['m08', 'f08', 'm05', 'f14'], stay = (s: Sim, a: Actor): void => { cut(s, a, P.shinL, 0.35); a.cond.hops = false; };
    const c = four.map((id, k) => go(id, 'flat', away, k + 1, 22, stay)), min = (x: number[]): number => Math.min(...x), max = (x: number[]): number => Math.max(...x), m = (x: number): string => `${x.toFixed(1)} m`;
    check('a lower leg gone: they start to crawl', c.every((r) => r.from >= 0 && r.from < 8), `after ${c.map((r) => r.from.toFixed(1)).join(', ')} s`); check('they get somewhere, away from the threat', min(c.map((r) => r.after - r.before)) > 1.5, `${c.map((r) => m(r.after - r.before)).join(', ')} further off in 20 s`);
    check('joints stay closed while crawling', max(c.map((r) => r.g)) < 0.06, cm(max(c.map((r) => r.g)))); check('no shaking (head turning rate)', max(c.map((r) => r.turn / r.n)) < 2.5, `${max(c.map((r) => r.turn / r.n)).toFixed(1)} rad/s`); check('every pull of a hand is reported (sound, handprints)', min(c.map((r) => r.drags)) > 6, `${c.map((r) => r.drags).join(', ')} pulls`);
    const z = four.map((id, k) => go(id, 'flat', new Vector3(6, 1.6, 0), k + 1, 22, (s, a) => { a.infected = true; a.rush = 0.5; stay(s, a); })); check('the infected crawl towards the player', min(z.map((r) => r.before - r.after)) > 2, `${z.map((r) => m(r.before - r.after)).join(', ')} closer`);
    const up = ['m08', 'f08'].map((id, k) => go(id, 'slope', new Vector3(0, 1.6, 4), k + 1, 22, stay)); check('they crawl on a ramp', min(up.map((r) => r.crawl)) > 1 && up.every((r) => r.g < 0.08), `${up.map((r) => m(r.crawl)).join(', ')}, joints ${cm(max(up.map((r) => r.g)))}`);
    const h = [...four, 'm06', 'f05'].map((id, k) => go(id, 'flat', away, k + 1, 30, (s, a) => { cut(s, a, P.footR, 0); a.cond.hops = true; })); check('a foot gone: most get up on the other one and hop', h.filter((r) => r.hop > 2).length >= 5, `${h.filter((r) => r.hop > 2).length} of ${h.length}: ${h.map((r) => `${m(r.hop)} in ${r.up.toFixed(0)} s`).join(', ')}`);
    const g = four.map((id, k) => go(id, 'flat', away, k + 1, 22, (s, a) => { for (let q = 0; q < 2 && !(a.cond.lostLeg[0] || a.cond.lostLeg[1]); q++) { const t = a.rag.p[P.shinL]!.clone().add(new Vector3(0, -0.12, 0)), from = t.clone().add(new Vector3(0, 0.5, 1)); s.fire(from, t.sub(from).normalize(), ROUNDS.shot, 0); for (let f = 0; f < 6; f++) s.tick(); } })); check('a shotgun at one metre into the shin: they crawl or hop', g.every((r) => r.crawl + r.hop > 0.8), `${g.map((r) => `${r.lost ? 'leg off' : 'leg on'}, ${m(r.crawl + r.hop)}`).join('; ')}`);
    check('no broken numbers', [...c, ...z, ...up, ...h, ...g].every((r) => r.bad === 0), '0');
  },
};
/** Twelve people in a real location: shots, shoves, a grenade now and then, for forty seconds. */
function soak(id: string): void {
  const data = real(id), s = new Sim(data, props, lib, 21), r = new Rng(5), [lo, hi] = data.marks.bounds as unknown as [number[], number[]]; let nan = 0, out = 0, g = 0, deep = 0, vmax = 0, hits = 0, wall = 0, worst = 0, sum = 0, side = 0, lift = 0, fast = '', inWall = 0, k = 0; const T0 = performance.now();
  for (let i = 0; i < 12; i++) { const p = s.nav.random(() => r.next()); if (p) s.spawn(shapes[i % 8] ??= shape(ALL[i % 8]!), new Vector3(p.x, p.y, p.z), r.next() * 6); }
  s.threat = new Vector3(...(data.marks.start![0] as [number, number, number])).setY(1.6);
  for (let f = 0; f < 60 * 40; f++) {
    if (f % 45 === 44) { const a = s.people[Math.floor(r.next() * s.people.length)]!, part = Math.floor(r.next() * N), c = a.rag.p[part]!.clone(), y = r.next() * 6.28, from = new Vector3(c.x + Math.sin(y) * 5, 1.6 + a.rag.ground, c.z + Math.cos(y) * 5), d = c.clone().sub(from); const L = d.length(), clear = s.level.free(from, d.normalize(), L) > L - 0.05; s.drain(); s.guns.fire(from, d, ROUNDS.pistol, () => 0, 0); for (let q = 0; q < 6; q++) { s.tick(); f++; } for (const e of s.drain()) if (e.t === 'person') { hits++; const w = e.hit.point.distanceTo(from); if (!clear && e.who === a && s.level.free(from, d, w) < w - 0.4) wall++; } }
    if (f % 400 === 399) s.blast(s.people[f % s.people.length]!.rag.p[0]!.clone().add(new Vector3(1.2, -0.6, 0.4)));
    const t = performance.now(); s.tick(); s.drain(); const ms = performance.now() - t; worst = Math.max(worst, ms); sum += ms; k++;
    if (f % 3 === 0) for (const a of s.people) { if (!sane(a)) { nan++; continue; } const c = com(a); if (c.x < lo[0]! - 1 || c.x > hi[0]! + 1 || c.z < lo[2]! - 1 || c.z > hi[2]! + 1 || c.y < -0.6) out++; g = Math.max(g, gap(a)); const cv = comV(a), sp = cv.length(); if (sp > vmax) (vmax = sp, fast = `${a.phase}, ${cv.y.toFixed(1)} m/s up or down, ${Math.hypot(cv.x, cv.z).toFixed(1)} sideways, ${(c.y - (s.level.ground(c.x, c.y, c.z, 9) ?? 0)).toFixed(1)} m above the floor at ${c.x.toFixed(1)}, ${c.z.toFixed(1)}`); side = Math.max(side, Math.hypot(cv.x, cv.z)); lift = Math.max(lift, cv.y); if (a.phase === 'down' && a.t > 1) deep = Math.max(deep, sunk(s, a)); }
    if (f % 30 === 0) for (const a of s.people) for (const sd of data.solids) if (sd.box && sd.at) { const q = new Quaternion(...((sd.q ?? [0, 0, 0, 1]) as [number, number, number, number])).invert(), c = a.rag.p[P.chest]!.clone().sub(_v.set(...(sd.at as [number, number, number]))).applyQuaternion(q); if (Math.abs(c.x) < sd.box[0]! - 0.05 && Math.abs(c.y) < sd.box[1]! - 0.05 && Math.abs(c.z) < sd.box[2]! - 0.05) inWall++; }
  }
  check('no broken numbers', nan === 0, `${nan}`); check('nobody leaves the location or falls through it', out === 0, `${out}`); check('nobody ends up inside a wall', inWall === 0, `${inWall}`); check('joints hold', g < 0.16, `${cm(g)} at most`); check('nobody is flung sideways or upwards', side < 6.5 && lift < 3.8, `fastest ${vmax.toFixed(1)} m/s (${fast}); sideways ${side.toFixed(1)}, upwards ${lift.toFixed(1)}`); check('bodies lie on what is under them', deep < 0.07, cm(deep)); check('no hits through walls', wall === 0, `${hits} hits, ${wall} through walls`); check('twelve people simulate in time', sum / k < 6, `${(sum / k).toFixed(2)} ms a tick on average, worst ${worst.toFixed(1)}; ${((performance.now() - T0) / 1000).toFixed(0)} s in all`);
  s.dispose();
}
// No joint past its range by more than 12 degrees and no part more than 1.5 cm inside another, for all but moments: two people a group, in every situation.
for (let k = 0; k < 4; k++) G[`joints-${k}`] = (): void => {
  for (const name of ['walk', 'flee', 'rush', 'shove', 'side', 'leg', 'chest', 'dead', 'haul', 'shotgun', 'blast', 'crawl', 'hop']) {
    const r = [ALL[k * 2]!, ALL[k * 2 + 1]!].map((id, i) => ({ id, ...through(lib, id, name, 3 + i * 8) }));
    check(`${name}: joints stay in range, parts out of each other`, r.every((x) => x.bad < 15), r.map((x) => `${x.id} ${x.bad.toFixed(1)} % of the time${x.bad > 5 ? ` (${x.stuck[0]![0]})` : ''}`).join(', '));
  }
};
G[group]!();
process.exit(bad ? 1 : 0);
