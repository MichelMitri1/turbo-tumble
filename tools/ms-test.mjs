// Motion Sickness: whole meetings headless — a screen, two phones (Ana, Ben) and bots through motions,
// every debate step (speeches, typed lines, yielding the floor, leaning, heckles fired back as ammo,
// amendments and the switch, the gavel), checking every verdict's points against the rules, the
// podium and back to the lobby. Game 1 has an even table, game 2 an odd one (someone debates twice).
// Mid-game Ben's phone drops and a newcomer takes his seat from the picker.
// Needs the game server; run it fast:  PORT=2620 MS_SPEED=0.06 npm run dev:server
//   SERVER=ws://localhost:2620 npx tsx tools/ms-test.mjs        (MS_LONG=1 for three rounds)
import { createRequire } from 'node:module';
const { Client } = createRequire(new URL('../client/package.json', import.meta.url))('@colyseus/sdk');

const SERVER = process.env.SERVER ?? 'ws://localhost:2567';
const LONG = process.env.MS_LONG === '1';
const PTS = { vote: 100, win: 300, swing: 50, ammo: 50, amend: 100 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 600_000);
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log('ok -', m); };
const until = async (fn, ms, what) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return; await sleep(15); } fail(`timed out: ${what} (phase ${screen?.state?.phase} ${screen?.state?.debate?.step ?? ''})`); };

const leaks = [];
function track(room, label) {
  const t = { room, label, state: null, you: null, errors: [], leans: {}, lines: [], closed: null };
  room.onMessage('ms:state', (s) => {
    const prev = t.state;
    t.state = s;
    const d = s.debate;
    // The amendments stay secret until the switch.
    if (d && ['matchup', 'pro', 'con', 'amend'].includes(d.step) && (d.amended || d.original)) leaks.push(`${label}: amendment before the switch`);
    if (d && d.step !== 'verdict' && d.result) leaks.push(`${label}: result before the verdict`);
    if (s.phase === 'write' && d) leaks.push(`${label}: debate during writing`);
    if (prev?.debate && d && prev.debate.idx === d.idx && ['matchup', 'pro', 'con', 'amend'].includes(d.step) && prev.debate.motion !== d.motion) leaks.push(`${label}: motion changed early`);
  });
  room.onMessage('ms:you', (y) => { t.you = y; });
  room.onMessage('ms:leans', (l) => { t.leans = l; });
  room.onMessage('ms:lines', (m) => { t.lines = m.lines; });
  room.onMessage('ms:react', () => {});
  room.onMessage('ms:pong', () => {});
  room.onMessage('ms:err', (m) => t.errors.push(m.msg));
  room.onLeave((c) => { t.closed = c; });
  room.send('ms:hello');
  return t;
}
const sdk = () => new Client(SERVER);
const screen = track(await sdk().create('motion', { version: 1, role: 'screen' }), 'screen');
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
ana.room.send('ms:start');
await sleep(250);
ok(screen.state.phase === 'lobby' && ana.errors.length === 1, 'cannot start with 2 townsfolk'); ana.errors.length = 0;
const name = (id) => screen.state.players.find((p) => p.id === id)?.name;

async function meeting(n, bots) {
  ana.room.send('ms:config', { bots, length: LONG ? 'long' : 'short' });
  await until(() => screen.state.players.length === 2 + bots, 5000, 'bots');
  ana.room.send('ms:start');
  await until(() => screen.state.phase === 'intro', 5000, 'intro');
  ok(screen.state.players.every((p) => p.score === 0), `meeting ${n}: scores reset`);
  ok(screen.state.rounds === (LONG ? 3 : 2), `meeting ${n}: ${screen.state.rounds} rounds`);
  let dropped = false;
  const debatedBy = new Map();
  for (let r = 1; r <= screen.state.rounds; r++) {
    await until(() => screen.state.phase === 'write' && screen.state.round === r, 30_000, `round ${r} write`);
    const phones = [ana, ben];
    for (const p of phones) p.room.send('ms:motion', { text: `${p.label} thinks ${['ducks', 'clouds', 'soup', 'hats'][r]} deserve a parade ${n}` });
    await until(() => phones.every((p) => p.you?.wrote), 5000, 'motions in');
    ok(!JSON.stringify(screen.state).includes('deserve a parade'), `round ${r}: motions stay secret while writing`);
    ana.room.send('ms:motion', { text: 'a second motion' });
    await sleep(80);
    ok(!ana.you.wrote.includes('second'), `round ${r}: one motion each`);
    // A dropped phone mid-show, and a newcomer who takes the seat.
    if (n === 1 && r === 2 && !dropped) {
      dropped = true;
      const benId = ben.you.me;
      ben.room.leave(true);
      await until(() => !screen.state.players.find((p) => p.id === benId).connected, 5000, 'Ben away');
      const cleo = await join('Cleo', 'test-cleo', 5);
      await until(() => cleo.you?.pending, 5000, 'Cleo pending');
      ok(!cleo.you.me, 'newcomer waits for a seat');
      cleo.room.send('ms:claim', { id: benId });
      await until(() => cleo.you?.me === benId, 5000, 'Cleo seated');
      ok(screen.state.players.find((p) => p.id === benId).connected, 'newcomer took the empty seat');
      ok(cleo.you.wrote, 'the seat keeps its motion');
      ben = cleo;
    }
    await until(() => screen.state.phase === 'debate', 30_000, `round ${r} debates`);
    const total = screen.state.debate.total;
    ok(total === Math.ceil(screen.state.players.length / 2), `round ${r}: ${total} debates for ${screen.state.players.length}`);
    for (let k = 0; k < total; k++) await debate(n, r, k, debatedBy);
    if (r < screen.state.rounds) await until(() => screen.state.phase === 'scores' || (screen.state.phase === 'roundIntro'), 30_000, 'scores');
  }
  ok([...screen.state.players.keys()].every((_, i) => (debatedBy.get(screen.state.players[i].id) ?? 0) >= screen.state.rounds), `meeting ${n}: everybody debated every round`);
  await until(() => screen.state.phase === 'podium', 30_000, 'podium');
  const top = Math.max(...screen.state.players.map((p) => p.score));
  ok(screen.state.players.find((p) => p.id === screen.state.winner).score === top, `meeting ${n}: winner has the top score (${name(screen.state.winner)} ${top})`);
  ok(screen.state.players.some((p) => p.score > 0), `meeting ${n}: points were scored`);
  ana.room.send('ms:again');
  await until(() => screen.state.phase === 'lobby', 5000, 'back to the lobby');
  ok(true, `meeting ${n}: back in the lobby`);
}

async function debate(n, r, k, debatedBy) {
  await until(() => screen.state.debate?.idx === k && screen.state.debate.step === 'matchup', 30_000, `debate ${k} matchup`);
  const s0 = screen.state;
  const d = s0.debate;
  const tag = `m${n} r${r} d${k + 1}`;
  for (const id of [d.pro, d.con]) debatedBy.set(id, (debatedBy.get(id) ?? 0) + 1);
  ok(d.pro !== d.con && (!d.by || (d.by !== d.pro && d.by !== d.con)), `${tag}: ${name(d.pro)} FOR vs ${name(d.con)} AGAINST on “${d.motion}”${d.by ? ` by ${name(d.by)}` : ' (house)'}`);
  const phones = [ana, ben];
  for (const p of phones) {
    const side = p.you.me === d.pro ? 'pro' : p.you.me === d.con ? 'con' : undefined;
    await until(() => p.you?.side === side, 3000, `${p.label} side`);
  }
  const debater = phones.find((p) => p.you.side);
  const crowd = phones.filter((p) => !p.you.side);
  const before = Object.fromEntries(s0.players.map((p) => [p.id, p.score]));
  // A debater can't vote; the crowd can.
  if (debater) {
    debater.room.send('ms:lean', { x: 1 });
    debater.room.send('ms:amend', { i: 0, w: 'nope' });
  }
  for (const c of crowd) {
    c.room.send('ms:lean', { x: -1 });
    c.room.send('ms:comment', { t: `${c.label} heckles ${k}` });
    c.room.send('ms:comment', { t: 'too fast' });
  }
  await sleep(250);
  if (debater) ok(!(debater.you.me in screen.leans), `${tag}: debaters aren't on the floor`);
  for (const c of crowd) {
    ok(screen.leans[c.you.me] === -1, `${tag}: ${c.label} runs FOR`);
    ok(screen.state.debate.comments.filter((x) => x.p === c.you.me).length === 1, `${tag}: ${c.label}'s heckle is up (second one rate-limited)`);
  }
  // Openings: a human speaker types a line and rests their case early.
  for (const st of ['pro', 'con']) {
    await until(() => screen.state.debate?.step === st, 20_000, `${tag} ${st}`);
    const id = screen.state.debate[st];
    const sp = phones.find((p) => p.you.me === id);
    if (sp) {
      sp.room.send('ms:say', { t: `${sp.label} says ducks are people too` });
      await until(() => screen.state.debate.line?.who === id, 3000, 'typed line');
      ok(true, `${tag}: ${sp.label}'s typed line is on screen`);
      // Fire a crowd heckle back as ammo.
      const h = screen.state.debate.comments.find((c) => !c.used && c.p !== id);
      if (h) {
        sp.room.send('ms:use', { id: h.id });
        await until(() => screen.state.debate.comments.find((c) => c.id === h.id)?.used === id, 3000, 'ammo');
        ok(true, `${tag}: ${sp.label} used ${name(h.p)}'s heckle as ammo`);
      }
      sp.room.send('ms:done');
    } else {
      await until(() => screen.state.debate.line?.who === id || screen.state.debate.step !== st, 5000, 'bot speech');
      if (screen.state.debate.step === st) ok(screen.state.debate.line.t.length > 20, `${tag}: ${name(id)} (bot) gives a speech`);
    }
  }
  // Amendments.
  await until(() => screen.state.debate?.step === 'amend', 20_000, `${tag} amend`);
  const motion = screen.state.debate.motion;
  const ws = motion.split(/\s+/);
  const at = ws.findIndex((w) => w.replace(/\W/g, '').length > 3);
  for (const c of crowd) {
    c.room.send('ms:amend', { i: 99, w: 'bad' });
    c.room.send('ms:amend', { i: at, w: ws[at].replace(/\W/g, '') });
  }
  await sleep(150);
  for (const c of crowd) ok(!c.you.amended, `${tag}: bad amendments are refused`);
  const mine = crowd[0];
  if (mine) {
    mine.room.send('ms:amend', { i: at, w: 'spicy' });
    await until(() => mine.you.amended, 3000, 'amended');
  }
  for (const c of crowd.slice(1)) c.room.send('ms:amend', { i: 0, w: 'Sixteen' });
  await until(() => screen.state.debate?.step === 'switch', 20_000, `${tag} switch`);
  const a = screen.state.debate.amended;
  ok(screen.state.debate.original === motion && a && screen.state.debate.motion !== motion, `${tag}: amended to “${screen.state.debate.motion}”${a.by ? ` by ${name(a.by)}` : ''}`);
  if (crowd.length) ok(crowd.some((c) => c.you.me === a.by), `${tag}: a human's amendment wins over the bots'`);
  if (a.by === mine?.you.me) ok(screen.state.debate.motion.split(/\s+/)[at].startsWith('spicy'), `${tag}: the chosen word is swapped in place`);
  // Rebuttals; the crowd changes its mind: everybody to AGAINST.
  for (const c of crowd) c.room.send('ms:lean', { x: 0.9 });
  for (const st of ['proR', 'conR']) {
    await until(() => screen.state.debate?.step === st || screen.state.debate?.step === 'vote', 20_000, `${tag} ${st}`);
    const sp = phones.find((p) => p.you.me === screen.state.debate[st.slice(0, 3)]);
    if (sp && screen.state.debate.step === st) sp.room.send('ms:done');
  }
  await until(() => screen.state.debate?.step === 'verdict', 30_000, `${tag} verdict`);
  const v = screen.state.debate;
  const res = v.result;
  const mult = screen.state.mult;
  // Re-derive every point from the rules.
  const pro = Object.values(res.votes).filter((x) => x === 'pro').length;
  const con = Object.values(res.votes).filter((x) => x === 'con').length;
  ok(res.pro === pro && res.con === con && res.undecided === Object.keys(res.votes).length - pro - con, `${tag}: tally ${res.pro} for / ${res.con} against / ${res.undecided} undecided`);
  for (const c of crowd) ok(res.votes[c.you.me] === 'con', `${tag}: ${c.label}'s final position counted (AGAINST)`);
  ok(!(v.pro in res.votes) && !(v.con in res.votes), `${tag}: debaters don't vote`);
  ok(res.winner === (pro > con ? v.pro : con > pro ? v.con : ''), `${tag}: winner ${res.winner ? name(res.winner) : 'tie'}`);
  const want = {};
  const add = (id, x) => { if (x) want[id] = (want[id] ?? 0) + x * mult; };
  for (const side of ['pro', 'con']) {
    const id = v[side];
    add(id, (side === 'pro' ? pro : con) * PTS.vote + (res.swing[id] ?? 0) * PTS.swing + (res.winner === id ? PTS.win : res.winner ? 0 : PTS.win / 2));
  }
  for (const c of v.comments) if (c.used) add(c.p, PTS.ammo);
  if (v.amended?.by) add(v.amended.by, PTS.amend);
  ok(JSON.stringify(Object.entries(want).sort()) === JSON.stringify(Object.entries(res.points).sort()), `${tag}: points match the rules ${JSON.stringify(res.points)}`);
  await sleep(100);
  for (const p of screen.state.players) if ((p.score - before[p.id]) !== (res.points[p.id] ?? 0)) fail(`${tag}: ${p.name}'s score moved ${p.score - before[p.id]}, expected ${res.points[p.id] ?? 0}`);
  ok(true, `${tag}: scores moved by exactly the points`);
  // Skip ahead.
  ana.room.send('ms:skip');
}

await meeting(1, 2);
await meeting(2, 3);
ok(!leaks.length, `nothing leaked early${leaks.length ? `: ${leaks.slice(0, 5).join('; ')}` : ''}`);
for (const t of [screen, ana, ben]) if (t.errors.length) console.log('errors seen by', t.label, t.errors);
console.log('PASS');
process.exit(0);
