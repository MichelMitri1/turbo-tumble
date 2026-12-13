// Spinnacle: whole games headless. A screen, two phones (Ana plays well, Ben plays badly) and two
// bots, through asking the Gyro, every question kind, slices, placing, spins, crowd polls, the Power
// Slice and its challenges, the Winner Wheel, the Answer Wheel, the podium and back to the lobby.
// Needs the game server (npm run dev:server, or SERVER=ws://host:port).  npx tsx tools/sp-test.mjs
// SP_GAMES=n plays n games (default 2); every power seen and every question kind are reported.
import { createRequire } from 'node:module';
import { QUESTIONS } from '../client/src/spin/content.ts';
import { SP_WEDGES, wedgeAt } from '../client/src/spin/protocol.ts';
const { Client } = createRequire(new URL('../client/package.json', import.meta.url))('@colyseus/sdk');

const SERVER = process.env.SERVER ?? 'ws://localhost:2567';
const GAMES = Number(process.env.SP_GAMES ?? 2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 1_800_000);
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log('ok -', m); };

function track(room, label) {
  const t = { room, label, state: null, you: null, errors: [] };
  room.onMessage('sp:state', (s) => { t.state = s; });
  room.onMessage('sp:you', (y) => { t.you = y; });
  room.onMessage('sp:pong', () => {});
  room.onMessage('sp:err', (m) => t.errors.push(m.msg));
  room.send('sp:hello');
  return t;
}
const until = async (fn, ms = 60000, what = '') => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await sleep(25); }
  fail(`timed out waiting for ${what} (phase ${screen?.state?.phase})`);
};
const sdk = () => new Client(SERVER);
const screen = track(await sdk().create('spinnacle', { version: 1, role: 'screen' }), 'screen');
await until(() => screen.state, 5000, 'screen state');
const code = screen.state.code;
console.log('room', code);
let threw = '';
try { await sdk().joinById(code, { version: 0, role: 'player', name: 'Old' }); } catch (e) { threw = String(e.message ?? e); }
ok(/refresh/i.test(threw), 'old client version is refused');
const ana = track(await sdk().joinById(code, { version: 1, role: 'player', name: 'Ana', avatar: 0 }), 'Ana');
const ben = track(await sdk().joinById(code, { version: 1, role: 'player', name: 'Ben', avatar: 3 }), 'Ben');
const phones = [ana, ben];
await until(() => screen.state.players.length === 2, 5000, 'two players');
ok(screen.state.players.find((p) => p.name === 'Ana').vip, 'first phone is VIP');
ben.room.send('sp:config', { bots: 3 });
await sleep(300);
ok(screen.state.config.bots === 0, 'non-VIP cannot add bots');
ana.room.send('sp:config', { bots: 2 });
await until(() => screen.state.players.length === 4, 5000, 'bots');

const me = (t) => t.state.players.find((p) => p.name === t.label);
const byId = (id) => screen.state.players.find((p) => p.id === id);
const qOf = (prompt) => QUESTIONS.find((q) => prompt.startsWith(q.prompt));
const seen = { types: new Set(), powers: new Set(), wedges: new Set(), polls: 0, skulls: 0, winnerTries: 0 };

/** Ana answers right; Ben mostly wrong. Done the way a phone would: one message at a time. */
async function answer(t, good) {
  const q = t.state.question;
  const src = qOf(q.prompt);
  if (!src) fail(`unknown question ${q.prompt}`);
  const send = (m) => t.room.send('sp:answer', m);
  switch (q.type) {
    case 'pick': {
      const right = q.options.map((o, i) => (src.right.includes(o) ? i : -1)).filter((i) => i >= 0);
      const mine = good ? right : q.options.map((_, i) => i).filter((i) => !right.includes(i)).slice(0, 3);
      for (const i of mine) { send({ toggle: i }); await sleep(40); }
      send({ submit: true });
      break;
    }
    case 'number': send({ guess: good ? src.value : src.value * 3 + 7 }); break;
    case 'match': {
      for (let l = 0; l < 6; l++) {
        if (!good && l === 0) { send({ left: 0, right: (q.right.indexOf(src.pairs[0][1]) + 1) % 6 }); await sleep(200); ok(t.you.frozen > Date.now() - 200, 'a wrong link freezes the phone'); await sleep(3100); }
        if (!good && l >= 2) break;
        send({ left: l, right: q.right.indexOf(src.pairs[l][1]) });
        await sleep(60);
      }
      break;
    }
    case 'thisthat': {
      for (let k = 0; k < 12 && t.you?.item; k++) {
        const item = src.items.find((x) => x[0] === t.you.item);
        const before = t.you.itemNo;
        send({ bin: good ? item[1] : 1 - item[1] });
        await until(() => t.you.itemNo !== before, 5000, 'next item');
        if (!good) { await sleep(3100); if (k > 2) break; }
      }
      break;
    }
    case 'list':
    case 'taste': {
      const n = good ? src.answers.length : 1;
      for (const sp of src.answers.slice(0, n)) { send({ guess: sp[sp.length - 1].toUpperCase() + '!' }); await sleep(50); }
      send({ guess: 'Definitely not an answer' });
      await sleep(100);
      t.room.send('sp:ready');
      break;
    }
    case 'think': {
      send({ guess: 'Toaster' });
      await sleep(80);
      ok(t.you.wrong?.includes('Toaster'), 'a wrong Mind Reader guess is kept');
      if (good) send({ guess: src.answer[0].toLowerCase() });
      break;
    }
  }
}

let leaks = 0;
screen.room.onMessage('sp:state', (s) => {
  if (s.phase === 'question' && s.question?.answer) leaks++;
  if (s.phase === 'power' && s.power?.kind === 'hide' && (s.power.hidden !== undefined || Object.values(s.power.votes ?? {}).some((v) => v !== -1))) leaks++;
});

async function game(n) {
  ana.room.send('sp:start');
  await until(() => screen.state.phase === 'ask', 5000, 'ask');
  ok(screen.state.players.every((p) => p.score === 0), `game ${n}: scores reset`);
  ana.room.send('sp:ask', { q: 'Will I win the lottery' });
  ben.room.send('sp:ask', { q: 'Who stole my sandwich?' });
  await until(() => screen.state.phase === 'intro', 8000, 'intro');
  ok(ana.you.asked === 'Will I win the lottery?', 'my question to the Gyro is kept, with a question mark');
  ok(Object.values(screen.state.asked).every(Boolean), 'everyone has a question for the Gyro');
  let lastRound = 0;
  let sawSlices = false;
  let sawPot = false;
  for (;;) {
    await until(() => !['intro', 'roundIntro', 'qIntro', 'reveal', 'tally', 'payout', 'powerResult', 'winnerResult'].includes(screen.state.phase) || screen.state.phase === 'podium', 30000, 'skip');
    const s = screen.state;
    if (s.round !== lastRound) { lastRound = s.round; console.log(`   round ${s.round}${s.final ? ' (final)' : ''} · scores ${s.players.map((p) => `${p.name} ${p.score}`).join(', ')}`); }
    switch (s.phase) {
      case 'question': {
        seen.types.add(s.question.type);
        ok(!s.question.answer, `${s.question.type}: no answer on the broadcast while playing`);
        await Promise.all([answer(ana, true), answer(ben, false)]);
        await until(() => screen.state.phase !== 'question', 60000, 'question end');
        const r = screen.state;
        ok(r.phase === 'reveal' && r.question.answer, `${s.question.type}: reveal shows the answer`);
        const a = r.players.find((p) => p.name === 'Ana'), b = r.players.find((p) => p.name === 'Ben');
        if (!(a.qpts > b.qpts)) fail(`${s.question.type}: Ana (right) should beat Ben (wrong): ${a.qpts} vs ${b.qpts}`);
        console.log(`ok - ${s.question.type}: Ana ${a.qpts} pts, Ben ${b.qpts}; hands ${r.players.map((p) => `${p.name}:${p.hand}`).join(' ')}`);
        if (r.final && r.question.no === 3) ok(r.players.filter((p) => p.power).length === 1, 'final round: one Power Slice');
        screen.room.send('sp:skip');
        break;
      }
      case 'place': {
        const a = me(ana);
        if (a.hand > 0) sawSlices = true;
        ok(s.wheel.length === SP_WEDGES && s.wheel.every((w) => Object.keys(w.slices).length === 0), 'a fresh, empty wheel to place on');
        if (a.power) {
          const free = s.wheel.findIndex((w) => w.kind === 'open');
          ana.room.send('sp:place', { power: free });
          await until(() => screen.state.wheel[free].kind === 'power', 3000, 'power placed');
        }
        const x2 = s.wheel.findIndex((w) => w.kind === 'x2');
        const hand = a.hand;
        for (let i = 0; i < hand; i++) { ana.room.send('sp:place', { wedge: x2, delta: 1 }); await sleep(30); }
        await until(() => me(ana).hand === 0, 3000, 'placed');
        ok(screen.state.wheel[x2].slices[a.id] === hand, `Ana stacks ${hand} slices on a ×2 wedge`);
        ana.room.send('sp:place', { wedge: s.wheel.findIndex((w) => w.kind === 'crowd'), delta: 1 });
        await sleep(150);
        ok(me(ana).hand === 0, 'slices cannot go on a special wedge');
        ana.room.send('sp:place', { wedge: x2, delta: -1 });
        await until(() => me(ana).hand === 1, 3000, 'take one back');
        ana.room.send('sp:place', { wedge: x2, delta: 1 });
        ana.room.send('sp:ready');
        ben.room.send('sp:ready');
        await until(() => screen.state.phase !== 'place', 40000, 'placing over');
        ok(screen.state.players.every((p) => p.hand === 0), 'every slice ends up on the wheel');
        break;
      }
      case 'spinWait': {
        const t = phones.find((p) => me(p).id === s.spinner);
        const pot = s.pot;
        if (t) t.room.send('sp:spin', { power: Math.random() });
        await until(() => screen.state.phase === 'spinning', 20000, 'spinning');
        const sp = screen.state.spin;
        ok(wedgeAt(sp.to) === sp.wedge, 'the wheel stops on the wedge the server picked');
        if (screen.state.pot > pot) sawPot = true;
        seen.wedges.add(s.wheel[sp.wedge].kind);
        const before = Object.fromEntries(screen.state.players.map((p) => [p.id, p.score]));
        await until(() => screen.state.phase === 'payout', 12000, 'payout');
        const r = screen.state;
        for (const p of r.players) if (p.score - before[p.id] !== (r.event.gains[p.id] ?? 0)) fail(`payout gains don't add up for ${p.name}: ${JSON.stringify(r.event)}`);
        const w = s.wheel[sp.wedge];
        if (w.kind === 'skull') seen.skulls++;
        if ((w.kind === 'open' || w.kind === 'x2') && Object.keys(w.slices).length) {
          ok(Object.keys(w.slices).every((id) => (r.event.gains[id] ?? 0) > 0), `${w.kind}: everyone on the wedge is paid (${r.event.text})`);
        }
        screen.room.send('sp:skip');
        break;
      }
      case 'poll': {
        seen.polls++;
        for (const t of phones) if (me(t).id !== s.spinner) t.room.send('sp:vote', { option: 0 });
        await until(() => screen.state.poll?.result !== undefined || screen.state.phase !== 'poll', 15000, 'poll result');
        console.log(`ok - crowd poll: ${screen.state.event?.text}`);
        await until(() => screen.state.phase !== 'poll', 8000, 'poll over');
        break;
      }
      case 'powerPick': {
        const t = phones.find((p) => me(p).id === s.power.owner);
        if (t) t.room.send('sp:power', { pick: s.power.offers[0] });
        await until(() => screen.state.phase === 'power', 15000, 'power');
        const P = screen.state.power;
        seen.powers.add(P.kind);
        const others = screen.state.players.filter((p) => p.id !== P.owner);
        if (t) {
          if (P.kind === 'swap') t.room.send('sp:power', { a: others[0].id, b: P.owner });
          if (P.kind === 'hide') t.room.send('sp:power', { wedge: 5 });
          if (P.kind === 'steal') { const w = screen.state.wheel.findIndex((w) => Object.keys(w.slices).some((id) => id !== P.owner)); t.room.send('sp:power', { wedge: w }); }
          if (P.kind === 'duplicate') t.room.send('sp:power', { wedge: screen.state.wheel.findIndex((w) => Object.keys(w.slices).length) });
          if (P.kind === 'rainbow') for (let i = 0; i < 12 && screen.state.phase === 'power'; i++) { t.room.send('sp:spin', { power: 1 }); await sleep(1750); }
        }
        for (const v of phones.filter((p) => me(p).id !== P.owner)) {
          if (P.kind === 'kingmaker') v.room.send('sp:vote', { player: others.find((o) => o.id !== me(v).id).id });
          if (P.kind === 'hide') v.room.send('sp:vote', { wedge: 5 });
        }
        const before = Object.fromEntries(screen.state.players.map((p) => [p.id, p.score]));
        await until(() => screen.state.phase === 'powerResult', 25000, 'power result');
        const r = screen.state;
        if (P.kind !== 'rainbow') for (const p of r.players) if (p.score - before[p.id] !== (r.event.gains[p.id] ?? 0)) fail(`power gains don't add up for ${p.name}`);
        console.log(`ok - power ${P.kind}: ${r.power.result}`);
        ok(r.wheel.filter((w) => w.kind === 'skull').length >= 2, 'skulls appear once a Power Slice has fired');
        screen.room.send('sp:skip');
        break;
      }
      case 'winnerWait': {
        seen.winnerTries++;
        const W = s.winner;
        const p = byId(W.player);
        ok(p.score >= 20000, `${p.name} reached 20,000 (${p.score})`);
        ok(W.slots.filter((x) => x === 'win').length === 2 * p.tries, `Winner Wheel: ${2 * p.tries} of 8 slots win on try ${p.tries}`);
        const t = phones.find((x) => me(x).id === W.player);
        if (t) t.room.send('sp:spin', { power: 0.7 });
        await until(() => screen.state.phase === 'winnerResult', 20000, 'winner result');
        const r = screen.state.winner;
        ok(r.won === (r.slots[r.spin.wedge] === 'win'), `Winner Wheel lands on ${r.slots[r.spin.wedge]}`);
        screen.room.send('sp:skip');
        break;
      }
      case 'oracle': {
        const O = s.oracle;
        ok(O.player === s.champion, 'the champion gets their question answered');
        const t = phones.find((x) => me(x).id === O.player);
        if (t) t.room.send('sp:spin', { power: 0.5 });
        await until(() => screen.state.oracle?.answer, 25000, 'oracle answer');
        console.log(`ok - the Gyro answers “${screen.state.oracle.question}”: ${screen.state.oracle.answer}`);
        await until(() => screen.state.phase === 'podium', 15000, 'podium');
        break;
      }
      case 'podium': {
        const champ = byId(s.champion);
        ok(!!champ, `game ${n}: ${champ.name} wins with ${champ.score} (round ${s.round})`);
        ok(s.questions.length === s.players.length - 1 && s.questions.every((q) => q.reply), 'everyone else gets a brush-off');
        ok(sawSlices && sawPot, 'slices were earned and the pot grew');
        return;
      }
      case 'ask': case 'spinning': case 'winnerSpin': case 'power':
        await sleep(100);
        break;
      default:
        screen.room.send('sp:skip');
        await sleep(100);
    }
  }
}

for (let g = 1; g <= GAMES; g++) {
  await game(g);
  ana.room.send('sp:again');
  await until(() => screen.state.phase === 'lobby', 5000, 'lobby again');
  ok(screen.state.players.length === 4, 'back to the lobby with everyone');
}
ok(leaks === 0, 'no answers or hiding spots leaked on the broadcast');
console.log(`question kinds: ${[...seen.types].join(', ')} · powers: ${[...seen.powers].join(', ') || 'none'} · wedges hit: ${[...seen.wedges].join(', ')} · polls ${seen.polls} · skulls ${seen.skulls} · winner tries ${seen.winnerTries}`);
console.log('PASS');
process.exit(0);
