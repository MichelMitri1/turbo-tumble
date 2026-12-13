import { ALIENS, COLORS, POWERS, WORLD_H, WORLD_W, arc, type AlienKind } from './game';
import { SG_SNAP_HZ, type AlienStatus, type SgBodies, type SgBody, type SgEvent, type SgPlayer, type SgSnap } from './protocol';

/**
 * The dome, drawn on a 2D canvas: a neon arena floating in a nebula, glowing astronauts, aliens that
 * light up in your colour before they strike. Bodies are interpolated ~110 ms behind the server's
 * 20 Hz snapshots.
 */
const DELAY = 110;
export const GREY = '#7d8199';
const RED = '#ff2a4a';

interface Sample { t: number; x: number; y: number; a: number }
interface View { def: SgBody; hist: Sample[] }
interface AlState { status: AlienStatus; color: number; hp: number; fuse: number; at: number; flash: number }
interface Part { x: number; y: number; vx: number; vy: number; life: number; max: number; kind: 'spark' | 'ring' | 'text' | 'flash' | 'streak' | 'smoke'; col: string; size: number; text?: string; x2?: number; y2?: number }

const hexA = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
export const colOf = (i: number) => (i >= 0 ? COLORS[i % COLORS.length]! : GREY);

export class Dome {
  bodies = new Map<number, View>();
  al = new Map<number, AlState>();
  parts: Part[] = [];
  shake = 0;
  players: SgPlayer[] = [];
  aims: Record<string, [number, number]> = {};
  prism = false;
  shield = false;
  onEvent: ((e: SgEvent) => void) | null = null;
  private hurtAt = new Map<string, number>();
  private stars: Array<[number, number, number, number]> = [];
  private bg: HTMLCanvasElement | null = null;

  constructor(private now: () => number) {
    for (let i = 0; i < 180; i++) this.stars.push([Math.random(), Math.random(), Math.random() * 1.6 + 0.3, Math.random() * 6]);
  }

  bodiesMsg(m: SgBodies, now: number): void {
    if (m.reset) { this.bodies.clear(); this.al.clear(); this.parts = []; }
    for (const d of m.add) this.bodies.set(d.id, { def: d, hist: [{ t: now - 1000, x: d.x, y: d.y, a: 'a' in d ? d.a : 0 }] });
  }

  snap(s: SgSnap): void {
    const b = s.b;
    for (let i = 0; i < b.length; i += 4) {
      const v = this.bodies.get(b[i]!);
      if (!v) continue;
      const last = v.hist[v.hist.length - 1]!;
      if (s.t - last.t > 1500 / SG_SNAP_HZ) v.hist.push({ ...last, t: s.t - 1000 / SG_SNAP_HZ });
      v.hist.push({ t: s.t, x: b[i + 1]! / 100, y: b[i + 2]! / 100, a: b[i + 3]! / 100 });
      if (v.hist.length > 6) v.hist.splice(0, v.hist.length - 6);
    }
    for (let i = 0; i < s.al.length; i += 5) {
      const id = s.al[i]!;
      const prev = this.al.get(id);
      const st = { status: s.al[i + 1] as AlienStatus, color: s.al[i + 2]!, hp: s.al[i + 3]!, fuse: s.al[i + 4]! / 10, at: s.t, flash: prev?.flash ?? 0 };
      if (prev && st.hp < prev.hp) st.flash = s.t;
      this.al.set(id, st);
    }
    for (const id of s.gone) this.bodies.delete(id);
    for (const e of s.ev) this.event(e, s.t);
  }

  private pid(p: string) { return this.players.find((x) => x.id === p); }

  private event(e: SgEvent, t: number): void {
    switch (e.k) {
      case 'hit': this.sparks(e.x, e.y, '#fff7c2', 6 + e.f * 10, 6 + e.f * 8); if (e.f > 0.6) this.shake = Math.max(this.shake, 0.3); break;
      case 'boom': {
        const col = e.col >= 0 ? colOf(e.col) : '#ff7a2a';
        this.add({ x: e.x, y: e.y, vx: 0, vy: 0, life: 0.5, max: 0.5, kind: 'ring', col, size: e.r });
        this.add({ x: e.x, y: e.y, vx: 0, vy: 0, life: 0.25, max: 0.25, kind: 'flash', col: '#fff3d0', size: e.r * 0.8 });
        this.sparks(e.x, e.y, col, 24, 12);
        for (let i = 0; i < 8; i++) this.add({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 3, vy: Math.random() * 2, life: 1.2, max: 1.2, kind: 'smoke', col: '#3a2a55', size: 0.6 + Math.random() * 0.6 });
        this.shake = Math.max(this.shake, Math.min(1, e.r / 3));
        break;
      }
      case 'kill': {
        const pl = this.pid(e.p);
        const col = pl ? colOf(pl.color) : '#fff';
        this.add({ x: e.x, y: e.y, vx: 0, vy: 0, life: 0.6, max: 0.6, kind: 'ring', col, size: ALIENS[e.kind].r * 2.6 });
        this.add({ x: e.x, y: e.y, vx: 0, vy: 0, life: 0.22, max: 0.22, kind: 'flash', col: '#ffffff', size: ALIENS[e.kind].r * 1.6 });
        this.sparks(e.x, e.y, col, 34, 14);
        if (e.cash) this.text(e.x, e.y + 1, `+${e.cash}◈`, col, 1.1);
        this.shake = Math.max(this.shake, 0.45);
        break;
      }
      case 'dmg': this.text(e.x, e.y + 0.3, String(e.n), e.col >= 0 ? colOf(e.col) : '#fff', 0.75); break;
      case 'hurt': this.hurtAt.set(e.p, t); break;
      case 'ko': { const v = this.playerView(e.p); if (v) { const p = this.pos(v, t); this.text(p.x, p.y + 1, 'KO!', RED, 1); this.sparks(p.x, p.y, RED, 16, 8); } break; }
      case 'revive': { const v = this.playerView(e.p); if (v) { const p = this.pos(v, t); this.add({ x: p.x, y: p.y, vx: 0, vy: 0, life: 0.7, max: 0.7, kind: 'ring', col: '#4dff8a', size: 2.2 }); this.text(p.x, p.y + 1.1, 'REVIVED!', '#4dff8a', 0.9); } break; }
      case 'grab': {
        const v = this.playerView(e.p);
        const p = v ? this.pos(v, t) : { x: WORLD_W / 2, y: WORLD_H / 2 };
        this.add({ x: p.x, y: p.y, vx: 0, vy: 0, life: 0.8, max: 0.8, kind: 'ring', col: POWERS[e.power].col, size: 4 });
        this.text(p.x, p.y + 1.2, POWERS[e.power].name.toUpperCase(), POWERS[e.power].col, 1);
        break;
      }
      case 'tele': this.add({ x: e.x, y: e.y, vx: 0, vy: 0, life: 0.35, max: 0.35, kind: 'streak', col: RED, size: 0.5, x2: e.x2, y2: e.y2 }); this.sparks(e.x2, e.y2, RED, 10, 5); break;
      case 'port': this.sparks(e.x, e.y, '#5aa8ff', 10, 5); this.sparks(e.x2, e.y2, '#5aa8ff', 14, 6); break;
      case 'heal': this.text(e.x, e.y + 0.9, '+20', '#4dff8a', 0.8); this.sparks(e.x, e.y, '#4dff8a', 8, 4); break;
      case 'bounce': this.sparks(e.x, e.y, '#ff3ea5', 8, 6); break;
      case 'barrier': { const v = this.bodies.get(e.id); if (v && v.def.k === 'barrier') v.def.color = e.color; break; }
      case 'nope': this.text(e.x, e.y + 0.9, '✕', '#ffffff', 0.7); break;
      case 'fling': break;
    }
    this.onEvent?.(e);
  }

  private playerView(p: string): View | undefined {
    for (const v of this.bodies.values()) if (v.def.k === 'player' && v.def.p === p) return v;
    return undefined;
  }

  private add(p: Part): void { if (this.parts.length < 500) this.parts.push(p); }
  private sparks(x: number, y: number, col: string, n: number, sp: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = sp * (0.3 + Math.random() * 0.7);
      this.add({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35 + Math.random() * 0.35, max: 0.7, kind: 'spark', col, size: 0.08 + Math.random() * 0.08 });
    }
  }
  private text(x: number, y: number, text: string, col: string, s = 1): void {
    this.add({ x, y, vx: 0, vy: 1.4, life: 1.1, max: 1.1, kind: 'text', col, size: s, text });
  }

  pos(v: View, t: number): Sample {
    const h = v.hist;
    if (t <= h[0]!.t) return h[0]!;
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1]!, b = h[i]!;
      if (t >= a.t) {
        if (t >= b.t) return b;
        const f = (t - a.t) / (b.t - a.t);
        return { t, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, a: a.a + (b.a - a.a) * f };
      }
    }
    return h[h.length - 1]!;
  }

  // ------------------------------------------------------------------ drawing

  /** Draw the whole frame. `S` is pixels per world unit, (ox, oy) the arena's top-left on the canvas. */
  draw(c: CanvasRenderingContext2D, w: number, h: number, dt: number): void {
    const t = this.now() - DELAY;
    const S = Math.min(w / (WORLD_W + 2.4), h / (WORLD_H + 2.6));
    const ox = (w - WORLD_W * S) / 2, oy = (h - WORLD_H * S) / 2 + S * 0.55;
    this.background(c, w, h, S, ox, oy);
    c.save();
    if (this.shake > 0) { c.translate((Math.random() - 0.5) * this.shake * 14, (Math.random() - 0.5) * this.shake * 14); this.shake = Math.max(0, this.shake - dt * 2.4); }
    c.translate(ox, oy + WORLD_H * S);
    c.scale(S, -S);
    const sec = performance.now() / 1000;
    // Statics first.
    for (const v of this.bodies.values()) {
      const d = v.def;
      if (d.k === 'plat' || d.k === 'pad') this.platform(c, d.x, d.y, d.w, d.a, d.k === 'pad', sec);
      else if (d.k === 'portal') this.portal(c, d.x, d.y, sec, d.id);
      else if (d.k === 'barrier') this.barrier(c, d.x, d.y, d.h, d.color, sec);
      else if (d.k === 'mine') this.mine(c, d.x, d.y, sec);
      else if (d.k === 'ring') this.mendRing(c, d.x, d.y, d.r, sec);
      else if (d.k === 'orb') this.orb(c, d.x, d.y, d.power, sec);
    }
    // Aim outlines under the bodies.
    for (const v of this.bodies.values()) {
      if (v.def.k !== 'player') continue;
      const aim = this.aims[v.def.p];
      const pl = this.pid(v.def.p);
      if (!aim || !pl || pl.ko || !pl.ready) continue;
      const p = this.pos(v, t);
      this.aimArc(c, p.x, p.y, aim[0], aim[1], colOf(pl.color), sec);
    }
    for (const v of this.bodies.values()) {
      const d = v.def;
      if (d.k === 'alien') { const p = this.pos(v, t); this.alien(c, d.id, d.kind, d.r, p.x, p.y, sec); }
      else if (d.k === 'shot') { const p = this.pos(v, t); this.shot(c, d.kind, d.r, d.color, p.x, p.y, sec); }
    }
    for (const v of this.bodies.values()) {
      if (v.def.k !== 'player') continue;
      const p = this.pos(v, t);
      this.astronaut(c, v.def.p, v.def.color, p.x, p.y, p.a, sec);
    }
    this.particles(c, dt);
    c.restore();
    // Names over everything, unflipped.
    c.save();
    c.textAlign = 'center';
    for (const v of this.bodies.values()) {
      if (v.def.k !== 'player') continue;
      const pl = this.pid(v.def.p);
      if (!pl) continue;
      const p = this.pos(v, t);
      const sx = ox + p.x * S, sy = oy + (WORLD_H - p.y) * S;
      c.font = `700 ${Math.round(S * 0.42)}px "Chakra Petch", system-ui`;
      c.fillStyle = colOf(pl.color);
      c.shadowColor = '#000';
      c.shadowBlur = 6;
      c.fillText(pl.name, sx, sy - S * 1.15);
      c.shadowBlur = 0;
      // Health bar.
      const bw = S * 1.3, bh = S * 0.14;
      c.fillStyle = 'rgba(0,0,0,.6)';
      c.fillRect(sx - bw / 2, sy - S * 0.98, bw, bh);
      c.fillStyle = pl.ko ? RED : pl.hp > 50 ? '#4dff8a' : pl.hp > 25 ? '#ffe23a' : RED;
      c.fillRect(sx - bw / 2, sy - S * 0.98, (bw * Math.max(0, pl.hp)) / 100, bh);
      if (pl.ko) {
        c.font = `800 ${Math.round(S * 0.36)}px "Chakra Petch", system-ui`;
        c.fillStyle = '#fff';
        c.fillText('BUMP ME!', sx, sy + S * 1.3);
      }
    }
    c.restore();
  }

  private background(c: CanvasRenderingContext2D, w: number, h: number, S: number, ox: number, oy: number): void {
    if (!this.bg || this.bg.width !== w || this.bg.height !== h) {
      const b = document.createElement('canvas');
      b.width = w; b.height = h;
      const g = b.getContext('2d')!;
      const sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#0b0322'); sky.addColorStop(0.55, '#150838'); sky.addColorStop(1, '#06021a');
      g.fillStyle = sky; g.fillRect(0, 0, w, h);
      for (const [x, y, r, col] of [[0.15, 0.2, 0.45, '#ff2fb0'], [0.85, 0.3, 0.5, '#2de2ff'], [0.55, 0.85, 0.55, '#7a3dff'], [0.3, 0.75, 0.3, '#ff8a1f']] as const) {
        const n = g.createRadialGradient(x * w, y * h, 0, x * w, y * h, r * w);
        n.addColorStop(0, hexA(col, 0.16)); n.addColorStop(1, hexA(col, 0));
        g.fillStyle = n; g.fillRect(0, 0, w, h);
      }
      // The arena floor: a glowing perspective grid.
      const AW = WORLD_W * S, AH = WORLD_H * S;
      g.save();
      g.beginPath();
      this.arenaPath(g, ox, oy, S);
      g.clip();
      const inner = g.createLinearGradient(0, oy, 0, oy + AH);
      inner.addColorStop(0, 'rgba(20,6,50,.75)'); inner.addColorStop(1, 'rgba(40,8,70,.85)');
      g.fillStyle = inner; g.fillRect(ox, oy, AW, AH);
      g.strokeStyle = 'rgba(167,123,255,.13)'; g.lineWidth = 1;
      const hor = oy + AH * 0.62;
      for (let i = -12; i <= 12; i++) { g.beginPath(); g.moveTo(ox + AW / 2 + i * S * 0.9, hor); g.lineTo(ox + AW / 2 + i * S * 4.2, oy + AH); g.stroke(); }
      for (let i = 0; i < 9; i++) { const y = hor + (AH - (hor - oy)) * Math.pow(i / 8, 1.8); g.beginPath(); g.moveTo(ox, y); g.lineTo(ox + AW, y); g.stroke(); }
      g.strokeStyle = 'rgba(45,226,255,.06)';
      for (let i = 1; i < 16; i++) { g.beginPath(); g.moveTo(ox + i * S * 2, oy); g.lineTo(ox + i * S * 2, hor); g.stroke(); }
      g.restore();
      // The dome's ribs above.
      g.strokeStyle = 'rgba(255,62,165,.22)'; g.lineWidth = 2;
      for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(w / 2, oy + 10, AW * (0.32 + i * 0.05), S * (2 + i * 0.9), 0, Math.PI, 0); g.stroke(); }
      this.bg = b;
    }
    c.drawImage(this.bg, 0, 0);
    const sec = performance.now() / 1000;
    for (const [x, y, r, ph] of this.stars) {
      c.fillStyle = `rgba(255,255,255,${0.25 + 0.35 * Math.sin(sec * 1.7 + ph) ** 2})`;
      c.fillRect(x * w, y * h, r, r);
    }
    // The audience: saucers bobbing along the sides of the dome.
    for (let i = 0; i < 15; i++) {
      const x = ox + ((i + 0.5) * WORLD_W * S) / 15 + Math.sin(i * 7) * S * 0.4;
      const y = oy - S * (0.85 + 0.25 * Math.abs(Math.sin(i * 3.1))) + Math.sin(sec * 1.5 + i) * 3;
      this.saucer(c, x, y, S * 0.55, sec + i, i);
    }
    // Neon rim of the arena.
    c.save();
    c.lineJoin = 'round';
    for (const [col, lw, a] of [['#2de2ff', S * 0.55, 0.12], ['#2de2ff', S * 0.22, 0.35], ['#c9f8ff', S * 0.07, 1]] as const) {
      c.strokeStyle = hexA(col, a); c.lineWidth = lw;
      c.beginPath(); this.arenaPath(c, ox, oy, S); c.stroke();
    }
    c.restore();
  }

  private arenaPath(g: CanvasRenderingContext2D, ox: number, oy: number, S: number): void {
    const W = WORLD_W, H = WORLD_H, k = 1.6;
    const pts: Array<[number, number]> = [[k, 0], [W - k, 0], [W, k], [W, H - k * 1.4], [W - k * 1.4, H], [k * 1.4, H], [0, H - k * 1.4], [0, k]];
    pts.forEach(([x, y], i) => (i ? g.lineTo(ox + x * S, oy + (H - y) * S) : g.moveTo(ox + x * S, oy + (H - y) * S)));
    g.closePath();
  }

  private saucer(c: CanvasRenderingContext2D, x: number, y: number, s: number, ph: number, i: number): void {
    c.save();
    c.translate(x, y);
    c.fillStyle = 'rgba(150,170,220,.18)';
    c.beginPath(); c.ellipse(0, -s * 0.18, s * 0.38, s * 0.3, 0, Math.PI, 0); c.fill();
    c.fillStyle = '#1d1440'; c.strokeStyle = 'rgba(167,123,255,.6)'; c.lineWidth = 1.5;
    c.beginPath(); c.ellipse(0, 0, s, s * 0.28, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    for (let j = 0; j < 5; j++) {
      const on = Math.sin(ph * 4 + j * 1.3) > 0.2;
      c.fillStyle = on ? colOf((i + j) % 6) : '#3a2f66';
      c.beginPath(); c.arc((j - 2) * s * 0.36, s * 0.04, s * 0.08, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }

  private glowStroke(c: CanvasRenderingContext2D, col: string, lw: number, path: () => void, glow = 3): void {
    c.strokeStyle = hexA(col, 0.18); c.lineWidth = lw * glow; c.beginPath(); path(); c.stroke();
    c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); path(); c.stroke();
  }

  private platform(c: CanvasRenderingContext2D, x: number, y: number, w: number, a: number, pad: boolean, sec: number): void {
    c.save();
    c.translate(x, y); c.rotate(a);
    const hh = pad ? 0.2 : 0.25;
    c.fillStyle = pad ? '#2a0a2a' : '#120a2c';
    c.fillRect(-w / 2, -hh, w, hh * 2);
    const col = pad ? '#ff3ea5' : '#2de2ff';
    c.lineJoin = 'round';
    this.glowStroke(c, col, 0.06, () => c.rect(-w / 2, -hh, w, hh * 2));
    if (pad) {
      c.strokeStyle = hexA('#ff3ea5', 0.6 + 0.4 * Math.sin(sec * 8)); c.lineWidth = 0.06;
      for (let i = -1; i <= 1; i++) { c.beginPath(); c.moveTo(i * 0.6 - 0.25, 0.32); c.lineTo(i * 0.6, 0.55); c.lineTo(i * 0.6 + 0.25, 0.32); c.stroke(); }
    }
    c.restore();
  }

  private portal(c: CanvasRenderingContext2D, x: number, y: number, sec: number, id: number): void {
    c.save(); c.translate(x, y);
    for (let i = 0; i < 4; i++) {
      c.rotate(sec * (id % 2 ? 1.2 : -1.2) + i);
      c.strokeStyle = hexA('#5aa8ff', 0.25 + i * 0.18); c.lineWidth = 0.08;
      c.beginPath(); c.ellipse(0, 0, 0.85 - i * 0.14, 0.55 - i * 0.08, 0, 0.2, Math.PI * 1.6); c.stroke();
    }
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 0.8);
    g.addColorStop(0, 'rgba(160,210,255,.7)'); g.addColorStop(1, 'rgba(90,168,255,0)');
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, 0.8, 0, Math.PI * 2); c.fill();
    c.restore();
  }

  private barrier(c: CanvasRenderingContext2D, x: number, y: number, h: number, color: number, sec: number): void {
    const col = colOf(color);
    c.save(); c.translate(x, y);
    c.fillStyle = hexA(col, 0.12 + 0.06 * Math.sin(sec * 9)); c.fillRect(-0.32, -h / 2, 0.64, h);
    this.glowStroke(c, col, 0.07, () => { c.moveTo(0, -h / 2); for (let i = 1; i <= 12; i++) c.lineTo((Math.random() - 0.5) * 0.18, -h / 2 + (h * i) / 12); }, 4);
    c.fillStyle = '#ddd'; c.fillRect(-0.3, h / 2, 0.6, 0.18); c.fillRect(-0.3, -h / 2 - 0.18, 0.6, 0.18);
    c.restore();
  }

  private mine(c: CanvasRenderingContext2D, x: number, y: number, sec: number): void {
    c.save(); c.translate(x, y);
    c.fillStyle = '#2b1030'; c.strokeStyle = '#ff2a4a'; c.lineWidth = 0.06;
    for (let i = 0; i < 8; i++) { c.rotate(Math.PI / 4); c.beginPath(); c.moveTo(0, 0.3); c.lineTo(0, 0.48); c.stroke(); }
    c.beginPath(); c.arc(0, 0, 0.32, 0, Math.PI * 2); c.fill(); c.stroke();
    if (Math.sin(sec * 6) > 0) { c.fillStyle = '#ff2a4a'; c.beginPath(); c.arc(0, 0, 0.12, 0, Math.PI * 2); c.fill(); }
    c.restore();
  }

  private mendRing(c: CanvasRenderingContext2D, x: number, y: number, r: number, sec: number): void {
    c.save(); c.translate(x, y);
    const g = c.createRadialGradient(0, 0, r * 0.3, 0, 0, r);
    g.addColorStop(0, 'rgba(77,255,138,.04)'); g.addColorStop(1, 'rgba(77,255,138,.22)');
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
    c.setLineDash([0.4, 0.25]); c.lineDashOffset = -sec;
    this.glowStroke(c, '#4dff8a', 0.07, () => c.arc(0, 0, r, 0, Math.PI * 2));
    c.setLineDash([]);
    c.fillStyle = hexA('#4dff8a', 0.5); c.fillRect(-0.12, -0.45, 0.24, 0.9); c.fillRect(-0.45, -0.12, 0.9, 0.24);
    c.restore();
  }

  private orb(c: CanvasRenderingContext2D, x: number, y: number, power: keyof typeof POWERS, sec: number): void {
    const col = POWERS[power].col;
    c.save(); c.translate(x, y + Math.sin(sec * 2.5) * 0.15);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1.2);
    g.addColorStop(0, hexA(col, 0.5)); g.addColorStop(1, hexA(col, 0));
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, 1.2, 0, Math.PI * 2); c.fill();
    c.rotate(sec * 1.4);
    c.fillStyle = '#140a30';
    const hex = () => { for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; i ? c.lineTo(Math.cos(a) * 0.62, Math.sin(a) * 0.62) : c.moveTo(Math.cos(a) * 0.62, Math.sin(a) * 0.62); } c.closePath(); };
    c.beginPath(); hex(); c.fill();
    this.glowStroke(c, power === 'prism' ? `hsl(${(sec * 200) % 360},100%,65%)` : col, 0.07, hex);
    c.rotate(-sec * 1.4);
    c.scale(1, -1);
    c.fillStyle = col; c.font = '700 0.7px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(POWERS[power].icon, 0, 0.04);
    c.restore();
  }

  private aimArc(c: CanvasRenderingContext2D, x: number, y: number, a: number, p: number, col: string, sec: number): void {
    const pts = arc(x, y, a, p, 20, 0.04, this.prism);
    c.save();
    c.fillStyle = col;
    pts.forEach(([px, py], i) => {
      const r = 0.11 * (1 - i / pts.length) + 0.04;
      c.globalAlpha = 0.9 - i / pts.length * 0.7 + 0.1 * Math.sin(sec * 10 - i);
      c.beginPath(); c.arc(px, py, r, 0, Math.PI * 2); c.fill();
    });
    // The ghost outline where you'd be after a moment.
    const end = pts[Math.min(pts.length - 1, 9)]!;
    c.globalAlpha = 0.5; c.strokeStyle = col; c.lineWidth = 0.05; c.setLineDash([0.12, 0.1]);
    c.beginPath(); c.arc(end[0], end[1], 0.55, 0, Math.PI * 2); c.stroke();
    c.restore();
  }

  private astronaut(c: CanvasRenderingContext2D, p: string, color: number, x: number, y: number, a: number, sec: number): void {
    const pl = this.pid(p);
    const col = colOf(color);
    const ko = !!pl?.ko;
    const hurt = (this.hurtAt.get(p) ?? -1e9) > this.now() - DELAY - 220;
    c.save(); c.translate(x, y);
    // Glow.
    const g = c.createRadialGradient(0, 0, 0.3, 0, 0, 1.3);
    g.addColorStop(0, hexA(ko ? '#888888' : col, ko ? 0.15 : 0.35)); g.addColorStop(1, hexA(col, 0));
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, 1.3, 0, Math.PI * 2); c.fill();
    if (this.shield && !ko) { c.strokeStyle = hexA('#2de2ff', 0.5 + 0.3 * Math.sin(sec * 6)); c.lineWidth = 0.08; c.beginPath(); c.arc(0, 0, 0.85, 0, Math.PI * 2); c.stroke(); }
    if (ko) { c.setLineDash([0.2, 0.15]); c.lineDashOffset = sec; c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 0.05; c.beginPath(); c.arc(0, 0, 0.9, 0, Math.PI * 2); c.stroke(); c.setLineDash([]); }
    c.rotate(a);
    const suit = ko ? '#8a8d9e' : hurt ? '#ffffff' : this.prism ? `hsl(${(sec * 240 + color * 60) % 360},100%,62%)` : col;
    // Backpack, limbs, body.
    c.fillStyle = '#d8dbe8'; c.fillRect(-0.48, -0.32, 0.22, 0.55);
    c.strokeStyle = suit; c.lineWidth = 0.2; c.lineCap = 'round';
    const k = ko ? 0.25 : Math.sin(sec * 9) * 0.12;
    c.beginPath(); c.moveTo(-0.15, -0.38); c.lineTo(-0.3, -0.62 + k); c.moveTo(0.15, -0.38); c.lineTo(0.3, -0.62 - k); c.moveTo(-0.3, -0.05); c.lineTo(-0.55, -0.25 - k); c.moveTo(0.3, -0.05); c.lineTo(0.58, -0.2 + k); c.stroke();
    c.fillStyle = suit; c.beginPath(); c.ellipse(0, -0.15, 0.34, 0.32, 0, 0, Math.PI * 2); c.fill();
    // Helmet + visor.
    c.fillStyle = '#eef0f8'; c.beginPath(); c.arc(0, 0.2, 0.36, 0, Math.PI * 2); c.fill();
    c.strokeStyle = suit; c.lineWidth = 0.05; c.stroke();
    c.fillStyle = ko ? '#3a3d4a' : '#160c2c'; c.beginPath(); c.ellipse(0.06, 0.2, 0.25, 0.19, 0, 0, Math.PI * 2); c.fill();
    if (ko) {
      c.strokeStyle = '#fff'; c.lineWidth = 0.05;
      for (const ex of [-0.04, 0.16]) { c.beginPath(); c.moveTo(ex - 0.05, 0.25); c.lineTo(ex + 0.05, 0.15); c.moveTo(ex - 0.05, 0.15); c.lineTo(ex + 0.05, 0.25); c.stroke(); }
    } else {
      c.fillStyle = hexA(col, 0.9); c.beginPath(); c.ellipse(0.13, 0.26, 0.08, 0.05, -0.4, 0, Math.PI * 2); c.fill();
    }
    c.restore();
    if (pl?.stunned) {
      c.save(); c.translate(x, y + 0.75);
      for (let i = 0; i < 3; i++) { const an = sec * 4 + (i * Math.PI * 2) / 3; c.fillStyle = '#ffe23a'; c.beginPath(); c.arc(Math.cos(an) * 0.45, Math.sin(an) * 0.15, 0.09, 0, Math.PI * 2); c.fill(); }
      c.restore();
    } else if (pl?.ready && !ko) {
      c.save(); c.strokeStyle = hexA(col, 0.55); c.lineWidth = 0.04; c.beginPath(); c.arc(x, y, 0.72 + 0.05 * Math.sin(sec * 6), 0, Math.PI * 2); c.stroke(); c.restore();
    }
  }

  private alien(c: CanvasRenderingContext2D, id: number, kind: AlienKind, r: number, x: number, y: number, sec: number): void {
    const st = this.al.get(id) ?? { status: 0 as AlienStatus, color: -1, hp: 100, fuse: 0, at: 0, flash: 0 };
    const pulse = 0.5 + 0.5 * Math.sin(sec * (st.status === 1 ? 12 : 5) + id);
    let body = GREY, glow = 0.12, line = '#c9ccdc';
    if (st.status === 1) { body = colOf(st.color); glow = 0.25 + pulse * 0.35; line = '#fff'; }
    else if (st.status === 2 || st.status === 3) { body = Math.sin(sec * 30) > 0 ? RED : colOf(st.color); glow = 0.55; line = '#fff'; }
    else if (st.status === 4) { body = colOf(st.color); glow = 0.45; line = '#fff'; }
    else if (st.status === 6) { body = '#9fd8ff'; glow = 0.3; line = '#e8f8ff'; }
    const flash = this.now() - DELAY - st.flash < 120;
    if (flash) body = '#ffffff';
    c.save(); c.translate(x, y);
    const g = c.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 2.1);
    g.addColorStop(0, hexA(body.startsWith('#') ? body : '#ffffff', glow)); g.addColorStop(1, hexA(body.startsWith('#') ? body : '#ffffff', 0));
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, r * 2.1, 0, Math.PI * 2); c.fill();
    if (kind === 'fuzebelly' && st.status === 2) {
      c.fillStyle = hexA(RED, 0.1 + 0.08 * Math.sin(sec * 14)); c.beginPath(); c.arc(0, 0, 3.1, 0, Math.PI * 2); c.fill();
      c.setLineDash([0.3, 0.2]); c.strokeStyle = RED; c.lineWidth = 0.08; c.beginPath(); c.arc(0, 0, 3.1, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
    }
    const bob = Math.sin(sec * 2 + id) * 0.06 * r;
    c.translate(0, bob);
    c.fillStyle = body;
    c.strokeStyle = line; c.lineWidth = 0.06;
    this.alienShape(c, kind, r, sec, id, st.status);
    // Eyes.
    this.alienEyes(c, kind, r, st.status, sec);
    if (st.status === 4) {
      c.setLineDash([0.25, 0.18]); c.lineDashOffset = -sec * 2;
      c.strokeStyle = colOf(st.color); c.lineWidth = 0.1;
      c.beginPath(); c.arc(0, 0, r + 0.32, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
      c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 0.05;
      c.beginPath(); c.moveTo(-r * 0.2, r * 0.7); c.lineTo(0, r * 0.3); c.lineTo(-r * 0.15, 0); c.lineTo(r * 0.1, -r * 0.4); c.stroke();
    }
    if (st.status === 5) for (let i = 0; i < 3; i++) { const an = sec * 4 + (i * Math.PI * 2) / 3; c.fillStyle = '#ffe23a'; c.beginPath(); c.arc(Math.cos(an) * r * 0.8, r + 0.2 + Math.sin(an) * 0.12, 0.09, 0, Math.PI * 2); c.fill(); }
    c.restore();
    // Health bar (unflipped text is drawn later; bars are plain rects).
    if (st.status !== 4 && kind !== 'glopling') {
      const bw = r * 1.8;
      c.fillStyle = 'rgba(0,0,0,.55)'; c.fillRect(x - bw / 2, y + r + 0.3, bw, 0.14);
      c.fillStyle = st.hp > 50 ? '#ff3ea5' : '#ff2a4a'; c.fillRect(x - bw / 2, y + r + 0.3, (bw * st.hp) / 100, 0.14);
    }
    if (kind === 'fuzebelly' && st.status === 2 && st.fuse > 0) {
      c.save(); c.translate(x, y + r + 0.9); c.scale(1, -1);
      c.fillStyle = '#fff'; c.font = '800 0.7px "Chakra Petch", system-ui'; c.textAlign = 'center';
      c.fillText(st.fuse.toFixed(1), 0, 0);
      c.restore();
    }
  }

  /** A standalone portrait of an alien (intro cards). */
  icon(cv: HTMLCanvasElement, kind: AlienKind, color = -1): void {
    const c = cv.getContext('2d')!;
    const r = ALIENS[kind].r;
    const s = cv.width / (r * 4.2);
    c.clearRect(0, 0, cv.width, cv.height);
    c.save();
    c.translate(cv.width / 2, cv.height / 2 + s * 0.2);
    c.scale(s, -s);
    const body = color >= 0 ? colOf(color) : GREY;
    const g = c.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 2);
    g.addColorStop(0, hexA(color >= 0 ? body : '#ff3ea5', 0.35)); g.addColorStop(1, hexA('#ff3ea5', 0));
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, r * 2, 0, Math.PI * 2); c.fill();
    c.fillStyle = body; c.strokeStyle = '#fff'; c.lineWidth = 0.06;
    this.alienShape(c, kind, r, 0.5, 1, color >= 0 ? 1 : 0);
    this.alienEyes(c, kind, r, 0, 0.5);
    c.restore();
  }

  private alienShape(c: CanvasRenderingContext2D, kind: AlienKind, r: number, sec: number, id: number, status: AlienStatus): void {
    const fs = () => { c.fill(); c.stroke(); };
    c.beginPath();
    switch (kind) {
      case 'pip':
        c.arc(0, 0, r, 0, Math.PI * 2); fs();
        c.beginPath(); c.ellipse(0, -r * 0.95, r * 0.35, r * 0.22, 0, 0, Math.PI * 2); fs();
        break;
      case 'rockjelly': {
        c.arc(0, r * 0.1, r, 0, Math.PI); c.closePath(); fs();
        c.lineWidth = 0.12; c.lineCap = 'round'; c.strokeStyle = c.fillStyle as string;
        for (let i = 0; i < 5; i++) {
          const tx = -r * 0.8 + (i * r * 1.6) / 4;
          c.beginPath(); c.moveTo(tx, r * 0.1);
          c.quadraticCurveTo(tx + Math.sin(sec * 4 + i + id) * 0.25, -r * 0.5, tx + Math.sin(sec * 3 + i) * 0.2, -r * 1.05); c.stroke();
        }
        break;
      }
      case 'thudd':
        c.roundRect(-r, -r * 0.85, r * 2, r * 1.75, r * 0.35); fs();
        c.beginPath(); c.arc(-r * 1.05, -r * 0.45, r * 0.32, 0, Math.PI * 2); fs();
        c.beginPath(); c.arc(r * 1.05, -r * 0.45, r * 0.32, 0, Math.PI * 2); fs();
        c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(-r * 0.75, r * 0.38, r * 1.5, r * 0.16);
        break;
      case 'fuzebelly':
        c.arc(0, 0, r, 0, Math.PI * 2); fs();
        c.beginPath(); c.moveTo(0, r); c.quadraticCurveTo(r * 0.3, r * 1.45, r * 0.15, r * 1.6); c.lineWidth = 0.08; c.stroke();
        c.fillStyle = Math.sin(sec * 20) > 0 ? '#ffe23a' : '#ff8a1f'; c.beginPath(); c.arc(r * 0.15, r * 1.62, 0.12, 0, Math.PI * 2); c.fill();
        break;
      case 'zipwing':
        c.moveTo(r * 1.2, 0); c.lineTo(-r * 0.7, r * 0.75); c.lineTo(-r * 0.35, 0); c.lineTo(-r * 0.7, -r * 0.75); c.closePath(); fs();
        c.beginPath(); c.ellipse(-r * 0.2, r * 0.6, r * 0.5, r * 0.18 + Math.abs(Math.sin(sec * 30)) * 0.1, 0.5, 0, Math.PI * 2); c.globalAlpha = 0.5; fs(); c.globalAlpha = 1;
        break;
      case 'zappo':
        c.arc(0, 0, r, 0, Math.PI * 2); fs();
        c.beginPath(); c.moveTo(0, r); c.lineTo(0, r * 1.5); c.lineWidth = 0.07; c.stroke();
        c.fillStyle = status === 1 || status === 2 ? '#ffe23a' : '#c9ccdc'; c.beginPath(); c.arc(0, r * 1.55, 0.16, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#ffe23a'; c.lineWidth = 0.04;
        if (status === 1 || status === 2) { c.beginPath(); c.moveTo(-0.25, r * 1.7); c.lineTo(-0.05, r * 1.55); c.lineTo(-0.18, r * 1.45); c.lineTo(0.05, r * 1.3); c.stroke(); }
        break;
      case 'momma':
        for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; const rr = r * (1 + 0.08 * Math.sin(sec * 3 + i * 2)); i ? c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : c.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
        c.closePath(); fs();
        break;
      case 'glopling':
        c.ellipse(0, 0, r, r * (0.85 + 0.1 * Math.sin(sec * 8 + id)), 0, 0, Math.PI * 2); fs();
        break;
    }
  }

  private alienEyes(c: CanvasRenderingContext2D, kind: AlienKind, r: number, status: AlienStatus, sec: number): void {
    const eye = (ex: number, ey: number, er: number) => {
      c.fillStyle = '#fff'; c.beginPath(); c.arc(ex, ey, er, 0, Math.PI * 2); c.fill();
      if (status === 5) { c.strokeStyle = '#000'; c.lineWidth = er * 0.3; c.beginPath(); c.arc(ex, ey, er * 0.5, 0, Math.PI * 1.5); c.stroke(); return; }
      c.fillStyle = status === 2 || status === 3 ? RED : '#120822';
      c.beginPath(); c.arc(ex + Math.sin(sec * 0.7) * er * 0.3, ey - er * 0.15, er * 0.5, 0, Math.PI * 2); c.fill();
    };
    switch (kind) {
      case 'pip': eye(0, r * 0.15, r * 0.42); break;
      case 'rockjelly': eye(-r * 0.32, r * 0.45, r * 0.2); eye(r * 0.32, r * 0.45, r * 0.2); break;
      case 'thudd':
        eye(-r * 0.38, r * 0.15, r * 0.2); eye(r * 0.38, r * 0.15, r * 0.2);
        c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(-r * 0.7, r * 0.38, r * 1.4, r * 0.14);
        break;
      case 'fuzebelly': eye(-r * 0.3, r * 0.2, r * 0.24); eye(r * 0.3, r * 0.2, r * 0.24); break;
      case 'zipwing': eye(r * 0.45, r * 0.05, r * 0.24); break;
      case 'zappo': eye(-r * 0.32, r * 0.1, r * 0.26); eye(r * 0.32, r * 0.1, r * 0.26); break;
      case 'momma': eye(-r * 0.4, r * 0.3, r * 0.2); eye(0, r * 0.5, r * 0.24); eye(r * 0.4, r * 0.3, r * 0.2); eye(-r * 0.2, -r * 0.05, r * 0.16); eye(r * 0.25, -r * 0.08, r * 0.16); break;
      case 'glopling': eye(-r * 0.3, r * 0.15, r * 0.25); eye(r * 0.3, r * 0.15, r * 0.25); break;
    }
  }

  private shot(c: CanvasRenderingContext2D, kind: string, r: number, color: number, x: number, y: number, sec: number): void {
    c.save(); c.translate(x, y);
    const col = kind === 'zap' ? '#ffe23a' : kind === 'rock' ? '#ff8a1f' : kind === 'bomblet' ? colOf(color) : colOf(color) === GREY ? '#ff2a4a' : colOf(color);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r * 2.4);
    g.addColorStop(0, hexA(col, 0.6)); g.addColorStop(1, hexA(col, 0));
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, r * 2.4, 0, Math.PI * 2); c.fill();
    if (kind === 'rock') {
      c.fillStyle = '#5a4060'; c.strokeStyle = '#ffb36a'; c.lineWidth = 0.05;
      c.beginPath(); for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2 + sec; const rr = r * (0.85 + ((i * 37) % 5) * 0.06); i ? c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : c.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } c.closePath(); c.fill(); c.stroke();
    } else if (kind === 'zap') {
      c.strokeStyle = '#fff'; c.lineWidth = 0.05;
      c.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.random() * Math.PI * 2; c.moveTo(0, 0); c.lineTo(Math.cos(a) * r * 1.4, Math.sin(a) * r * 1.4); } c.stroke();
      c.fillStyle = col; c.beginPath(); c.arc(0, 0, r * 0.7, 0, Math.PI * 2); c.fill();
    } else {
      c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, r * 0.6, 0, Math.PI * 2); c.fill();
      c.strokeStyle = col; c.lineWidth = 0.08; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke();
    }
    c.restore();
  }

  private particles(c: CanvasRenderingContext2D, dt: number): void {
    const keep: Part[] = [];
    for (const p of this.parts) {
      p.life -= dt;
      if (p.life <= 0) continue;
      keep.push(p);
      const f = p.life / p.max;
      if (p.kind === 'spark') { p.vy -= 9 * dt; p.vx *= 0.97; }
      if (p.kind === 'smoke') { p.vx *= 0.96; p.vy *= 0.96; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      c.save();
      c.globalAlpha = Math.min(1, f * 1.6);
      switch (p.kind) {
        case 'spark': c.strokeStyle = p.col; c.lineWidth = p.size; c.lineCap = 'round'; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); c.stroke(); break;
        case 'ring': c.strokeStyle = p.col; c.lineWidth = 0.12 * f + 0.02; c.beginPath(); c.arc(p.x, p.y, p.size * (1 - f * 0.8), 0, Math.PI * 2); c.stroke(); break;
        case 'flash': c.fillStyle = p.col; c.globalAlpha = f * 0.8; c.beginPath(); c.arc(p.x, p.y, p.size * (1.3 - f * 0.3), 0, Math.PI * 2); c.fill(); break;
        case 'smoke': c.fillStyle = p.col; c.globalAlpha = f * 0.5; c.beginPath(); c.arc(p.x, p.y, p.size * (1.6 - f * 0.6), 0, Math.PI * 2); c.fill(); break;
        case 'streak': c.strokeStyle = p.col; c.lineWidth = p.size * f; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x2!, p.y2!); c.stroke(); break;
        case 'text':
          c.translate(p.x, p.y); c.scale(1, -1);
          c.font = `800 ${0.62 * p.size}px "Chakra Petch", system-ui`; c.textAlign = 'center';
          c.lineWidth = 0.12; c.strokeStyle = '#0b0322'; c.strokeText(p.text!, 0, 0);
          c.fillStyle = p.col; c.fillText(p.text!, 0, 0);
          break;
      }
      c.restore();
    }
    this.parts = keep;
  }
}
