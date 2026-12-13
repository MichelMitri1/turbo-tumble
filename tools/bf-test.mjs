// Bar Fight: whole battles headless. Game 1: three phones (odd, so the house MC joins), one audience
// phone, no bots. Game 2: two phones + three bots (odd again), family-friendly on. Checks pairing
// (everyone once per round, round 3 by the standings, bottom first), the private verses, writing,
// cheers (battlers can't cheer their own battle), reactions, who votes, the audience counting as one
// vote, the exact scoring (pot share + cheer bonus + winner bonus), the house MC never scoring or
// voting, the podium and back to the lobby.
// Needs a game server started with BF_DEBUG=1 (fast raps):
//   cd server && BF_DEBUG=1 PORT=2600 npx tsx src/index.ts
//   SERVER=ws://localhost:2600 npx tsx tools/bf-test.mjs
import { createRequire } from 'node:module';
import { BF_BONUS, BF_POT } from '../client/src/bars/protocol.ts';
const { Client } = createRequire(new URL('../client/package.json', import.meta.url))('@colyseus/sdk');

const SERVER = process.env.SERVER ?? 'ws://localhost:2600';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 900_000);
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };
const ok = (c, m) => { if (!c) fail(m); console.log('ok -', m); };
const r100 = (n) => Math.round(n / 100) * 100;

function track(room, label) {
  const t = { room, label, state: null, you: null, errors: [], fx: [] };
  room.onMessage('bf:state', (s) => { t.state = s; });
  room.onMessage('bf:you', (y) => { t.you = y; });
  room.onMessage('bf:pong', () => {});
  room.onMessage('bf:fx', (f) => t.fx.push(f));
  room.onMessage('bf:err', (m) => t.errors.push(m.msg));
  room.send('bf:hello');
  return t;
}
let screen = null;
const until = async (fn, ms = 60000, what = '') => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return; await sleep(25); }
  fail(`timed out waiting for ${what} (phase ${screen?.state?.phase})`);
};
const sdk = () => new Client(SERVER);

async function game({ names, bots, audience, family }) {
  console.log(`\n=== game: ${names.join(', ')} + ${bots} bots${audience ? ' + audience' : ''}${family ? ', family friendly' : ''}`);
  screen = track(await sdk().create('barfight', { version: 1, role: 'screen' }), 'screen');
  await until(() => screen.state, 5000, 'screen state');
  const code = screen.state.code;
  let threw = '';
  try { await sdk().joinById(code, { version: 0, role: 'player', name: 'Old' }); } catch (e) { threw = String(e.message ?? e); }
  ok(/refresh/i.test(threw), 'old client version is refused');
  const phones = [];
  for (const [i, n] of names.entries()) phones.push(track(await sdk().joinById(code, { version: 1, role: 'player', name: n, avatar: i * 2 }), n));
  await until(() => screen.state.players.length === names.length, 5000, 'players');
  ok(phones[0].state.players[0].vip, 'first phone is the VIP');
  phones[1].room.send('bf:config', { bots: 3 });
  await sleep(200);
  ok(screen.state.config.bots === 0, 'only the VIP or screen can change settings');
  screen.room.send('bf:config', { bots, family, extended: false });
  await until(() => screen.state.players.length === names.length + bots, 5000, 'bots');
  let aud = null;
  if (audience) {
    aud = track(await sdk().joinById(code, { version: 1, role: 'audience' }), 'aud');
    await until(() => screen.state.audience === 1 && aud.you?.audience, 5000, 'audience');
    ok(true, 'audience phone joined');
  }
  screen.room.send('bf:start');
  await until(() => screen.state.phase === 'intro', 5000, 'intro');
  const S = () => screen.state;
  const total = names.length + bots;
  const house = S().players.find((p) => p.house);
  ok(total % 2 ? !!house && house.bot : !house, `house MC ${total % 2 ? 'joins an odd lineup' : 'stays out of an even one'}`);
  ok(S().players.length % 2 === 0, 'everyone has an opponent');
  let lateThrew = '';
  try { await sdk().joinById(code, { version: 1, role: 'player', name: 'Late' }); } catch (e) { lateThrew = String(e.message ?? e); }
  ok(/audience/i.test(lateThrew), 'a late player is pointed to the audience');
  screen.room.send('bf:skip');

  const mine = new Map(phones.map((p) => [p.label, p]));
  const idOf = (t) => S().players.find((p) => p.name === t.label)?.id;
  let checkedFamily = false;
  for (let round = 1; round <= 3; round++) {
    await until(() => S().phase === 'roundIntro' && S().round === round, 30000, `round ${round}`);
    const before = new Map(S().players.map((p) => [p.id, p.score]));
    const pairs = S().pairs;
    const ids = pairs.flat();
    ok(ids.length === S().players.length && new Set(ids).size === ids.length, `round ${round}: everyone is paired exactly once (${pairs.length} battles)`);
    if (round === 3) {
      const ranked = S().players.filter((p) => !p.house).sort((a, b) => b.score - a.score).map((p) => p.id);
      if (house) ranked.push(house.id);
      const want = [];
      for (let i = 0; i + 1 < ranked.length; i += 2) want.push([ranked[i], ranked[i + 1]].sort().join('|'));
      const got = pairs.map((p) => [...p].sort().join('|'));
      ok(JSON.stringify(got) === JSON.stringify([...want].reverse()), 'round 3 pairs neighbours in the standings, bottom battle first');
    }
    for (const ph of phones) {
      const opp = pairs.find((p) => p.includes(idOf(ph)));
      await until(() => ph.you?.opponent, 3000, 'opponent');
      ok(ph.you.opponent === (opp[0] === idOf(ph) ? opp[1] : opp[0]), `${ph.label} is told their opponent`);
    }
    screen.room.send('bf:skip');
    await until(() => S().phase === 'write', 5000, 'write');
    for (const ph of phones) await until(() => ph.you?.verses?.length === 2, 3000, 'verses');
    const v0 = phones[0].you.verses;
    ok(v0.length === 2 && v0.every((v) => v.a && v.kind && !v.done), 'each phone gets two first lines with a blank');
    ok(v0[0].cat !== v0[1].cat, 'the two blanks ask for different kinds of word');
    const oppName = S().players.find((p) => p.id === phones[0].you.opponent).name;
    ok(v0.some((v) => !/\{opp\}/.test(v.a)), 'no raw {opp} reaches the phone');
    void oppName;
    // Phone 0 writes one verse and then a bad message; the rest write everything.
    phones[0].room.send('bf:write', { verse: 0, word: family ? 'shitty cake' : 'cheese', line: 'I eat my rivals with a side of peas' });
    phones[0].room.send('bf:write', { verse: 5, word: 'x', line: 'y' });
    await until(() => phones[0].you.verses[0].done, 3000, 'verse saved');
    ok(!phones[0].you.verses[1].done, 'a bad verse index is ignored');
    if (family && !checkedFamily) { ok(phones[0].you.verses[0].word.includes('*'), 'family friendly bleeps a swear'); checkedFamily = true; }
    phones[0].room.send('bf:write', { verse: 0, word: 'other', line: 'rewrite' });
    phones[0].room.send('bf:react', { k: 'horn' });
    phones[0].room.send('bf:react', { k: 'nope' });
    await until(() => screen.fx.some((f) => f.k === 'horn'), 3000, 'fx');
    ok(!screen.fx.some((f) => f.k === 'nope'), 'reactions: real ones reach the screen, unknown ones don\'t');
    const boomsBefore = screen.fx.filter((f) => f.k === 'boom').length;
    for (let k = 0; k < 10; k++) phones[1].room.send('bf:react', { k: 'boom' });
    for (const [i, ph] of phones.entries()) {
      if (i === 0) { ph.room.send('bf:write', { verse: 1, word: 'a shoe', line: 'And my flow smells better than a stew' }); continue; }
      if (i === phones.length - 1 && round === 2) continue; // runs out of time: the house writes for them
      for (const v of [0, 1]) ph.room.send('bf:write', { verse: v, word: `word${v}`, line: `line number ${v} from ${ph.label}` });
    }
    if (round === 2) {
      ok(true, `(${phones.at(-1).label} leaves round 2 unwritten)`);
    } else {
      await until(() => S().phase !== 'write', 110000, 'writing done');
      ok(S().phase === 'battleIntro', 'writing ends as soon as everyone (bots too) is done');
    }
    await until(() => S().phase === 'battleIntro', 200000, 'battles');
    const booms = screen.fx.filter((f) => f.k === 'boom').length - boomsBefore;
    ok(booms >= 1 && booms <= 4, `reactions are rate-limited (${booms} of 10 got through)`);
    ok(S().raps?.length === pairs.length, 'the screen gets every battle\'s raps once writing ends');
    if (round === 2) {
      const lazy = S().raps.flatMap((b) => b.raps).find((r) => r.by === idOf(phones.at(-1)));
      ok(lazy.verses.every((v) => v.house && v.word && v.b), 'a player who ran out of time gets house verses');
    }
    const w0 = S().raps.flatMap((b) => b.raps).find((r) => r.by === idOf(phones[0]));
    ok(w0.verses[0].word !== 'other' && w0.verses[1].b === 'And my flow smells better than a stew', 'a verse can\'t be rewritten once saved');

    for (let b = 0; b < pairs.length; b++) {
      await until(() => S().phase === 'battleIntro' && S().show?.no === b + 1, 60000, `battle ${b + 1}`);
      const sh = S().show;
      const [L, R] = sh.battle.raps.map((r) => r.by);
      ok(L === pairs[b][0] && R === pairs[b][1], `battle ${b + 1}: left raps first, as paired`);
      const voters = S().players.filter((p) => !p.house && p.id !== L && p.id !== R);
      const phoneVoters = phones.filter((p) => voters.some((v) => v.id === idOf(p)));
      const battlers = phones.filter((p) => [L, R].includes(idOf(p)));
      screen.room.send('bf:skip');
      // Turn 0: two fires from a voter phone, a boo from the audience; a battler's cheer doesn't count.
      await until(() => S().phase === 'rap' && S().show.turn === 0, 5000, 'rap 0');
      ok(S().show.t0 > S().now, 'the beat starts just after the rap phase does');
      for (const p of phoneVoters) { p.room.send('bf:cheer', { up: true }); p.room.send('bf:cheer', { up: true }); }
      for (const p of battlers) p.room.send('bf:cheer', { up: true });
      aud?.room.send('bf:cheer', { up: false });
      await until(() => S().phase === 'rap' && S().show.turn === 1, 10000, 'rap 1');
      const f0 = S().show.fire[0], b0 = S().show.boo[0];
      const botVoters = voters.filter((v) => v.bot).length;
      ok(f0 >= phoneVoters.length * 2 && (botVoters || f0 === phoneVoters.length * 2), `cheers count for the rapper on (fire ${f0}, boo ${b0}); battlers can't cheer`);
      ok(b0 >= (aud ? 1 : 0), 'the audience can boo');
      await until(() => S().phase === 'vote' || S().phase === 'result', 10000, 'vote');
      if (S().phase === 'vote') {
        for (const p of battlers) p.room.send('bf:vote', { side: 0 });
        await sleep(150);
        ok(!S().players.some((p) => [L, R].includes(p.id) && p.done), 'battlers can\'t vote');
        // Phone voters split: first votes left, the rest right. The audience votes left.
        phoneVoters.forEach((p, i) => p.room.send('bf:vote', { side: i === 0 ? 0 : 1 }));
        aud?.room.send('bf:vote', { side: 0 });
        aud?.room.send('bf:vote', { side: 1 });
      }
      await until(() => S().phase === 'result', 30000, 'result');
      const res = S().show.result;
      const pot = BF_POT[round], bonus = BF_BONUS[round];
      const t = res.votes[0] + res.votes[1];
      const wantPts = [0, 1].map((k) => r100(pot * (t ? res.votes[k] / t : 0.5)));
      ok(JSON.stringify(res.points) === JSON.stringify(wantPts), `battle points split by vote share (${res.votes.join('–')} → ${res.points.join(' / ')})`);
      ok(res.voters[0].length + res.voters[1].length + (res.audience && res.audience.side >= 0 ? 1 : 0) === t, 'votes = voters + one for the audience');
      ok(!res.voters.flat().some((id) => id === L || id === R || id === house?.id), 'no battler or house vote counted');
      if (aud) ok(res.audience?.left === 1 && res.audience.right === 0 && res.audience.side === 0, 'the audience\'s first vote sticks and counts as one');
      const fire = S().show.fire;
      ok(res.cheerBonus.every((c, k) => c === (fire[k] > 0 ? bonus : 0)), 'cheer bonus for any rap with a fire');
      ok(res.winBonus[res.winner] === bonus && res.winBonus[1 - res.winner] === 0, 'winner bonus');
      if (res.votes[0] !== res.votes[1]) ok(res.winner === (res.votes[0] > res.votes[1] ? 0 : 1) && !res.tiebreak, 'more votes wins');
      else ok(!!res.tiebreak, `a tie is broken (${res.tiebreak})`);
      const resultFor = new Map([[L, 0], [R, 1]]);
      for (const [id, k] of resultFor) {
        const p = S().players.find((x) => x.id === id);
        const gain = res.points[k] + res.cheerBonus[k] + res.winBonus[k];
        const was = before.get(id);
        ok(p.score - was === gain, `${p.name} gains exactly ${gain}`);
        before.set(id, p.score);
      }
      // A result phone message: battlers see their result.
      screen.room.send('bf:skip');
    }
    await until(() => S().phase === 'scores', 30000, 'scores');
    ok(S().players.filter((p) => !p.house).every((p) => p.score === before.get(p.id)), 'no points move outside battles');
    screen.room.send('bf:skip');
  }
  await until(() => S().phase === 'podium', 30000, 'podium');
  const best = S().players.filter((p) => !p.house).sort((a, b) => b.score - a.score)[0];
  ok(S().winner === best.id, `the podium crowns the leader (${best.name}, ${best.score})`);
  ok(S().winner !== house?.id, 'the house MC can\'t win');
  ok(!screen.errors.length && phones.every((p) => !p.errors.length), 'no errors');
  phones[0].room.send('bf:again');
  await until(() => S().phase === 'lobby', 5000, 'lobby');
  ok(!S().players.some((p) => p.house) && S().players.every((p) => p.score === 0), 'back to the lobby: scores reset, house MC gone');
  for (const p of [...phones, screen, aud].filter(Boolean)) await p.room.leave();
}

await game({ names: ['Ana', 'Ben', 'Cy'], bots: 0, audience: true, family: false });
await game({ names: ['Dee', 'Eli'], bots: 3, audience: false, family: true });
console.log('\nALL PASSED');
process.exit(0);
