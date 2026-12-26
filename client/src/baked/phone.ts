import './baked.css';
import { HbNet, errText } from './net';
import { avatarHtml, esc, inventorSvg, logoHtml } from './art';
import { paintSketch, sketchSvg } from './sketch';
import {
  AV_GEAR, HB_MAX_BOTS, HB_MAX_FILL, HB_MAX_LABEL, HB_MAX_NAME, HB_MAX_PLAYERS, HB_MAX_TAG, HILITE, HbMsg, INK, INK_NAMES, MAX_LABELS, MAX_POINTS, MAX_STROKES,
  NAP_H, NAP_W, REACTIONS, SLIDES, WIDTHS, money, type Drawing, type HbInvention, type HbPlayer, type HbState, type Stroke,
} from './protocol';

/**
 * The phone: write problems, choose one, sketch the invention on a napkin (name + tagline), present it
 * slide by slide (or let Mister Moolah do it), react to other pitches, and place investment chips.
 */
const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
const buzz = (ms: number | number[]) => navigator.vibrate?.(ms);

interface Saved { code: string; name: string; avatar: number }
const saved = (): Saved | null => {
  try { return JSON.parse(sessionStorage.getItem('hb:seat') ?? 'null') as Saved | null; } catch { return null; }
};
/** This phone, across reconnects and name changes (shared by the party games). */
const pid = localStorage.getItem('party:pid') ?? (() => {
  const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  localStorage.setItem('party:pid', id);
  return id;
})();

let net = new HbNet();
let name = localStorage.getItem('hb:name') ?? localStorage.getItem('party:name') ?? '';
let avatar = Number(localStorage.getItem('hb:avatar') ?? Math.floor(Math.random() * 8));
let code = (params.get('code') ?? saved()?.code ?? '').toUpperCase().slice(0, 4);
let viewKey = '';
let lastStage = '';
let error = '';
let leaving = false;
let reconnecting = 0;
// Drafts that survive redraws.
const fills = new Map<number, string>();
let sketch: Drawing = { s: [], l: [] };
let ink = 0;
let width = 1;
let labelMode = false;
let drawStep: 'sketch' | 'name' = 'sketch';
let invName = '';
let invTag = '';
let sketchRound = '';
let chips: Array<string | null> = [];
let chipSel = 0;

document.querySelector('.backdrop')!.innerHTML = `<div class="sky"></div><div class="stars"></div><div class="floor"></div><div class="grain"></div>`;
app.innerHTML = `<div class="ph"><div class="ph-top" id="top"></div><div class="ph-main" id="view"></div></div>`;
const top = document.getElementById('top')!;
const view = document.getElementById('view')!;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

const me = (s: HbState): HbPlayer | undefined => (net.you.me ? s.players.find((p) => p.id === net.you.me) : undefined);
const pl = (s: HbState, id: string | undefined) => s.players.find((p) => p.id === id);

function wire(n: HbNet): void {
  n.onState = () => draw();
  n.onYou = () => draw();
  n.onArt = () => { for (const el of view.querySelectorAll<HTMLElement>('[data-art]')) { const d = net.art.get(el.dataset.art!); if (d && !el.firstChild) el.innerHTML = sketchSvg(d); } };
  n.onError = (m) => { error = m; viewKey = ''; draw(); };
  n.onClosed = (c, reason) => {
    if (leaving) return;
    if (c >= 4000 && c <= 4004) { error = reason ?? 'Disconnected.'; sessionStorage.removeItem('hb:seat'); viewKey = ''; return draw(); }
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
      net = new HbNet();
      wire(net);
      await net.join(s.code, { role: 'player', name: s.name, avatar: s.avatar, pid });
      break;
    } catch (e) {
      const m = errText(e);
      if (/No game with that code|already started|full/.test(m)) { error = m; sessionStorage.removeItem('hb:seat'); break; }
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
  localStorage.setItem('hb:name', name);
  localStorage.setItem('party:name', name);
  localStorage.setItem('hb:avatar', String(avatar));
  view.innerHTML = `<h2 class="mt">Registering…</h2>`;
  try {
    if (create) await net.create({ role: 'player', name, avatar, pid });
    else await net.join(code, { role: 'player', name, avatar, pid });
    code = net.state?.code ?? code;
    sessionStorage.setItem('hb:seat', JSON.stringify({ code: net.room!.roomId, name, avatar }));
  } catch (e) {
    error = errText(e);
  }
  viewKey = '';
  draw();
}

// ------------------------------------------------------------------ draw

function drawTop(s: HbState | null): void {
  const m = s ? me(s) : undefined;
  const k = m ? `${m.name}|${m.score}|${m.avatar}` : s ? 'logo' : '';
  if (top.dataset.k === k) return;
  top.dataset.k = k;
  top.innerHTML = m ? `${avatarHtml(m)}<b>${esc(m.name)}</b><span class="spacer"></span><span class="cash">${money(m.score)}</span>` : s ? logoHtml('small') : '';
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
    if (key !== viewKey) { viewKey = key; if (net.you.pending) seatView(free); else view.innerHTML = `<h2 class="mt">Registering…</h2>`; }
    return;
  }
  const y = net.you;
  const stage = `${s.phase}|${s.round}`;
  if (stage !== lastStage) {
    if (lastStage) buzz(25);
    lastStage = stage;
    viewKey = '';
    if (s.phase === 'invest') { chips = []; chipSel = 0; }
  }
  // A fresh napkin each round.
  const r = `${s.round}|${s.phase === 'draw' ? 'd' : ''}`;
  if (s.phase === 'draw' && sketchRound !== r) { sketchRound = r; sketch = { s: [], l: [] }; undoStack.length = 0; drawStep = 'sketch'; invName = ''; invTag = ''; labelMode = false; }
  if (s.phase === 'problems' && lastStage === stage && !y.prompts.length) fills.clear();
  const p = s.pitch;
  const key = [stage, error, m.done, m.vip,
    s.phase === 'lobby' ? JSON.stringify([s.players.map((x) => [x.id, x.name]), s.config, s.hasScreen]) : '',
    s.phase === 'problems' ? JSON.stringify(y.prompts.map((x) => !!x.text)) : '',
    s.phase === 'choose' || s.phase === 'finalPick' ? JSON.stringify([y.offers.length, y.solving, s.picker]) : '',
    s.phase === 'draw' ? JSON.stringify([y.invented, drawStep]) : '',
    s.phase === 'pitch' ? JSON.stringify([p?.inv, p?.slide, p?.host]) : '',
    s.phase === 'invest' ? JSON.stringify([!!y.placed, s.inventions.length]) : '',
  ].join('|');
  if (key !== viewKey) {
    viewKey = key;
    full(s, m);
  }
}

function msgView(icon: string, title: string, lead = '', extra = ''): void {
  view.innerHTML = `<div class="msg"><div class="icon">${icon}</div>${title ? `<h2>${title}</h2>` : ''}${lead ? `<p class="lead">${lead}</p>` : ''}${extra}</div>`;
}

function skipBtn(m: HbPlayer): string {
  return m.vip ? `<button class="btn ghost small" id="p-skip">Skip ▸</button>` : '';
}
view.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest('button');
  if (t?.id === 'p-skip') net.send(HbMsg.Skip);
});

function full(s: HbState, m: HbPlayer): void {
  switch (s.phase) {
    case 'lobby': return lobbyView(s, m);
    case 'intro': return msgView('🐷', 'Welcome to the Expo', 'Mister Moolah is explaining the rules. Watch the big screen.', skipBtn(m));
    case 'roundIntro': return msgView(s.final ? '🏆' : '💡', s.final ? 'The Grand Finale' : `Round ${s.round}`, s.final ? 'Everybody solves the same problem. Biggest chips of the night.' : `Chips this round: ${s.chips.map(money).join(' / ')}. Funding goal ${money(s.goal)}.`, skipBtn(m));
    case 'problems': return problemsView(s, m);
    case 'choose': return chooseView(s, m);
    case 'finalPick': return finalPickView(s, m);
    case 'draw': return drawView(s, m);
    case 'pitch': return pitchView(s, m);
    case 'invest': return investView(s, m);
    case 'funding': return fundingView(s, m);
    case 'scores': {
      const rank = [...s.players].sort((a, b) => b.score - a.score).findIndex((p) => p.id === m.id) + 1;
      return msgView(avatarHtml(m, 'huge'), `You’re #${rank}`, `${money(m.score)} in the bank.`, skipBtn(m));
    }
    case 'podium': {
      const w = pl(s, s.winner);
      const again = m.vip ? `<button class="btn gold" id="p-again">Another expo</button>` : '';
      msgView(w ? avatarHtml(w, 'huge') : '🏆', w?.id === m.id ? 'You’re the tycoon of tomorrow!' : `${esc(w?.name ?? 'Nobody')} wins`, `You finished with ${money(m.score)}.`, again);
      $('p-again')?.addEventListener('click', () => net.send(HbMsg.Again));
      return;
    }
  }
}

// ------------------------------------------------------------------ join + lobby

/** Joined mid-show: take over the seat of somebody who left (or your own, under another name). */
function seatView(free: HbPlayer[]): void {
  if (!free.length) msgView('🎟️', 'No empty seats', 'Everyone’s still here. You’ll join the next expo.', `<button class="btn ghost small" id="p-leave">Leave</button>`);
  else view.innerHTML = `<div class="msg"><div class="icon">🎟️</div><h2>The expo is on!</h2><p class="lead">Take an empty seat. You keep its inventions and money.</p>
      ${error ? `<div class="err">${esc(error)}</div>` : ''}
      <div class="opts">${free.map((p) => `<button class="opt seat" data-id="${p.id}">${avatarHtml(p, 'mini')}<b>${esc(p.name)}</b><span>${money(p.score)}</span></button>`).join('')}</div>
      <button class="btn ghost small" id="p-leave">Leave</button></div>`;
  for (const b of view.querySelectorAll<HTMLButtonElement>('.opt.seat')) {
    b.onclick = () => {
      error = '';
      const p = free.find((x) => x.id === b.dataset.id);
      if (!p) return;
      name = p.name;
      sessionStorage.setItem('hb:seat', JSON.stringify({ code: net.room!.roomId, name, avatar: p.avatar }));
      net.send(HbMsg.Claim, { id: p.id });
    };
  }
  $('p-leave')!.onclick = () => {
    leaving = true;
    net.leave();
    sessionStorage.removeItem('hb:seat');
    location.reload();
  };
}

function joinView(): void {
  view.innerHTML = `<div class="join">
    ${logoHtml('mid')}
    <label>Room code<input id="j-code" maxlength="4" autocomplete="off" autocapitalize="characters" value="${esc(code)}" placeholder="ABCD"/></label>
    <label>Your name<input id="j-name" maxlength="14" autocomplete="off" value="${esc(name)}" placeholder="Name"/></label>
    <div class="lbl">Pick your inventor</div>
    <div class="avs">${AV_GEAR.map((n, i) => `<button class="avb ${i === avatar ? 'on' : ''}" data-i="${i}" title="${n}">${inventorSvg(i)}</button>`).join('')}</div>
    ${error ? `<div class="err">${esc(error)}</div>` : ''}
    <button class="btn gold" id="j-go">Enter the expo</button>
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

function lobbyView(s: HbState, m: HbPlayer): void {
  const others = s.players.map((p) => `<span class="pp">${avatarHtml(p, 'mini')}${esc(p.name)}</span>`).join('');
  const humans = s.players.filter((p) => !p.bot).length;
  view.innerHTML = `<div class="lobbyph">
    <div class="bigw">${inventorSvg(m.avatar)}</div>
    <h2>You’re in, ${esc(m.name)}!</h2>
    <p class="lead">${s.hasScreen ? 'Look at the big screen.' : `Room code <b class="code">${esc(s.code)}</b>. Friends can join from their phones.`}</p>
    <div class="plist">${others}</div>
    ${m.vip ? `<div class="vipbox">
      <div class="grp"><span>Bots</span><button id="b-less">−</button><b>${s.config.bots}</b><button id="b-more">+</button></div>
      <div class="grp"><span>Expo</span><button id="b-short" class="${s.config.length === 'short' ? 'on' : ''}">Short</button><button id="b-long" class="${s.config.length === 'long' ? 'on' : ''}">Long</button></div>
      <div class="grp"><span>Pitches by</span><button id="b-self" class="${s.config.hostPitches ? '' : 'on'}">You</button><button id="b-host" class="${s.config.hostPitches ? 'on' : ''}">Mister Moolah</button></div>
      <button class="btn gold" id="b-start" ${s.players.length >= 3 ? '' : 'disabled'}>${s.players.length >= 3 ? 'Open the expo!' : 'Need 3+ inventors (add bots)'}</button>
    </div>` : `<p class="lead small">Waiting for ${esc(s.players.find((p) => p.vip)?.name ?? 'the host')} to open the expo.</p>`}
  </div>`;
  if (!m.vip) return;
  const cfg = (c: Partial<HbState['config']>) => net.send(HbMsg.Config, c);
  $('b-less')!.onclick = () => cfg({ bots: s.config.bots - 1 });
  $('b-more')!.onclick = () => cfg({ bots: Math.min(HB_MAX_BOTS, HB_MAX_PLAYERS - humans, s.config.bots + 1) });
  $('b-short')!.onclick = () => cfg({ length: 'short' });
  $('b-long')!.onclick = () => cfg({ length: 'long' });
  $('b-self')!.onclick = () => cfg({ hostPitches: false });
  $('b-host')!.onclick = () => cfg({ hostPitches: true });
  $('b-start')!.onclick = () => net.send(HbMsg.Start);
}

// ------------------------------------------------------------------ problems

function problemsView(_s: HbState, m: HbPlayer): void {
  const y = net.you;
  const todo = y.prompts.find((p) => !p.text);
  if (!todo || m.done) return msgView('📮', 'In the problem box!', 'Waiting for the other inventors.');
  const n = y.prompts.indexOf(todo) + 1;
  const [before, after] = todo.tpl.split('___');
  view.innerHTML = `<div class="writeph"><p class="kicker">Problem ${n} of ${y.prompts.length}</p><h3>Finish the problem</h3>
    <div class="probcard"><span>${esc(before ?? '')}</span><input id="f-in" maxlength="${HB_MAX_FILL}" autocomplete="off" placeholder="…" value="${esc(fills.get(todo.slot) ?? '')}"/><span>${esc(after ?? '')}</span></div>
    ${error ? `<div class="err">${esc(error)}</div>` : ''}
    <button class="btn gold" id="f-go">Submit problem</button></div>`;
  const inp = $<HTMLInputElement>('f-in')!;
  inp.focus();
  inp.oninput = () => fills.set(todo.slot, inp.value);
  const go = () => {
    const v = inp.value.trim();
    if (!v) return inp.focus();
    net.send(HbMsg.Problem, { slot: todo.slot, fill: v });
    fills.delete(todo.slot);
    buzz(30);
  };
  $('f-go')!.onclick = go;
  inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
}

function chooseView(_s: HbState, m: HbPlayer): void {
  const y = net.you;
  if (y.solving || m.done) return msgView('📌', 'Problem picked!', y.solving ? `You’re solving: “${esc(y.solving)}”` : 'Waiting for the others.');
  view.innerHTML = `<div class="writeph"><h3>Which problem will you solve?</h3>
    <div class="opts">${y.offers.map((o) => `<button class="opt prob" data-id="${o.id}">“${esc(o.text)}”</button>`).join('')}</div></div>`;
  view.querySelectorAll<HTMLElement>('.opt').forEach((b) => (b.onclick = () => { net.send(HbMsg.Choose, { problem: b.dataset.id }); buzz(30); }));
}

function finalPickView(s: HbState, m: HbPlayer): void {
  const y = net.you;
  if (s.picker !== m.id) return msgView(avatarHtml(pl(s, s.picker), 'huge'), `${esc(pl(s, s.picker)?.name ?? '')} is choosing`, 'The inventor in last place picks the one problem everybody solves.');
  if (m.done) return msgView('📌', 'Chosen!', 'Everybody solves your pick.');
  view.innerHTML = `<div class="writeph"><p class="kicker">You’re in last place, so you choose</p><h3>The problem for everybody</h3>
    <div class="opts">${y.offers.map((o) => `<button class="opt prob" data-id="${o.id}">“${esc(o.text)}”</button>`).join('')}</div></div>`;
  view.querySelectorAll<HTMLElement>('.opt').forEach((b) => (b.onclick = () => { net.send(HbMsg.Choose, { problem: b.dataset.id }); buzz(30); }));
}

// ------------------------------------------------------------------ the napkin

let autoSubmit = 0;
function submitInvention(): void {
  net.send(HbMsg.Invent, { d: sketch, name: invName.trim(), tagline: invTag.trim() });
  buzz([30, 40, 30]);
}

function drawView(_s: HbState, m: HbPlayer): void {
  const y = net.you;
  clearInterval(autoSubmit);
  if (y.invented || m.done) return msgView('💡', 'Invention filed!', 'Waiting for the other inventors. Get your pitch ready!');
  // Whatever is on the napkin goes in when the clock runs out.
  autoSubmit = window.setInterval(() => {
    const st = net.state;
    if (!st || st.phase !== 'draw' || net.you.invented) return clearInterval(autoSubmit);
    if (st.deadline && net.remaining() <= 250) { clearInterval(autoSubmit); submitInvention(); }
  }, 200);
  if (drawStep === 'name') return nameView(y.solving ?? '');
  view.innerHTML = `<div class="drawph">
    <div class="solving"><small>Solve</small> “${esc(y.solving ?? '')}”</div>
    <div class="napwrap" id="napwrap"><canvas id="nap"></canvas><div class="labelbar" id="labelbar" hidden><input id="lb-in" maxlength="${HB_MAX_LABEL}" placeholder="Label text" autocomplete="off"/><button class="btn gold small" id="lb-ok">Add</button><button class="btn ghost small" id="lb-x">✕</button></div></div>
    <div class="tools">
      <div class="inks">${INK.map((c, i) => `<button class="ink ${i === ink ? 'on' : ''} ${i === HILITE ? 'hl' : ''}" data-i="${i}" title="${INK_NAMES[i]}" style="--c:${c}"></button>`).join('')}</div>
      <div class="widths">${WIDTHS.map((w, i) => `<button class="wd ${i === width ? 'on' : ''}" data-i="${i}"><i style="--w:${Math.min(22, w * 0.8)}px"></i></button>`).join('')}</div>
    </div>
    <div class="tools2">
      <button class="btn ghost small ${labelMode ? 'on' : ''}" id="t-label">✎ Label</button>
      <button class="btn ghost small" id="t-undo">↶ Undo</button>
      <button class="btn ghost small" id="t-clear">Clear</button>
      <button class="btn gold small" id="t-next">Name it ▸</button>
    </div>
  </div>`;
  const cv = $<HTMLCanvasElement>('nap')!;
  const wrap = $('napwrap')!;
  const ctx = cv.getContext('2d')!;
  let scale = 1;
  const font = `'Patrick Hand', 'Comic Sans MS', cursive`;
  const repaint = () => { ctx.clearRect(0, 0, cv.width, cv.height); paintSketch(ctx, sketch, scale, font); };
  const size = () => {
    const w = wrap.clientWidth;
    const dpr = Math.min(2.5, devicePixelRatio || 1);
    cv.style.width = `${w}px`;
    cv.style.height = `${(w * NAP_H) / NAP_W}px`;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(((w * NAP_H) / NAP_W) * dpr);
    scale = cv.width / NAP_W;
    repaint();
  };
  size();
  new ResizeObserver(size).observe(wrap);
  const pts = () => sketch.s.reduce((a, x) => a + x.p.length / 2, 0);
  const at = (e: PointerEvent): [number, number] => {
    const r = cv.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * NAP_W), Math.round(((e.clientY - r.top) / r.height) * NAP_H)];
  };
  let cur: Stroke | null = null;
  let labelAt: [number, number] | null = null;
  cv.onpointerdown = (e) => {
    e.preventDefault();
    const [x, y] = at(e);
    if (labelMode) {
      if (sketch.l.length >= MAX_LABELS) return;
      labelAt = [x, y];
      $('labelbar')!.hidden = false;
      $<HTMLInputElement>('lb-in')!.value = '';
      $<HTMLInputElement>('lb-in')!.focus();
      return;
    }
    if (sketch.s.length >= MAX_STROKES || pts() >= MAX_POINTS) return;
    cv.setPointerCapture(e.pointerId);
    cur = { c: ink, w: width, p: [x, y] };
    sketch.s.push(cur);
    undoStack.push('s');
    repaint();
  };
  cv.onpointermove = (e) => {
    if (!cur) return;
    for (const ev of e.getCoalescedEvents?.() ?? [e]) {
      const [x, y] = at(ev);
      const n = cur.p.length;
      if (Math.hypot(x - cur.p[n - 2]!, y - cur.p[n - 1]!) < 4 || pts() >= MAX_POINTS) continue;
      cur.p.push(Math.max(0, Math.min(NAP_W, x)), Math.max(0, Math.min(NAP_H, y)));
    }
    repaint();
  };
  cv.onpointerup = cv.onpointercancel = () => { cur = null; };
  const addLabel = () => {
    const t = $<HTMLInputElement>('lb-in')!.value.trim();
    if (t && labelAt) { sketch.l.push({ x: labelAt[0], y: labelAt[1], t, c: ink === HILITE ? 0 : ink }); undoStack.push('l'); }
    labelAt = null;
    $('labelbar')!.hidden = true;
    repaint();
  };
  $('lb-ok')!.onclick = addLabel;
  $<HTMLInputElement>('lb-in')!.onkeydown = (e) => { if (e.key === 'Enter') addLabel(); };
  $('lb-x')!.onclick = () => { labelAt = null; $('labelbar')!.hidden = true; };
  view.querySelectorAll<HTMLElement>('.ink').forEach((b) => (b.onclick = () => { ink = Number(b.dataset.i); view.querySelectorAll('.ink').forEach((x) => x.classList.toggle('on', x === b)); }));
  view.querySelectorAll<HTMLElement>('.wd').forEach((b) => (b.onclick = () => { width = Number(b.dataset.i); view.querySelectorAll('.wd').forEach((x) => x.classList.toggle('on', x === b)); }));
  $('t-label')!.onclick = () => { labelMode = !labelMode; $('t-label')!.classList.toggle('on', labelMode); };
  // Undo takes back the last thing added, stroke or label.
  $('t-undo')!.onclick = () => {
    const last = undoStack.pop();
    if (last === 'l') sketch.l.pop();
    else if (last === 's') sketch.s.pop();
    repaint();
  };
  let armed = 0;
  $('t-clear')!.onclick = () => {
    const b = $('t-clear')!;
    if (!armed) { armed = window.setTimeout(() => { armed = 0; b.textContent = 'Clear'; }, 2000); b.textContent = 'Sure?'; return; }
    clearTimeout(armed); armed = 0;
    sketch = { s: [], l: [] };
    undoStack.length = 0;
    b.textContent = 'Clear';
    repaint();
  };
  $('t-next')!.onclick = () => { drawStep = 'name'; viewKey = ''; draw(); };
}
/** What was added to the napkin, in order, for undo. */
const undoStack: Array<'s' | 'l'> = [];

function nameView(problem: string): void {
  view.innerHTML = `<div class="writeph namer">
    <div class="solving"><small>Solve</small> “${esc(problem)}”</div>
    <div class="napthumb">${sketchSvg(sketch)}</div>
    <label>Name your invention<input id="n-name" maxlength="${HB_MAX_NAME}" autocomplete="off" placeholder="The Sock-o-Matic" value="${esc(invName)}"/></label>
    <label>Tagline<input id="n-tag" maxlength="${HB_MAX_TAG}" autocomplete="off" placeholder="Never lose a sock again!" value="${esc(invTag)}"/></label>
    <div class="row2"><button class="btn ghost small" id="n-back">◂ Back to sketch</button><button class="btn gold" id="n-go">File the patent</button></div>
  </div>`;
  const n = $<HTMLInputElement>('n-name')!, t = $<HTMLInputElement>('n-tag')!;
  if (!invName) n.focus();
  n.oninput = () => { invName = n.value; };
  t.oninput = () => { invTag = t.value; };
  $('n-back')!.onclick = () => { drawStep = 'sketch'; viewKey = ''; draw(); };
  $('n-go')!.onclick = () => {
    if (!invName.trim()) return n.focus();
    if (!invTag.trim()) return t.focus();
    if (!sketch.s.length && !sketch.l.length) { drawStep = 'sketch'; viewKey = ''; error = ''; draw(); return; }
    submitInvention();
  };
}

// ------------------------------------------------------------------ pitches

function slidePreview(inv: HbInvention | undefined, slide: number): string {
  if (!inv) return '';
  if (slide === 0) return `<div class="pslide"><small>The problem</small><p>“${esc(inv.problem ?? '')}”</p></div>`;
  const art = net.art.get(inv.id);
  const nap = `<div class="napthumb" data-art="${inv.id}">${art ? sketchSvg(art) : ''}</div>`;
  if (slide === 1) return `<div class="pslide">${nap}</div>`;
  return `<div class="pslide">${nap}<h3 class="pname">${esc(inv.name ?? '')}</h3><p class="ptag">${esc(inv.tagline ?? '')}</p></div>`;
}

function pitchView(s: HbState, m: HbPlayer): void {
  const p = s.pitch!;
  const inv = s.inventions.find((i) => i.id === p.inv);
  if (p.presenter === m.id) {
    if (p.host) return void (view.innerHTML = `<div class="writeph"><p class="kicker">Your pitch · ${SLIDES[p.slide]}</p><h3>🐷 Mister Moolah is pitching it</h3>${slidePreview(inv, p.slide)}</div>`);
    const say = p.slide === 0 ? 'Read the problem out loud:' : p.slide === 1 ? 'Show off your sketch. Explain how it works!' : 'The big reveal! Say it with gusto:';
    view.innerHTML = `<div class="writeph prompter"><p class="kicker">You’re presenting · slide ${p.slide + 1} of 3</p><h3>${say}</h3>${slidePreview(inv, p.slide)}
      <button class="btn gold big" id="p-next">${p.slide < 2 ? 'Next slide ▸' : 'Finish pitch ✓'}</button>
      <button class="btn ghost small" id="p-host">🐷 Let Mister Moolah pitch it</button></div>`;
    $('p-next')!.onclick = () => { net.send(HbMsg.Next); buzz(20); ($('p-next') as HTMLButtonElement).disabled = true; };
    $('p-host')!.onclick = () => net.send(HbMsg.HostPitch);
    return;
  }
  const who = pl(s, p.presenter);
  view.innerHTML = `<div class="writeph watch"><p class="kicker">${avatarHtml(who, 'mini')} ${esc(who?.name ?? '')} is pitching · ${SLIDES[p.slide]}</p>
    ${!s.hasScreen || p.slide > 0 ? slidePreview(inv, p.slide) : '<p class="lead">Eyes on the big screen!</p>'}
    <div class="reactpad">${REACTIONS.map((r, k) => `<button class="rx" data-k="${k}">${r}</button>`).join('')}</div></div>`;
  view.querySelectorAll<HTMLElement>('.rx').forEach((b) => (b.onclick = () => { net.send(HbMsg.React, { k: Number(b.dataset.k) }); buzz(12); b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); }));
}

// ------------------------------------------------------------------ investing + funding

function investView(s: HbState, m: HbPlayer): void {
  const y = net.you;
  const opts = s.inventions.filter((i) => i.inventor !== m.id);
  const n = Math.min(s.chips.length, opts.length);
  if (y.placed || m.done) {
    return msgView('💼', 'Chips placed!', y.placed?.map((id, k) => `${money(s.chips[k]!)} on ${esc(s.inventions.find((i) => i.id === id)?.name ?? '')}`).join('<br>') ?? '');
  }
  if (!n) return msgView('💼', 'Nothing to back', 'Sit tight.');
  if (chips.length !== n) chips = Array.from({ length: n }, () => null);
  const render = () => {
    view.innerHTML = `<div class="writeph invest"><h3>Back your favourites</h3><p class="lead small">Tap a chip, then an invention. Three different ones.</p>
      <div class="chips">${chips.map((c, k) => `<button class="chipb ${k === chipSel ? 'sel' : ''} ${c ? 'used' : ''}" data-k="${k}">${money(s.chips[k]!)}</button>`).join('')}</div>
      <div class="ilist">${opts.map((inv) => {
        const k = chips.indexOf(inv.id);
        const art = net.art.get(inv.id);
        return `<button class="iopt ${k >= 0 ? 'on' : ''}" data-id="${inv.id}"><div class="napthumb" data-art="${inv.id}">${art ? sketchSvg(art) : ''}</div><div class="it"><b>${esc(inv.name ?? '')}</b><small>by ${esc(pl(s, inv.inventor)?.name ?? '')}</small></div>${k >= 0 ? `<span class="tag">${money(s.chips[k]!)}</span>` : ''}</button>`;
      }).join('')}</div>
      <button class="btn gold" id="i-go" ${chips.every(Boolean) ? '' : 'disabled'}>Invest!</button></div>`;
    view.querySelectorAll<HTMLElement>('.chipb').forEach((b) => (b.onclick = () => { chipSel = Number(b.dataset.k); render(); }));
    view.querySelectorAll<HTMLElement>('.iopt').forEach((b) => (b.onclick = () => {
      const id = b.dataset.id!;
      const had = chips.indexOf(id);
      if (had >= 0) chips[had] = null;
      if (had !== chipSel) chips[chipSel] = id;
      const next = chips.findIndex((c) => !c);
      if (next >= 0) chipSel = next;
      buzz(15);
      render();
    }));
    $('i-go')!.onclick = () => { if (chips.every(Boolean)) { net.send(HbMsg.Invest, { chips }); buzz([30, 40, 30]); } };
  };
  render();
}

function fundingView(s: HbState, m: HbPlayer): void {
  const mine = s.inventions.find((i) => i.inventor === m.id);
  const dividends = s.inventions.filter((i) => i.funded).flatMap((i) => (i.backers ?? []).filter((b) => b.p === m.id).map((b) => b.chip)).reduce((a, b) => a + b, 0);
  const lines = [
    mine ? `${esc(mine.name ?? '')} raised <b>${money(mine.raised ?? 0)}</b>${mine.funded ? ` + ${money(s.bonus)} bonus` : ''}` : '',
    dividends ? `Your picks paid <b>${money(dividends)}</b> in dividends` : '',
  ].filter(Boolean).join('<br>');
  msgView(mine?.funded ? '🎉' : '📈', mine?.funded ? 'Funded!' : 'The results', lines || 'Watch the big screen.', skipBtn(m));
}

addEventListener('pagehide', () => { leaving = true; });
draw();
