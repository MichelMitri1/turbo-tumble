import * as THREE from 'three';
import './live.css';
import { FpsAudio } from '../fps/audio';
import { WEAPON, type WeaponDef } from '../fps/sim/weapons';
import type { VMState } from '../fps/render/viewmodel';
import { ArWorld, BotSim, loadModels } from './ar';
import { LfNet, errText } from './net';
import {
  EMP_MS, GUN_LADDER, LF_PRIMARIES, LF_SECONDARIES, LfMsg, MODES, NADE, RESPAWN_TIMES, STREAKS, TEAMS, TIME_LIMITS, UAV_MS, hostile, sideKey,
  type LfEv, type LfMode, type LfPlayer, type LfState, type Streak,
} from './protocol';
import { Motion, Orientation, keepAwake, requestMotion } from './sensors';
import { Vision, personAt, type Person } from './vision';
import { VisionHost } from './vision-host';

/**
 * The phone: join → arm up (camera + motion) → scan your colours → lobby → the fight, in AR.
 */
const net = new LfNet();
const audio = new FpsAudio();
const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
let code = (params.get('code') ?? '').toUpperCase().slice(0, 4);
let name = localStorage.getItem('lf:name') ?? localStorage.getItem('party:name') ?? '';
let error = '';
let view = '';
let armed = false;
let busy = false;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;
const st = () => net.state;
const me = (): LfPlayer | undefined => st()?.players.find((p) => p.id === net.you?.id);
const pl = (id: string | undefined) => st()?.players.find((p) => p.id === id);
const nameOf = (id: string | undefined) => pl(id)?.name ?? '?';
/** The camera's field of view along its long side (deg); adjustable in the lobby. */
let camFov = Number(localStorage.getItem('lf:fov')) || 64;

// ------------------------------------------------------------------ connection

net.onState = (s, prev) => {
  if (s.phase !== prev?.phase) onPhase(s, prev);
  draw();
};
net.onYou = () => draw();
net.onEv = (e) => onEvent(e);
net.onError = (m) => toast(m);
net.onClosed = (c, reason) => {
  stopGame();
  if (c >= 4000 && c <= 4003) { error = reason ?? 'Disconnected.'; sessionStorage.removeItem('lf:seat'); view = ''; draw(); return; }
  void reconnect();
};

async function reconnect(): Promise<void> {
  const seat = JSON.parse(sessionStorage.getItem('lf:seat') ?? 'null') as { code: string; name: string } | null;
  if (!seat) { view = ''; draw(); return; }
  for (let i = 0; i < 20 && !net.room; i++) {
    try { await net.join(seat.code, { role: 'player', name: seat.name }); break; } catch (e) {
      const m = errText(e);
      if (/No match/.test(m)) { error = m; sessionStorage.removeItem('lf:seat'); break; }
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  view = '';
  draw();
}

async function connect(how: 'join' | 'create' | 'train'): Promise<void> {
  if (busy) return;
  name = ($<HTMLInputElement>('j-name')?.value ?? name).trim().slice(0, 14);
  code = ($<HTMLInputElement>('j-code')?.value ?? code).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  if (!name) { error = 'Pick a callsign.'; return draw(true); }
  if (how === 'join' && code.length !== 4) { error = 'The room code has 4 letters. It’s on the big screen.'; return draw(true); }
  busy = true;
  error = '';
  audio.unlock();
  try {
    if (how === 'join') await net.join(code, { role: 'player', name });
    else await net.create({ role: 'player', name });
    localStorage.setItem('lf:name', name);
    localStorage.setItem('party:name', name);
    sessionStorage.setItem('lf:seat', JSON.stringify({ code: net.room!.roomId, name }));
    if (how === 'train') {
      net.send(LfMsg.Config, { mode: 'ffa', bots: 3 });
      training = true;
    }
  } catch (e) {
    error = errText(e);
  }
  busy = false;
  draw(true);
}
let training = false;

// ------------------------------------------------------------------ views

function draw(force = false): void {
  const s = st();
  let key: string;
  if (!net.room || !s) key = 'join';
  else if (!armed) key = 'arm';
  else if (!me()?.ready && !scanSkipped) key = 'scan';
  else if (s.phase === 'lobby') key = 'lobby';
  else if (s.phase === 'end') key = 'end';
  else key = 'game';
  if (key !== view || force) {
    if (view === 'scan' && key !== 'scan') stopScan();
    if (view === 'game' && key !== 'game') stopGame();
    view = key;
    document.body.dataset.view = key;
    if (key === 'join') joinView();
    else if (key === 'arm') armView();
    else if (key === 'scan') void scanView();
    else if (key === 'lobby') lobbyView();
    else if (key === 'end') endView();
    else void gameView();
    return;
  }
  if (key === 'lobby') lobbyUpdate();
  if (key === 'game') hudSlow();
  if (key === 'end') endView();
}

/** iPhone Safari keeps its bars (and, sideways, its tab strip) on screen; a Home Screen app has none. */
function safariTip(): string {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = (navigator as unknown as { standalone?: boolean }).standalone || matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
  if (!ios || standalone) return '';
  return `<p class="tip">📲 <b>Full screen:</b> tap Share → <b>Add to Home Screen</b>, then play from that icon (no Safari bars or tabs). Or just play upright.</p>`;
}

function joinView(): void {
  app.innerHTML = `<div class="page join">
    <div class="logo">LIVE<b>FIRE</b></div>
    <p class="tag">Your phone is the gun. The room is the map.</p>
    <label>Room code<input id="j-code" maxlength="4" autocomplete="off" autocapitalize="characters" value="${esc(code)}" placeholder="ABCD"/></label>
    <label>Callsign<input id="j-name" maxlength="14" autocomplete="nickname" value="${esc(name)}" placeholder="Name"/></label>
    ${error ? `<div class="err">${esc(error)}</div>` : ''}
    <button class="btn big" id="j-go">Join match</button>
    <div class="row2"><button class="btn ghost" id="j-new">Host from this phone</button><button class="btn ghost" id="j-train">Training vs bots</button></div>
    ${safariTip()}
    <p class="foot">Got a TV or laptop? Open <b>${esc(location.host)}/live-fire</b> on it for the scoreboard and killcams.</p>
  </div>`;
  $('j-go')!.onclick = () => void connect('join');
  $('j-new')!.onclick = () => void connect('create');
  $('j-train')!.onclick = () => void connect('train');
  if (code.length === 4 && !name) $('j-name')!.focus();
}

function armView(): void {
  app.innerHTML = `<div class="page arm">
    <div class="logo small">LIVE<b>FIRE</b></div>
    <h2>Arm up</h2>
    <ul class="how">
      <li><b>Camera</b> is your sight: anyone in your crosshair when you fire gets hit.</li>
      <li><b>Motion</b> aims the AR layer and counts your steps: when a grenade lands on you, <b>run</b>.</li>
      <li>Play with the <b>volume up</b>: enemies hear your gun, and a UAV makes your phone ping.</li>
    </ul>
    ${error ? `<div class="err">${esc(error)}</div>` : ''}
    ${window.isSecureContext ? '' : '<div class="err">This page isn’t https, so the camera won’t open. Scan the QR code on the big screen.</div>'}
    <button class="btn big" id="a-go">Allow camera + motion</button>
  </div>`;
  $('a-go')!.onclick = async () => {
    audio.unlock();
    unlockBeep();
    const m = await requestMotion();
    if (m) { error = m; return armView(); }
    orient.start();
    motion.start();
    void keepAwake();
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      s.getTracks().forEach((t) => t.stop());
    } catch (e) {
      error = `Camera: ${(e as Error).message}`;
      return armView();
    }
    error = '';
    armed = true;
    // Warm up the heavy stuff while we scan / wait.
    void loadModels().then(() => (modelsReady = true));
    void vision.init().then(() => draw());
    draw();
  };
}

// ------------------------------------------------------------------ colour scan

let scanStream: MediaStream | null = null;
let scanLoop = 0;
let scanSkipped = false;
const scanVision = new Vision();

async function scanView(): Promise<void> {
  app.innerHTML = `<div class="page scan">
    <h2>Scan your colours</h2>
    <p class="lead">Hold the phone out at arm’s length so it sees your <b>shirt</b>. This is how other phones know it’s you they hit.</p>
    <div class="selfie"><video id="s-vid" playsinline muted autoplay></video><div class="guide"></div><div class="sbar"><i id="s-prog"></i></div></div>
    <div id="s-out" class="sout">Looking for you…</div>
    <div class="row2"><button class="btn" id="s-ok" disabled>Use these colours</button><button class="btn ghost" id="s-again">Scan again</button></div>
    ${training ? '<button class="btn ghost small" id="s-skip">Skip (training only)</button>' : ''}
  </div>`;
  const skip = $('s-skip');
  if (skip) skip.onclick = () => { scanSkipped = true; draw(); };
  let samples: Array<{ sig: number[]; swatch: string[] }> = [];
  let result: { sig: number[]; swatch: string[] } | null = null;
  const out = $('s-out')!, prog = $('s-prog')!, ok = $<HTMLButtonElement>('s-ok')!;
  $('s-again')!.onclick = () => { samples = []; result = null; ok.disabled = true; out.textContent = 'Looking for you…'; };
  ok.onclick = () => {
    if (!result) return;
    net.send(LfMsg.Sig, result);
    stopScan();
  };
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
  } catch (e) {
    out.textContent = `Camera: ${(e as Error).message}`;
    return;
  }
  const v = $<HTMLVideoElement>('s-vid');
  // Skipped (or left) while the camera was opening.
  if (!v || view !== 'scan') return stopScan();
  v.srcObject = scanStream;
  await v.play().catch(() => undefined);
  await scanVision.initPose();
  let last = 0;
  const tick = (t: number) => {
    scanLoop = requestAnimationFrame(tick);
    if (result || t - last < 120 || !scanVision.grab(v, 1, 320)) return;
    last = t;
    const lm = scanVision.detectPose();
    const s = scanVision.sample({ box: { x: 0, y: 0, w: 1, h: 1 }, lm }, true);
    if (!s || !lm) { out.textContent = 'Looking for you… (step back so your shoulders show)'; return; }
    samples.push(s);
    prog.style.width = `${Math.min(100, samples.length * 12.5)}%`;
    if (samples.length >= 8) {
      const sig = samples[0]!.sig.map((_, i) => samples.reduce((a, x) => a + x.sig[i]!, 0) / samples.length);
      result = { sig, swatch: samples[samples.length - 1]!.swatch };
      out.innerHTML = `Got you: ${result.swatch.map((c) => `<span class="sw" style="background:${c}"></span>`).join('')}`;
      ok.disabled = false;
    }
  };
  scanLoop = requestAnimationFrame(tick);
}

function stopScan(): void {
  cancelAnimationFrame(scanLoop);
  scanStream?.getTracks().forEach((t) => t.stop());
  scanStream = null;
}

// ------------------------------------------------------------------ lobby

function lobbyView(): void {
  app.innerHTML = `<div class="page lobby">
    <div class="lhead"><div class="logo small">LIVE<b>FIRE</b></div><div class="code">Room <b>${esc(st()!.code)}</b></div></div>
    <div id="l-body"></div>
  </div>`;
  lobbyUpdate();
}

function lobbyUpdate(): void {
  const s = st(), m = me();
  const body = $('l-body');
  if (!s || !body) return;
  const cfg = s.config;
  const teams = MODES[cfg.mode].teams;
  const host = !!m?.host;
  const you = net.you;
  const chip = (p: LfPlayer) => `<div class="pchip ${p.bot ? 'bot' : ''}${p.id === m?.id ? ' me' : ''}" style="--tc:${teams ? TEAMS[p.team].color : '#e8e8e8'}">
      <span class="sws">${(p.swatch ?? []).map((c) => `<i style="background:${c}"></i>`).join('') || (p.bot ? '<i class="botsw">🤖</i>' : '<i class="none">?</i>')}</span>${esc(p.name)}${p.host ? ' ★' : ''}</div>`;
  const humans = s.players;
  const roster = teams
    ? [0, 1].map((t) => `<div class="tcol" style="--tc:${TEAMS[t]!.color}"><h3>${TEAMS[t]!.name}</h3>${humans.filter((p) => p.team === t).map(chip).join('')}
        ${m && m.team !== t ? `<button class="btn ghost small" data-team="${t}">Join ${TEAMS[t]!.name}</button>` : ''}</div>`).join('')
    : `<div class="tcol wide">${humans.map(chip).join('')}</div>`;
  const gun = (id: string, cur: string | undefined, kind: string) => `<button class="gun ${id === cur ? 'on' : ''}" data-${kind}="${id}">${esc(WEAPON[id]!.name)}<small>${WEAPON[id]!.cls.toUpperCase()}</small></button>`;
  const opt = (k: string, vals: Array<string | number>, cur: string | number, label: (v: string | number) => string) =>
    `<div class="opt"><span>${k}</span>${vals.map((v) => `<button class="seg ${v === cur ? 'on' : ''}" data-cfg="${k}" data-v="${v}" ${host ? '' : 'disabled'}>${label(v)}</button>`).join('')}</div>`;
  body.innerHTML = `
    <div class="mode"><b>${MODES[cfg.mode].name}</b> · ${cfg.mode === 'gun' ? `${GUN_LADDER.length} guns` : `${cfg.limit} kills`} · ${cfg.minutes} min</div>
    <div class="roster">${roster}</div>
    ${cfg.mode !== 'gun' ? `<h4>Loadout</h4><div class="guns">${LF_PRIMARIES.map((g) => gun(g, you?.primary, 'pri')).join('')}</div>
    <div class="guns sec">${LF_SECONDARIES.map((g) => gun(g, you?.secondary, 'sec')).join('')}</div>` : ''}
    <details class="settings" ${host ? 'open' : ''}><summary>Match settings${host ? '' : ' (host)'}</summary>
      ${opt('Mode', Object.keys(MODES), cfg.mode, (v) => MODES[v as LfMode].short)}
      ${cfg.mode !== 'gun' ? opt('Kills', MODES[cfg.mode].limits, cfg.limit, (v) => String(v)) : ''}
      ${opt('Minutes', TIME_LIMITS, cfg.minutes, (v) => String(v))}
      ${opt('Respawn', RESPAWN_TIMES, cfg.respawn, (v) => `${v}s`)}
      ${opt('Bots', [0, 1, 2, 3, 4, 6, 8], cfg.bots, (v) => String(v))}
    </details>
    <details class="settings"><summary>AR calibration</summary>
      <div class="opt"><span>Camera FOV</span><input type="range" id="l-fov" min="50" max="80" step="1" value="${camFov}"/><b id="l-fovv">${camFov}°</b></div>
      <p class="hint">If the AR bots and grenade arcs drift as you turn, nudge this.</p>
      <button class="btn ghost small" id="l-rescan">Re-scan my colours</button>
    </details>
    ${host ? `<button class="btn big" id="l-start">Start match</button>` : `<p class="wait">Waiting for the host to start…</p>`}
    <p class="hint">Turn your phone sideways when it starts. Volume up.</p>`;
  body.querySelectorAll<HTMLElement>('[data-team]').forEach((b) => (b.onclick = () => net.send(LfMsg.Team, { team: Number(b.dataset.team) })));
  body.querySelectorAll<HTMLElement>('[data-pri]').forEach((b) => (b.onclick = () => net.send(LfMsg.Loadout, { primary: b.dataset.pri })));
  body.querySelectorAll<HTMLElement>('[data-sec]').forEach((b) => (b.onclick = () => net.send(LfMsg.Loadout, { secondary: b.dataset.sec })));
  body.querySelectorAll<HTMLElement>('[data-cfg]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.cfg!, v = b.dataset.v!;
    const key = k === 'Mode' ? 'mode' : k === 'Kills' ? 'limit' : k === 'Minutes' ? 'minutes' : k === 'Respawn' ? 'respawn' : 'bots';
    net.send(LfMsg.Config, { [key]: key === 'mode' ? v : Number(v) });
  }));
  const fov = $<HTMLInputElement>('l-fov');
  if (fov) fov.oninput = () => { camFov = Number(fov.value); localStorage.setItem('lf:fov', String(camFov)); $('l-fovv')!.textContent = `${camFov}°`; };
  const rs = $('l-rescan');
  if (rs) rs.onclick = () => { scanSkipped = false; view = ''; void scanView(); view = 'scan'; };
  const go = $('l-start');
  if (go) go.onclick = () => net.send(LfMsg.Start);
}

// ------------------------------------------------------------------ the fight

const orient = new Orientation();
const motion = new Motion();
const vision = new VisionHost();
let modelsReady = false;
let world: ArWorld | null = null;
let stream: MediaStream | null = null;
let loop = 0;
let lastFrame = 0;
let lastDetect = 0;
const bots = new Map<string, BotSim>();

interface Gun { def: WeaponDef; ammo: number; reserve: number }
const G = {
  slot: 'primary' as 'primary' | 'secondary',
  guns: { primary: null as Gun | null, secondary: null as Gun | null },
  reloadT: -1,
  reloadDur: 0,
  swapT: 0,
  adsT: 0,
  ads: false,
  trigger: false,
  latched: false,
  nextFire: 0,
  burst: 0,
  bloom: 0,
  climb: 0,
  shot: 0,
  nade: null as null | 'frag' | 'flash',
  lock: null as null | { t0: number; target: string },
  streakMode: null as null | Streak,
  lookYaw: 0,
  lookPitch: 0,
  lookDX: 0,
  lookDY: 0,
};
/** The latest camera frame showing each player we hit (the killcam if that hit kills). */
const killcams = new Map<string, { bmp: Promise<ImageBitmap | null>; zoom: number; t: number }>();
let lastCamShot = 0;
let flashUntil = 0;
let shakeUntil = 0;
let hurtFlash = 0;
let hitmark = { t: 0, kill: false, head: false };
const incoming = new Map<number, { kind: string; until: number; need: number; base: number; sent: number; fuse: number }>();
let dirMarks: Array<{ yaw: number; t: number }> = [];
let popups: Array<{ text: string; t: number; cls: string }> = [];
let deadInfo: { killer: string; weapon: string; how?: string; jpg?: string } | null = null;

function currentGun(): Gun | null {
  return G.guns[G.slot];
}

function armGuns(): void {
  const s = st(), m = me(), y = net.you;
  if (!s || !m) return;
  const mk = (id: string): Gun => { const def = WEAPON[id]!; return { def, ammo: def.mag, reserve: def.reserve }; };
  if (s.config.mode === 'gun') {
    G.guns.primary = mk(m.weapon || GUN_LADDER[0]!);
    G.guns.secondary = null;
  } else {
    G.guns.primary = mk(y?.primary ?? 'm13');
    G.guns.secondary = mk(y?.secondary ?? 'x9');
  }
  G.slot = 'primary';
  G.reloadT = -1;
  G.swapT = 0.6;
  world?.setWeapon(G.guns.primary!.def);
}

async function gameView(): Promise<void> {
  app.innerHTML = `<div class="game">
    <video id="cam" playsinline muted autoplay></video>
    <canvas id="ar"></canvas>
    <canvas id="hud2d"></canvas>
    <div id="scope" class="scope"></div>
    <div id="emp" class="emp"></div>
    <div id="flash" class="flashw"></div>
    <div id="hurt" class="hurt"></div>
    <div class="top"><div id="score" class="score"></div><div id="feed" class="feed"></div></div>
    <div id="banner" class="banner"></div>
    <div id="incoming" class="incoming"></div>
    <div id="pops" class="pops"></div>
    <div class="ctl left">
      <button class="cbtn ads" id="b-ads">AIM</button>
      <div class="nades"><button class="cbtn nade" id="b-frag">FRAG<b id="n-frag"></b></button><button class="cbtn nade fl" id="b-flash">FLASH<b id="n-flash"></b></button></div>
    </div>
    <div class="ctl right">
      <div class="ammo" id="ammo"></div>
      <div class="rrow"><button class="cbtn sm" id="b-swap">⇄</button><button class="cbtn sm" id="b-reload">R</button></div>
      <button class="cbtn fire" id="b-fire">FIRE</button>
    </div>
    <div id="streaks" class="streaks"></div>
    <div id="dead" class="dead"></div>
    <div id="status" class="status"></div>
  </div>`;
  const s = st()!, m = me();
  world = new ArWorld($<HTMLCanvasElement>('ar')!);
  if (!modelsReady) { status('Loading guns…'); await loadModels(); modelsReady = true; }
  world.setTeam((m?.team ?? 0) as 0 | 1);
  armGuns();
  if (!vision.ready && !vision.error) { status('Loading the person detector…'); await vision.init(); }
  if (vision.error) toast(`Detector: ${vision.error}`);
  status('');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false });
    const v = $<HTMLVideoElement>('cam')!;
    v.srcObject = stream;
    await v.play().catch(() => undefined);
  } catch (e) {
    toast(`Camera: ${(e as Error).message}`);
  }
  if (!s) return;
  bindControls();
  lastFrame = performance.now();
  loop = requestAnimationFrame(frame);
  hudSlow();
}

function stopGame(): void {
  cancelAnimationFrame(loop);
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  for (const b of bots.values()) b.dispose();
  bots.clear();
  world?.renderer.dispose();
  world = null;
  incoming.clear();
  for (const c of killcams.values()) void c.bmp.then((x) => x?.close());
  killcams.clear();
}

function bindControls(): void {
  const hold = (id: string, down: () => void, up: () => void) => {
    const b = $(id)!;
    b.onpointerdown = (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { /* synthetic */ } b.classList.add('on'); down(); };
    const end = () => { b.classList.remove('on'); up(); };
    b.onpointerup = end;
    b.onpointercancel = end;
  };
  hold('b-fire', () => { G.trigger = true; }, () => { G.trigger = false; G.latched = false; G.lock = null; });
  hold('b-ads', () => { G.ads = true; }, () => { G.ads = false; });
  hold('b-frag', () => startNade('frag'), () => throwNade());
  hold('b-flash', () => startNade('flash'), () => throwNade());
  $('b-reload')!.onclick = () => reload();
  $('b-swap')!.onclick = () => swap();
  document.querySelector('.game')!.addEventListener('contextmenu', (e) => e.preventDefault());
}

// ---------- per frame

function frame(t: number): void {
  loop = requestAnimationFrame(frame);
  const dt = Math.min(0.05, (t - lastFrame) / 1000);
  lastFrame = t;
  const s = st(), m = me(), v = $<HTMLVideoElement>('cam');
  if (!world || !s || !v) return;
  orient.update(dt);
  const aim = orient.aim();
  G.lookDX = wrap(aim.yaw - G.lookYaw) / Math.max(dt, 1e-3);
  G.lookDY = (aim.pitch - G.lookPitch) / Math.max(dt, 1e-3);
  G.lookYaw = aim.yaw;
  G.lookPitch = aim.pitch;
  const alive = !!m?.alive && s.phase === 'live';
  const gun = currentGun();
  const def = gun?.def;
  // ADS + zoom.
  const adsTime = def?.ads ?? 0.25;
  G.adsT = Math.max(0, Math.min(1, G.adsT + (G.ads && alive && G.reloadT < 0 ? dt : -dt) / adsTime));
  const zoom = 1 + ((def?.zoom ?? 1.2) - 1) * ease(G.adsT);
  const zs = zoom.toFixed(3);
  if (v.dataset.z !== zs) { v.dataset.z = zs; v.style.transform = `scale(${zs})`; }
  const fov = frameFov(v);
  world.resize(fov.visV);
  world.setZoom(zoom);
  const scoped = !!def?.scoped && G.adsT > 0.85;
  $('scope')!.classList.toggle('on', scoped);
  world.showGun = alive && !scoped;
  // Weapon timers.
  G.swapT = Math.max(0, G.swapT - dt * 2.2);
  if (G.reloadT >= 0) {
    G.reloadT += dt;
    if (G.reloadT >= G.reloadDur && gun) {
      const need = gun.def.mag - gun.ammo;
      const take = Math.min(need, gun.reserve);
      gun.ammo += take;
      gun.reserve -= take;
      G.reloadT = -1;
    }
  }
  G.bloom = Math.max(0, G.bloom - dt * 3.5);
  G.climb = Math.max(0, G.climb - dt * 6);
  // Detection (~15 Hz): the frame, the people, who they are.
  // In a worker: one frame in flight, so the rate adapts to what the phone can do. Running on the
  // page (no worker), keep it to ~8 Hz so the frame rate survives.
  if (vision.ready && t - lastDetect > (vision.inWorker ? 50 : 120) && !empOn(s)) {
    const cands = s.players.filter((p) => !p.bot && p.id !== m?.id && p.sig).map((p) => ({ id: p.id, sig: p.sig! }));
    if (vision.frame(v, Math.min(2.5, zoom), fov.camV, fov.aspect, cands)) lastDetect = t;
  }
  // Fire.
  if (alive && G.trigger) {
    if (G.streakMode === 'strike') lockOn(t, fov);
    else tryFire(t, fov);
  }
  // Grenade aim.
  if (G.nade) world.aimNade(true, NADE[G.nade].radius);
  // Bots that hunt me.
  syncBots(s, aim.yaw);
  for (const b of bots.values()) {
    b.update(dt, { playerYaw: aim.yaw, moving: motion.moving, canShoot: alive, seen: Math.abs(wrap(b.yaw - aim.yaw)) < 0.6 }, (shot) => {
      const rel = wrap(b.yaw - aim.yaw);
      audio.shot(b.weapon, WEAPON[b.weapon]?.cls ?? 'ar', false, b.dist, Math.max(-1, Math.min(1, -Math.sin(rel))));
      const to = new THREE.Vector3(0, -0.2, 0).add(new THREE.Vector3((Math.random() - 0.5) * (shot.hit ? 0.2 : 1.6), (Math.random() - 0.5) * (shot.hit ? 0.2 : 1.2), 0));
      world!.tracer(b.muzzle(), to, '#ffb86b');
      if (shot.hit) { net.send(LfMsg.BotShot, { bot: b.id, dmg: shot.dmg }); dirMarks.push({ yaw: b.yaw, t }); }
      else if (Math.random() < 0.5) audio.whizz(Math.max(-1, Math.min(1, -Math.sin(rel))));
    });
  }
  // Dodging: report steps for incoming grenades / strikes.
  for (const [id, inc] of incoming) {
    const steps = motion.steps - inc.base;
    if (steps !== inc.sent) { inc.sent = steps; net.send(LfMsg.Dodge, { id, steps }); }
    if (t > inc.until + 1500) incoming.delete(id);
  }
  // Render.
  const vms: VMState = {
    adsT: G.adsT, speed: motion.moving * 3, sprint: false, grounded: true, crouch: false, slide: false,
    reload: G.reloadT >= 0 ? G.reloadT / G.reloadDur : -1, swap: G.swapT, melee: -1, cooking: !!G.nade,
    lookDX: Math.max(-3, Math.min(3, G.lookDX)) * 0.4, lookDY: Math.max(-3, Math.min(3, G.lookDY)) * 0.4,
  };
  const shake = t < shakeUntil ? (shakeUntil - t) / 600 : 0;
  if (shake > 0) {
    const q = orient.q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler((Math.random() - 0.5) * 0.06 * shake, (Math.random() - 0.5) * 0.06 * shake, 0)));
    world.render(dt, q, vms);
  } else world.render(dt, orient.q, vms);
  hudFast(t, s, m);
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (k: number) => k * k * (3 - 2 * k);
const empOn = (s: LfState) => { const m = me(); if (!m) return false; return Object.entries(s.emp).some(([k, until]) => until > net.serverNow() && k !== sideKey(s, m)); };

/** The camera's field of view, and how much of it shows on screen (object-fit: cover). */
function frameFov(v: HTMLVideoElement): { camH: number; camV: number; visV: number; aspect: number } {
  const vw = v.videoWidth || 1280, vh = v.videoHeight || 720;
  const long = THREE.MathUtils.degToRad(camFov);
  let camH: number, camV: number;
  if (vw >= vh) { camH = long; camV = 2 * Math.atan(Math.tan(long / 2) * (vh / vw)); }
  else { camV = long; camH = 2 * Math.atan(Math.tan(long / 2) * (vw / vh)); }
  const W = innerWidth, H = innerHeight;
  const sc = Math.max(W / vw, H / vh);
  const fy = H / (vh * sc);
  const visV = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(camV / 2) * fy));
  return { camH, camV, visV, aspect: vw / vh };
}

/** Full-frame normalised → screen pixels (cover + zoom). */
function toScreen(x: number, y: number, v: HTMLVideoElement, zoom: number): [number, number] {
  const vw = v.videoWidth || 1280, vh = v.videoHeight || 720;
  const sc = Math.max(innerWidth / vw, innerHeight / vh) * zoom;
  return [innerWidth / 2 + (x - 0.5) * vw * sc, innerHeight / 2 + (y - 0.5) * vh * sc];
}

function curZoom(): number {
  return 1 + ((currentGun()?.def.zoom ?? 1.2) - 1) * ease(G.adsT);
}

/** Spread (deg, half-angle) right now. */
function spreadDeg(def: WeaponDef): number {
  const base = def.hip + (def.adsSpread - def.hip) * ease(G.adsT);
  return base * (1 + motion.moving * 0.9) + G.bloom;
}

function tryFire(t: number, fov: ReturnType<typeof frameFov>): void {
  const gun = currentGun();
  if (!gun || G.reloadT >= 0 || G.swapT > 0.3 || G.nade || t < G.nextFire) return;
  const def = gun.def;
  const s = st()!;
  if (empOn(s)) return;
  const semi = def.mode === 'semi' || def.mode === 'bolt' || def.mode === 'pump';
  if (semi && G.latched) return;
  if (def.mode === 'burst' && G.latched && G.burst <= 0) return;
  if (gun.ammo <= 0) {
    audio.empty();
    G.latched = true;
    G.nextFire = t + 300;
    if (gun.reserve > 0) reload();
    return;
  }
  if (def.mode === 'burst') { if (!G.latched) { G.burst = 3; G.latched = true; } G.burst--; }
  if (semi) G.latched = true;
  gun.ammo--;
  G.nextFire = t + 60000 / def.rpm;
  fireShot(t, def, fov);
  if (gun.ammo <= 0 && gun.reserve > 0) setTimeout(() => reload(), 250);
}

function fireShot(t: number, def: WeaponDef, fov: ReturnType<typeof frameFov>): void {
  const w = world!;
  const v = $<HTMLVideoElement>('cam')!;
  w.vm?.fire();
  audio.shot(def.id, def.cls, false, 0, 0);
  if (def.mode === 'bolt') setTimeout(() => audio.bolt(), 380);
  const shot = ++G.shot;
  const pellets = def.pellets ?? 1;
  const cone = THREE.MathUtils.degToRad(spreadDeg(def));
  const climb = THREE.MathUtils.degToRad(G.climb);
  const fresh = performance.now() - vision.at < 450;
  const tanH = Math.tan(fov.camH / 2), tanV = Math.tan(fov.camV / 2);
  const vfov3 = THREE.MathUtils.degToRad(w.camera.fov);
  const tan3 = Math.tan(vfov3 / 2);
  const hits = new Map<string, { region: 'head' | 'body' | 'limb'; dist: number; n: number; person?: Person }>();
  const rank = { head: 3, body: 2, limb: 1 } as const;
  const s = st()!;
  const m = me()!;
  for (let i = 0; i < pellets; i++) {
    const r = cone * Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2;
    const ax = r * Math.cos(a), ay = r * Math.sin(a) + climb;
    // Bots (3D) and people (camera) along this line; the nearer wins.
    const ray = w.rayAt(Math.tan(ax) / (tan3 * w.camera.aspect), Math.tan(ay) / tan3);
    let best: { id: string; region: 'head' | 'body' | 'limb'; dist: number; person?: Person; at?: THREE.Vector3 } | null = null;
    for (const b of bots.values()) {
      const h = b.hit(ray);
      if (h && (!best || h.dist < best.dist)) best = { id: b.id, region: h.region, dist: h.dist, at: h.at };
    }
    if (fresh) {
      const nx = 0.5 + Math.tan(ax) / (2 * tanH), ny = 0.5 - Math.tan(ay) / (2 * tanV);
      const hp = personAt(vision.people, nx, ny, fov.aspect);
      if (hp && hp.p.who && (!best || hp.p.dist < best.dist)) best = { id: hp.p.who, region: hp.region, dist: hp.p.dist, person: hp.p };
      else if (hp && !hp.p.who && !best) popup('?', 'unk');
    }
    if (i === 0) w.shotTracer(ray, best?.dist ?? 40);
    if (best?.at) w.impact(best.at);
    if (!best) continue;
    const prev = hits.get(best.id);
    if (prev) { prev.n++; if (rank[best.region] > rank[prev.region]) prev.region = best.region; }
    else hits.set(best.id, { region: best.region, dist: best.dist, n: 1, person: best.person });
  }
  for (const [id, h] of hits) {
    const target = pl(id);
    if (!target || !target.alive) continue;
    // Killcam: the frame of this hit (sent if the server says it killed).
    if (!target.bot && t - lastCamShot > 180) {
      lastCamShot = t;
      for (const [k, c] of killcams) if (k === id || t - c.t > 4000) { void c.bmp.then((x) => x?.close()); killcams.delete(k); }
      killcams.set(id, { bmp: v.videoWidth ? createImageBitmap(v).catch(() => null) : Promise.resolve(null), zoom: curZoom(), t });
    }
    if (!hostile(s, m, target) && target.id !== m.id) { popup(`${target.name} is on your team`, 'friendly'); continue; }
    net.send(LfMsg.Hit, { target: id, region: h.region, dist: Math.round(h.dist * 10) / 10, weapon: def.id, pellets: h.n, shot });
  }
  // Kick: the aim climbs, the spread blooms.
  G.climb += def.recoilV * (1 - 0.5 * G.adsT);
  G.bloom = Math.min(def.hip * 1.5, G.bloom + def.recoilV * 0.25);
}

/** The killcam JPEG: the frame of the killing hit, as zoomed as the shooter saw it, with the crosshair. */
function snapshot(v: ImageBitmap, z: number): string | null {
  const vw = v.width, vh = v.height;
  if (!vw) return null;
  const c = document.createElement('canvas');
  c.width = 480;
  c.height = Math.round((480 * vh) / vw);
  const g = c.getContext('2d')!;
  const sw = vw / z, sh = vh / z;
  g.drawImage(v, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, c.width, c.height);
  // Crosshair, so you can see the shot.
  g.strokeStyle = 'rgba(255,60,40,0.9)';
  g.lineWidth = 2;
  const cx = c.width / 2, cy = c.height / 2;
  g.beginPath(); g.arc(cx, cy, 12, 0, Math.PI * 2); g.moveTo(cx - 20, cy); g.lineTo(cx - 6, cy); g.moveTo(cx + 6, cy); g.lineTo(cx + 20, cy); g.moveTo(cx, cy - 20); g.lineTo(cx, cy - 6); g.moveTo(cx, cy + 6); g.lineTo(cx, cy + 20); g.stroke();
  return c.toDataURL('image/jpeg', 0.62);
}

function reload(): void {
  const gun = currentGun();
  if (!gun || G.reloadT >= 0 || gun.ammo >= gun.def.mag || gun.reserve <= 0 || !me()?.alive) return;
  G.reloadT = 0;
  G.reloadDur = gun.ammo === 0 ? gun.def.reloadEmpty : gun.def.reload;
  audio.reload(gun.def.cls, G.reloadDur);
}

function swap(): void {
  const other = G.slot === 'primary' ? 'secondary' : 'primary';
  if (!G.guns[other]) return;
  G.slot = other;
  G.reloadT = -1;
  G.swapT = 1;
  world?.setWeapon(G.guns[other]!.def);
  audio.ui();
}

// ---------- grenades

function startNade(kind: 'frag' | 'flash'): void {
  const y = net.you;
  if (!me()?.alive || !y || y[kind] <= 0 || G.nade) return;
  G.nade = kind;
  audio.grenadePin();
}

function throwNade(): void {
  const kind = G.nade;
  G.nade = null;
  world?.aimNade(false);
  if (!kind || !world || !me()?.alive) return;
  const fuse = NADE[kind].fuse;
  const aim = orient.aim();
  const fl = world.throwNade(kind, fuse, (at) => {
    const d = Math.hypot(at.x, at.z);
    if (kind === 'frag') { audio.explosion(d, 0); if (d < 6) shakeUntil = performance.now() + 600; }
    else audio.flashbang(d, 0, 0);
  });
  const fov = frameFov($<HTMLVideoElement>('cam')!);
  const victims: Array<{ id: string; dist: number }> = [];
  const radius = NADE[kind].radius;
  const fresh = performance.now() - vision.at < 1500;
  if (fresh) {
    for (const p of vision.people) {
      if (!p.who) continue;
      const cx = p.box.x + p.box.w / 2;
      const bearing = aim.yaw - Math.atan((cx - 0.5) * 2 * Math.tan(fov.camH / 2));
      const pos = ArWorld.ground(bearing, p.dist);
      const d = Math.hypot(pos.x - fl.land.x, pos.z - fl.land.z);
      if (d <= radius) victims.push({ id: p.who, dist: Math.round(d * 10) / 10 });
    }
  }
  for (const b of bots.values()) {
    if (!b.alive) continue;
    const d = Math.hypot(b.pos.x - fl.land.x, b.pos.z - fl.land.z);
    if (d <= radius) victims.push({ id: b.id, dist: Math.round(d * 10) / 10 });
  }
  // Too close to yourself?
  const self = fl.dist;
  if (self <= radius && kind === 'frag') victims.push({ id: me()!.id, dist: Math.round(self * 10) / 10 });
  net.send(LfMsg.Nade, { kind, victims });
}

// ---------- streaks

function useStreak(k: Streak): void {
  if (k === 'strike') {
    G.streakMode = G.streakMode === 'strike' ? null : 'strike';
    banner(G.streakMode ? 'Aim at an enemy and HOLD FIRE to lock the strike' : '', 'strike');
    return hudSlow();
  }
  net.send(LfMsg.Streak, { kind: k });
}

function lockOn(t: number, fov: ReturnType<typeof frameFov>): void {
  const s = st()!, m = me()!;
  let target: string | null = null;
  const r = world!.rayAt(0, 0);
  for (const b of bots.values()) if (b.hit(r)) target = b.id;
  if (!target) {
    const hp = personAt(vision.people, 0.5, 0.5, fov.aspect);
    if (hp?.p.who) target = hp.p.who;
  }
  const tp = pl(target ?? undefined);
  if (!tp || !hostile(s, m, tp)) { G.lock = null; return; }
  if (!G.lock || G.lock.target !== tp.id) G.lock = { t0: t, target: tp.id };
  if (t - G.lock.t0 > 1000) {
    net.send(LfMsg.Streak, { kind: 'strike', target: tp.id });
    audio.medal();
    G.streakMode = null;
    G.lock = null;
    G.trigger = false;
    banner(`Strike locked on ${tp.name}`, 'strike');
  }
}

// ---------- bots

function syncBots(s: LfState, yaw: number): void {
  if (!world) return;
  const mine = s.phase === 'live' ? s.players.filter((p) => p.bot && p.target === me()?.id) : [];
  for (const [id, b] of bots) {
    if (!mine.some((p) => p.id === id)) { b.dispose(); bots.delete(id); }
  }
  for (const p of mine) {
    let b = bots.get(p.id);
    if (!b) {
      if (!p.alive) continue;
      b = new BotSim(p.id, p.name, p.team, p.weapon, world.scene, yaw);
      bots.set(p.id, b);
    }
    b.weapon = p.weapon;
    if (!p.alive && b.alive) b.die();
    if (p.alive && !b.alive) b.spawn(yaw);
  }
}

// ------------------------------------------------------------------ events

function onPhase(s: LfState, prev: LfState | null): void {
  if (s.phase === 'countdown') {
    audio.say('Prepare for battle');
    deadInfo = null;
    G.streakMode = null;
  }
  if (s.phase === 'live' && prev?.phase === 'countdown') {
    armGuns();
    audio.say(s.config.mode === 'gun' ? 'Gun game. Go!' : 'Go! Go! Go!');
  }
  if (s.phase === 'end') {
    const m = me();
    const won = m && (s.winner === m.id || (s.winTeam !== undefined && MODES[s.config.mode].teams && s.winTeam === m.team));
    audio.say(won ? 'Mission accomplished' : 'Mission failed');
  }
}

function onEvent(e: LfEv): void {
  const s = st(), m = me();
  if (!s) return;
  const t = performance.now();
  switch (e.k) {
    case 'hitc': {
      hitmark = { t, kill: e.kill, head: e.head };
      audio.hitmarker(e.kill, e.head);
      if (e.kill) {
        const cam = killcams.get(e.target);
        killcams.delete(e.target);
        if (cam && t - cam.t < 4000) {
          const victim = e.target;
          void cam.bmp.then((b) => {
            if (!b) return;
            // After the frame that showed the hitmarker: the encode never lands on a busy frame.
            setTimeout(() => { const jpg = snapshot(b, cam.zoom); b.close(); if (jpg) net.send(LfMsg.Cam, { victim, jpg }); }, 30);
          });
        } else void cam?.bmp.then((b) => b?.close());
        popup(`${e.head ? 'HEADSHOT · ' : ''}${nameOf(e.target)} +${e.head ? 150 : 100}`, 'kill');
        const b = bots.get(e.target);
        if (b) b.die();
      }
      break;
    }
    case 'friendly':
      popup(`${nameOf(e.target)} is on your team`, 'friendly');
      break;
    case 'hurt': {
      hurtFlash = t;
      audio.hurt();
      const b = bots.get(e.from);
      if (b) dirMarks.push({ yaw: b.yaw, t });
      else if (!pl(e.from)?.bot) popup(`Hit by ${nameOf(e.from)}`, 'hurt');
      break;
    }
    case 'kill': {
      if (m && e.victim === m.id) {
        deadInfo = { killer: e.killer, weapon: e.weapon, how: e.how };
        G.trigger = false;
        G.ads = false;
        G.nade = null;
        world?.aimNade(false);
        incoming.clear();
        audio.say(e.how === 'nuke' ? '' : 'You were killed');
      }
      if (m && e.killer === m.id && e.victim !== m.id) {
        const k = pl(e.killer)?.streak ?? 0;
        if (k === 2) popup('DOUBLE KILL', 'medal');
        if (k === 3) popup('TRIPLE KILL', 'medal');
        if (k === 5) popup('KILLSTREAK ×5', 'medal');
      }
      hudSlow();
      break;
    }
    case 'cam':
      if (deadInfo && m && e.victim === m.id) { deadInfo.jpg = e.jpg; hudSlow(); }
      break;
    case 'respawn':
      if (m && e.id === m.id) { deadInfo = null; armGuns(); popup('BACK IN THE FIGHT', 'medal'); hudSlow(); }
      break;
    case 'level':
      if (m && e.id === m.id) { armGuns(); popup(`${WEAPON[e.weapon]?.name ?? e.weapon} · ${e.level + 1}/${GUN_LADDER.length}`, 'medal'); }
      break;
    case 'earned':
      popup(`${STREAKS[e.kind].name} READY`, 'medal');
      audio.say(`${STREAKS[e.kind].name} ready`);
      hudSlow();
      break;
    case 'incoming': {
      incoming.set(e.id, { kind: e.kind, until: t + e.fuse, need: e.steps, base: motion.steps, sent: 0, fuse: e.fuse });
      if (e.kind === 'strike') { audio.jet(10, 0); audio.say('Incoming air strike'); }
      else beepRun(e.id);
      break;
    }
    case 'blast': {
      if (m && e.target === m.id) {
        incoming.delete(e.id);
        if (e.kind === 'flash') {
          if (!e.dodged) { flashUntil = t + NADE.flash.blind; audio.flashbang(1, 0, 1); }
          else { audio.flashbang(4, 0, 0); popup('DODGED THE FLASH', 'medal'); }
        } else {
          audio.explosion(e.dodged ? 6 : 1, 0);
          shakeUntil = t + 700;
          if (e.dodged) popup('DIVED CLEAR', 'medal');
        }
      } else if (m && e.target !== m.id) {
        if (e.dmg > 0) popup(`${e.kind === 'strike' ? 'Strike' : 'Frag'} hit ${nameOf(e.target)}`, 'kill');
        else if (e.dodged) popup(`${nameOf(e.target)} ran for it`, 'unk');
      }
      break;
    }
    case 'streak': {
      if (!m) break;
      const ours = sideKey(s, m) === (MODES[s.config.mode].teams ? `t${e.team}` : e.owner);
      if (e.kind === 'uav') {
        if (ours) { banner('UAV ONLINE · enemy phones are pinging', 'uav', UAV_MS); audio.say('UAV online'); }
        else { banner('ENEMY UAV · your phone is pinging out loud', 'euav', UAV_MS); audio.say('Enemy UAV spotted'); sonar(e.until); }
      } else if (e.kind === 'emp') {
        if (ours) { banner('EMP DEPLOYED', 'uav', 4000); audio.say('EMP deployed'); }
        else { banner('EMP · your sights are down', 'euav', EMP_MS); audio.say('Enemy EMP'); }
      } else if (e.kind === 'nuke') {
        banner(`${nameOf(e.owner)} called in ZERO HOUR`, 'nuke', 4000);
        audio.say('Zero hour');
        setTimeout(() => { flashUntil = performance.now() + 2500; audio.explosion(0, 0); }, 2600);
      }
      break;
    }
  }
}

// ------------------------------------------------------------------ HUD

function hudSlow(): void {
  const s = st(), m = me(), y = net.you;
  if (!s || !m || view !== 'game') return;
  const teams = MODES[s.config.mode].teams;
  const left = Math.ceil(net.remaining() / 1000);
  const clock = s.phase === 'countdown' ? `${left}` : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  const sc = $('score');
  if (sc) {
    if (teams) {
      const mine = m.team, other = 1 - mine;
      sc.innerHTML = `<span class="t" style="--tc:${TEAMS[mine]!.color}">${TEAMS[mine]!.name} <b>${s.scores[mine]}</b></span><span class="clock">${clock}</span><span class="t" style="--tc:${TEAMS[other]!.color}"><b>${s.scores[other]}</b> ${TEAMS[other]!.name}</span>`;
    } else if (s.config.mode === 'gun') {
      sc.innerHTML = `<span class="t">Gun ${m.level + 1}/${GUN_LADDER.length}</span><span class="clock">${clock}</span><span class="t">${esc(WEAPON[m.weapon]?.name ?? '')}</span>`;
    } else {
      const lead = [...s.players].sort((a, b) => b.kills - a.kills)[0];
      sc.innerHTML = `<span class="t">You <b>${m.kills}</b></span><span class="clock">${clock}</span><span class="t">${lead && lead.id !== m.id ? `${esc(lead.name)} <b>${lead.kills}</b>` : 'Leading'}</span>`;
    }
  }
  const feed = $('feed');
  if (feed) feed.innerHTML = s.feed.slice(0, 4).map((f) => {
    const k = pl(f.killer), v = pl(f.victim);
    const col = (p?: LfPlayer) => (teams && p ? TEAMS[p.team].color : p?.id === m.id ? '#ffe36b' : '#fff');
    const how = f.how === 'frag' ? '💥' : f.how === 'strike' ? '✈' : f.how === 'nuke' ? '☢' : `${WEAPON[f.weapon]?.name ?? ''}${f.head ? ' ⌖' : ''}`;
    return `<div><b style="color:${col(k)}">${esc(k?.name ?? '?')}</b> <i>${esc(how)}</i> <b style="color:${col(v)}">${esc(v?.name ?? '?')}</b></div>`;
  }).join('');
  $('n-frag')!.textContent = String(y?.frag ?? 0);
  $('n-flash')!.textContent = String(y?.flash ?? 0);
  $('b-swap')!.style.visibility = G.guns.secondary ? 'visible' : 'hidden';
  const str = $('streaks');
  if (str) {
    str.innerHTML = (y?.streaks ?? []).map((k) => `<button class="cbtn streak ${G.streakMode === k ? 'on' : ''}" data-k="${k}">${esc(STREAKS[k].name)}</button>`).join('');
    str.querySelectorAll<HTMLElement>('[data-k]').forEach((b) => (b.onclick = () => useStreak(b.dataset.k as Streak)));
  }
  const dead = $('dead');
  if (dead) {
    if (!m.alive && s.phase === 'live') {
      const k = pl(deadInfo?.killer);
      const how = deadInfo?.how === 'frag' ? 'Frag grenade' : deadInfo?.how === 'strike' ? 'Precision Strike' : deadInfo?.how === 'nuke' ? 'Zero Hour' : WEAPON[deadInfo?.weapon ?? '']?.name ?? '';
      dead.innerHTML = `<div class="dbox"><div class="kby">${k && k.id !== m.id ? `KILLED BY <b>${esc(k.name)}</b>` : 'YOU DIED'}</div><div class="kw">${esc(how)}</div>
        ${deadInfo?.jpg ? `<div class="kc"><img src="${deadInfo.jpg}" alt="killcam"/><span>KILLCAM</span></div>` : k?.bot ? '' : '<div class="kc wait">killcam…</div>'}
        <div class="resp" id="resp"></div></div>`;
      dead.classList.add('on');
    } else { dead.classList.remove('on'); dead.innerHTML = ''; }
  }
  document.querySelector('.game')?.classList.toggle('isdead', !m.alive);
}

let fastT = 0;
function hudFast(t: number, s: LfState, m: LfPlayer | undefined): void {
  const c = $<HTMLCanvasElement>('hud2d');
  const v = $<HTMLVideoElement>('cam');
  if (!c || !v || !m) return;
  const W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio);
  if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
  const g = c.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const zoom = curZoom();
  const emp = empOn(s);
  // People: brackets and who they are.
  if (!emp && performance.now() - vision.at < 550) {
    for (const p of vision.people) {
      const [x0, y0] = toScreen(p.box.x, p.box.y, v, zoom), [x1, y1] = toScreen(p.box.x + p.box.w, p.box.y + p.box.h, v, zoom);
      const who = pl(p.who);
      const foe = who ? hostile(s, m, who) : true;
      const col = !who ? 'rgba(255,255,255,0.75)' : !who.alive ? 'rgba(160,160,160,0.8)' : foe ? '#ff3b30' : '#39b8ff';
      bracket(g, x0, y0, x1, y1, col);
      const label = !who ? '?' : `${who.alive ? '' : '☠ '}${who.name}`;
      g.font = '700 14px Rubik, system-ui, sans-serif';
      g.textAlign = 'center';
      g.fillStyle = col;
      const ly = Math.max(96, y0 - 10);
      g.fillText(label, (x0 + x1) / 2, ly);
      if (who?.alive && foe) {
        const bw = Math.min(70, x1 - x0);
        g.fillStyle = 'rgba(0,0,0,0.5)';
        g.fillRect((x0 + x1) / 2 - bw / 2, ly + 4, bw, 4);
        g.fillStyle = col;
        g.fillRect((x0 + x1) / 2 - bw / 2, ly + 4, (bw * who.hp) / 100, 4);
      }
    }
  }
  // Bots' name tags.
  for (const b of bots.values()) {
    if (!b.alive) continue;
    const p = b.view.head.clone().add(new THREE.Vector3(0, 0.35, 0)).project(world!.camera);
    if (p.z > 1) continue;
    const x = (p.x * 0.5 + 0.5) * W, y = (-p.y * 0.5 + 0.5) * H;
    const bp = pl(b.id);
    g.font = '700 13px Rubik, system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillStyle = '#ff3b30';
    g.fillText(`🤖 ${b.name}`, x, y);
    if (bp) { g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(x - 25, y + 4, 50, 4); g.fillStyle = '#ff3b30'; g.fillRect(x - 25, y + 4, bp.hp / 2, 4); }
  }
  // Crosshair (bloom) and hitmarker.
  const def = currentGun()?.def;
  if (m.alive && def && !(def.scoped && G.adsT > 0.85)) {
    const sp = Math.tan(THREE.MathUtils.degToRad(spreadDeg(def))) / Math.tan(THREE.MathUtils.degToRad(world!.camera.fov) / 2) * (H / 2);
    const cy = H / 2 - Math.tan(THREE.MathUtils.degToRad(G.climb)) / Math.tan(THREE.MathUtils.degToRad(world!.camera.fov) / 2) * (H / 2);
    const gap = Math.max(5, sp), len = 10;
    g.beginPath();
    g.moveTo(W / 2 - gap - len, cy); g.lineTo(W / 2 - gap, cy);
    g.moveTo(W / 2 + gap, cy); g.lineTo(W / 2 + gap + len, cy);
    g.moveTo(W / 2, cy - gap - len); g.lineTo(W / 2, cy - gap);
    g.moveTo(W / 2, cy + gap); g.lineTo(W / 2, cy + gap + len);
    // Dark outline first: it has to read on a white shirt and on a dark wall.
    g.strokeStyle = 'rgba(0,0,0,0.75)';
    g.lineWidth = 4.5;
    g.stroke();
    g.strokeStyle = G.streakMode === 'strike' ? '#ffcc00' : '#ffffff';
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.fillRect(W / 2 - 1, cy - 1, 2, 2);
    if (G.lock) {
      const k = Math.min(1, (t - G.lock.t0) / 1000);
      g.strokeStyle = '#ffcc00';
      g.lineWidth = 4;
      g.beginPath(); g.arc(W / 2, H / 2, 34, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); g.stroke();
    }
  }
  const hk = (t - hitmark.t) / 260;
  if (hk < 1) {
    g.strokeStyle = hitmark.kill ? '#ff3b30' : hitmark.head ? '#ffd23f' : '#fff';
    g.lineWidth = 3;
    g.globalAlpha = 1 - hk;
    const r0 = 8, r1 = 18 + (hitmark.kill ? 6 : 0);
    g.beginPath();
    for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) { g.moveTo(W / 2 + sx * r0, H / 2 + sy * r0); g.lineTo(W / 2 + sx * r1, H / 2 + sy * r1); }
    g.stroke();
    g.globalAlpha = 1;
  }
  // Damage direction (bots we know the bearing of).
  dirMarks = dirMarks.filter((d) => t - d.t < 1400);
  const aim = orient.aim();
  for (const d of dirMarks) {
    const rel = wrap(d.yaw - aim.yaw);
    const a = -rel - Math.PI / 2;
    g.strokeStyle = `rgba(255,40,30,${1 - (t - d.t) / 1400})`;
    g.lineWidth = 10;
    g.beginPath();
    g.arc(W / 2, H / 2, Math.min(W, H) * 0.32, a - 0.25, a + 0.25);
    g.stroke();
  }
  // Compass strip (bots that fired show up as red ticks; during our UAV, all of them).
  compass(g, W, aim.yaw, s, m, t);
  // Overlays.
  const hp = m.hp;
  const hurt = $('hurt')!;
  hurt.style.opacity = String(Math.max(0, Math.min(1, (100 - hp) / 70)) * 0.85 + (t - hurtFlash < 200 ? 0.3 : 0));
  const fl = $('flash')!;
  fl.style.opacity = t < flashUntil ? String(Math.min(1, (flashUntil - t) / 1200)) : '0';
  $('emp')!.classList.toggle('on', emp);
  document.querySelector('.game')?.classList.toggle('emp-on', emp);
  // Ammo.
  const gun = currentGun();
  const am = $('ammo');
  if (am && gun) am.innerHTML = `<b class="${gun.ammo <= gun.def.mag * 0.25 ? 'low' : ''}">${gun.ammo}</b><span>/ ${gun.reserve}</span><small>${esc(gun.def.name)}${G.reloadT >= 0 ? ' · RELOADING' : ''}</small>`;
  // Incoming.
  const inc = $('incoming')!;
  const first = [...incoming.values()].find((x) => x.until > t);
  if (first) {
    const steps = motion.steps - first.base;
    const left = Math.max(0, first.until - t);
    inc.className = `incoming on ${first.kind}`;
    inc.innerHTML = `<div class="iw">${first.kind === 'strike' ? 'AIR STRIKE INBOUND' : first.kind === 'flash' ? 'FLASHBANG' : 'GRENADE'}</div><div class="run">RUN!</div>
      <div class="ibar"><i style="width:${(left / first.fuse) * 100}%"></i></div><div class="isteps">${Math.min(steps, first.need)} / ${first.need} steps</div>`;
  } else inc.className = 'incoming';
  // Pop-ups.
  popups = popups.filter((p) => t - p.t < 1800);
  if (t - fastT > 120) {
    fastT = t;
    $('pops')!.innerHTML = popups.map((p) => `<div class="pop ${p.cls}">${esc(p.text)}</div>`).join('');
    const r = $('resp');
    if (r && !m.alive) {
      const ms = Math.max(0, net.local(m.respawnAt) - t);
      r.textContent = m.respawnAt ? `Respawn in ${Math.ceil(ms / 1000)}` : '';
    }
    if (s.phase === 'countdown' || Math.floor(t / 1000) !== Math.floor((t - 120) / 1000)) hudSlow();
  }
}

function bracket(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, col: string): void {
  const l = Math.min(16, (x1 - x0) / 4, (y1 - y0) / 4);
  g.strokeStyle = col;
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(x0, y0 + l); g.lineTo(x0, y0); g.lineTo(x0 + l, y0);
  g.moveTo(x1 - l, y0); g.lineTo(x1, y0); g.lineTo(x1, y0 + l);
  g.moveTo(x1, y1 - l); g.lineTo(x1, y1); g.lineTo(x1 - l, y1);
  g.moveTo(x0 + l, y1); g.lineTo(x0, y1); g.lineTo(x0, y1 - l);
  g.stroke();
}

function compass(g: CanvasRenderingContext2D, W: number, yaw: number, s: LfState, m: LfPlayer, t: number): void {
  const cw = Math.min(360, W * 0.4), x0 = W / 2 - cw / 2, y = 46;
  const span = Math.PI * 0.75;
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(x0, y, cw, 18);
  g.font = '700 11px Rubik, system-ui, sans-serif';
  g.textAlign = 'center';
  const marks: Array<[number, string]> = [[0, 'N'], [Math.PI / 2, 'W'], [Math.PI, 'S'], [-Math.PI / 2, 'E']];
  for (let i = 0; i < 24; i++) marks.push([(i * Math.PI) / 12, '']);
  for (const [a, lab] of marks) {
    const rel = wrap(a - yaw);
    if (Math.abs(rel) > span / 2) continue;
    const x = W / 2 - (rel / span) * cw;
    g.fillStyle = lab ? '#fff' : 'rgba(255,255,255,0.5)';
    if (lab) g.fillText(lab, x, y + 13);
    else g.fillRect(x, y + 12, 1, 6);
  }
  const ourUav = Object.entries(s.uav).some(([k, until]) => k === sideKey(s, m) && until > net.serverNow());
  for (const b of bots.values()) {
    if (!b.alive) continue;
    const recent = dirMarks.some((d) => Math.abs(wrap(d.yaw - b.yaw)) < 0.3 && t - d.t < 3000);
    if (!recent && !ourUav) continue;
    const rel = wrap(b.yaw - yaw);
    const x = W / 2 - (Math.max(-span / 2, Math.min(span / 2, rel)) / span) * cw;
    g.fillStyle = '#ff3b30';
    g.beginPath(); g.moveTo(x, y + 2); g.lineTo(x - 5, y - 6); g.lineTo(x + 5, y - 6); g.fill();
  }
  g.fillStyle = '#ffe36b';
  g.fillRect(W / 2 - 1, y - 2, 2, 22);
}

function popup(text: string, cls: string): void {
  if (popups.some((p) => p.text === text && performance.now() - p.t < 600)) return;
  popups.push({ text, t: performance.now(), cls });
}

let bannerT = 0;
function banner(text: string, cls: string, ms = 3500): void {
  const b = $('banner');
  if (!b) return;
  b.className = `banner ${text ? 'on' : ''} ${cls}`;
  b.textContent = text;
  clearTimeout(bannerT);
  if (text) bannerT = window.setTimeout(() => b.classList.remove('on'), ms);
}

function status(text: string): void {
  const el = $('status');
  if (el) { el.textContent = text; el.classList.toggle('on', !!text); }
}

function toast(text: string): void {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

// ------------------------------------------------------------------ alarms (own tiny synth: the phone's speaker, loud)

let bctx: AudioContext | null = null;
function unlockBeep(): void {
  try { bctx ??= new AudioContext(); void bctx.resume(); } catch { /* none */ }
}
function beep(f: number, dur: number, vol = 0.4, type: OscillatorType = 'square'): void {
  const c = bctx;
  if (!c) return;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.value = f;
  g.gain.setValueAtTime(vol, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
  o.connect(g).connect(c.destination);
  o.start();
  o.stop(c.currentTime + dur + 0.02);
}
/** Grenade at your feet: faster and faster beeps until it goes. */
function beepRun(id: number): void {
  const tick = () => {
    const inc = incoming.get(id);
    if (!inc) return;
    const left = inc.until - performance.now();
    if (left <= 0) return;
    beep(1900, 0.06, 0.5);
    setTimeout(tick, Math.max(90, left / 6));
  };
  tick();
}
/** Enemy UAV: your phone pings out loud so they can hear where you are. */
function sonar(until: number): void {
  const go = () => {
    if (net.serverNow() > until || view !== 'game') return;
    if (me()?.alive) { beep(1250, 0.5, 0.55, 'sine'); setTimeout(() => beep(1250, 0.25, 0.2, 'sine'), 180); }
    setTimeout(go, 2200);
  };
  go();
}

// ------------------------------------------------------------------ end

function endView(): void {
  const s = st(), m = me();
  if (!s) return;
  const teams = MODES[s.config.mode].teams;
  const ranked = [...s.players].sort((a, b) => b.score - a.score || b.kills - a.kills);
  const won = m && (s.winner === m.id || (teams && s.winTeam === m.team));
  const head = teams
    ? s.winTeam === undefined ? 'DRAW' : `${TEAMS[s.winTeam]!.name.toUpperCase()} WIN`
    : `${esc(pl(s.winner)?.name ?? '?')} WINS`;
  app.innerHTML = `<div class="page end">
    <div class="res ${won ? 'win' : 'lose'}">${won ? 'VICTORY' : 'DEFEAT'}</div>
    <h2>${head}</h2>
    ${teams ? `<div class="fs"><b style="color:${TEAMS[0].color}">${s.scores[0]}</b> – <b style="color:${TEAMS[1].color}">${s.scores[1]}</b></div>` : ''}
    <table class="board"><tr><th></th><th>K</th><th>D</th><th>Score</th></tr>
      ${ranked.map((p) => `<tr class="${p.id === m?.id ? 'me' : ''}"><td><i style="background:${teams ? TEAMS[p.team].color : '#888'}"></i>${p.bot ? '🤖 ' : ''}${esc(p.name)}${p.id === s.mvp ? ' <span class="mvp">MVP</span>' : ''}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.score}</td></tr>`).join('')}
    </table>
    ${m?.host ? '<button class="btn big" id="e-again">Back to lobby</button>' : '<p class="wait">Waiting for the host…</p>'}
  </div>`;
  const a = $('e-again');
  if (a) a.onclick = () => net.send(LfMsg.Again);
}

// ------------------------------------------------------------------ boot

// Desktop / tests: no gyro — the mouse (drag) aims.
if (!('ontouchstart' in window) || params.has('mouse')) {
  orient.manual = { yaw: 0, pitch: 0 };
  let drag: { x: number; y: number } | null = null;
  addEventListener('pointerdown', (e) => { if ((e.target as HTMLElement).id === 'hud2d' || (e.target as HTMLElement).id === 'ar') drag = { x: e.clientX, y: e.clientY }; });
  addEventListener('pointermove', (e) => {
    if (!drag || !orient.manual) return;
    orient.manual.yaw -= (e.clientX - drag.x) * 0.005;
    orient.manual.pitch = Math.max(-1.2, Math.min(1.2, orient.manual.pitch - (e.clientY - drag.y) * 0.005));
    drag = { x: e.clientX, y: e.clientY };
  });
  addEventListener('pointerup', () => (drag = null));
}
(window as unknown as { __lf: unknown }).__lf = { net, orient, motion, vision, G, bots, get world() { return world; } };
if (sessionStorage.getItem('lf:seat') && !params.get('code')) void reconnect();
else draw();
