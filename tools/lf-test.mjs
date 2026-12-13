// Live Fire: the server rules, headless. Phones are SDK clients reporting what their cameras "saw".
// TDM: damage from the shared weapon table (range falloff, headshots, pellets), friendly fire off,
// loadout + fire-rate checks, kills / deaths / assists / team score, respawns, regen, killcams going to
// the victim and the screen, grenades with the run-for-it dodge, flashbangs, UAV / Precision Strike /
// EMP, bots hunting a human (their shots reported by that phone), shooting bots, the kill limit.
// FFA: bot retargeting, late join, reconnect, Zero Hour (nuke) ending it. Gun Game: the ladder.
// Needs a game server started with LF_DEBUG=1 (quick fuses and respawns):
//   cd server && LF_DEBUG=1 PORT=2610 npx tsx src/index.ts
//   SERVER=ws://localhost:2610 npx tsx tools/lf-test.mjs
import { createRequire } from 'node:module';
import { NADE, GUN_LADDER, STREAKS } from '../client/src/live/protocol.ts';
import { WEAPON, damageAt } from '../client/src/fps/sim/weapons.ts';
const { Client } = createRequire(new URL('../client/package.json', import.meta.url))('@colyseus/sdk');

const SERVER = process.env.SERVER ?? 'ws://localhost:2610';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 300_000);
let checks = 0;
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); checks++; console.log('ok -', m); };

function track(room, label) {
  const t = { room, label, state: null, you: null, ev: [], errors: [] };
  room.onMessage('lf:state', (s) => { t.state = s; });
  room.onMessage('lf:you', (y) => { t.you = y; });
  room.onMessage('lf:pong', () => {});
  room.onMessage('lf:ev', (e) => t.ev.push(e));
  room.onMessage('lf:err', (m) => t.errors.push(m.msg));
  room.send('lf:hello');
  return t;
}
const sdk = () => new Client(SERVER);
let screen = null;
const until = async (fn, ms = 8000, what = '') => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await sleep(20); }
  fail(`timed out waiting for ${what} (phase ${screen?.state?.phase})`);
};
const P = (t, id) => t.state.players.find((p) => p.id === id);
const me = (t) => P(t, t.you?.id);
const sig = (i) => Array.from({ length: 20 }, (_, k) => (k === i ? 0.7 : 0.3 / 19));
const evs = (t, k) => t.ev.filter((e) => e.k === k);
let shot = 1;
const hit = (t, target, o = {}) => t.room.send('lf:hit', { target, region: 'body', dist: 10, weapon: t.you.primary, shot: shot++, ...o });

async function join(code, name, sigBin) {
  const t = track(await sdk().joinById(code, { version: 1, role: 'player', name }), name);
  await until(() => t.you && t.state, 4000, `${name} joined`);
  t.room.send('lf:sig', { sig: sig(sigBin), swatch: ['#ff0000', '#00ff00'] });
  return t;
}

/** Kill `victim` with body shots from `t` (waits out the rate limit between shots). */
async function killWith(t, victimId, weapon) {
  const w = WEAPON[weapon ?? t.you.primary];
  const before = me(t).kills;
  for (let i = 0; i < 12 && me(t).kills === before; i++) {
    if (!P(t, victimId)?.alive) await until(() => P(t, victimId).alive, 3000, 'victim respawn');
    hit(t, victimId, { weapon: w.id, region: 'head', dist: 3 });
    await sleep(Math.max(70, 60000 / w.rpm + 15));
  }
  await until(() => me(t).kills > before, 3000, `${t.label} kill`);
}

// ------------------------------------------------------------------ TDM

screen = track(await sdk().create('livefire', { version: 1, role: 'screen' }), 'screen');
await until(() => screen.state, 3000, 'screen state');
const code = screen.state.code;
ok(/^[A-Z0-9]{4}$/.test(code), `room code ${code}`);
const A = await join(code, 'Ana', 0);
const B = await join(code, 'Ben', 5);
const C = await join(code, 'Cy', 10);
await until(() => screen.state.players.filter((p) => p.ready).length === 3, 3000, 'sigs');
ok(screen.state.players.every((p) => Math.abs(p.sig.reduce((a, b) => a + b, 0) - 1) < 0.02), 'signatures normalised');
ok(P(screen, A.you.id).team === 0 && P(screen, B.you.id).team === 1 && P(screen, C.you.id).team === 0, 'auto teams balance (Ana 0, Ben 1, Cy 0)');
ok(P(screen, A.you.id).host, 'first player hosts');
// Duplicate name refused.
try { await sdk().joinById(code, { version: 1, role: 'player', name: 'ana' }); fail('duplicate name joined'); } catch { ok(true, 'duplicate name refused'); }
screen.room.send('lf:config', { mode: 'tdm', limit: 15, bots: 2, minutes: 5 });
await until(() => screen.state.players.filter((p) => p.bot).length === 2 && screen.state.config.limit === 15, 3000, 'config');
const botsT = screen.state.players.filter((p) => p.bot);
ok(botsT.every((b) => b.team === 1), 'bots join the side with fewer humans (Ghosts)');
ok(botsT.every((b) => [A.you.id, C.you.id].includes(b.target)) && botsT[0].target !== botsT[1].target, 'each bot hunts a different enemy human');
// Loadouts.
A.room.send('lf:loadout', { primary: 'm13', secondary: 'deagle' });
B.room.send('lf:loadout', { primary: 'r725' });
C.room.send('lf:loadout', { primary: 'nope' });
await until(() => A.you.secondary === 'deagle' && B.you.primary === 'r725', 3000, 'loadouts');
ok(C.you.primary === 'm13', 'unknown gun refused');
// Non-host can't start.
B.room.send('lf:start');
await sleep(150);
ok(screen.state.phase === 'lobby', 'only the host starts');
A.room.send('lf:start');
await until(() => screen.state.phase === 'live', 3000, 'live');
ok(screen.state.deadline > Date.now() + 4 * 60_000, 'clock running (5 min)');

const a = A.you.id, b = B.you.id, c = C.you.id;
// Body shot at 10 m: the M13's damage at that range.
hit(A, b, { dist: 10 });
await until(() => P(B, b).hp < 100, 2000, 'damage');
const m13 = damageAt(WEAPON.m13, 10);
ok(P(B, b).hp === 100 - m13, `M13 body shot at 10 m: ${m13} damage`);
ok(evs(B, 'hurt').some((e) => e.from === a && e.dmg === m13), 'victim told who hit them');
ok(evs(A, 'hitc').some((e) => e.target === b && e.dmg === m13 && !e.kill), 'shooter gets the hit confirm');
// Friendly fire.
hit(A, c);
await until(() => evs(A, 'friendly').length, 2000, 'friendly');
ok(P(A, c).hp === 100, 'teammates take no damage');
// Not a gun you carry.
const hpB = P(B, b).hp;
hit(A, b, { weapon: 'hdr' });
await sleep(200);
ok(P(B, b).hp === hpB, 'a gun outside your loadout does nothing');
// Secondary is allowed.
await sleep(120);
hit(A, b, { weapon: 'deagle', dist: 5 });
await until(() => P(B, b).hp < hpB, 2000, 'deagle');
ok(P(B, b).hp === hpB - damageAt(WEAPON.deagle, 5), 'secondary works');
// Fire-rate cap: 30 hits in one go → at most 6 count.
const before = evs(A, 'hitc').length;
for (let i = 0; i < 30; i++) hit(A, c === b ? b : b, { dist: 40, region: 'limb' });
await sleep(400);
ok(evs(A, 'hitc').length - before <= 6, `fire-rate check (${evs(A, 'hitc').length - before} of 30 counted)`);
await until(() => !P(B, b).alive || P(B, b).hp < 100, 2000, 'b state');
// Kill Ben.
if (P(B, b).alive) await killWith(A, b);
ok(!P(B, b).alive && P(B, b).deaths === 1, 'Ben died');
ok(screen.state.scores[0] === 1, 'Raiders score 1');
ok(screen.state.feed[0]?.killer === a && screen.state.feed[0]?.victim === b, 'kill feed');
ok(me(A).score >= 100, 'killer scores');
// Killcam: the shooter's photo goes to the victim and the screen.
A.room.send('lf:cam', { victim: b, jpg: 'data:image/jpeg;base64,AAAA' });
await until(() => evs(B, 'cam').length && evs(screen, 'cam').length, 2000, 'killcam');
ok(!evs(C, 'cam').length, 'killcam only to the victim and the screen');
await until(() => P(B, b).alive, 3000, 'respawn');
ok(P(B, b).hp === 100 && evs(B, 'respawn').length, 'Ben respawned with full health');
// Shotgun pellets: Ben (R-725) at 4 m, 4 of 8 pellets land.
hit(B, a, { weapon: 'r725', dist: 4, pellets: 4 });
await until(() => P(A, a).hp < 100, 2000, 'shotgun');
ok(P(A, a).hp === 100 - damageAt(WEAPON.r725, 4) * 4, 'pellets add up');
// Regen after 5 s.
await sleep(7000);
ok(P(A, a).hp === 100, 'health regenerates after 5 s');

// Grenades: Ana throws at Ben (1 m). Ben runs 3 steps → dodged.
A.room.send('lf:nade', { kind: 'frag', victims: [{ id: b, dist: 1 }, { id: c, dist: 1 }] });
await until(() => evs(B, 'incoming').length, 2000, 'incoming');
const inc = evs(B, 'incoming').at(-1);
ok(inc.kind === 'frag' && inc.steps === NADE.frag.steps, 'victim warned: run 3 steps');
ok(!evs(C, 'incoming').length, 'teammate not targeted by your own frag');
B.room.send('lf:dodge', { id: inc.id, steps: 3 });
await until(() => evs(B, 'blast').length, 3000, 'blast');
const bl = evs(B, 'blast').at(-1);
ok(bl.dodged && bl.dmg === Math.round(NADE.frag.max * Math.max(0.25, 1 - 1 / NADE.frag.radius) * 0.15), `dodged: only ${bl.dmg} damage`);
ok(evs(A, 'blast').some((e) => e.id === inc.id), 'thrower learns the result');
await sleep(5600);
// Second frag, no dodge: full damage at 1 m kills? 135 × 0.8 = 108 → yes.
const kb = me(A).kills;
A.room.send('lf:nade', { kind: 'frag', victims: [{ id: b, dist: 1 }] });
await until(() => me(A).kills > kb, 3000, 'frag kill');
ok(screen.state.feed[0].how === 'frag', 'frag kill in the feed');
ok(A.you.frag === 0, 'two frags per life');
A.room.send('lf:nade', { kind: 'frag', victims: [{ id: b, dist: 1 }] });
await sleep(400);
ok(evs(B, 'incoming').length === 2, 'no third frag');
// Flashbang.
await until(() => P(A, b).alive, 3000, 'b back');
A.room.send('lf:nade', { kind: 'flash', victims: [{ id: b, dist: 3 }] });
await until(() => evs(B, 'blast').some((e) => e.kind === 'flash'), 3000, 'flash');
ok(evs(B, 'blast').find((e) => e.kind === 'flash').dmg === 0, 'flashbang blinds, no damage');
// Third kill → UAV earned.
await killWith(A, b);
ok(me(A).streak === 3 && A.you.streaks.includes('uav') && evs(A, 'earned').some((e) => e.kind === 'uav'), 'UAV earned at 3');
A.room.send('lf:streak', { kind: 'uav' });
await until(() => screen.state.uav.t0 > Date.now(), 2000, 'uav');
ok(evs(B, 'streak').some((e) => e.kind === 'uav' && e.team === 0), 'everyone hears about the UAV');
ok(!A.you.streaks.includes('uav'), 'UAV used up');
// To 5 → Precision Strike on Ben; Ben doesn't run.
await killWith(A, b);
await killWith(A, b);
ok(A.you.streaks.includes('strike'), 'Precision Strike earned at 5');
await until(() => P(A, b).alive, 3000, 'b back');
A.room.send('lf:streak', { kind: 'strike', target: c });
await sleep(150);
ok(A.you.streaks.includes('strike'), 'can’t strike a teammate');
A.room.send('lf:streak', { kind: 'strike', target: b });
await until(() => evs(B, 'incoming').some((e) => e.kind === 'strike'), 2000, 'strike warn');
ok(evs(B, 'incoming').find((e) => e.kind === 'strike').steps === NADE.strike.steps, 'strike: run 6 steps');
await until(() => screen.state.feed[0].how === 'strike', 3000, 'strike kill');
ok(!P(A, b).alive, 'strike kills a target who stays put');
await killWith(A, b);
await killWith(A, b);
ok(A.you.streaks.includes('emp'), 'EMP earned at 7');
A.room.send('lf:streak', { kind: 'emp' });
await until(() => screen.state.emp.t0 > Date.now(), 2000, 'emp');
ok(true, 'EMP running');

// Bots: Cy's phone runs the bot hunting him and reports its hits.
const botC = screen.state.players.find((p) => p.bot && p.target === c);
ok(!!botC, 'a bot hunts Cy');
B.room.send('lf:botshot', { bot: botC.id, dmg: 20 });
await sleep(200);
ok(P(C, c).hp === 100, 'only the hunted phone reports its bot');
for (let i = 0; i < 6 && P(C, c).alive; i++) { C.room.send('lf:botshot', { bot: botC.id, dmg: 99 }); await sleep(180); }
await until(() => !P(C, c).alive, 3000, 'bot kill');
ok(screen.state.feed[0].killer === botC.id && screen.state.feed[0].how === 'bot', 'bot kill credited (damage capped at 40 per shot)');
ok(P(screen, botC.id).kills === 1 && screen.state.scores[1] >= 1, 'bot scores for Ghosts');
// Shoot a bot.
await until(() => P(A, c).alive, 3000, 'c back');
const kc = me(C).kills;
await killWith(C, botC.id);
ok(me(C).kills === kc + 1 && !P(C, botC.id).alive, 'bots can be shot');
await until(() => P(C, botC.id).alive, 3000, 'bot respawn');
ok(true, 'bot respawned');
// Disconnect: Ben drops; bots retarget away from nobody (Ben is their teammate anyway); Ben rejoins by name.
await B.room.leave(true);
await until(() => !P(screen, b).connected, 2000, 'b gone');
const B2 = track(await sdk().joinById(code, { version: 1, role: 'player', name: 'Ben' }), 'Ben2');
await until(() => B2.you?.id === b, 3000, 'rejoin');
ok(P(B2, b).kills === P(screen, b).kills && P(B2, b).ready, 'rejoined the same seat (stats and colours kept)');
// Late join mid-match.
const D = await join(code, 'Dee', 15);
ok(P(D, D.you.id).alive && screen.state.phase === 'live', 'late join drops straight in');
// Run to the kill limit (15).
while (screen.state.phase === 'live') { await killWith(A, b); }
ok(screen.state.phase === 'end' && screen.state.winTeam === 0, `Raiders win ${screen.state.scores[0]}–${screen.state.scores[1]}`);
ok(screen.state.mvp === a, 'MVP');
// Hits after the end do nothing.
hit(A, b);
await sleep(150);
ok(screen.state.phase === 'end', 'match over');
A.room.send('lf:again');
await until(() => screen.state.phase === 'lobby', 2000, 'lobby');
ok(screen.state.players.every((p) => p.alive), 'back in the lobby');

// ------------------------------------------------------------------ FFA + Zero Hour

console.log('\n=== FFA');
A.room.send('lf:config', { mode: 'ffa', limit: 25, bots: 1 });
await until(() => screen.state.config.mode === 'ffa' && screen.state.players.filter((p) => p.bot).length === 1, 2000, 'ffa');
ok(screen.state.config.limit === 25, 'FFA kill limit 25');
A.room.send('lf:start');
await until(() => screen.state.phase === 'live', 3000, 'live');
ok(screen.state.players.every((p) => p.kills === 0 && p.streak === 0), 'stats reset');
// Teammates don't exist in FFA: Ana can shoot Cy.
hit(A, c);
await until(() => P(A, c).hp < 100, 2000, 'ffa hit');
ok(true, 'FFA: everyone is an enemy');
for (let i = 0; i < 20; i++) await killWith(A, b);
ok(A.you.streaks.includes('nuke'), `Zero Hour earned at ${STREAKS.nuke.kills}`);
A.room.send('lf:streak', { kind: 'nuke' });
await until(() => screen.state.phase === 'end', 3000, 'nuke end');
ok(screen.state.winner === a && screen.state.feed[0].how === 'nuke', 'Zero Hour ends it: Ana wins');
A.room.send('lf:again');
await until(() => screen.state.phase === 'lobby', 2000, 'lobby');

// ------------------------------------------------------------------ Gun Game

console.log('\n=== Gun Game');
A.room.send('lf:config', { mode: 'gun', bots: 0 });
await until(() => screen.state.config.mode === 'gun' && !screen.state.players.some((p) => p.bot), 2000, 'gun');
A.room.send('lf:start');
await until(() => screen.state.phase === 'live', 3000, 'live');
ok(me(A).weapon === GUN_LADDER[0], `everyone starts on the ${WEAPON[GUN_LADDER[0]].name}`);
for (let lvl = 0; lvl < GUN_LADDER.length; lvl++) {
  const w = me(A).weapon;
  ok(w === GUN_LADDER[lvl], `rung ${lvl + 1}: ${WEAPON[w].name}`);
  if (lvl === 1) {
    const hpB2 = P(A, b).hp;
    hit(A, b, { weapon: GUN_LADDER[0] });
    await sleep(150);
    ok(P(A, b).hp === hpB2, 'the old gun no longer works');
  }
  await killWith(A, b, w);
  if (lvl < GUN_LADDER.length - 1) await until(() => me(A).weapon === GUN_LADDER[lvl + 1] || screen.state.phase === 'end', 2000, 'level up');
}
ok(screen.state.phase === 'end' && screen.state.winner === a, 'Gun Game won with the last gun');

console.log(`\nALL ${checks} CHECKS PASSED`);
process.exit(0);
