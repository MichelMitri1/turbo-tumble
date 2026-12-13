// Tough Crowd: a whole show headless — a screen, two phones (Ana, Ben) and two bots, through the
// word pot, writing jokes from the private offers, Round 1 bouts (Ana performs herself, Ben hands his
// to the Admiral), Top That, the finale with everyone voting, the podium and back to the lobby.
// Needs the game server (npm run dev:server, or SERVER=ws://host:port).  npx tsx tools/tc-test.mjs
import { createRequire } from 'node:module';
import { fillSetup } from '../client/src/crowd/content.ts';
const { Client } = createRequire(new URL('../client/package.json', import.meta.url))('@colyseus/sdk');

const SERVER = process.env.SERVER ?? 'ws://localhost:2567';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 900_000);
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log('ok -', m); };

function track(room, label) {
  const t = { room, label, state: null, you: null, errors: [], states: 0 };
  room.onMessage('tc:state', (s) => { t.state = s; t.states++; });
  room.onMessage('tc:you', (y) => { t.you = y; });
  room.onMessage('tc:pong', () => {});
  room.onMessage('tc:err', (m) => t.errors.push(m.msg));
  room.send('tc:hello');
  return t;
}
const until = async (fn, ms = 60000, what = '') => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await sleep(30); }
  fail(`timed out waiting for ${what} (phase ${screen?.state?.phase})`);
};
const sdk = () => new Client(SERVER);
const screen = track(await sdk().create('toughcrowd', { version: 1, role: 'screen' }), 'screen');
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
ben.room.send('tc:config', { bots: 3 });
await sleep(300);
ok(screen.state.config.bots === 0, 'non-VIP cannot add bots');
ana.room.send('tc:start');
await sleep(300);
ok(screen.state.phase === 'lobby' && ana.errors.length === 1, 'cannot start with 2 comics'); ana.errors.length = 0;
ana.room.send('tc:config', { bots: 2 });
await until(() => screen.state.players.length === 4, 5000, 'bots');

const me = (t) => t.state.players.find((p) => p.name === t.label);
const byId = (id) => screen.state.players.find((p) => p.id === id);
const secret = new Set(); // every punchline written; none may show on the broadcast before its beat

async function show(n) {
  ana.room.send('tc:start');
  await until(() => screen.state.phase === 'intro', 5000, 'intro');
  ok(screen.state.players.every((p) => p.score === 0), `show ${n}: scores reset`);
  screen.room.send('tc:skip');
  await until(() => screen.state.phase === 'words', 5000, 'words');
  ok(!!screen.state.category, `category: ${screen.state.category}`);

  // ---- words
  const base = n === 1 ? ['pickle jar', 'grandma', 'tuba', 'lighthouse', 'sock puppet', 'parking ticket'] : ['canoe', 'meatloaf', 'disco ball', 'tax return'];
  ana.room.send('tc:word', { w: base[0] });
  ana.room.send('tc:word', { w: base[1] });
  ana.room.send('tc:word', { w: base[0].toUpperCase() });
  ben.room.send('tc:word', { w: base[2] });
  ben.room.send('tc:word', { w: base[3] });
  ben.room.send('tc:word', { w: 'oops' });
  await until(() => ben.you?.myWords.length === 3, 3000, 'ben words');
  ben.room.send('tc:word', { remove: 'oops' });
  await until(() => ben.you.myWords.length === 2 && !screen.state.words.includes('oops'), 3000, 'remove');
  ok(screen.state.words.filter((w) => w.toLowerCase() === base[0]).length === 1, 'duplicate words are refused');
  for (let i = 0; i < 6; i++) ana.room.send('tc:word', { w: `extra${i}` });
  await sleep(400);
  ok(ana.you.myWords.length === 5, 'five words max each');
  ana.room.send('tc:done');
  ben.room.send('tc:done');
  await until(() => screen.state.phase === 'write', 15000, 'write');
  const pot = screen.state.words;
  ok(pot.length >= 7, `pot has ${pot.length} words (bots added theirs)`);

  // ---- write
  await until(() => ana.you.offers.length === screen.state.jokesEach && ben.you.offers.length === screen.state.jokesEach, 5000, 'offers');
  ok(ana.you.offers.every((o) => o.tpls.length >= 2), 'each joke offers a choice of setups');
  ana.room.send('tc:write', { slot: 0, tpl: 0, word: 'not in the pot', punch: 'nope' });
  await sleep(300);
  ok(ana.you.jokes.length === 0, 'a word must come from the pot');
  for (const t of phones) {
    for (const o of [...t.you.offers]) {
      const w = pot[(o.slot * 3 + t.label.length) % pot.length];
      const punch = `${t.label} punch ${n}.${o.slot} zq${Math.random().toString(36).slice(2, 7)}`;
      secret.add(punch);
      t.room.send('tc:write', { slot: o.slot, tpl: 1, word: w, punch });
      await until(() => t.you.jokes.some((j) => j.punch === punch), 3000, 'joke saved');
      const j = t.you.jokes.find((x) => x.punch === punch);
      ok(j.setup === fillSetup(o.tpls[1], w), `${t.label} wrote: ${j.setup} / ${punch}`);
    }
  }
  await until(() => screen.state.phase === 'roundIntro', 200_000, 'bots finish writing');
  ok(screen.state.players.every((p) => p.wrote === screen.state.jokesEach), 'everyone wrote every joke');
  ok(!JSON.stringify(screen.state).match(/zq[a-z0-9]{5}/), 'punchlines never on the broadcast before they are performed');

  let ben1Read = false, anaSelf = false, ovations = 0;
  for (const round of [1, 2, 3]) {
    if (round > 1) await until(() => screen.state.phase === 'roundIntro' && screen.state.round === round, 200_000, `round ${round}`);
    screen.room.send('tc:skip');
    if (round !== 2) {
      await until(() => screen.state.phase === 'pick', 8000, `pick r${round}`);
      for (const t of phones) {
        await until(() => t.you.pickable !== undefined, 3000, 'pickable');
        if (!t.you.pickable.length) continue;
        if (round === 3) ok(t.you.pickable.length === t.you.jokes.length, `${t.label}: finale can pick any own joke (${t.you.pickable.length})`);
        t.room.send('tc:pick', { joke: t.you.pickable.at(-1) });
      }
    }
    // Bouts
    for (;;) {
      await until(() => ['act', 'scores', 'podium'].includes(screen.state.phase), 60_000, `act r${round}`);
      const s = screen.state;
      if (s.phase !== 'act') break;
      const sh = s.show;
      if (round === 2) ok(sh.shared && sh.entries.length === 2 && sh.beats.length === 3, `r2 bout ${sh.boutNo}: shared setup, two punchlines`);
      if (round === 3) ok(sh.entries.length === 4, 'finale: everyone performs');
      const performers = new Set(sh.entries.map((e) => e.performer));
      // Drive beats
      while (screen.state.phase === 'act') {
        const st = screen.state;
        const b = st.show.beats[st.show.beat];
        const future = st.show.beats.slice(st.show.beat + 1);
        if (future.some((x) => x.text)) fail('future beat text leaked');
        const t = phones.find((x) => me(x).id === b.performer);
        if (t && !b.host) {
          if (t === ben && !ben1Read) {
            ben.room.send('tc:read');
            await until(() => screen.state.show?.beats[screen.state.show.beat]?.host, 3000, 'read converts to host');
            ben1Read = true;
            ok(true, 'Ben hands his bit to the Admiral');
            continue;
          }
          anaSelf ||= t === ana;
          const at = `${st.show.boutNo}|${st.show.beat}`;
          t.room.send('tc:next');
          await until(() => screen.state.phase !== 'act' || `${screen.state.show.boutNo}|${screen.state.show.beat}` !== at, 8000, 'next beat');
        } else {
          const at = `${st.show.boutNo}|${st.show.beat}|${st.round}`;
          await until(() => screen.state.phase !== 'act' || `${screen.state.show.boutNo}|${screen.state.show.beat}|${screen.state.round}` !== at, 30_000, 'host beat');
        }
      }
      if (screen.state.phase === 'vote') {
        const vs = screen.state;
        const audience = vs.players.filter((p) => !performers.has(p.id));
        const everyone = round === 3 || !audience.length;
        for (const t of phones) {
          const m = me(t);
          const mineK = vs.show.entries.findIndex((e) => e.performer === m.id);
          if (mineK >= 0) {
            t.room.send('tc:vote', { entry: mineK });
            await sleep(150);
            if (me(t).done) fail('voted for own joke');
          }
          if (!everyone && performers.has(m.id)) continue;
          const k = vs.show.entries.findIndex((e) => e.performer !== m.id);
          t.room.send('tc:vote', { entry: k });
        }
        await until(() => screen.state.phase === 'result', 20_000, 'result');
      }
      await until(() => screen.state.phase === 'result', 20_000, 'result');
      const r = screen.state.show;
      const mult = [0, 1, 1.5, 2][round];
      for (const e of r.entries) {
        const votes = e.votes ?? 0;
        const expect = Math.round((votes * 100 + (r.winners.includes(r.entries.indexOf(e)) && votes ? 100 : 0) + (r.ovation && r.winners.includes(r.entries.indexOf(e)) ? 100 : 0)) * mult);
        if (Math.abs((e.points ?? 0) - expect) > 1) fail(`points ${e.points} != ${expect} (${votes} votes, r${round})`);
        if (e.punch && !secret.has(e.punch)) secret.add(e.punch);
      }
      if (r.ovation) ovations++;
      console.log(`   r${round} bout ${r.boutNo}/${r.boutTotal}: ${r.entries.map((e) => `${byId(e.performer).name} ${e.votes ?? 0}v +${e.points ?? 0}`).join(' · ')}${r.ovation ? ' · OVATION' : ''}`);
      screen.room.send('tc:skip');
      await until(() => screen.state.phase !== 'result', 10_000, 'leave result');
    }
    if (round === 1) {
      if (screen.state.config.hostReads) ok(!anaSelf, 'Admiral read every joke'); else ok(anaSelf && ben1Read, 'performers drove their own beats and handed one to the host');
      await until(() => screen.state.phase === 'scores', 10_000, 'scores');
      screen.room.send('tc:skip');
      await until(() => screen.state.phase === 'topWrite', 10_000, 'topWrite');
      for (const t of phones) {
        await until(() => t.you.top, 3000, `${t.label} top task`);
        ok(t.you.top.author !== t.label, `${t.label} tops ${t.you.top.author}'s joke`);
        const p = `${t.label} topper ${n} zq${Math.random().toString(36).slice(2, 7)}`;
        secret.add(p);
        t.room.send('tc:top', { punch: p });
        await until(() => t.you.top.done, 3000, 'topper saved');
      }
      ok(!JSON.stringify(screen.state).match(/zq[a-z0-9]{5}/), 'toppers stay private until performed');
    }
    if (round === 2) {
      await until(() => screen.state.phase === 'scores', 10_000, 'scores 2');
      screen.room.send('tc:skip');
    }
  }
  await until(() => screen.state.phase === 'podium', 30_000, 'podium');
  const s = screen.state;
  const top = Math.max(...s.players.map((p) => p.score));
  ok(byId(s.winner).score === top, `winner ${byId(s.winner).name} with ${top} (${s.players.map((p) => `${p.name} ${p.score}`).join(', ')})`);
  console.log(`   ovations this show: ${ovations}`);
  ok(screen.errors.length === 0 && ana.errors.length === 0, `no server errors ${JSON.stringify([screen.errors, ana.errors])}`);
}

await show(1);
ben.room.send('tc:again');
await sleep(300);
ok(screen.state.phase === 'podium', 'non-VIP cannot restart');
// Long show with the Admiral reading every joke
ana.room.send('tc:again');
await until(() => screen.state.phase === 'lobby', 5000, 'lobby again');
ana.room.send('tc:config', { hostReads: true, length: 'long' });
await until(() => screen.state.config.hostReads && screen.state.config.length === 'long', 3000, 'config');
await show(2);
ok(screen.state.jokesEach === 3, 'long show: three jokes each');
console.log('PASS');
process.exit(0);
