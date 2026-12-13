import './dead.css';
import { DwNet, errText } from './net';
import { BULB_COLORS, BULB_NAMES, avatarHtml, cardHtml, cupSvg, esc, ghostSvg, logoHtml, money, plushSvg } from './art';
import { AV_NAMES, DW_MAX_BOTS, DW_MAX_PLAYERS, DwMsg, FLOOR_INFO, TRACK, type DwPlayer, type DwState, type FloorInput } from './protocol';

/**
 * The phone: answer buttons, the Back Room controls (STOP, sums, bulbs, votes, cups, higher/lower),
 * the ghost's haunting board and the final pick-all-that-fit. Views are built once per stage and
 * patched in place.
 */
const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
const buzz = (ms: number | number[]) => navigator.vibrate?.(ms);

interface Saved { code: string; name: string; avatar: number }
const saved = (): Saved | null => {
  try { return JSON.parse(sessionStorage.getItem('dw:seat') ?? 'null') as Saved | null; } catch { return null; }
};

let net = new DwNet();
let name = localStorage.getItem('dw:name') ?? localStorage.getItem('rb:name') ?? localStorage.getItem('party:name') ?? '';
let avatar = Number(localStorage.getItem('dw:avatar') ?? Math.floor(Math.random() * 8));
let code = (params.get('code') ?? saved()?.code ?? '').toUpperCase().slice(0, 4);
let viewKey = '';
let lastStage = '';
let error = '';
let leaving = false;
let reconnecting = 0;
let finalSel = new Set<number>();
let mathsAt = -1;
let lightsTapped = 0;

document.querySelector('.backdrop')!.innerHTML = `<div class="tent"></div><div class="vignette"></div><div class="grain"></div><div class="scan"></div>`;
app.innerHTML = `<div class="ph"><div class="ph-top" id="top"></div><div class="ph-main" id="view"></div></div>`;
const top = document.getElementById('top')!;
const view = document.getElementById('view')!;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

const me = (s: DwState): DwPlayer | undefined => s.players.find((p) => !p.bot && p.name.toLowerCase() === name.toLowerCase());
const pl = (s: DwState, id: string | undefined) => s.players.find((p) => p.id === id);

function wire(n: DwNet): void {
  n.onState = () => draw();
  n.onError = (m) => { error = m; viewKey = ''; draw(); };
  n.onClosed = (c, reason) => {
    if (leaving) return;
    if (c >= 4000 && c <= 4003) { error = reason ?? 'Disconnected.'; sessionStorage.removeItem('dw:seat'); viewKey = ''; return draw(); }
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
      net = new DwNet();
      wire(net);
      await net.join(s.code, { role: 'player', name: s.name, avatar: s.avatar });
      break;
    } catch (e) {
      const m = errText(e);
      if (/No game with that code|already started|full/.test(m)) { error = m; sessionStorage.removeItem('dw:seat'); break; }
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
  localStorage.setItem('dw:name', name);
  localStorage.setItem('party:name', name);
  localStorage.setItem('dw:avatar', String(avatar));
  view.innerHTML = `<h2 class="mt">Joining…</h2>`;
  try {
    if (create) await net.create({ role: 'player', name, avatar });
    else await net.join(code, { role: 'player', name, avatar });
    code = net.state?.code ?? code;
    sessionStorage.setItem('dw:seat', JSON.stringify({ code: net.room!.roomId, name, avatar }));
  } catch (e) {
    error = errText(e);
  }
  viewKey = '';
  draw();
}

// ------------------------------------------------------------------ draw

function drawTop(s: DwState | null): void {
  const m = s ? me(s) : undefined;
  const k = m ? `${m.name}|${m.cash}|${m.alive}|${m.avatar}|${s?.code}` : 'logo';
  if (top.dataset.k === k) return;
  top.dataset.k = k;
  top.innerHTML = m ? `${avatarHtml(m)}<b>${esc(m.name)}</b><span class="spacer"></span><span class="cash">${money(m.cash)}</span>` : s ? logoHtml('small') : '';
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
  document.body.classList.toggle('is-ghost', !m.alive);
  const stage = `${s.phase}|${s.qNum}|${s.final?.round ?? ''}`;
  if (stage !== lastStage) {
    if (lastStage) buzz(25);
    if (s.phase === 'floorIntro' && s.floor?.victims.includes(m.id)) buzz([100, 60, 100, 60, 200]);
    lastStage = stage;
    viewKey = '';
    finalSel = new Set();
    mathsAt = -1;
    lightsTapped = 0;
  }
  const f = s.floor;
  const key = [stage, error, m.done, m.alive, m.vip,
    s.phase === 'lobby' ? JSON.stringify([s.players.map((p) => [p.id, p.name]), s.config, s.hasScreen]) : '',
    s.phase === 'question' ? m.hauntedBy.length : '',
    ghostBoard(s, m) ? JSON.stringify([m.haunting, s.players.filter((p) => p.alive).map((p) => p.id)]) : '',
    f && s.phase === 'floor' ? floorKey(s, m) : ''].join('|');
  if (key !== viewKey) {
    viewKey = key;
    full(s, m);
  }
}

function floorKey(s: DwState, m: DwPlayer): string {
  const f = s.floor!;
  switch (f.k) {
    case 'maths': return String(f.at[m.id] ?? 0);
    case 'cups': return `${net.serverNow() >= f.switchAt}|${f.poison[m.id]}|${f.picks[m.id]}|${f.switchAt}`;
    case 'cards': return String(f.shown);
    case 'lights': return `${f.failed.includes(m.id)}|${f.inputs[m.id]?.length ?? 0}`;
    default: return '';
  }
}

/** Ghosts get the haunting board when there's nothing else for them to do. */
function ghostBoard(s: DwState, m: DwPlayer): boolean {
  if (m.alive || !s.players.some((p) => p.alive)) return false;
  if (s.phase === 'reveal' || s.phase === 'floorIntro' || s.phase === 'floorResult') return true;
  if (s.phase === 'floor' && s.floor && !(s.floor.k === 'jury' && s.floor.voters.includes(m.id))) return true;
  return false;
}

function msgView(icon: string, title: string, lead = '', extra = ''): void {
  view.innerHTML = `<div class="msg"><div class="icon">${icon}</div><h2>${title}</h2>${lead ? `<p class="lead">${lead}</p>` : ''}${extra}</div>`;
}

function full(s: DwState, m: DwPlayer): void {
  switch (s.phase) {
    case 'lobby': return lobbyView(s, m);
    case 'intro': return msgView(plushSvg(m.avatar), 'Welcome to the show', 'Mister Stitches is explaining the rules. Watch the big screen.', skipBtn(m));
    case 'question': return questionView(s, m);
    case 'reveal': {
      const q = s.q!;
      const right = q.picks?.[m.id] === q.correct;
      const head = right ? `<div class="verdict good">Correct! +${money(m.alive ? 1000 : 500)}</div>` : `<div class="verdict bad">${q.picks?.[m.id] === undefined ? 'Too slow!' : 'Wrong!'}</div><p class="lead">The answer was <b>${esc(q.opts[q.correct!]!)}</b>.${m.alive ? ' See you in the Back Room…' : ''}</p>`;
      if (ghostBoard(s, m)) return hauntView(s, m, head);
      return msgView(right ? '✔︎' : '✘', '', '', head + skipBtn(m));
    }
    case 'floorIntro': {
      const f = s.floor!;
      const info = FLOOR_INFO[f.k];
      if (f.victims.includes(m.id)) return msgView(info.icon, `You’re going to the Back Room`, `<b>${esc(info.name)}</b><br>${esc(info.rules)}`, skipBtn(m));
      if (ghostBoard(s, m)) return hauntView(s, m, `<p class="lead">${esc(info.name)} is next. Meanwhile…</p>`);
      const role = f.k === 'jury' ? 'You’re on the jury. Get ready to vote.' : f.k === 'cups' && f.poisoners.includes(m.id) ? 'You get to poison the cups. Get ready.' : 'Sit back and enjoy the show.';
      return msgView(info.icon, esc(info.name), role, skipBtn(m));
    }
    case 'floor': return floorView(s, m);
    case 'floorResult': {
      const f = s.floor!;
      const extra = skipBtn(m);
      if (f.victims.includes(m.id)) {
        if (f.dead?.includes(m.id)) return msgView(ghostSvg(m.avatar), 'You died!', 'You’re a ghost now. Keep answering for half money, and haunt the living. You can still win if you steal a body in the final escape.', extra);
        return msgView(plushSvg(m.avatar), 'You survived!', 'For now.', extra);
      }
      if (ghostBoard(s, m)) return hauntView(s, m, '');
      return msgView('🎪', 'The Back Room is done', 'Look at the big screen.', extra);
    }
    case 'finalIntro': return msgView('🚪', 'The Escape', 'Pick everything that fits the category. Right picks move you forward, wrong ones cancel them out, a perfect answer earns a bonus step. Ghosts who catch the living steal their bodies. Only the living can escape.', skipBtn(m));
    case 'finalQ': return finalView(s, m);
    case 'finalReveal': {
      const f = s.final!;
      const n = f.moves?.[m.id] ?? 0;
      const sw = f.swaps?.find(([g, l]) => g === m.id || l === m.id);
      const swapMsg = sw ? (sw[0] === m.id ? `<div class="verdict good">You stole ${esc(pl(s, sw[1])?.name ?? '')}’s body!</div>` : `<div class="verdict bad">${esc(pl(s, sw[0])?.name ?? '')} stole your body!</div>`) : '';
      return msgView(n ? '👣' : '🧱', n ? `${n} step${n === 1 ? '' : 's'} forward` : 'No steps', `You’re on space ${Math.min(m.pos, TRACK)} of ${TRACK}.`, swapMsg + skipBtn(m));
    }
    case 'podium': {
      const w = pl(s, s.winner);
      const again = m.vip ? `<button class="btn red" id="p-again">Play again</button>` : '';
      const r = msgView(w ? avatarHtml(w, 'huge') : '🚪', w?.id === m.id ? 'You escaped!' : `${esc(w?.name ?? 'Nobody')} wins`, `You finished with ${money(m.cash)}.`, again);
      $('p-again')?.addEventListener('click', () => net.send(DwMsg.Again));
      return r;
    }
  }
}

function skipBtn(m: DwPlayer): string {
  if (!m.vip) return '';
  return `<button class="btn ghost small" id="p-skip">Skip ▸</button>`;
}
view.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  if (t.id === 'p-skip') net.send(DwMsg.Skip);
});

// ------------------------------------------------------------------ join + lobby

function joinView(): void {
  view.innerHTML = `<div class="join">
    ${logoHtml('mid')}
    <label>Room code<input id="j-code" maxlength="4" autocomplete="off" autocapitalize="characters" value="${esc(code)}" placeholder="ABCD"/></label>
    <label>Your name<input id="j-name" maxlength="14" autocomplete="off" value="${esc(name)}" placeholder="Name"/></label>
    <div class="lbl">Pick your plush</div>
    <div class="avs">${AV_NAMES.map((n, i) => `<button class="avb ${i === avatar ? 'on' : ''}" data-i="${i}" title="${n}">${plushSvg(i)}</button>`).join('')}</div>
    ${error ? `<div class="err">${esc(error)}</div>` : ''}
    <button class="btn red" id="j-go">Join the show</button>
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

function lobbyView(s: DwState, m: DwPlayer): void {
  const others = s.players.map((p) => `<span class="pp">${avatarHtml(p, 'mini')}${esc(p.name)}</span>`).join('');
  const humans = s.players.filter((p) => !p.bot).length;
  view.innerHTML = `<div class="lobbyph">
    <div class="bigw">${plushSvg(m.avatar)}</div>
    <h2>You’re in, ${esc(m.name)}!</h2>
    <p class="lead">${s.hasScreen ? 'Look at the big screen.' : `Room code <b class="code">${esc(s.code)}</b> — friends can join from their phones.`}</p>
    <div class="plist">${others}</div>
    ${m.vip ? `<div class="vipbox">
      <div class="grp"><span>Bots</span><button id="b-less">−</button><b>${s.config.bots}</b><button id="b-more">+</button></div>
      <div class="grp"><span>Show</span><button id="b-short" class="${s.config.length === 'short' ? 'on' : ''}">Short</button><button id="b-long" class="${s.config.length === 'long' ? 'on' : ''}">Long</button></div>
      <button class="btn red" id="b-start">Start the show</button></div>` : `<p class="lead">Waiting for the host to start…</p>`}
  </div>`;
  if (!m.vip) return;
  const cfg = (c: Partial<DwState['config']>) => net.send(DwMsg.Config, c);
  $('b-less')!.onclick = () => cfg({ bots: s.config.bots - 1 });
  $('b-more')!.onclick = () => cfg({ bots: Math.min(DW_MAX_BOTS, DW_MAX_PLAYERS - humans, s.config.bots + 1) });
  $('b-short')!.onclick = () => cfg({ length: 'short' });
  $('b-long')!.onclick = () => cfg({ length: 'long' });
  $('b-start')!.onclick = () => net.send(DwMsg.Start);
}

// ------------------------------------------------------------------ question

let hauntTimer = 0;
function questionView(s: DwState, m: DwPlayer): void {
  clearInterval(hauntTimer);
  const q = s.q!;
  if (m.done) return msgView('🔒', 'Locked in', m.alive ? 'Fingers crossed…' : 'Even ghosts can earn a little money.');
  const haunted = m.hauntedBy.length > 0;
  const order = [0, 1, 2, 3];
  view.innerHTML = `<div class="qph ${haunted ? 'haunted' : ''}">
    ${haunted ? `<div class="hnote">👻 ${esc(m.hauntedBy.map((id) => pl(s, id)?.name ?? '').join(' & '))} ${m.hauntedBy.length > 1 ? 'are' : 'is'} haunting you!</div>` : ''}
    <p class="qtext">${esc(q.text)}</p>
    <div class="ans" id="ans">${order.map((i) => `<button class="ab" data-i="${i}" style="--i:${i}"><b>${'ABCD'[i]}</b><span>${esc(q.opts[i]!)}</span></button>`).join('')}</div>
  </div>`;
  const ans = $('ans')!;
  ans.onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.ab');
    if (!b) return;
    net.send(DwMsg.Answer, { i: Number(b.dataset.i) });
    buzz(20);
  };
  // Haunted: the buttons keep swapping places and flickering.
  if (haunted) hauntTimer = window.setInterval(() => {
    if (!document.body.contains(ans)) return clearInterval(hauntTimer);
    const bs = [...ans.children];
    for (let i = bs.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      ans.appendChild(bs.splice(j, 1)[0]!);
    }
    ans.classList.remove('flick');
    void ans.offsetWidth;
    ans.classList.add('flick');
  }, 1300 - Math.min(600, m.hauntedBy.length * 250));
}

function hauntView(s: DwState, m: DwPlayer, head: string): void {
  const living = s.players.filter((p) => p.alive);
  view.innerHTML = `<div class="hauntph">${head}
    <h3>👻 Haunt someone</h3><p class="lead small">Their answer buttons will flicker and shuffle during the next question.</p>
    <div class="targets">${living.map((p) => `<button class="tg ${m.haunting === p.id ? 'on' : ''}" data-id="${p.id}">${avatarHtml(p, 'mini')}<b>${esc(p.name)}</b></button>`).join('')}</div>
    ${skipBtn(m)}</div>`;
  view.querySelectorAll<HTMLElement>('.tg').forEach((b) => (b.onclick = () => { net.send(DwMsg.Haunt, { target: b.dataset.id }); buzz(15); }));
}

// ------------------------------------------------------------------ the Back Room

const fin = (m: FloorInput) => { net.send(DwMsg.Floor, m); buzz(15); };

function floorView(s: DwState, m: DwPlayer): void {
  const f = s.floor!;
  const info = FLOOR_INFO[f.k];
  const victim = f.victims.includes(m.id);
  if (ghostBoard(s, m) && !victim) return hauntView(s, m, `<p class="lead">${info.icon} ${esc(info.name)} is on the big screen.</p>`);
  switch (f.k) {
    case 'wheel':
      if (!victim) return msgView('🎡', 'The wheel is spinning', 'Watch the big screen.');
      if (m.done || f.stops[m.id] !== undefined) return msgView('🛑', 'Stopped!', 'Let’s see where you landed…');
      view.innerHTML = `<div class="bigbtnwrap"><p class="lead">Hit STOP when you dare.</p><button class="stopbtn" id="stop">STOP</button></div>`;
      $('stop')!.onclick = () => fin({ k: 'wheel' });
      return;
    case 'maths': {
      if (!victim) return msgView('🧮', 'Pop Quiz', 'They’re doing sums for their lives.');
      const at = f.at[m.id] ?? 0;
      const p = f.problems[m.id]?.[at];
      if (!p) return msgView('✏️', 'Pencils down', '');
      mathsAt = at;
      view.innerHTML = `<div class="maths"><div class="score">${f.scores[m.id] ?? 0} / ${f.need} right</div><div class="sum">${esc(p.q)} = ?</div>
        <div class="ans grid">${p.opts.map((o, i) => `<button class="ab" data-i="${i}" style="--i:${i}"><span>${o}</span></button>`).join('')}</div></div>`;
      view.querySelectorAll<HTMLElement>('.ab').forEach((b) => (b.onclick = () => {
        if (mathsAt !== at) return;
        mathsAt = -1;
        fin({ k: 'maths', n: at, i: Number(b.dataset.i) });
      }));
      return;
    }
    case 'lights': {
      if (!victim) return msgView('💡', 'Follow the Bulbs', 'Watch the big screen and judge silently.');
      if (f.failed.includes(m.id)) return msgView('💥', 'Wrong bulb!', 'Uh oh.');
      if ((f.inputs[m.id]?.length ?? 0) >= f.seq.length) return msgView('✨', 'Perfect!', 'You got the whole sequence.');
      view.innerHTML = `<div class="lightsph"><p class="lead" id="l-msg">Watch the bulbs…</p><div class="pads">${BULB_COLORS.map((c, i) => `<button class="pad" data-i="${i}" style="--c:${c}" aria-label="${BULB_NAMES[i]}"></button>`).join('')}</div><div class="pips" id="l-pips"></div></div>`;
      lightsTapped = f.inputs[m.id]?.length ?? 0;
      view.querySelectorAll<HTMLElement>('.pad').forEach((b) => (b.onpointerdown = () => {
        const ff = net.state?.floor;
        if (!ff || ff.k !== 'lights' || net.serverNow() < ff.showAt + ff.seq.length * ff.step) return;
        b.classList.add('lit');
        setTimeout(() => b.classList.remove('lit'), 180);
        lightsTapped++;
        fin({ k: 'lights', c: Number(b.dataset.i) });
      }));
      return;
    }
    case 'jury': {
      if (victim) return msgView('⚖️', 'You’re on trial', 'Beg. Bribe. Blame someone else. The others are voting.');
      if (!f.voters.includes(m.id)) return msgView('⚖️', 'Trial by Peers', '');
      if (f.votes[m.id]) return msgView('🗳️', 'Vote cast', `You voted against ${esc(pl(s, f.votes[m.id])?.name ?? '')}.`);
      view.innerHTML = `<div class="hauntph"><h3>Who doesn’t leave the room?</h3><div class="targets">${f.victims.map((id) => `<button class="tg" data-id="${id}">${avatarHtml(pl(s, id), 'mini')}<b>${esc(pl(s, id)?.name ?? '')}</b></button>`).join('')}</div></div>`;
      view.querySelectorAll<HTMLElement>('.tg').forEach((b) => (b.onclick = () => fin({ k: 'jury', who: b.dataset.id! })));
      return;
    }
    case 'cups': {
      const pouring = net.serverNow() < f.switchAt;
      const cups = (cls: string) => `<div class="cupsph ${cls}">${Array.from({ length: f.cups }, (_, i) => `<button class="cb" data-i="${i}">${cupSvg(i)}</button>`).join('')}</div>`;
      const pick = () => view.querySelectorAll<HTMLElement>('.cb').forEach((b) => (b.onclick = () => fin({ k: 'cups', cup: Number(b.dataset.i) })));
      if (pouring) {
        if (f.poisoners.includes(m.id)) {
          if (f.poison[m.id] !== undefined) return msgView('☠️', 'Cup spiked', 'Now we wait.');
          view.innerHTML = `<h3 class="mt">Poison a cup</h3><p class="lead">Which one will they drink?</p>${cups('poison')}`;
          return pick();
        }
        return msgView('🍷', victim ? 'They’re poisoning the cups…' : 'Pick Your Poison', victim ? 'Get ready to drink.' : 'Watch the big screen.');
      }
      if (!victim) return msgView('🍷', 'Bottoms up', 'Watch them drink.');
      if (f.picks[m.id] !== undefined) return msgView('🍷', `You picked cup ${f.picks[m.id]! + 1}`, 'Gulp.');
      view.innerHTML = `<h3 class="mt">Pick a cup to drink</h3><p class="lead">Some of them are poisoned.</p>${cups('drink')}`;
      return pick();
    }
    case 'cards': {
      if (!victim) return msgView('🃏', 'High-Low Hex', 'Watch the big screen.');
      const r = Math.max(0, Math.min(2, f.shown - 1));
      const g = f.guesses[m.id]?.[r];
      view.innerHTML = `<div class="cardsph"><p class="lead">Round ${r + 1} of 3</p><div class="cardrow small">${cardHtml(f.cards[r]!, r, 'up')}${cardHtml(null)}</div>
        ${g ? `<h3>You said ${g === 'hi' ? 'HIGHER' : 'LOWER'}</h3>` : `<p class="lead">Is the next card higher or lower?</p><div class="hilo"><button class="btn red" id="hi">▲ Higher</button><button class="btn" id="lo">▼ Lower</button></div>`}</div>`;
      $('hi')?.addEventListener('click', () => { fin({ k: 'cards', g: 'hi' }); patchCards('hi'); });
      $('lo')?.addEventListener('click', () => { fin({ k: 'cards', g: 'lo' }); patchCards('lo'); });
      return;
    }
  }
}

function patchCards(g: 'hi' | 'lo'): void {
  const h = view.querySelector('.hilo');
  if (h) h.outerHTML = `<h3>You said ${g === 'hi' ? 'HIGHER' : 'LOWER'}</h3>`;
}

// ------------------------------------------------------------------ the final escape

function finalView(s: DwState, m: DwPlayer): void {
  const f = s.final!;
  if (m.done) return msgView('🔒', 'Locked in', `You’re on space ${m.pos} of ${TRACK}.`);
  const hid = f.hidden[m.id];
  view.innerHTML = `<div class="finalph"><p class="where">${m.alive ? '🏃 Alive' : '👻 Ghost'} · space ${m.pos} of ${TRACK}</p>
    <h3>${esc(f.prompt)}</h3><p class="lead small">Pick all that fit.${hid !== undefined ? ' You’re in front, so one is hidden!' : ''}</p>
    <div class="fsel">${f.opts.map((o, i) => i === hid ? `<button class="fs hidden" disabled>🙈 Hidden</button>` : `<button class="fs" data-i="${i}">${esc(o)}</button>`).join('')}</div>
    <button class="btn red" id="f-go">Lock in</button></div>`;
  view.querySelectorAll<HTMLElement>('.fs[data-i]').forEach((b) => (b.onclick = () => {
    const i = Number(b.dataset.i);
    finalSel.has(i) ? finalSel.delete(i) : finalSel.add(i);
    b.classList.toggle('on', finalSel.has(i));
    buzz(10);
  }));
  $('f-go')!.onclick = () => net.send(DwMsg.Final, { picks: [...finalSel] });
}

// Live bits: the lights phone shows the sequence too, and the cups switch over on time.
function tick(): void {
  requestAnimationFrame(tick);
  const s = net.state;
  const f = s?.floor;
  if (!s || !f || s.phase !== 'floor') return;
  const now = net.serverNow();
  if (f.k === 'lights') {
    const msg = $('l-msg');
    if (!msg) return;
    const k = Math.floor((now - f.showAt) / f.step);
    const on = k >= 0 && k < f.seq.length && (now - f.showAt) % f.step < f.step * 0.7 ? f.seq[k]! : -1;
    view.querySelectorAll<HTMLElement>('.pad').forEach((b, i) => b.classList.toggle('show', i === on));
    const t = k < f.seq.length ? 'Watch the bulbs…' : 'Your turn! Tap them back in order.';
    if (msg.textContent !== t) msg.textContent = t;
    const pips = $('l-pips');
    const pk = `${lightsTapped}`;
    if (pips && pips.dataset.k !== pk) { pips.dataset.k = pk; pips.innerHTML = f.seq.map((_, i) => `<i class="${i < lightsTapped ? 'on' : ''}"></i>`).join(''); }
  }
  if (f.k === 'cups') {
    const pouring = now < f.switchAt;
    if (pouring !== cupsPouring) { cupsPouring = pouring; viewKey = ''; draw(); }
  }
}
let cupsPouring = true;
requestAnimationFrame(tick);

draw();
