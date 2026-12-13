// Dead Wrong: whole shows headless — a screen, two phones (Ana plays well, Ben answers wrong on
// purpose to visit the Back Room) and two bots, through questions, Back Room games, ghosts haunting,
// the final escape and back to the lobby. Plays shows until every Back Room game has been seen.
// Needs the game server (npm run dev:server, or SERVER=ws://host:port).  npx tsx tools/dw-test.mjs
import { createRequire } from 'node:module';
import { TRACK, sliceAt, wheelAngle } from '../client/src/dead/protocol.ts';
const { Client } = createRequire(new URL('../client/package.json', import.meta.url))('@colyseus/sdk');

const SERVER = process.env.SERVER ?? 'ws://localhost:2567';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 1_500_000);
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log('ok -', m); };

function track(room, label) {
  const t = { room, label, state: null, prev: null, errors: [], offset: 0 };
  room.onMessage('dw:state', (s) => { t.prev = t.state; t.state = s; t.offset = s.now - Date.now(); });
  room.onMessage('dw:pong', () => {});
  room.onMessage('dw:err', (m) => t.errors.push(m.msg));
  room.send('dw:hello');
  return t;
}
const until = async (fn, ms = 60000, what = '') => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await sleep(30); }
  fail(`timed out waiting for ${what}`);
};
const sdk = () => new Client(SERVER);
const screen = track(await sdk().create('deadwrong', { version: 1, role: 'screen' }), 'screen');
await until(() => screen.state, 5000, 'screen state');
const code = screen.state.code;
console.log('room', code);
let threw = '';
try { await sdk().joinById(code, { version: 0, role: 'player', name: 'Old' }); } catch (e) { threw = String(e.message ?? e); }
ok(/refresh/.test(threw), 'old client version is refused');
const ana = track(await sdk().joinById(code, { version: 1, role: 'player', name: 'Ana', avatar: 0 }), 'Ana');
const ben = track(await sdk().joinById(code, { version: 1, role: 'player', name: 'Ben', avatar: 3 }), 'Ben');
await until(() => screen.state.players.length === 2, 5000, 'two players');
ok(screen.state.players.find((p) => p.name === 'Ana').vip, 'first phone is VIP');
ben.room.send('dw:config', { bots: 3 });
await sleep(300);
ok(screen.state.config.bots === 0, 'non-VIP cannot add bots');
ana.room.send('dw:config', { bots: 2, length: 'long' });
await until(() => screen.state.players.length === 4, 5000, 'bots');
ok(screen.state.config.length === 'long', 'long show set');

const me = (t) => t.state.players.find((p) => p.name === t.label);
const now = (t) => Date.now() + t.offset;
const solve = (q) => { const [a, op, b] = q.split(' '); return op === '+' ? +a + +b : op === '−' ? a - b : a * b; };

const kinds = new Set();
let shows = 0, haunts = 0, hauntSeen = false, deaths = 0, swaps = 0, cashChecked = false, secretsChecked = false;

async function playShow() {
  shows++;
  ana.room.send('dw:start');
  await until(() => screen.state.phase === 'intro', 5000, 'intro');
  ok(screen.state.players.every((p) => p.alive && p.cash === 0), `show ${shows}: everyone starts alive and broke`);
  const seen = new Set();
  while (screen.state.phase !== 'podium') {
    const s = screen.state;
    const tag = `${s.phase}|${s.qNum}|${s.final?.round ?? ''}`;
    const fresh = !seen.has(tag);
    seen.add(tag);
    if (['intro', 'reveal', 'floorIntro', 'floorResult', 'finalIntro', 'finalReveal'].includes(s.phase)) {
      if (fresh && s.phase === 'reveal' && !cashChecked && s.qNum === 1) {
        const q = s.q;
        for (const p of s.players) {
          const right = q.picks[p.id] === q.correct;
          if (right !== (p.cash === 1000)) fail(`cash after Q1 wrong for ${p.name}`);
        }
        cashChecked = true;
        ok(true, 'reveal pays $1000 for right answers only');
        const losers = s.players.filter((p) => q.picks[p.id] !== q.correct).map((p) => p.id);
        await until(() => screen.state.phase !== 'reveal', 15000, 'leave reveal');
        if (losers.length) ok(JSON.stringify(screen.state.floor?.victims) === JSON.stringify(losers), 'every wrong answer goes to the Back Room');
        continue;
      }
      if (fresh && s.phase === 'floorResult') {
        const d = s.floor.dead ?? [];
        deaths += d.length;
        for (const id of d) if (s.players.find((p) => p.id === id).alive) fail('a dead player is still alive');
        console.log(`  Q${s.qNum} ${s.floor.k}: victims ${s.floor.victims.length}, dead ${d.length}`);
      }
      if (fresh && s.phase === 'finalReveal') swaps += s.final.swaps?.length ?? 0;
      // Ghost phones haunt someone while they wait.
      for (const t of [ana, ben]) {
        const m = me(t);
        const target = s.players.find((p) => p.alive && p.id !== m.id);
        if (fresh && !m.alive && target && !s.phase.startsWith('final') && m.haunting !== target.id) { t.room.send('dw:haunt', { target: target.id }); haunts++; }
      }
      if (fresh && s.phase !== 'floorResult' && s.phase !== 'reveal') { await sleep(300); ana.room.send('dw:skip'); }
      await sleep(150);
      continue;
    }
    if (s.phase === 'question' && fresh) {
      if (s.players.some((p) => p.hauntedBy.length)) hauntSeen = true;
      ok(s.q && s.q.correct === undefined && s.q.picks === undefined, `Q${s.qNum}: the answer is hidden while asking`);
      // Ana answers A, Ben answers whatever Ana didn't. One of them is usually wrong.
      ana.room.send('dw:answer', { i: 0 });
      ben.room.send('dw:answer', { i: 1 });
    }
    if (s.phase === 'floor') {
      const f = s.floor;
      kinds.add(f.k);
      if (fresh && !secretsChecked && (f.k === 'maths' || f.k === 'cards' || f.k === 'cups')) {
        if (f.k === 'maths') ok(Object.values(f.problems).every((ps) => ps.every((p) => p.a === -1)), 'maths answers are not sent to phones');
        if (f.k === 'cards') ok(f.cards.slice(f.shown).every((c) => c === 0), 'upcoming cards are not sent to phones');
        if (f.k === 'cups') ok(true, 'cups (poison checked below)');
        secretsChecked = true;
      }
      if (f.k === 'cups' && Object.values(f.poison).some((c) => c !== -1)) fail('poisoned cups leaked to phones');
      for (const t of [ana, ben]) {
        const m = me(t);
        const v = f.victims.includes(m.id);
        if (f.k === 'wheel' && v && f.stops[m.id] === undefined && Math.random() < 0.05) t.room.send('dw:floor', { k: 'wheel' });
        if (f.k === 'maths' && v) {
          const at = f.at[m.id] ?? 0;
          const p = f.problems[m.id][at];
          if (p && t.lastMath !== `${s.qNum}|${at}`) { t.lastMath = `${s.qNum}|${at}`; t.room.send('dw:floor', { k: 'maths', n: at, i: p.opts.indexOf(solve(p.q)) }); }
        }
        if (f.k === 'lights' && v && now(t) > f.showAt + f.seq.length * f.step + 300 && (f.inputs[m.id]?.length ?? 0) < f.seq.length && !f.failed.includes(m.id)) {
          const k = f.inputs[m.id]?.length ?? 0;
          if (t.lastLight !== `${s.qNum}|${k}`) { t.lastLight = `${s.qNum}|${k}`; t.room.send('dw:floor', { k: 'lights', c: f.seq[k] }); }
        }
        if (f.k === 'jury' && f.voters.includes(m.id) && !f.votes[m.id]) t.room.send('dw:floor', { k: 'jury', who: f.victims[0] });
        if (f.k === 'cups') {
          if (now(t) < f.switchAt && f.poisoners.includes(m.id) && f.poison[m.id] === undefined) t.room.send('dw:floor', { k: 'cups', cup: 0 });
          if (now(t) >= f.switchAt && v && f.picks[m.id] === undefined) t.room.send('dw:floor', { k: 'cups', cup: f.cups - 1 });
        }
        if (f.k === 'cards' && v) {
          const r = Math.floor((now(t) - f.roundAt) / f.roundMs);
          if (r >= 0 && r <= 2 && f.guesses[m.id][r] === null && t.lastCard !== `${s.qNum}|${r}`) { t.lastCard = `${s.qNum}|${r}`; t.room.send('dw:floor', { k: 'cards', g: f.cards[r] <= 7 ? 'hi' : 'lo' }); }
        }
      }
    }
    if (s.phase === 'finalQ' && fresh) {
      if (s.final.round === 1) {
        const alive = s.players.filter((p) => p.alive);
        ok(alive.every((p) => p.pos >= 3) && s.players.filter((p) => !p.alive).every((p) => p.pos === 0), 'final: the living get a head start, ghosts start at 0');
      }
      ok(s.final.truth === undefined, `final round ${s.final.round}: truth hidden`);
      const hid = Object.entries(s.final.hidden);
      if (hid.length) {
        const best = Math.max(...s.players.filter((p) => p.alive).map((p) => p.pos));
        if (s.players.find((p) => p.id === hid[0][0])?.pos !== best) fail('the hidden option went to someone not in front');
      }
      for (const t of [ana, ben]) t.room.send('dw:final', { picks: [0, 1, 2].filter(() => Math.random() < 0.6) });
    }
    await sleep(60);
  }
  const s = screen.state;
  const w = s.players.find((p) => p.id === s.winner);
  ok(!!w, `show ${shows}: winner is ${w?.name} (${w?.alive ? 'alive' : 'ghost'}, space ${w?.pos}, $${w?.cash})`);
  if (w.pos >= TRACK) ok(w.alive, 'whoever walks out the door is alive');
  ok(s.players.filter((p) => !p.alive).every((p) => p.pos <= TRACK - 1), 'ghosts never pass the door');
  ana.room.send('dw:again');
  await until(() => screen.state.phase === 'lobby', 5000, 'back to lobby');
  ok(screen.state.players.length === 4 && screen.state.players.every((p) => p.alive && p.cash === 0), 'play again resets everyone');
}

// Wheel maths matches the screen drawing.
ok(sliceAt(0, 12) === 0 && sliceAt(0.01, 12) === 11 && sliceAt(1 / 12 - 0.001, 12) === 11 && sliceAt(wheelAngle(0, 0.5, 1000), 12) === 6, 'wheel slice under the pointer');

while (shows < 4 && (kinds.size < 6 || shows < 1)) await playShow();
console.log('Back Room games seen:', [...kinds].join(', '));
ok(kinds.size >= 5, `${kinds.size} of 6 Back Room games played`);
ok(deaths > 0, `${deaths} deaths`);
ok(haunts > 0 && hauntSeen, `ghosts haunted (${haunts} haunts sent, seen during a question)`);
console.log(`swaps in the final: ${swaps}`);
ok([...screen.errors, ...ana.errors, ...ben.errors].length === 0, 'no error messages');
console.log('PASS');
process.exit(0);
