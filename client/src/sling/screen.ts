import './sling.css';
import QRCode from 'qrcode';
import { SgNet, errText } from './net';
import { Dome, colOf } from './draw';
import { music, onTalking, prepareLines, say, setMuted, isMuted, narratorOn, setNarrator, sfx, startVoice, unlockAudio, type Mood } from './audio';
import { LINE, alienLine, gauntletLine, nameLines, powerLine } from './voice-lines';
import { avatarHtml, esc, hostSvg, livesHtml, logoHtml, money } from './art';
import { ALIENS, GAUNTLETS, LIVES, POWERS, PRIZES, SERIES, nextPrize, type GauntletId } from './game';
import { SG_MAX_BOTS, SG_MAX_PLAYERS, SgMsg, type SgEvent, type SgPlayer, type SgState } from './protocol';
import { publicJoinBase } from '../net/serverUrl';

/**
 * The big screen: the dome itself (canvas), the show's HUD, and the host's title cards between levels.
 */
const app = document.getElementById('app')!;
const net = new SgNet();
const params = new URLSearchParams(location.search);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const BANK_KEY = 'sg:bank';
const bankSaved = () => Number(localStorage.getItem(BANK_KEY) ?? 0) || 0;

let joinUrl = '';
let qr = '';
let sceneKey = '';
let gen = 0;
let lastTick = -1;

app.innerHTML = `<div class="sg-screen"><div class="stage" id="stage">
  <canvas id="cv"></canvas>
  <div class="hud" id="hud"></div>
  <div class="col left" id="colL"></div><div class="col right" id="colR"></div>
  <div class="scene" id="scene"></div>
  <div class="hostbox" id="hostbox">${hostSvg()}<div class="bubble" id="bubble"></div></div>
</div></div>
<div class="corner">
  <button id="b-mute" title="Sound">🔊</button>
  <button id="b-voice" title="Host voice">🗣️</button>
  <button id="b-skip" title="Skip ahead (host)">⏭</button>
  <button id="b-fs" title="Full screen"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>
</div>`;
const stage = document.getElementById('stage')!;
const cv = document.getElementById('cv') as HTMLCanvasElement;
const hud = document.getElementById('hud')!;
const scene = document.getElementById('scene')!;
const colL = document.getElementById('colL')!;
const colR = document.getElementById('colR')!;
const hostbox = document.getElementById('hostbox')!;
const bubble = document.getElementById('bubble')!;
const dome = new Dome(() => net.serverNow());
/** Test hook (?debug): where everything is, for the screenshot harness's aiming phones. */
if (new URLSearchParams(location.search).has('debug')) (window as unknown as { __sg: unknown }).__sg = {
  look: () => {
    const t = net.serverNow() - 110, out: Array<{ k: string; p?: string; x: number; y: number; status?: number; color?: number }> = [];
    for (const v of dome.bodies.values()) {
      if (v.def.k !== 'player' && v.def.k !== 'alien') continue;
      const q = dome.pos(v, t), al = dome.al.get(v.def.id);
      out.push({ k: v.def.k, p: v.def.k === 'player' ? v.def.p : undefined, x: q.x, y: q.y, status: al?.status, color: al?.color });
    }
    return { players: net.state?.players ?? [], bodies: out };
  },
  drop: () => (net as unknown as { room: { connection: { close(): void } } | null }).room?.connection.close(),
};

const HUD_H = 56;
function fit(): void {
  const s = Math.min(innerWidth / 1600, innerHeight / 900);
  stage.style.transform = `translate(-50%, -50%) scale(${s})`;
  const dpr = Math.min(2, (window.devicePixelRatio || 1) * s);
  cv.width = Math.round(1600 * dpr);
  cv.height = Math.round((900 - HUD_H) * dpr);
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
document.getElementById('b-skip')!.onclick = () => net.send(SgMsg.Skip);
document.getElementById('b-fs')!.onclick = () => (document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen?.());
corner();

function toast(msg: string): void {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

onTalking((on) => hostbox.classList.toggle('talk', on));
setInterval(() => { hostbox.classList.add('blink'); setTimeout(() => hostbox.classList.remove('blink'), 160); }, 3300);

async function speak(text: string, g = gen, caption = true): Promise<void> {
  if (g !== gen) return;
  if (caption) { bubble.textContent = text; bubble.classList.add('on'); }
  await say(text);
  if (g === gen) await wait(narratorOn() && !isMuted() ? 200 : Math.min(3500, 800 + text.length * 30));
}
const quiet = () => bubble.classList.remove('on');

// ------------------------------------------------------------------ landing / connect

function landing(err = ''): void {
  sceneKey = '';
  gen++;
  music(null);
  hud.innerHTML = '';
  colL.innerHTML = colR.innerHTML = '';
  stage.dataset.phase = 'landing';
  dome.bodies.clear();
  quiet();
  const watch = (params.get('code') ?? '').toUpperCase();
  scene.innerHTML = `<div class="center landing"><div>
    ${logoHtml('big')}
    <p>You’ve been abducted onto the galaxy’s most violent game show. Everyone’s a human slingshot: drag back on your phone, let go, and fling yourself into the aliens. Survive three gauntlets on three lives.</p>
    <div class="row">
      ${watch ? `<button class="btn hot" id="go-watch">Show game ${esc(watch)} here</button>` : ''}
      <button class="btn" id="go-host">Host a show on this screen</button>
      <a class="btn ghost" href="/slingularity/play/">Just play on this device</a>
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
  scene.innerHTML = `<div class="center">${logoHtml('big')}</div>`;
  try {
    [joinUrl] = await Promise.all([resolveJoinUrl(), connect()]);
    net.send(SgMsg.Bank, { total: bankSaved() });
    qr = await QRCode.toDataURL(`${joinUrl}?code=${net.state?.code ?? net.room?.roomId ?? ''}`, { margin: 1, width: 300, color: { dark: '#12052e', light: '#f4f0ff' } });
    if (net.state) render(net.state, null, true);
    sfx.join();
  } catch (e) {
    landing(errText(e));
  }
}

net.onState = (s, prev) => { lastCode = s.code; render(s, prev); };
net.onBodies = (b) => dome.bodiesMsg(b, net.serverNow());
net.onSnap = (m) => dome.snap(m);
net.onError = (m) => toast(m);
/** A network blip shouldn't end the show: rejoin the same room as its screen for a while. */
let lastCode = '';
net.onClosed = (code) => {
  const room = lastCode;
  if (!room || code === 4000 || code === 4002) return landing('Lost the connection to the game server.');
  void (async () => {
    toast('Reconnecting to the dome…');
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, i ? 1500 : 300));
      try { await net.join(room, { role: 'screen' }); if (net.state) render(net.state, null, true); return; } catch { /* keep trying */ }
    }
    landing('Lost the connection to the game server.');
  })();
};

async function resolveJoinUrl(): Promise<string> {
  const path = '/slingularity/play/';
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

// ------------------------------------------------------------------ events → sound + voice

dome.onEvent = (e: SgEvent) => {
  switch (e.k) {
    case 'fling': sfx.fling(); break;
    case 'hit': sfx.hit(e.f); break;
    case 'kill': sfx.kill(); break;
    case 'boom': sfx.boom(Math.min(1.4, e.r / 2.4)); break;
    case 'ko': { sfx.ko(); const p = net.state?.players.find((x) => x.id === e.p); if (p) void say(`${p.name} is floating! Somebody bump them!`); break; }
    case 'revive': sfx.revive(); break;
    case 'grab': sfx.grab(); void say(powerLine(e.power)); break;
    case 'tele': sfx.tele(); break;
    case 'port': sfx.port(); break;
    case 'bounce': sfx.bounce(); break;
    case 'nope': sfx.nope(); break;
    case 'heal': sfx.heal(); break;
    case 'hurt': sfx.hurt(); break;
  }
};

// ------------------------------------------------------------------ render

const gName = (s: SgState) => (s.series ? GAUNTLETS[s.series[s.gi]!] : null);

function render(s: SgState, prev: SgState | null, force = false): void {
  if (!joinUrl) return;
  dome.players = s.players;
  dome.aims = s.aims;
  dome.prism = s.power?.kind === 'prism';
  dome.shield = s.power?.kind === 'shield';
  stage.dataset.phase = s.phase;
  const key = `${s.phase}|${s.gi}|${s.level}|${s.series?.join() ?? ''}`;
  if (key !== sceneKey || force) {
    sceneKey = key;
    gen++;
    quiet();
    lastTick = -1;
    build(s, prev);
  } else update(s);
  renderHud(s);
  renderCols(s);
  const mood: Mood | null = s.phase === 'results' ? 'results' : ['play', 'intro'].includes(s.phase) ? (s.lives <= 1 ? 'tense' : 'battle') : 'lobby';
  music(mood);
  if (prev && s.players.length > prev.players.length && s.phase === 'lobby') sfx.join();
  if (s.results && s.bank > bankSaved()) localStorage.setItem(BANK_KEY, String(s.bank));
  for (const p of s.players) if (!voiced.has(p.name)) { voiced.add(p.name); prepareLines(nameLines(p.name)); }
}
const voiced = new Set<string>();

function renderHud(s: SgState): void {
  const g = gName(s);
  const inGame = !!g && !['lobby', 'select', 'results'].includes(s.phase);
  const pw = s.power;
  const k = JSON.stringify([s.phase, s.code, g?.id, s.level, s.lives, s.aliensLeft, pw?.kind, inGame]);
  if (hud.dataset.k !== k) {
    hud.dataset.k = k;
    hud.innerHTML = `${logoHtml('small')}
      ${inGame ? `<span class="gname">${esc(g!.name)}</span><span class="lvl">Level <b>${s.level + 1}</b>/4</span><span class="lives">${livesHtml(s.lives, LIVES)}</span>
        ${s.phase === 'play' ? `<span class="left">👾 <b>${s.aliensLeft}</b></span>` : ''}` : ''}
      <span class="spacer"></span>
      ${pw ? `<span class="power" style="--pc:${POWERS[pw.kind].col}"><b>${POWERS[pw.kind].icon} ${esc(POWERS[pw.kind].name)}</b><i id="pbar"></i></span>` : ''}
      <span class="code">Join <b>${esc(s.code)}</b></span>`;
  }
}

function renderCols(s: SgState): void {
  const show = !['lobby', 'select', 'results'].includes(s.phase);
  const k = JSON.stringify([show, s.players.map((p) => [p.id, p.hp, p.ko, p.ready, p.stunned, p.score, p.connected])]);
  if (colL.dataset.k === k) return;
  colL.dataset.k = k;
  if (!show) { colL.innerHTML = colR.innerHTML = ''; return; }
  const chip = (p: SgPlayer) => `<div class="pchip ${p.ko ? 'ko' : ''} ${!p.connected && !p.bot ? 'away' : ''}" style="--pc:${colOf(p.color)}">
    ${avatarHtml(p.color, '', p.ko)}<b>${esc(p.name)}</b>
    <div class="hp"><i style="width:${p.hp}%"></i></div>
    <small>${p.ko ? 'FLOATING' : p.stunned ? 'STUNNED' : money(p.score)}</small></div>`;
  colL.innerHTML = s.players.filter((_, i) => i % 2 === 0).map(chip).join('');
  colR.innerHTML = s.players.filter((_, i) => i % 2 === 1).map(chip).join('');
}

let lastFrame = performance.now();
function frame(): void {
  requestAnimationFrame(frame);
  const nowT = performance.now();
  const dt = Math.min(0.05, (nowT - lastFrame) / 1000);
  lastFrame = nowT;
  const s = net.state;
  const c = cv.getContext('2d')!;
  const dpr = cv.width / 1600;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  dome.draw(c, 1600, 900 - HUD_H, dt);
  if (!s) return;
  const pb = document.getElementById('pbar');
  if (pb && s.power) pb.style.width = `${Math.max(0, Math.min(100, ((s.power.until - net.serverNow()) / 10000) * 100))}%`;
  const left = net.remaining();
  const sec = Math.ceil(left / 1000);
  const cd = document.getElementById('countdown');
  if (cd && s.phase === 'intro') cd.textContent = sec <= 3 && sec > 0 ? String(sec) : '';
  if (s.phase === 'intro' && sec !== lastTick && sec <= 3 && sec > 0) { lastTick = sec; sfx.tick(sec === 1); }
}
requestAnimationFrame(frame);

// ------------------------------------------------------------------ scenes

function build(s: SgState, prev: SgState | null): void {
  const g = gen;
  const G = gName(s);
  switch (s.phase) {
    case 'lobby': return lobby(s);
    case 'select': return select(s, prev);
    case 'gauntlet': {
      const id = s.series![s.gi]!;
      scene.innerHTML = `<div class="card gauntlet"><small>${id === 'tutorial' ? 'Training' : `Gauntlet ${s.gi + 1} of ${s.series!.length}`}</small><h1 class="${id}">${esc(G!.name)}</h1>
        <div class="series">${s.series!.map((x, i) => `<span class="${i < s.gi ? 'done' : i === s.gi ? 'now' : ''}">${esc(GAUNTLETS[x].name)}</span>`).join('<em>›</em>')}</div>
        <div class="lv">${livesHtml(s.lives, LIVES)}<span>${s.lives} ${s.lives === 1 ? 'life' : 'lives'} left</span></div></div>`;
      sfx.sting(true);
      void (async () => { await speak(gauntletLine(id), g); if (id === 'tutorial') await speak(LINE.tutorialStart, g); })();
      return;
    }
    case 'intro': {
      const tip = s.tip ? `<p class="tip">${esc(s.tip)}</p>` : '';
      const fresh = (s.newAliens ?? []).filter((k) => k !== 'glopling');
      scene.innerHTML = `<div class="card intro"><small>${esc(G!.name)}</small><h1>Level ${s.level + 1}</h1>${tip}
        ${fresh.length ? `<div class="newal"><div class="nh">New alien${fresh.length > 1 ? 's' : ''}!</div>${fresh.map((k) => `<div class="al"><canvas data-k="${k}" width="160" height="160"></canvas><div><b>${esc(ALIENS[k].name)}</b><span>${esc(ALIENS[k].blurb)}</span></div></div>`).join('')}</div>` : ''}
        <div class="countdown" id="countdown"></div></div>`;
      scene.querySelectorAll<HTMLCanvasElement>('canvas[data-k]').forEach((c) => dome.icon(c, c.dataset.k as never));
      void (async () => {
        await speak(LINE.level[s.level] ?? '', g);
        for (const k of fresh) await speak(alienLine(k), g);
      })();
      return;
    }
    case 'play':
      scene.innerHTML = s.tip ? `<div class="tipbar">${esc(s.tip)}</div>` : '';
      return;
    case 'clear': case 'fail': {
      const le = s.levelEnd!;
      const floating = le.floating.map((id) => s.players.find((p) => p.id === id)?.name ?? '?');
      scene.innerHTML = `<div class="banner ${s.phase}"><h1>${s.phase === 'clear' ? 'LEVEL CLEAR!' : 'EVERYONE’S FLOATING!'}</h1>
        ${le.cleared ? `<div class="bonus">Team bonus <b>+${money(le.bonus)}</b> each</div>` : ''}
        ${le.livesLost ? `<div class="lost">−${le.livesLost} ${le.livesLost === 1 ? 'life' : 'lives'}${floating.length ? ` · still floating: ${esc(floating.join(', '))}` : ''}</div>` : ''}
        <div class="lv">${livesHtml(s.lives, LIVES)}</div></div>`;
      sfx.sting(s.phase === 'clear' && !le.livesLost);
      void speak(s.phase === 'fail' ? LINE.fail : le.livesLost ? LINE.clearKo : LINE.clear, g);
      return;
    }
    case 'gauntletEnd':
      scene.innerHTML = `<div class="banner clear"><h1>GAUNTLET SURVIVED!</h1><div class="bonus">${esc(G!.name)} is behind you.</div><div class="lv">${livesHtml(s.lives, LIVES)}</div></div>`;
      sfx.fanfare();
      void speak(LINE.gauntletEnd, g);
      return;
    case 'over':
      scene.innerHTML = `<div class="banner fail"><h1>GAME OVER</h1><div class="lost">Out of lives in ${esc(G?.name ?? '')}, level ${s.level + 1}.</div></div>`;
      sfx.sting(false);
      void speak(LINE.over, g);
      return;
    case 'results': return results(s, g);
  }
}

function update(s: SgState): void {
  if (s.phase === 'lobby') lobby(s);
  if (s.phase === 'select') select(s, null);
}

function lobby(s: SgState): void {
  const seats = Array.from({ length: SG_MAX_PLAYERS }, (_, i) => s.players[i]);
  const humans = s.players.filter((p) => !p.bot).length;
  const k = JSON.stringify([s.players.map((p) => [p.id, p.name, p.color, p.vip, p.connected]), s.config]);
  if (scene.dataset.k === k && scene.querySelector('.lobby')) return;
  scene.dataset.k = k;
  scene.innerHTML = `<div class="lobby">
    <div class="joinbox panel">
      <div class="jl">Beam aboard at</div><div class="url">${esc(joinUrl.replace(/^https?:\/\//, ''))}</div>
      <div class="jrow"><img class="qr" src="${qr}" alt=""/><div><div class="jl">Room code</div><div class="bigcode">${esc(s.code)}</div></div></div>
    </div>
    <div class="seats">${seats.map((p, i) => p ? `<div class="seat in" style="--pc:${colOf(p.color)};--i:${i}">${avatarHtml(p.color)}<b>${esc(p.name)}</b>${p.vip ? '<span class="crown">★</span>' : ''}${p.bot ? '<span class="tag">bot</span>' : ''}</div>` : `<div class="seat empty"><span>${i + 1}</span></div>`).join('')}</div>
    <div class="ctl">
      <div class="grp"><span>Bots</span><button id="b-less">−</button><b>${s.config.bots}</b><button id="b-more">+</button></div>
      <div class="grp"><span>Prizes</span><button id="b-prog" class="${s.config.all ? '' : 'on'}">Earn them</button><button id="b-all" class="${s.config.all ? 'on' : ''}">All unlocked</button></div>
      <button class="btn hot" id="b-start" ${s.players.length ? '' : 'disabled'}>${s.players.length ? 'Enter the dome' : 'Waiting for players…'}</button>
    </div>
  </div>`;
  const cfg = (c: Partial<SgState['config']>) => net.send(SgMsg.Config, c);
  document.getElementById('b-less')!.onclick = () => cfg({ bots: s.config.bots - 1 });
  document.getElementById('b-more')!.onclick = () => cfg({ bots: Math.min(SG_MAX_BOTS, SG_MAX_PLAYERS - humans, s.config.bots + 1) });
  document.getElementById('b-prog')!.onclick = () => cfg({ all: false });
  document.getElementById('b-all')!.onclick = () => cfg({ all: true });
  document.getElementById('b-start')!.onclick = () => { unlockAudio(); net.send(SgMsg.Start); };
  if (!greeted) { greeted = true; void speak(LINE.lobby); }
}
let greeted = false;

const ORDER: GauntletId[] = ['tutorial', 'easy', 'medium', 'hard', 'insane', 'madness', 'hell'];

function prizeMeter(bank: number): string {
  const nx = nextPrize(bank);
  const prev = [...PRIZES].reverse().find((p) => p.at <= bank)?.at ?? 0;
  if (!nx) return `<div class="meter"><span>All 13 prizes won! Bank: <b>${money(bank)}</b></span><div class="bar"><i style="width:100%"></i></div></div>`;
  const f = (bank - prev) / (nx.at - prev);
  return `<div class="meter"><span>Bank <b>${money(bank)}</b> · next prize at ${money(nx.at)}: <b>${esc(nx.name)}</b></span><div class="bar"><i style="width:${Math.max(2, f * 100)}%"></i></div></div>`;
}

function select(s: SgState, _prev: SgState | null): void {
  const k = JSON.stringify([s.unlocks, s.bank, s.config.all]);
  if (scene.dataset.k === k && scene.querySelector('.select')) return;
  scene.dataset.k = k;
  const price = (id: GauntletId) => PRIZES.find((p) => p.k === 'gauntlet' && p.id === id)?.at;
  scene.innerHTML = `<div class="select panel"><h2>Choose a gauntlet</h2>
    <div class="gl">${ORDER.map((id) => {
      const G = GAUNTLETS[id];
      const open = s.unlocks.gauntlets.includes(id);
      const why = id === 'hell' ? 'Survive Utter Madness in a series that began Insane' : `Unlocks at ${money(price(id) ?? 0)}`;
      return `<button class="gcard ${id} ${open ? '' : 'locked'}" data-g="${id}" ${open ? '' : 'disabled'}><b>${esc(G.name)}</b>
        <small>${open ? (id === 'tutorial' ? 'Learn the ropes · 4 levels' : SERIES[id].map((x) => GAUNTLETS[x].name).join(' → ')) : '🔒 ' + esc(why)}</small>
        ${open && id !== 'tutorial' ? `<em>×${G.mult} Gloobits</em>` : ''}</button>`;
    }).join('')}</div>
    ${prizeMeter(s.bank)}
    <p class="hint">The host picks on their phone (or click here).</p></div>`;
  scene.querySelectorAll<HTMLButtonElement>('.gcard:not(.locked)').forEach((b) => (b.onclick = () => net.send(SgMsg.Pick, { g: b.dataset.g })));
  void speak(LINE.select);
}

function results(s: SgState, g: number): void {
  const r = s.results!;
  const ranked = [...s.players].sort((a, b) => b.score - a.score);
  const P = (id: string) => s.players.find((p) => p.id === id);
  scene.innerHTML = `<div class="results panel">
    <h1 class="${r.won ? 'won' : 'lost'}">${r.won ? (s.series?.length === 1 ? 'TUTORIAL COMPLETE!' : 'SERIES SURVIVED!') : 'THE DOME WINS'}</h1>
    <table><thead><tr><th></th><th>Contestant</th><th>Gloobits</th><th>Kills</th><th>Revives</th><th>KOs</th><th>Damage</th><th>Flings</th></tr></thead>
    <tbody>${ranked.map((p, i) => `<tr style="--pc:${colOf(p.color)};--i:${i}"><td>${avatarHtml(p.color, 'mini')}</td><td><b>${esc(p.name)}</b></td><td class="g">${money(p.score)}</td><td>${p.stats.kills}</td><td>${p.stats.revives}</td><td>${p.stats.kos}</td><td>${p.stats.dmg}</td><td>${p.stats.flings}</td></tr>`).join('')}</tbody></table>
    <div class="awards">${r.awards.map((a, i) => { const p = P(a.id); return `<div class="award" style="--pc:${colOf(p?.color ?? 0)};--i:${i}">${avatarHtml(p?.color ?? 0, 'mini')}<div><b>${esc(a.title)}</b><span>${esc(p?.name ?? '')} · ${esc(a.why)}</span></div></div>`; }).join('')}</div>
    <div class="earned">Team total <b>+${money(r.earned)}</b></div>
    ${r.prizes.length ? `<div class="prizes">${r.prizes.map((p) => `<div class="prize">🏆 PRIZE WON: <b>${esc(p)}</b></div>`).join('')}</div>` : ''}
    ${prizeMeter(s.bank)}
    <div class="row"><button class="btn hot" id="b-again">Play again</button></div>
  </div>`;
  document.getElementById('b-again')!.onclick = () => net.send(SgMsg.Again);
  sfx.fanfare();
  void (async () => {
    await speak(r.won ? (s.series?.length === 1 ? LINE.tutorialDone : LINE.won) : LINE.results, g);
    if (r.prizes.length) { sfx.grab(); await speak(LINE.prize, g); }
    if (ranked[0] && ranked[0].score > 0) await speak(`${ranked[0].name} is the crowd favourite!`, g);
  })();
}

landing();
