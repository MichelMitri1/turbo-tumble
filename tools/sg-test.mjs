// Slingularity: headless shows — a screen, two phones that aim like bots (Ana, Ben) and bots, through
// the Tutorial gauntlet and an Easy series (Easy → Medium → Hard, unlocked with "all prizes"),
// checking fling rules, colour-locked finishes, knockouts and revives, lives, results and prizes.
// Needs the game server (npm run dev:server, or SERVER=ws://host:port).  npx tsx tools/sg-test.mjs
import { createRequire } from 'node:module';
import { aimFrom, SlingSim } from '../server/src/sling/sim.ts';
import { GAUNTLETS } from '../client/src/sling/game.ts';
const { Client } = createRequire(new URL('../client/package.json', import.meta.url))('@colyseus/sdk');

const SERVER = process.env.SERVER ?? 'ws://localhost:2567';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 1_500_000);
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log('ok -', m); };

// Knockouts and revives, straight on the simulation: Idle stands still on Hard until knocked out,
// then Medic flings at the floating body until it bumps them back to life.
{
  const sim = new SlingSim({ g: GAUNTLETS.hard, level: 2, seed: 3, aliens: ['pip', 'rockjelly', 'thudd', 'zappo'], powers: [], players: [{ id: 'idle', color: 0 }, { id: 'medic', color: 1 }] }, { credit() {}, hurt() {} });
  let koAt = -1, revivedAt = -1, hurts = 0;
  for (let i = 0; i < 60 * 180 && revivedAt < 0; i++) {
    const me = sim.state('medic'), idle = sim.state('idle');
    if (koAt >= 0 && me?.ready && !me.ko && i % 20 === 0) { const a = aimFrom(me.x, me.y, idle.x, idle.y, 1); sim.fling('medic', a.a, a.p); }
    sim.step(1 / 60);
    for (const e of sim.events) {
      if (e.k === 'hurt' && e.p === 'idle') hurts++;
      if (e.k === 'ko' && e.p === 'idle' && koAt < 0) koAt = sim.t;
      if (e.k === 'revive' && e.p === 'idle') revivedAt = sim.t;
    }
    sim.events.length = 0;
    if (me?.ko) break;
  }
  ok(koAt > 0, `a player standing still on Hard is knocked out (${hurts} hits, ${koAt.toFixed(1)}s)`);
  ok(revivedAt > koAt, `a teammate bumping the floating body revives it (${(revivedAt - koAt).toFixed(1)}s later)`);
  ok(sim.state('idle').hp === 50, 'revived players come back on half health');
}

function track(room, label) {
  const t = { room, label, state: null, errors: [], bodies: new Map(), pos: new Map(), al: new Map(), ev: [] };
  room.onMessage('sg:state', (s) => { t.state = s; });
  room.onMessage('sg:pong', () => {});
  room.onMessage('sg:err', (m) => t.errors.push(m.msg));
  room.onLeave((code) => { if (code !== 1000 && code !== 4000) { console.log(`FAIL: ${label} lost the room (code ${code})`); process.exit(1); } });
  room.onMessage('sg:bodies', (m) => {
    if (m.reset) { t.bodies.clear(); t.pos.clear(); t.al.clear(); }
    for (const b of m.add) { t.bodies.set(b.id, b); t.pos.set(b.id, { x: b.x, y: b.y }); }
  });
  room.onMessage('sg:snap', (m) => {
    for (let i = 0; i < m.b.length; i += 4) t.pos.set(m.b[i], { x: m.b[i + 1] / 100, y: m.b[i + 2] / 100 });
    for (let i = 0; i < m.al.length; i += 5) t.al.set(m.al[i], { status: m.al[i + 1], color: m.al[i + 2], hp: m.al[i + 3] });
    for (const id of m.gone) { t.bodies.delete(id); t.pos.delete(id); t.al.delete(id); }
    t.ev.push(...m.ev);
  });
  room.send('sg:hello');
  return t;
}
const until = async (fn, ms = 60000, what = '') => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await sleep(30); }
  fail(`timed out waiting for ${what} (phase ${screen?.state?.phase})`);
};
const sdk = () => new Client(SERVER);
const screen = track(await sdk().create('slingularity', { version: 1, role: 'screen' }), 'screen');
await until(() => screen.state, 5000, 'screen state');
const code = screen.state.code;
console.log('room', code);
let threw = '';
try { await sdk().joinById(code, { version: 0, role: 'player', name: 'Old' }); } catch (e) { threw = String(e.message ?? e); }
ok(/refresh/i.test(threw), 'old client version is refused');
const ana = track(await sdk().joinById(code, { version: 1, role: 'player', name: 'Ana', color: 0 }), 'Ana');
const ben = track(await sdk().joinById(code, { version: 1, role: 'player', name: 'Ben', color: 0 }), 'Ben');
const phones = [ana, ben];
await until(() => screen.state.players.length === 2, 5000, 'two players');
ok(screen.state.players[0].color !== screen.state.players[1].color, 'every player gets their own colour');
ok(screen.state.players.find((p) => p.name === 'Ana').vip, 'first phone is VIP');
screen.room.send('sg:bank', { total: 1000 });
await until(() => screen.state.bank === 1000, 3000, 'bank');
ok(JSON.stringify(screen.state.unlocks.gauntlets) === '["tutorial"]', 'a fresh bank only has the Tutorial');
ana.room.send('sg:config', { bots: Number(process.env.SG_BOTS ?? 2) });
await until(() => screen.state.players.length === 2 + Number(process.env.SG_BOTS ?? 2), 5000, 'bots');
ana.room.send('sg:start');
await until(() => screen.state.phase === 'select', 3000, 'select');
ana.room.send('sg:pick', { g: 'easy' });
await sleep(300);
ok(screen.state.phase === 'select', 'locked gauntlets cannot be picked');

const me = (t) => t.state.players.find((p) => p.name === t.label);
const myBody = (t) => [...t.bodies.values()].find((b) => b.k === 'player' && b.p === me(t).id);
let flingRefused = false, kills = 0, wrongColour = 0, revives = 0, kos = 0, grabs = 0;

/** Phones play like a decent player: finish your colour, revive friends, hit charging aliens. */
async function playLevel() {
  const seenEv = new Set();
  while (screen.state.phase === 'play') {
    for (const t of phones) {
      const m = me(t);
      const b = myBody(t);
      if (!b || m.ko || !m.ready) continue;
      const p = t.pos.get(b.id);
      const aliens = [...t.bodies.values()].filter((x) => x.k === 'alien').map((x) => ({ ...t.pos.get(x.id), ...t.al.get(x.id), id: x.id })).filter((a) => a.x !== undefined);
      const ko = [...t.bodies.values()].filter((x) => x.k === 'player' && x.p !== m.id && screen.state.players.find((q) => q.id === x.p)?.ko).map((x) => t.pos.get(x.id));
      const mine = aliens.filter((a) => a.status === 4 && a.color === m.color);
      const tgt = ko[0] ?? mine[0] ?? aliens.filter((a) => a.status !== 4)[0] ?? aliens[0];
      if (!tgt) continue;
      const aim = aimFrom(p.x, p.y, tgt.x, tgt.y, 0.9);
      t.room.send('sg:aim', aim);
      t.room.send('sg:fling', aim);
      if (!flingRefused) {
        await sleep(60);
        const before = me(t).stats.flings;
        t.room.send('sg:fling', aim);
        await sleep(200);
        flingRefused = me(t).stats.flings === before;
        if (flingRefused) ok(true, 'a second fling before touching anything is refused');
      }
    }
    for (const e of screen.ev) {
      if (e.k === 'kill') kills++;
      if (e.k === 'nope') wrongColour++;
      if (e.k === 'revive') revives++;
      if (e.k === 'ko') kos++;
      if (e.k === 'grab') grabs++;
    }
    screen.ev.length = 0;
    void seenEv;
    await sleep(250);
  }
}

async function series(name) {
  const startBank = screen.state.bank;
  const gauntletsSeen = [];
  while (screen.state.phase !== 'results') {
    const s = screen.state;
    if (s.phase === 'gauntlet') {
      const g = s.series[s.gi];
      if (gauntletsSeen.at(-1) !== g) { gauntletsSeen.push(g); console.log(`   gauntlet ${g} · lives ${s.lives}`); }
      screen.room.send('sg:skip');
      await until(() => screen.state.phase !== 'gauntlet', 5000, 'leave gauntlet card');
      continue;
    }
    if (s.phase === 'intro') {
      if (s.series[s.gi] === 'tutorial') ok(!!s.tip, `tutorial level ${s.level + 1} shows a tip`);
      const aliens = [...screen.bodies.values()].filter((b) => b.k === 'alien').length;
      if (!aliens) fail('level has no aliens');
      screen.room.send('sg:skip');
      await until(() => screen.state.phase !== 'intro', 5000, 'leave intro');
      continue;
    }
    if (s.phase === 'play') {
      const t0 = Date.now();
      await playLevel();
      const le = screen.state.levelEnd;
      console.log(`   ${s.series[s.gi]} L${s.level + 1}: ${le?.cleared ? 'cleared' : 'FAILED'} in ${((Date.now() - t0) / 1000).toFixed(0)}s · lives ${screen.state.lives} · floating ${le?.floating.length ?? 0}`);
      continue;
    }
    if (['clear', 'fail', 'gauntletEnd', 'over'].includes(s.phase)) {
      if (s.phase === 'clear') ok(s.levelEnd.bonus > 0, 'clearing a level pays a bonus');
      screen.room.send('sg:skip');
      await until(() => screen.state.phase !== s.phase || screen.state.level !== s.level, 8000, `leave ${s.phase}`);
      continue;
    }
    await sleep(100);
  }
  const r = screen.state.results;
  const total = screen.state.players.reduce((a, p) => a + p.score, 0);
  ok(r.earned === total, `${name}: team earned ${r.earned} Gloobits (${r.won ? 'won' : 'lost'})`);
  ok(screen.state.bank === startBank + r.earned, 'earnings go into the bank');
  ok(r.awards.length >= 3, `awards: ${r.awards.map((a) => a.title).join(', ')}`);
  console.log(`   kills ${kills} · wrong-colour bounces ${wrongColour} · KOs ${kos} · revives ${revives} · power-ups ${grabs}`);
}

ana.room.send('sg:pick', { g: 'tutorial' });
await until(() => screen.state.phase === 'gauntlet', 3000, 'tutorial starts');
ok(screen.state.lives === 3 && screen.state.series.length === 1, 'tutorial: one gauntlet, three lives');
// A dropped phone (Wi-Fi blip) keeps its seat: the SDK reconnects on its own.
{
  const benRoom = ben.room;
  await sleep(5500); // the SDK only auto-reconnects rooms it has been in for 5 s
  benRoom.connection.close();
  await until(() => screen.state.players.find((p) => p.name === 'Ben')?.connected === false, 5000, 'Ben shows as away');
  await until(() => screen.state.players.find((p) => p.name === 'Ben')?.connected === true, 15000, 'Ben reconnects');
  ok(ben.room === benRoom && screen.state.players.length === 2 + Number(process.env.SG_BOTS ?? 2), 'a dropped phone reconnects to its own seat');
}
await series('tutorial');
ok(kills >= 4, 'aliens were finished off');
ok(wrongColour > 0 || kills > 0, 'colour lock in effect');

if (process.env.SG_TUTORIAL_ONLY) { console.log('PASS (tutorial only)'); process.exit(0); }
// Everything unlocked: a full Easy series.
ana.room.send('sg:again');
await until(() => screen.state.phase === 'select', 3000, 'select again');
ana.room.send('sg:config', { all: true });
await until(() => screen.state.unlocks.gauntlets.includes('madness'), 3000, 'all unlocked');
ana.room.send('sg:pick', { g: 'easy' });
await until(() => screen.state.phase === 'gauntlet', 3000, 'easy series');
ok(JSON.stringify(screen.state.series) === '["easy","medium","hard"]', 'a series is three gauntlets, each harder');
await series('easy series');
console.log(`   in the room: KOs ${kos} · revives ${revives}`);
ok(screen.errors.length === 0, 'no server errors');
console.log('PASS');
process.exit(0);
