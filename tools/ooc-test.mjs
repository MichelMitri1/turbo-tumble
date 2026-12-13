// Out of Context: a whole game headless — a screen, three phones and two bots through all four
// rounds. Needs the game server (npm run dev:server, or SERVER=ws://host:port).  node tools/ooc-test.mjs
import { createRequire } from 'node:module';
const { Client } = createRequire(new URL('../client/package.json', import.meta.url))('@colyseus/sdk');

const SERVER = process.env.SERVER ?? 'ws://localhost:2567';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 240000);
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };

function track(room, label) {
  const t = { room, label, state: null, you: {}, faces: {}, errors: [] };
  room.onMessage('oc:state', (s) => { t.state = s; });
  room.onMessage('oc:you', (y) => { t.you = y; });
  room.onMessage('oc:faces', (f) => Object.assign(t.faces, f));
  room.onMessage('oc:err', (m) => t.errors.push(m.msg));
  room.send('oc:hello');
  return t;
}
const until = async (fn, ms = 60000, what = '') => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await sleep(50); }
  fail(`timed out waiting for ${what}`);
};

const sdk = () => new Client(SERVER);
const screen = track(await sdk().create('out-of-context', { version: 1, role: 'screen' }), 'screen');
await until(() => screen.state, 5000, 'screen state');
const code = screen.state.code;
console.log('room', code);
const phones = [];
for (const name of ['Ana', 'Ben', 'Cal']) phones.push(track(await sdk().joinById(code, { version: 1, role: 'player', name, avatar: 0 }), name));
await until(() => screen.state.players.length === 3, 5000, 'three players');
if (!screen.state.players[0].vip) fail('first player should be VIP');
try { await sdk().joinById(code, { version: 1, role: 'player', name: 'ana' }); fail('duplicate name accepted'); } catch (e) { console.log('dup name refused:', e.message); }
// A selfie reaches the screen; junk is ignored.
phones[0].room.send('oc:face', { data: 'data:image/jpeg;base64,' + 'A'.repeat(400) });
phones[1].room.send('oc:face', { data: 'javascript:alert(1)' });
await until(() => Object.keys(screen.faces).length === 1, 3000, 'face');
const vip = phones[0];
vip.room.send('oc:config', { bots: 2, writeTime: 45, smartBots: process.env.SMART === '1' });
await until(() => screen.state.players.length === 5, 5000, 'bots');
vip.room.send('oc:start');
await until(() => screen.state.phase === 'intro', 5000, 'intro');
console.log('smart bots available:', screen.state.smartAvailable, 'on:', screen.state.config.smartBots);

const idOf = (p) => screen.state.players.find((x) => x.name === p.label).id;
const seen = new Set();
let dropped = false;
while (true) {
  const s = screen.state;
  const tag = `${s.phase}|${s.round}|${s.idx}`;
  if (!seen.has(tag)) {
    seen.add(tag);
    if (s.phase === 'answer') {
      await until(() => phones.every((p) => p.you.question), 5000, 'questions');
      for (const p of phones) p.room.send('oc:answer', { text: `${p.label} honestly: ${p.you.question.text.slice(0, 20)}` });
    }
    if (s.phase === 'twist') {
      await until(() => phones.every((p) => p.you.twist), 5000, 'twists');
      for (const p of phones) {
        const t = p.you.twist;
        if (t.author === idOf(p)) fail(`${p.label} got their own answer to twist`);
        if (s.round === 3 && t.photos?.length !== 4) fail('photo round should offer 4 photos');
        if (s.round === 3) p.room.send('oc:twist', { slot: 'no photo' }); // refused: photo required
        p.room.send('oc:twist', { slot: `${p.label}'s twist`, ...(t.photos ? { photo: t.photos[1] } : {}) });
      }
    }
    if (s.phase === 'show' && s.idx === -1) {
      if (s.posts.length !== 5) fail(`expected 5 posts, got ${s.posts.length}`);
      if (s.posts.some((p) => p.twister || p.question || p.votes)) fail('twister / question leaked before results');
      if (s.round === 3 && s.posts.some((p) => !p.photo)) fail('photo posts need photos');
    }
    if (s.phase === 'show' || s.phase === 'intro' || s.phase === 'scores' || (s.phase === 'results')) {
      if (s.phase === 'scores') {
      for (const ph of ['show', 'results']) {
        const steps = [...seen].filter((t) => t.startsWith(`${ph}|${s.round}|`) && !t.endsWith('|-1')).length;
        if (steps !== 5) fail(`round ${s.round}: expected 5 ${ph} steps, saw ${steps}`);
      }
    }
    if (s.phase === 'scores') console.log(`after round ${s.round}:`, s.players.map((p) => `${p.name} ${p.score}`).join(', '));
      await sleep(30);
      screen.room.send('oc:skip');
    }
    if (s.phase === 'vote') {
      for (const p of phones) {
        await until(() => p.you.ownKey !== undefined || p.you.voted !== undefined, 3000, 'ownKey');
        const own = p.you.ownKey;
        p.room.send('oc:vote', { key: own }); // refused: own twist
        const pick = s.posts.find((x) => x.key !== own);
        p.room.send('oc:vote', { key: pick.key });
      }
    }
    if (s.phase === 'results' && s.idx === -1) {
      const pts = s.posts.map((p) => `${p.votes.length}v/${p.points}${p.trending ? '🔥' : ''}`).join(' ');
      console.log(`round ${s.round} results:`, pts);
      const totalVotes = s.posts.reduce((n, p) => n + p.votes.length, 0);
      if (totalVotes !== 5) fail(`expected 5 votes, got ${totalVotes}`);
      if (s.posts.some((p) => !p.twister || !p.question)) fail('results should reveal twister + question');
      if (!dropped) {
        dropped = true;
        await phones[1].room.leave(true);
        await sleep(200);
        phones[1] = track(await sdk().joinById(code, { version: 1, role: 'player', name: 'Ben' }), 'Ben');
        await until(() => phones[1].state?.players.find((p) => p.name === 'Ben').connected, 3000, 'Ben back');
        console.log('Ben dropped and rejoined his seat');
      }
    }
    if (s.phase === 'final-write') {
      if (!s.final?.caption) fail('final needs a viral post');
      for (const p of phones) p.room.send('oc:answer', { text: `${p.label}'s top comment` });
    }
    if (s.phase === 'final-vote') {
      if (s.final.comments.some((c) => c.id)) fail('comment authors leaked');
      for (const p of phones) {
        await until(() => p.you.ownKey, 3000, 'own comment key');
        const own = p.you.ownKey;
        const others = s.final.comments.map((c) => c.key).filter((k) => k !== own);
        p.room.send('oc:likes', { keys: [own, ...others.slice(0, 2)] }); // refused
        await sleep(60);
        p.room.send('oc:likes', { keys: others.slice(0, 3) });
      }
    }
    if (s.phase === 'final-results') {
      const likes = s.final.comments.reduce((n, c) => n + c.likes.length, 0);
      console.log('final:', s.final.comments.map((c) => `${s.players.find((p) => p.id === c.id).name} ${c.likes.length}♥${c.top ? '👑' : ''}`).join(', '));
      if (likes !== 15) fail(`expected 15 likes, got ${likes}`);
      screen.room.send('oc:skip');
    }
    if (s.phase === 'podium') break;
  }
  await sleep(40);
}
console.log('podium:', [...screen.state.players].sort((a, b) => b.score - a.score).map((p) => `${p.name}${p.bot ? '(bot)' : ''} ${p.score}`).join(', '));
vip.room.send('oc:again');
await until(() => screen.state.phase === 'lobby', 3000, 'lobby again');
if (screen.state.players.some((p) => p.score)) fail('scores not reset');
console.log('errors seen by phones:', phones.flatMap((p) => p.errors));
console.log('PASS');
process.exit(0);
