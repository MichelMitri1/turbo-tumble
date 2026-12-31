import { CURES, GADGETS, GRADES, GUNS, KITE_FOLD, MATS, SQUALL, WIND } from './sim/config';
import { RIDES } from './sim/rides';
import { DISTRICTS, HALF, HAMLETS, RAILS, type Island } from './sim/island';
import { STATIONS } from './sim/works';
import { Game, type Item, type Player } from './sim/game';
import type { Yard } from './sim/yard';
import { grid, READY, type Shape } from './sim/cuts';

const el = (cls: string, html = '', tag = 'div') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
export const itemName = (i: Item) => (i.k === 'gun' ? GUNS[i.id]!.name : CURES[i.id]!.name);
const HOW: Record<string, string> = { tool: 'with a hook', fall: 'fell', squall: 'was lost to the Squall', kettle: 'with a Kettle', bramble: 'on a Bramble Plate', wheels: 'under the wheels', wreck: 'in a wreck', faded: 'faded away' };
/** Building pieces, drawn as little carpentry plans. */
const PLAN = ['M5 7H27V25H5ZM5 13H27M5 19H27', 'M3 19 16 12 29 19 16 26ZM9.500 15.500 22.500 22.500M22.500 15.500 9.500 22.500', 'M4 26H28V8ZM12 26V20M20 26V14', 'M3 23 16 7 29 23 16 27ZM16 7V27'];
/** Stacked boards, a course of bricks, and a riveted plate. */
const STUFF = ['<path d="M3 9 24 5 29 8 8 12Z" fill="#dcb06c"/><path d="M3 9 8 12V16L3 13Z" fill="#8a6236"/><path d="M8 12 29 8V12L8 16Z" fill="#b98848"/><path d="M3 18 24 14 29 17 8 21Z" fill="#dcb06c"/><path d="M3 18 8 21V25L3 22Z" fill="#8a6236"/><path d="M8 21 29 17V21L8 25Z" fill="#b98848"/>', '<path d="M3 6H15V13H3ZM17 6H29V13H17ZM3 23H15V28H3ZM17 23H29V28H17Z" fill="#c4614c"/><path d="M3 15H8V21H3ZM10 15H22V21H10ZM24 15H29V21H24Z" fill="#a34a3a"/>', '<path d="M4 7 9 4H28V25L23 28H4Z" fill="#c9793f"/><path d="M9 9H23V23H9Z" fill="#e0a06a"/><path d="M6 6.500h2v2h-2zM24 6.500h2v2h-2zM6 24h2v2h-2zM22 24h2v2h-2z" fill="#6e3b1c"/>'];
/** Thorned plate, fan in a frame, board on a coil, basket of fire. */
export const GEAR = ['M4 23H28V27H4ZM8 23 6 12 12 23M14 23 16 7 18 23M20 23 26 12 24 23', 'M4 24H28V28H4ZM16 21Q9 20 8 12 15 13 16 21 17 13 24 12 23 20 16 21M16 9V3M12 6 16 2 20 6', 'M4 27H28M9 27 23 23 9 19 23 15M5 14H27V10H5Z', 'M7 18H25L22 27H10ZM16 4Q23 11 20 18H12Q9 13 13 11 15 9 16 4'];
const TURNS = ['Wave', 'Jig', 'Bow', 'Cheer'];
const svg = (inner: string) => `<svg viewBox="0 0 32 32" aria-hidden="true">${inner}</svg>`;
const MATE = ['#e8a53a', '#5cc6dc', '#b6d468', '#e58ab0'];
const POINTS: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };

export interface Pictures { item(i: Item | null): string; face(skin: number): string; chart: { size: number; data: Uint8ClampedArray | null } }
export interface Mark { x: number; y: number; z: number }
export interface View {
  piece: number; mat: number; gear: number; spread: number;
  /** The gun in hand (for the shape of the crosshair), whether it is up to the eye, and whether someone is in it. */
  kind: string; aim: boolean; warm: boolean; scope: boolean;
  car: { kind: number; v: number; hp: number; steam: number; driver: boolean; free: boolean } | null;
  emotes: boolean; dust: boolean; yaw: number; fps: number; mark: Mark | null; /** Markers squadmates have planted. */ marks: Array<Mark & { p: number }>; crowd: number; spectating: boolean; screen(x: number, y: number, z: number): [number, number] | null }

/** Everything on the glass: squad top left, compass top middle, chart and counts top right, life bottom left, pack bottom right. */
export class Hud {
  readonly root = el('wf-hud');
  private cross = el('wf-cross', '<i></i><i></i><i></i><i></i><u></u><s></s>');
  private scope = el('wf-scope', '<i></i>');
  private car = el('wf-car', '<b>0</b><small>km/h</small><span class="h"><i></i></span><span class="s"><i></i></span><p></p>');
  private turns = el('wf-turns', `<h3>Do a turn</h3>${TURNS.map((t, i) => `<p><kbd>${i + 1}</kbd>${t}</p>`).join('')}`);
  private kill = el('wf-kill');
  private low = el('wf-low', '<h3>Winded</h3><p></p><span><i></i></span><small><kbd>X</kbd>Stop holding on</small>');
  private squall = el('wf-dust');
  private mark = el('wf-mark');
  private life = el('wf-life', ['ward', 'hp'].map((c) => `<div class="${c}"><em>0</em><span><i></i></span></div>`).join(''));
  private pack = el('wf-pack', `<div class="wf-hold"><span></span><b></b><small></small></div><div class="wf-stores">${MATS.map((m, i) => `<div title="${m.name}">${svg(STUFF[i]!)}<b>0</b></div>`).join('')}</div><div class="wf-build">${['Q', 'F', 'C', 'V'].map((k, i) => `<div><kbd>${k}</kbd>${svg(`<path d="${PLAN[i]}"/>`)}</div>`).join('')}</div><div class="wf-gear"><kbd>H</kbd>${GEAR.map((d, i) => `<div title="${GADGETS[i]!.name}">${svg(`<path d="${d}"/>`)}<b>0</b></div>`).join('')}</div><div class="wf-slots">${Array.from({ length: 6 }, (_, i) => `<div class="wf-slot"><kbd>${i + 1}</kbd><img alt=""><em></em></div>`).join('')}</div>`);
  private map = el('wf-map', '', 'canvas') as HTMLCanvasElement;
  private rose = el('wf-rose', '', 'canvas') as HTMLCanvasElement;
  private info = el('wf-info', '<div class="t"><b></b><small></small></div><div><b></b><small></small></div><div><b></b><small>outs</small></div>');
  private mates = el('wf-mates');
  private tags = el('wf-tags');
  private yard = el('wf-yard', '<h3>Practice yard</h3><dl><div><dd></dd><dt>shots</dt></div><div><dd></dd><dt>landed</dt></div><div><dd></dd><dt>to the head</dt></div></dl><p></p><p></p>');
  private flag = el('wf-flag', '<b></b>');
  private flags: HTMLElement[] = [];
  private place = el('wf-place');
  private feed = el('wf-feed');
  private prompt = el('wf-prompt');
  private bar = el('wf-bar', '<i></i>');
  private solid = el('wf-solid', '<b></b><em></em><span><u></u><i></i></span><small><kbd>T</kbd>Recut it</small>');
  private cutter = el('wf-cuts');
  private cutOf = '';
  private solidOf = -1;
  private got = [0, 0, 0].map(() => ({ n: 0, t: 0 }));
  private hurt = el('wf-hurt');
  private from = el('wf-from');
  private fps = el('wf-fps');
  private big = el('wf-big', '<div><canvas width="1200" height="1200"></canvas><p>Click to set a marker. Right click clears it. <kbd>M</kbd> closes the chart.</p></div>');
  private base = document.createElement('canvas');
  private rows: Array<{ p: Player; row: HTMLElement; tag: HTMLElement }> = [];
  private last = '';
  private lastSig: Record<string, string> = {};
  private open = 0;
  private placeT = 0;
  private here = '';
  private held = [0, 100]; private heldOf = -1; private slotOf = -1; private kits = [0, 0, 0, 0];
  private hurtV = 0;
  private markV = 0;
  private fromV = 0;
  private fromAt: [number, number] = [0, 0];
  onMark: ((m: { x: number; z: number } | null) => void) | null = null;

  constructor(parent: HTMLElement, island: Island, private pics: Pictures, squad: Player[], me: number) {
    this.map.width = this.map.height = 440;
    this.rose.width = 1040; this.rose.height = 92;
    this.big.hidden = true;
    this.flag.hidden = true;
    this.solid.hidden = true;
    this.cutter.hidden = true;
    if (squad.length > 1) squad.forEach((p, i) => {
      const row = el('', `<img alt="" src="${this.pics.face(p.skin)}"><b>${esc(p.name)}</b><span class="w"><i></i></span><span class="h"><i></i></span>`), tag = el('', `<b>${esc(p.name)}</b><small></small>`);
      row.style.setProperty('--c', MATE[i % 4]!);
      tag.style.setProperty('--c', MATE[i % 4]!);
      this.mates.append(row);
      if (p.idx !== me) this.tags.append(tag);
      this.rows.push({ p, row, tag });
    });
    const cv = this.big.querySelector('canvas')!, at = (e: MouseEvent) => { const r = cv.getBoundingClientRect(), k = (v: number, a: number, s: number) => (((v - a) / s) * 2 - 1) * HALF * EDGE; return { x: k(e.clientX, r.left, r.width), z: k(e.clientY, r.top, r.height) }; };
    cv.onclick = (e) => this.onMark?.(at(e));
    this.big.oncontextmenu = (e) => { e.preventDefault(); this.onMark?.(null); };
    for (const e of [this.scope, this.car, this.turns, this.squall, this.low, this.yard]) e.hidden = true;
    this.root.append(this.squall, this.scope, this.hurt, this.kill, this.car, this.turns, this.from, this.tags, this.flag, this.low, this.yard, this.cross, this.mark, this.rose, this.mates, this.fps, this.life, this.pack, this.map, this.info, this.place, this.feed, this.prompt, this.bar, this.solid, this.cutter, this.big);
    parent.append(this.root);
    this.draw(island);
  }
  /** The chart itself, painted by the same pass that paints the ground; the buildings are inked on top. */
  private draw(island: Island): void {
    const { size: n, data } = this.pics.chart, c = this.base, x = c.getContext('2d')!;
    c.width = c.height = n;
    if (!data) return;
    const d = x.createImageData(n, n), px = (v: number) => ((v + HALF) / (HALF * 2)) * n;
    d.data.set(data);
    x.putImageData(d, 0, 0);
    // The Short Line: a dark thread with sleepers across it.
    for (const line of RAILS) {
      const path = () => { x.beginPath(); line.forEach((p, i) => (i ? x.lineTo(px(p[0]!), px(p[1]!)) : x.moveTo(px(p[0]!), px(p[1]!)))); x.stroke(); };
      x.lineJoin = 'round'; x.strokeStyle = '#2b1d1ad0'; x.lineWidth = 2; path();
      x.setLineDash([1.6, 5]); x.lineWidth = 6; path(); x.setLineDash([]);
    }
    for (const r of island.ropes) { x.strokeStyle = '#2b1d1a90'; x.lineWidth = 1; x.beginPath(); r.pts.forEach((p, i) => (i ? x.lineTo(px(p[0]), px(p[2])) : x.moveTo(px(p[0]), px(p[2])))); x.stroke(); x.fillStyle = '#2b1d1a'; for (const p of r.pts) x.fillRect(px(p[0]) - 1.6, px(p[2]) - 1.6, 3.2, 3.2); }
    for (const s of STATIONS) { const a = px(s.x), b = px(s.z); x.fillStyle = '#2b1d1a'; x.fillRect(a - 6, b - 6, 12, 12); x.fillStyle = '#f3e3bf'; x.fillRect(a - 3.5, b - 3.5, 7, 7); }
    for (const s of island.shells) {
      if (!s.foot) continue;
      const w = px(s.x1) - px(s.x0), h = px(s.z1) - px(s.z0);
      x.fillStyle = '#2b1d1a66'; x.fillRect(px(s.x0) + 1.2, px(s.z0) + 1.4, w, h);
      x.fillStyle = s.y1 - s.y0 < 11 ? '#a3503c' : '#7d6a5e'; x.fillRect(px(s.x0), px(s.z0), w, h);
    }
  }
  private paint(cv: HTMLCanvasElement, g: Game, me: Player, span: number, cx: number, cz: number, whole: boolean, marks: Array<Mark & { c: string }>): void {
    const x = cv.getContext('2d')!, n = cv.width, k = n / span, px = (v: number) => (v - cx) * k + n / 2, pz = (v: number) => (v - cz) * k + n / 2, q = g.squall, R = Math.max(0, q.r * k);
    x.fillStyle = '#164e5a';
    x.fillRect(0, 0, n, n);
    x.imageSmoothingQuality = 'high';
    x.drawImage(this.base, px(-HALF), pz(-HALF), HALF * 2 * k, HALF * 2 * k);
    // A squared chart: letters along the top, numbers down the side.
    const step = HALF / 5;
    x.lineWidth = whole ? 1.500 : 1.200;
    x.strokeStyle = '#f3e3bf42';
    x.beginPath();
    for (let i = -5; i <= 5; i++) { const a = px(i * step), b = pz(i * step); x.moveTo(a, pz(-HALF)); x.lineTo(a, pz(HALF)); x.moveTo(px(-HALF), b); x.lineTo(px(HALF), b); }
    x.stroke();
    x.beginPath();
    x.rect(0, 0, n, n);
    x.moveTo(px(q.x) + R, pz(q.z));
    x.arc(px(q.x), pz(q.z), R, 0, Math.PI * 2);
    x.fillStyle = q.stage || q.closing ? '#a5472694' : '#a5472640';
    x.fill('evenodd');
    x.lineWidth = 5;
    x.strokeStyle = '#ffb070';
    x.beginPath(); x.arc(px(q.x), pz(q.z), R, 0, 7); x.stroke();
    x.setLineDash([12, 8]);
    x.strokeStyle = '#fff6dd';
    x.beginPath(); x.arc(px(q.tx), pz(q.tz), q.tr * k, 0, 7); x.stroke();
    x.setLineDash([]);
    if (g.ferryAt().k < 1) {
      const f = g.ferry, now = g.ferryAt();
      x.strokeStyle = '#d2553b';
      x.beginPath(); x.moveTo(px(now.x), pz(now.z)); x.lineTo(px(f.x + f.dx * f.len), pz(f.z + f.dz * f.len)); x.stroke();
    }
    if (whole) {
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.font = '700 20px "Barlow Semi Condensed", sans-serif';
      x.fillStyle = '#f3e3bfc0';
      for (let i = 0; i < 10; i++) { const at = (i - 4.5) * step; x.fillText('ABCDEFGHIJ'[i]!, px(at), pz(-HALF) - 16); x.fillText(String(i + 1), px(-HALF) - 18, pz(at)); }
      x.lineJoin = 'round';
      x.font = '800 23px Bitter, serif';
      x.lineWidth = 6;
      for (const d of DISTRICTS) { x.strokeStyle = '#12282cd0'; x.strokeText(d.name, px(d.x), pz(d.z)); x.fillStyle = '#f8ecd0'; x.fillText(d.name, px(d.x), pz(d.z)); }
      x.font = '600 15px "Barlow Semi Condensed", sans-serif';
      x.lineWidth = 4;
      for (const [name, a, b] of HAMLETS.map((h) => [h.name, h.x, h.z + 30] as const)) { x.strokeStyle = '#12282cb0'; x.strokeText(name, px(a), pz(b)); x.fillStyle = '#e9dcbe'; x.fillText(name, px(a), pz(b)); }
    }
    const rim = (v: number) => (whole ? v : Math.max(14, Math.min(n - 14, v)));
    for (const mark of marks) { const a = rim(px(mark.x)), b = rim(pz(mark.z)); x.fillStyle = mark.c; x.strokeStyle = '#12282c'; x.lineWidth = 3; x.beginPath(); x.moveTo(a, b); x.lineTo(a, b - 30); x.lineTo(a + 20, b - 23); x.lineTo(a + 3, b - 15); x.lineTo(a + 3, b); x.closePath(); x.stroke(); x.fill(); }
    const arrow = (p: Player, col: string, s: number) => {
      x.save();
      x.translate(rim(px(p.x)), rim(pz(p.z)));
      x.rotate(-p.yaw);
      x.scale(s, s);
      x.fillStyle = col; x.strokeStyle = '#12282c'; x.lineWidth = 4;
      x.beginPath(); x.moveTo(0, -15); x.lineTo(10, 11); x.lineTo(0, 5); x.lineTo(-10, 11); x.closePath(); x.stroke(); x.fill();
      x.restore();
    };
    this.rows.forEach(({ p }, i) => { if (p !== me && p.mode !== 'out') arrow(p, p.down ? RED : MATE[i % 4]!, p.down ? 1.05 + 0.2 * Math.sin(g.time * 7) : 0.9); });
    arrow(me, '#fff', 1.1);
  }
  /** A strip of the horizon with bearings, the marker, and where your squad is. */
  private bearings(me: Player, yaw: number, marks: Array<Mark & { c: string }>): void {
    const c = this.rose, x = c.getContext('2d')!, w = c.width, mid = w / 2, per = w / 150, head = (((-yaw * 180) / Math.PI) % 360 + 360) % 360, off = (deg: number) => ((deg - head + 540) % 360) - 180;
    x.clearRect(0, 0, w, c.height);
    x.textAlign = 'center';
    for (let d = 0; d < 360; d += 5) {
      const o = off(d);
      if (Math.abs(o) > 74) continue;
      x.globalAlpha = Math.min(1, (75 - Math.abs(o)) / 22);
      const at = mid + o * per, name = POINTS[d];
      x.fillStyle = name ? '#f8ecd0' : '#f3e3bfb0';
      x.fillRect(at - 1, 4, 2, d % 15 ? 8 : 15);
      if (name) { x.font = `800 ${name.length > 1 ? 25 : 32}px Bitter, serif`; x.fillText(name, at, 47); }
      else if (d % 15 === 0) { x.font = '600 20px "Barlow Semi Condensed", sans-serif'; x.fillText(String(d), at, 40); }
    }
    x.globalAlpha = 1;
    const pip = (tx: number, tz: number, col: string) => { const o = Math.max(-72, Math.min(72, off((Math.atan2(tx - me.x, -(tz - me.z)) * 180) / Math.PI))), at = mid + o * per; x.fillStyle = col; x.beginPath(); x.moveTo(at, 0); x.lineTo(at + 8, 9); x.lineTo(at, 18); x.lineTo(at - 8, 9); x.closePath(); x.fill(); };
    this.rows.forEach(({ p }, i) => { if (p !== me && p.mode !== 'out') pip(p.x, p.z, p.down ? RED : MATE[i % 4]!); });
    for (const m of marks) pip(m.x, m.z, m.c);
    x.font = '800 26px Bitter, serif';
    x.fillStyle = '#12282ce0';
    x.beginPath(); x.moveTo(mid - 40, 56); x.lineTo(mid + 40, 56); x.lineTo(mid + 32, 88); x.lineTo(mid - 32, 88); x.closePath(); x.fill();
    x.fillStyle = '#e8a53a';
    x.fillText(String(Math.round(head) % 360), mid, 81);
  }
  get mapOpen(): boolean { return !this.big.hidden; }
  toggleMap(on = this.big.hidden): void { this.big.hidden = !on; }
  say(text: string, small = '', secs = 3): void { this.place.innerHTML = `${esc(text)}<small>${esc(small)}</small>`; this.placeT = secs; this.place.animate([{ transform: 'translateY(14px) scale(.96)', filter: 'blur(4px)' }, { transform: 'none', filter: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.3,1)' }); }
  /** You put someone out: the mark closes on the middle of the glass, and their name goes up. */
  downed(name: string, note: string): void {
    this.kill.innerHTML = `<i></i><b>${esc(name)}</b><small>${note}</small>`;
    this.kill.getAnimations().forEach((a) => a.cancel());
    this.kill.animate([{ opacity: 0, transform: 'translate(-50%,10px) scale(.8)' }, { opacity: 1, transform: 'translate(-50%,0) scale(1.06)', offset: 0.07 }, { opacity: 1, transform: 'translate(-50%,0)', offset: 0.13 }, { opacity: 1, transform: 'translate(-50%,0)', offset: 0.84 }, { opacity: 0, transform: 'translate(-50%,-14px)' }], { duration: 2600, easing: 'ease-out' });
    this.mark.style.color = '#ff6a4a'; this.markV = 1.9;
    this.mark.animate([{ transform: 'scale(2.3) rotate(45deg)' }, { transform: 'scale(1.35) rotate(0)' }], { duration: 210, easing: 'cubic-bezier(.2,.9,.3,1)' });
  }
  hit(dmg: number, head: boolean, shield: boolean, sx: number, sy: number): void {
    const col = head ? '#ffd873' : shield ? '#8fdcec' : '#fff';
    if (this.markV <= 1) { this.markV = 1; this.mark.style.color = col; this.mark.animate([{ transform: `scale(${head ? 1.9 : 1.5})` }, { transform: 'scale(1)' }], { duration: 130, easing: 'ease-out' }); }
    const n = el(`wf-num${head ? ' head' : ''}`);
    n.textContent = String(dmg);
    n.style.cssText = `left:${sx}px;top:${sy}px;color:${col}`;
    this.root.append(n);
    n.animate([{ transform: 'translate(-50%,-50%) scale(.5)' }, { transform: 'translate(-30%,-90%) scale(1.25)', offset: 0.12 }, { transform: 'translate(0,-130%) scale(1)', offset: 0.6 }, { transform: 'translate(20px,-90px) scale(.9)', opacity: 0 }], { duration: 820, easing: 'ease-out' }).onfinish = () => n.remove();
  }
  /** The thing you are striking or looking at: its name and how much of it is left. */
  target(s: { id: number; name: string; hp: number; max: number; mat: number } | null, ours = false): void {
    this.solid.hidden = !s;
    (this.solid.lastChild as HTMLElement).hidden = !ours;
    if (!s) { this.solidOf = -1; return; }
    const [name, num, bar] = [...this.solid.children] as HTMLElement[], k = Math.max(0, Math.min(1, s.hp / s.max)), hp = String(Math.ceil(s.hp));
    // A new target snaps into place; the same one drains.
    this.solid.classList.toggle('snap', s.id !== this.solidOf);
    if (s.id !== this.solidOf) { this.solidOf = s.id; name!.textContent = s.name; this.solid.style.setProperty('--m', ['#dcb06c', '#d9775f', '#e09a5c'][s.mat]!); void this.solid.offsetWidth; }
    if (num!.textContent !== hp) { num!.textContent = hp; bar!.style.setProperty('--v', String(k)); this.solid.classList.toggle('low', k < 0.34); }
  }
  /** What a strike just gave you, thrown up beside it; clean strikes are bigger and count. */
  gain(mat: number, n: number, streak: number, full: boolean, sx: number, sy: number): void {
    const e = el(`wf-gain${streak ? ' clean' : ''}`, `${svg(STUFF[mat]!)}<b>${n ? `+${n}` : full ? 'Full' : '0'}</b>${streak > 1 ? `<i>${streak} in a row</i>` : streak ? '<i>Clean</i>' : ''}`), drift = 34 + Math.random() * 26;
    e.style.left = `${sx}px`; e.style.top = `${sy}px`;
    this.root.append(e);
    e.animate([{ transform: 'translate(0,-50%) scale(.5)', opacity: 0 }, { transform: `translate(${drift * 0.6}px,-90%) scale(${streak ? 1.25 : 1.08})`, opacity: 1, offset: 0.16 }, { transform: `translate(${drift * 0.8}px,-120%) scale(1)`, opacity: 1, offset: 0.62 }, { transform: `translate(${drift}px,-210%) scale(.9)`, opacity: 0 }], { duration: 980, easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = () => e.remove();
    const g = this.got[mat]!, cell = this.pack.querySelectorAll<HTMLElement>('.wf-stores > div')[mat]!;
    g.n = g.t > 0 ? g.n + n : n; g.t = 1.6;
    cell.dataset.got = g.n ? `+${g.n}` : '';
    cell.animate([{ background: streak ? '#e8a53a' : '#f3e3bf', transform: `translateY(${streak ? -7 : -4}px)` }, {}], { duration: 260, easing: 'ease-out' });
  }
  /** While recutting: the ready-made cuts for this kind of piece, and what the keys do. */
  recutting(s: Shape | null): void {
    const sig = s ? `${s.piece}${s.cut}` : '';
    if (sig === this.cutOf) return;
    this.cutOf = sig;
    this.cutter.hidden = !s;
    this.place.hidden = !!s;
    if (!s) return;
    const [cols, rows] = grid(s.piece), list = READY[s.piece], at = list.findIndex((q) => q.cut === s.cut), w = 24 / cols, h = 21 / rows;
    const plan = (cut: number) => Array.from({ length: cols * rows }, (_, i) => `<rect x="${(i % cols) * w + 0.4}" y="${(rows - 1 - Math.floor(i / cols)) * h + 0.4}" width="${w - 0.8}" height="${h - 0.8}"${(cut >> i) & 1 ? ' fill="none" stroke="#f3e3bf66" stroke-width=".6"' : ''}/>`).join('');
    this.cutter.innerHTML = `<b>${at < 0 ? 'Your own cut' : list[at]!.name}</b><div>${list.map((q, i) => `<svg viewBox="0 0 24 21" class="${i === at ? 'on' : ''}" aria-hidden="true">${plan(q.cut)}</svg>`).join('')}</div><p><kbd>Click</kbd>saw out or put back<kbd>Wheel</kbd>ready-made<kbd>R</kbd>turn<kbd>Right click</kbd>make whole<kbd>T</kbd>done</p>`;
  }
  hurtFlash(x?: number, z?: number): void { this.hurtV = 1; if (x !== undefined && z !== undefined) { this.fromV = 1; this.fromAt = [x, z]; } }
  out(g: Game, p: number, by: number, how: string, me: number): void {
    const v = g.players[p]!, k = by >= 0 ? g.players[by]! : null, team = g.players[me]!.team, line = el(p === me || by === me ? 'me' : v.team === team || k?.team === team ? 'us' : '');
    const icon = GUNS[how] ? `<img alt="with a ${esc(GUNS[how]!.name)}" src="${this.pics.item({ k: 'gun', id: how, g: 0, mag: 0 })}">` : how === 'tool' ? `<img alt="with a hook" src="${this.pics.item(null)}">` : '';
    line.innerHTML = k ? (icon ? `<b>${esc(k.name)}</b>${icon}<span>${esc(v.name)}</span>` : `<b>${esc(k.name)}</b> knocked out <span>${esc(v.name)}</span>`) : `<span>${esc(v.name)}</span> ${HOW[how] ?? 'is out'}`;
    this.tell(line);
  }
  /** Somebody winded, or one of yours back on their feet. */
  winded(g: Game, p: number, by: number, me: number, up: boolean): void {
    const v = g.players[p]!, k = by >= 0 ? g.players[by]! : null, team = g.players[me]!.team, line = el(p === me || by === me ? 'me' : v.team === team || k?.team === team ? 'us' : '');
    line.innerHTML = up ? `<b>${esc(k?.name ?? '')}</b> got <span>${esc(v.name)}</span> back up` : k ? `<b>${esc(k.name)}</b> winded <span>${esc(v.name)}</span>` : `<span>${esc(v.name)}</span> is winded`;
    this.tell(line);
  }
  private tell(line: HTMLElement): void {
    this.feed.append(line);
    line.animate([{ transform: 'translateX(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.2,.8,.3,1)' });
    while (this.feed.children.length > 5) this.feed.firstChild!.remove();
    setTimeout(() => line.remove(), 6500);
  }

  update(g: Game, me: Player, dt: number, ui: View): void {
    this.hurtV = Math.max(0, this.hurtV - dt * 2);
    this.markV = Math.max(0, this.markV - dt * 5);
    this.fromV = Math.max(0, this.fromV - dt * 0.8);
    this.got.forEach((g, i) => { if (g.t > 0 && (g.t -= dt) <= 0) delete this.pack.querySelectorAll<HTMLElement>('.wf-stores > div')[i]!.dataset.got; });
    this.hurt.style.opacity = String(this.hurtV);
    this.mark.style.opacity = String(this.markV);
    this.from.style.opacity = String(Math.min(1, this.fromV * 2));
    if (this.fromV) this.from.style.transform = `rotate(${Math.atan2(this.fromAt[0] - me.x, -(this.fromAt[1] - me.z)) + ui.yaw}rad)`;
    // The gap is the cone itself: every round lands inside it.
    this.open += (ui.spread - this.open) * (1 - Math.exp(-dt * 26));
    this.cross.style.setProperty('--s', `${Math.max(ui.kind === 'gatepost' ? 9 : 2.5, this.open).toFixed(1)}px`);
    const cls = `wf-cross ${ui.piece ? 'plain' : ui.kind || 'plain'}${ui.aim ? ' aim' : ''}${ui.warm ? ' warm' : ''}`;
    if (this.cross.className !== cls) this.cross.className = cls;
    this.cross.hidden = me.down || me.helps >= 0 || !(me.mode === 'ground' || (ui.car && !ui.car.driver)) || ui.spectating || ui.scope;
    this.scope.hidden = !ui.scope;
    this.squall.hidden = !ui.dust;
    this.turns.hidden = !ui.emotes;
    this.car.hidden = !ui.car;
    // At the wheel your hands are full; from the other seats you can still shoot.
    const ride = me.down ? ' driving' : !ui.car ? '' : ui.car.driver ? ' driving' : ' riding';
    if (this.lastSig.ride !== ride) this.pack.className = `wf-pack${(this.lastSig.ride = ride)}`;
    if (ui.car) {
      const q = ui.car, w = [...this.car.children] as HTMLElement[], sig = `${Math.round(q.v * 3.6)}|${Math.round(q.hp * 100)}|${Math.round(q.steam * 60)}|${q.driver}|${q.free}|${q.kind}|${ui.spectating}`;
      if (sig !== this.lastSig.car) {
        this.lastSig.car = sig;
        w[0]!.textContent = String(Math.round(q.v * 3.6));
        this.car.style.setProperty('--a', String(Math.min(1, q.v / RIDES[q.kind]!.boost)));
        w[2]!.style.setProperty('--v', String(q.hp)); w[2]!.classList.toggle('low', q.hp < 0.35);
        w[3]!.style.setProperty('--v', String(q.steam));
        const text = ui.spectating ? '' : `${q.driver ? '<kbd>Shift</kbd>steam<kbd>Space</kbd>brake<kbd>Click</kbd>horn' : ''}${q.free ? '<kbd>C</kbd>seat' : ''}<kbd>E</kbd>out`;
        if (this.lastSig.keys !== text) w[4]!.innerHTML = this.lastSig.keys = text;
      }
    }
    this.placeT -= dt;
    this.place.style.opacity = this.placeT > 0 ? '1' : '0';
    const it = me.slot ? me.items[me.slot - 1] : null;
    const pal = me.helps >= 0 ? g.players[me.helps]! : null;
    const frac = pal ? Math.min(1, pal.aid / WIND.help) : me.reload > 0 && it?.k === 'gun' ? 1 - me.reload / GUNS[it.id]!.reload : me.using > 0 && it?.k === 'cure' ? me.using / CURES[it.id]!.time : 0;
    this.bar.hidden = !frac;
    (this.bar.firstChild as HTMLElement).style.width = `${frac * 100}%`;
    const r = me.mode === 'ground' && !ui.spectating && !pal ? g.reach(me) : null, f = g.ferryAt();
    const text = ui.spectating ? `Watching <b>${esc(me.name)}</b><kbd>Click</kbd>next person` : me.mode === 'ferry' ? (f.k > 0.06 ? '<kbd>Space</kbd>Jump off the ferry' : 'Doors open over the coast') : me.mode === 'dive' ? '<kbd>Space</kbd>Open your kite' : me.mode === 'kite' && me.y - g.world.support(me.x, me.z, me.y) > KITE_FOLD ? '<kbd>Space</kbd>Fold it and dive' : pal ? `Helping <b>${esc(pal.name)}</b> up. Move to let go` : r ? `<kbd>E</kbd>${'mate' in r ? `Help ${esc(r.mate.name)} up` : 'chest' in r ? 'Open strongbox' : 'door' in r ? `${r.door.doors[r.k] ? 'Shut' : 'Open'} the door` : 'ride' in r ? `${r.ride.seats[0]! < 0 ? 'Drive' : 'Ride in'} the ${RIDES[r.ride.kind]!.name}` : `${r.drop.loot.k === 'gun' ? GRADES[r.drop.loot.g]!.name + ' ' : ''}${itemName(r.drop.loot as Item)}`}` : '';
    this.prompt.hidden = !text;
    this.prompt.classList.toggle('low', ui.spectating);
    if (this.lastSig.prompt !== text) { this.lastSig.prompt = this.prompt.innerHTML = text; if (text) this.prompt.animate([{ transform: 'translate(-50%,8px)', opacity: 0 }, { transform: 'translate(-50%,0)', opacity: 1 }], { duration: 140, easing: 'ease-out' }); }
    const d = DISTRICTS.find((q) => Math.hypot(q.x - me.x, q.z - me.z) < q.r) ?? HAMLETS.find((q) => Math.hypot(q.x - me.x, q.z - me.z) < 42) ?? STATIONS.find((q) => Math.hypot(q.x - me.x, q.z - me.z) < 18);
    if (d && d.name !== this.here && me.mode === 'ground') { this.here = d.name; this.say(d.name, '', 2.2); }
    this.fading(g, me, ui.spectating);
    for (const { p, tag } of this.rows) {
      let at = p === me || p.mode === 'out' || p.mode === 'ferry' ? null : ui.screen(p.x, p.y + (p.down ? 1.35 : 2.25), p.z);
      // One of yours on the ground stays in sight: pinned to whichever edge they are past.
      if (!at && p !== me && p.down) { const a = Math.atan2(-(p.x - me.x), -(p.z - me.z)) - ui.yaw; at = [Math.sin(a) > 0 ? 96 : innerWidth - 96, innerHeight * 0.44]; }
      const cls = p.down ? 'down' : '';
      if (tag.className !== cls) tag.className = cls;
      tag.hidden = !at;
      if (at) { tag.style.transform = `translate(${at[0]}px,${at[1]}px) translate(-50%,-100%)`; tag.lastChild!.textContent = `${p.down ? (p.aid > 0 ? 'Getting up, ' : 'Winded, ') : ''}${Math.round(Math.hypot(p.x - me.x, p.z - me.z))} m`; }
    }
    const flag = ui.mark && ui.screen(ui.mark.x, ui.mark.y + 1, ui.mark.z);
    this.flag.hidden = !flag;
    if (flag && ui.mark) { this.flag.style.transform = `translate(${flag[0]}px,${flag[1]}px) translate(-50%,-100%)`; this.flag.firstChild!.textContent = `${Math.round(Math.hypot(ui.mark.x - me.x, ui.mark.z - me.z))} m`; }
    const own = this.rows.findIndex((q) => q.p === me), tint = (i: number) => (i < 0 ? '#e8a53a' : MATE[i % 4]!), marks = [...(ui.mark ? [{ ...ui.mark, c: tint(own) }] : []), ...ui.marks.map((m) => ({ ...m, c: tint(this.rows.findIndex((q) => q.p.idx === m.p)) }))];
    if (own >= 0) this.flag.style.setProperty('--c', tint(own));
    ui.marks.forEach((m, i) => {
      const e = (this.flags[i] ??= this.root.insertBefore(el('wf-flag', '<b></b>'), this.cross)), at = ui.screen(m.x, m.y + 1, m.z);
      e.hidden = !at; e.style.setProperty('--c', tint(this.rows.findIndex((q) => q.p.idx === m.p)));
      if (at) { e.style.transform = `translate(${at[0]}px,${at[1]}px) translate(-50%,-100%)`; e.firstChild!.textContent = `${Math.round(Math.hypot(m.x - me.x, m.z - me.z))} m`; }
    });
    this.flags.forEach((e, i) => { if (i >= ui.marks.length) e.hidden = true; });
    this.bearings(me, ui.yaw, marks);
    if (g.tick % 3 === 0) this.paint(this.map, g, me, me.mode === 'ground' ? 300 : 620, me.x, me.z, false, marks);
    if (!this.big.hidden && g.tick % 4 === 0) this.paint(this.big.querySelector('canvas')!, g, me, HALF * 2 * EDGE, 0, 0, true, marks);

    const q = g.squall, t = Math.max(0, Math.ceil(q.left)), clock = q.stage >= SQUALL.length ? '0:00' : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, solo = g.size === 1;
    const sig = JSON.stringify([Math.ceil(me.hp), Math.ceil(me.shield), me.mats, me.kit, me.items, me.slot, me.ammo, ui.piece, ui.mat, ui.gear, g.alive, me.kills, clock, q.closing, ui.crowd, ui.fps, me.idx, this.rows.map(({ p }) => [Math.ceil(p.hp), Math.ceil(p.shield), p.mode === 'out', p.down])]);
    if (sig === this.last) return;
    this.last = sig;
    // A shield giving out cracks across its bar; anything won back flashes.
    [me.shield, me.hp].forEach((v, i) => {
      const was = this.held[i]!, b = this.life.children[i] as HTMLElement; this.held[i] = v;
      if (this.heldOf !== me.idx || v === was) return;
      if (v > was + 0.5) b.animate([{ filter: 'brightness(1.9)' }, { filter: 'none' }], { duration: 420 });
      else if (v < was - 0.5) b.animate([{ transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(-3px)' }, { transform: 'none' }], { duration: 190 });
      if (!i && v <= 0 && was > 0) { const c = el('wf-crack'); b.append(c); c.animate([{ opacity: 1, transform: 'scaleX(.3)' }, { opacity: 1, transform: 'scaleX(1)', offset: 0.3 }, { opacity: 0, transform: 'scaleX(1.05)' }], { duration: 620, easing: 'ease-out' }).onfinish = () => c.remove(); }
    });
    this.heldOf = me.idx;
    this.hurt.classList.toggle('faint', me.hp <= 25 && me.mode !== 'out');
    [me.shield, me.hp].forEach((v, i) => { const b = this.life.children[i] as HTMLElement; b.firstChild!.textContent = String(Math.ceil(v)); b.style.setProperty('--v', String(v / 100)); b.classList.toggle('low', !!i && v <= 25); });
    const [hold, stores, build, gear, slots] = [...this.pack.children] as HTMLElement[], gun = it?.k === 'gun' ? GUNS[it.id]! : null;
    hold!.children[0]!.textContent = ui.piece === 5 ? GADGETS[ui.gear]!.name : ui.piece ? ['Wall', 'Floor', 'Ramp', 'Roof'][ui.piece - 1]! : me.slot === 0 ? 'Salvage Hook' : it ? itemName(it) : 'Empty hand';
    hold!.children[1]!.textContent = ui.piece === 5 ? String(me.kit[ui.gear]) : ui.piece ? '10' : it?.k === 'gun' ? String(it.mag) : it ? String(it.n) : '';
    hold!.children[2]!.textContent = ui.piece === 5 ? GADGETS[ui.gear]!.note.toLowerCase() : ui.piece ? MATS[ui.mat]!.name.toLowerCase() : gun ? `/ ${me.ammo[gun.ammo]}` : '';
    hold!.classList.toggle('dry', it?.k === 'gun' && !ui.piece && it.mag === 0);
    [...stores!.children].forEach((m, i) => { m.className = i === ui.mat ? 'on' : ''; m.lastChild!.textContent = String(me.mats[i]); });
    [...build!.children].forEach((e, i) => (e.className = i + 1 === ui.piece ? 'on' : ''));
    [...gear!.children].slice(1).forEach((e, i) => {
      const n = me.kit[i]!; e.className = `${ui.piece === 5 && i === ui.gear ? 'on' : ''}${n ? '' : ' none'}`; e.lastChild!.textContent = String(n);
      if (n > this.kits[i]!) e.animate([{ background: '#e8a53a', transform: 'translateY(-6px)' }, {}], { duration: 300, easing: 'ease-out' });
      this.kits[i] = n;
    });
    const turned = this.slotOf !== me.slot; this.slotOf = me.slot;
    [...slots!.children].forEach((e, i) => {
      const o = i ? me.items[i - 1] : null, box = e as HTMLElement, pic = box.children[1] as HTMLImageElement, src = i && !o ? '' : this.pics.item(o ?? null);
      box.className = `wf-slot${i === me.slot && !ui.piece ? ' on' : ''}${src ? '' : ' none'}`;
      box.style.setProperty('--g', o?.k === 'gun' ? GRADES[o.g]!.color : o ? '#5cc6dc' : '#f3e3bf55');
      if (turned && i === me.slot) pic.animate([{ transform: 'scale(.7) rotate(-8deg)' }, { transform: 'scale(1.12)' , offset: 0.6 }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
      if (pic.getAttribute('src') !== src) { if (src && this.last) box.animate([{ filter: 'brightness(2)' }, { filter: 'none' }], { duration: 300 }); if (src) pic.src = src; else pic.removeAttribute('src'); }
      box.lastChild!.textContent = o?.k === 'gun' ? String(o.mag) : o ? String(o.n) : '';
    });
    const v = this.info.querySelectorAll('b'), w = this.info.querySelectorAll('small');
    v[0]!.textContent = clock;
    w[0]!.textContent = q.closing ? 'closing in' : 'to Squall';
    this.info.firstElementChild!.classList.toggle('warn', q.closing);
    v[1]!.textContent = String(g.alive);
    w[1]!.textContent = solo ? 'standing' : `in ${g.sides} squads`;
    v[2]!.textContent = String(me.kills);
    this.fps.textContent = `${ui.fps} fps`;
    for (const { p, row } of this.rows) { row.className = p.mode === 'out' ? 'gone' : p.down ? 'down' : ''; row.style.setProperty('--w', String(p.shield / 100)); row.style.setProperty('--h', String(p.hp / 100)); }
  }
  /** The practice yard's own panel, in place of the match's clock and counts. */
  practice(y: Yard, speeds: { look: number; aim: number }): void {
    const t = y.tally, share = (n: number) => (t.shots ? `${Math.round((n / t.shots) * 100)}%` : '–'), say: string[] = [];
    for (const k of ['look', 'aim'] as const) {
      const a = y.hand.advice(k), name = k === 'look' ? 'look speed' : 'aiming speed';
      if (a && a.by !== 1) say.push(`You ${a.off > 0 ? 'swing past' : 'stop short'} by about ${Math.round(Math.abs(a.off) * 100)}%. <kbd>U</kbd>Set ${name} to ${(speeds[k] * a.by).toFixed(2)}`);
      else if (a) say.push(`Your ${name}, ${speeds[k].toFixed(2)}, suits your hand.`);
    }
    const text = [String(t.shots), share(t.on), t.on ? `${Math.round((t.heads / t.on) * 100)}%` : '–', t.far ? `Last one landed at ${t.far} m` : 'Targets from 9 to 82 m. Ammunition never runs out', say.join('<br>') || 'Turn quickly from one target to the next and shoot. After eight turns this says whether your look speed suits your hand'];
    if (this.lastSig.yard === text.join()) return;
    this.lastSig.yard = text.join();
    this.yard.hidden = false; this.root.classList.add('yard');
    this.yard.querySelectorAll('dd, p').forEach((e, i) => (e.innerHTML = text[i]!));
  }
  private wasLow = false;
  /** On the ground: how long is left, and who is coming. */
  private fading(g: Game, me: Player, watching: boolean): void {
    this.low.hidden = !me.down;
    this.root.classList.toggle('faded', me.down && !watching);
    if (!me.down) { this.wasLow = false; return; }
    if (!this.wasLow) { this.wasLow = true; this.low.animate([{ transform: 'translate(-50%,22px)', opacity: 0 }, { transform: 'translate(-50%,0)', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.8,.3,1)' }); }
    const side = g.side(me).filter((q) => q !== me && !q.down), h = side.find((q) => q.helps === me.idx), near = side.map((q) => ({ q, d: Math.hypot(q.x - me.x, q.z - me.z) })).sort((a, b) => a.d - b.d)[0];
    const text = h ? `<b>${esc(h.name)}</b> is getting you up` : near ? `<b>${esc(near.q.name)}</b> is ${Math.round(near.d)} m away. Crawl to cover` : '';
    if (this.lastSig.low !== text) this.low.children[1]!.innerHTML = this.lastSig.low = text;
    this.low.classList.toggle('helped', !!h);
    this.low.style.setProperty('--v', String(h ? Math.min(1, me.aid / WIND.help) : Math.max(0, me.hp / 100)));
    (this.low.lastChild as HTMLElement).hidden = watching;
    const left = String(Math.ceil((me.hp / 100) * Game.lasts(me)));
    if (this.lastSig.left !== left) this.low.dataset.left = this.lastSig.left = left;
  }
  dispose(): void { this.root.remove(); }
}
/** One of yours on the ground. */
const RED = '#ff7a5c';
/** Room around the island on the full chart, for the letters and numbers. */
const EDGE = 1.06;
