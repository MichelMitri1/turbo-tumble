import './phone.css';
import { Client, type Room } from '@colyseus/sdk';
import { defaultServerUrl } from '../../net/serverUrl';
import { Attitude, mul, rot, type Q } from './attitude';
import { GyroAxes, mapGyro } from './gyroaxes';
import { PR_VERSION, PrMsg, type PrStatus, type MotionPacket } from './protocol';

/**
 * The phone as the racket (MotionPlus-style): open from the QR code on the game, tap START, hold
 * the phone like a racket handle (top of the phone = the racket's tip, screen = its face), point it
 * at the game's screen and tap CENTRE. The phone's own gyro-fused orientation streams to the game
 * ~60 times a second, peer to peer on the home network (WebRTC), through the server if it must.
 * No app: Safari, over https (iOS only hands motion sensors to secure pages).
 */
const params = new URLSearchParams(location.search);
const code = (params.get('code') ?? '').toUpperCase();
const slotWanted = params.get('p') === '2' ? 1 : 0;
const app = document.getElementById('app')!;
let hand: 1 | 2 = (localStorage.getItem('padel:phone-hand') ?? '1') === '2' ? 2 : 1;

let room: Room | null = null;
let hostId = '';
let mySlot: 0 | 1 | null = null;
let pc: RTCPeerConnection | null = null;
let dc: RTCDataChannel | null = null;
let seq = 0;
let lastRelay = 0;
let rate = 0;
let rateN = 0;
let rateT = performance.now();
let q: Q | null = null;
/** The racket's angle: the gyro, integrated, held honest by the phone's own attitude (see Attitude). */
const att = new Attitude();
/** The last few seconds of raw sensor events (for SEND DIAGNOSTICS). */
const diag: number[][] = [];
const note = (row: number[]) => {
  diag.push(row);
  if (diag.length > 3000) diag.splice(0, 500);
};
let w: [number, number, number] = [0, 0, 0];
/** The gyro's axes on this phone (learnt, and remembered — see GyroAxes). */
const savedMap = (localStorage.getItem('padel:gyro-map') ?? '').split(',').map(Number);
const axes = new GyroAxes(savedMap[0] === 1 ? 1 : 0, savedMap[1] === -1 ? -1 : 1);
let gRaw: [number, number, number] = [0, 0, 0];
/** Signalling: candidates that arrive before the offer is applied wait here (else they'd be lost). */
let pendingIce: RTCIceCandidateInit[] = [];
let remoteSet = false;
let centre: Q = [0, 0, 0, 1];
let centred = false;
let autoCentred = false;
let streaming = false;
let audio: AudioContext | null = null;
let wake: { release(): Promise<void> } | null = null;

const D2R = Math.PI / 180;

/** W3C device orientation (alpha z, beta x', gamma y'') → quaternion (device → world). */
function fromEuler(alpha: number, beta: number, gamma: number): Q {
  const x = beta * D2R;
  const y = gamma * D2R;
  const z = alpha * D2R;
  const cX = Math.cos(x / 2), cY = Math.cos(y / 2), cZ = Math.cos(z / 2);
  const sX = Math.sin(x / 2), sY = Math.sin(y / 2), sZ = Math.sin(z / 2);
  return [sX * cY * cZ - cX * sY * sZ, cX * sY * cZ + sX * cY * sZ, cX * cY * sZ + sX * sY * cZ, cX * cY * cZ - sX * sY * sZ];
}
// ------------------------------------------------------------------ screens

function render(): void {
  if (!code) {
    app.innerHTML = `<h1>PADEL<span>·</span>RACKET</h1><p class="tip">Open this from the QR code on the game (<b>Phone racket</b>).</p>`;
    return;
  }
  if (!room) {
    app.innerHTML = `<h1>PADEL<span>·</span>RACKET</h1><div class="st" id="st">Connecting to game ${code}…</div>`;
    return;
  }
  if (!streaming) {
    app.innerHTML = `<h1>PADEL<span>·</span>RACKET</h1>
      <div class="who">${mySlot === null ? 'Joining…' : `YOU'RE PLAYER ${mySlot + 1}`}</div>
      <div class="seg" id="hand"><button data-h="1" class="${hand === 1 ? 'on' : ''}">RIGHT-HANDED</button><button data-h="2" class="${hand === 2 ? 'on' : ''}">LEFT-HANDED</button></div>
      <p class="tip">Hold the phone like a <b>racket handle</b>: the <b>top of the phone is the racket's tip</b>, the screen is its face. Strap it to a real racket if you like.</p>
      <div class="grow"></div>
      <button class="big" id="go">START RACKET</button>
      <div class="st" id="st"></div>`;
    app.querySelectorAll('#hand button').forEach((b) =>
      b.addEventListener('click', () => {
        hand = (b as HTMLElement).dataset.h === '2' ? 2 : 1;
        localStorage.setItem('padel:phone-hand', String(hand));
        render();
      }),
    );
    app.querySelector('#go')!.addEventListener('click', () => void start());
    return;
  }
  app.innerHTML = `<h1>PADEL<span>·</span>RACKET</h1>
    <div class="who">PLAYER ${(mySlot ?? 0) + 1} · ${hand === 1 ? 'RIGHT' : 'LEFT'}</div>
    <canvas class="gauge" id="g" width="520" height="520"></canvas>
    <div class="st" id="st"></div>
    <div class="grow"></div>
    <p class="tip">${centred ? 'Drifting? Point the <b>top of the phone at the screen</b> and tap again.' : '<b>Point the top of the phone at the game screen</b>, then tap:'}</p>
    <button class="big" id="centre">CENTRE</button>
    <button class="link" id="diag">Racket not right? Swing a few times, then tap here to send diagnostics</button>
    <div class="flash" id="flash"></div>`;
  app.querySelector('#centre')!.addEventListener('click', () => {
    doCentre();
    render();
  });
  app.querySelector('#diag')!.addEventListener('click', () => void sendDiag());
  gauge();
}

function status(text: string): void {
  const el = document.getElementById('st');
  if (el) el.textContent = text;
}

// ------------------------------------------------------------------ connection

async function connect(): Promise<void> {
  render();
  try {
    const sdk = new Client(defaultServerUrl());
    room = await sdk.joinById(code, { version: PR_VERSION, role: 'phone', slot: slotWanted });
  } catch (e) {
    app.innerHTML = `<h1>PADEL<span>·</span>RACKET</h1><p class="tip">Couldn't join game <b>${code}</b>: ${(e as Error).message}</p><button class="big alt" onclick="location.reload()">TRY AGAIN</button>`;
    return;
  }
  room.onMessage(PrMsg.Status, (s: PrStatus) => {
    const me = s.phones.find((p) => p.id === room?.sessionId);
    if (me && mySlot !== me.slot) {
      mySlot = me.slot;
      render();
    }
  });
  room.onMessage(PrMsg.Sig, (m: { from: string; data: RTCSessionDescriptionInit & RTCIceCandidateInit }) => void signal(m.from, m.data));
  room.onMessage(PrMsg.Ev, (m: { k: string; power?: number }) => {
    if (m.k === 'hit') feedback(m.power ?? 0.5);
  });
  room.onLeave(() => {
    room = null;
    streaming = false;
    app.innerHTML = `<h1>PADEL<span>·</span>RACKET</h1><p class="tip">The game closed the connection.</p><button class="big alt" onclick="location.reload()">RECONNECT</button>`;
  });
  render();
}

/** WebRTC (the game offers, we answer): a direct, unreliable data channel — newest motion only. */
async function signal(from: string, data: RTCSessionDescriptionInit & RTCIceCandidateInit): Promise<void> {
  hostId = from;
  if (data.type === 'offer') {
    pc?.close();
    pendingIce = [];
    remoteSet = false;
    pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    pc.ondatachannel = (e) => {
      dc = e.channel;
      dc.onclose = () => (dc = null);
    };
    pc.onicecandidate = (e) => e.candidate && room?.send(PrMsg.Sig, { to: hostId, data: e.candidate.toJSON() });
    const mine = pc;
    await mine.setRemoteDescription(data);
    if (pc !== mine) return;
    remoteSet = true;
    for (const c of pendingIce.splice(0)) await mine.addIceCandidate(c).catch(() => undefined);
    await pc.setLocalDescription(await pc.createAnswer());
    room?.send(PrMsg.Sig, { to: hostId, data: pc.localDescription?.toJSON() });
  } else if (data.candidate !== undefined) {
    if (pc && remoteSet) await pc.addIceCandidate(data).catch(() => undefined);
    else pendingIce.push(data);
  }
}

// ------------------------------------------------------------------ sensors

async function start(): Promise<void> {
  // iOS asks for motion access (it must be from this tap).
  type Perm = { requestPermission?: () => Promise<string> };
  try {
    for (const E of [DeviceOrientationEvent as unknown as Perm, DeviceMotionEvent as unknown as Perm]) {
      if (E.requestPermission && (await E.requestPermission()) !== 'granted') {
        status('Motion access was refused — allow it in Safari (aA → Website Settings) and try again.');
        return;
      }
    }
  } catch (e) {
    status(`Motion access failed: ${(e as Error).message}${window.isSecureContext ? '' : ' (this page must be https)'}`);
    return;
  }
  // A click on every hit, and keep the screen on.
  try {
    audio = new AudioContext();
    await audio.resume();
  } catch {
    /* silent */
  }
  void keepAwake();
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void keepAwake());
  // The phone's own attitude: the absolute reference (but jumpy held upright — its angles meet a
  // singularity exactly where a racket handle points — and a sample behind the gyro).
  addEventListener('deviceorientation', (e) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    const ref = fromEuler(e.alpha, e.beta, e.gamma);
    // (Our own clock, not the event's: some browsers' event times stand still or run coarse.)
    const now = performance.now();
    note([0, now, e.timeStamp, e.alpha, e.beta, e.gamma]);
    att.reference(ref);
    learnGyroAxes(ref, now);
  });
  // Ours: the gyroscope integrated every sample, gently held onto that attitude so it can't drift.
  addEventListener('devicemotion', (e) => {
    const r = e.rotationRate;
    if (!r || r.alpha === null || r.beta === null || r.gamma === null) return;
    gRaw = [r.alpha * D2R, r.beta * D2R, r.gamma * D2R];
    w = mapGyro(gRaw, axes.map, axes.sign);
    const now = performance.now();
    const ag = e.accelerationIncludingGravity;
    note([1, now, e.timeStamp, r.alpha, r.beta, r.gamma, ag?.x ?? 0, ag?.y ?? 0, ag?.z ?? 0, e.interval]);
    att.gyro(w, now);
    if (!att.q) return;
    q = att.q;
    // Until you centre it yourself: wherever the phone first points is "towards the screen".
    if (!centred && !autoCentred) {
      autoCentred = true;
      doCentre(false);
    }
    send(att.t);
  });
  streaming = true;
  render();
  setTimeout(() => {
    if (!q) status(window.isSecureContext ? 'No motion data from this phone.' : 'Motion needs the https page.');
  }, 1500);
}

/** Keep learning the gyro's axes; a wrong guess corrects itself within the first waggle. */
function learnGyroAxes(ref: Q, t: number): void {
  const changed = axes.feed(ref, t, gRaw);
  // Changed — or confirmed after we'd given up on the gyro: start clean from the attitude (what was
  // integrated on the wrong axes is worthless).
  if (!changed && !(axes.sure && !att.ok)) return;
  if (changed) localStorage.setItem('padel:gyro-map', `${axes.map},${axes.sign}`);
  att.restart();
}

/** The raw sensor events of the last ~25 s, to the dev server (for working out what a phone really sends). */
async function sendDiag(): Promise<void> {
  const b = document.getElementById('diag');
  const say = (t: string) => b && (b.textContent = t);
  say('Sending…');
  try {
    const body = JSON.stringify({ ua: navigator.userAgent, at: Date.now(), map: axes.map, sign: axes.sign, sure: axes.sure, gyroOk: att.ok, hand, centre, direct: dc?.readyState === 'open', rate, q, rows: diag.map((r) => r.map((x) => Math.round(x * 1000) / 1000)) });
    const res = await fetch('/__padel-diag', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    say(res.ok ? 'Sent ✓ — tell Claude it\'s there' : `Couldn't send (${res.status})`);
  } catch (e) {
    say(`Couldn't send: ${(e as Error).message}`);
  }
}

async function keepAwake(): Promise<void> {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
    wake = (await nav.wakeLock?.request('screen')) ?? null;
  } catch {
    wake = null;
  }
  void wake;
}

/** Centre: the way the top of the phone points now (flattened) becomes "towards the screen". */
function doCentre(byHand = true): void {
  if (!q) return;
  const v = rot(q, [0, 1, 0]);
  // Pointing straight up or down has no heading: keep the one we have.
  if (Math.hypot(v[0], v[1]) < 0.25) {
    if (byHand) status('Point the top of the phone at the screen (not at the ceiling), then tap CENTRE.');
    return;
  }
  const h = Math.atan2(v[0], v[1]);
  centre = [0, 0, Math.sin(h / 2), Math.cos(h / 2)];
  if (byHand) {
    centred = true;
    navigator.vibrate?.(20);
  }
}

function send(t: number): void {
  if (!q || !room) return;
  const qc = mul(centre, q);
  // [seq, the sample's time on the phone's clock (ms), orientation, angular velocity (device, rad/s), hand]
  const pkt: MotionPacket = [++seq, Math.round(t * 10) / 10, ...qc.map((x) => Math.round(x * 1e5) / 1e5), ...w.map((x) => Math.round(x * 1e3) / 1e3), hand];
  if (dc && dc.readyState === 'open') dc.send(JSON.stringify(pkt));
  else if (performance.now() - lastRelay > 14) {
    // No direct link (yet): through the server.
    lastRelay = performance.now();
    room.send(PrMsg.Motion, pkt);
  }
  rateN++;
  const now = performance.now();
  if (now - rateT > 1000) {
    rate = (rateN * 1000) / (now - rateT);
    rateN = 0;
    rateT = now;
    status(`${centred ? '' : 'Not centred yet · '}${dc?.readyState === 'open' ? 'direct link' : 'via server'} · ${Math.round(rate)} Hz · ${att.ok ? `gyro ${axes.map ? 'B' : 'A'}${axes.sign < 0 ? '−' : ''}${axes.sure ? ' ✓' : ''}` : 'attitude'}`);
  }
}

/** A racket that turns with the phone (as the game will see it), on a little dial. */
function gauge(): void {
  const c = document.getElementById('g') as HTMLCanvasElement | null;
  if (!c) return;
  requestAnimationFrame(gauge);
  const g = c.getContext('2d')!;
  const S = c.width;
  g.clearRect(0, 0, S, S);
  g.strokeStyle = 'rgba(255,255,255,0.15)';
  g.lineWidth = 4;
  g.beginPath();
  g.arc(S / 2, S / 2, S * 0.45, 0, Math.PI * 2);
  g.stroke();
  if (!q) return;
  // Game view (from behind you): right = centred east, up = up; the racket is the phone's top edge.
  const v = rot(mul(centre, q), [0, 1, 0]);
  const fwd = v[1];
  const x = S / 2 + v[0] * S * 0.36;
  const y = S / 2 - v[2] * S * 0.36;
  g.strokeStyle = '#e7f53a';
  g.lineWidth = 14;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(S / 2, S / 2);
  g.lineTo(x, y);
  g.stroke();
  g.fillStyle = fwd > 0 ? '#e7f53a' : '#3d8bff';
  g.beginPath();
  g.ellipse(x, y, S * 0.07, S * 0.09, Math.atan2(x - S / 2, -(y - S / 2)), 0, Math.PI * 2);
  g.fill();
}

function feedback(power: number): void {
  const f = document.getElementById('flash');
  if (f) {
    f.classList.add('on');
    setTimeout(() => f.classList.remove('on'), 60);
  }
  if (!audio) return;
  const t = audio.currentTime;
  const o = audio.createOscillator();
  const gn = audio.createGain();
  o.frequency.setValueAtTime(700 + power * 500, t);
  o.frequency.exponentialRampToValueAtTime(300, t + 0.08);
  gn.gain.setValueAtTime(0.4 + power * 0.5, t);
  gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
  o.connect(gn).connect(audio.destination);
  o.start(t);
  o.stop(t + 0.12);
}

if (import.meta.env.DEV) (window as unknown as { __ph: unknown }).__ph = () => ({ q, att, centre });
void connect();
