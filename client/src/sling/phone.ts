import './sling.css';
import { SgNet, errText } from './net';
import { astroSvg, avatarHtml, esc, livesHtml, logoHtml, money } from './art';
import { COLORS, COLOR_NAMES, GAUNTLETS, LIVES, POWERS, SERIES, type GauntletId } from './game';
import { SG_MAX_BOTS, SG_MAX_PLAYERS, SgMsg, type SgPlayer, type SgState } from './protocol';

/**
 * The phone is the slingshot: your astronaut hangs in a ring on two elastic strings. Drag it back,
 * let go, and you fling the other way. Between levels it shows the show's cards and the host's
 * controls.
 */
const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
const buzz = (ms: number | number[]) => navigator.vibrate?.(ms);
const BANK_KEY = 'sg:bank';

interface Saved { code: string; name: string; color: number }
const saved = (): Saved | null => {
  try { return JSON.parse(sessionStorage.getItem('sg:seat') ?? 'null') as Saved | null; } catch { return null; }
};

let net = new SgNet();
let name = localStorage.getItem('sg:name') ?? localStorage.getItem('tc:name') ?? localStorage.getItem('party:name') ?? '';
let color = Number(localStorage.getItem('sg:color') ?? Math.floor(Math.random() * 6));
let code = (params.get('code') ?? saved()?.code ?? '').toUpperCase().slice(0, 4);
let viewKey = '';
let error = '';
let reconnecting = 0;
let lastPhase = '';
let lastHp = 100;

app.innerHTML = `<div class="ph"><div class="ph-top" id="top"></div><div class="ph-main" id="view"></div></div>`;
const top = document.getElementById('top')!;
const view = document.getElementById('view')!;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

const me = (s: SgState): SgPlayer | undefined => s.players.find((p) => !p.bot && p.name.toLowerCase() === name.toLowerCase());

function wire(n: SgNet): void {
  n.onState = () => draw();
  n.onError = (m) => { error = m; viewKey = ''; draw(); };
  n.onClosed = (c, reason) => {
    // 4000 = we left / were removed, 4002 = refused with an error. Anything else (drops, 4003 "SDK
    // reconnection failed") is worth another try with our saved seat.
    if (c === 4000 || c === 4002) { error = reason ?? 'Disconnected.'; sessionStorage.removeItem('sg:seat'); viewKey = ''; return draw(); }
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
      net = new SgNet();
      wire(net);
      await net.join(s.code, { role: 'player', name: s.name, color: s.color });
      break;
    } catch (e) {
      const m = errText(e);
      if (/No game with that code|already started|full/.test(m)) { error = m; sessionStorage.removeItem('sg:seat'); break; }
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
  localStorage.setItem('sg:name', name);
  localStorage.setItem('party:name', name);
  localStorage.setItem('sg:color', String(color));
  view.innerHTML = `<h2 class="mt">Beaming up…</h2>`;
  try {
    if (create) await net.create({ role: 'player', name, color });
    else await net.join(code, { role: 'player', name, color });
    code = net.state?.code ?? code;
    sessionStorage.setItem('sg:seat', JSON.stringify({ code: net.room!.roomId, name, color }));
    net.send(SgMsg.Bank, { total: Number(localStorage.getItem(BANK_KEY) ?? 0) || 0 });
  } catch (e) {
    error = errText(e);
  }
  viewKey = '';
  draw();
}

// ------------------------------------------------------------------ draw

function drawTop(s: SgState | null): void {
  const m = s ? me(s) : undefined;
  const inGame = s && !['lobby', 'select'].includes(s.phase);
  const k = m ? JSON.stringify([m.name, m.color, m.score, m.hp, m.ko, s!.lives, inGame]) : s ? 'logo' : '';
  if (top.dataset.k === k) return;
  top.dataset.k = k;
  top.innerHTML = m ? `${avatarHtml(m.color, '', m.ko)}<div class="who"><b>${esc(m.name)}</b>${inGame ? `<div class="hp"><i style="width:${m.hp}%"></i></div>` : ''}</div><span class="spacer"></span>${inGame ? `<span class="lives">${livesHtml(s!.lives, LIVES)}</span>` : ''}<span class="cash">${money(m.score)}</span>` : s ? logoHtml('small') : '';
  if (m) top.style.setProperty('--pc', COLORS[m.color]!);
  top.style.display = top.innerHTML ? '' : 'none';
}

function draw(): void {
  const s = net.state;
  drawTop(net.room ? s : null);
  if (!net.room || !s) {
    const key = `join|${reconnecting}|${error}|${color}`;
    if (key === viewKey) return;
    viewKey = key;
    return reconnecting ? void (view.innerHTML = `<h2 class="mt">Reconnecting…</h2><p class="lead">Hang on, finding your seat.</p>`) : joinView();
  }
  const m = me(s);
  if (!m) return void (view.innerHTML = `<h2 class="mt">Watching</h2>`);
  document.body.style.setProperty('--pc', COLORS[m.color]!);
  if (s.phase !== lastPhase) { if (lastPhase) buzz(25); lastPhase = s.phase; }
  if (m.hp < lastHp && s.phase === 'play') buzz(m.ko ? [120, 60, 220] : 60);
  lastHp = m.hp;
  if (s.results && !s.hasScreen && m.vip && s.bank > (Number(localStorage.getItem(BANK_KEY)) || 0)) localStorage.setItem(BANK_KEY, String(s.bank));
  const key = [s.phase, s.gi, s.level, error, m.vip,
    s.phase === 'lobby' ? JSON.stringify([s.players.map((p) => [p.id, p.name, p.color]), s.config, s.hasScreen]) : '',
    s.phase === 'select' ? JSON.stringify([s.unlocks, s.bank]) : ''].join('|');
  if (s.phase === 'play') {
    if (viewKey !== key) { viewKey = key; padView(s, m); }
    padState(s, m);
    return;
  }
  if (key !== viewKey) { viewKey = key; full(s, m); }
}

function msgView(icon: string, title: string, lead = '', extra = ''): void {
  view.innerHTML = `<div class="msg"><div class="icon">${icon}</div>${title ? `<h2>${title}</h2>` : ''}${lead ? `<p class="lead">${lead}</p>` : ''}${extra}</div>`;
}
const skipBtn = (m: SgPlayer) => (m.vip ? `<button class="btn ghost small" id="p-skip">Skip ▸</button>` : '');
view.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest('button');
  if (t?.id === 'p-skip') net.send(SgMsg.Skip);
});

function full(s: SgState, m: SgPlayer): void {
  const G = s.series ? GAUNTLETS[s.series[s.gi]!] : null;
  switch (s.phase) {
    case 'lobby': return lobbyView(s, m);
    case 'select': return selectView(s, m);
    case 'gauntlet': return msgView('🛸', esc(G!.name), s.series!.length > 1 ? `Gauntlet ${s.gi + 1} of ${s.series!.length}. ${s.lives} lives left.` : 'Four levels to learn the ropes.', skipBtn(m));
    case 'intro': return msgView(astroSvg(m.color), `Level ${s.level + 1}`, s.tip ? esc(s.tip) : 'Get ready to fling!', skipBtn(m));
    case 'clear': return msgView('🏆', 'Level clear!', s.levelEnd?.floating.includes(m.id) ? 'You were still floating. That cost the team a life.' : `+${money(s.levelEnd?.bonus ?? 0)} bonus`, skipBtn(m));
    case 'fail': return msgView('💫', 'Everyone’s floating!', `That’s a life gone. ${s.lives} left.`, skipBtn(m));
    case 'gauntletEnd': return msgView('🎉', 'Gauntlet survived!', 'On to the next one.', skipBtn(m));
    case 'over': return msgView('☠️', 'Game over', 'The dome wins this time.', skipBtn(m));
    case 'results': {
      const r = s.results!;
      const mine = r.awards.filter((a) => a.id === m.id).map((a) => `<div class="award"><b>${esc(a.title)}</b><span>${esc(a.why)}</span></div>`).join('');
      const st = m.stats;
      msgView(astroSvg(m.color), r.won ? (s.series?.length === 1 ? 'Tutorial complete!' : 'Series survived!') : 'The dome wins', `You earned <b>${money(m.score)}</b> for the team.`,
        `<div class="mystats"><span><b>${st.kills}</b>kills</span><span><b>${st.revives}</b>revives</span><span><b>${st.kos}</b>KOs</span><span><b>${st.flings}</b>flings</span></div>${mine}
        ${r.prizes.map((p) => `<div class="prize">🏆 ${esc(p)}</div>`).join('')}
        ${m.vip ? '<button class="btn hot" id="p-again">Play again</button>' : ''}`);
      $('p-again')?.addEventListener('click', () => net.send(SgMsg.Again));
      return;
    }
  }
}

// ------------------------------------------------------------------ join, lobby, select

function joinView(): void {
  view.innerHTML = `<div class="join">
    ${logoHtml('mid')}
    <label>Room code<input id="j-code" maxlength="4" autocomplete="off" autocapitalize="characters" value="${esc(code)}" placeholder="ABCD"/></label>
    <label>Your name<input id="j-name" maxlength="14" autocomplete="off" value="${esc(name)}" placeholder="Name"/></label>
    <div class="lbl">Suit colour</div>
    <div class="avs">${COLORS.map((c, i) => `<button class="avb ${i === color ? 'on' : ''}" data-i="${i}" title="${COLOR_NAMES[i]}" style="--pc:${c}">${astroSvg(i)}</button>`).join('')}</div>
    ${error ? `<div class="err">${esc(error)}</div>` : ''}
    <button class="btn hot" id="j-go">Beam me up</button>
    <button class="btn ghost small" id="j-new">Start a game without a screen</button>
  </div>`;
  const c = $<HTMLInputElement>('j-code')!, n = $<HTMLInputElement>('j-name')!;
  if (code.length === 4 && !name) n.focus();
  c.oninput = () => { code = c.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); c.value = code; };
  n.oninput = () => { name = n.value; };
  view.querySelectorAll<HTMLElement>('.avb').forEach((b) => (b.onclick = () => {
    color = Number(b.dataset.i);
    view.querySelectorAll('.avb').forEach((x) => x.classList.toggle('on', x === b));
  }));
  $('j-go')!.onclick = () => void connect(false);
  $('j-new')!.onclick = () => void connect(true);
}

function lobbyView(s: SgState, m: SgPlayer): void {
  const humans = s.players.filter((p) => !p.bot).length;
  view.innerHTML = `<div class="lobbyph">
    <div class="bigw">${astroSvg(m.color)}</div>
    <h2>You’re in, ${esc(m.name)}!</h2>
    <p class="lead">${s.hasScreen ? 'Look at the big screen.' : `Room code <b class="code">${esc(s.code)}</b>. Friends can join from their phones.`}</p>
    <div class="plist">${s.players.map((p) => `<span class="pp" style="--pc:${COLORS[p.color]}">${avatarHtml(p.color, 'mini')}${esc(p.name)}</span>`).join('')}</div>
    ${m.vip ? `<div class="vipbox">
      <div class="grp"><span>Bots</span><button id="b-less">−</button><b>${s.config.bots}</b><button id="b-more">+</button></div>
      <div class="grp"><span>Prizes</span><button id="b-prog" class="${s.config.all ? '' : 'on'}">Earn them</button><button id="b-all" class="${s.config.all ? 'on' : ''}">All unlocked</button></div>
      <button class="btn hot" id="b-start">Enter the dome</button>
    </div>` : `<p class="lead small">Waiting for ${esc(s.players.find((p) => p.vip)?.name ?? 'the host')} to start.</p>`}
  </div>`;
  if (!m.vip) return;
  const cfg = (c: Partial<SgState['config']>) => net.send(SgMsg.Config, c);
  $('b-less')!.onclick = () => cfg({ bots: s.config.bots - 1 });
  $('b-more')!.onclick = () => cfg({ bots: Math.min(SG_MAX_BOTS, SG_MAX_PLAYERS - humans, s.config.bots + 1) });
  $('b-prog')!.onclick = () => cfg({ all: false });
  $('b-all')!.onclick = () => cfg({ all: true });
  $('b-start')!.onclick = () => net.send(SgMsg.Start);
}

function selectView(s: SgState, m: SgPlayer): void {
  if (!m.vip) return msgView('🛸', 'Choosing a gauntlet', `${esc(s.players.find((p) => p.vip)?.name ?? 'The host')} is picking.`);
  const ids: GauntletId[] = ['tutorial', 'easy', 'medium', 'hard', 'insane', 'madness'];
  view.innerHTML = `<div class="selph"><h3>Choose a gauntlet</h3>
    ${ids.map((id) => {
      const open = s.unlocks.gauntlets.includes(id);
      return `<button class="gbtn ${id}" data-g="${id}" ${open ? '' : 'disabled'}><b>${esc(GAUNTLETS[id].name)}</b><small>${open ? (id === 'tutorial' ? 'Learn the ropes' : SERIES[id].map((x) => GAUNTLETS[x].name).join(' → ')) : '🔒 locked'}</small></button>`;
    }).join('')}
    <p class="lead small">Bank: ${money(s.bank)}</p></div>`;
  view.querySelectorAll<HTMLButtonElement>('.gbtn').forEach((b) => (b.onclick = () => net.send(SgMsg.Pick, { g: b.dataset.g })));
}

// ------------------------------------------------------------------ the slingshot

let drag: { id: number; x0: number; y0: number; dx: number; dy: number } | null = null;
let lastAimAt = 0;
const MIN_PULL = 0.12;

function padView(_s: SgState, m: SgPlayer): void {
  view.innerHTML = `<div class="padwrap">
    <div class="pstatus" id="pstatus"></div>
    <div class="pad" id="pad" style="--pc:${COLORS[m.color]}">
      <svg class="strings" id="strings" viewBox="-100 -100 200 200"><path id="s1"/><path id="s2"/><circle id="ring" r="92"/><line id="arrow"/></svg>
      <div class="fig" id="fig">${astroSvg(m.color)}</div>
    </div>
    <div class="ppower" id="ppower"></div>
  </div>`;
  const pad = $('pad')!;
  const R = () => pad.getBoundingClientRect().width * 0.46;
  const rel = (e: PointerEvent) => {
    const r = pad.getBoundingClientRect();
    return { x: e.clientX - (r.left + r.width / 2), y: e.clientY - (r.top + r.height / 2) };
  };
  pad.onpointerdown = (e) => {
    if (drag) return;
    pad.setPointerCapture(e.pointerId);
    const p = rel(e);
    drag = { id: e.pointerId, x0: p.x, y0: p.y, dx: 0, dy: 0 };
    paint();
  };
  pad.onpointermove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const p = rel(e);
    let dx = p.x - drag.x0, dy = p.y - drag.y0;
    const r = R(), d = Math.hypot(dx, dy);
    if (d > r) { dx *= r / d; dy *= r / d; }
    drag.dx = dx; drag.dy = dy;
    paint();
    const now = performance.now();
    if (now - lastAimAt > 66) {
      lastAimAt = now;
      const a = aim();
      net.send(SgMsg.Aim, a && a.p >= MIN_PULL ? a : null);
    }
  };
  const release = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const a = aim();
    drag = null;
    paint();
    const st = net.state, mm = st && me(st);
    if (a && a.p >= MIN_PULL && mm?.ready && !mm.ko) { net.send(SgMsg.Fling, a); buzz(30); pad.classList.add('shot'); setTimeout(() => pad.classList.remove('shot'), 250); }
    else net.send(SgMsg.Aim, null);
  };
  pad.onpointerup = release;
  pad.onpointercancel = release;
  paint();
}

/** Drag back → fling the other way. Screen y points down, the world's y points up. */
function aim(): { a: number; p: number } | null {
  if (!drag) return null;
  const pad = $('pad');
  if (!pad) return null;
  const r = pad.getBoundingClientRect().width * 0.46;
  const d = Math.hypot(drag.dx, drag.dy);
  if (d < 2) return null;
  return { a: Math.atan2(drag.dy, -drag.dx), p: Math.min(1, d / r) };
}

function paint(): void {
  const fig = $('fig'), s1 = $('s1'), s2 = $('s2'), arrow = $('arrow');
  const pad = $('pad');
  if (!fig || !s1 || !s2 || !arrow || !pad) return;
  const w = pad.getBoundingClientRect().width || 1;
  const k = 200 / w;
  const dx = (drag?.dx ?? 0) * k, dy = (drag?.dy ?? 0) * k;
  fig.style.transform = `translate(calc(-50% + ${drag?.dx ?? 0}px), calc(-50% + ${drag?.dy ?? 0}px)) rotate(${dx * 0.3}deg)`;
  // Two strings from the ring's sides to the astronaut.
  s1.setAttribute('d', `M-92 0 Q${(-92 + dx) / 2} ${dy / 2 + 6} ${dx - 14} ${dy}`);
  s2.setAttribute('d', `M92 0 Q${(92 + dx) / 2} ${dy / 2 + 6} ${dx + 14} ${dy}`);
  const a = aim();
  if (a && a.p >= MIN_PULL) {
    arrow.setAttribute('x1', '0'); arrow.setAttribute('y1', '0');
    arrow.setAttribute('x2', String(-dx * 0.9)); arrow.setAttribute('y2', String(-dy * 0.9));
    arrow.style.opacity = '1';
  } else arrow.style.opacity = '0';
  const pw = $('ppower');
  if (pw) pw.innerHTML = a && a.p >= MIN_PULL ? `<i style="width:${Math.round(a.p * 100)}%"></i><span>${Math.round(a.p * 100)}%</span>` : '';
}

function padState(s: SgState, m: SgPlayer): void {
  const st = $('pstatus');
  const pad = $('pad');
  if (!st || !pad) return;
  const pw = s.power;
  const k = JSON.stringify([m.ko, m.ready, m.stunned, pw?.kind, s.tip]);
  if (st.dataset.k === k) return;
  st.dataset.k = k;
  pad.classList.toggle('ko', m.ko);
  pad.classList.toggle('wait', !m.ready && !m.ko);
  st.innerHTML = m.ko ? `<b class="bad">You’re floating!</b><span>Wait for a teammate to bump into you.</span>`
    : m.stunned ? `<b class="bad">Stunned!</b><span>Shake it off…</span>`
    : m.ready ? `<b class="good">Ready! Drag back and let go.</b>${pw ? `<span>Team power: ${POWERS[pw.kind].icon} ${esc(POWERS[pw.kind].name)}</span>` : s.tip ? `<span>${esc(s.tip)}</span>` : ''}`
    : `<b>In the air</b><span>Touch anything (wall, platform, alien, friend) to fling again.</span>`;
}

draw();
