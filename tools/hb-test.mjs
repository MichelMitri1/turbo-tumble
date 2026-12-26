// Half-Baked: whole expos headless — a screen, two phones (Ana, Ben) and two bots through problems,
// choosing, sketching, pitches (Ana presents herself, Ben hands his to Mister Moolah), reactions,
// investing, funding (the payout maths is checked), the finale's last-place pick, the podium and back
// to the lobby. Mid-game, Ben's phone drops and a newcomer takes his seat from the picker.
// Checks that names, taglines and sketches never reach anyone before their slide.
// Needs the game server; run it fast:  PORT=2610 HB_SPEED=0.06 npm run dev:server
//   SERVER=ws://localhost:2610 npx tsx tools/hb-test.mjs        (HB_LONG=1 for the three-round expo)
import { createRequire } from 'node:module';
const { Client } = createRequire(new URL('../client/package.json', import.meta.url))('@colyseus/sdk');

const SERVER = process.env.SERVER ?? 'ws://localhost:2567';
const LONG = process.env.HB_LONG === '1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 600_000);
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log('ok -', m); };
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return; await sleep(25); } fail(`timed out: ${what} (phase ${screen?.state?.phase})`); };

const leaks = [];
function track(room, label) {
  const t = { room, label, state: null, you: null, errors: [], art: new Map(), closed: null };
  room.onMessage('hb:state', (s) => {
    t.state = s;
    // Nothing about a pitch may arrive early: names on slide 2, sketches from slide 1.
    if (s.phase === 'pitch' && s.pitch) {
      const cur = s.inventions.find((i) => i.id === s.pitch.inv);
      if (s.pitch.slide < 2 && cur?.name) leaks.push(`${label}: name before reveal`);
      if (s.pitch.slide < 1 && t.art.has(s.pitch.inv)) leaks.push(`${label}: sketch before slide 1`);
      for (const i of s.inventions) if (i.raised !== undefined) leaks.push(`${label}: funding during pitch`);
    }
    if (s.phase === 'invest' && s.inventions.some((i) => i.raised !== undefined)) leaks.push(`${label}: funding during invest`);
  });
  room.onMessage('hb:you', (y) => { t.you = y; });
  room.onMessage('hb:art', (m) => { t.art.set(m.id, m.d); });
  room.onMessage('hb:react', () => {});
  room.onMessage('hb:pong', () => {});
  room.onMessage('hb:err', (m) => t.errors.push(m.msg));
  room.onLeave((c) => { t.closed = c; });
  room.send('hb:hello');
  return t;
}
const sdk = () => new Client(SERVER);
const screen = track(await sdk().create('halfbaked', { version: 1, role: 'screen' }), 'screen');
await until(() => screen.state, 5000, 'screen state');
const code = screen.state.code;
console.log('room', code);
let threw = '';
try { await sdk().joinById(code, { version: 0, role: 'player', name: 'Old' }); } catch (e) { threw = String(e.message ?? e); }
ok(/refresh/i.test(threw), 'old client version is refused');
const join = async (name, pid, avatar) => track(await sdk().joinById(code, { version: 1, role: 'player', name, pid, avatar }), name);
let ana = await join('Ana', 'test-ana', 0);
let ben = await join('Ben', 'test-ben', 3);
await until(() => screen.state.players.length === 2 && ana.you?.me && ben.you?.me, 5000, 'two players');
ok(screen.state.players.find((p) => p.name === 'Ana').vip, 'first phone is VIP');
ok(!('pid' in screen.state.players[0]), 'device ids stay off the broadcast');
ana.room.send('hb:start');
await sleep(250);
ok(screen.state.phase === 'lobby' && ana.errors.length === 1, 'cannot start with 2 inventors'); ana.errors.length = 0;
ana.room.send('hb:config', { bots: 2, length: LONG ? 'long' : 'short' });
await until(() => screen.state.players.length === 4, 5000, 'bots');

const scribble = (seed) => ({
  s: [
    { c: 0, w: 1, p: [200, 200, 800, 200, 800, 550, 200, 550, 200, 200] },
    { c: 1, w: 0, p: Array.from({ length: 40 }, (_, i) => [300 + i * 10, 380 + Math.round(Math.sin(i / 3 + seed) * 60)]).flat() },
    { c: 4, w: 2, p: [250, 600, 750, 600] },
  ],
  l: [{ x: 60, y: 100, t: `turbo ${seed}`, c: 2 }],
});

async function expo(n) {
  const phones = () => [ana, ben];
  ana.room.send('hb:start');
  await until(() => screen.state.phase === 'intro', 5000, 'intro');
  ok(screen.state.players.every((p) => p.score === 0), `expo ${n}: scores reset`);
  const rounds = screen.state.rounds;
  ok(rounds === (LONG ? 3 : 2), `expo ${n}: ${rounds} rounds`);
  let dropped = false;
  let lastRound = 0;
  let pitchesSeen = new Set();
  let hostAsked = new Set();
  let scoresAtInvest = null;
  let funded = 0;
  while (screen.state.phase !== 'podium') {
    const s = screen.state;
    if (['intro', 'roundIntro', 'scores'].includes(s.phase)) { screen.room.send('hb:skip'); await sleep(60); continue; }
    if (s.round !== lastRound) { lastRound = s.round; console.log(`   round ${s.round}${s.final ? ' (finale)' : ''}: chips ${s.chips.join('/')}, goal ${s.goal}`); }
    if (s.phase === 'problems') {
      for (const t of phones()) for (const p of t.you?.prompts ?? []) if (!p.text) t.room.send('hb:problem', { slot: p.slot, fill: `${t.label}'s issue ${p.slot}` });
    } else if (s.phase === 'choose') {
      for (const t of phones()) if (!t.you?.solving && t.you?.offers?.length) {
        const mine = s.players.find((p) => p.id === t.you.me);
        ok(t.you.offers.length === 2 && t.you.offers.every((o) => !o.text.includes(`${t.label}'s issue`)), `${t.label} is offered two problems, none their own`);
        void mine;
        t.room.send('hb:choose', { problem: t.you.offers[0].id });
      }
    } else if (s.phase === 'finalPick') {
      const low = Math.min(...s.players.map((p) => p.score));
      ok(s.players.find((p) => p.id === s.picker)?.score === low, 'the finale’s picker is in last place');
      for (const t of phones()) if (t.you?.me === s.picker && t.you.offers.length) t.room.send('hb:choose', { problem: t.you.offers.at(-1).id });
      await until(() => screen.state.phase !== 'finalPick', 30_000, 'final pick');
      ok(screen.state.finalProblem, 'finale problem announced');
      continue;
    } else if (s.phase === 'draw') {
      if (n === 1 && s.round === 1 && !dropped) {
        // Ben's phone dies; a newcomer takes his seat from the picker and carries on as Ben.
        dropped = true;
        const benId = ben.you.me;
        await ben.room.leave(true);
        await until(() => !screen.state.players.find((p) => p.id === benId).connected, 5000, 'Ben away');
        const cleo = await join('Cleo', 'test-cleo', 5);
        await until(() => cleo.you?.pending, 5000, 'Cleo waits');
        cleo.room.send('hb:claim', { id: benId });
        await until(() => cleo.you?.me === benId, 5000, 'Cleo seated');
        ok(cleo.you.solving && cleo.art !== undefined, 'newcomer took the empty seat mid-draw, with its problem');
        cleo.label = 'Ben';
        ben = cleo;
        continue;
      }
      for (const t of phones()) if (t.you && !t.you.invented && t.you.solving) t.room.send('hb:invent', { d: scribble(s.round), name: `${t.label} Gizmo ${s.round}`, tagline: `By ${t.label}, for you` });
    } else if (s.phase === 'pitch' && s.pitch) {
      const key = `${s.round}|${s.pitch.inv}|${s.pitch.slide}`;
      if (!pitchesSeen.has(key)) {
        pitchesSeen.add(key);
        for (const t of phones()) if (t.you?.me !== s.pitch.presenter) t.room.send('hb:react', { k: 0 });
        const pres = phones().find((t) => t.you?.me === s.pitch.presenter);
        if (pres && !s.pitch.host) {
          if (pres === ben && !hostAsked.has(s.pitch.inv)) { hostAsked.add(s.pitch.inv); pres.room.send('hb:hostpitch'); }
          else pres.room.send('hb:next');
        }
      }
    } else if (s.phase === 'invest') {
      scoresAtInvest ??= Object.fromEntries(s.players.map((p) => [p.id, p.score]));
      for (const t of phones()) if (t.you && !t.you.placed) {
        const opts = s.inventions.filter((i) => i.inventor !== t.you.me);
        ok(opts.every((i) => i.name && t.art.has(i.id)), `${t.label} sees every invention's name and sketch when investing`);
        // A bad allocation (own invention) is ignored.
        const own = s.inventions.find((i) => i.inventor === t.you.me);
        t.room.send('hb:invest', { chips: [own.id, ...opts.slice(0, s.chips.length - 1).map((i) => i.id)] });
        await sleep(80);
        ok(!t.you.placed, `${t.label} cannot back their own invention`);
        t.room.send('hb:invest', { chips: opts.slice(0, Math.min(s.chips.length, opts.length)).map((i) => i.id) });
      }
    } else if (s.phase === 'funding' && scoresAtInvest) {
      const exp = { ...scoresAtInvest };
      for (const inv of s.inventions) {
        const raised = inv.backers.reduce((a, b) => a + b.chip, 0);
        ok(raised === inv.raised && inv.funded === raised >= s.goal, `"${inv.name}" raised ${inv.raised}${inv.funded ? ' FUNDED' : ''}`);
        exp[inv.inventor] += raised + (inv.funded ? s.bonus : 0);
        if (inv.funded) { funded++; for (const b of inv.backers) exp[b.p] += b.chip; }
        ok(inv.backers.every((b) => b.p !== inv.inventor), 'nobody backs their own invention');
      }
      ok(s.players.every((p) => p.score === exp[p.id]), `round ${s.round} payouts add up (${s.players.map((p) => `${p.name} ${p.score}`).join(', ')})`);
      scoresAtInvest = null;
      screen.room.send('hb:skip');
      await until(() => screen.state.phase !== 'funding', 10_000, 'after funding');
      continue;
    }
    await sleep(40);
  }
  const s = screen.state;
  const top = Math.max(...s.players.map((p) => p.score));
  ok(s.players.find((p) => p.id === s.winner)?.score === top, `expo ${n}: winner ${s.players.find((p) => p.id === s.winner)?.name} with ${top}`);
  ok(s.inventions.length === 1 && s.inventions[0].inventor === s.winner && screen.art.has(s.inventions[0].id), 'podium shows the winner’s best invention');
  console.log(`   funded this expo: ${funded}, pitch slides seen: ${pitchesSeen.size}`);
  ok(!leaks.length, `nothing leaked early ${JSON.stringify(leaks.slice(0, 3))}`);
  ok(!ana.errors.length && !ben.errors.length, `no errors ${JSON.stringify([ana.errors, ben.errors])}`);
  screen.room.send('hb:again');
  await until(() => screen.state.phase === 'lobby', 5000, 'back to lobby');
  ok(screen.state.players.length === 4, 'everyone is back in the lobby');
}

await expo(1);
await expo(2);
console.log('PASS');
process.exit(0);
