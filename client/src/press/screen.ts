import './press.css';
import QRCode from 'qrcode';
import { PressNet, errText } from './net';
import { avatarSvg, inkOf } from './avatar';
import { clayTitle, hostSvg, hostTalking, logoHtml, setHostTalking } from './clay';
import { onTalking } from '../voice/narrator';
import { music, prepareLines, say, setMuted, isMuted, narratorOn, setNarrator, sfx, startVoice, unlockAudio } from './audio';
import { INTRO_TEXT, LINE } from './voice-lines';
import { PP_MAX_BOTS, PP_MAX_PLAYERS, PP_MIN_PLAYERS, PpMsg, ROUND_NAMES, STAMP_NAMES, type PpPlayer, type PpState } from './protocol';
import { publicJoinBase } from '../net/serverUrl';

/**
 * The big screen (TV / laptop): hosts the room, shows the join code + QR, and stages the show —
 * round cards, the head-to-heads with their vote stamps, the standings, the front page and the
 * podium. It doesn't play; everyone plays on their phones.
 */
const app = document.getElementById('app')!;
const net = new PressNet();
const params = new URLSearchParams(location.search);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let joinUrl = '';
let qr = '';
let sceneKey = '';
/** Bumps on every scene change so a running reveal sequence knows to stop. */
let gen = 0;
let lastTick = -1;

// ------------------------------------------------------------------ shell

app.innerHTML = `<div class="pp-screen"><div class="stage" id="stage">
  <div class="set"><i class="lump l1"></i><i class="lump l2"></i><i class="lump l3"></i><i class="lump l4"></i><i class="lump l5"></i><div class="shelf"></div></div>
  <div class="topbar" id="top"></div>
  <div class="scene" id="scene"></div>
  <div class="tray" id="tray"></div>
</div></div>
<div class="corner">
  <button id="b-mute" title="Sound">🔊</button>
  <button id="b-voice" title="Narrator">🗣️</button>
  <button id="b-fs" title="Full screen">⛶</button>
</div>`;
const stage = document.getElementById('stage')!;
const top = document.getElementById('top')!;
const scene = document.getElementById('scene')!;
const tray = document.getElementById('tray')!;
onTalking(setHostTalking);
/** Gloop, already mouthing along if the narrator is mid-sentence. */
const host = (cls = '') => `<div class="host-wrap">${hostSvg(`${cls} ${hostTalking() ? 'talk' : ''}`)}</div>`;

function fit(): void {
  const s = Math.min(innerWidth / 1600, innerHeight / 900);
  stage.style.transform = `translate(-50%, -50%) scale(${s})`;
}
addEventListener('resize', fit);
fit();

const bMute = document.getElementById('b-mute')!;
const bVoice = document.getElementById('b-voice')!;
const corner = () => {
  bMute.classList.toggle('off', isMuted());
  bMute.textContent = isMuted() ? '🔇' : '🔊';
  bVoice.classList.toggle('off', !narratorOn());
};
bMute.onclick = () => { unlockAudio(); setMuted(!isMuted()); corner(); };
bVoice.onclick = () => { setNarrator(!narratorOn()); corner(); };
document.getElementById('b-fs')!.onclick = () => (document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen?.());
corner();

function toast(msg: string): void {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

// ------------------------------------------------------------------ landing / connect

function landing(err = ''): void {
  sceneKey = '';
  gen++;
  music(null);
  top.innerHTML = '';
  tray.innerHTML = '';
  const watch = (params.get('code') ?? '').toUpperCase();
  scene.innerHTML = `<div class="landing"><div>
    <div class="hero">${host()}${logoHtml('big')}</div>
    <p>The party game you play on your phones. Write something funny, get the votes, win.</p>
    <div class="row2">
      ${watch ? `<button class="btn pink" id="go-watch">Show game ${esc(watch)} here</button>` : ''}
      <button class="btn" id="go-host">Host a game on this screen</button>
      <a class="btn paper" href="/punchline-press/play/" style="text-decoration:none">Just play on this device</a>
    </div>
    ${err ? `<div class="err">${esc(err)}</div>` : ''}
  </div></div>`;
  document.getElementById('go-host')!.onclick = () => start(() => net.create({ role: 'screen' }));
  const w = document.getElementById('go-watch');
  if (w) w.onclick = () => start(() => net.join(watch, { role: 'screen' }));
}

async function start(connect: () => Promise<void>): Promise<void> {
  unlockAudio();
  startVoice();
  scene.innerHTML = `<div class="landing"><div>${host()}<h2 class="ink print" style="font-size:70px">${clayTitle('Squishing the clay…', 1)}</h2></div></div>`;
  try {
    await connect();
    sfx.press(0.9);
  } catch (e) {
    landing(errText(e));
  }
}

net.onState = (s, prev) => render(s, prev);
net.onError = (m) => toast(m);
net.onClosed = () => landing('Lost the connection to the game server.');

/** What the QR / join line points phones at (this site; on a home network, this computer's address). */
async function resolveJoinUrl(): Promise<string> {
  const path = '/punchline-press/play/';
  const pub = await publicJoinBase();
  if (pub) return pub + path;
  if (!/^(localhost|127\.|\[::1\])/.test(location.hostname)) return location.origin + path;
  if (import.meta.env.DEV) {
    try {
      const r = (await (await fetch('/__lan')).json()) as { ips?: string[] };
      if (r.ips?.[0]) return `http://${r.ips[0]}:${location.port}${path}`;
    } catch { /* not the dev server */ }
  }
  const h = await net.health();
  if (h?.lan?.[0]) return `http://${h.lan[0]}:${h.port ?? location.port}${path}`;
  return location.origin + path;
}

// ------------------------------------------------------------------ render

function render(s: PpState, prev: PpState | null): void {
  const key = `${s.phase}|${s.round}|${s.matchup?.idx ?? ''}`;
  if (key !== sceneKey) {
    sceneKey = key;
    gen++;
    build(s, prev);
  } else patch(s, prev);
  renderTop(s);
  renderTray(s);
  music(s.phase === 'lobby' ? 'lobby' : s.phase === 'write' || s.phase === 'final-write' ? 'write' : null);
  // Someone new in the lobby.
  if (prev && s.players.length > prev.players.length) sfx.join();
  prepareNameLines(s);
}

/** Voice every line that carries a player's name ahead of time, so reveals speak instantly. */
const namesVoiced = new Set<string>();
function prepareNameLines(s: PpState): void {
  for (const p of s.players) {
    if (namesVoiced.has(p.name)) continue;
    namesVoiced.add(p.name);
    prepareLines([`${p.name} wins that one.`, `Shutout! ${p.name} takes every vote.`, `Forfeit! ${p.name} takes the points.`, `${p.name} is in the lead.`, `The headline goes to ${p.name}:`, `And the winner is ${p.name}!`]);
  }
}

function renderTop(s: PpState): void {
  if (!top.dataset.built) {
    top.dataset.built = '1';
    top.innerHTML = `<div class="mark">${logoHtml('tiny')}</div><div class="round" id="t-round"></div><div class="spacer"></div><div class="code-pill" id="t-code"></div><div class="timer hide" id="t-timer"><b>0</b></div>`;
  }
  top.classList.toggle('lobby', s.phase === 'lobby');
  document.getElementById('t-round')!.textContent = s.round ? ROUND_NAMES[s.round] ?? '' : '';
  const code = document.getElementById('t-code')!;
  code.innerHTML = `<small>${esc(joinUrl.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</small>${esc(s.code)}`;
  code.style.visibility = s.phase === 'lobby' ? 'hidden' : 'visible';
}

function renderTray(s: PpState): void {
  if (s.phase === 'lobby' || s.phase === 'podium') return void (tray.innerHTML = '');
  const counting = s.phase === 'write' || s.phase === 'final-write' || s.phase === 'vote' || s.phase === 'final-vote';
  const leader = s.round > 1 || s.phase === 'scores' ? [...s.players].sort((a, b) => b.score - a.score)[0] : undefined;
  tray.innerHTML = s.players
    .map((p) => {
      const voter = s.phase !== 'vote' || s.matchup?.voters.includes(p.id);
      const cls = !p.connected ? 'away' : counting && voter && !p.done ? 'wait' : counting && p.done ? 'done' : '';
      const label = s.phase === 'write' || s.phase === 'final-write' ? 'Inked' : 'Voted';
      return `<div class="p ${cls}">${leader && leader.id === p.id && leader.score > 0 ? '<div class="crown">👑</div>' : ''}<div class="av ${counting && !p.done ? 'bob' : ''}">${avatarSvg(p.avatar)}</div><div class="nm">${esc(p.name)}</div><div class="sc">${p.score.toLocaleString()}</div>${counting && p.done && voter ? `<span class="stamp ok">${label}</span>` : ''}</div>`;
    })
    .join('');
}

/** A phase starts: lay out its scene and play its entrance. */
function build(s: PpState, prev: PpState | null): void {
  speechSynthesis?.cancel();
  switch (s.phase) {
    case 'lobby':
      return buildLobby(s);
    case 'intro':
      return buildIntro(s);
    case 'write':
      return buildWriting(s);
    case 'vote':
      return buildDuel(s, false);
    case 'reveal':
      return buildDuel(s, true);
    case 'scores':
      return buildScores(s);
    case 'final-write':
      return buildFrontPage(s);
    case 'final-vote':
      return buildClips(s, false);
    case 'final-reveal':
      return buildClips(s, true);
    case 'podium':
      return buildPodium(s);
  }
  void prev;
}

function patch(s: PpState, _prev: PpState | null): void {
  if (s.phase === 'lobby') lobbySeats(s);
}

// ---- lobby

function buildLobby(s: PpState): void {
  scene.innerHTML = `<div class="lobby">
    <div class="left">
      ${logoHtml('mid')}
      <p class="tag">Everyone writes answers on their phone. The room votes for the funniest. Most points wins.</p>
      <div class="joincard">
        <div class="slip-wrap"><div class="slip">
          <p class="how">On your phone, go to</p>
          <div class="url" id="l-url">…</div>
          <p class="how" style="margin-top:12px">and enter the code</p>
          <div class="tiles">${s.code.split('').map((c) => `<span>${esc(c)}</span>`).join('')}</div>
        </div></div>
        <div class="qrbox"><img id="l-qr" alt="QR code to join" ${qr ? `src="${qr}"` : 'style="visibility:hidden"'} /></div>
      </div>
    </div>
    <div class="right"><div class="seats" id="l-seats"></div><div class="hostbar" id="l-host"></div></div>
  </div>`;
  void resolveJoinUrl().then(async (u) => {
    joinUrl = u;
    qr = await QRCode.toDataURL(`${u}?code=${s.code}`, { margin: 1, width: 380, color: { dark: '#1d1030', light: '#fff1d6' } });
    const img = document.getElementById('l-qr') as HTMLImageElement | null;
    if (img) { img.src = qr; img.style.visibility = 'visible'; }
    const el = document.getElementById('l-url');
    if (el) el.innerHTML = esc(u.replace(/^https?:\/\//, '').replace(/\/$/, '')).replace(/\//g, '/<wbr>');
    if (net.state) renderTop(net.state);
  });
  lobbySeats(s);
}

function lobbySeats(s: PpState): void {
  const seats = document.getElementById('l-seats');
  if (!seats) return;
  const have = new Set([...seats.querySelectorAll<HTMLElement>('[data-id]')].map((e) => e.dataset.id));
  seats.innerHTML = Array.from({ length: PP_MAX_PLAYERS }, (_, i) => {
    const p = s.players[i];
    if (!p) return `<div class="seat"><span class="hint">${i < PP_MIN_PLAYERS ? 'Waiting for a player…' : 'Open seat'}</span></div>`;
    return `<div class="seat full" data-id="${p.id}"><div class="av ${have.has(p.id) ? '' : 'drop'}">${avatarSvg(p.avatar, 'bob')}</div><div class="nm">${esc(p.name)}</div>${p.vip ? '<span class="role">VIP</span>' : p.bot ? '<span class="role">BOT</span>' : ''}</div>`;
  }).join('');
  const host = document.getElementById('l-host')!;
  const humans = s.players.filter((p) => !p.bot).length;
  const vip = s.players.find((p) => p.vip);
  const canStart = s.players.length >= PP_MIN_PLAYERS;
  host.innerHTML = `
    <div class="group">Bots <span class="stepper"><button class="btn small paper" id="bot-" ${s.config.bots <= 0 ? 'disabled' : ''}>−</button><b>${s.config.bots}</b><button class="btn small paper" id="bot+" ${s.config.bots >= PP_MAX_BOTS || humans + s.config.bots >= PP_MAX_PLAYERS ? 'disabled' : ''}>+</button></span></div>
    <div class="group">Writing time <select id="wt" class="btn small paper">${[45, 60, 75, 90, 120].map((t) => `<option value="${t}" ${t === s.config.writeTime ? 'selected' : ''}>${t}s</option>`).join('')}</select></div>
    ${s.smartAvailable ? `<label class="toggle"><input type="checkbox" id="smart" ${s.config.smartBots ? 'checked' : ''}/> Bots write with Claude</label>` : ''}
    <div class="spacer"></div>
    <span class="note">${vip ? `${esc(vip.name)} (VIP) can start from their phone too.` : canStart ? '' : `Needs ${PP_MIN_PLAYERS} players.`}</span>
    <button class="btn pink" id="start" ${canStart ? '' : 'disabled'}>Everybody’s in</button>`;
  document.getElementById('bot-')!.onclick = () => net.send(PpMsg.Config, { bots: s.config.bots - 1 });
  document.getElementById('bot+')!.onclick = () => net.send(PpMsg.Config, { bots: s.config.bots + 1 });
  (document.getElementById('wt') as HTMLSelectElement).onchange = (e) => net.send(PpMsg.Config, { writeTime: Number((e.target as HTMLSelectElement).value) });
  const smart = document.getElementById('smart') as HTMLInputElement | null;
  if (smart) smart.onchange = () => net.send(PpMsg.Config, { smartBots: smart.checked });
  document.getElementById('start')!.onclick = () => { unlockAudio(); net.send(PpMsg.Start); };
}

// ---- round card + writing

function buildIntro(s: PpState): void {
  scene.innerHTML = `<div class="intro">${host()}<div>
    <div class="num">${s.round === 3 ? 'Final round' : `Round ${s.round} of 3`}</div>
    <h2 class="ink print">${clayTitle(esc(ROUND_NAMES[s.round] ?? ''), s.round)}</h2>
    <p>${INTRO_TEXT[s.round] ?? ''}</p>
  </div></div>`;
  sfx.press(1.1);
  say(LINE.intro[s.round] ?? '');
}

function buildWriting(_s: PpState): void {
  scene.innerHTML = `<div class="writing"><div>
    ${host()}
    <h2 class="ink print">${clayTitle('Check your phones!')}</h2>
    <p>Answer your prompts. Your answers stay secret until the vote.</p>
  </div></div>`;
  sfx.paper();
}

function buildFrontPage(s: PpState): void {
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  scene.innerHTML = `<div class="front"><div class="slip-wrap roll"><div class="slip">
    <div class="mast"><b>The Daily Punchline</b><span>${esc(today)} · Late edition</span></div>
    <div class="head">${esc(s.final?.prompt ?? '')}</div>
    <div class="sub">Everyone’s writing this one. Answer on your phone.</div>
  </div></div>${host()}</div>`;
  sfx.press(1.2);
  say(LINE.frontPage, true);
  say(s.final?.prompt ?? '');
}

// ---- head-to-head

function playerOf(s: PpState, id: string): PpPlayer | undefined {
  return s.players.find((p) => p.id === id);
}

function buildDuel(s: PpState, reveal: boolean): void {
  const m = s.matchup;
  if (!m) return;
  scene.innerHTML = `
    <div class="prompt-banner"><div class="slip-wrap ${reveal ? '' : 'roll'}"><div class="slip">${esc(m.prompt)}</div></div></div>
    <div class="duel ${reveal ? 'static' : ''}" id="duel">
      ${(['a', 'b'] as const).map((k) => `<div class="answer ${k === 'a' ? 'left' : 'right'}" id="ans-${k}" ${reveal ? 'style="animation:none"' : ''}>
        <div class="slip-wrap"><div class="slip">${m[k].text ? esc(m[k].text) : '<em style="opacity:.5">No answer</em>'}</div></div>
        <div class="votes" id="votes-${k}"></div>
        <div class="pts" id="pts-${k}"></div>
        <div class="result" id="res-${k}"></div>
      </div>`).join('')}
      <div class="vs"><span class="stamp ${reveal ? '' : 'thunk'}">vs</span></div>
    </div>
    ${reveal ? '' : `<div class="footnote">Vote on your phone · ${m.idx + 1} of ${m.total}</div>`}`;
  if (!reveal) {
    sfx.press(0.8);
    setTimeout(() => sfx.paper(), 500);
    setTimeout(() => sfx.paper(), 850);
    setTimeout(() => sfx.stamp(1.2), 1300);
    say(m.prompt, true);
    if (m.a.text && m.b.text) { say(m.a.text); say(LINE.or); say(m.b.text); }
    return;
  }
  void revealDuel(s, gen);
}

async function revealDuel(s: PpState, g: number): Promise<void> {
  const m = s.matchup!;
  const r = m.result!;
  const live = () => g === gen;
  const dots = { a: document.getElementById('votes-a')!, b: document.getElementById('votes-b')! };
  // Special endings first: nothing to count.
  if (r.special === 'forfeit' || r.special === 'copycats' || r.special === 'blank') {
    const duel = document.getElementById('duel')!;
    const word = r.special === 'forfeit' ? 'Forfeit!' : r.special === 'copycats' ? 'Copycats!' : 'Nobody wrote!';
    duel.insertAdjacentHTML('beforeend', `<div class="special-mid"><span class="stamp thunk">${word}</span></div>`);
    sfx.stamp(0.8);
    if (r.special === 'copycats') { sfx.sad(); say(LINE.copycats, true); }
    else if (r.special === 'forfeit') { say(`Forfeit! ${playerOf(s, r.outcome === 'a' ? m.a.id : m.b.id)?.name ?? 'They'} takes the points.`, true); }
    await wait(900);
    if (!live()) return;
    showResults(s, 0, 0);
    return;
  }
  sfx.drumroll(0.6);
  await wait(700);
  const seq: Array<['a' | 'b', string]> = [];
  for (let i = 0; i < Math.max(r.votesA.length, r.votesB.length); i++) {
    if (r.votesA[i]) seq.push(['a', r.votesA[i]!]);
    if (r.votesB[i]) seq.push(['b', r.votesB[i]!]);
  }
  const counts = { a: 0, b: 0 };
  for (const [k, voter] of seq) {
    if (!live()) return;
    const p = playerOf(s, voter);
    const i = counts[k]++;
    const el = document.createElement('div');
    el.className = 'vote-dot thunk';
    el.style.setProperty('--r', `${((i * 37) % 40) - 20}deg`);
    el.innerHTML = avatarSvg(p?.avatar ?? 0);
    dots[k].appendChild(el);
    sfx.stamp(1 + i * 0.06);
    await wait(380);
  }
  if (!live()) return;
  await wait(350);
  if (!live()) return;
  const total = r.votesA.length + r.votesB.length;
  showResults(s, total ? Math.round((100 * r.votesA.length) / total) : 0, total ? Math.round((100 * r.votesB.length) / total) : 0);
  if (r.special === 'shutout') {
    const k = r.outcome as 'a' | 'b';
    document.getElementById(`ans-${k}`)!.insertAdjacentHTML('beforeend', `<div class="special"><span class="stamp thunk">Shutout!</span></div>`);
    sfx.stamp(0.7);
    setTimeout(() => sfx.fanfare(), 200);
    say(`Shutout! ${playerOf(s, k === 'a' ? m.a.id : m.b.id)?.name ?? ''} takes every vote.`, true);
  } else if (r.outcome === 'tie') {
    sfx.rimshot();
    say(LINE.tie, true);
  } else {
    sfx.points();
    const w = playerOf(s, r.outcome === 'a' ? m.a.id : m.b.id);
    say(`${w?.name ?? 'They'} wins that one.`, true);
  }
}

function showResults(s: PpState, pctA: number, pctB: number): void {
  const m = s.matchup!;
  const r = m.result!;
  for (const k of ['a', 'b'] as const) {
    const p = playerOf(s, m[k].id);
    const res = document.getElementById(`res-${k}`)!;
    const counted = !r.special || r.special === 'shutout';
    res.innerHTML = `<div class="av">${avatarSvg(p?.avatar ?? 0, 'drop')}</div><div class="who">${esc(p?.name ?? '?')}</div>${counted ? `<div class="pct">${k === 'a' ? pctA : pctB}%</div>` : ''}`;
    res.classList.add('show');
    const pts = k === 'a' ? r.pointsA : r.pointsB;
    const el = document.getElementById(`pts-${k}`)!;
    if (pts > 0) { el.textContent = `+${pts.toLocaleString()}`; el.classList.add('show'); }
    const ans = document.getElementById(`ans-${k}`)!;
    if (r.outcome === k) ans.classList.add('win');
    else if (r.outcome !== 'tie') ans.classList.add('lose');
  }
}

// ---- standings

function buildScores(s: PpState): void {
  const rows = [...s.players].sort((a, b) => b.score - a.score);
  const max = Math.max(1, ...rows.map((p) => p.score));
  scene.innerHTML = `<div class="scores">${host()}<div><h2 class="ink print">${clayTitle('The standings', 3)}</h2>${rows
    .map((p, i) => {
      const gain = s.gains?.[p.id] ?? 0;
      return `<div class="row" style="animation-delay:${0.2 + i * 0.08}s"><div class="rk">${i + 1}</div><div class="av">${avatarSvg(p.avatar)}</div><div class="nm">${esc(p.name)}</div><div class="bar"><i style="--from:${(100 * (p.score - gain)) / max}%;--to:${(100 * p.score) / max}%;--c:${inkOf(p.avatar)}"></i></div><div class="sc">${p.score.toLocaleString()}${gain ? `<small>+${gain.toLocaleString()}</small>` : ''}</div></div>`;
    })
    .join('')}</div></div>`;
  sfx.press(0.6);
  setTimeout(() => {
    scene.querySelectorAll<HTMLElement>('.bar i').forEach((i) => (i.style.width = i.style.getPropertyValue('--to')));
    sfx.points();
  }, 700);
  const lead = rows[0];
  if (lead) say(`${lead.name} is in the lead.`);
}

// ---- the front page: clippings

function buildClips(s: PpState, reveal: boolean): void {
  const f = s.final;
  if (!f) return;
  const n = f.answers.length;
  const cols = n <= 4 ? 2 : n <= 6 ? 3 : 4;
  scene.innerHTML = `
    <div class="prompt-banner"><div class="slip-wrap ${reveal ? '' : 'roll'}"><div class="slip" style="font-size:38px">${esc(f.prompt)}</div></div></div>
    <div class="clips" style="--cols:${cols}">${f.answers
      .map((a, i) => `<div class="clip" id="clip-${a.key}" style="animation-delay:${reveal ? 0 : 0.3 + i * 0.12}s"><div class="slip-wrap"><div class="slip">${esc(a.text)}</div></div><div class="by" id="by-${a.key}"></div><div class="medals" id="med-${a.key}"></div></div>`)
      .join('')}</div>
    ${reveal ? '' : `<div class="footnote">Hand out your ${STAMP_NAMES.join(', ')} stamps on your phone</div>`}`;
  if (!reveal) {
    sfx.press(0.9);
    say(f.prompt, true);
    say(LINE.stamps);
    prepareLines(f.answers.map((a) => a.text));
    return;
  }
  void revealClips(s, gen);
}

async function revealClips(s: PpState, g: number): Promise<void> {
  const f = s.final!;
  const res = new Map((f.results ?? []).map((r) => [r.id, r]));
  const order = [...f.answers].sort((x, y) => (res.get(x.id ?? '')?.points ?? 0) - (res.get(y.id ?? '')?.points ?? 0));
  sfx.drumroll(0.8);
  await wait(900);
  for (let i = 0; i < order.length; i++) {
    if (g !== gen) return;
    const a = order[i]!;
    const r = res.get(a.id ?? '');
    const p = playerOf(s, a.id ?? '');
    const med = document.getElementById(`med-${a.key}`)!;
    const badge = (n: number, c: string) => (n ? `<div class="medal ${c}">${n}</div>` : '');
    med.innerHTML = badge(r?.gold ?? 0, 'g') + badge(r?.silver ?? 0, 's') + badge(r?.bronze ?? 0, 'b');
    const by = document.getElementById(`by-${a.key}`)!;
    by.innerHTML = `<div class="av">${avatarSvg(p?.avatar ?? 0)}</div><b>${esc(p?.name ?? '?')}</b><span class="pp">+${(r?.points ?? 0).toLocaleString()}</span>`;
    by.classList.add('show');
    sfx.stamp(0.9 + i * 0.05);
    const last = i === order.length - 1;
    if (last && (r?.points ?? 0) > 0) {
      const clip = document.getElementById(`clip-${a.key}`)!;
      clip.classList.add('top');
      clip.insertAdjacentHTML('beforeend', `<div class="special"><span class="stamp thunk">Headline!</span></div>`);
      sfx.fanfare();
      say(`The headline goes to ${p?.name ?? 'them'}:`, true);
      say(a.text);
    }
    await wait(last ? 0 : 1300);
  }
}

// ---- podium

function buildPodium(s: PpState): void {
  const rows = [...s.players].sort((a, b) => b.score - a.score);
  const place = (p: PpPlayer | undefined, cls: string, n: number) =>
    p ? `<div class="block ${cls}"><div class="av">${avatarSvg(p.avatar, cls === 'first' ? 'bob' : '')}</div><div class="nm">${esc(p.name)}</div><div class="base" style="animation-delay:${cls === 'first' ? 0.9 : cls === 'second' ? 0.5 : 0.2}s">${n}<small style="font-size:20px">${p.score.toLocaleString()}</small></div></div>` : '';
  const colors = ['#ff7bbd', '#ffc531', '#fff1d6', '#38d37f', '#4fb8ff'];
  const conf = Array.from({ length: 70 }, (_, i) => `<i style="left:${(i * 137) % 100}%;background:${colors[i % 5]};animation-duration:${3 + ((i * 7) % 30) / 10}s;animation-delay:${-((i * 11) % 40) / 10}s"></i>`).join('');
  scene.innerHTML = `<div class="confetti">${conf}</div><div class="podium">
    <h2 class="ink print">${clayTitle(`${esc(rows[0]?.name ?? '')} wins!`, 1)}</h2>
    <div class="blocks">${place(rows[1], 'second', 2)}${place(rows[0], 'first', 1)}${place(rows[2], 'third', 3)}</div>
    <div>
      <div class="rest">${rows.slice(3).map((p, i) => `<span>${i + 4}. ${esc(p.name)} · ${p.score.toLocaleString()}</span>`).join('')}</div>
      <div class="actions"><button class="btn pink" id="again">Play again</button><button class="btn paper" id="newgame">New room</button></div>
    </div>
  </div>`;
  sfx.fanfare();
  say(`And the winner is ${rows[0]?.name ?? ''}!`, true);
  document.getElementById('again')!.onclick = () => net.send(PpMsg.Again);
  document.getElementById('newgame')!.onclick = () => { net.leave(); landing(); };
}

// ------------------------------------------------------------------ timer

function frame(): void {
  requestAnimationFrame(frame);
  const el = document.getElementById('t-timer');
  const s = net.state;
  if (!el || !s) return;
  const showTimer = s.deadline > 0 && ['write', 'vote', 'final-write', 'final-vote'].includes(s.phase);
  el.classList.toggle('hide', !showTimer);
  if (!showTimer) return;
  const left = net.remaining();
  const total = s.phase === 'write' ? s.config.writeTime * 1000 : s.phase === 'vote' ? 25000 : s.phase === 'final-write' ? 60000 : 45000;
  const sec = Math.ceil(left / 1000);
  el.style.setProperty('--p', String(Math.max(0, Math.min(1, left / total))));
  el.classList.toggle('urgent', sec <= 5);
  el.querySelector('b')!.textContent = String(sec);
  if (sec !== lastTick) {
    lastTick = sec;
    if (sec <= 5 && sec > 0) sfx.tick(true);
  }
}
requestAnimationFrame(frame);

// ------------------------------------------------------------------ go

landing();
