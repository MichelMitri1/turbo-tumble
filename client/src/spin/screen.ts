import './spin.css';
import QRCode from 'qrcode';
import { SpNet, errText } from './net';
import { isMuted, music, narratorOn, onTalking, prepareLines, say, setMuted, setNarrator, sfx, startVoice, unlockAudio, type Mood } from './audio';
import { LINE, nameLines, powerLine, roundLine, typeLine } from './voice-lines';
import { avatarHtml, esc, gyroSvg, logoHtml, money, slicesHtml, slotWheelSvg, wheelSvg } from './art';
import {
  AV_COLORS, POWER_HOW, POWER_NAMES, Q_HOW, Q_NAMES, SP_MAX_BOTS, SP_MAX_PLAYERS, SP_MIN_PLAYERS, SP_WIN_SCORE, SpMsg,
  spinAngle, wedgeAt, type SpPlayer, type SpSpin, type SpState,
} from './protocol';
import { publicJoinBase } from '../net/serverUrl';

/**
 * The big screen: the Grand Gyro's sky-high game show. Questions on glowing cards while the Gyro
 * watches from his corner; then his wheel fills the stage, slices pile on, and everyone watches it
 * spin from the same server clock.
 */
const app = document.getElementById('app')!;
const net = new SpNet();
const params = new URLSearchParams(location.search);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let joinUrl = '';
let qr = '';
let sceneKey = '';
let gen = 0;
let lastTick = -1;
let clockTotal = 20000;

document.querySelector('.backdrop')!.innerHTML = `<div class="sky"></div><div class="sun"></div><div class="rays"></div><div class="stars"></div><div class="clouds c1"></div><div class="clouds c2"></div><div class="peak"></div>`;

app.innerHTML = `<div class="sp-screen"><div class="stage" id="stage">
  <div class="topbar" id="top"></div>
  <div class="scene" id="scene"></div>
  <div class="host" id="host">${gyroSvg()}</div>
  <div class="cap" id="cap"></div>
  <div class="tray" id="tray"></div>
</div></div>
<div class="corner">
  <button id="b-mute" title="Sound">🔊</button>
  <button id="b-voice" title="Gyro's voice">🗣️</button>
  <button id="b-skip" title="Skip ahead (host)">⏭</button>
  <button id="b-fs" title="Full screen"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>
</div>`;
const stage = document.getElementById('stage')!;
const top = document.getElementById('top')!;
const scene = document.getElementById('scene')!;
const tray = document.getElementById('tray')!;
const cap = document.getElementById('cap')!;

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
document.getElementById('b-skip')!.onclick = () => net.send(SpMsg.Skip);
document.getElementById('b-fs')!.onclick = () => (document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen?.());
corner();

function toast(msg: string): void {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

onTalking((on) => stage.classList.toggle('talk', on));
setInterval(() => { stage.classList.add('blink'); setTimeout(() => stage.classList.remove('blink'), 150); }, 3900);

async function speak(text: string, g = gen, caption = true): Promise<void> {
  if (g !== gen) return;
  if (caption) { cap.textContent = text; cap.classList.add('on'); }
  await say(text);
  if (g === gen) await wait(narratorOn() && !isMuted() ? 150 : Math.min(3000, 700 + text.length * 30));
}
const quiet = () => cap.classList.remove('on');

// ------------------------------------------------------------------ landing / connect

function landing(err = ''): void {
  sceneKey = '';
  gen++;
  music(null);
  top.innerHTML = '';
  tray.innerHTML = '';
  stage.dataset.phase = 'landing';
  quiet();
  const watch = (params.get('code') ?? '').toUpperCase();
  scene.innerHTML = `<div class="center landing"><div>
    ${logoHtml('big')}
    <p>Trivia high above the clouds. Answer the Grand Gyro’s questions to earn slices, pile them on his wheel, and spin for a growing pot. First to 20,000 spins the Winner Wheel. Play on your phones.</p>
    <div class="row">
      ${watch ? `<button class="btn gold" id="go-watch">Show game ${esc(watch)} here</button>` : ''}
      <button class="btn" id="go-host">Host a game on this screen</button>
      <a class="btn ghost" href="/spinnacle/play/">Just play on this device</a>
    </div>
    ${err ? `<div class="err">${esc(err)}</div>` : ''}
  </div></div>`;
  document.getElementById('go-host')!.onclick = () => start(() => net.create({ role: 'screen' }));
  const w = document.getElementById('go-watch');
  if (w) w.onclick = () => start(() => net.join(watch, { role: 'screen' }));
}

let lastCode = '';
async function start(connect: () => Promise<void>): Promise<void> {
  unlockAudio();
  startVoice();
  scene.innerHTML = `<div class="center">${logoHtml('big')}</div>`;
  try {
    [joinUrl] = await Promise.all([resolveJoinUrl(), connect()]);
    lastCode = net.state?.code ?? net.room?.roomId ?? '';
    qr = await QRCode.toDataURL(`${joinUrl}?code=${lastCode}`, { margin: 1, width: 300, color: { dark: '#2a0f4a', light: '#fff4e0' } });
    if (net.state) render(net.state, null, true);
    sfx.sting();
  } catch (e) {
    landing(errText(e));
  }
}

net.onState = (s, prev) => render(s, prev);
net.onError = (m) => toast(m);
net.onClosed = (code) => {
  if (code !== 4000 && code !== 4002 && lastCode) {
    const c = lastCode;
    void (async () => {
      for (let i = 0; i < 10; i++) {
        try { await net.join(c, { role: 'screen' }); return; } catch { await wait(2000); }
      }
      landing('Lost the connection to the game server.');
    })();
    return;
  }
  landing('Lost the connection to the game server.');
};

async function resolveJoinUrl(): Promise<string> {
  const path = '/spinnacle/play/';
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

const pl = (s: SpState, id: string | undefined): SpPlayer | undefined => s.players.find((p) => p.id === id);
const nm = (s: SpState, id: string | undefined) => esc(pl(s, id)?.name ?? '?');
const WHEEL_PHASES = new Set(['place', 'spinWait', 'spinning', 'payout', 'poll', 'powerPick', 'power', 'powerResult']);

function render(s: SpState, prev: SpState | null, force = false): void {
  if (!joinUrl) return;
  const key = `${s.phase}|${s.round}|${s.question?.no ?? ''}|${s.meter.done}|${s.power?.kind ?? ''}|${s.winner?.player ?? ''}|${s.oracle?.answer ? 1 : 0}|${s.poll?.result ?? ''}`;
  stage.dataset.phase = s.phase;
  stage.classList.toggle('wheel-on', WHEEL_PHASES.has(s.phase) || ['winnerWait', 'winnerSpin', 'winnerResult', 'oracle'].includes(s.phase));
  if (key !== sceneKey || force) {
    sceneKey = key;
    gen++;
    quiet();
    clockTotal = Math.max(1000, net.remaining());
    lastTick = -1;
    build(s, prev);
  } else update(s, prev);
  renderTop(s);
  renderTray(s, prev);
  const mood: Mood | null = ['lobby', 'intro', 'roundIntro', 'tally', 'podium', 'ask'].includes(s.phase) ? 'groove'
    : ['qIntro', 'question'].includes(s.phase) ? 'think'
    : s.phase === 'oracle' ? 'choir'
    : ['place', 'spinWait', 'poll', 'powerPick', 'power'].includes(s.phase) ? 'wheel' : null;
  music(mood);
  if (prev && s.players.length > prev.players.length && s.phase === 'lobby') sfx.join();
  prepareNames(s);
}

const voiced = new Set<string>();
function prepareNames(s: SpState): void {
  for (const p of s.players) if (!voiced.has(p.name)) { voiced.add(p.name); prepareLines(nameLines(p.name)); }
}

function renderTop(s: SpState): void {
  if (s.phase === 'lobby') return void (top.innerHTML = '');
  const where = s.phase === 'podium' ? 'Curtain call'
    : s.phase === 'ask' ? 'Ask the Gyro'
    : s.phase === 'intro' ? 'Welcome'
    : s.phase.startsWith('winner') ? 'The Winner Wheel'
    : s.phase === 'oracle' ? 'The Answer Wheel'
    : `Round ${s.round}${s.final ? ' · Final' : ''}${s.question && ['qIntro', 'question', 'reveal'].includes(s.phase) ? ` · Question ${s.question.no} of 3` : ''}`;
  const pot = WHEEL_PHASES.has(s.phase) ? `<span class="pot">Pot <b>${money(s.pot)}</b></span>` : '';
  const k = `${where}|${s.code}|${pot}`;
  if (top.dataset.k === k) return;
  top.dataset.k = k;
  top.innerHTML = `${logoHtml('small')}<span class="where">${esc(where)}</span><span class="spacer"></span>${pot}<span class="code">Join <b>${esc(s.code)}</b></span>`;
}

function renderTray(s: SpState, prev: SpState | null): void {
  if (s.phase === 'lobby' || s.phase === 'podium') return void (tray.innerHTML = '');
  const showQ = s.phase === 'reveal' || s.phase === 'tally';
  const k = JSON.stringify([s.players.map((p) => [p.id, p.score, p.done, p.connected, p.hand, p.power, p.qpts, p.earned]), s.phase, s.spinner, s.event?.text]);
  if (tray.dataset.k === k) return;
  tray.dataset.k = k;
  tray.innerHTML = s.players.map((p) => {
    const g = s.event?.gains[p.id];
    const was = prev?.players.find((x) => x.id === p.id)?.score ?? p.score;
    return `<div class="tp ${p.done ? 'done' : ''} ${p.connected || p.bot ? '' : 'away'} ${s.spinner === p.id ? 'spinner' : ''} ${p.score >= SP_WIN_SCORE ? 'rich' : ''}" style="--c:${AV_COLORS[p.avatar]}">
      ${avatarHtml(p)}
      <div class="tn">${esc(p.name)}</div>
      <div class="ts" data-from="${was}" data-to="${p.score}">${money(p.score)}</div>
      <div class="th">${slicesHtml(s.phase === 'tally' ? p.earned + 2 : p.hand, AV_COLORS[p.avatar]!)}${p.power ? '<span class="pw">⚡</span>' : ''}</div>
      ${showQ && s.phase === 'reveal' ? `<div class="tq">${p.qpts} pt${p.qpts === 1 ? '' : 's'}</div>` : ''}
      ${g ? `<div class="tg ${g < 0 ? 'neg' : ''}">${g > 0 ? '+' : ''}${money(g)}</div>` : ''}
      ${p.done && ['ask', 'question', 'place'].includes(s.phase) ? '<div class="tick">✓</div>' : ''}
    </div>`;
  }).join('');
  // Roll the scores up.
  tray.querySelectorAll<HTMLElement>('.ts').forEach((el) => {
    const a = Number(el.dataset.from), b = Number(el.dataset.to);
    if (a === b) return;
    const t0 = performance.now();
    const step = () => {
      const x = Math.min(1, (performance.now() - t0) / 900);
      el.textContent = money(a + (b - a) * (1 - (1 - x) ** 3));
      if (x < 1) requestAnimationFrame(step);
    };
    step();
  });
}

function clockHtml(): string {
  return `<div class="clock"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" class="bg"/><circle cx="50" cy="50" r="44" class="fg" id="clk"/></svg><b id="clk-n"></b></div>`;
}

// ------------------------------------------------------------------ scenes

function build(s: SpState, prev: SpState | null): void {
  const g = gen;
  wheelAnim = null;
  switch (s.phase) {
    case 'lobby': return lobby(s);
    case 'ask': {
      scene.innerHTML = `<div class="center"><div class="card ask">
        <div class="kicker">Before we begin</div>
        <h1>Ask the Grand Gyro a question</h1>
        <p>Anything at all. Type it on your phone. Win the game, and he’ll answer it.</p>
        ${clockHtml()}
      </div></div>`;
      void speak(LINE.ask, g);
      return;
    }
    case 'intro': {
      scene.innerHTML = `<div class="center intro"><div class="bigyro">${gyroSvg()}</div>
        <div class="lineup">${s.players.map((p, i) => `<div class="lu" style="--d:${i * 0.35}s">${avatarHtml(p, 'big')}<b>${esc(p.name)}</b></div>`).join('')}</div></div>`;
      sfx.heavenly();
      void speak(LINE.intro, g);
      return;
    }
    case 'roundIntro': {
      scene.innerHTML = `<div class="center"><div class="round-card ${s.final ? 'final' : ''}">
        <div class="kicker">${s.final ? (s.round === 3 ? 'The final round' : 'Sudden spin') : 'Get ready'}</div>
        <h1>Round ${s.round}</h1>
        <p>${s.final ? 'Best on the last question wins the ⚡ Power Slice.' : 'Three questions. Two slices each to start. Earn more by doing best.'}</p>
      </div></div>`;
      sfx.sting();
      void speak(roundLine(s.round), g);
      return;
    }
    case 'qIntro': {
      const q = s.question!;
      scene.innerHTML = `<div class="center"><div class="type-card t-${q.type}">
        <div class="kicker">Question ${q.no} of 3</div>
        <h1>${esc(Q_NAMES[q.type])}</h1>
        <p>${esc(Q_HOW[q.type])}</p>
      </div></div>`;
      sfx.blip();
      void speak(typeLine(q.type), g);
      return;
    }
    case 'question': return question(s, g);
    case 'reveal': return reveal(s, g);
    case 'tally': {
      const total = s.players.reduce((a, p) => a + p.earned, 0);
      scene.innerHTML = `<div class="center"><div class="card tally">
        <h1>Slices this round</h1>
        <div class="tl">${[...s.players].sort((a, b) => b.hand - a.hand).map((p) => `<div class="tlr" style="--c:${AV_COLORS[p.avatar]}">${avatarHtml(p, 'mini')}<b>${esc(p.name)}</b><span class="sl">${slicesHtml(p.hand, AV_COLORS[p.avatar]!)}</span>${p.power ? '<span class="pw big">⚡ Power Slice</span>' : ''}<em>${p.hand}</em></div>`).join('')}</div>
      </div></div>`;
      void speak(total ? LINE.tally : LINE.noSlices, g);
      return;
    }
    case 'place': {
      wheelScene(s, `<div class="side"><div class="card mini"><h2>Place your slices!</h2><p>Tap wedges on your phone. Stack slices to take a bigger share. <b class="gtxt">×2</b> pays double.</p>${clockHtml()}</div><div class="hands" id="hands"></div></div>`);
      updateHands(s);
      void speak(LINE.place, g).then(() => { if (s.players.some((p) => p.power)) void speak(LINE.placePower, g); });
      return;
    }
    case 'spinWait':
    case 'spinning':
    case 'payout': {
      const sp = pl(s, s.spinner);
      const ev = s.phase === 'payout' && s.event ? s.event : null;
      wheelScene(s, `<div class="side">
        <div class="potbox"><div class="lbl">The pot</div><div class="big" id="potn">${money(s.pot)}</div></div>
        <div class="meter"><div class="lbl">Spins this round</div><div class="bar">${Array.from({ length: s.meter.total }, (_, i) => `<i class="${i < s.meter.done ? 'on' : ''} ${i === s.meter.done && s.phase !== 'payout' ? 'now' : ''}"></i>`).join('')}</div></div>
        ${sp && !ev ? `<div class="card mini spinner-card" style="--c:${AV_COLORS[sp.avatar]}">${avatarHtml(sp, 'big')}<h2>${esc(sp.name)}</h2><p>${s.phase === 'spinWait' ? 'Swipe your phone to spin!' : 'Spinning…'}</p></div>` : ''}
        ${ev ? `<div class="card mini ev ev-${ev.kind}"><h2>${esc(ev.text)}</h2><div class="gains">${Object.entries(ev.gains).filter(([, v]) => v).map(([id, v]) => `<span style="--c:${AV_COLORS[pl(s, id)?.avatar ?? 0]}">${nm(s, id)} <b class="${v < 0 ? 'neg' : ''}">${v > 0 ? '+' : ''}${money(v)}</b></span>`).join('')}</div></div>` : ''}
      </div>`, s.phase === 'payout' ? landedWedge(s) : undefined);
      if (s.phase === 'spinWait' && sp) { sfx.blip(); void speak(nameLines(sp.name)[0]!, g); }
      if (s.phase === 'spinning') sfx.whoosh();
      if (ev) {
        ({ paid: sfx.cash, x2: sfx.cash, share: sfx.cash, crowd: sfx.cash, power: sfx.fanfare, skull: sfx.skull, empty: sfx.whomp, info: sfx.blip })[ev.kind]();
        const line = ({ paid: LINE.paid, x2: LINE.x2, share: LINE.share, crowd: LINE.crowd, skull: LINE.skull, power: LINE.power, empty: LINE.empty, info: '' })[ev.kind];
        if (line) void speak(line, g, false);
      }
      return;
    }
    case 'poll': {
      const P = s.poll!;
      wheelScene(s, `<div class="side"><div class="card mini poll"><div class="kicker">Crowd Wedge</div><h2>${esc(P.question)}</h2>
        <div class="opts">${P.options.map((o, i) => `<div class="opt ${P.result === i ? 'win' : ''}" id="po${i}"><span>${esc(o)}</span><b>${Object.values(P.votes).filter((v) => v === i).length}</b></div>`).join('')}</div>
        ${P.result === undefined ? clockHtml() : `<p>${esc(s.event?.text ?? '')}</p>`}</div></div>`);
      void speak(P.result === undefined ? LINE.crowd : LINE.pollDone, g);
      return;
    }
    case 'powerPick':
    case 'power':
    case 'powerResult': return powerScene(s, g);
    case 'winnerWait':
    case 'winnerSpin':
    case 'winnerResult': {
      const W = s.winner!;
      const p = pl(s, W.player)!;
      const res = s.phase === 'winnerResult';
      scene.innerHTML = `<div class="wheelstage winner">
        <div class="wheelbox" id="wb">${slotWheelSvg(W.slots.map((x) => (x === 'win' ? p.name.toUpperCase().slice(0, 9) : '☠')), W.slots.map((x) => (x === 'win' ? AV_COLORS[p.avatar]! : '#14091f')), W.slots.map((x) => (x === 'win' ? '#1a0f2e' : '#f4e9ff')))}</div>
        <div class="side"><div class="card mini" style="--c:${AV_COLORS[p.avatar]}">${avatarHtml(p, 'big')}<div class="kicker">The Winner Wheel</div><h2>${esc(p.name)}</h2>
          <p>${res ? (W.won ? 'WINS SPINNACLE!' : 'Skull! The game goes on.') : `${W.slots.filter((x) => x === 'win').length} of 8 slots win. Swipe to spin!`}</p></div></div>
      </div>`;
      setupWheel('#wb', W.slots.length, W.spin, res ? W.spin?.wedge : undefined);
      if (s.phase === 'winnerWait') { sfx.sting(); void speak(nameLines(p.name)[1]!, g); }
      if (s.phase === 'winnerSpin') sfx.whoosh();
      if (res) {
        if (W.won) { sfx.fanfare(); void speak(LINE.champion, g); } else { sfx.skull(); void speak(LINE.winnerSkull, g); }
      }
      return;
    }
    case 'oracle': return oracleScene(s, g);
    case 'podium': return podium(s, g);
  }
  void prev;
}

function update(s: SpState, prev: SpState | null): void {
  if (s.phase === 'question') updateQuestion(s, prev);
  if (s.phase === 'place') { refreshWheel(s); updateHands(s); }
  if (s.phase === 'poll' && s.poll) s.poll.options.forEach((_, i) => {
    const b = document.querySelector(`#po${i} b`);
    if (b) b.textContent = String(Object.values(s.poll!.votes).filter((v) => v === i).length);
  });
  if (s.phase === 'power') updatePower(s, prev);
  if (s.phase === 'oracle' && s.oracle?.spin && !prev?.oracle?.spin) { setupWheel('#wb', s.oracle.slots.length, s.oracle.spin); sfx.whoosh(); }
  if (s.phase === 'lobby') lobby(s);
}

// ------------------------------------------------------------------ lobby

function lobby(s: SpState): void {
  const k = JSON.stringify([s.players.map((p) => [p.id, p.name, p.avatar, p.vip]), s.config, qr]);
  if (scene.dataset.k === k && scene.querySelector('.lobby')) return;
  scene.dataset.k = k;
  const host = s.players.find((p) => p.vip);
  scene.innerHTML = `<div class="lobby">
    <div class="lobby-l">
      ${logoHtml('big')}
      <div class="joinbox">
        <img src="${qr}" alt="QR code to join"/>
        <div><div class="lbl">Scan, or go to</div><div class="url">${esc(joinUrl.replace(/^https?:\/\//, ''))}</div><div class="lbl">and enter</div><div class="bigcode">${esc(s.code)}</div></div>
      </div>
    </div>
    <div class="lobby-r">
      <div class="bigyro small">${gyroSvg()}</div>
      <h2>${s.players.length ? `${s.players.length} of ${SP_MAX_PLAYERS} players` : 'Waiting for players…'}</h2>
      <div class="plist">${s.players.map((p) => `<div class="lp">${avatarHtml(p)}<b>${esc(p.name)}</b>${p.bot ? '<i>bot</i>' : ''}${p.vip ? '<i class="vip">host</i>' : ''}</div>`).join('')}</div>
      <div class="cfg">
        <div class="grp"><span>Bots</span><button id="c-less">−</button><b>${s.config.bots}</b><button id="c-more">+</button></div>
        <div class="grp"><span>Questions for the Gyro</span><button id="c-own" class="${s.config.ownQuestions ? 'on' : ''}">Players write</button><button id="c-stock" class="${s.config.ownQuestions ? '' : 'on'}">Gyro picks</button></div>
        <button class="btn gold" id="c-start" ${s.players.length >= SP_MIN_PLAYERS ? '' : 'disabled'}>${s.players.length >= SP_MIN_PLAYERS ? 'Everybody’s in!' : `Need ${SP_MIN_PLAYERS}+ players`}</button>
        ${host ? `<p class="small">${esc(host.name)} can also start from their phone.</p>` : ''}
      </div>
    </div>
  </div>`;
  const humans = s.players.filter((p) => !p.bot).length;
  document.getElementById('c-less')!.onclick = () => net.send(SpMsg.Config, { bots: s.config.bots - 1 });
  document.getElementById('c-more')!.onclick = () => net.send(SpMsg.Config, { bots: Math.min(SP_MAX_BOTS, SP_MAX_PLAYERS - humans, s.config.bots + 1) });
  document.getElementById('c-own')!.onclick = () => net.send(SpMsg.Config, { ownQuestions: true });
  document.getElementById('c-stock')!.onclick = () => net.send(SpMsg.Config, { ownQuestions: false });
  document.getElementById('c-start')!.onclick = () => net.send(SpMsg.Start);
  if (!scene.dataset.greeted) { scene.dataset.greeted = '1'; void speak(LINE.lobby, gen); }
}

// ------------------------------------------------------------------ questions

function question(s: SpState, g: number): void {
  const q = s.question!;
  let body = '';
  if (q.type === 'pick') body = `<div class="grid12">${q.options!.map((o) => `<div class="opt">${esc(o)}</div>`).join('')}</div>`;
  if (q.type === 'number') body = `<div class="numq"><div class="qmark">?</div>${q.unit ? `<div class="unit">${esc(q.unit)}</div>` : ''}</div>`;
  if (q.type === 'match') body = `<div class="match"><div class="col">${q.left!.map((x) => `<div class="opt">${esc(x)}</div>`).join('')}</div><div class="mid">⟷</div><div class="col">${q.right!.map((x) => `<div class="opt r">${esc(x)}</div>`).join('')}</div></div>`;
  if (q.type === 'thisthat') body = `<div class="bins"><div class="bin b0">${esc(q.bins![0])}</div><div class="or">or</div><div class="bin b1">${esc(q.bins![1])}</div></div>`;
  if (q.type === 'list' || q.type === 'taste') body = `<div class="misses" id="misses"></div>`;
  if (q.type === 'think') body = `<div class="clues" id="clues"></div>`;
  scene.innerHTML = `<div class="qscene t-${q.type}">
    <div class="qcard"><div class="kicker">${esc(Q_NAMES[q.type])}</div><h1>${esc(q.prompt)}</h1></div>
    <div class="qbody">${body}</div>
    ${clockHtml()}
  </div>`;
  updateQuestion(s, null);
  void speak(q.prompt, g, false);
}

let clueCount = 0;
function updateQuestion(s: SpState, prev: SpState | null): void {
  const q = s.question!;
  if (q.type === 'think') {
    const el = document.getElementById('clues');
    const cl = q.clues ?? [];
    if (el && el.childElementCount !== cl.length) {
      el.innerHTML = cl.map((c, i) => `<div class="clue ${i === cl.length - 1 ? 'new' : ''}"><b>Clue ${i + 1}</b>${esc(c)}</div>`).join('');
      if (cl.length > clueCount && prev) { sfx.blip(); void speak(cl[cl.length - 1]!, gen, false); }
      clueCount = cl.length;
    }
  }
  if (q.type === 'list' || q.type === 'taste') {
    const el = document.getElementById('misses');
    const m = q.misses ?? [];
    if (el && el.childElementCount !== m.length) {
      el.innerHTML = m.map((x, i) => `<span class="miss" style="--r:${((i * 37) % 9) - 4}deg">${esc(x)}</span>`).join('');
      if (prev && (prev.question?.misses?.length ?? 0) < m.length) sfx.buzz();
    }
  }
  if (prev) {
    const nowDone = s.players.filter((p) => p.done && !prev.players.find((x) => x.id === p.id)?.done);
    if (nowDone.length) sfx.plonk();
  }
}

function reveal(s: SpState, g: number): void {
  const q = s.question!;
  const a = q.answer ?? {};
  let body = '';
  const who = (ids: string[]) => ids.map((id) => avatarHtml(pl(s, id) ?? { avatar: 0 }, 'mini')).join('');
  if (q.type === 'pick') body = `<div class="grid12">${q.options!.map((o, i) => `<div class="opt ${a.correct?.includes(i) ? 'right' : 'wrong'}">${esc(o)}</div>`).join('')}</div>`;
  if (q.type === 'number') {
    const gs = Object.entries(a.guesses ?? {}).sort((x, y) => Math.abs(Number(x[1]) - a.value!) - Math.abs(Number(y[1]) - a.value!));
    body = `<div class="numq"><div class="ans">${money(a.value ?? 0)}${q.unit ? ` <small>${esc(q.unit)}</small>` : ''}</div><div class="guesses">${gs.map(([id, v]) => `<span>${who([id])}${nm(s, id)} <b>${money(Number(v))}</b></span>`).join('')}</div></div>`;
  }
  if (q.type === 'match') body = `<div class="pairs">${q.left!.map((l, i) => `<div class="pair"><span>${esc(l)}</span><i>⟷</i><span>${esc(q.right![a.pairs![i]!]!)}</span></div>`).join('')}</div>`;
  if (q.type === 'thisthat') body = `<div class="bins sorted">${[0, 1].map((b) => `<div class="bin b${b}"><h3>${esc(q.bins![b]!)}</h3>${(a.items ?? []).filter((x) => x.bin === b).map((x) => `<span>${esc(x.text)}</span>`).join('')}</div>`).join('')}</div>`;
  if (q.type === 'list' || q.type === 'taste') body = `<div class="alist">${(a.list ?? []).map((x) => `<span class="ai ${x.by.length ? 'got' : ''} ${x.by.length === 1 ? 'solo' : ''}">${esc(x.text)}${who(x.by)}</span>`).join('')}</div>`;
  if (q.type === 'think') body = `<div class="numq"><div class="ans">${esc(a.thing ?? '')}</div><div class="guesses">${Object.entries(a.guesses ?? {}).sort((x, y) => Number(x[1]) - Number(y[1])).map(([id, c]) => `<span>${who([id])}${nm(s, id)} <b>clue ${c}</b></span>`).join('') || '<span>Nobody read the Gyro’s mind.</span>'}</div></div>`;
  scene.innerHTML = `<div class="qscene reveal t-${q.type}">
    <div class="qcard"><div class="kicker">${esc(Q_NAMES[q.type])} · the answer</div><h1>${esc(q.prompt)}</h1></div>
    <div class="qbody">${body}</div>
  </div>`;
  sfx.ding();
  void speak(LINE.timeUp, g);
}

// ------------------------------------------------------------------ the wheel

/** The running animation: a wheel element and the spin it's following. */
let wheelAnim: { rot: SVGGElement; spin?: SpSpin; n: number; still: number; last: number } | null = null;

function landedWedge(s: SpState): number | undefined {
  return wedgeAt(s.angle);
}

function wheelScene(s: SpState, side: string, hi?: number): void {
  scene.innerHTML = `<div class="wheelstage"><div class="wheelbox" id="wb"></div>${side}</div>`;
  refreshWheel(s, hi);
  setupWheel('#wb', s.wheel.length, s.spin, undefined, s.angle);
}

function refreshWheel(s: SpState, hi?: number): void {
  const wb = document.getElementById('wb');
  if (!wb) return;
  const rot = wheelAnim?.rot?.getAttribute('transform');
  wb.innerHTML = wheelSvg(s.wheel, s.players, { hi, hidden: s.power?.kind === 'hide' });
  const r = wb.querySelector<SVGGElement>('.rot');
  if (r && rot) r.setAttribute('transform', rot);
  if (wheelAnim && r) wheelAnim.rot = r;
}

function setupWheel(sel: string, n: number, spin?: SpSpin, hi?: number, still = 0): void {
  const rot = document.querySelector<SVGGElement>(`${sel} .rot`);
  if (!rot) return;
  wheelAnim = { rot, spin, n, still, last: -1 };
  if (hi !== undefined) document.querySelector(`${sel} [data-w="${hi}"]`)?.classList.add('hi');
  const a = spin ? spinAngle(spin, spin.t0 + spin.dur) : still;
  if (!spin) rot.setAttribute('transform', `rotate(${a})`);
}

function animate(): void {
  requestAnimationFrame(animate);
  const A = wheelAnim;
  if (A?.spin && A.rot.isConnected) {
    const a = spinAngle(A.spin, net.serverNow());
    A.rot.setAttribute('transform', `rotate(${a.toFixed(2)})`);
    const w = wedgeAt(a, A.n);
    if (w !== A.last) {
      if (A.last >= 0 && net.serverNow() < A.spin.t0 + A.spin.dur) sfx.peg(0.7);
      A.last = w;
    }
  }
  tickClock();
}
requestAnimationFrame(animate);

function tickClock(): void {
  const el = document.getElementById('clk');
  if (!el) return;
  const rem = net.remaining();
  const x = Math.max(0, Math.min(1, rem / clockTotal));
  el.style.strokeDashoffset = String(276.5 * (1 - x));
  el.classList.toggle('urgent', rem < 5000);
  const n = Math.ceil(rem / 1000);
  const t = document.getElementById('clk-n');
  if (t) t.textContent = String(n);
  if (n !== lastTick) {
    if (lastTick > 0 && n <= 5 && n > 0) sfx.tick(true);
    lastTick = n;
  }
}

function updateHands(s: SpState): void {
  const el = document.getElementById('hands');
  if (!el) return;
  el.innerHTML = s.players.map((p) => `<div class="hand ${p.done ? 'done' : ''}" style="--c:${AV_COLORS[p.avatar]}">${avatarHtml(p, 'mini')}<b>${esc(p.name)}</b><span class="hs">${slicesHtml(p.hand, AV_COLORS[p.avatar]!)}${p.power && !s.wheel.some((w) => w.kind === 'power' && w.owner === p.id) ? '<span class="pw">⚡</span>' : ''}</span>${p.done ? '<i>✓</i>' : ''}</div>`).join('');
}

// ------------------------------------------------------------------ power

function powerScene(s: SpState, g: number): void {
  const P = s.power!;
  const o = pl(s, P.owner)!;
  if (P.kind === 'rainbow' && s.phase === 'power') {
    const rb = P.rainbow!;
    scene.innerHTML = `<div class="wheelstage"><div class="wheelbox" id="wb">${slotWheelSvg(rb.slots.map((id) => pl(s, id)?.name.toUpperCase().slice(0, 9) ?? ''), rb.slots.map((id) => AV_COLORS[pl(s, id)?.avatar ?? 0]!), ['#1a0f2e'])}</div>
      <div class="side"><div class="card mini rainbow"><div class="kicker">Power · ${esc(POWER_NAMES.rainbow)}</div><h2>${esc(o.name)}, spin spin spin!</h2><p>1,000 a landing.</p>${clockHtml()}<div class="hits" id="hits"></div></div></div></div>`;
    setupWheel('#wb', rb.slots.length, rb.spin);
    updatePower(s, null);
    void speak(powerLine('rainbow'), g);
    return;
  }
  let card = '';
  if (s.phase === 'powerPick') card = `<div class="kicker">⚡ Power Slice</div><h2>${esc(o.name)} picks a power</h2><div class="offers">${(P.offers ?? []).map((k) => `<div class="offer"><b>${esc(POWER_NAMES[k])}</b><span>${esc(POWER_HOW[k])}</span></div>`).join('')}</div>${clockHtml()}`;
  if (s.phase === 'power') card = `<div class="kicker">⚡ ${esc(o.name)}’s power</div><h2>${esc(POWER_NAMES[P.kind!])}</h2><p>${esc(POWER_HOW[P.kind!])}</p><div class="pvotes" id="pvotes"></div>${clockHtml()}`;
  if (s.phase === 'powerResult') card = `<div class="kicker">⚡ ${esc(POWER_NAMES[P.kind!])}</div><h2>${esc(P.result ?? '')}</h2><div class="gains">${Object.entries(s.event?.gains ?? {}).filter(([, v]) => v).map(([id, v]) => `<span style="--c:${AV_COLORS[pl(s, id)?.avatar ?? 0]}">${nm(s, id)} <b class="${v < 0 ? 'neg' : ''}">${v > 0 ? '+' : ''}${money(v)}</b></span>`).join('')}</div>`;
  const hi = s.phase === 'powerResult' && P.kind === 'hide' ? P.hidden : undefined;
  wheelScene(s, `<div class="side"><div class="card mini power" style="--c:${AV_COLORS[o.avatar]}">${card}</div></div>`, hi);
  if (s.phase === 'powerPick') { sfx.fanfare(); void speak(LINE.powerPick, g); }
  if (s.phase === 'power') { sfx.sting(); void speak(powerLine(P.kind!), g); updatePower(s, null); }
  if (s.phase === 'powerResult') { sfx.cash(); void speak(P.result ?? '', g); }
}

function updatePower(s: SpState, prev: SpState | null): void {
  const P = s.power;
  if (!P) return;
  if (P.kind === 'rainbow' && P.rainbow) {
    const rb = P.rainbow;
    if (rb.spin && rb.spin !== wheelAnim?.spin && rb.spin.t0 !== prev?.power?.rainbow?.spin?.t0) {
      const r = document.querySelector<SVGGElement>('#wb .rot');
      if (r) { wheelAnim = { rot: r, spin: rb.spin, n: rb.slots.length, still: 0, last: -1 }; sfx.whoosh(); }
    }
    const h = document.getElementById('hits');
    if (h && h.childElementCount !== rb.hits.length) {
      h.innerHTML = rb.hits.map((x) => `<span style="--c:${AV_COLORS[pl(s, x.who)?.avatar ?? 0]}">${nm(s, x.who)} +1,000</span>`).join('');
      sfx.cash();
    }
    return;
  }
  const el = document.getElementById('pvotes');
  if (!el) return;
  const v = P.votes ?? {};
  if (P.kind === 'kingmaker') el.innerHTML = Object.entries(v).map(([id]) => `<span>${nm(s, id)} voted</span>`).join('');
  else if (P.kind === 'hide') el.innerHTML = Object.keys(v).map((id) => `<span>${nm(s, id)} ${id === P.owner ? 'hid' : 'guessed'}</span>`).join('');
  else el.innerHTML = v[P.owner] !== undefined ? `<span>${nm(s, P.owner)} has chosen…</span>` : '';
  if (prev && Object.keys(prev.power?.votes ?? {}).length < Object.keys(v).length) sfx.blip();
}

// ------------------------------------------------------------------ the end

function oracleScene(s: SpState, g: number): void {
  const O = s.oracle!;
  const p = pl(s, O.player)!;
  const fills = ['#e0399a', '#ffd23f', '#2ec4b6', '#ff8a3d', '#7c5cff', '#5fd68a', '#ff7ec6', '#4fc3f7'];
  scene.innerHTML = `<div class="wheelstage oracle">
    <div class="wheelbox" id="wb">${slotWheelSvg(O.slots, fills, ['#1a0f2e'], { face: true })}</div>
    <div class="side"><div class="card mini" style="--c:${AV_COLORS[p.avatar]}">${avatarHtml(p, 'big')}<div class="kicker">${esc(p.name)} asked</div><h2>“${esc(O.question)}”</h2>
      ${O.answer ? `<div class="answer">${esc(O.answer)}</div>` : `<p>${esc(p.name)}, swipe to spin the Answer Wheel!</p>`}</div></div>
  </div>`;
  setupWheel('#wb', O.slots.length, O.spin, O.answer && O.spin ? O.spin.wedge : undefined);
  if (!O.answer) {
    sfx.heavenly();
    void speak(`${p.name} is the champion!`, g).then(() => speak(LINE.oracle, g)).then(() => speak(O.question, g));
  } else {
    sfx.fanfare();
    void speak(`The answer is: ${O.answer.toLowerCase()}.`, g);
  }
}

function podium(s: SpState, g: number): void {
  const ranked = [...s.players].sort((a, b) => b.score - a.score);
  const champ = pl(s, s.champion);
  scene.innerHTML = `<div class="podium">
    <div class="pod-l">
      ${champ ? `<div class="champ" style="--c:${AV_COLORS[champ.avatar]}">${avatarHtml(champ, 'huge')}<div class="kicker">Champion of Spinnacle</div><h1>${esc(champ.name)}</h1>${s.oracle ? `<p>“${esc(s.oracle.question)}” — <b>${esc(s.oracle.answer ?? '')}</b></p>` : ''}</div>` : ''}
      <div class="ranks">${ranked.map((p, i) => `<div class="rk" style="--c:${AV_COLORS[p.avatar]}"><em>${i + 1}</em>${avatarHtml(p, 'mini')}<b>${esc(p.name)}</b><span>${money(p.score)}</span></div>`).join('')}</div>
    </div>
    <div class="pod-r card"><h2>The rest of your questions</h2>${(s.questions ?? []).map((q) => `<div class="bq"><div class="who">${avatarHtml(pl(s, q.player) ?? { avatar: 0 }, 'mini')}${nm(s, q.player)}: “${esc(q.q)}”</div><div class="reply">${esc(q.reply)}</div></div>`).join('')}
      <button class="btn gold" id="again">Play again</button></div>
  </div>`;
  document.getElementById('again')!.onclick = () => net.send(SpMsg.Again);
  sfx.fanfare();
  void speak(LINE.podium, g);
}

landing();
