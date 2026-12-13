// Spinnacle: every Power Slice challenge, forced through the test hook. Needs a server started with SP_DEBUG=1:
//   (cd server && SP_DEBUG=1 PORT=2601 npx tsx src/index.ts)   then   SERVER=ws://localhost:2601 node tools/sp-power-test.mjs
import { createRequire } from 'node:module';
const { Client } = createRequire(new URL('../client/package.json', import.meta.url))('@colyseus/sdk');
const SERVER = process.env.SERVER ?? 'ws://localhost:2601';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 600000);
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log('ok -', m); };
const track = (room, label) => { const t = { room, label, state: null, you: null }; room.onMessage('sp:state', (s) => (t.state = s)); room.onMessage('sp:you', (y) => (t.you = y)); room.onMessage('sp:pong', () => {}); room.onMessage('sp:err', () => {}); room.send('sp:hello'); return t; };
const until = async (fn, ms, what) => { const e = Date.now() + ms; while (Date.now() < e) { if (fn()) return; await sleep(25); } fail('timeout ' + what + ' phase ' + scr.state?.phase); };
const sdk = () => new Client(SERVER);
const scr = track(await sdk().create('spinnacle', { version: 1, role: 'screen' }), 'screen');
await until(() => scr.state, 5000, 'state');
const code = scr.state.code;
const ana = track(await sdk().joinById(code, { version: 1, role: 'player', name: 'Ana', avatar: 0 }), 'Ana');
const ben = track(await sdk().joinById(code, { version: 1, role: 'player', name: 'Ben', avatar: 1 }), 'Ben');
ana.room.send('sp:config', { bots: 2, ownQuestions: false });
await until(() => scr.state.players.length === 4, 5000, 'bots');
ana.room.send('sp:start');
const me = (t) => scr.state.players.find((p) => p.name === t.label);
const byId = (id) => scr.state.players.find((p) => p.id === id);
// Skip to the first placing.
while (scr.state.phase !== 'place') { scr.room.send('sp:skip'); for (const t of [ana, ben]) { t.room.send('sp:answer', { submit: true }); t.room.send('sp:answer', { guess: 1 }); t.room.send('sp:ready'); } await sleep(300); }
// Ana: one slice on each of two wedges; Ben: the rest on one wedge.
const open = scr.state.wheel.map((w, i) => (w.kind === 'open' ? i : -1)).filter((i) => i >= 0);
ana.room.send('sp:place', { wedge: open[0], delta: 1 }); ana.room.send('sp:place', { wedge: open[4], delta: 1 });
for (let i = 0; i < 6; i++) ben.room.send('sp:place', { wedge: open[0], delta: 1 });
await sleep(300); ana.room.send('sp:ready'); ben.room.send('sp:ready');
for (const kind of ['swap', 'steal', 'duplicate', 'kingmaker', 'hide', 'rainbow']) {
  await until(() => scr.state.phase === 'spinWait', 60000, 'spinWait');
  ana.room.send('sp:debug', { power: kind });
  await until(() => scr.state.phase === 'powerPick', 5000, 'powerPick');
  ana.room.send('sp:power', { pick: kind });
  await until(() => scr.state.phase === 'power' && scr.state.power.kind === kind, 5000, 'power ' + kind);
  const a = me(ana), b = me(ben);
  const before = Object.fromEntries(scr.state.players.map((p) => [p.id, p.score]));
  const wheel = scr.state.wheel;
  if (kind === 'swap') ana.room.send('sp:power', { a: a.id, b: b.id });
  if (kind === 'steal') ana.room.send('sp:power', { wedge: open[0] });
  if (kind === 'duplicate') ana.room.send('sp:power', { wedge: open[4] });
  if (kind === 'kingmaker') { ben.room.send('sp:vote', { player: a.id }); }
  if (kind === 'hide') { ana.room.send('sp:power', { wedge: 3 }); ben.room.send('sp:vote', { wedge: 3 }); await sleep(200); ok(scr.state.power.hidden === undefined && Object.values(scr.state.power.votes).every((v) => v === -1), 'hide: the hiding spot and guesses stay secret'); }
  if (kind === 'rainbow') { for (let i = 0; i < 10 && scr.state.phase === 'power'; i++) { ana.room.send('sp:spin', { power: 1 }); await sleep(1750); } }
  await until(() => scr.state.phase === 'powerResult', 30000, 'result ' + kind);
  const r = scr.state;
  const d = (id) => byId(id).score - before[id];
  console.log(`   ${kind}: ${r.power.result}`);
  if (kind === 'swap') ok(byId(a.id).score === before[b.id] && byId(b.id).score === before[a.id], 'swap: Ana and Ben trade scores');
  if (kind === 'steal') ok(-d(b.id) === Math.min(1500, before[b.id]) && d(a.id) >= -d(b.id), 'steal: Ben pays Ana up to 1,500');
  if (kind === 'duplicate') { const n = [(open[4] + 15) % 16, (open[4] + 1) % 16].filter((j) => ['open', 'x2'].includes(wheel[j].kind)); const src = wheel[open[4]].slices; ok(n.length > 0 && n.every((j) => Object.entries(src).every(([id, c]) => (r.wheel[j].slices[id] ?? 0) === (wheel[j].slices[id] ?? 0) + c)), `duplicate: the wedge’s slices are copied onto ${n.length} neighbour(s)`); }
  if (kind === 'kingmaker') { const unanimous = r.players.filter((p) => p.id !== a.id).length === 1; ok(d(a.id) === r.power.bonus || unanimous, 'kingmaker: bonus goes to the agreed player, or back to the owner'); }
  if (kind === 'hide') ok(r.power.hidden === 3 && d(b.id) > 0, 'hide: Ben found Ana and gets paid');
  if (kind === 'rainbow') { const hits = r.power.rainbow.hits; ok(hits.length >= 3, `rainbow: ${hits.length} spins in the time limit`); ok(hits.every((h) => r.power.rainbow.slots[h.slot] === h.who), 'rainbow: each landing pays the slot holder'); const mine = hits.filter((h) => h.who === a.id).length * 1000; ok(d(a.id) === mine, 'rainbow: 1,000 per landing'); }
  ok(r.wheel.filter((w) => w.kind === 'skull').length >= 2, 'skulls are on the wheel after a power');
  scr.room.send('sp:skip');
}
console.log('PASS');
process.exit(0);
