import './phone.css';
import { Client, type Room } from '@colyseus/sdk';
import { defaultServerUrl } from '../../net/serverUrl';
import { PR_VERSION, PrMsg, type PrStatus, type MotionPacket } from './protocol';

/**
 * The phone as the racket (MotionPlus-style): open from the QR code on the game, tap START, hold
 * the phone like a racket handle (top of the phone = the racket's tip, screen = its face), point it
 * at the game's screen and tap CENTRE. The phone's own gyro-fused orientation streams to the game
 * ~60 times a second, peer to peer on the home network (WebRTC), through the server if it must.
 * No app: Safari, over https (iOS only hands motion sensors to secure pages).
 */
type Q = [number, number, number, number]; // x, y, z, w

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
let qRef: Q | null = null;
let qEst: Q | null = null;
let lastMotionT = 0;
/** Gyro integration healthy (else: iOS's attitude, smoothed), and recent snaps back onto it. */
let gyroOk = true;
/** iOS's sign for acceleration (learnt from gravity), and the last linear acceleration (centred world). */
let accSign = 1;
let accW: [number, number, number] | null = null;
let snaps: number[] = [];
/** Heading: the last twist to iOS's attitude, and the part of it that was iOS jumping (ignored). */
let prevTwist = 0;
let headOff = 0;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
let w: [number, number, number] = [0, 0, 0];
let centre: Q = [0, 0, 0, 1];
let centred = false;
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
function mul(a: Q, b: Q): Q {
  return [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
}
function rot(qq: Q, v: [number, number, number]): [number, number, number] {
  const p = mul(mul(qq, [v[0], v[1], v[2], 0]), [-qq[0], -qq[1], -qq[2], qq[3]]);
  return [p[0], p[1], p[2]];
}

/** Turn q by the body-fixed angular velocity w (rad/s) for dt seconds. */
function integrate(qq: Q, ww: [number, number, number], dt: number): Q {
  const a = Math.hypot(...ww) * dt;
  if (a < 1e-9) return qq;
  const s = Math.sin(a / 2) / (a / dt);
  return norm(mul(qq, [ww[0] * s, ww[1] * s, ww[2] * s, Math.cos(a / 2)]));
}
function conj(a: Q): Q {
  return [-a[0], -a[1], -a[2], a[3]];
}
function cross(a: [number, number, number], b: [number, number, number]): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a: Q): Q {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l, a[3] / l];
}
function slerp(a: Q, b0: Q, k: number): Q {
  let b = b0;
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) {
    b = [-b[0], -b[1], -b[2], -b[3]];
    d = -d;
  }
  if (d > 0.9995) return norm([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k]);
  const th = Math.acos(d);
  const s0 = Math.sin((1 - k) * th) / Math.sin(th);
  const s1 = Math.sin(k * th) / Math.sin(th);
  return [a[0] * s0 + b[0] * s1, a[1] * s0 + b[1] * s1, a[2] * s0 + b[2] * s1, a[3] * s0 + b[3] * s1];
}

// ------------------------------------------------------------------ screens

function render(): void {
  if (!code) {
    app.innerHTML = `<h1>PADEL<span>·</span>RACKET</h1><p class="tip">Open this from the QR code on the game (Camera play → <b>Phone as racket</b>).</p>`;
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
    <div class="flash" id="flash"></div>`;
  app.querySelector('#centre')!.addEventListener('click', () => {
    doCentre();
    render();
  });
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
    pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    pc.ondatachannel = (e) => {
      dc = e.channel;
      dc.onclose = () => (dc = null);
    };
    pc.onicecandidate = (e) => e.candidate && room?.send(PrMsg.Sig, { to: hostId, data: e.candidate.toJSON() });
    await pc.setRemoteDescription(data);
    await pc.setLocalDescription(await pc.createAnswer());
    room?.send(PrMsg.Sig, { to: hostId, data: pc.localDescription?.toJSON() });
  } else if (data.candidate !== undefined && pc) {
    await pc.addIceCandidate(data).catch(() => undefined);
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
  // iOS's own attitude: the absolute reference (but jumpy held upright — its angles meet a singularity
  // exactly where a racket handle points).
  addEventListener('deviceorientation', (e) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    qRef = fromEuler(e.alpha, e.beta, e.gamma);
    if (!qEst) qEst = qRef;
  });
  // Ours: the gyroscope integrated every sample (silky, no singularities), gently pulled onto iOS's
  // attitude so it can't drift. If the two ever disagree badly, trust iOS's.
  addEventListener('devicemotion', (e) => {
    const r = e.rotationRate;
    if (!r || r.alpha === null || r.beta === null || r.gamma === null) return;
    const t = e.timeStamp;
    const dt = lastMotionT && t > lastMotionT ? Math.min(0.2, (t - lastMotionT) / 1000) : (e.interval || 16) / 1000;
    lastMotionT = t;
    const wPrev = w;
    w = [r.beta * D2R, r.gamma * D2R, r.alpha * D2R];
    if (!qEst) return;
    if (gyroOk) {
      // Trapezoid: the average of the last two rates over the gap (twice as accurate as either alone
      // when a sample comes late or not at all).
      qEst = integrate(qEst, [(w[0] + wPrev[0]) / 2, (w[1] + wPrev[1]) / 2, (w[2] + wPrev[2]) / 2], dt);
      if (qRef) {
        // Only the tilt is corrected — towards where gravity is (iOS's attitude knows that perfectly).
        // The heading is the gyro's alone, so it can never jump (iOS re-references its heading now and
        // then); a slow drift there is what CENTRE is for.
        const gE = rot(conj(qEst), [0, 0, 1]);
        const gR = rot(conj(qRef), [0, 0, 1]);
        const ax = cross(gE, gR);
        const sn = Math.hypot(...ax);
        const ang = Math.atan2(sn, gE[0] * gR[0] + gE[1] * gR[1] + gE[2] * gR[2]);
        if (ang > 0.6) {
          // Far off: the gyro's axes aren't what we think on this phone if this keeps happening.
          snaps = snaps.filter((x) => t - x < 5000);
          snaps.push(t);
          if (snaps.length > 4) gyroOk = false;
        }
        if (sn > 1e-9) {
          const th = ang > 0.6 ? ang : ang * (1 - Math.exp(-dt / 0.8));
          const a: [number, number, number] = [ax[0] / sn, ax[1] / sn, ax[2] / sn];
          const h = -th / 2;
          qEst = norm(mul(qEst, [a[0] * Math.sin(h), a[1] * Math.sin(h), a[2] * Math.sin(h), Math.cos(h)]));
        }
        // Heading: the gyro's, but held onto iOS's slowly (~1.5 s), so a dropped or late sample can't
        // leave it off for good — while a sudden jump in iOS's heading (it re-references now and then)
        // is ignored, not followed. The twist about the vertical between the two, wherever the phone
        // points (no ill-defined "heading" of an upright phone).
        const d = mul(qRef, conj(qEst));
        let tw = 2 * Math.atan2(d[2], d[3]);
        tw = wrap(tw);
        // Only while the phone turns slowly: mid-swing the two streams are a sample apart, which isn't drift.
        if (Math.hypot(...w) < 1.5) {
          const jump = wrap(tw - prevTwist);
          if (Math.abs(jump) > 0.06) headOff = wrap(headOff + jump);
          const corr = wrap(tw - headOff) * (1 - Math.exp(-dt / 1.5));
          qEst = norm(mul([0, 0, Math.sin(corr / 2), Math.cos(corr / 2)], qEst));
        }
        prevTwist = tw;
      }
    } else if (qRef) qEst = slerp(qEst, qRef, 1 - Math.exp(-dt / 0.03));
    q = qEst;
    // Linear acceleration (the hand's movement, gravity removed), turned into the centred world. Which
    // way iOS signs it is checked against gravity itself: "including gravity", rotated to the world,
    // should point up.
    const ag = e.accelerationIncludingGravity;
    if (ag && ag.x !== null && ag.y !== null && ag.z !== null) {
      const up = rot(q, [ag.x, ag.y, ag.z])[2];
      if (Math.abs(up) > 6) accSign += ((up > 0 ? 1 : -1) - accSign) * 0.05;
    }
    const al = e.acceleration;
    if (al && al.x !== null && al.y !== null && al.z !== null) {
      const sg = accSign >= 0 ? 1 : -1;
      accW = rot(mul(centre, q), [al.x * sg, al.y * sg, al.z * sg])
    } else accW = null;
    send(t);
  });
  streaming = true;
  render();
  setTimeout(() => {
    if (!q) status(window.isSecureContext ? 'No motion data from this phone.' : 'Motion needs the https page.');
  }, 1500);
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
function doCentre(): void {
  if (!q) return;
  const v = rot(q, [0, 1, 0]);
  const h = Math.atan2(v[0], v[1]);
  centre = [0, 0, Math.sin(h / 2), Math.cos(h / 2)];
  centred = true;
}

function send(t: number): void {
  if (!q || !room) return;
  const qc = mul(centre, q);
  // [seq, the sample's time on the phone's clock (ms), orientation, angular velocity (device, rad/s), hand]
  const pkt: MotionPacket = [++seq, Math.round(t * 10) / 10, ...qc.map((x) => Math.round(x * 1e5) / 1e5), ...w.map((x) => Math.round(x * 1e3) / 1e3), hand, ...(accW ? accW.map((x) => Math.round(x * 1e3) / 1e3) : [])];
  if (dc && dc.readyState === 'open') dc.send(JSON.stringify(pkt));
  else if (performance.now() - lastRelay > 25) {
    // No direct link (yet): through the server, a little less often.
    lastRelay = performance.now();
    room.send(PrMsg.Motion, pkt);
  }
  rateN++;
  const now = performance.now();
  if (now - rateT > 1000) {
    rate = (rateN * 1000) / (now - rateT);
    rateN = 0;
    rateT = now;
    status(`${centred ? '' : 'Not centred yet · '}${dc?.readyState === 'open' ? 'direct link' : 'via server'} · ${Math.round(rate)} Hz · ${gyroOk ? 'gyro' : 'attitude'}`);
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

if (import.meta.env.DEV) (window as unknown as { __ph: unknown }).__ph = () => ({ q, qRef, qEst, centre, gyroOk });
void connect();
