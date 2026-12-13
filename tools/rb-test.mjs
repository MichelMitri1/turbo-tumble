// Roundabout: a whole game headless — a screen, two phones and two bots, one round plus Rush Hour.
// Needs the game server (npm run dev:server, or SERVER=ws://host:port).  node tools/rb-test.mjs
import { createRequire } from 'node:module';
const { Client } = createRequire(new URL('../client/package.json', import.meta.url))('@colyseus/sdk');

const SERVER = process.env.SERVER ?? 'ws://localhost:2567';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 300000);
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };

function track(room, label) {
  const t = { room, label, state: null, you: {}, errors: [] };
  room.onMessage('rb:state', (s) => { t.state = s; });
  room.onMessage('rb:you', (y) => { t.you = y; });
  room.onMessage('rb:faces', () => {});
  room.onMessage('rb:err', (m) => t.errors.push(m.msg));
  room.send('rb:hello');
  return t;
}
const until = async (fn, ms = 60000, what = '') => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await sleep(40); }
  fail(`timed out waiting for ${what}`);
};

const sdk = () => new Client(SERVER);
const screen = track(await sdk().create('roundabout', { version: 1, role: 'screen' }), 'screen');
await until(() => screen.state, 5000, 'screen state');
const code = screen.state.code;
console.log('room', code);
const phones = [];
for (const name of ['Ana', 'Ben']) phones.push(track(await sdk().joinById(code, { version: 1, role: 'player', name, avatar: 0 }), name));
await until(() => screen.state.players.length === 2, 5000, 'two players');
const vip = phones[0];
vip.room.send('rb:config', { bots: 2, rounds: 1, turnTime: 60, smartBots: process.env.SMART === '1' });
await until(() => screen.state.players.length === 4, 5000, 'bots');
vip.room.send('rb:start');
await until(() => screen.state.phase === 'intro', 5000, 'intro');
const order = [];
let humanTurns = 0, solvedTurns = 0, closeSeen = false, helperSeen = false;
const seen = new Set();
while (screen.state.phase !== 'podium') {
  const s = screen.state;
  const tag = `${s.phase}|${s.round}|${s.turnNo}|${s.rapid?.idx ?? ''}`;
  if (!seen.has(tag)) {
    seen.add(tag);
    if (s.phase === 'intro' || s.phase === 'scores') screen.room.send('rb:skip');
    if (s.phase === 'pick') {
      const pres = s.turn.presenter;
      order.push(s.players.find((p) => p.id === pres).name);
      const ph = phones.find((p) => p.state.players.find((x) => x.name === p.label).id === pres);
      if (ph) {
        humanTurns++;
        await until(() => ph.you.options?.length === 3, 3000, 'options');
        if (new Set(ph.you.options.map((o) => o.cat)).size !== 3) fail('options should be 3 categories');
        const other = phones.find((p) => p !== ph);
        if (other.you.options) fail('options leaked to a guesser');
        ph.room.send('rb:pick', { id: ph.you.options[0].id });
        await until(() => ph.you.kit, 3000, 'kit');
        const kit = ph.you.kit;
        if (screen.state.turn.answer) fail('answer leaked to the screen');
        // Junk sentences are refused.
        ph.room.send('rb:sentence', { tpl: 'zz', words: [] });
        ph.room.send('rb:sentence', { tpl: (kit.cat[0] === 't' ? 't' : kit.cat[0] === 'p' ? 'p' : kit.cat[0] === 'l' ? 'l' : 's') + '3', words: ['not a listed word'] });
        await sleep(300);
        if (screen.state.turn.sentences.length) fail('accepted a word that is not on the list');
        const pre = kit.cat === 'thing' ? 't' : kit.cat === 'person' ? 'p' : kit.cat === 'place' ? 'l' : 's';
        ph.room.send('rb:sentence', { tpl: `${pre}1`, words: [kit.words.adj[0], kit.words.kind[0]] });
        await until(() => screen.state.turn.sentences.length === 1, 3000, 'first sentence');
        console.log(`  ${ph.label} describes "${kit.answer}":`, screen.state.turn.sentences[0].text);
        // The other human: a wrong guess, then a near miss, then (after the presenter uses the guess) the answer.
        other.room.send('rb:guess', { text: 'Definitely Not This' });
        await sleep(800);
        const words = kit.answer.split(' ');
        const near = kit.answer.length > 6 ? kit.answer.slice(0, -2) + 'zz' : `${kit.answer} thing`;
        other.room.send('rb:guess', { text: near });
        await until(() => screen.state.turn.guesses.length >= 2 || screen.state.phase !== 'describe', 4000, 'guesses on the board');
        if (screen.state.phase === 'describe') {
          if (screen.state.turn.guesses.some((g) => g.close)) closeSeen = true;
          if (!screen.state.turn.guesses.some((g) => g.text === 'Definitely Not This')) fail('wrong guess should be on the board');
          // Work a bot's wrong guess into a sentence: that bot becomes a helper if the turn is solved.
          const botIds = new Set(screen.state.players.filter((p) => p.bot).map((p) => p.id));
          await until(() => screen.state.phase !== 'describe' || screen.state.turn.guesses.some((g) => botIds.has(g.id)), 15000, 'a bot guess');
          if (screen.state.phase !== 'describe') { console.log('  (a bot solved it first)'); }
          const bg = screen.state.turn.guesses.find((g) => botIds.has(g.id)) ?? screen.state.turn.guesses[0];
          await sleep(1600);
          ph.room.send('rb:sentence', { tpl: `${pre}7`, words: [bg.text] });
          await until(() => screen.state.phase !== 'describe' || screen.state.turn.sentences.length === 2, 3000, 'guess used in a sentence');
          await sleep(300);
          if (screen.state.phase === 'describe') other.room.send('rb:guess', { text: kit.answer.toLowerCase() });
        }
        void words;
        await until(() => screen.state.phase === 'reveal', 6000, 'reveal after right guess');
        const t = screen.state.turn;
        if (t.answer !== kit.answer) fail('reveal shows the wrong answer');
        if (t.solvedBy) {
          solvedTurns++;
          if (t.helpers?.length) helperSeen = true;
        }
        console.log(`  reveal: solved by ${s.players.find((p) => p.id === t.solvedBy)?.name ?? 'nobody'}; points`, t.points);
      }
    }
    if (s.phase === 'reveal') screen.room.send('rb:skip');
    if (s.phase === 'rapid-reveal') {
      console.log(`  rush hour ${s.rapid.idx + 1}: "${s.rapid.answer}" solved by`, s.rapid.solved.map((id) => s.players.find((p) => p.id === id).name).join(', ') || 'nobody');
      screen.room.send('rb:skip');
    }
    if (s.phase === 'rapid' && s.rapid.idx === 0) {
      // Human phones guess after a couple of clues (they can't see the answer: cheat with a wrong one only).
      await until(() => screen.state.rapid?.sentences.length >= 2 || screen.state.phase !== 'rapid', 20000, 'rapid clues');
      for (const p of phones) p.room.send('rb:guess', { text: 'Hmm something' });
    }
  }
  await sleep(40);
}
console.log('presenting order:', order.join(', '));
if (order.length !== 4) fail(`expected 4 turns, saw ${order.length}`);
if (humanTurns !== 2) fail('both humans should present once');
if (solvedTurns < 1) fail('no human turn got solved');
if (!closeSeen) console.log('note: no close guess flagged');
if (!helperSeen) fail('using a guess in a sentence should make its guesser a helper');
console.log('podium:', [...screen.state.players].sort((a, b) => b.score - a.score).map((p) => `${p.name}${p.bot ? '(bot)' : ''} ${p.score}`).join(', '));
vip.room.send('rb:again');
await until(() => screen.state.phase === 'lobby', 3000, 'lobby again');
if (screen.state.players.some((p) => p.score)) fail('scores not reset');
console.log('errors seen by phones:', phones.flatMap((p) => p.errors));
console.log('PASS');
process.exit(0);
