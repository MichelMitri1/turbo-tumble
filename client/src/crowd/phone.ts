import './crowd.css';
import { TcNet, errText } from './net';
import { avatarHtml, comicSvg, esc, logoHtml, money } from './art';
import { blankSetup, fillSetup, shuffled } from './content';
import { AV_HATS, TC_MAX_BOTS, TC_MAX_PLAYERS, TC_MAX_PUNCH, TC_MAX_WORD, TC_MAX_WORDS_EACH, TcMsg, type TcPlayer, type TcState } from './protocol';

/**
 * The phone: throw words in the pot, build jokes (setup → word → punchline), pick what to perform,
 * a teleprompter while you're on stage, voting, and topping somebody else's joke.
 */
const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
const buzz = (ms: number | number[]) => navigator.vibrate?.(ms);

interface Saved { code: string; name: string; avatar: number }
const saved = (): Saved | null => {
  try { return JSON.parse(sessionStorage.getItem('tc:seat') ?? 'null') as Saved | null; } catch { return null; }
};

/** This phone, across reconnects and name changes (shared by the party games). */
const pid = localStorage.getItem('party:pid') ?? (() => {
  const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  localStorage.setItem('party:pid', id);
  return id;
})();

let net = new TcNet();
let name = localStorage.getItem('tc:name') ?? localStorage.getItem('dw:name') ?? localStorage.getItem('party:name') ?? '';
let avatar = Number(localStorage.getItem('tc:avatar') ?? Math.floor(Math.random() * 8));
let code = (params.get('code') ?? saved()?.code ?? '').toUpperCase().slice(0, 4);
let viewKey = '';
let lastStage = '';
let error = '';
let leaving = false;
let reconnecting = 0;
// Joke-writing draft.
let draft: { slot: number; tpl: number | null; word: string | null; punch: string } | null = null;
let wordPage: string[] = [];
let topDraft = '';
let wordDraft = '';

document.querySelector('.backdrop')!.innerHTML = `<div class="sky"></div><div class="lights">${Array.from({ length: 12 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div><div class="river"></div><div class="grain"></div>`;
app.innerHTML = `<div class="ph"><div class="ph-top" id="top"></div><div class="ph-main" id="view"></div></div>`;
const top = document.getElementById('top')!;
const view = document.getElementById('view')!;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

const me = (s: TcState): TcPlayer | undefined => (net.you.me ? s.players.find((p) => p.id === net.you.me) : undefined);
const pl = (s: TcState, id: string | undefined) => s.players.find((p) => p.id === id);

function wire(n: TcNet): void {
  n.onState = () => draw();
  n.onYou = () => draw();
  n.onError = (m) => { error = m; viewKey = ''; draw(); };
  n.onClosed = (c, reason) => {
    if (leaving) return;
    if (c >= 4000 && c <= 4004) { error = reason ?? 'Disconnected.'; sessionStorage.removeItem('tc:seat'); viewKey = ''; return draw(); }
    void reconnect();
  };
}
wire(net);

async function reconnect(): Promise<void> {
  const s = saved();
  if (!s || reconnecting) return;
  reconnecting = 1;
  viewKey = '';
  draw();
  for (let i = 0; i < 25 && !net.room; i++) {
    try {
      net = new TcNet();
      wire(net);
      await net.join(s.code, { role: 'player', name: s.name, avatar: s.avatar, pid });
      break;
    } catch (e) {
      const m = errText(e);
      if (/No game with that code|already started|full/.test(m)) { error = m; sessionStorage.removeItem('tc:seat'); break; }
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  reconnecting = 0;
  viewKey = '';
  draw();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !net.room && saved()) void reconnect();
});

async function connect(create: boolean): Promise<void> {
  error = '';
  name = name.trim().slice(0, 14);
  if (!name) { error = 'Type your name first.'; viewKey = ''; return draw(); }
  if (!create && code.length !== 4) { error = 'The room code has 4 letters. It’s on the big screen.'; viewKey = ''; return draw(); }
  localStorage.setItem('tc:name', name);
  localStorage.setItem('party:name', name);
  localStorage.setItem('tc:avatar', String(avatar));
  view.innerHTML = `<h2 class="mt">Boarding…</h2>`;
  try {
    if (create) await net.create({ role: 'player', name, avatar, pid });
    else await net.join(code, { role: 'player', name, avatar, pid });
    code = net.state?.code ?? code;
    sessionStorage.setItem('tc:seat', JSON.stringify({ code: net.room!.roomId, name, avatar }));
  } catch (e) {
    error = errText(e);
  }
  viewKey = '';
  draw();
}

// ------------------------------------------------------------------ draw

function drawTop(s: TcState | null): void {
  const m = s ? me(s) : undefined;
  const k = m ? `${m.name}|${m.score}|${m.avatar}` : s ? 'logo' : '';
  if (top.dataset.k === k) return;
  top.dataset.k = k;
  top.innerHTML = m ? `${avatarHtml(m)}<b>${esc(m.name)}</b><span class="spacer"></span><span class="cash">${money(m.score)} pts</span>` : s ? logoHtml('small') : '';
}

/** Is it my turn at the mic, reading it myself? */
function myBeat(s: TcState, m: TcPlayer) {
  const b = s.phase === 'act' ? s.show?.beats[s.show.beat] : undefined;
  return b && b.performer === m.id ? b : undefined;
}

function draw(): void {
  const s = net.state;
  drawTop(s);
  if (!net.room || !s) {
    const key = `join|${reconnecting}|${error}|${avatar}`;
    if (key === viewKey) return;
    viewKey = key;
    return reconnecting ? void (view.innerHTML = `<h2 class="mt">Reconnecting…</h2><p class="lead">Hang on, finding your seat.</p>`) : joinView();
  }
  const m = me(s);
  if (!m) {
    const free = net.you.pending ? s.players.filter((p) => !p.bot && !p.connected) : [];
    const key = `seat|${net.you.pending}|${error}|${free.map((p) => p.id).join()}`;
    if (key !== viewKey) { viewKey = key; if (net.you.pending) seatView(free); else view.innerHTML = `<h2 class="mt">Boarding…</h2>`; }
    return;
  }
  const y = net.you;
  const stage = `${s.phase}|${s.round}|${s.show?.boutNo ?? ''}`;
  if (stage !== lastStage) {
    if (lastStage) buzz(25);
    lastStage = stage;
    viewKey = '';
    if (s.phase !== 'write') draft = null;
  }
  const b = myBeat(s, m);
  const key = [stage, error, m.done, m.vip,
    s.phase === 'lobby' ? JSON.stringify([s.players.map((p) => [p.id, p.name]), s.config, s.hasScreen]) : '',
    s.phase === 'words' ? JSON.stringify([y.myWords, s.words.length]) : '',
    s.phase === 'write' ? JSON.stringify([y.offers.map((o) => o.slot), draft && [draft.slot, draft.tpl, draft.word]]) : '',
    s.phase === 'pick' ? JSON.stringify([y.pickable, y.picked]) : '',
    s.phase === 'act' ? JSON.stringify([s.show?.beat, b?.host]) : '',
    s.phase === 'topWrite' ? JSON.stringify([!!y.top, y.top?.done]) : '',
  ].join('|');
  if (key !== viewKey) {
    viewKey = key;
    full(s, m);
  }
}

function msgView(icon: string, title: string, lead = '', extra = ''): void {
  view.innerHTML = `<div class="msg"><div class="icon">${icon}</div>${title ? `<h2>${title}</h2>` : ''}${lead ? `<p class="lead">${lead}</p>` : ''}${extra}</div>`;
}

function skipBtn(m: TcPlayer): string {
  return m.vip ? `<button class="btn ghost small" id="p-skip">Skip ▸</button>` : '';
}
view.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest('button');
  if (t?.id === 'p-skip') net.send(TcMsg.Skip);
});

function full(s: TcState, m: TcPlayer): void {
  switch (s.phase) {
    case 'lobby': return lobbyView(s, m);
    case 'intro': return msgView('🦜', 'Welcome aboard', 'Admiral Squawk is explaining the show. Watch the big screen.', skipBtn(m));
    case 'words': return wordsView(s, m);
    case 'write': return writeView(s, m);
    case 'roundIntro': return msgView(s.round === 3 ? '🏆' : '🎤', ['', 'Round One: Showtime', 'Round Two: Top That', 'The Grand Finale'][s.round] ?? '', s.round === 2 ? 'Same setup, two punchlines. The crowd picks the funnier one.' : s.round === 3 ? 'Pick your best joke of the night. Points are doubled.' : 'You’ll pick a joke, then perform it out loud. Look at the big screen.', skipBtn(m));
    case 'pick': return pickView(s, m);
    case 'act': return actView(s, m);
    case 'vote': return voteView(s, m);
    case 'result': {
      const sh = s.show!;
      const mine = sh.entries.findIndex((e) => e.performer === m.id);
      if (mine < 0) return msgView('👏', 'Results are in', 'Look at the big screen.', skipBtn(m));
      const e = sh.entries[mine]!;
      const won = sh.winners?.includes(mine);
      return msgView(won ? '🏆' : '🦗', won ? (sh.ovation ? 'Standing ovation!' : 'You killed!') : 'Tough crowd…', `${e.votes ?? 0} vote${e.votes === 1 ? '' : 's'} · +${money(e.points ?? 0)} points`, skipBtn(m));
    }
    case 'scores': {
      const rank = [...s.players].sort((a, b) => b.score - a.score).findIndex((p) => p.id === m.id) + 1;
      return msgView(avatarHtml(m, 'huge'), `You’re #${rank}`, `${money(m.score)} points so far.`, skipBtn(m));
    }
    case 'topWrite': return topView(s, m);
    case 'podium': {
      const w = pl(s, s.winner);
      const again = m.vip ? `<button class="btn gold" id="p-again">Another show</button>` : '';
      msgView(w ? avatarHtml(w, 'huge') : '🎤', w?.id === m.id ? 'You’re the funniest comic on the river!' : `${esc(w?.name ?? 'Nobody')} wins`, `You finished with ${money(m.score)} points.`, again);
      $('p-again')?.addEventListener('click', () => net.send(TcMsg.Again));
      return;
    }
  }
}

// ------------------------------------------------------------------ join + lobby

/** Joined mid-show: take over the seat of somebody who left (or your own, under another name). */
function seatView(free: TcPlayer[]): void {
  if (!free.length) msgView('🎟️', 'No empty seats', 'Everyone’s still aboard. You’ll board for the next show.', `<button class="btn ghost small" id="p-leave">Leave</button>`);
  else view.innerHTML = `<div class="msg"><div class="icon">🎟️</div><h2>The show’s on!</h2><p class="lead">Take an empty seat. You keep its jokes and points.</p>
      ${error ? `<div class="err">${esc(error)}</div>` : ''}
      <div class="opts">${free.map((p) => `<button class="opt seat" data-id="${p.id}">${avatarHtml(p, 'mini')}<b>${esc(p.name)}</b><span>${money(p.score)} pts</span></button>`).join('')}</div>
      <button class="btn ghost small" id="p-leave">Leave</button></div>`;
  for (const b of view.querySelectorAll<HTMLButtonElement>('.opt.seat')) {
    b.onclick = () => {
      error = '';
      const p = free.find((x) => x.id === b.dataset.id);
      if (!p) return;
      name = p.name;
      sessionStorage.setItem('tc:seat', JSON.stringify({ code: net.room!.roomId, name, avatar: p.avatar }));
      net.send(TcMsg.Claim, { id: p.id });
    };
  }
  $('p-leave')!.onclick = () => {
    leaving = true;
    net.leave();
    sessionStorage.removeItem('tc:seat');
    location.reload();
  };
}

function joinView(): void {
  view.innerHTML = `<div class="join">
    ${logoHtml('mid')}
    <label>Room code<input id="j-code" maxlength="4" autocomplete="off" autocapitalize="characters" value="${esc(code)}" placeholder="ABCD"/></label>
    <label>Your name<input id="j-name" maxlength="14" autocomplete="off" value="${esc(name)}" placeholder="Name"/></label>
    <div class="lbl">Pick your comic</div>
    <div class="avs">${AV_HATS.map((n, i) => `<button class="avb ${i === avatar ? 'on' : ''}" data-i="${i}" title="${n}">${comicSvg(i)}</button>`).join('')}</div>
    ${error ? `<div class="err">${esc(error)}</div>` : ''}
    <button class="btn gold" id="j-go">Come aboard</button>
    <button class="btn ghost small" id="j-new">Start a game without a screen</button>
  </div>`;
  const c = $<HTMLInputElement>('j-code')!, n = $<HTMLInputElement>('j-name')!;
  if (code.length === 4 && !name) n.focus();
  c.oninput = () => { code = c.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); c.value = code; };
  n.oninput = () => { name = n.value; };
  view.querySelectorAll<HTMLElement>('.avb').forEach((b) => (b.onclick = () => {
    avatar = Number(b.dataset.i);
    view.querySelectorAll('.avb').forEach((x) => x.classList.toggle('on', x === b));
  }));
  $('j-go')!.onclick = () => void connect(false);
  $('j-new')!.onclick = () => void connect(true);
}

function lobbyView(s: TcState, m: TcPlayer): void {
  const others = s.players.map((p) => `<span class="pp">${avatarHtml(p, 'mini')}${esc(p.name)}</span>`).join('');
  const humans = s.players.filter((p) => !p.bot).length;
  view.innerHTML = `<div class="lobbyph">
    <div class="bigw">${comicSvg(m.avatar)}</div>
    <h2>You’re aboard, ${esc(m.name)}!</h2>
    <p class="lead">${s.hasScreen ? 'Look at the big screen.' : `Room code <b class="code">${esc(s.code)}</b>. Friends can join from their phones.`}</p>
    <div class="plist">${others}</div>
    ${m.vip ? `<div class="vipbox">
      <div class="grp"><span>Bots</span><button id="b-less">−</button><b>${s.config.bots}</b><button id="b-more">+</button></div>
      <div class="grp"><span>Show</span><button id="b-short" class="${s.config.length === 'short' ? 'on' : ''}">Short</button><button id="b-long" class="${s.config.length === 'long' ? 'on' : ''}">Long</button></div>
      <div class="grp"><span>Jokes read by</span><button id="b-self" class="${s.config.hostReads ? '' : 'on'}">You</button><button id="b-host" class="${s.config.hostReads ? 'on' : ''}">The Admiral</button></div>
      <button class="btn gold" id="b-start" ${s.players.length >= 3 ? '' : 'disabled'}>${s.players.length >= 3 ? 'Cast off!' : 'Need 3+ comics (add bots)'}</button>
    </div>` : `<p class="lead small">Waiting for ${esc(s.players.find((p) => p.vip)?.name ?? 'the host')} to start the show.</p>`}
  </div>`;
  if (!m.vip) return;
  const cfg = (c: Partial<TcState['config']>) => net.send(TcMsg.Config, c);
  $('b-less')!.onclick = () => cfg({ bots: s.config.bots - 1 });
  $('b-more')!.onclick = () => cfg({ bots: Math.min(TC_MAX_BOTS, TC_MAX_PLAYERS - humans, s.config.bots + 1) });
  $('b-short')!.onclick = () => cfg({ length: 'short' });
  $('b-long')!.onclick = () => cfg({ length: 'long' });
  $('b-self')!.onclick = () => cfg({ hostReads: false });
  $('b-host')!.onclick = () => cfg({ hostReads: true });
  $('b-start')!.onclick = () => net.send(TcMsg.Start);
}

// ------------------------------------------------------------------ words

function wordsView(s: TcState, m: TcPlayer): void {
  const mine = net.you.myWords;
  const full = mine.length >= TC_MAX_WORDS_EACH;
  if (m.done) return msgView('🪣', 'In the pot!', `You added ${mine.length} word${mine.length === 1 ? '' : 's'}. Waiting for the others.`);
  view.innerHTML = `<div class="wordsph">
    <p class="kicker">The category is</p><h3 class="cat">${esc(s.category ?? '')}</h3>
    <form id="w-form" class="addrow"><input id="w-in" maxlength="${TC_MAX_WORD}" autocomplete="off" placeholder="${full ? 'That’s plenty!' : 'Type a word or two'}" ${full ? 'disabled' : ''} value="${esc(wordDraft)}"/><button class="btn gold small" ${full ? 'disabled' : ''}>Add</button></form>
    <div class="mywords">${mine.map((w) => `<button class="wchip" data-w="${esc(w)}">${esc(w)} <span>✕</span></button>`).join('') || '<p class="lead small">Up to 5 words. Tap one to take it back.</p>'}</div>
    <button class="btn" id="w-done" ${mine.length ? '' : 'disabled'}>I’m done</button>
    <p class="lead small">${s.words.length} in the pot so far</p>
  </div>`;
  const inp = $<HTMLInputElement>('w-in')!;
  inp.oninput = () => { wordDraft = inp.value; };
  if (!full) inp.focus();
  $('w-form')!.onsubmit = (e) => {
    e.preventDefault();
    const w = inp.value.trim();
    if (!w) return;
    if (s.words.some((x) => x.toLowerCase() === w.toLowerCase())) { inp.select(); inp.classList.add('shake'); setTimeout(() => inp.classList.remove('shake'), 400); return; }
    wordDraft = '';
    net.send(TcMsg.Word, { w });
  };
  view.querySelectorAll<HTMLElement>('.wchip').forEach((b) => (b.onclick = () => net.send(TcMsg.Word, { remove: b.dataset.w })));
  $('w-done')!.onclick = () => net.send(TcMsg.Done);
}

// ------------------------------------------------------------------ write

function writeView(s: TcState, m: TcPlayer): void {
  const y = net.you;
  const left = y.offers;
  const total = s.jokesEach;
  if (!left.length) return msgView('✍️', 'All written!', `${m.wrote} joke${m.wrote === 1 ? '' : 's'} ready. Waiting for the other writers.`);
  if (!draft || !left.some((o) => o.slot === draft!.slot)) { draft = { slot: left[0]!.slot, tpl: null, word: null, punch: '' }; wordPage = []; }
  const d = draft;
  const offer = left.find((o) => o.slot === d.slot)!;
  const no = total - left.length + 1;
  const head = `<p class="kicker">Joke ${no} of ${total}</p>`;
  if (d.tpl === null) {
    view.innerHTML = `<div class="writeph">${head}<h3>Pick a setup</h3>
      <div class="opts">${offer.tpls.map((t, i) => `<button class="opt" data-i="${i}">${esc(blankSetup(t))}</button>`).join('')}</div></div>`;
    view.querySelectorAll<HTMLElement>('.opt').forEach((b) => (b.onclick = () => { d.tpl = Number(b.dataset.i); draw(); }));
    return;
  }
  const tpl = offer.tpls[d.tpl]!;
  if (d.word === null) {
    if (!wordPage.length) wordPage = shuffled(s.words).slice(0, 6);
    view.innerHTML = `<div class="writeph">${head}<p class="setup-pv">${esc(blankSetup(tpl))}</p><h3>Pick a word from the pot</h3>
      <div class="wordgrid">${wordPage.map((w) => `<button class="wopt" data-w="${esc(w)}">${esc(w)}</button>`).join('')}</div>
      <div class="row2"><button class="btn ghost small" id="wr-back">◂ Setup</button><button class="btn ghost small" id="wr-more">🔀 Other words</button></div></div>`;
    view.querySelectorAll<HTMLElement>('.wopt').forEach((b) => (b.onclick = () => { d.word = b.dataset.w!; draw(); }));
    $('wr-back')!.onclick = () => { d.tpl = null; draw(); };
    $('wr-more')!.onclick = () => { wordPage = []; viewKey = ''; draw(); };
    return;
  }
  const setup = fillSetup(tpl, d.word);
  view.innerHTML = `<div class="writeph">${head}<div class="jokecard"><p class="setup">${esc(setup)}</p>
    <textarea id="wr-punch" maxlength="${TC_MAX_PUNCH}" rows="3" placeholder="Your punchline…">${esc(d.punch)}</textarea><small id="wr-n">${TC_MAX_PUNCH - d.punch.length}</small></div>
    <button class="btn gold" id="wr-go">Save joke</button>
    <div class="row2"><button class="btn ghost small" id="wr-back">◂ Word</button></div></div>`;
  const ta = $<HTMLTextAreaElement>('wr-punch')!;
  ta.focus();
  ta.oninput = () => { d.punch = ta.value; $('wr-n')!.textContent = String(TC_MAX_PUNCH - ta.value.length); };
  $('wr-back')!.onclick = () => { d.word = null; draw(); };
  $('wr-go')!.onclick = () => {
    const p = ta.value.trim();
    if (!p) return ta.focus();
    net.send(TcMsg.Write, { slot: d.slot, tpl: d.tpl, word: d.word, punch: p });
    draft = null;
    wordPage = [];
    buzz(30);
  };
}

// ------------------------------------------------------------------ pick / act / vote

function pickView(s: TcState, m: TcPlayer): void {
  const y = net.you;
  if (!y.pickable.length) return msgView('🎟️', 'You’re in the audience', 'Sit back. You’ll vote on this one.');
  if (y.picked || m.done) {
    const j = y.jokes.find((x) => x.id === y.picked);
    return msgView('🎤', 'Locked in', j ? `<i>${esc(j.setup)}</i>` : 'Waiting for the others.');
  }
  view.innerHTML = `<div class="writeph"><h3>${s.round === 3 ? 'Pick your best joke' : 'Pick a joke to perform'}</h3>
    <div class="opts">${y.jokes.filter((j) => y.pickable.includes(j.id)).map((j) => `<button class="opt joke" data-id="${j.id}"><span>${esc(j.setup)}</span><b>${esc(j.punch)}</b>${j.top ? '<em>topper</em>' : j.house ? '<em>house joke</em>' : ''}</button>`).join('')}</div></div>`;
  view.querySelectorAll<HTMLElement>('.opt').forEach((b) => (b.onclick = () => { net.send(TcMsg.Pick, { joke: b.dataset.id }); buzz(30); }));
}

function actView(s: TcState, m: TcPlayer): void {
  const sh = s.show!;
  const b = myBeat(s, m);
  const onStage = sh.entries.some((e) => e.performer === m.id);
  if (!b) return msgView(onStage ? '⏳' : '🍿', onStage ? 'You’re on next' : 'Showtime', onStage ? 'Get ready to perform.' : 'Watch the stage.');
  if (b.host) return msgView('🦜', 'The Admiral’s reading yours', 'Sit back and soak it up.');
  const e = sh.entries[b.entry]!;
  // The private copy of my own joke, so I can read ahead.
  const text = b.text || (b.kind === 'setup' ? e.setup : e.punch) || '';
  const isSetup = b.kind === 'setup';
  view.innerHTML = `<div class="prompter ${isSetup ? '' : 'punch'}">
    <p class="kicker">${isSetup ? 'Read this out loud' : 'Now the punchline!'}</p>
    <div class="tele">${esc(text)}</div>
    <button class="btn gold big" id="a-next">${isSetup ? 'Hit the punchline ▸' : '🎤 Done'}</button>
    <button class="btn ghost small" id="a-read">🦜 Let the Admiral read it</button>
  </div>`;
  $('a-next')!.onclick = () => { net.send(TcMsg.Next); ($('a-next') as HTMLButtonElement).disabled = true; };
  $('a-read')!.onclick = () => net.send(TcMsg.Read);
}

function voteView(s: TcState, m: TcPlayer): void {
  const sh = s.show!;
  const performers = new Set(sh.entries.map((e) => e.performer));
  const audience = s.players.filter((p) => !performers.has(p.id));
  const iVote = s.round === 3 || !audience.length || !performers.has(m.id);
  if (!iVote) return msgView('🎙️', 'The crowd is voting', 'Fingers crossed.');
  if (m.done) return msgView('🗳️', 'Vote in!', 'Waiting for the rest of the crowd.');
  const L = 'ABCDEFGH';
  view.innerHTML = `<div class="writeph"><h3>Which was funnier?</h3>
    ${sh.shared ? `<p class="setup-pv">${esc(sh.entries[0]?.setup ?? '')}</p>` : ''}
    <div class="opts">${sh.entries.map((e, k) => e.performer === m.id ? '' : `<button class="opt joke" data-k="${k}"><em class="ltr">${L[k]}</em>${sh.shared ? '' : `<span>${esc(e.setup ?? '')}</span>`}<b>${esc(e.punch ?? '')}</b></button>`).join('')}</div></div>`;
  view.querySelectorAll<HTMLElement>('.opt').forEach((b) => (b.onclick = () => { net.send(TcMsg.Vote, { entry: Number(b.dataset.k) }); buzz(30); }));
}

// ------------------------------------------------------------------ top that

function topView(_s: TcState, m: TcPlayer): void {
  const t = net.you.top;
  if (!t) return msgView('🎟️', 'Sit this one out', 'Nothing to top this time.');
  if (t.done || m.done) return msgView('✍️', 'Topper written!', 'Waiting for the others.');
  view.innerHTML = `<div class="writeph"><p class="kicker">Top ${esc(t.author)}’s joke</p>
    <div class="jokecard"><p class="setup">${esc(t.setup)}</p><p class="orig"><s>${esc(t.punch)}</s></p>
    <textarea id="t-punch" maxlength="${TC_MAX_PUNCH}" rows="3" placeholder="A funnier punchline…">${esc(topDraft)}</textarea><small id="t-n">${TC_MAX_PUNCH - topDraft.length}</small></div>
    <button class="btn gold" id="t-go">Top it!</button></div>`;
  const ta = $<HTMLTextAreaElement>('t-punch')!;
  ta.focus();
  ta.oninput = () => { topDraft = ta.value; $('t-n')!.textContent = String(TC_MAX_PUNCH - ta.value.length); };
  $('t-go')!.onclick = () => {
    const p = ta.value.trim();
    if (!p) return ta.focus();
    net.send(TcMsg.Top, { punch: p });
    topDraft = '';
    buzz(30);
  };
}

addEventListener('pagehide', () => { leaving = true; });
draw();
