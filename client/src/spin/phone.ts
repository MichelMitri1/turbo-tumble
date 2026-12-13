import './spin.css';
import { SpNet, errText } from './net';
import { avatarHtml, buddySvg, esc, logoHtml, money, slicesHtml, slotWheelSvg, wheelSvg } from './art';
import {
  AV_COLORS, AV_NAMES, POWER_HOW, POWER_NAMES, Q_HOW, Q_NAMES, SP_MAX_ASK, SP_MAX_BOTS, SP_MAX_GUESS, SP_MAX_PLAYERS, SP_MIN_PLAYERS,
  SpMsg, spinAngle, type SpPlayer, type SpSpin, type SpState,
} from './protocol';

/**
 * The phone: ask the Gyro, answer seven kinds of question, place your slices on the wheel, swipe to
 * spin it, vote, use the Power Slice, and spin the Winner and Answer wheels.
 */
const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
const buzz = (ms: number | number[]) => navigator.vibrate?.(ms);

interface Saved { code: string; name: string; avatar: number }
const saved = (): Saved | null => {
  try { return JSON.parse(sessionStorage.getItem('sp:seat') ?? 'null') as Saved | null; } catch { return null; }
};

let net = new SpNet();
let name = localStorage.getItem('sp:name') ?? localStorage.getItem('tc:name') ?? localStorage.getItem('party:name') ?? '';
let avatar = Number(localStorage.getItem('sp:avatar') ?? Math.floor(Math.random() * 8));
let code = (params.get('code') ?? saved()?.code ?? '').toUpperCase().slice(0, 4);
let viewKey = '';
let lastStage = '';
let error = '';
let leaving = false;
let reconnecting = 0;
let askDraft = '';
let numDraft = '';
let pickLeft = -1;
let takeBack = false;
let powerMode = false;
let swapSel: string[] = [];

document.querySelector('.backdrop')!.innerHTML = `<div class="sky"></div><div class="sun"></div><div class="rays"></div><div class="stars"></div><div class="clouds c1"></div>`;
app.innerHTML = `<div class="ph"><div class="ph-top" id="top"></div><div class="ph-main" id="view"></div></div>`;
const top = document.getElementById('top')!;
const view = document.getElementById('view')!;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

const me = (s: SpState): SpPlayer | undefined => s.players.find((p) => !p.bot && p.name.toLowerCase() === name.toLowerCase());
const pl = (s: SpState, id: string | undefined) => s.players.find((p) => p.id === id);

function wire(n: SpNet): void {
  n.onState = () => draw();
  n.onYou = () => draw();
  n.onError = (m) => { error = m; viewKey = ''; draw(); };
  n.onClosed = (c, reason) => {
    if (leaving) return;
    if (c === 4000 || c === 4002 || c === 4001) { error = reason ?? 'Disconnected.'; sessionStorage.removeItem('sp:seat'); viewKey = ''; return draw(); }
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
      net = new SpNet();
      wire(net);
      await net.join(s.code, { role: 'player', name: s.name, avatar: s.avatar });
      break;
    } catch (e) {
      const m = errText(e);
      if (/No game with that code|already started|full/.test(m)) { error = m; sessionStorage.removeItem('sp:seat'); break; }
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
  localStorage.setItem('sp:name', name);
  localStorage.setItem('party:name', name);
  localStorage.setItem('sp:avatar', String(avatar));
  view.innerHTML = `<h2 class="mt">Floating up…</h2>`;
  try {
    if (create) await net.create({ role: 'player', name, avatar });
    else await net.join(code, { role: 'player', name, avatar });
    code = net.state?.code ?? code;
    sessionStorage.setItem('sp:seat', JSON.stringify({ code: net.room!.roomId, name, avatar }));
  } catch (e) {
    error = errText(e);
  }
  viewKey = '';
  draw();
}

// ------------------------------------------------------------------ draw

function drawTop(s: SpState | null): void {
  const m = s ? me(s) : undefined;
  const k = m ? `${m.name}|${m.score}|${m.avatar}|${m.hand}|${m.power}` : s ? 'logo' : '';
  if (top.dataset.k === k) return;
  top.dataset.k = k;
  top.innerHTML = m ? `${avatarHtml(m, 'mini')}<b>${esc(m.name)}</b><span class="spacer"></span><span class="cash">${money(m.score)}</span>` : s ? logoHtml('small') : '';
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
  if (!m) return void (view.innerHTML = `<h2 class="mt">Watching</h2>`);
  const y = net.you;
  const stage = `${s.phase}|${s.round}|${s.question?.no ?? ''}|${s.meter.done}|${s.power?.kind ?? ''}`;
  if (stage !== lastStage) {
    if (lastStage) buzz(25);
    lastStage = stage;
    viewKey = '';
    numDraft = '';
    pickLeft = -1;
    takeBack = false;
    swapSel = [];
    powerMode = s.phase === 'place' && m.power;
  }
  const key = [stage, error, m.done, m.vip, m.hand, m.power, m.score, JSON.stringify(y),
    s.phase === 'lobby' ? JSON.stringify([s.players.map((p) => [p.id, p.name]), s.config, s.hasScreen]) : '',
    s.phase === 'question' ? JSON.stringify([s.question?.clues?.length]) : '',
    s.phase === 'place' ? JSON.stringify(s.wheel) + takeBack + powerMode : '',
    ['poll', 'power', 'powerPick'].includes(s.phase) ? JSON.stringify([s.poll, s.power?.votes, s.power?.rainbow?.hits.length]) + swapSel.join() : '',
    s.phase === 'oracle' ? String(!!s.oracle?.spin) + (s.oracle?.answer ?? '') : '',
  ].join('#');
  if (key === viewKey) return;
  viewKey = key;
  error = '';
  anim = null;
  switch (s.phase) {
    case 'lobby': return lobbyView(s, m);
    case 'ask': return askView(s, m);
    case 'intro': return msgView('🎡', 'Welcome to Spinnacle', 'The Grand Gyro is introducing everyone. Look at the big screen.');
    case 'roundIntro': return msgView('✨', `Round ${s.round}`, s.final ? 'The final round: do best on the last question to win the ⚡ Power Slice.' : 'Three questions. Do best to earn slices.');
    case 'qIntro': return msgView('🔮', Q_NAMES[s.question!.type], Q_HOW[s.question!.type]);
    case 'question': return questionView(s, m);
    case 'reveal': return msgView(m.qpts ? '🌟' : '☁️', `${m.qpts} point${m.qpts === 1 ? '' : 's'}`, `You hold ${m.hand} slice${m.hand === 1 ? '' : 's'} this round.${m.power ? ' Plus the ⚡ Power Slice!' : ''}`, slicesHtml(m.hand, AV_COLORS[m.avatar]!));
    case 'tally': return msgView('🍕', `${m.hand} slice${m.hand === 1 ? '' : 's'}`, m.power ? 'And the ⚡ Power Slice! Get ready to place them.' : 'Get ready to place them on the wheel.', slicesHtml(m.hand, AV_COLORS[m.avatar]!));
    case 'place': return placeView(s, m);
    case 'spinWait':
    case 'spinning':
    case 'payout': return spinView(s, m);
    case 'poll': return pollView(s, m);
    case 'powerPick':
    case 'power':
    case 'powerResult': return powerView(s, m);
    case 'winnerWait':
    case 'winnerSpin':
    case 'winnerResult': return winnerView(s, m);
    case 'oracle': return oracleView(s, m);
    case 'podium': return podiumView(s, m);
  }
}

function msgView(icon: string, title: string, text: string, extra = ''): void {
  view.innerHTML = `<div class="msg"><div class="icon">${icon}</div><h2>${esc(title)}</h2><p class="lead">${esc(text)}</p>${extra}</div>`;
}

function joinView(): void {
  view.innerHTML = `<div class="join">
    ${logoHtml('mid')}
    <label>Room code<input id="j-code" maxlength="4" autocomplete="off" autocapitalize="characters" value="${esc(code)}" placeholder="ABCD"/></label>
    <label>Your name<input id="j-name" maxlength="14" autocomplete="off" value="${esc(name)}" placeholder="Name"/></label>
    <div class="lbl">Pick your planet buddy</div>
    <div class="avs">${AV_NAMES.map((n, i) => `<button class="avb ${i === avatar ? 'on' : ''}" data-i="${i}" title="${n}">${buddySvg(i)}</button>`).join('')}</div>
    ${error ? `<div class="err">${esc(error)}</div>` : ''}
    <button class="btn gold" id="j-go">Join the spectacle</button>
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

function lobbyView(s: SpState, m: SpPlayer): void {
  const humans = s.players.filter((p) => !p.bot).length;
  view.innerHTML = `<div class="lobbyph">
    <div class="bigbuddy">${buddySvg(m.avatar)}</div>
    <h2>You’re in, ${esc(m.name)}!</h2>
    <p class="lead">${s.hasScreen ? 'Look at the big screen.' : `Room code <b class="code">${esc(s.code)}</b>. Friends can join from their phones.`}</p>
    <div class="plist">${s.players.map((p) => `<span class="pp">${avatarHtml(p, 'mini')}${esc(p.name)}</span>`).join('')}</div>
    ${m.vip ? `<div class="vipbox">
      <div class="grp"><span>Bots</span><button id="b-less">−</button><b>${s.config.bots}</b><button id="b-more">+</button></div>
      <div class="grp"><span>Questions for the Gyro</span><button id="b-own" class="${s.config.ownQuestions ? 'on' : ''}">We write</button><button id="b-stock" class="${s.config.ownQuestions ? '' : 'on'}">Gyro picks</button></div>
      <button class="btn gold" id="b-start" ${s.players.length >= SP_MIN_PLAYERS ? '' : 'disabled'}>${s.players.length >= SP_MIN_PLAYERS ? 'Everybody’s in!' : `Need ${SP_MIN_PLAYERS}+ players (add bots)`}</button>
    </div>` : `<p class="lead small">Waiting for ${esc(s.players.find((p) => p.vip)?.name ?? 'the host')} to start.</p>`}
  </div>`;
  if (!m.vip) return;
  const cfg = (c: Partial<SpState['config']>) => net.send(SpMsg.Config, c);
  $('b-less')!.onclick = () => cfg({ bots: s.config.bots - 1 });
  $('b-more')!.onclick = () => cfg({ bots: Math.min(SP_MAX_BOTS, SP_MAX_PLAYERS - humans, s.config.bots + 1) });
  $('b-own')!.onclick = () => cfg({ ownQuestions: true });
  $('b-stock')!.onclick = () => cfg({ ownQuestions: false });
  $('b-start')!.onclick = () => net.send(SpMsg.Start);
}

function askView(_s: SpState, m: SpPlayer): void {
  if (m.done) return msgView('🔮', 'The Gyro has your question', `“${net.you.asked ?? ''}” Win the game and he’ll answer it.`);
  view.innerHTML = `<div class="askph">
    <p class="kicker">Ask the Grand Gyro anything</p>
    <textarea id="a-in" maxlength="${SP_MAX_ASK}" rows="3" placeholder="Will I ever find my other sock?">${esc(askDraft)}</textarea>
    <button class="btn gold" id="a-go">Ask</button>
    <p class="lead small">Win the game and he answers it on the big screen.</p>
  </div>`;
  const t = $<HTMLTextAreaElement>('a-in')!;
  t.oninput = () => { askDraft = t.value; };
  $('a-go')!.onclick = () => { if (askDraft.trim()) net.send(SpMsg.Ask, { q: askDraft.trim() }); };
}

// ------------------------------------------------------------------ questions

const answer = (m: Record<string, unknown>) => net.send(SpMsg.Answer, m);

function frozenHtml(until: number | undefined): string {
  const left = (until ?? 0) - net.serverNow();
  if (left <= 0) return '';
  setTimeout(() => { viewKey = ''; draw(); }, left + 50);
  return `<div class="frozen"><b>❄️ Frozen!</b><span>Wrong. ${Math.ceil(left / 1000)} seconds…</span></div>`;
}

function questionView(s: SpState, m: SpPlayer): void {
  const q = s.question!;
  const y = net.you;
  const head = `<div class="qhead"><span class="kicker">${esc(Q_NAMES[q.type])}</span><h3>${esc(q.prompt)}</h3></div>`;
  if (q.type === 'pick') {
    if (y.submitted) return msgView('📨', 'Locked in', `You picked ${y.picks?.length ?? 0}. Waiting for the others.`);
    const on = new Set(y.picks ?? []);
    view.innerHTML = `<div class="qph">${head}<div class="pick12">${q.options!.map((o, i) => `<button class="po ${on.has(i) ? 'on' : ''}" data-i="${i}">${esc(o)}</button>`).join('')}</div>
      <button class="btn gold" id="q-go">Lock in ${on.size}</button></div>`;
    view.querySelectorAll<HTMLElement>('.po').forEach((b) => (b.onclick = () => { b.classList.toggle('on'); answer({ toggle: Number(b.dataset.i) }); buzz(10); }));
    $('q-go')!.onclick = () => answer({ submit: true });
    return;
  }
  if (q.type === 'number') {
    if (y.guess !== undefined) return msgView('🔢', money(y.guess), 'Locked in. Waiting for the others.');
    view.innerHTML = `<div class="qph">${head}<div class="numout"><b id="n-out">${numDraft ? money(Number(numDraft)) : '–'}</b>${q.unit ? `<span>${esc(q.unit)}</span>` : ''}</div>
      <div class="keypad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map((k) => `<button class="key ${k === 'OK' ? 'ok' : ''}" data-k="${k}">${k}</button>`).join('')}</div></div>`;
    view.querySelectorAll<HTMLElement>('.key').forEach((b) => (b.onclick = () => {
      const k = b.dataset.k!;
      if (k === '⌫') numDraft = numDraft.slice(0, -1);
      else if (k === 'OK') { if (numDraft) answer({ guess: Number(numDraft) }); return; }
      else if (numDraft.length < 5) numDraft = (numDraft + k).replace(/^0+(?=\d)/, '');
      $('n-out')!.textContent = numDraft ? money(Number(numDraft)) : '–';
      buzz(8);
    }));
    return;
  }
  if (q.type === 'match') {
    const linked = y.linked ?? {};
    const usedR = new Set(Object.values(linked));
    if (Object.keys(linked).length >= 6) return msgView('🔗', 'All matched!', 'Waiting for the others.');
    view.innerHTML = `<div class="qph">${head}<div class="matchph">
      <div class="col">${q.left!.map((l, i) => `<button class="ml ${linked[i] !== undefined ? 'done' : ''} ${pickLeft === i ? 'on' : ''}" data-i="${i}" ${linked[i] !== undefined ? 'disabled' : ''}>${esc(l)}${linked[i] !== undefined ? `<small>${esc(q.right![linked[i]!]!)}</small>` : ''}</button>`).join('')}</div>
      <div class="col">${q.right!.map((r, i) => `<button class="mr ${usedR.has(i) ? 'done' : ''}" data-i="${i}" ${usedR.has(i) ? 'disabled' : ''}>${esc(r)}</button>`).join('')}</div>
    </div>${frozenHtml(y.frozen)}<p class="lead small">Tap a left item, then its partner.</p></div>`;
    view.querySelectorAll<HTMLElement>('.ml').forEach((b) => (b.onclick = () => { pickLeft = Number(b.dataset.i); viewKey = ''; draw(); }));
    view.querySelectorAll<HTMLElement>('.mr').forEach((b) => (b.onclick = () => {
      if (pickLeft < 0) return;
      answer({ left: pickLeft, right: Number(b.dataset.i) });
      pickLeft = -1;
    }));
    if (y.lastRight === false && (y.frozen ?? 0) > net.serverNow()) buzz([60, 40, 60]);
    return;
  }
  if (q.type === 'thisthat') {
    if (!y.item) return msgView('✅', 'All sorted!', 'Waiting for the others.');
    view.innerHTML = `<div class="qph">${head}<div class="ttitem"><small>${(y.itemNo ?? 0) + 1} of ${y.itemTotal ?? 12}</small><b>${esc(y.item)}</b></div>
      <div class="ttbins"><button class="btn bin0" id="t0">${esc(q.bins![0])}</button><button class="btn bin1" id="t1">${esc(q.bins![1])}</button></div>${frozenHtml(y.frozen)}</div>`;
    $('t0')!.onclick = () => answer({ bin: 0 });
    $('t1')!.onclick = () => answer({ bin: 1 });
    if (y.lastRight === false && (y.frozen ?? 0) > net.serverNow()) buzz([60, 40, 60]);
    return;
  }
  if (q.type === 'list' || q.type === 'taste') {
    if (m.done) return msgView('📝', `${y.found?.length ?? 0} right`, 'Waiting for the others.');
    view.innerHTML = `<div class="qph">${head}
      <form id="l-form" class="addrow"><input id="l-in" maxlength="${SP_MAX_GUESS}" autocomplete="off" autocapitalize="off" placeholder="Type an answer"/><button class="btn gold small">Send</button></form>
      <div class="chips">${(y.found ?? []).map((f) => `<span class="chip ok">${esc(f)}</span>`).join('')}${(y.missed ?? []).map((f) => `<span class="chip no">${esc(f)}</span>`).join('')}</div>
      <button class="btn ghost small" id="l-done">I’m done</button></div>`;
    const inp = $<HTMLInputElement>('l-in')!;
    inp.focus();
    $('l-form')!.onsubmit = (e) => { e.preventDefault(); if (inp.value.trim()) answer({ guess: inp.value.trim() }); inp.value = ''; };
    $('l-done')!.onclick = () => net.send(SpMsg.Ready);
    if (y.lastRight === true) buzz(20); else if (y.lastRight === false) buzz([40, 30, 40]);
    return;
  }
  if (q.type === 'think') {
    if (y.solved) return msgView('🧠', 'You read his mind!', `Solved on clue ${y.solved}.`);
    view.innerHTML = `<div class="qph">${head}<div class="clist">${(q.clues ?? []).map((c, i) => `<div class="clue"><b>${i + 1}</b>${esc(c)}</div>`).join('')}</div>
      <form id="k-form" class="addrow"><input id="k-in" maxlength="${SP_MAX_GUESS}" autocomplete="off" autocapitalize="off" placeholder="What is he thinking of?"/><button class="btn gold small">Guess</button></form>
      <div class="chips">${(y.wrong ?? []).map((f) => `<span class="chip no">${esc(f)}</span>`).join('')}</div></div>`;
    const inp = $<HTMLInputElement>('k-in')!;
    $('k-form')!.onsubmit = (e) => { e.preventDefault(); if (inp.value.trim()) answer({ guess: inp.value.trim() }); inp.value = ''; };
  }
}

// ------------------------------------------------------------------ the wheel

/** The phone's wheel animation (spins in sync with the screen). */
let anim: { rot: SVGGElement; spin: SpSpin } | null = null;
function loop(): void {
  requestAnimationFrame(loop);
  if (anim?.rot.isConnected) anim.rot.setAttribute('transform', `rotate(${spinAngle(anim.spin, net.serverNow()).toFixed(2)})`);
}
requestAnimationFrame(loop);
function follow(sel: string, spin: SpSpin | undefined, still: number): void {
  const rot = view.querySelector<SVGGElement>(`${sel} .rot`);
  if (!rot) return;
  if (spin) anim = { rot, spin };
  else rot.setAttribute('transform', `rotate(${still})`);
}

function placeView(s: SpState, m: SpPlayer): void {
  if (m.done) return msgView('🎡', 'Slices placed', 'Waiting for the others.');
  const placedPower = s.wheel.some((w) => w.kind === 'power' && w.owner === m.id);
  view.innerHTML = `<div class="placeph">
    <div class="handrow">${slicesHtml(m.hand, AV_COLORS[m.avatar]!)}<b>${m.hand} left</b>${m.power ? `<button class="btn small ${powerMode ? 'gold' : 'ghost'}" id="p-pow">⚡ ${placedPower ? 'Move' : 'Place'} Power</button>` : ''}</div>
    <p class="lead small">${powerMode ? 'Tap an empty purple wedge for your ⚡ Power Slice.' : takeBack ? 'Tap one of your slices to take it back.' : 'Tap a purple or gold (×2) wedge to drop a slice. Tap again to stack.'}</p>
    <div class="wheelph" id="pw">${wheelSvg(s.wheel, s.players, { pick: true, mine: m.id, face: false })}</div>
    <div class="row2"><button class="btn small ${takeBack ? 'gold' : 'ghost'}" id="p-back">Take back</button><button class="btn" id="p-done">${m.hand ? 'Done (place the rest at random)' : 'Done'}</button></div>
  </div>`;
  follow('#pw', undefined, s.angle);
  view.querySelectorAll<SVGGElement>('#pw .wedge').forEach((g) => g.addEventListener('click', () => {
    const w = Number(g.dataset.w);
    if (powerMode) { net.send(SpMsg.Place, { power: w }); powerMode = false; buzz(20); return; }
    net.send(SpMsg.Place, { wedge: w, delta: takeBack ? -1 : 1 });
    buzz(12);
  }));
  const pp = $('p-pow');
  if (pp) pp.onclick = () => { powerMode = !powerMode; takeBack = false; viewKey = ''; draw(); };
  $('p-back')!.onclick = () => { takeBack = !takeBack; powerMode = false; viewKey = ''; draw(); };
  $('p-done')!.onclick = () => net.send(SpMsg.Ready);
}

/** A swipe pad: flick fast for a big spin. */
function swipePad(label: string, onSpin: (power: number) => void): string {
  setTimeout(() => {
    const pad = $('swipe');
    if (!pad) return;
    let pts: Array<{ x: number; y: number; t: number }> = [];
    pad.onpointerdown = (e) => { pad.setPointerCapture(e.pointerId); pts = [{ x: e.clientX, y: e.clientY, t: performance.now() }]; pad.classList.add('down'); };
    pad.onpointermove = (e) => { if (pts.length) { pts.push({ x: e.clientX, y: e.clientY, t: performance.now() }); if (pts.length > 12) pts.shift(); } };
    pad.onpointerup = (e) => {
      pad.classList.remove('down');
      pts.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      const a = pts[0]!, b = pts[pts.length - 1]!;
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      pts = [];
      if (d < 30) return;
      const v = d / Math.max(16, b.t - a.t); // px per ms
      onSpin(Math.max(0.15, Math.min(1, v / 2.2)));
      buzz([20, 30, 60]);
    };
  });
  return `<div class="swipe" id="swipe"><div class="arrows">➜</div><b>${esc(label)}</b><span>Flick fast for a big spin</span></div>`;
}

function spinView(s: SpState, m: SpPlayer): void {
  const sp = pl(s, s.spinner);
  const mine = s.spinner === m.id;
  const ev = s.phase === 'payout' ? s.event : undefined;
  const g = ev?.gains[m.id];
  view.innerHTML = `<div class="spinph">
    <div class="potrow">Pot <b>${money(s.pot)}</b><span>Spin ${Math.min(s.meter.done + 1, s.meter.total)} of ${s.meter.total}</span></div>
    <div class="wheelph small" id="pw">${wheelSvg(s.wheel, s.players, { mine: m.id, face: false })}</div>
    ${s.phase === 'spinWait' && mine ? swipePad('Swipe to spin!', (p) => net.send(SpMsg.Spin, { power: p })) : ''}
    ${s.phase === 'spinWait' && !mine ? `<p class="lead">${esc(sp?.name ?? '')} is spinning…</p>` : ''}
    ${ev ? `<div class="evph ev-${ev.kind}"><b>${esc(ev.text)}</b>${g ? `<span class="${g < 0 ? 'neg' : 'pos'}">${g > 0 ? '+' : ''}${money(g)}</span>` : ''}</div>` : ''}
  </div>`;
  follow('#pw', s.phase === 'spinning' ? s.spin : undefined, s.angle);
  if (g && g > 0) buzz([30, 40, 30, 40, 80]);
}

function pollView(s: SpState, m: SpPlayer): void {
  const P = s.poll!;
  if (s.spinner === m.id) return msgView('📣', 'The crowd decides', 'Everyone else is voting on what happens next.');
  if (P.result !== undefined) return msgView('📣', 'The crowd has spoken', s.event?.text ?? '');
  const mine = P.votes[m.id];
  view.innerHTML = `<div class="pollph"><p class="kicker">Crowd Wedge</p><h3>${esc(P.question)}</h3>${P.options.map((o, i) => `<button class="btn ${mine === i ? 'gold' : ''}" data-i="${i}">${esc(o)}</button>`).join('')}</div>`;
  view.querySelectorAll<HTMLElement>('.pollph .btn').forEach((b) => (b.onclick = () => net.send(SpMsg.Vote, { option: Number(b.dataset.i) })));
}

function powerView(s: SpState, m: SpPlayer): void {
  const P = s.power!;
  const own = P.owner === m.id;
  const owner = pl(s, P.owner);
  if (s.phase === 'powerPick') {
    if (!own) return msgView('⚡', `${owner?.name ?? ''} is choosing a power`, 'Watch out.');
    view.innerHTML = `<div class="powph"><p class="kicker">⚡ Your Power Slice</p><h3>Pick a power</h3>${(P.offers ?? []).map((k) => `<button class="offerb" data-k="${k}"><b>${esc(POWER_NAMES[k])}</b><span>${esc(POWER_HOW[k])}</span></button>`).join('')}</div>`;
    view.querySelectorAll<HTMLElement>('.offerb').forEach((b) => (b.onclick = () => net.send(SpMsg.Power, { pick: b.dataset.k })));
    return;
  }
  if (s.phase === 'powerResult') return msgView('⚡', POWER_NAMES[P.kind!], P.result ?? '', s.event?.gains[m.id] ? `<div class="evph"><span class="${(s.event.gains[m.id] ?? 0) < 0 ? 'neg' : 'pos'}">${(s.event.gains[m.id] ?? 0) > 0 ? '+' : ''}${money(s.event.gains[m.id] ?? 0)}</span></div>` : '');
  const kind = P.kind!;
  const v = P.votes ?? {};
  const head = `<p class="kicker">⚡ ${esc(owner?.name ?? '')}’s power</p><h3>${esc(POWER_NAMES[kind])}</h3>`;
  const wheelPick = (hint: string, send: (w: number) => void) => {
    view.innerHTML = `<div class="powph">${head}<p class="lead small">${esc(hint)}</p><div class="wheelph" id="pw">${wheelSvg(s.wheel, s.players, { pick: true, mine: m.id, face: false })}</div></div>`;
    follow('#pw', undefined, s.angle);
    view.querySelectorAll<SVGGElement>('#pw .wedge').forEach((g) => g.addEventListener('click', () => { send(Number(g.dataset.w)); buzz(20); }));
  };
  if (kind === 'rainbow') {
    const rb = P.rainbow!;
    const mineHits = rb.hits.filter((h) => h.who === m.id).length;
    if (!own) return msgView('🌈', 'Rainbow Wheel', `${owner?.name ?? ''} is spinning. You’ve been landed on ${mineHits} time${mineHits === 1 ? '' : 's'}.`);
    view.innerHTML = `<div class="powph">${head}<div class="wheelph small" id="pw">${slotWheelSvg(rb.slots.map((id) => pl(s, id)?.name.toUpperCase().slice(0, 8) ?? ''), rb.slots.map((id) => AV_COLORS[pl(s, id)?.avatar ?? 0]!), ['#1a0f2e'])}</div>
      ${swipePad('Spin! Spin! Spin!', (p) => net.send(SpMsg.Spin, { power: p }))}<p class="lead small">${rb.hits.length} spins · ${mineHits} on you</p></div>`;
    follow('#pw', rb.spin, 0);
    return;
  }
  if (own) {
    if (v[m.id] !== undefined && kind !== 'kingmaker') return msgView('⚡', 'Done', 'Waiting for the others.');
    if (kind === 'kingmaker') return msgView('👑', 'Kingmaker', 'Everyone else is picking one player. If they all agree, that player gets the bonus. If not, it’s yours.');
    if (kind === 'hide') return wheelPick('Tap a wedge to hide on.', (w) => net.send(SpMsg.Power, { wedge: w }));
    if (kind === 'steal') return wheelPick('Tap a wedge with other players’ slices. Each of them pays you 1,500.', (w) => net.send(SpMsg.Power, { wedge: w }));
    if (kind === 'duplicate') return wheelPick('Tap a wedge with slices to copy them onto both neighbours.', (w) => net.send(SpMsg.Power, { wedge: w }));
    if (kind === 'swap') {
      view.innerHTML = `<div class="powph">${head}<p class="lead small">Pick two players to swap scores.</p>${s.players.map((p) => `<button class="pbtn ${swapSel.includes(p.id) ? 'on' : ''}" data-id="${p.id}" style="--c:${AV_COLORS[p.avatar]}">${avatarHtml(p, 'mini')}<b>${esc(p.name)}</b><span>${money(p.score)}</span></button>`).join('')}
        <button class="btn gold" id="sw-go" ${swapSel.length === 2 ? '' : 'disabled'}>Swap them</button></div>`;
      view.querySelectorAll<HTMLElement>('.pbtn').forEach((b) => (b.onclick = () => {
        const id = b.dataset.id!;
        swapSel = swapSel.includes(id) ? swapSel.filter((x) => x !== id) : [...swapSel, id].slice(-2);
        viewKey = '';
        draw();
      }));
      $('sw-go')!.onclick = () => net.send(SpMsg.Power, { a: swapSel[0], b: swapSel[1] });
      return;
    }
  }
  if (kind === 'kingmaker') {
    if (v[m.id] !== undefined) return msgView('👑', 'Vote in', 'If everyone agrees, that player gets the bonus.');
    view.innerHTML = `<div class="powph">${head}<p class="lead small">Pick one player for the bonus. Everyone must agree, or ${esc(owner?.name ?? '')} keeps it.</p>${s.players.filter((p) => p.id !== m.id).map((p) => `<button class="pbtn" data-id="${p.id}" style="--c:${AV_COLORS[p.avatar]}">${avatarHtml(p, 'mini')}<b>${esc(p.name)}</b><span>${money(p.score)}</span></button>`).join('')}</div>`;
    view.querySelectorAll<HTMLElement>('.pbtn').forEach((b) => (b.onclick = () => net.send(SpMsg.Vote, { player: b.dataset.id })));
    return;
  }
  if (kind === 'hide') {
    if (v[m.id] !== undefined) return msgView('🔎', 'Guess in', 'Fingers crossed.');
    return wheelPick(`Where is ${owner?.name ?? ''} hiding? Tap a wedge.`, (w) => net.send(SpMsg.Vote, { wedge: w }));
  }
  msgView('⚡', POWER_NAMES[kind], `${owner?.name ?? ''} is using a power. ${POWER_HOW[kind]}`);
}

function winnerView(s: SpState, m: SpPlayer): void {
  const W = s.winner!;
  const p = pl(s, W.player)!;
  const mine = W.player === m.id;
  const slots = W.slots.map((x) => (x === 'win' ? p.name.toUpperCase().slice(0, 8) : '☠'));
  if (s.phase === 'winnerResult') return msgView(W.won ? '🏆' : '☠️', W.won ? `${p.name} wins!` : 'Skull!', W.won ? 'The Gyro will now answer their question.' : 'The game goes on.');
  view.innerHTML = `<div class="spinph"><p class="kicker">The Winner Wheel</p><h3>${mine ? 'This is it!' : `${esc(p.name)} is spinning for the win`}</h3>
    <div class="wheelph small" id="pw">${slotWheelSvg(slots, W.slots.map((x) => (x === 'win' ? AV_COLORS[p.avatar]! : '#14091f')), W.slots.map((x) => (x === 'win' ? '#1a0f2e' : '#f4e9ff')))}</div>
    ${s.phase === 'winnerWait' && mine ? swipePad('Swipe for the win!', (pw) => net.send(SpMsg.Spin, { power: pw })) : ''}</div>`;
  follow('#pw', W.spin, 0);
}

function oracleView(s: SpState, m: SpPlayer): void {
  const O = s.oracle!;
  const mine = O.player === m.id;
  if (O.answer) return msgView('🔮', O.answer, `“${O.question}”`);
  view.innerHTML = `<div class="spinph"><p class="kicker">The Answer Wheel</p><h3>“${esc(O.question)}”</h3>
    <div class="wheelph small" id="pw">${slotWheelSvg(O.slots.map((x) => x.slice(0, 12)), ['#e0399a', '#ffd23f', '#2ec4b6', '#ff8a3d', '#7c5cff', '#5fd68a', '#ff7ec6', '#4fc3f7'], ['#1a0f2e'])}</div>
    ${mine && !O.spin ? swipePad('Spin for your answer!', (pw) => net.send(SpMsg.Spin, { power: pw })) : ''}</div>`;
  follow('#pw', O.spin, 0);
}

function podiumView(s: SpState, m: SpPlayer): void {
  const ranked = [...s.players].sort((a, b) => b.score - a.score);
  const rank = ranked.findIndex((p) => p.id === m.id) + 1;
  const won = s.champion === m.id;
  const mine = s.questions?.find((q) => q.player === m.id);
  view.innerHTML = `<div class="msg"><div class="icon">${won ? '🏆' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : '🎡'}</div>
    <h2>${won ? 'Champion!' : `#${rank}`}</h2><p class="lead">${money(m.score)} points</p>
    ${mine ? `<p class="lead small">You asked “${esc(mine.q)}”. The Gyro says: <b>${esc(mine.reply)}</b></p>` : s.oracle ? `<p class="lead small">“${esc(s.oracle.question)}” — <b>${esc(s.oracle.answer ?? '')}</b></p>` : ''}
    ${m.vip ? '<button class="btn gold" id="again">Play again</button>' : ''}</div>`;
  const a = $('again');
  if (a) a.onclick = () => net.send(SpMsg.Again);
}

draw();
if (code && saved()?.code === code && saved()?.name) void reconnect();
