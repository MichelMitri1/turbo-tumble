import './roundabout.css';
import { RbNet, errText } from './net';
import { avatarHtml, critter, hueOf, shrinkPhoto } from '../ooc/avatar';
import { CATS, SLOT_LABEL, TEMPLATES, slotsOf, type Slot, type Template } from './content';
import { FINAL_ROUND, RB_MAX_BOTS, RB_MAX_GUESS, RB_MIN_PLAYERS, RbMsg, type RbPlayer, type RbState } from './protocol';
import { catBadge, esc, logoHtml, pips, sentenceHtml } from './ui';

/**
 * The phone. Presenter: pick a secret, then build sentences by tapping a template and filling its
 * blanks from word chips (or other players' guesses). Everyone else: read the clues and type guesses.
 * Views are built once per stage and patched in place, so typing is never interrupted.
 */
const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
const buzz = (ms: number | number[]) => navigator.vibrate?.(ms);

interface Saved { code: string; name: string; avatar: number }
const saved = (): Saved | null => {
  try { return JSON.parse(sessionStorage.getItem('rb:seat') ?? 'null') as Saved | null; } catch { return null; }
};

let net = new RbNet();
let name = localStorage.getItem('rb:name') ?? localStorage.getItem('oc:name') ?? localStorage.getItem('party:name') ?? '';
let avatar = Number(localStorage.getItem('rb:avatar') ?? Math.floor(Math.random() * 8));
let face = localStorage.getItem('rb:face') ?? '';
let code = (params.get('code') ?? saved()?.code ?? '').toUpperCase().slice(0, 4);
let viewKey = '';
let lastStage = '';
let error = '';
let leaving = false;
let reconnecting = 0;
/** Sentence builder: chosen template, filled words, which blank is active. */
let build: { tpl: Template; words: (string | null)[]; at: number } | null = null;

document.querySelector('.backdrop')!.innerHTML = `<div class="grain"></div>`;
app.innerHTML = `<div class="ph"><div class="ph-top" id="top"></div><div class="ph-main" id="view"></div></div>`;
const top = document.getElementById('top')!;
const view = document.getElementById('view')!;

const me = (s: RbState): RbPlayer | undefined => s.players.find((p) => !p.bot && p.name.toLowerCase() === name.toLowerCase());
const pfp = (s: RbState, id: string | undefined) => avatarHtml(s.players.find((p) => p.id === id), net.faces);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

function wire(n: RbNet): void {
  n.onState = () => draw();
  n.onYou = () => draw();
  n.onFaces = () => { viewKey = ''; draw(); };
  n.onError = (m) => { error = m; viewKey = ''; draw(); };
  n.onClosed = (c, reason) => {
    if (leaving) return;
    if (c >= 4000 && c <= 4003) { error = reason ?? 'Disconnected.'; sessionStorage.removeItem('rb:seat'); viewKey = ''; return draw(); }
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
      net = new RbNet();
      wire(net);
      await net.join(s.code, { role: 'player', name: s.name, avatar: s.avatar });
      if (face) net.send(RbMsg.Face, { data: face });
      break;
    } catch (e) {
      const m = errText(e);
      if (/No game with that code|already started|full/.test(m)) { error = m; sessionStorage.removeItem('rb:seat'); break; }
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
  localStorage.setItem('rb:name', name);
  localStorage.setItem('party:name', name);
  localStorage.setItem('rb:avatar', String(avatar));
  view.innerHTML = `<h2 style="margin-top:40px">Joining…</h2>`;
  try {
    if (create) await net.create({ role: 'player', name, avatar });
    else await net.join(code, { role: 'player', name, avatar });
    code = net.state?.code ?? code;
    sessionStorage.setItem('rb:seat', JSON.stringify({ code: net.room!.roomId, name, avatar }));
    if (face) net.send(RbMsg.Face, { data: face });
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
    const key = `join|${reconnecting}|${error}|${face.length}|${avatar}`;
    if (key === viewKey) return;
    viewKey = key;
    return reconnecting ? void (view.innerHTML = `<h2 style="margin-top:40px">Reconnecting…</h2><p class="lead">Hang on, finding your seat.</p>`) : joinView();
  }
  const you = net.you;
  const stage = `${s.phase}|${s.round}|${s.turnNo}|${s.rapid?.idx ?? ''}|${you.presenting ? 'P' : 'G'}`;
  if (stage !== lastStage) {
    if (lastStage) buzz(you.presenting && s.phase === 'pick' ? [60, 40, 60] : 25);
    build = null;
    lastStage = stage;
    viewKey = '';
  }
  const guessing = (s.phase === 'describe' && !you.presenting) || s.phase === 'rapid';
  const key = [stage, error, you.solved,
    s.phase === 'lobby' ? JSON.stringify([s.players, s.config, s.hasScreen]) : '',
    s.phase === 'scores' || s.phase === 'podium' ? s.players.map((p) => p.score).join() : '',
    s.phase === 'pick' ? JSON.stringify(you.options ?? []) : '',
    s.phase === 'describe' && you.presenting ? !!you.kit : ''].join('|');
  if (key !== viewKey) {
    viewKey = key;
    full(s);
  }
  // Patch the live parts.
  if (guessing && !you.solved) patchGuesser(s);
  if (s.phase === 'describe' && you.presenting) patchPresenter(s);
}

function full(s: RbState): void {
  const you = net.you;
  switch (s.phase) {
    case 'lobby': return lobbyView(s);
    case 'intro': return msgView('🔄', s.round === FINAL_ROUND ? 'Rush Hour' : s.round === 2 ? 'Round Two' : 'Round One', s.round === FINAL_ROUND ? 'The game describes, you all guess. Be quick!' : 'Look at the big screen.');
    case 'pick': return you.presenting && you.options ? pickView(s) : msgView('🤫', `${s.players.find((p) => p.id === s.turn?.presenter)?.name ?? 'Someone'} is choosing`, 'Get your guessing fingers ready.');
    case 'describe': return you.presenting ? presenterView(s) : guesserView(s);
    case 'rapid': return you.solved ? msgView('✅', 'You got it!', 'Wait for the others…') : guesserView(s);
    case 'reveal': return revealView(s);
    case 'rapid-reveal': return msgView('🔄', `It was ${s.rapid?.answer ?? ''}`, s.rapid?.points?.[me(s)?.id ?? ''] ? `+${s.rapid.points[me(s)!.id]} points` : 'Look at the big screen.');
    case 'scores':
    case 'podium': return scoresView(s);
  }
}

function drawTop(s: RbState | null): void {
  const m = s ? me(s) : undefined;
  const timed = s && ['pick', 'describe', 'rapid'].includes(s.phase);
  const k = `${m?.id}|${m?.score}|${timed}|${Object.keys(net.faces).length}`;
  if (top.dataset.k === k) return;
  top.dataset.k = k;
  top.innerHTML = `${logoHtml()}${m ? `<span class="me">${timed ? `<span class="tmr" id="tmr"></span>` : ''}${pfp(s!, m.id)}<span class="pts">${m.score.toLocaleString()}</span></span>` : ''}`;
}

setInterval(() => {
  const t = $('tmr');
  if (!t) return;
  const sec = Math.ceil(net.remaining() / 1000);
  t.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  t.classList.toggle('urgent', sec <= 10);
}, 250);

function msgView(icon: string, title: string, sub: string): void {
  view.innerHTML = `<div class="done-msg"><div class="big">${icon}</div><h2>${esc(title)}</h2><p class="lead">${esc(sub)}</p></div>`;
}

// ---- join

function joinView(): void {
  const meP = { id: 'me', avatar };
  view.innerHTML = `${logoHtml('stack')}
    ${error ? `<div class="err" style="font-size:16px">${esc(error)}</div>` : ''}
    <label class="field">Room code<input type="text" id="code" maxlength="4" autocomplete="off" autocapitalize="characters" value="${esc(code)}" placeholder="ABCD"/></label>
    <label class="field">Your name<input type="text" id="name" maxlength="14" autocomplete="nickname" value="${esc(name)}" placeholder="Name"/></label>
    <div class="field">Picture
      <div class="selfie">${avatarHtml(meP, face ? { me: face } : {})}<label>Take a selfie<small>Optional. Shows next to your guesses.</small></label>
        <button class="sbtn" id="snap">${face ? 'Retake' : '📷 Camera'}</button>${face ? `<button class="sbtn" id="noface">✕</button>` : ''}
        <input type="file" id="file" accept="image/*" capture="user" hidden/></div>
      ${face ? '' : `<div class="picker">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<button data-a="${i}" class="${i === avatar ? 'on' : ''}"><span class="pfp" style="--hue:${hueOf(i)}">${critter(i)}</span></button>`).join('')}</div>`}
    </div>
    <button class="btn" id="join">Join</button>
    <button class="btn ghost" id="create" style="font-size:17px;padding:13px">Start a new game from this phone</button>
    <p class="lead" style="text-align:center;font-size:14px">Got a TV or laptop? Open <b>${esc(location.host)}/roundabout</b> on it to show the board big.</p>`;
  const codeEl = $<HTMLInputElement>('code')!;
  const nameEl = $<HTMLInputElement>('name')!;
  codeEl.oninput = () => (code = codeEl.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4));
  nameEl.oninput = () => (name = nameEl.value);
  view.querySelectorAll<HTMLButtonElement>('.picker button').forEach((b) => (b.onclick = () => { avatar = Number(b.dataset.a); viewKey = ''; draw(); }));
  const file = $<HTMLInputElement>('file')!;
  $('snap')!.onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files?.[0];
    if (!f) return;
    try {
      face = await shrinkPhoto(f);
      localStorage.setItem('rb:face', face);
    } catch { error = 'Couldn’t read that photo.'; }
    viewKey = '';
    draw();
  };
  const nf = $('noface');
  if (nf) nf.onclick = () => { face = ''; localStorage.removeItem('rb:face'); viewKey = ''; draw(); };
  $('join')!.onclick = () => void connect(false);
  $('create')!.onclick = () => void connect(true);
  if (!code) codeEl.focus();
  else if (!name) nameEl.focus();
}

// ---- lobby

function lobbyView(s: RbState): void {
  const m = me(s);
  const vip = m?.vip;
  view.innerHTML = `<div class="big-pfp">${pfp(s, m?.id)}</div>
    <h2 style="text-align:center">You’re in, ${esc(m?.name ?? name)}</h2>
    <p class="lead" style="text-align:center">${s.players.length} player${s.players.length === 1 ? '' : 's'}${s.hasScreen ? '' : ' · no big screen (that’s fine)'}</p>
    ${vip ? `<div class="card" style="display:flex;flex-direction:column;gap:12px">
      <div class="stepper-row">Bots <span class="st"><button id="b-">−</button><b>${s.config.bots}</b><button id="b+">+</button></span></div>
      ${s.smartAvailable ? `<label class="stepper-row">Smart bots <input type="checkbox" id="smart" ${s.config.smartBots ? 'checked' : ''}/></label>` : ''}
      <label class="stepper-row">Turn time <select id="tt">${[60, 90, 120, 150].map((t) => `<option ${t === s.config.turnTime ? 'selected' : ''} value="${t}">${t}s</option>`).join('')}</select></label>
      <label class="stepper-row">Rounds <select id="rr">${[1, 2].map((t) => `<option ${t === s.config.rounds ? 'selected' : ''} value="${t}">${t}</option>`).join('')}</select></label>
    </div>
    <button class="btn" id="start" ${s.players.length < RB_MIN_PLAYERS ? 'disabled' : ''}>${s.players.length < RB_MIN_PLAYERS ? `Need ${RB_MIN_PLAYERS} players` : 'Everybody’s in — start!'}</button>`
    : `<p class="lead" style="text-align:center">Waiting for the VIP (${esc(s.players.find((p) => p.vip)?.name ?? '…')}) to start.</p>`}
    <div class="ranklist">${s.players.map((p) => `<div class="r ${p.id === m?.id ? 'me' : ''}">${pfp(s, p.id)}${esc(p.name)}${p.bot ? ' <small style="color:var(--mute)">bot</small>' : ''}${p.vip ? ' <small style="color:var(--mustard)">VIP</small>' : ''}</div>`).join('')}</div>
    <button class="btn ghost" id="leave" style="font-size:16px;padding:12px">Leave</button>`;
  if (vip) {
    const cfg = (c: object) => net.send(RbMsg.Config, c);
    $('b-')!.onclick = () => cfg({ bots: Math.max(0, s.config.bots - 1) });
    $('b+')!.onclick = () => cfg({ bots: Math.min(RB_MAX_BOTS, s.config.bots + 1) });
    const sm = $<HTMLInputElement>('smart');
    if (sm) sm.onchange = () => cfg({ smartBots: sm.checked });
    const tt = $<HTMLSelectElement>('tt')!;
    tt.onchange = () => cfg({ turnTime: Number(tt.value) });
    const rr = $<HTMLSelectElement>('rr')!;
    rr.onchange = () => cfg({ rounds: Number(rr.value) });
    $('start')!.onclick = () => net.send(RbMsg.Start);
  }
  $('leave')!.onclick = () => { leaving = true; net.leave(); sessionStorage.removeItem('rb:seat'); location.reload(); };
}

// ---- presenter: pick

function pickView(_s: RbState): void {
  const opts = net.you.options ?? [];
  view.innerHTML = `<h2>Your turn!</h2><p class="lead">Pick one to describe. Only you can see these.</p>
    <div class="opts">${opts.map((o) => `<button class="opt" data-id="${o.id}" style="--c:${CATS[o.cat].color}"><small><span>${CATS[o.cat].icon} ${CATS[o.cat].name}</span>${pips(o.diff)}</small><b>${esc(o.answer)}</b></button>`).join('')}</div>`;
  view.querySelectorAll<HTMLButtonElement>('.opt').forEach((b) => (b.onclick = () => { buzz(20); net.send(RbMsg.Pick, { id: b.dataset.id }); }));
}

// ---- presenter: describe

/** Guesses the presenter can use in a sentence, newest first. */
function guessOptions(s: RbState): string[] {
  const seen = new Set<string>();
  return [...(s.turn?.guesses ?? [])].reverse().map((g) => g.text).filter((t) => (seen.has(t.toLowerCase()) ? false : (seen.add(t.toLowerCase()), true))).slice(0, 12);
}

function presenterView(s: RbState): void {
  const kit = net.you.kit;
  if (!kit) return msgView('⏳', 'Getting your words…', '');
  view.innerHTML = `<div class="secret" style="--c:${CATS[kit.cat].color}"><div><small>Your secret ${CATS[kit.cat].name.toLowerCase()}</small><b>${esc(kit.answer)}</b></div><button id="giveup">Give up</button></div>
    <div id="bld"></div>
    <div><div class="lbl" style="margin-bottom:8px">Their guesses</div><div class="mini-guesses" id="pg"></div></div>
    <div><div class="lbl" style="margin-bottom:8px">Your sentences</div><div class="sentences-ph" id="psents"></div></div>`;
  $('giveup')!.onclick = () => { if (confirm('Give up on this one?')) net.send(RbMsg.GiveUp); };
  renderBuilder(s);
  patchPresenter(s);
}

let pgKey = '';
function patchPresenter(s: RbState): void {
  const pg = $('pg');
  if (!pg || !s.turn) return;
  const k = JSON.stringify([s.turn.guesses.length, s.turn.sentences.length]);
  if (k === pgKey && pg.dataset.on) return;
  pgKey = k;
  pg.dataset.on = '1';
  pg.innerHTML = s.turn.guesses.length ? [...s.turn.guesses].reverse().slice(0, 16).map((g) => `<span class="${g.close ? 'close' : ''}">${esc(g.text)}</span>`).join('') : '<span style="opacity:.6">None yet</span>';
  $('psents')!.innerHTML = [...s.turn.sentences].reverse().slice(0, 5).map((x, i) => `<div class="strip"><span class="num">${s.turn!.sentences.length - i}</span>${sentenceHtml(x, s.players, net.faces)}</div>`).join('') || '<span class="lead">Nothing sent yet.</span>';
  // Guess chips may have changed.
  if (build && slotsOf(build.tpl)[build.at] === 'guess') renderBuilder(s);
}

function renderBuilder(s: RbState): void {
  const box = $('bld');
  const kit = net.you.kit;
  if (!box || !kit) return;
  const tpls = TEMPLATES[kit.cat];
  if (!build) {
    const guesses = guessOptions(s).length;
    box.innerHTML = `<div class="lbl" style="margin-bottom:8px">Tap a sentence to build it</div><div class="tpls">${tpls.map((t) => {
      const needsGuess = slotsOf(t).includes('guess');
      return `<button class="tpl ${needsGuess && !guesses ? 'used' : ''}" data-t="${t.id}" ${needsGuess && !guesses ? 'disabled' : ''}>${tplHtml(t, [])}</button>`;
    }).join('')}</div>`;
    box.querySelectorAll<HTMLButtonElement>('.tpl').forEach((b) => (b.onclick = () => {
      const t = tpls.find((x) => x.id === b.dataset.t)!;
      build = { tpl: t, words: slotsOf(t).map(() => null), at: 0 };
      renderBuilder(s);
    }));
    return;
  }
  const slots = slotsOf(build.tpl);
  const slot: Slot = slots[build.at] ?? slots[0]!;
  const choices = slot === 'guess' ? guessOptions(net.state ?? s) : kit.words[slot] ?? [];
  const complete = build.words.every(Boolean);
  box.innerHTML = `<div class="builder">
    <div class="sent">${tplHtml(build.tpl, build.words, build.at)}</div>
    <div class="lbl" style="color:#5d7c7c;margin:10px 0 8px">Pick ${slot === 'guess' ? 'a guess' : `a word: ${SLOT_LABEL[slot]}`}</div>
    <div class="chips">${choices.length ? choices.map((w) => `<button class="${slot === 'guess' ? 'g' : ''}" data-w="${esc(w)}">${esc(w)}</button>`).join('') : '<span class="empty">No guesses yet.</span>'}</div>
    <div class="bar"><button class="btn ghost" id="back">✕</button><button class="btn red" id="send" ${complete ? '' : 'disabled'}>Send it</button></div>
  </div>`;
  box.querySelectorAll<HTMLElement>('.sent .tile').forEach((el) => (el.onclick = () => { build!.at = Number(el.dataset.i); renderBuilder(s); }));
  box.querySelectorAll<HTMLButtonElement>('.chips button').forEach((b) => (b.onclick = () => {
    buzz(8);
    build!.words[build!.at] = b.dataset.w!;
    const next = build!.words.findIndex((w) => !w);
    build!.at = next >= 0 ? next : build!.at;
    renderBuilder(s);
  }));
  $('back')!.onclick = () => { build = null; renderBuilder(s); };
  $('send')!.onclick = () => {
    if (!build || !build.words.every(Boolean)) return;
    net.send(RbMsg.Sentence, { tpl: build.tpl.id, words: build.words });
    buzz(30);
    build = null;
    renderBuilder(s);
  };
}

/** A template with its blanks as tiles (filled, empty, or the active one). */
function tplHtml(t: Template, words: (string | null)[], at = -1): string {
  let i = 0;
  return esc(t.text).replace(/\{(\w+)\}/g, (_, slot: Slot) => {
    const k = i++;
    const w = words[k];
    const cls = w ? (slot === 'guess' ? 'tile g' : 'tile') : `tile blank${k === at ? ' active' : ''}`;
    return `<span class="${cls}" data-i="${k}">${esc(w ?? SLOT_LABEL[slot])}</span>`;
  });
}

// ---- guessers (describe + rapid)

function guesserView(s: RbState): void {
  const rapid = s.phase === 'rapid';
  const cat = rapid ? s.rapid!.cat : s.turn!.cat;
  const who = s.players.find((p) => p.id === s.turn?.presenter);
  view.innerHTML = `<div style="display:flex;align-items:center;gap:10px">${catBadge(cat)}<span class="lead">${rapid ? 'Everyone’s guessing' : `${esc(who?.name ?? '')} is describing`}</span></div>
    <div class="sentences-ph" id="gsents"></div>
    <div class="myg" id="myg"></div>
    <div class="guessbox"><input type="text" id="g" maxlength="${RB_MAX_GUESS}" placeholder="Your guess…" autocomplete="off" enterkeyhint="send"/><button class="btn red" id="gsend">Guess</button></div>`;
  const inp = $<HTMLInputElement>('g')!;
  const send = () => {
    const v = inp.value.trim();
    if (!v) return;
    net.send(RbMsg.Guess, { text: v });
    inp.value = '';
    buzz(10);
    inp.focus();
  };
  $('gsend')!.onclick = send;
  inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } };
  gKey = '';
  patchGuesser(s);
}

let gKey = '';
function patchGuesser(s: RbState): void {
  const box = $('gsents');
  if (!box) return;
  const sents = s.phase === 'rapid' ? s.rapid?.sentences ?? [] : s.turn?.sentences ?? [];
  const mine = net.you.mine ?? [];
  const k = `${sents.length}|${mine.length}|${mine.at(-1)?.close}`;
  if (k === gKey) return;
  const newSentence = gKey && Number(gKey.split('|')[0]) < sents.length;
  gKey = k;
  if (newSentence) buzz(15);
  box.innerHTML = sents.length ? sents.slice(-4).map((x) => `<div class="strip"><span class="num">${sents.indexOf(x) + 1}</span>${sentenceHtml(x, s.players, net.faces)}</div>`).join('') : '<p class="lead">Waiting for the first clue…</p>';
  $('myg')!.innerHTML = mine.slice(-10).reverse().map((g) => `<span class="${g.right ? 'right' : g.close ? 'close' : ''}">${esc(g.text)}${g.close ? ' · close!' : ''}</span>`).join('');
}

// ---- reveal + scores

function revealView(s: RbState): void {
  const t = s.turn!;
  const m = me(s);
  const pts = t.points?.[m?.id ?? ''] ?? 0;
  const solver = s.players.find((p) => p.id === t.solvedBy);
  view.innerHTML = `<div class="secret" style="--c:${CATS[t.cat].color};margin-top:20px"><div><small>It was</small><b>${esc(t.answer ?? '')}</b></div></div>
    <div class="done-msg"><div class="big">${pts ? '🎉' : solver ? '👏' : '⏰'}</div>
    <h2>${pts ? `+${pts.toLocaleString()} points` : solver ? `${esc(solver.name)} got it` : 'Nobody got it'}</h2>
    <p class="lead">${pts && t.solvedBy === m?.id ? 'You guessed it!' : pts && t.presenter === m?.id ? 'Nicely described.' : pts ? 'Your guess helped!' : 'Look at the big screen.'}</p></div>`;
  if (pts) buzz([30, 40, 30]);
}

function scoresView(s: RbState): void {
  const m = me(s);
  const rows = [...s.players].sort((a, b) => b.score - a.score);
  const rank = rows.findIndex((p) => p.id === m?.id) + 1;
  view.innerHTML = `<h2>${s.phase === 'podium' ? (rank === 1 ? 'You win! 🏆' : `You finished #${rank}`) : `You’re #${rank}`}</h2>
    <div class="ranklist">${rows.map((p, i) => `<div class="r ${p.id === m?.id ? 'me' : ''}"><b style="width:22px;text-align:center">${i + 1}</b>${pfp(s, p.id)}${esc(p.name)}<span class="n">${p.score.toLocaleString()}${s.gains?.[p.id] ? ` <small style="color:var(--mint)">+${s.gains[p.id]!.toLocaleString()}</small>` : ''}</span></div>`).join('')}</div>
    ${s.phase === 'podium' && m?.vip ? `<button class="btn" id="again">Play again</button>` : ''}`;
  const a = $('again');
  if (a) a.onclick = () => net.send(RbMsg.Again);
}

draw();
