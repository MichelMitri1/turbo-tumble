import './press.css';
import { PressNet, errText } from './net';
import { avatarSvg } from './avatar';
import { clayTitle, hostSvg, logoHtml } from './clay';
import { STOCK_LINES } from './prompts';
import { PP_MAX_ANSWER, PP_MAX_BOTS, PP_MAX_PLAYERS, PP_MIN_PLAYERS, PpMsg, ROUND_NAMES, STAMP_NAMES, type PpPlayer, type PpState } from './protocol';

/**
 * The phone: join with the code, write answers, vote, hand out stamps. It also shows the results,
 * so a group without a big screen (or friends playing online) can play on phones alone.
 * A phone that sleeps or reloads rejoins its seat by name.
 */
const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const buzz = (ms: number | number[]) => navigator.vibrate?.(ms);

interface Saved { code: string; name: string; avatar: number }
const saved = (): Saved | null => {
  try { return JSON.parse(sessionStorage.getItem('pp:seat') ?? 'null') as Saved | null; } catch { return null; }
};

let net = new PressNet();
let name = localStorage.getItem('pp:name') ?? localStorage.getItem('party:name') ?? '';
let avatar = Number(localStorage.getItem('pp:avatar') ?? Math.floor(Math.random() * 8));
let code = (params.get('code') ?? saved()?.code ?? '').toUpperCase().slice(0, 4);
let viewKey = '';
let lastStage = '';
let error = '';
let leaving = false;
let reconnecting = 0;
/** This game's picks (local, for highlighting). */
let myVote: 'a' | 'b' | null = null;
let medals: string[] = [];
let lifelineUsed = false;

app.innerHTML = `<div class="ph"><div class="ph-top" id="top"></div><div class="ph-main" id="view"></div></div>`;
const top = document.getElementById('top')!;
const view = document.getElementById('view')!;

const me = (s: PpState): PpPlayer | undefined => s.players.find((p) => !p.bot && p.name.toLowerCase() === name.toLowerCase());

function wire(n: PressNet): void {
  n.onState = () => draw();
  n.onYou = () => draw();
  n.onError = (m) => { error = m; viewKey = ''; draw(); };
  n.onClosed = (c, reason) => {
    if (leaving) return;
    if (c === 4000 || c === 4001 || c === 4002 || c === 4003) { error = reason ?? 'Disconnected.'; sessionStorage.removeItem('pp:seat'); viewKey = ''; return draw(); }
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
      net = new PressNet();
      wire(net);
      await net.join(s.code, { role: 'player', name: s.name, avatar: s.avatar });
      break;
    } catch (e) {
      const m = errText(e);
      if (/No game with that code|already started|full/.test(m)) { error = m; sessionStorage.removeItem('pp:seat'); break; }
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
  if (!create && code.length !== 4) { error = 'The room code has 4 letters — it’s on the big screen.'; viewKey = ''; return draw(); }
  localStorage.setItem('pp:name', name);
  localStorage.setItem('party:name', name);
  localStorage.setItem('pp:avatar', String(avatar));
  view.innerHTML = `<h2 style="margin-top:40px">Joining…</h2>`;
  try {
    if (create) await net.create({ role: 'player', name, avatar });
    else await net.join(code, { role: 'player', name, avatar });
    code = net.state?.code ?? code;
    sessionStorage.setItem('pp:seat', JSON.stringify({ code: net.room!.roomId, name, avatar }));
  } catch (e) {
    error = errText(e);
  }
  viewKey = '';
  draw();
}

// ------------------------------------------------------------------ draw

function draw(): void {
  const s = net.state;
  drawTop(s);
  if (!net.room || !s) {
    const key = `join|${reconnecting}|${error}`;
    if (key === viewKey) return;
    viewKey = key;
    return reconnecting ? void (view.innerHTML = `<h2 style="margin-top:40px">Reconnecting…</h2><p class="lead">Hang on, finding your seat.</p>`) : joinView();
  }
  const m = me(s);
  const you = net.you;
  const pending = you.prompts.find((p) => !p.answered);
  const key = [s.phase, s.round, s.matchup?.idx ?? '', pending?.pid ?? 'x', you.voted ? 1 : 0, s.phase === 'lobby' ? JSON.stringify([s.players, s.config, s.hasScreen]) : '', error].join('|');
  if (key === viewKey) return void liveBits(s);
  viewKey = key;
  const stage = `${s.phase}|${s.round}|${s.matchup?.idx ?? ''}`;
  if (stage !== lastStage) {
    if (lastStage) buzz(30);
    lastStage = stage;
    myVote = null;
    medals = [];
    if (error && s.phase !== 'lobby') error = '';
    if (s.phase === 'lobby') lifelineUsed = false;
  }
  switch (s.phase) {
    case 'lobby': return lobbyView(s, m);
    case 'intro': return introView(s);
    case 'write':
    case 'final-write': return writeView(s);
    case 'vote': return voteView(s, m);
    case 'reveal': return revealView(s, m);
    case 'scores': return scoresView(s, m, false);
    case 'final-vote': return stampView(s);
    case 'final-reveal': return finalView(s, m);
    case 'podium': return scoresView(s, m, true);
  }
}

function drawTop(s: PpState | null): void {
  const m = s ? me(s) : undefined;
  top.innerHTML = `${logoHtml('tiny')}${s && s.deadline ? `<div class="tm" id="tm"></div>` : ''}${m ? `<div class="me"><div class="av">${avatarSvg(m.avatar)}</div><span class="sc">${m.score.toLocaleString()}</span></div>` : ''}`;
  tick();
}

function tick(): void {
  const el = document.getElementById('tm');
  if (!el) return;
  const sec = Math.ceil(net.remaining() / 1000);
  el.textContent = `${sec}s`;
  el.classList.toggle('urgent', sec <= 10);
}
setInterval(tick, 250);

/** Small updates that shouldn't rebuild the view (and wipe what you're typing). */
function liveBits(s: PpState): void {
  const mini = document.getElementById('mini');
  if (mini) mini.innerHTML = miniList(s);
}

function miniList(s: PpState): string {
  const voting = s.phase === 'vote';
  return s.players
    .filter((p) => !voting || s.matchup?.voters.includes(p.id))
    .map((p) => `<span class="${p.done ? 'done' : ''}"><span class="av">${avatarSvg(p.avatar)}</span>${esc(p.name)}</span>`)
    .join('');
}

const errBox = () => (error ? `<div class="err">${esc(error)}</div>` : '');

// ---- join

function joinView(): void {
  view.innerHTML = `
    ${logoHtml('mid')}
    ${errBox()}
    <div class="field"><label for="code">Room code</label><input id="code" class="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(code)}" placeholder="ABCD"/></div>
    <div class="field"><label for="name">Your name</label><input id="name" maxlength="14" autocomplete="nickname" value="${esc(name)}" placeholder="Name"/></div>
    <div class="field"><label>Pick your lump</label><div class="picker">${Array.from({ length: 8 }, (_, i) => `<button data-a="${i}" class="${i === avatar ? 'on' : ''}" aria-label="Avatar ${i + 1}">${avatarSvg(i)}</button>`).join('')}</div></div>
    <button class="btn pink" id="join">Join game</button>
    <button class="btn paper small" id="create" style="font-size:17px">Start a new game from this phone</button>
    <p class="foot">Got a TV or laptop? Open <b>${esc(location.host)}/punchline-press</b> on it to show the game big.</p>`;
  const codeIn = document.getElementById('code') as HTMLInputElement;
  const nameIn = document.getElementById('name') as HTMLInputElement;
  codeIn.oninput = () => { code = codeIn.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); codeIn.value = code; };
  nameIn.oninput = () => { name = nameIn.value; };
  view.querySelectorAll<HTMLButtonElement>('.picker button').forEach((b) => (b.onclick = () => {
    avatar = Number(b.dataset.a);
    view.querySelectorAll('.picker button').forEach((x) => x.classList.toggle('on', x === b));
  }));
  document.getElementById('join')!.onclick = () => void connect(false);
  document.getElementById('create')!.onclick = () => void connect(true);
  if (code.length === 4 && !name) nameIn.focus();
  (code ? nameIn : codeIn).focus({ preventScroll: true });
}

// ---- lobby

function lobbyView(s: PpState, m: PpPlayer | undefined): void {
  const vip = s.players.find((p) => p.vip);
  const humans = s.players.filter((p) => !p.bot).length;
  const canStart = s.players.length >= PP_MIN_PLAYERS;
  view.innerHTML = `
    <div class="big-av drop">${avatarSvg(m?.avatar ?? avatar, 'bob')}</div>
    <h2>You’re in, ${esc(m?.name ?? name)}!</h2>
    ${errBox()}
    ${m?.vip ? `<div class="panel">
      <div class="line">Bots <span class="stepper"><button class="btn small paper" id="bot-" ${s.config.bots <= 0 ? 'disabled' : ''}>−</button><b>${s.config.bots}</b><button class="btn small paper" id="bot+" ${s.config.bots >= PP_MAX_BOTS || humans + s.config.bots >= PP_MAX_PLAYERS ? 'disabled' : ''}>+</button></span></div>
      <div class="line">Writing time <select id="wt">${[45, 60, 75, 90, 120].map((t) => `<option value="${t}" ${t === s.config.writeTime ? 'selected' : ''}>${t} seconds</option>`).join('')}</select></div>
      ${s.smartAvailable ? `<label class="line toggle">Bots write with Claude <input type="checkbox" id="smart" ${s.config.smartBots ? 'checked' : ''}/></label>` : ''}
      <button class="btn pink" id="start" ${canStart ? '' : 'disabled'}>Everybody’s in</button>
      ${canStart ? '' : `<p class="foot">You need ${PP_MIN_PLAYERS} players. Add bots or wait for friends.</p>`}
    </div>` : `<p class="lead">Waiting for ${esc(vip?.name ?? 'the VIP')} to start the game.</p>`}
    <p class="lead">Room code <b style="font-family:var(--display);color:var(--yellow);letter-spacing:.1em">${esc(s.code)}</b></p>
    <div class="mini" id="mini">${miniList(s)}</div>
    ${s.hasScreen ? '' : `<p class="foot">No big screen? No problem: everything shows up on phones too. To show it on a TV or laptop, open <b>${esc(location.host)}/punchline-press/?code=${esc(s.code)}</b></p>`}`;
  if (!m?.vip) return;
  document.getElementById('bot-')!.onclick = () => net.send(PpMsg.Config, { bots: s.config.bots - 1 });
  document.getElementById('bot+')!.onclick = () => net.send(PpMsg.Config, { bots: s.config.bots + 1 });
  (document.getElementById('wt') as HTMLSelectElement).onchange = (e) => net.send(PpMsg.Config, { writeTime: Number((e.target as HTMLSelectElement).value) });
  const smart = document.getElementById('smart') as HTMLInputElement | null;
  if (smart) smart.onchange = () => net.send(PpMsg.Config, { smartBots: smart.checked });
  document.getElementById('start')!.onclick = () => { error = ''; net.send(PpMsg.Start); };
}

function introView(s: PpState): void {
  view.innerHTML = `<div style="margin-top:12vh;text-align:center">
    <p class="lead">${s.round === 3 ? 'Final round' : `Round ${s.round} of 3`}</p>
    ${hostSvg()}
    <h1 class="ink print" style="font-size:58px">${clayTitle(esc(ROUND_NAMES[s.round] ?? ''), s.round)}</h1>
    <p class="lead">${s.round === 3 ? 'Everyone answers the same prompt.' : s.round === 2 ? 'Double points!' : 'Two prompts are coming to your phone.'}</p>
  </div>`;
}

// ---- writing

function writeView(s: PpState): void {
  const ps = net.you.prompts;
  const p = ps.find((x) => !x.answered);
  if (!p) {
    view.innerHTML = `${hostSvg()}<div class="bigstamp"><span class="stamp thunk">Inked!</span></div>
      <p class="lead">Your answers are in. Look up at the screen while everyone else finishes.</p>
      <div class="mini" id="mini">${miniList(s)}</div>`;
    return;
  }
  const n = ps.indexOf(p) + 1;
  view.innerHTML = `
    ${ps.length > 1 ? `<div class="count">Prompt ${n} of ${ps.length}</div>` : ''}
    <div class="slip-wrap drop"><div class="slip card-prompt">${esc(p.text)}</div></div>
    <div class="field"><textarea id="ans" maxlength="${PP_MAX_ANSWER}" placeholder="Your answer" enterkeyhint="send" autocapitalize="sentences"></textarea><div class="lim" id="lim">${PP_MAX_ANSWER}</div></div>
    <button class="btn pink" id="send" disabled>Send it to the press</button>
    ${lifelineUsed ? '' : `<button class="btn paper small" id="life" style="font-size:16px">Stuck? Borrow a line (once per game)</button>`}`;
  const ta = document.getElementById('ans') as HTMLTextAreaElement;
  const send = document.getElementById('send') as HTMLButtonElement;
  const upd = () => {
    document.getElementById('lim')!.textContent = String(PP_MAX_ANSWER - ta.value.length);
    send.disabled = !ta.value.trim();
  };
  ta.oninput = upd;
  ta.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!send.disabled) send.click(); } };
  send.onclick = () => {
    send.disabled = true;
    buzz(20);
    net.send(PpMsg.Answer, { pid: p.pid, text: ta.value });
  };
  const life = document.getElementById('life');
  if (life) life.onclick = () => {
    lifelineUsed = true;
    ta.value = STOCK_LINES[Math.floor(Math.random() * STOCK_LINES.length)]!;
    life.remove();
    upd();
  };
  ta.focus({ preventScroll: true });
}

// ---- voting

function voteView(s: PpState, m: PpPlayer | undefined): void {
  const mu = s.matchup!;
  const voter = !!m && mu.voters.includes(m.id);
  const voted = !!net.you.voted;
  view.innerHTML = `
    <div class="count">Head-to-head ${mu.idx + 1} of ${mu.total}</div>
    <div class="slip-wrap"><div class="slip card-prompt">${esc(mu.prompt)}</div></div>
    <p class="lead">${!voter ? 'One of these is yours! Sit back and look innocent.' : voted ? 'Stamped! Watch the screen.' : 'Which is funnier? Tap to stamp it.'}</p>
    ${(['a', 'b'] as const).map((k) => `<button class="choice ${myVote === k ? 'picked' : ''}" data-k="${k}" ${!voter || voted ? 'disabled' : ''}>${esc(mu[k].text)}${myVote === k ? '<span class="stamp tag thunk">Stamped</span>' : ''}</button>`).join('')}
    ${voter ? '' : `<div class="mini" id="mini">${miniList(s)}</div>`}`;
  if (!voter || voted) return;
  view.querySelectorAll<HTMLButtonElement>('.choice').forEach((b) => (b.onclick = () => {
    myVote = b.dataset.k as 'a' | 'b';
    buzz(40);
    net.send(PpMsg.Vote, { pick: myVote });
    viewKey = '';
    net.you = { ...net.you, voted: true };
    draw();
  }));
}

function revealView(s: PpState, m: PpPlayer | undefined): void {
  const mu = s.matchup!;
  const r = mu.result;
  const word = r?.special === 'shutout' ? 'Shutout!' : r?.special === 'copycats' ? 'Copycats!' : r?.special === 'forfeit' ? 'Forfeit!' : r?.outcome === 'tie' ? 'Tie!' : '';
  view.innerHTML = `
    <div class="slip-wrap"><div class="slip card-prompt">${esc(mu.prompt)}</div></div>
    ${word ? `<div class="bigstamp"><span class="stamp thunk">${word}</span></div>` : ''}
    ${(['a', 'b'] as const).map((k) => {
      const p = s.players.find((x) => x.id === mu[k].id);
      const votes = k === 'a' ? r?.votesA.length ?? 0 : r?.votesB.length ?? 0;
      const pts = k === 'a' ? r?.pointsA ?? 0 : r?.pointsB ?? 0;
      return `<div class="res ${r?.outcome === k ? 'win' : ''}"><div class="av">${avatarSvg(p?.avatar ?? 0)}</div><div class="t">${mu[k].text ? esc(mu[k].text) : '<em>No answer</em>'}<small>${esc(p?.name ?? '?')}${p && m && p.id === m.id ? ' (you)' : ''}</small></div><div class="n">${votes} vote${votes === 1 ? '' : 's'}<small>${pts ? `+${pts.toLocaleString()}` : ''}</small></div></div>`;
    }).join('')}`;
  if (m && (mu.a.id === m.id || mu.b.id === m.id)) buzz(r?.outcome && (r.outcome === 'a' ? mu.a.id : mu.b.id) === m.id ? [40, 60, 40] : 30);
}

// ---- standings / podium

function scoresView(s: PpState, m: PpPlayer | undefined, podium: boolean): void {
  const rows = [...s.players].sort((a, b) => b.score - a.score);
  const rank = m ? rows.findIndex((p) => p.id === m.id) + 1 : 0;
  const ord = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
  view.innerHTML = `
    ${podium ? `<h2>${rank === 1 ? 'You win!' : `${esc(rows[0]?.name ?? '')} wins!`}</h2>` : '<h2>The standings</h2>'}
    ${rank ? `<div class="rank ${podium && rank === 1 ? 'print ink' : ''}">${ord(rank)}</div>` : ''}
    ${rows.map((p, i) => `<div class="res ${m && p.id === m.id ? 'win' : ''}"><div class="av">${avatarSvg(p.avatar)}</div><div class="t">${i + 1}. ${esc(p.name)}</div><div class="n">${p.score.toLocaleString()}${s.gains?.[p.id] ? `<small>+${s.gains[p.id]!.toLocaleString()}</small>` : ''}</div></div>`).join('')}
    ${podium && m?.vip ? `<button class="btn pink" id="again">Play again</button>` : podium ? '<p class="foot">The VIP can start another game.</p>' : ''}
    ${podium ? `<button class="btn paper small" id="leave" style="font-size:16px">Leave</button>` : ''}`;
  if (podium && rank === 1) buzz([60, 80, 60, 80, 200]);
  const again = document.getElementById('again');
  if (again) again.onclick = () => net.send(PpMsg.Again);
  const lv = document.getElementById('leave');
  if (lv) lv.onclick = () => {
    leaving = true;
    net.leave();
    sessionStorage.removeItem('pp:seat');
    net = new PressNet();
    wire(net);
    leaving = false;
    viewKey = '';
    draw();
  };
}

// ---- the front page: stamps

function stampView(s: PpState): void {
  const f = s.final!;
  const own = net.you.ownKey;
  const need = Math.min(3, f.answers.filter((a) => a.key !== own).length);
  if (net.you.voted) {
    view.innerHTML = `<div class="bigstamp"><span class="stamp thunk">Stamped!</span></div><p class="lead">Your stamps are in. Eyes on the results.</p><div class="mini" id="mini">${miniList(s)}</div>`;
    return;
  }
  const cls = ['g', 's', 'b'];
  view.innerHTML = `
    <div class="slip-wrap"><div class="slip card-prompt" style="font-size:20px">${esc(f.prompt)}</div></div>
    <p class="lead">Tap your favourite for <b>Gold</b>, then <b>Silver</b>, then <b>Bronze</b>. Tap again to take a stamp back.</p>
    ${f.answers.map((a) => {
      const i = medals.indexOf(a.key);
      return `<button class="choice ${a.key === own ? 'mine' : ''} ${i >= 0 ? 'has-medal' : ''}" data-k="${a.key}" ${a.key === own ? 'disabled' : ''}>${esc(a.text)}${a.key === own ? '<span class="stamp tag">Yours</span>' : ''}${i >= 0 ? `<span class="medal ${cls[i]}">${STAMP_NAMES[i]![0]}</span>` : ''}</button>`;
    }).join('')}
    <button class="btn pink" id="send" ${medals.length === need ? '' : 'disabled'}>Hand out stamps</button>`;
  view.querySelectorAll<HTMLButtonElement>('.choice:not(:disabled)').forEach((b) => (b.onclick = () => {
    const k = b.dataset.k!;
    const i = medals.indexOf(k);
    if (i >= 0) medals.splice(i, 1);
    else if (medals.length < need) medals.push(k);
    buzz(15);
    stampView(s);
  }));
  document.getElementById('send')!.onclick = () => {
    net.send(PpMsg.Rank, { picks: medals });
    medals = [];
    buzz(40);
    net.you = { ...net.you, voted: true };
    viewKey = '';
    draw();
  };
}

function finalView(s: PpState, m: PpPlayer | undefined): void {
  const f = s.final!;
  const res = new Map((f.results ?? []).map((r) => [r.id, r]));
  const rows = [...f.answers].sort((x, y) => (res.get(y.id ?? '')?.points ?? 0) - (res.get(x.id ?? '')?.points ?? 0));
  view.innerHTML = `
    <div class="slip-wrap"><div class="slip card-prompt" style="font-size:20px">${esc(f.prompt)}</div></div>
    ${rows.map((a, i) => {
      const p = s.players.find((x) => x.id === a.id);
      const r = res.get(a.id ?? '');
      return `<div class="res ${i === 0 ? 'win' : ''}"><div class="av">${avatarSvg(p?.avatar ?? 0)}</div><div class="t">${esc(a.text)}<small>${esc(p?.name ?? '?')}${p && m && p.id === m.id ? ' (you)' : ''} · ${r?.gold ?? 0}G ${r?.silver ?? 0}S ${r?.bronze ?? 0}B</small></div><div class="n">+${(r?.points ?? 0).toLocaleString()}</div></div>`;
    }).join('')}`;
}

draw();
// Back after a reload / sleep: take the seat again.
if (saved() && (!params.get('code') || params.get('code')!.toUpperCase() === saved()!.code)) void reconnect();
