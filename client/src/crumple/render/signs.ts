/**
 * All lettering in the world, drawn once onto one sheet: shop fronts, road signs, billboards,
 * start gantries, painted markings. Ask for a sign and get its place on the sheet. All names and
 * brands are made up (the car makers' names are the game's own seven).
 */
import * as THREE from 'three';

const W = 4096,
  H = 3072;
let canvas: HTMLCanvasElement | null = null;
let g: CanvasRenderingContext2D;
let texture: THREE.CanvasTexture | null = null;
const known = new Map<string, readonly number[]>();
let x = 0,
  y = 0,
  row = 0;

function sheet(): CanvasRenderingContext2D {
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    g = canvas.getContext('2d')!;
    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
  }
  return g;
}
export function signTexture(): THREE.Texture {
  sheet();
  return texture!;
}
/** The lettering fonts may arrive after the first sign was drawn. */
export const signFonts = (): Promise<unknown> => Promise.all(['700 40px "Barlow Condensed"', '40px "Russo One"'].map((f) => document.fonts.load(f).catch(() => [])));

/** Room on the sheet: shelves from the top. */
function place(key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void): readonly number[] {
  const old = known.get(key);
  if (old) return old;
  const c = sheet();
  if (x + w + 4 > W) {
    x = 0;
    y += row + 4;
    row = 0;
  }
  if (y + h + 4 > H) return known.values().next().value ?? [0, 0, 0.01, 0.01];
  c.save();
  c.translate(x + 2, y + 2);
  c.beginPath();
  c.rect(0, 0, w, h);
  c.clip();
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  c.lineJoin = 'round';
  draw(c, w, h);
  c.restore();
  const r = [(x + 3) / W, 1 - (y + h + 1) / H, (x + w + 1) / W, 1 - (y + 3) / H] as const;
  x += w + 4;
  row = Math.max(row, h);
  known.set(key, r);
  texture!.needsUpdate = true;
  return r;
}

const COND = '"Barlow Condensed", "Arial Narrow", sans-serif',
  WIDE = '"Russo One", "Arial Black", sans-serif',
  SERIF = 'Georgia, "Times New Roman", serif',
  HAND = '"Snell Roundhand", "Brush Script MT", cursive';
const FONTS = [`700 #px ${COND}`, `#px ${WIDE}`, `700 #px ${SERIF}`, `italic 700 #px ${SERIF}`, `700 #px ${HAND}`, `800 #px ${COND}`];
function fit(c: CanvasRenderingContext2D, t: string, font: string, cx: number, cy: number, w: number, h: number): void {
  c.font = font.replace('#', String(h));
  const m = c.measureText(t).width;
  if (m > w) c.font = font.replace('#', String((h * w) / m));
  c.fillText(t, cx, cy + h * 0.04);
}

const BOARDS: [string, string][] = [['#24423a', '#f1ead8'], ['#7c2f24', '#f4ead6'], ['#25364d', '#f0e8d8'], ['#e9e2d0', '#26221c'], ['#3b2a1e', '#e9c98a'], ['#17191c', '#f4f3ee'], ['#c8a24a', '#1d1a14'], ['#8f1f2a', '#fff4e0'], ['#2c5a63', '#f5efe0'], ['#f3efe6', '#8f1f2a']];
const hash = (s: string) => {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) >>> 0;
  return h;
};
/** A shop's name over its windows; the look follows from the name. 8 : 1. */
export function shopSign(name: string): readonly number[] {
  return place(`shop ${name}`, 640, 80, (c, w, h) => {
    const k = hash(name);
    const [bg, fg] = BOARDS[k % BOARDS.length]!;
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = fg;
    c.globalAlpha = 0.55;
    c.lineWidth = 3;
    if (k % 3 === 0) c.strokeRect(7, 7, w - 14, h - 14);
    c.globalAlpha = 1;
    c.fillStyle = fg;
    const f = FONTS[(k >>> 4) % FONTS.length]!;
    fit(c, f.includes('Snell') || f.includes('italic') ? name.toLowerCase().replace(/(^|\s|&\s)\S/g, (q) => q.toUpperCase()) : name, f, w / 2, h / 2, w * 0.86, h * 0.62);
  });
}
/** Plain text on a colour. */
export function plate(text: string, bg: string, fg: string, w = 512, h = 96, o: { font?: number; border?: string; round?: number; pad?: number } = {}): readonly number[] {
  return place(`plate ${text} ${bg} ${fg} ${w} ${h} ${o.font} ${o.border}`, w, h, (c) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    if (o.border) {
      c.strokeStyle = o.border;
      c.lineWidth = h * 0.05;
      c.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12);
    }
    c.fillStyle = fg;
    const lines = text.split('|');
    lines.forEach((t, i) => fit(c, t, FONTS[o.font ?? 0]!, w / 2, (h * (i + 0.5)) / lines.length + (lines.length > 1 ? (i ? -1 : 1) * h * 0.03 : 0), w * (o.pad ?? 0.88), (h / lines.length) * 0.66));
  });
}
/** Direction board: green, white border, arrow and distance. */
export function guide(lines: string[], o: { bg?: string; arrow?: string } = {}): readonly number[] {
  const h = 72 * lines.length + 28;
  return place(`guide ${lines.join('|')} ${o.bg} ${o.arrow}`, 512, h, (c, w) => {
    c.fillStyle = o.bg ?? '#0b5a3a';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#f3f3ee';
    c.lineWidth = 6;
    c.beginPath();
    c.roundRect(8, 8, w - 16, h - 16, 16);
    c.stroke();
    c.fillStyle = '#f7f7f2';
    lines.forEach((t, i) => {
      const [name, far] = t.split('~');
      const yy = 14 + 72 * i + 36;
      c.textAlign = 'left';
      c.font = `700 50px ${COND}`;
      c.fillText(name!, 34, yy + 2, far ? 360 : 440);
      if (far) {
        c.textAlign = 'right';
        c.fillText(far, w - 34, yy + 2);
      }
    });
  });
}
/** Small road signs, square cells; `kind` picks the shape. */
export function roadSign(kind: string): readonly number[] {
  return place(`road ${kind}`, 192, 192, (c) => {
    c.clearRect(0, 0, 192, 192);
    const [k, t] = kind.split(':') as [string, string?];
    const poly = (n: number, r: number, turn: number, fill: string) => {
      c.beginPath();
      for (let i = 0; i < n; i++) c.lineTo(96 + Math.cos(turn + (i / n) * 6.2832) * r, 96 + Math.sin(turn + (i / n) * 6.2832) * r);
      c.closePath();
      c.fillStyle = fill;
      c.fill();
    };
    if (k === 'stop') {
      poly(8, 96, 0.3927, '#f4f2ee');
      poly(8, 88, 0.3927, '#b3121d');
      c.fillStyle = '#fff';
      fit(c, 'STOP', `800 #px ${COND}`, 96, 98, 150, 74);
    } else if (k === 'yield') {
      c.beginPath();
      c.moveTo(4, 20);
      c.lineTo(188, 20);
      c.lineTo(96, 180);
      c.closePath();
      c.fillStyle = '#b3121d';
      c.fill();
      c.beginPath();
      c.moveTo(40, 40);
      c.lineTo(152, 40);
      c.lineTo(96, 138);
      c.closePath();
      c.fillStyle = '#f7f5f0';
      c.fill();
    } else if (k === 'warn') {
      poly(4, 95, 0, '#17191c');
      poly(4, 90, 0, '#f0b310');
      c.fillStyle = c.strokeStyle = '#17191c';
      c.lineWidth = 13;
      c.lineCap = 'round';
      if (t === 'bend' || t === 'bendl') {
        const s = t === 'bend' ? 1 : -1;
        c.beginPath();
        c.moveTo(96 - s * 14, 142);
        c.lineTo(96 - s * 14, 104);
        c.quadraticCurveTo(96 - s * 12, 82, 96 + s * 14, 66);
        c.stroke();
        c.beginPath();
        c.moveTo(96 + s * 36, 46);
        c.lineTo(96 + s * 26, 84);
        c.lineTo(96 + s * 0, 56);
        c.fill();
      } else if (t === 'deer') {
        c.font = '88px sans-serif';
        c.beginPath();
        c.ellipse(92, 100, 34, 15, -0.15, 0, 7);
        c.fill();
        c.lineWidth = 7;
        for (const [a, b] of [[66, 58], [76, 84], [112, 118], [120, 136]]) {
          c.beginPath();
          c.moveTo(a!, 106);
          c.lineTo(b!, 142);
          c.stroke();
        }
        c.beginPath();
        c.moveTo(118, 94);
        c.lineTo(134, 66);
        c.lineTo(148, 72);
        c.stroke();
        c.lineWidth = 4;
        c.beginPath();
        c.moveTo(134, 64);
        c.lineTo(126, 42);
        c.moveTo(136, 64);
        c.lineTo(146, 44);
        c.stroke();
      } else if (t === 'rocks') {
        c.beginPath();
        c.moveTo(56, 140);
        c.lineTo(56, 62);
        c.lineTo(110, 140);
        c.fill();
        for (const [a, b, r] of [[108, 74, 10], [124, 104, 8], [136, 132, 9]]) {
          c.beginPath();
          c.arc(a!, b!, r!, 0, 7);
          c.fill();
        }
      } else if (t === 'hill') {
        c.beginPath();
        c.moveTo(46, 82);
        c.lineTo(146, 128);
        c.lineTo(46, 128);
        c.fill();
        fit(c, '10%', `800 #px ${COND}`, 108, 74, 60, 36);
      } else if (t === 'jump') {
        c.beginPath();
        c.moveTo(40, 130);
        c.quadraticCurveTo(76, 124, 96, 84);
        c.lineTo(96, 130);
        c.fill();
        c.lineWidth = 6;
        c.beginPath();
        c.arc(112, 104, 40, -2.2, -0.4);
        c.stroke();
      } else if (t === 'train') {
        c.lineWidth = 9;
        c.beginPath();
        c.moveTo(60, 60);
        c.lineTo(132, 132);
        c.moveTo(132, 60);
        c.lineTo(60, 132);
        c.stroke();
        fit(c, 'R', `800 #px ${COND}`, 62, 98, 30, 42);
        fit(c, 'R', `800 #px ${COND}`, 130, 98, 30, 42);
      } else fit(c, t ?? '!', `800 #px ${COND}`, 96, 98, 110, 74);
    } else if (k === 'limit') {
      c.fillStyle = '#17191c';
      c.fillRect(24, 4, 144, 184);
      c.fillStyle = '#f7f5f0';
      c.fillRect(28, 8, 136, 176);
      c.fillStyle = '#17191c';
      fit(c, 'SPEED', `800 #px ${COND}`, 96, 36, 110, 34);
      fit(c, 'LIMIT', `800 #px ${COND}`, 96, 68, 110, 34);
      fit(c, t ?? '35', `800 #px ${COND}`, 96, 130, 116, 96);
    } else if (k === 'ring') {
      poly(40, 94, 0, '#b3121d');
      poly(40, 74, 0, '#f7f5f0');
      c.fillStyle = '#17191c';
      fit(c, t ?? '50', `800 #px ${COND}`, 96, 98, 108, 92);
    } else if (k === 'noentry') {
      poly(40, 94, 0, '#b3121d');
      c.fillStyle = '#f7f5f0';
      c.fillRect(34, 78, 124, 36);
    } else if (k === 'park') {
      c.fillStyle = '#1c4f9c';
      c.beginPath();
      c.roundRect(10, 10, 172, 172, 18);
      c.fill();
      c.fillStyle = '#fff';
      fit(c, 'P', `800 #px ${COND}`, 96, 100, 120, 150);
    } else if (k === 'helipad') {
      poly(48, 94, 0, '#f0eee6');
      poly(48, 84, 0, '#7e8387');
      c.fillStyle = '#f0eee6';
      fit(c, 'H', `800 #px ${COND}`, 96, 100, 90, 128);
    } else if (k === 'shield') {
      c.beginPath();
      c.moveTo(20, 30);
      c.quadraticCurveTo(96, 4, 172, 30);
      c.quadraticCurveTo(186, 120, 96, 184);
      c.quadraticCurveTo(6, 120, 20, 30);
      c.fillStyle = '#17315c';
      c.fill();
      c.lineWidth = 7;
      c.strokeStyle = '#f7f5f0';
      c.stroke();
      c.fillStyle = '#b3121d';
      c.fillRect(28, 30, 136, 26);
      c.fillStyle = '#fff';
      fit(c, t ?? '9', `800 #px ${COND}`, 96, 110, 116, 92);
    } else if (k === 'board') {
      c.fillStyle = '#f4f2ea';
      c.fillRect(0, 0, 192, 192);
      c.strokeStyle = '#17191c';
      c.lineWidth = 8;
      c.strokeRect(8, 8, 176, 176);
      c.fillStyle = '#17191c';
      fit(c, t ?? '100', `#px ${WIDE}`, 96, 98, 150, 88);
    } else if (k === 'arrow') {
      const s = t === '<' ? -1 : 1;
      c.fillStyle = '#17191c';
      c.fillRect(0, 0, 192, 192);
      c.fillStyle = '#f2c21b';
      c.beginPath();
      for (const [a, b] of [[-62, 18], [8, 18], [68, 96], [8, 174], [-62, 174], [-2, 96]]) c.lineTo(96 + s * a!, b!);
      c.fill();
    }
  });
}
/** Chequered strip. */
export const checks = (): readonly number[] =>
  place('checks', 512, 128, (c) => {
    for (let i = 0; i < 16; i++)
      for (let j = 0; j < 4; j++) {
        c.fillStyle = (i + j) % 2 ? '#f4f3ee' : '#17191c';
        c.fillRect(i * 32, j * 32, 32, 32);
      }
  });
/** Dark patch for the backs of signs. */
export const dark = (): readonly number[] =>
  place('dark', 16, 16, (c) => {
    c.fillStyle = '#3a3d40';
    c.fillRect(0, 0, 16, 16);
  });

export const ADS: [string, string, string][] = [['AURELIA GT', '#9d1420', '#fff'], ['IBEX KESTREL', '#e9e6df', '#16181b'], ['HALCYON', '#16181b', '#f2c21b'], ['BASTION TRUCKS', '#1d3b2c', '#f0ece0'], ['MULEHAUS VANS', '#e9b91c', '#16181b'], ['CORSA ATLAS', '#1c4a86', '#fff'], ['COVET MOTORS', '#f2efe8', '#1c4a86'], ['HALVORSEN PROVING', '#ff6a13', '#16181b'], ['NORTHBOUND OIL', '#0d2b45', '#f5b942'], ['GRIPSTONE TYRES', '#f5c400', '#111'], ['VELLUM RADIO 98.4', '#4a1d5c', '#ffd9f2'], ['OSPREY TOOLS', '#c8391f', '#fff']];
/** Banner along a track wall. 8 : 1. */
export const banner = (i: number): readonly number[] => {
  const [t, bg, fg] = ADS[((i % ADS.length) + ADS.length) % ADS.length]!;
  return plate(t, bg, fg, 768, 96, { font: 1, pad: 0.84 });
};

type Pen = (c: CanvasRenderingContext2D, w: number, h: number) => void;
const sky = (a: string, b: string): Pen => (c, w, h) => {
  const f = c.createLinearGradient(0, 0, 0, h);
  f.addColorStop(0, a);
  f.addColorStop(1, b);
  c.fillStyle = f;
  c.fillRect(0, 0, w, h);
};
const ridge = (c: CanvasRenderingContext2D, w: number, base: number, amp: number, col: string, k: number) => {
  c.fillStyle = col;
  c.beginPath();
  c.moveTo(0, 999);
  for (let i = 0; i <= 24; i++) c.lineTo((i / 24) * w, base - amp * Math.abs(Math.sin(i * k) * Math.cos(i * k * 0.37 + 1)));
  c.lineTo(w, 999);
  c.fill();
};
/** Side view of a low car, for posters. */
const car = (c: CanvasRenderingContext2D, x0: number, y0: number, s: number, col: string) => {
  c.save();
  c.translate(x0, y0);
  c.scale(s, s);
  c.fillStyle = col;
  c.beginPath();
  c.moveTo(-100, 0);
  c.quadraticCurveTo(-106, -20, -84, -25);
  c.quadraticCurveTo(-52, -30, -30, -45);
  c.quadraticCurveTo(6, -54, 34, -44);
  c.quadraticCurveTo(58, -32, 92, -29);
  c.quadraticCurveTo(108, -22, 104, 0);
  c.closePath();
  c.fill();
  c.fillStyle = 'rgba(12,16,22,.86)';
  c.beginPath();
  c.moveTo(-34, -30);
  c.quadraticCurveTo(-18, -44, 4, -46);
  c.quadraticCurveTo(28, -44, 40, -31);
  c.closePath();
  c.fill();
  for (const q of [-62, 64]) {
    c.fillStyle = '#101114';
    c.beginPath();
    c.arc(q, -2, 19, 0, 7);
    c.fill();
    c.fillStyle = '#aeb3b8';
    c.beginPath();
    c.arc(q, -2, 11, 0, 7);
    c.fill();
  }
  c.restore();
};
const POSTERS: Pen[] = [
  (c, w, h) => { sky('#13203a', '#e2683c')(c, w, h); ridge(c, w, h * 0.8, 70, '#1b1420', 0.7); car(c, w * 0.66, h * 0.86, 1.5, '#c21f2b'); c.fillStyle = '#fff'; c.textAlign = 'left'; c.font = `92px ${WIDE}`; c.fillText('AURELIA', 34, 78); c.font = `700 40px ${COND}`; c.fillText('Faster than your excuses.', 38, 142); },
  (c, w, h) => { c.fillStyle = '#f5c400'; c.fillRect(0, 0, w, h); c.fillStyle = '#111'; c.beginPath(); c.arc(w * 0.8, h * 0.56, 118, 0, 7); c.fill(); c.fillStyle = '#f5c400'; c.beginPath(); c.arc(w * 0.8, h * 0.56, 62, 0, 7); c.fill(); c.fillStyle = '#111'; c.textAlign = 'left'; c.font = `76px ${WIDE}`; c.fillText('GRIPSTONE', 32, 84); c.font = `700 46px ${COND}`; c.fillText('Four good reasons', 34, 152); c.fillText('to stay on the road.', 34, 202); },
  (c, w, h) => { sky('#f3d9b0', '#eaa15a')(c, w, h); c.fillStyle = '#7b3a1e'; c.beginPath(); c.ellipse(w * 0.77, h * 0.44, 96, 48, 0, Math.PI, 0); c.fill(); c.fillStyle = '#4c8a3a'; c.fillRect(w * 0.77 - 104, h * 0.44, 208, 14); c.fillStyle = '#5a2412'; c.fillRect(w * 0.77 - 96, h * 0.44 + 16, 192, 28); c.fillStyle = '#f0b52c'; c.fillRect(w * 0.77 - 100, h * 0.44 + 46, 200, 10); c.fillStyle = '#8a4422'; c.beginPath(); c.roundRect(w * 0.77 - 96, h * 0.44 + 58, 192, 30, [0, 0, 20, 20]); c.fill(); c.fillStyle = '#7d1c14'; c.textAlign = 'left'; c.font = `84px ${WIDE}`; c.fillText("DOTTIE'S", 30, 78); c.font = `700 48px ${COND}`; c.fillText('Burgers · Pie · 24 hours', 32, 150); c.font = `800 54px ${COND}`; c.fillText('NEXT EXIT', 32, 214); },
  (c, w, h) => { sky('#0c4a6e', '#38a3b8')(c, w, h); c.fillStyle = '#ffe9a8'; c.beginPath(); c.arc(w * 0.78, h * 0.5, 66, 0, 7); c.fill(); for (let i = 0; i < 5; i++) { c.strokeStyle = 'rgba(255,255,255,.65)'; c.lineWidth = 6; c.beginPath(); for (let k = 0; k <= 30; k++) c.lineTo((k / 30) * w, h * (0.72 + i * 0.07) + Math.sin(k * 0.8 + i) * 6); c.stroke(); } c.fillStyle = '#fff'; c.textAlign = 'left'; c.font = `italic 700 78px ${SERIF}`; c.fillText('Lakeside Lodge', 32, 74); c.font = `700 42px ${COND}`; c.fillText('Rooms · Boats · Trout', 36, 136); },
  (c, w, h) => { c.fillStyle = '#101418'; c.fillRect(0, 0, w, h); c.fillStyle = '#ff6a13'; c.fillRect(0, h * 0.72, w, 14); c.textAlign = 'left'; c.font = `68px ${WIDE}`; c.fillText('HALVORSEN', 32, 74); c.fillStyle = '#fff'; c.font = `700 50px ${COND}`; c.fillText('Break it here first.', 34, 142); car(c, w * 0.74, h * 0.71, 1.25, '#e9e6df'); },
  (c, w, h) => { sky('#1d3b2c', '#5d8a4d')(c, w, h); ridge(c, w, h * 0.9, 120, '#12261c', 0.9); c.fillStyle = '#f0ece0'; c.textAlign = 'left'; c.font = `74px ${WIDE}`; c.fillText('BASTION', 32, 76); c.font = `700 46px ${COND}`; c.fillText('Trucks for people who', 34, 142); c.fillText('bring their own road.', 34, 192); },
  (c, w, h) => { c.fillStyle = '#efe6d2'; c.fillRect(0, 0, w, h); c.fillStyle = '#b3121d'; c.fillRect(0, 0, w, 64); c.fillStyle = '#fff'; c.font = `800 48px ${COND}`; c.fillText('LAW OFFICES OF BRAM & BRAM', w / 2, 36); c.fillStyle = '#1d2430'; c.font = `60px ${WIDE}`; c.fillText('CRASHED?', w / 2, 122); c.font = `700 44px ${COND}`; c.fillText('Of course you did. Call us.', w / 2, 186); c.font = `800 40px ${COND}`; c.fillText('555 0147', w / 2, 230); },
  (c, w, h) => { sky('#2a0f3d', '#c4316e')(c, w, h); c.fillStyle = '#ffd34d'; c.beginPath(); c.arc(w * 0.8, h * 0.6, 90, Math.PI, 0); c.fill(); c.fillStyle = '#fff'; c.textAlign = 'left'; c.font = `70px ${WIDE}`; c.fillText('VELLUM 98.4', 30, 76); c.font = `700 46px ${COND}`; c.fillText('All night. No talking.', 34, 142); },
  (c, w, h) => { c.fillStyle = '#0d2b45'; c.fillRect(0, 0, w, h); c.fillStyle = '#f5b942'; c.beginPath(); c.moveTo(w * 0.82, 40); c.quadraticCurveTo(w * 0.94, 150, w * 0.82, 196); c.quadraticCurveTo(w * 0.7, 150, w * 0.82, 40); c.fill(); c.textAlign = 'left'; c.font = `62px ${WIDE}`; c.fillText('NORTHBOUND', 30, 76); c.fillStyle = '#fff'; c.font = `700 46px ${COND}`; c.fillText('Last fuel for a while.', 34, 142); c.fillText('We mean it.', 34, 192); },
  (c, w, h) => { sky('#f7f3ea', '#d8e6e4')(c, w, h); c.fillStyle = '#2c5a63'; c.textAlign = 'left'; c.font = `italic 700 76px ${SERIF}`; c.fillText('Costa Brisa', 32, 80); c.font = `700 44px ${COND}`; c.fillText('Sea air, slow lunches,', 34, 146); c.fillText('fast corners.', 34, 194); c.fillStyle = '#e07a4a'; c.beginPath(); c.arc(w * 0.82, h * 0.46, 60, 0, 7); c.fill(); c.fillStyle = '#2c8f9c'; c.fillRect(w * 0.66, h * 0.62, w, 60); },
];
/** Roadside poster. 2.6 : 1. */
export const poster = (i: number): readonly number[] => place(`poster ${i % POSTERS.length}`, 640, 250, POSTERS[((i % POSTERS.length) + POSTERS.length) % POSTERS.length]!);
/** Lettering painted on the ground: white on nothing. */
export const ground = (text: string, colour = '#eceae2'): readonly number[] =>
  place(`ground ${text} ${colour}`, Math.min(1024, 150 + text.length * 74), 160, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.fillStyle = colour;
    fit(c, text, `800 #px ${COND}`, w / 2, h / 2, w * 0.96, h * 0.95);
  });
export const forget = (): void => {
  known.clear();
  x = y = row = 0;
  if (canvas) g.clearRect(0, 0, W, H);
};
