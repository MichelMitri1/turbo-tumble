import './bars.css';
import { BfNet, errText } from './net';
import { avatarHtml, botSvg, esc, logoHtml, pts } from './art';
import { houseLine, suggestions, type Cat } from './content';
import { BF_MAX_BOTS, BF_MAX_LINE, BF_MAX_PLAYERS, BF_MAX_WORD, BOTS, BfMsg, REACTIONS, type BfPlayer, type BfState } from './protocol';

/**
 * The phone: pick your Beatbot, write two verses a round (fill the blank, then a rhyming line, with
 * Suggestions and Write for me), smash Fire / Boo while others rap, set off rooftop effects while
 * you wait, and vote. Late arrivals join the audience.
 */
const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
const buzz = (ms: number | number[]) => navigator.vibrate?.(ms);

interface Saved { code: string; name: string; avatar: number; audience?: boolean }
const saved = (): Saved | null => {
  try { return JSON.parse(sessionStorage.getItem('bf:seat') ?? 'null') as Saved | null; } catch { return null; }
};

let net = new BfNet();
let name = localStorage.getItem('bf:name') ?? localStorage.getItem('tc:name') ?? localStorage.getItem('party:name') ?? '';
let avatar = Number(localStorage.getItem('bf:avatar') ?? Math.floor(Math.random() * 8));
let code = (params.get('code') ?? saved()?.code ?? '').toUpperCase().slice(0, 4);
let viewKey = '';
let lastStage = '';
let error = '';
let canAudience = false;
let leaving = false;
let reconnecting = 0;
/** Verse drafts, kept while the phone redraws. */
const draft: Array<{ word: string; line: string; step: 0 | 1; sugg: string[] }> = [];
let draftRound = -1;
let verseOpen = 0;

document.querySelector('.backdrop')!.innerHTML = `<div class="sky"></div><div class="moon"></div><div class="haze"></div>`;
app.innerHTML = `<div class="ph"><div class="ph-top" id="top"></div><div class="ph-main" id="view"></div></div>`;
const top = document.getElementById('top')!;
const view = document.getElementById('view')!;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

const me = (s: BfState): BfPlayer | undefined => s.players.find((p) => !p.bot && p.name.toLowerCase() === name.toLowerCase());
const pl = (s: BfState, id: string | undefined) => s.players.find((p) => p.id === id);

function wire(n: BfNet): void {
  n.onState = () => draw();
  n.onYou = () => draw();
  n.onError = (m) => { error = m; viewKey = ''; draw(); };
  n.onClosed = (c, reason) => {
    if (leaving) return;
    if (c >= 4000 && c <= 4003) { error = reason ?? 'Disconnected.'; sessionStorage.removeItem('bf:seat'); viewKey = ''; return draw(); }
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
      net = new BfNet();
      wire(net);
      await net.join(s.code, s.audience ? { role: 'audience' } : { role: 'player', name: s.name, avatar: s.avatar });
      break;
    } catch (e) {
      const m = errText(e);
      if (/No game with that code|already started|full/.test(m)) { error = m; sessionStorage.removeItem('bf:seat'); break; }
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

async function connect(mode: 'join' | 'create' | 'audience'): Promise<void> {
  error = '';
  canAudience = false;
  name = name.trim().slice(0, 14);
  if (mode !== 'audience' && !name) { error = 'Type your name first.'; viewKey = ''; return draw(); }
  if (mode !== 'create' && code.length !== 4) { error = 'The room code has 4 letters. It’s on the big screen.'; viewKey = ''; return draw(); }
  localStorage.setItem('bf:name', name);
  localStorage.setItem('party:name', name);
  localStorage.setItem('bf:avatar', String(avatar));
  view.innerHTML = `<h2 class="mt">Plugging in…</h2>`;
  try {
    if (mode === 'create') await net.create({ role: 'player', name, avatar });
    else if (mode === 'audience') await net.join(code, { role: 'audience' });
    else await net.join(code, { role: 'player', name, avatar });
    code = net.state?.code ?? code;
    sessionStorage.setItem('bf:seat', JSON.stringify({ code: net.room!.roomId, name, avatar, audience: mode === 'audience' }));
  } catch (e) {
    error = errText(e);
    canAudience = /already started|full/i.test(error);
  }
  viewKey = '';
  draw();
}

// ------------------------------------------------------------------ draw

function drawTop(s: BfState | null): void {
  const m = s ? me(s) : undefined;
  const k = m ? `${m.name}|${m.score}|${m.avatar}` : s ? (net.you.audience ? 'aud' : 'logo') : '';
  if (top.dataset.k === k) return;
  top.dataset.k = k;
  top.innerHTML = m ? `${avatarHtml(m)}<b>${esc(m.name)}</b><span class="spacer"></span><span class="cash">${pts(m.score)}</span>`
    : s ? `${logoHtml('small')}${net.you.audience ? '<span class="spacer"></span><span class="cash">👥 Audience</span>' : ''}` : '';
}

function draw(): void {
  const s = net.state;
  drawTop(s);
  if (!net.room || !s) {
    const key = `join|${reconnecting}|${error}|${avatar}|${canAudience}`;
    if (key === viewKey) return;
    viewKey = key;
    return reconnecting ? void (view.innerHTML = `<h2 class="mt">Reconnecting…</h2><p class="lead">Hang on, finding your spot.</p>`) : joinView();
  }
  const y = net.you;
  const m = me(s);
  if (!m && !y.audience) return void (view.innerHTML = `<h2 class="mt">Watching</h2>`);
  const stage = `${s.phase}|${s.round}|${s.show?.no ?? ''}|${s.phase === 'rap' ? s.show?.turn : ''}`;
  if (stage !== lastStage) {
    if (lastStage) buzz(25);
    lastStage = stage;
    viewKey = '';
  }
  const key = [stage, error, m?.done, m?.vip, y.voted,
    s.phase === 'lobby' ? JSON.stringify([s.players.map((p) => [p.id, p.name]), s.config, s.hasScreen]) : '',
    s.phase === 'write' ? JSON.stringify([y.verses.map((v) => v.done), verseOpen, draft.map((d) => [d.step, d.sugg])]) : '',
  ].join('|');
  if (key !== viewKey) {
    viewKey = key;
    if (m) full(s, m);
    else audienceView(s);
  }
}

function msgView(icon: string, title: string, lead = '', extra = ''): void {
  view.innerHTML = `<div class="msg"><div class="icon">${icon}</div>${title ? `<h2>${title}</h2>` : ''}${lead ? `<p class="lead">${lead}</p>` : ''}${extra}</div>`;
}

function skipBtn(m: BfPlayer): string {
  return m.vip ? `<button class="btn ghost small" id="p-skip">Skip ▸</button>` : '';
}

/** The seven reaction buttons: effects on the big screen. */
function padHtml(): string {
  return `<div class="pad">${REACTIONS.map((r) => `<button class="rx" data-k="${r.k}" title="${r.label}"><span>${r.icon}</span><small>${r.label}</small></button>`).join('')}</div>`;
}

view.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest('button');
  if (!t) return;
  if (t.id === 'p-skip') net.send(BfMsg.Skip);
  if (t.classList.contains('rx')) { net.send(BfMsg.React, { k: t.dataset.k }); buzz(15); t.classList.remove('hit'); void t.offsetWidth; t.classList.add('hit'); }
  if (t.dataset.cheer) { net.send(BfMsg.Cheer, { up: t.dataset.cheer === 'up' }); buzz(12); t.classList.remove('hit'); void t.offsetWidth; t.classList.add('hit'); }
  if (t.dataset.side) { net.send(BfMsg.Vote, { side: Number(t.dataset.side) }); buzz(30); }
});

function full(s: BfState, m: BfPlayer): void {
  const sh = s.show;
  const inBattle = !!sh && sh.battle.raps.some((r) => r.by === m.id);
  switch (s.phase) {
    case 'lobby': return lobbyView(s, m);
    case 'intro': return msgView('📺', 'Welcome to the rooftop', 'DJ Static is explaining the rules. Watch the big screen.', skipBtn(m) + padHtml());
    case 'roundIntro': {
      const opp = pl(s, net.you.opponent);
      return msgView(avatarHtml(m, 'huge'), s.round === 3 ? 'Final round!' : `Round ${s.round}`, opp ? `You’re battling <b>${esc(opp.name)}</b>${opp.house ? ' (the house MC)' : ''}.` : '', skipBtn(m) + padHtml());
    }
    case 'write': return writeView(s);
    case 'battleIntro':
      return inBattle ? msgView('🎤', 'You’re up!', 'Your robot is about to rap your bars. Watch the big screen.', skipBtn(m))
        : msgView('🍿', 'Battle time', `${esc(pl(s, sh!.battle.raps[0].by)?.name ?? '')} vs ${esc(pl(s, sh!.battle.raps[1].by)?.name ?? '')}. Get your thumbs ready.`, skipBtn(m) + padHtml());
    case 'rap': {
      if (inBattle) {
        const mine = sh!.battle.raps[sh!.turn]!.by === m.id;
        return msgView(mine ? '🎤' : '👀', mine ? 'Your robot is rapping!' : 'Your opponent is rapping', mine ? 'Soak it up.' : 'Stay cool. You can’t cheer in your own battle.');
      }
      return cheerView(s);
    }
    case 'vote': {
      if (inBattle) return msgView('🗳️', 'The room is voting', 'Fingers crossed.');
      if (net.you.voted !== undefined) return msgView('✅', 'Vote in!', 'Waiting for the others.', padHtml());
      return voteView(s);
    }
    case 'result': {
      const res = sh?.result;
      const k = sh?.battle.raps.findIndex((r) => r.by === m.id) ?? -1;
      if (!res || k < 0) return msgView('🏁', 'Results are in', 'Look at the big screen.', skipBtn(m) + padHtml());
      const sum = res.points[k]! + res.cheerBonus[k]! + res.winBonus[k]!;
      return msgView(res.winner === k ? '👑' : '🫠', res.winner === k ? 'You won the battle!' : 'You lost this one', `${res.votes[k]} vote${res.votes[k] === 1 ? '' : 's'} · +${pts(sum)} points`, skipBtn(m));
    }
    case 'scores': {
      const rank = s.players.filter((p) => !p.house).sort((a, b) => b.score - a.score).findIndex((p) => p.id === m.id) + 1;
      return msgView(avatarHtml(m, 'huge'), `You’re #${rank}`, `${pts(m.score)} points so far.`, skipBtn(m) + padHtml());
    }
    case 'podium': {
      const w = pl(s, s.winner);
      const again = m.vip ? `<button class="btn hot" id="p-again">Another battle</button>` : '';
      msgView(w ? avatarHtml(w, 'huge') : '🎤', w?.id === m.id ? 'You’re the champion of the rooftop!' : `${esc(w?.name ?? 'Nobody')} wins`, `You finished with ${pts(m.score)} points.`, again + padHtml());
      $('p-again')?.addEventListener('click', () => net.send(BfMsg.Again));
      return;
    }
  }
}

function audienceView(s: BfState): void {
  switch (s.phase) {
    case 'rap': return cheerView(s);
    case 'vote':
      if (net.you.voted !== undefined) return msgView('✅', 'Vote in!', 'The audience counts as one big vote.', padHtml());
      return voteView(s);
    default:
      return msgView('👥', 'You’re in the audience', s.phase === 'lobby' ? 'The battle starts soon.' : 'Cheer the raps, vote for the better bars, and set off effects on the big screen.', s.phase === 'lobby' ? '' : padHtml());
  }
}

// ------------------------------------------------------------------ join + lobby

function joinView(): void {
  view.innerHTML = `<div class="join">
    ${logoHtml('mid')}
    <label>Room code<input id="j-code" maxlength="4" autocomplete="off" autocapitalize="characters" value="${esc(code)}" placeholder="ABCD"/></label>
    <label>Your name<input id="j-name" maxlength="14" autocomplete="off" value="${esc(name)}" placeholder="Name"/></label>
    <div class="lbl">Pick your robot</div>
    <div class="avs">${BOTS.map((b, i) => `<button class="avb ${i === avatar ? 'on' : ''}" data-i="${i}" title="${b.name}">${botSvg(i)}</button>`).join('')}</div>
    ${error ? `<div class="err">${esc(error)}</div>` : ''}
    ${canAudience ? `<button class="btn hot" id="j-aud">👥 Join the audience</button>` : ''}
    <button class="btn hot" id="j-go">Let’s battle</button>
    <button class="btn ghost small" id="j-watch">Join the audience</button>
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
  $('j-go')!.onclick = () => void connect('join');
  $('j-new')!.onclick = () => void connect('create');
  $('j-watch')!.onclick = () => void connect('audience');
  $('j-aud')?.addEventListener('click', () => void connect('audience'));
}

function lobbyView(s: BfState, m: BfPlayer): void {
  const others = s.players.map((p) => `<span class="pp">${avatarHtml(p, 'mini')}${esc(p.name)}</span>`).join('');
  const humans = s.players.filter((p) => !p.bot).length;
  view.innerHTML = `<div class="lobbyph">
    <div class="bigw">${botSvg(m.avatar, true)}</div>
    <h2>You’re in, ${esc(m.name)}!</h2>
    <p class="lead">${s.hasScreen ? 'Look at the big screen.' : `Room code <b class="code">${esc(s.code)}</b>. Friends can join from their phones.`}</p>
    <div class="plist">${others}</div>
    ${m.vip ? `<div class="vipbox">
      <div class="grp"><span>Bots</span><button id="b-less">−</button><b>${s.config.bots}</b><button id="b-more">+</button></div>
      <div class="grp"><span>Family friendly</span><button id="b-fam" class="${s.config.family ? 'on' : ''}">${s.config.family ? 'On' : 'Off'}</button></div>
      <div class="grp"><span>Extended timers</span><button id="b-ext" class="${s.config.extended ? 'on' : ''}">${s.config.extended ? 'On' : 'Off'}</button></div>
      <button class="btn hot" id="b-start" ${s.players.length >= 3 ? '' : 'disabled'}>${s.players.length >= 3 ? 'Start the battle!' : 'Need 3+ rappers (add bots)'}</button>
    </div>` : `<p class="lead small">Waiting for ${esc(s.players.find((p) => p.vip)?.name ?? 'the host')} to start.</p>`}
  </div>`;
  if (!m.vip) return;
  const cfg = (c: Partial<BfState['config']>) => net.send(BfMsg.Config, c);
  $('b-less')!.onclick = () => cfg({ bots: s.config.bots - 1 });
  $('b-more')!.onclick = () => cfg({ bots: Math.min(BF_MAX_BOTS, BF_MAX_PLAYERS - humans, s.config.bots + 1) });
  $('b-fam')!.onclick = () => cfg({ family: !s.config.family });
  $('b-ext')!.onclick = () => cfg({ extended: !s.config.extended });
  $('b-start')!.onclick = () => net.send(BfMsg.Start);
}

// ------------------------------------------------------------------ write

function writeView(s: BfState): void {
  const y = net.you;
  if (draftRound !== s.round) {
    draftRound = s.round;
    draft.length = 0;
    verseOpen = 0;
  }
  y.verses.forEach((v, i) => { draft[i] ??= { word: '', line: '', step: 0, sugg: [] }; void v; });
  const left = y.verses.map((v, i) => (v.done ? -1 : i)).filter((i) => i >= 0);
  if (!left.length) return msgView('🔒', 'Bars locked in!', 'Waiting for the other rappers. Smash some buttons:', padHtml());
  if (!left.includes(verseOpen)) verseOpen = left[0]!;
  const i = verseOpen;
  const v = y.verses[i]!;
  const d = draft[i]!;
  const opp = pl(s, y.opponent);
  const head = `<p class="kicker">Verse ${i + 1} of ${y.verses.length}${opp ? ` · vs ${esc(opp.name)}` : ''}</p>`;
  if (d.step === 0) {
    view.innerHTML = `<div class="writeph">${head}
      <div class="barcard"><p class="la">${esc(v.a)} <span class="blank">${d.word ? esc(d.word) : '_____'}</span></p></div>
      <h3>Fill in ${esc(v.kind)}</h3>
      <form id="w-form" class="addrow"><input id="w-word" maxlength="${BF_MAX_WORD}" autocomplete="off" placeholder="${esc(v.kind)}" value="${esc(d.word)}"/><button class="btn hot small">Next ▸</button></form>
      ${d.sugg.length ? `<div class="sugg">${d.sugg.map((w) => `<button class="chipb" data-w="${esc(w)}">${esc(w)}</button>`).join('')}</div>` : ''}
      <button class="btn ghost small" id="w-sugg">💡 Suggestions</button>
    </div>`;
    const inp = $<HTMLInputElement>('w-word')!;
    inp.oninput = () => { d.word = inp.value; view.querySelector('.blank')!.textContent = inp.value || '_____'; };
    if (!d.sugg.length) inp.focus();
    $('w-form')!.onsubmit = (e) => {
      e.preventDefault();
      const w = inp.value.trim();
      if (!w) { inp.classList.add('shake'); setTimeout(() => inp.classList.remove('shake'), 400); return; }
      d.word = w;
      d.step = 1;
      viewKey = '';
      draw();
    };
    $('w-sugg')!.onclick = () => { d.sugg = suggestions(v.cat as Cat, 3); viewKey = ''; draw(); };
    view.querySelectorAll<HTMLElement>('.chipb').forEach((b) => (b.onclick = () => { d.word = b.dataset.w!; d.step = 1; viewKey = ''; draw(); }));
    return;
  }
  view.innerHTML = `<div class="writeph">${head}
    <div class="barcard"><p class="la">${esc(v.a)} <b class="fill">${esc(d.word)}</b></p>
    <textarea id="w-line" maxlength="${BF_MAX_LINE}" rows="3" placeholder="A line that rhymes with “${esc(d.word)}”">${esc(d.line)}</textarea><small id="w-n">${BF_MAX_LINE - d.line.length}</small></div>
    <button class="btn hot" id="w-go">${left.length > 1 ? 'Next verse ▸' : 'Lock in my bars 🔒'}</button>
    <div class="row2"><button class="btn ghost small" id="w-back">◂ Change word</button><button class="btn ghost small" id="w-me">🎲 Write for me</button></div>
  </div>`;
  const ta = $<HTMLTextAreaElement>('w-line')!;
  ta.focus();
  ta.oninput = () => { d.line = ta.value; $('w-n')!.textContent = String(BF_MAX_LINE - ta.value.length); };
  $('w-back')!.onclick = () => { d.step = 0; viewKey = ''; draw(); };
  $('w-me')!.onclick = () => { d.line = houseLine(); ta.value = d.line; $('w-n')!.textContent = String(BF_MAX_LINE - d.line.length); };
  $('w-go')!.onclick = () => {
    const line = ta.value.trim();
    if (!line) return ta.focus();
    net.send(BfMsg.Write, { verse: i, word: d.word, line });
    v.done = true;
    verseOpen = left.find((k) => k !== i) ?? i;
    buzz(30);
    viewKey = '';
    draw();
  };
}

// ------------------------------------------------------------------ cheer + vote

function cheerView(s: BfState): void {
  const sh = s.show!;
  const who = pl(s, sh.battle.raps[sh.turn]!.by);
  view.innerHTML = `<div class="cheer">
    <p class="kicker">${esc(who?.name ?? '')} is rapping</p>
    <div class="cbtns"><button class="cb up" data-cheer="up"><span>🔥</span>FIRE</button><button class="cb down" data-cheer="down"><span>👎</span>BOO</button></div>
    <p class="lead small">Smash it as much as you like.</p>
    ${padHtml()}
  </div>`;
}

function voteView(s: BfState): void {
  const sh = s.show!;
  view.innerHTML = `<div class="writeph"><h3>Who had the better bars?</h3>
    <div class="opts">${sh.battle.raps.map((r, k) => `<button class="opt rapopt" data-side="${k}"><div class="by">${avatarHtml(pl(s, r.by), 'mini')}<b>${esc(pl(s, r.by)?.name ?? '')}</b></div>${r.verses.map((v) => `<span>${esc(v.a)} <b>${esc(v.word)}</b></span><span>${esc(v.b)}</span>`).join('')}</button>`).join('')}</div></div>`;
}

addEventListener('pagehide', () => { leaving = true; });
draw();
