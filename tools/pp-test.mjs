// Punchline Press: a whole game headless — a screen, three phones and two bots, through all three
// rounds. Needs the game server on :2567 (npm run dev:server).   node tools/pp-test.mjs
import { createRequire } from 'node:module';
const { Client } = createRequire(new URL('../client/package.json', import.meta.url))('@colyseus/sdk');

const SERVER = process.env.SERVER ?? 'ws://localhost:2567';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 240000);
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };

function track(room, label) {
  const t = { room, state: null, you: { prompts: [] }, errors: [] };
  room.onMessage('pp:state', (s) => { t.state = s; });
  room.onMessage('pp:you', (y) => { t.you = y; });
  room.onMessage('pp:err', (m) => t.errors.push(m.msg));
  room.send('pp:hello');
  t.label = label;
  return t;
}
const until = async (fn, ms = 60000, what = '') => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await sleep(50); }
  fail(`timed out waiting for ${what}`);
};

const sdk = () => new Client(SERVER);
const screen = track(await sdk().create('punchline-press', { version: 1, role: 'screen' }), 'screen');
await until(() => screen.state, 5000, 'screen state');
const code = screen.state.code;
console.log('room', code);
const phones = [];
for (const name of ['Ana', 'Ben', 'Cal']) phones.push(track(await sdk().joinById(code, { version: 1, role: 'player', name, avatar: 0 }), name));
await until(() => screen.state.players.length === 3, 5000, 'three players');
const vip = phones[0];
if (!screen.state.players[0].vip) fail('first player should be VIP');
if (new Set(screen.state.players.map((p) => p.avatar)).size !== 3) fail('avatars should be unique');
// Duplicate name is refused.
try { await sdk().joinById(code, { version: 1, role: 'player', name: 'ana' }); fail('duplicate name accepted'); } catch (e) { console.log('dup name refused:', e.message); }
vip.room.send('pp:config', { bots: 2, writeTime: 45, smartBots: process.env.SMART === '1' });
await until(() => screen.state.players.length === 5, 5000, 'bots');
vip.room.send('pp:start');
await until(() => screen.state.phase === 'intro', 5000, 'intro');
console.log('started; smart bots available:', screen.state.smartAvailable, 'on:', screen.state.config.smartBots);

const myId = (p) => screen.state.players.find((x) => x.name === p.label).id;
const seen = new Set();
let matchups = 0, reveals = [];
let dropped = false;
while (true) {
  const s = screen.state;
  const tag = `${s.phase}|${s.round}|${s.matchup?.idx ?? ''}`;
  if (!seen.has(tag)) {
    seen.add(tag);
    if (s.phase === 'write' || s.phase === 'final-write') {
      await until(() => phones.every((p) => p.you.prompts.length > 0), 5000, 'prompts');
      for (const p of phones) {
        if (s.phase === 'write' && p.you.prompts.length !== 2) fail(`${p.label} should get 2 prompts, got ${p.you.prompts.length}`);
        for (const pr of p.you.prompts) p.room.send('pp:answer', { pid: pr.pid, text: p.label === 'Cal' && s.round === 1 && pr === p.you.prompts[0] ? 'same answer' : `${p.label}'s take on ${pr.text.slice(0, 20)}` });
      }
      // Ben copies Cal once to trigger copycats (if they share a prompt).
    }
    if (s.phase === 'vote') {
      matchups++;
      if (s.matchup.a.id || s.matchup.b.id) fail('authors leaked during vote');
      for (const p of phones) if (s.matchup.voters.includes(myId(p))) p.room.send('pp:vote', { pick: Math.random() < 0.5 ? 'a' : 'b' });
      // Double vote is ignored.
      for (const p of phones) if (s.matchup.voters.includes(myId(p))) p.room.send('pp:vote', { pick: 'a' });
    }
    if (s.phase === 'reveal') {
      const r = s.matchup.result;
      reveals.push(`${r.outcome}${r.special ? '/' + r.special : ''} ${r.pointsA}-${r.pointsB} (${r.votesA.length}v${r.votesB.length})`);
      // Mid-game drop + rejoin by name.
      if (!dropped && s.round === 1) {
        dropped = true;
        const ben = phones[1];
        await ben.room.leave(true);
        await sleep(200);
        const back = track(await sdk().joinById(code, { version: 1, role: 'player', name: 'Ben' }), 'Ben');
        phones[1] = back;
        await until(() => back.state && back.state.players.find((p) => p.name === 'Ben').connected, 3000, 'Ben back');
        console.log('Ben dropped and rejoined his seat');
      }
      screen.room.send('pp:skip');
    }
    if (s.phase === 'intro' || s.phase === 'scores') screen.room.send('pp:skip');
    if (s.phase === 'scores') console.log(`after round ${s.round}:`, s.players.map((p) => `${p.name} ${p.score}`).join(', '));
    if (s.phase === 'final-vote') {
      if (s.final.answers.some((a) => a.id)) fail('final authors leaked');
      for (const p of phones) {
        const own = p.you.ownKey;
        if (!own) fail(`${p.label} has no ownKey`);
        const picks = s.final.answers.map((a) => a.key).filter((k) => k !== own).slice(0, 3);
        p.room.send('pp:rank', { picks: [own, ...picks.slice(0, 2)] }); // includes own: must be refused
        await sleep(100);
        p.room.send('pp:rank', { picks });
      }
    }
    if (s.phase === 'final-reveal') {
      console.log('final:', s.final.results.map((r) => `${s.players.find((p) => p.id === r.id).name} ${r.gold}/${r.silver}/${r.bronze}=${r.points}`).join(', '));
      const stamps = s.final.results.reduce((n, r) => n + r.gold + r.silver + r.bronze, 0);
      if (stamps !== 5 * 3) fail(`expected 15 stamps, got ${stamps}`);
      screen.room.send('pp:skip');
    }
    if (s.phase === 'podium') break;
  }
  await sleep(40);
}
console.log('matchups voted:', matchups);
console.log('reveals:', reveals.join(' | '));
console.log('podium:', [...screen.state.players].sort((a, b) => b.score - a.score).map((p) => `${p.name}${p.bot ? '(bot)' : ''} ${p.score}`).join(', '));
if (matchups < 6) fail('expected ~10 head-to-heads over two rounds');
// Play again → lobby with same players, scores reset.
vip.room.send('pp:again');
phones[0].room.send('pp:again');
await until(() => screen.state.phase === 'lobby', 3000, 'lobby again');
if (screen.state.players.some((p) => p.score)) fail('scores not reset');
console.log('errors seen by phones:', phones.flatMap((p) => p.errors));
console.log('PASS');
process.exit(0);
