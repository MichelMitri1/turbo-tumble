// Racket: one whole show headless — a screen, two phones and two bots play one song, then the
// playback, the podium and back to the lobby. Ana plays every note perfectly; Ben puts his phone
// down and should get the hook.
// Needs the game server (npm run dev:server, or SERVER=ws://host:port).  npx tsx tools/rk-test.mjs
import { createRequire } from 'node:module';
import { chartFor, songById } from '../client/src/racket/music.ts';
const { Client } = createRequire(new URL('../client/package.json', import.meta.url))('@colyseus/sdk');

const SERVER = process.env.SERVER ?? 'ws://localhost:2567';
const SONG = process.env.SONG ?? 'twinkle';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 240000);
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log('ok -', m); };

function track(room, label) {
  const t = { room, label, state: null, live: null, errors: [], offset: 0 };
  room.onMessage('rk:state', (s) => { t.state = s; if (!t.offset) t.offset = s.now - Date.now(); });
  room.onMessage('rk:live', (l) => { t.live = l; });
  room.onMessage('rk:pong', () => {});
  room.onMessage('rk:err', (m) => t.errors.push(m.msg));
  room.send('rk:hello');
  return t;
}
const until = async (fn, ms = 60000, what = '') => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await sleep(30); }
  fail(`timed out waiting for ${what}`);
};

const sdk = () => new Client(SERVER);
const screen = track(await sdk().create('racket', { version: 1, role: 'screen' }), 'screen');
await until(() => screen.state, 5000, 'screen state');
const code = screen.state.code;
console.log('room', code);
const ana = track(await sdk().joinById(code, { version: 1, role: 'player', name: 'Ana', avatar: 0 }), 'Ana');
const ben = track(await sdk().joinById(code, { version: 1, role: 'player', name: 'Ben', avatar: 1 }), 'Ben');
await until(() => screen.state.players.length === 2, 5000, 'two players');
ok(screen.state.players.find((p) => p.name === 'Ana').vip, 'first phone is VIP');
ok(screen.state.hasScreen, 'room knows it has a screen');
ana.room.send('rk:config', { bots: 2 });
await until(() => screen.state.players.length === 4, 5000, 'bots');
ben.room.send('rk:start');
await sleep(300);
ok(screen.state.phase === 'lobby', 'non-VIP cannot start');
ana.room.send('rk:start');
await until(() => screen.state.phase === 'setlist', 5000, 'setlist');
ana.room.send('rk:song', { id: 'gallop' });
await until(() => ana.errors.length, 3000, 'lock error');
ok(/locked/.test(ana.errors[0]), 'locked song refused');
ana.room.send('rk:song', { id: SONG });
await until(() => screen.state.phase === 'parts', 5000, 'parts');
const bots = screen.state.players.filter((p) => p.bot);
ok(bots.every((b) => b.pick && b.ready), 'bots picked parts');
ana.room.send('rk:pick', { part: 'lead', inst: 'kazoo', lanes: 4 });
ben.room.send('rk:pick', { part: 'bass', inst: 'nope', lanes: 3 });
ben.room.send('rk:pick', { part: 'bass', inst: 'tuba', lanes: 3 });
ana.room.send('rk:ready');
ben.room.send('rk:ready');
await until(() => screen.state.phase === 'tune', 5000, 'tune');
ok(screen.state.players.find((p) => p.name === 'Ben').pick.inst === 'tuba', 'bad instrument rejected, good one kept');
ana.room.send('rk:synced');
ben.room.send('rk:synced');
await until(() => screen.state.phase === 'play', 5000, 'play');
const s = screen.state;
ok(s.startAt > s.now, 'song starts after a count-in');
ok(Object.keys(s.bots ?? {}).length === 2, 'bot seeds sent for the screen');
const song = songById(SONG);
const chart = chartFor(SONG, 'lead', 4);
console.log(`playing ${song.title}: ${chart.length} notes for Ana, ${Math.round(song.length)} s`);
// Ana plays in real time, sending the way a phone does (batches every ~120 ms).
const serverNow = () => Date.now() + ana.offset;
let next = 0;
let benOutAt = 0;
while (screen.state.phase === 'play') {
  const t = (serverNow() - s.startAt) / 1000;
  const batch = [];
  while (next < chart.length && chart[next].t + chart[next].h <= t) {
    const n = chart[next++];
    batch.push([n.i, 3, Math.round((Math.random() - 0.5) * 30), n.h ? 100 : 0]);
  }
  if (batch.length) ana.room.send('rk:hits', { k: batch });
  const bl = screen.live?.p[screen.state.players.find((p) => p.name === 'Ben').id];
  if (bl?.[3] && !benOutAt) benOutAt = t;
  await sleep(120);
}
ok(benOutAt > 0, `Ben got the hook at ${benOutAt.toFixed(1)} s`);
await until(() => screen.state.phase === 'playback', 5000, 'playback');
const res = screen.state.results;
const id = (n) => screen.state.players.find((p) => p.name === n).id;
const ra = res.find((r) => r.id === id('Ana'));
const rb = res.find((r) => r.id === id('Ben'));
ok(res.length === 4, 'four results');
ok(ra.accuracy === 1 && ra.j.length === chart.length && !ra.j.includes('0'), `Ana perfect: ${ra.score} pts, best combo ${ra.best}`);
ok(rb.out && rb.awards.includes('Got the Hook'), 'Ben out with the hook award');
ok(ra.awards.includes('Headliner'), 'Ana is the headliner');
for (const r of res.filter((x) => x.id !== id('Ana') && x.id !== id('Ben'))) console.log(`   bot ${screen.state.players.find((p) => p.id === r.id).name}: ${r.pick.part}/${r.pick.lanes} ${r.score} pts ${Math.round(r.accuracy * 100)}%`);
ok(screen.state.songsPlayed === 1, 'song counted');
ok(screen.state.players.find((p) => p.name === 'Ana').score === ra.score, 'totals updated');
// Late arrival during the playback sits until the next song.
const cat = track(await sdk().joinById(code, { version: 1, role: 'player', name: 'Cat', avatar: 2 }), 'Cat');
await until(() => screen.state.players.some((p) => p.name === 'Cat'), 3000, 'Cat joins');
ok(screen.state.players.find((p) => p.name === 'Cat').sitting, 'latecomer waits in the wings');
ana.room.send('rk:skip');
await until(() => screen.state.phase === 'setlist', 5000, 'back to setlist');
ana.room.send('rk:end');
await until(() => screen.state.phase === 'podium', 5000, 'podium');
ok([...screen.state.players].sort((a, b) => b.score - a.score)[0].name === 'Ana', 'Ana wins');
ana.room.send('rk:again');
await until(() => screen.state.phase === 'lobby', 5000, 'lobby again');
ok(screen.state.players.every((p) => p.score === 0 && !p.sitting), 'fresh show');
for (const t of [screen, ana, ben, cat]) await t.room.leave(true);
console.log('PASS');
process.exit(0);
