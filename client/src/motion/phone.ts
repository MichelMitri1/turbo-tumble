import './motion.css';
import { MsNet, errText } from './net';
import { avatarHtml, esc, headSvg, logoHtml, runnerSvg } from './art';
import { SPARKS } from './content';
import {
  AV_NAMES, MS_MAX_BOTS, MS_MAX_COMMENT, MS_MAX_LINE, MS_MAX_MOTION, MS_MAX_PLAYERS, MS_MAX_WORD, MsMsg, REACTIONS, STEP_NAMES, UNDECIDED, bare, speaker, words,
  type MsPlayer, type MsState,
} from './protocol';

/**
 * The phone: write a motion; when you're debating, see your side, talk (optionally type a line for the
 * screen to read out), yield the floor and fire the crowd's heckles back as ammo; when you're in the
 * crowd, drag yourself across the hall to the side you back, heckle, react, and amend the motion.
 */
const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
const buzz = (ms: number | number[]) => navigator.vibrate?.(ms);

interface Saved { code: string; name: string; avatar: number }
const saved = (): Saved | null => {
  try { return JSON.parse(sessionStorage.getItem('ms:seat') ?? 'null') as Saved | null; } catch { return null; }
};
/** This phone, across reconnects and name changes (shared by the party games). */
const pid = localStorage.getItem('party:pid') ?? (() => {
  const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  localStorage.setItem('party:pid', id);
  return id;
})();

let net = new MsNet();
let name = localStorage.getItem('ms:name') ?? localStorage.getItem('party:name') ?? '';
let avatar = Number(localStorage.getItem('ms:avatar') ?? Math.floor(Math.random() * 8));
let code = (params.get('code') ?? saved()?.code ?? '').toUpperCase().slice(0, 4);
let viewKey = '';
let lastStage = '';
let error = '';
let leaving = false;
let reconnecting = 0;
// Drafts that survive redraws.
let motionDraft = '';
let commentDraft = '';
let lineDraft = '';
let amendAt = -1;
let amendDraft = '';
let myLean = 0;
let leanFor = '';

document.querySelector('.backdrop')!.innerHTML = `<div class="wall"></div><div class="boards"></div><div class="grain"></div>`;
app.innerHTML = `<div class="ph"><div class="ph-top" id="top"></div><div class="ph-main" id="view"></div></div>`;
const top = document.getElementById('top')!;
const view = document.getElementById('view')!;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

const me = (s: MsState): MsPlayer | undefined => (net.you.me ? s.players.find((p) => p.id === net.you.me) : undefined);
const pl = (s: MsState, id: string | undefined) => s.players.find((p) => p.id === id);

function wire(n: MsNet): void {
  n.onState = () => draw();
  n.onYou = () => draw();
  n.onError = (m) => { error = m; viewKey = ''; draw(); };
  n.onClosed = (c, reason) => {
    if (leaving) return;
    if (c >= 4000 && c <= 4004) { error = reason ?? 'Disconnected.'; sessionStorage.removeItem('ms:seat'); viewKey = ''; return draw(); }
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
      net = new MsNet();
      wire(net);
      await net.join(s.code, { role: 'player', name: s.name, avatar: s.avatar, pid });
      break;
    } catch (e) {
      const m = errText(e);
      if (/No game with that code|already started|full/.test(m)) { error = m; sessionStorage.removeItem('ms:seat'); break; }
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
  localStorage.setItem('ms:name', name);
  localStorage.setItem('party:name', name);
  localStorage.setItem('ms:avatar', String(avatar));
  view.innerHTML = `<h2 class="mt">Signing in…</h2>`;
  try {
    if (create) await net.create({ role: 'player', name, avatar, pid });
    else await net.join(code, { role: 'player', name, avatar, pid });
    code = net.state?.code ?? code;
    sessionStorage.setItem('ms:seat', JSON.stringify({ code: net.room!.roomId, name, avatar }));
  } catch (e) {
    error = errText(e);
  }
  viewKey = '';
  draw();
}

// ------------------------------------------------------------------ draw

function drawTop(s: MsState | null): void {
  const m = s ? me(s) : undefined;
  const k = m ? `${m.name}|${m.score}|${m.avatar}` : s ? 'logo' : '';
  if (top.dataset.k === k) return;
  top.dataset.k = k;
  top.innerHTML = m ? `${avatarHtml(m)}<b>${esc(m.name)}</b><span class="spacer"></span><span class="cash">${m.score.toLocaleString('en-US')}</span>` : s ? logoHtml('small') : '';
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
    if (key !== viewKey) { viewKey = key; if (net.you.pending) seatView(free); else view.innerHTML = `<h2 class="mt">Signing in…</h2>`; }
    return;
  }
  const y = net.you;
  const d = s.debate;
  const stage = `${s.phase}|${s.round}|${d?.idx ?? ''}`;
  if (stage !== lastStage) {
    if (lastStage) buzz(25);
    lastStage = stage;
    viewKey = '';
    commentDraft = '';
    lineDraft = '';
    amendAt = -1;
    amendDraft = '';
  }
  if (d && leanFor !== `${s.round}|${d.idx}`) { leanFor = `${s.round}|${d.idx}`; myLean = y.lean ?? 0; }
  const key = [stage, error, m.done, m.vip,
    s.phase === 'lobby' ? JSON.stringify([s.players.map((x) => [x.id, x.name]), s.config, s.hasScreen]) : '',
    s.phase === 'write' ? String(!!y.wrote) : '',
    d ? JSON.stringify([d.step, y.side, y.amended, y.left, y.side ? d.comments.map((c) => [c.id, c.used]) : '', d.result ? 1 : 0, amendAt, d.amended?.w]) : '',
  ].join('|');
  if (key !== viewKey) {
    viewKey = key;
    full(s, m);
  }
}

function msgView(icon: string, title: string, lead = '', extra = ''): void {
  view.innerHTML = `<div class="msg"><div class="icon">${icon}</div>${title ? `<h2>${title}</h2>` : ''}${lead ? `<p class="lead">${lead}</p>` : ''}${extra}</div>`;
}

function skipBtn(m: MsPlayer): string {
  return m.vip ? `<button class="btn ghost small" id="p-skip">Skip ▸</button>` : '';
}
view.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest('button');
  if (t?.id === 'p-skip') net.send(MsMsg.Skip);
});

function full(s: MsState, m: MsPlayer): void {
  switch (s.phase) {
    case 'lobby': return lobbyView(s, m);
    case 'intro': return msgView('🪿', 'Call to order', 'Mayor Honkworth is explaining the rules. Watch the big screen.', skipBtn(m));
    case 'roundIntro': return msgView('📜', s.final ? (s.rounds === 3 ? 'Emergency Session' : 'Final Session') : `Round ${s.round}`, `Write a motion, then everybody debates once.${s.mult > 1 ? ` Points ×${s.mult}!` : ''}`, skipBtn(m));
    case 'write': return writeView(s, m);
    case 'debate': return net.you.side ? debaterView(s, m) : crowdView(s, m);
    case 'scores': {
      const rank = [...s.players].sort((a, b) => b.score - a.score).findIndex((p) => p.id === m.id) + 1;
      return msgView(avatarHtml(m, 'huge'), `You’re #${rank}`, `${m.score.toLocaleString('en-US')} points.`, skipBtn(m));
    }
    case 'podium': {
      const w = pl(s, s.winner);
      const again = m.vip ? `<button class="btn gold" id="p-again">Another meeting</button>` : '';
      msgView(w ? avatarHtml(w, 'huge') : '🏆', w?.id === m.id ? 'You’re the new mayor!' : `${esc(w?.name ?? 'Nobody')} wins`, `You finished with ${m.score.toLocaleString('en-US')} points.`, again);
      $('p-again')?.addEventListener('click', () => net.send(MsMsg.Again));
      return;
    }
  }
}

// ------------------------------------------------------------------ join + lobby

function seatView(free: MsPlayer[]): void {
  if (!free.length) msgView('🎟️', 'No empty seats', 'Everyone’s still here. You’ll join the next meeting.', `<button class="btn ghost small" id="p-leave">Leave</button>`);
  else view.innerHTML = `<div class="msg"><div class="icon">🎟️</div><h2>The meeting’s on!</h2><p class="lead">Take an empty seat. You keep its points.</p>
      ${error ? `<div class="err">${esc(error)}</div>` : ''}
      <div class="opts">${free.map((p) => `<button class="opt seat" data-id="${p.id}">${avatarHtml(p, 'mini')}<b>${esc(p.name)}</b><span>${p.score.toLocaleString('en-US')}</span></button>`).join('')}</div>
      <button class="btn ghost small" id="p-leave">Leave</button></div>`;
  for (const b of view.querySelectorAll<HTMLButtonElement>('.opt.seat')) {
    b.onclick = () => {
      error = '';
      const p = free.find((x) => x.id === b.dataset.id);
      if (!p) return;
      name = p.name;
      sessionStorage.setItem('ms:seat', JSON.stringify({ code: net.room!.roomId, name, avatar: p.avatar }));
      net.send(MsMsg.Claim, { id: p.id });
    };
  }
  $('p-leave')!.onclick = () => {
    leaving = true;
    net.leave();
    sessionStorage.removeItem('ms:seat');
    location.reload();
  };
}

function joinView(): void {
  view.innerHTML = `<div class="join">
    ${logoHtml('mid')}
    <label>Room code<input id="j-code" maxlength="4" autocomplete="off" autocapitalize="characters" value="${esc(code)}" placeholder="ABCD"/></label>
    <label>Your name<input id="j-name" maxlength="14" autocomplete="off" value="${esc(name)}" placeholder="Name"/></label>
    <div class="lbl">Pick your townsperson</div>
    <div class="avs">${AV_NAMES.map((n, i) => `<button class="avb ${i === avatar ? 'on' : ''}" data-i="${i}" title="${n}">${headSvg(i)}</button>`).join('')}</div>
    ${error ? `<div class="err">${esc(error)}</div>` : ''}
    <button class="btn gold" id="j-go">Take a seat</button>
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

function lobbyView(s: MsState, m: MsPlayer): void {
  const others = s.players.map((p) => `<span class="pp">${avatarHtml(p, 'mini')}${esc(p.name)}</span>`).join('');
  const humans = s.players.filter((p) => !p.bot).length;
  view.innerHTML = `<div class="lobbyph">
    <div class="bigw">${runnerSvg(m.avatar)}</div>
    <h2>You’re in, ${esc(m.name)}!</h2>
    <p class="lead">${s.hasScreen ? 'Look at the big screen.' : `Room code <b class="code">${esc(s.code)}</b>. Friends can join from their phones.`}</p>
    <div class="plist">${others}</div>
    ${m.vip ? `<div class="vipbox">
      <div class="grp"><span>Bots</span><button id="b-less">−</button><b>${s.config.bots}</b><button id="b-more">+</button></div>
      <div class="grp"><span>Meeting</span><button id="b-short" class="${s.config.length === 'short' ? 'on' : ''}">Short</button><button id="b-long" class="${s.config.length === 'long' ? 'on' : ''}">Long</button></div>
      <button class="btn gold" id="b-start" ${s.players.length >= 3 ? '' : 'disabled'}>${s.players.length >= 3 ? 'Call to order!' : 'Need 3+ townsfolk (add bots)'}</button>
    </div>` : `<p class="lead small">Waiting for ${esc(s.players.find((p) => p.vip)?.name ?? 'the host')} to start the meeting.</p>`}
  </div>`;
  if (!m.vip) return;
  const cfg = (c: Partial<MsState['config']>) => net.send(MsMsg.Config, c);
  $('b-less')!.onclick = () => cfg({ bots: s.config.bots - 1 });
  $('b-more')!.onclick = () => cfg({ bots: Math.min(MS_MAX_BOTS, MS_MAX_PLAYERS - humans, s.config.bots + 1) });
  $('b-short')!.onclick = () => cfg({ length: 'short' });
  $('b-long')!.onclick = () => cfg({ length: 'long' });
  $('b-start')!.onclick = () => net.send(MsMsg.Start);
}

// ------------------------------------------------------------------ motions

function writeView(_s: MsState, m: MsPlayer): void {
  const y = net.you;
  if (y.wrote || m.done) return msgView('📜', 'Motion filed!', y.wrote ? `“${esc(y.wrote)}”` : 'Waiting for the others.');
  const sparks = [...SPARKS].sort(() => Math.random() - 0.5).slice(0, 4);
  view.innerHTML = `<div class="writeph"><p class="kicker">Propose a motion</p><h3>Write a goofy opinion for the town to debate</h3>
    <textarea id="w-in" maxlength="${MS_MAX_MOTION}" rows="3" placeholder="All menus need photos of the food on them">${esc(motionDraft)}</textarea>
    <div class="sparks">${sparks.map((t) => `<button class="spark">${esc(t)}</button>`).join('')}</div>
    ${error ? `<div class="err">${esc(error)}</div>` : ''}
    <button class="btn gold" id="w-go">Propose it</button></div>`;
  const inp = $<HTMLTextAreaElement>('w-in')!;
  inp.focus();
  inp.oninput = () => { motionDraft = inp.value; };
  view.querySelectorAll<HTMLElement>('.spark').forEach((b) => (b.onclick = () => {
    const t = b.textContent ?? '';
    inp.value = t;
    motionDraft = t;
    inp.focus();
    const at = t.indexOf('___');
    if (at >= 0) inp.setSelectionRange(at, at + 3);
  }));
  const go = () => {
    const v = inp.value.replace(/_{2,}/g, '').trim();
    if (words(v).length < 2) return inp.focus();
    net.send(MsMsg.Motion, { text: v });
    motionDraft = '';
    buzz(30);
  };
  $('w-go')!.onclick = go;
  inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
}

// ------------------------------------------------------------------ debating

const sideName = (side: 'pro' | 'con') => (side === 'pro' ? 'FOR' : 'AGAINST');

function motionCard(s: MsState): string {
  const d = s.debate!;
  const ws = words(d.motion);
  return `<div class="mcard">${ws.map((w, i) => (d.amended && i === d.amended.i ? `<em>${esc(w)}</em>` : esc(w))).join(' ')}</div>`;
}

function ammoList(s: MsState, m: MsPlayer): string {
  const d = s.debate!;
  const list = d.comments.filter((c) => c.p !== m.id).slice(-8).reverse();
  if (!list.length) return `<p class="lead small">Heckles from the crowd show up here. Tap one to fire it back as ammo!</p>`;
  return `<div class="ammo-l"><p class="kicker">Heckles · tap to use as ammo</p>${list.map((c) => `<button class="hk ${c.used ? 'used' : ''}" data-id="${c.id}" ${c.used ? 'disabled' : ''}>${avatarHtml(pl(s, c.p), 'mini')}<span>${esc(c.t)}</span>${c.used ? '<i>🎯</i>' : ''}</button>`).join('')}</div>`;
}

function wireAmmo(): void {
  view.querySelectorAll<HTMLButtonElement>('.hk').forEach((b) => (b.onclick = () => { net.send(MsMsg.Use, { id: b.dataset.id }); buzz([15, 30, 15]); b.disabled = true; b.classList.add('used'); }));
}

function resultView(s: MsState, m: MsPlayer): void {
  const r = s.debate!.result!;
  const pts = r.points[m.id] ?? 0;
  const won = r.winner === m.id;
  const mine = net.you.side;
  if (mine) msgView(won ? '🏆' : r.winner ? '😵‍💫' : '🤝', won ? 'You won the debate!' : r.winner ? 'You lost this one' : 'A tie!', `${r.pro} for · ${r.con} against · ${r.undecided} undecided<br><b>+${pts.toLocaleString('en-US')}</b> points`);
  else {
    const v = r.votes[m.id];
    msgView('🔨', v === 'none' ? 'You stayed undecided' : `You stood ${v === 'pro' ? 'FOR' : 'AGAINST'}`, `${r.winner ? `${esc(pl(s, r.winner)?.name ?? '')} wins.` : 'A tie.'}${pts ? `<br><b>+${pts.toLocaleString('en-US')}</b> for your heckles and amendments` : ''}`);
  }
}

function debaterView(s: MsState, m: MsPlayer): void {
  const d = s.debate!;
  const side = net.you.side!;
  const opp = pl(s, side === 'pro' ? d.con : d.pro);
  const talk = speaker(d.step);
  const head = `<p class="kicker side-${side}">You argue ${sideName(side)} · ${STEP_NAMES[d.step]}</p>`;
  if (d.result) return resultView(s, m);
  if (d.step === 'matchup') return void (view.innerHTML = `<div class="writeph deb">${head}<h3 class="side-${side}">You’re ${side === 'pro' ? 'FOR' : 'AGAINST'} the motion</h3>${motionCard(s)}<p class="lead">vs ${avatarHtml(opp, 'mini')} ${esc(opp?.name ?? '')}. ${side === 'pro' ? 'You go first. Get ready to talk!' : 'They go first. Listen, then destroy.'}</p></div>`);
  if (talk === side) {
    view.innerHTML = `<div class="writeph deb live side-${side}">${head}<h3>🎤 You’re up! Talk, out loud.</h3>${motionCard(s)}
      <div class="sayrow"><input id="l-in" maxlength="${MS_MAX_LINE}" autocomplete="off" placeholder="Playing remotely? Type a line…" value="${esc(lineDraft)}"/><button class="btn small gold" id="l-go">Say</button></div>
      <button class="btn ghost" id="l-done">I rest my case ▸</button>
      ${ammoList(s, m)}</div>`;
    const inp = $<HTMLInputElement>('l-in')!;
    inp.oninput = () => { lineDraft = inp.value; };
    const go = () => { const v = inp.value.trim(); if (!v) return; net.send(MsMsg.Say, { t: v }); inp.value = ''; lineDraft = ''; buzz(20); };
    $('l-go')!.onclick = go;
    inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    $('l-done')!.onclick = () => { net.send(MsMsg.Done); ($('l-done') as HTMLButtonElement).disabled = true; };
    wireAmmo();
    return;
  }
  if (d.step === 'amend') return msgView('✍️', 'The crowd is amending your motion…', 'One word is about to change. Be ready to argue the new version!');
  if (d.step === 'switch' && d.original) return void (view.innerHTML = `<div class="writeph deb">${head}<h3>The motion changed!</h3><div class="mcard old">${esc(d.original)}</div><div class="arrow">⬇</div>${motionCard(s)}<p class="lead">You’re still ${sideName(side)}. Good luck.</p></div>`);
  if (d.step === 'vote') return msgView('🔨', 'The gavel is coming…', 'Final positions!');
  view.innerHTML = `<div class="writeph deb">${head}<h3>${talk ? `${esc(opp?.name ?? '')} has the floor` : 'Hold tight'}</h3>${motionCard(s)}${ammoList(s, m)}</div>`;
  wireAmmo();
}

let leanSent = 0;
let leanTimer = 0;
function sendLean(): void {
  const now = performance.now();
  clearTimeout(leanTimer);
  if (now - leanSent < 90) { leanTimer = window.setTimeout(sendLean, 90 - (now - leanSent)); return; }
  leanSent = now;
  net.send(MsMsg.Lean, { x: Math.round(myLean * 100) / 100 });
}

function crowdView(s: MsState, m: MsPlayer): void {
  const d = s.debate!;
  const y = net.you;
  if (d.result) return resultView(s, m);
  const pro = pl(s, d.pro), con = pl(s, d.con);
  if (d.step === 'amend' && !y.amended) return amendView(s);
  const talk = speaker(d.step);
  const status = d.step === 'matchup' ? 'Pick a side, or wait and listen'
    : talk ? `${esc(pl(s, d[talk])?.name ?? '')} is arguing ${sideName(talk)}`
    : d.step === 'amend' ? 'Amendment filed! Waiting for the others'
    : d.step === 'switch' ? 'The motion changed!'
    : 'Final positions! Last chance to move';
  view.innerHTML = `<div class="writeph crowd">
    <p class="kicker">${status}</p>
    ${motionCard(s)}
    <div class="floorph" id="track">
      <div class="half pro"><span>FOR</span>${avatarHtml(pro, 'mini')}<small>${esc(pro?.name ?? '')}</small></div>
      <div class="half con"><span>AGAINST</span>${avatarHtml(con, 'mini')}<small>${esc(con?.name ?? '')}</small></div>
      <div class="midline"></div>
      <div class="me" id="me">${runnerSvg(m.avatar)}</div>
    </div>
    <p class="hint" id="lean-hint"></p>
    ${d.step === 'vote' ? '' : `<div class="sayrow"><input id="c-in" maxlength="${MS_MAX_COMMENT}" autocomplete="off" placeholder="Heckle! (${y.left} left)" value="${esc(commentDraft)}" ${y.left ? '' : 'disabled'}/><button class="btn small gold" id="c-go" ${y.left ? '' : 'disabled'}>Shout</button></div>
    <div class="reactpad">${REACTIONS.map((r, k) => `<button class="rx" data-k="${k}">${r}</button>`).join('')}</div>`}
  </div>`;
  const track = $('track')!;
  const knob = $('me')!;
  const hint = $('lean-hint')!;
  const place = () => {
    knob.style.left = `${8 + ((myLean + 1) / 2) * 84}%`;
    hint.textContent = myLean <= -UNDECIDED ? `You’re FOR (${pro?.name ?? ''})` : myLean >= UNDECIDED ? `You’re AGAINST (${con?.name ?? ''})` : 'Undecided. Drag to a side!';
    track.dataset.side = myLean <= -UNDECIDED ? 'pro' : myLean >= UNDECIDED ? 'con' : '';
  };
  place();
  let dragging = false;
  const at = (e: PointerEvent) => {
    const r = track.getBoundingClientRect();
    const was = myLean <= -UNDECIDED ? -1 : myLean >= UNDECIDED ? 1 : 0;
    myLean = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.08) / 0.84 * 2 - 1));
    const now = myLean <= -UNDECIDED ? -1 : myLean >= UNDECIDED ? 1 : 0;
    if (now !== was) buzz(12);
    place();
    sendLean();
  };
  track.onpointerdown = (e) => { dragging = true; track.setPointerCapture(e.pointerId); at(e); };
  track.onpointermove = (e) => { if (dragging) at(e); };
  track.onpointerup = track.onpointercancel = () => { dragging = false; };
  const inp = $<HTMLInputElement>('c-in');
  if (inp) {
    inp.oninput = () => { commentDraft = inp.value; };
    const go = () => { const v = inp.value.trim(); if (!v) return; net.send(MsMsg.Comment, { t: v }); commentDraft = ''; inp.value = ''; buzz(20); };
    $('c-go')!.onclick = go;
    inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  }
  view.querySelectorAll<HTMLElement>('.rx').forEach((b) => (b.onclick = () => { net.send(MsMsg.React, { k: Number(b.dataset.k) }); buzz(12); b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); }));
}

function amendView(s: MsState): void {
  const d = s.debate!;
  const ws = words(d.motion);
  view.innerHTML = `<div class="writeph amend"><p class="kicker">Amendment time!</p><h3>${amendAt < 0 ? 'Tap the word to change' : `Replace “${esc(bare(ws[amendAt] ?? ''))}” with…`}</h3>
    <div class="wordpick">${ws.map((w, i) => `<button class="wd ${i === amendAt ? 'on' : ''}" data-i="${i}" ${bare(w) ? '' : 'disabled'}>${esc(w)}</button>`).join('')}</div>
    ${amendAt >= 0 ? `<div class="sayrow"><input id="a-in" maxlength="${MS_MAX_WORD}" autocomplete="off" autocapitalize="off" placeholder="one word" value="${esc(amendDraft)}"/><button class="btn small gold" id="a-go">Amend</button></div>
    <p class="hint">${esc(ws.map((w, i) => (i === amendAt ? (amendDraft.trim() || '___') : w)).join(' '))}</p>` : ''}
    ${error ? `<div class="err">${esc(error)}</div>` : ''}</div>`;
  view.querySelectorAll<HTMLElement>('.wd').forEach((b) => (b.onclick = () => { amendAt = Number(b.dataset.i); viewKey = ''; draw(); $<HTMLInputElement>('a-in')?.focus(); }));
  const inp = $<HTMLInputElement>('a-in');
  if (!inp) return;
  const preview = view.querySelector<HTMLElement>('.hint');
  inp.oninput = () => {
    inp.value = inp.value.replace(/\s+/g, '');
    amendDraft = inp.value;
    if (preview) preview.textContent = ws.map((w, i) => (i === amendAt ? (amendDraft || '___') : w)).join(' ');
  };
  const go = () => { const v = inp.value.trim(); if (!v) return inp.focus(); net.send(MsMsg.Amend, { i: amendAt, w: v }); buzz([20, 30, 20]); };
  $('a-go')!.onclick = go;
  inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
}

addEventListener('pagehide', () => { leaving = true; });
draw();
