// Tough Crowd: getting back into a show in progress — same phone (device id) under any name, a phone
// whose old connection hasn't dropped yet, and a newcomer taking an empty seat from the picker.
// Needs the game server (npm run dev:server, or SERVER=ws://host:port).  npx tsx tools/tc-rejoin-test.mjs
import { createRequire } from 'node:module';
const { Client } = createRequire(new URL('../client/package.json', import.meta.url))('@colyseus/sdk');

const SERVER = process.env.SERVER ?? 'ws://localhost:2567';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 60_000);
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log('ok -', m); };
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return; await sleep(30); } fail(`timed out: ${what}`); };
function track(room) {
  const t = { room, state: null, you: null, errors: [], closed: null };
  room.onMessage('tc:state', (s) => { t.state = s; });
  room.onMessage('tc:you', (y) => { t.you = y; });
  room.onMessage('tc:pong', () => {});
  room.onMessage('tc:err', (m) => t.errors.push(m.msg));
  room.onLeave((c) => { t.closed = c; });
  room.send('tc:hello');
  return t;
}
const sdk = () => new Client(SERVER);
const join = async (code, o) => track(await sdk().joinById(code, { version: 1, role: 'player', ...o }));
const tryJoin = async (code, o) => { try { return await join(code, o); } catch (e) { return String(e.message ?? e); } };

const screen = track(await sdk().create('toughcrowd', { version: 1, role: 'screen' }));
await until(() => screen.state, 5000, 'screen');
const code = screen.state.code;
const ana = await join(code, { name: 'Ana', pid: 'dev-ana' });
const ben = await join(code, { name: 'Ben', pid: 'dev-ben' });
const cal = await join(code, { name: 'Cal', pid: 'dev-cal' });
await until(() => ana.you?.me && screen.state.players.length === 3, 5000, 'three players');
ok(!('pid' in screen.state.players[0]), 'device ids stay off the broadcast');
ana.room.send('tc:start');
await until(() => screen.state.phase === 'intro', 5000, 'show started');
const benId = ben.you.me, calId = cal.you.me;

// 1. Ben's phone loses connection, comes back under a different name: same seat via the device id.
await ben.room.leave(false);
await until(() => !screen.state.players.find((p) => p.id === benId).connected, 5000, 'Ben away');
const ben2 = await join(code, { name: 'Benny', pid: 'dev-ben' });
await until(() => ben2.you?.me, 5000, 'Ben back');
ok(ben2.you.me === benId && screen.state.players.find((p) => p.id === benId).connected, 'same phone gets its seat back under any name');

// 2. Ana's phone slept (old socket still open): rejoining replaces the stale connection.
const ana2 = await join(code, { name: 'Ana', pid: 'dev-ana' });
await until(() => ana2.you?.me && ana.closed, 5000, 'Ana takeover');
ok(ana.closed === 4004 && ana2.you.me === screen.state.players.find((p) => p.name === 'Ana').id, 'stale connection replaced (4004)');

// 3. A different phone, different name, nobody away: refused.
const r = await tryJoin(code, { name: 'Dee', pid: 'dev-dee' });
ok(typeof r === 'string' && /every seat is taken/.test(r), 'newcomer refused while every seat is filled');

// 4. Cal leaves; a newcomer gets the seat picker and takes Cal's seat.
await cal.room.leave(true);
await until(() => !screen.state.players.find((p) => p.id === calId).connected, 5000, 'Cal away');
const dee = await join(code, { name: 'Dee', pid: 'dev-dee' });
await until(() => dee.you?.pending, 5000, 'Dee pending');
ok(!dee.you.me, 'newcomer waits for a seat');
const eve = await join(code, { name: 'Eve', pid: 'dev-eve' });
await until(() => eve.you?.pending, 5000, 'Eve pending');
dee.room.send('tc:claim', { id: calId });
await until(() => dee.you?.me === calId, 5000, 'Dee seated');
ok(screen.state.players.find((p) => p.id === calId).connected, 'newcomer took the empty seat');
eve.room.send('tc:claim', { id: calId });
await until(() => eve.errors.length, 5000, 'Eve refused');
ok(/took that seat/.test(eve.errors[0]) && eve.you.pending, 'a taken seat cannot be claimed twice');
ana2.room.send('tc:claim', { id: benId });
await sleep(300);
ok(screen.state.players.find((p) => p.id === benId).connected && ben2.you.me === benId, 'seated players cannot claim');
console.log('ALL PASS');
process.exit(0);
