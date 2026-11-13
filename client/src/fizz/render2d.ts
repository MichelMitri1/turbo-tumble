/**
 * 2D view: one pixel per cell in an offscreen canvas, scaled up without smoothing, plus a soft
 * glow layer (emissive pixels downsampled and added back) for fire, lava, sparks and lamps.
 */
import { HEAT_LUT, VIEW, colorOf, fieldColor, heatIndex, out } from './palette';
import type { Sim } from './sim';

export class Render2D {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private off: HTMLCanvasElement;
  private octx: CanvasRenderingContext2D;
  private img: ImageData;
  private buf: Uint32Array;
  private glow: HTMLCanvasElement;
  private gctx: CanvasRenderingContext2D;
  private gimg: ImageData;
  private gbuf: Uint32Array;
  private small: HTMLCanvasElement;
  private sctx: CanvasRenderingContext2D;
  private sim: Sim;
  scale = 2;
  ox = 0;
  oy = 0;

  constructor(host: HTMLElement, sim: Sim) {
    this.sim = sim;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'fz-canvas';
    host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d', { alpha: false })!;
    const mk = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return [c, c.getContext('2d')!];
    };
    [this.off, this.octx] = mk(sim.nx, sim.ny);
    this.img = this.octx.createImageData(sim.nx, sim.ny);
    this.buf = new Uint32Array(this.img.data.buffer);
    [this.glow, this.gctx] = mk(sim.nx, sim.ny);
    this.gimg = this.gctx.createImageData(sim.nx, sim.ny);
    this.gbuf = new Uint32Array(this.gimg.data.buffer);
    [this.small, this.sctx] = mk(Math.ceil(sim.nx / 4), Math.ceil(sim.ny / 4));
  }

  dispose(): void {
    this.canvas.remove();
  }

  resize(w: number, h: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    const s = Math.min(w / this.sim.nx, h / this.sim.ny);
    this.scale = s;
    this.ox = (w - this.sim.nx * s) / 2;
    this.oy = (h - this.sim.ny * s) / 2;
  }

  /** Cell under a CSS pixel position relative to the canvas. */
  cellAt(px: number, py: number): [number, number] {
    return [Math.floor((px - this.ox) / this.scale), Math.floor((py - this.oy) / this.scale)];
  }

  draw(view: number, cursor: { x: number; y: number; r: number; round: boolean; show: boolean; color: string }): void {
    const sim = this.sim;
    const { nx, ny, type } = sim;
    const buf = this.buf,
      gbuf = this.gbuf;
    let anyGlow = false;
    for (let y = 0; y < ny; y++) {
      const row = y * nx;
      for (let x = 0; x < nx; x++) {
        const i = row + x;
        const t = type[i]!;
        let r: number, g: number, b: number;
        let glow = 0;
        if (view === VIEW.NORMAL) {
          if (t === 0) {
            buf[i] = 0xff000000;
            gbuf[i] = 0;
            continue;
          }
          colorOf(sim, i, t);
          const a = out.a;
          r = out.r * a;
          g = out.g * a;
          b = out.b * a;
          glow = out.glow;
        } else if (view === VIEW.HEAT && t) {
          const h = heatIndex(sim.temp[i]!);
          r = HEAT_LUT[h]!;
          g = HEAT_LUT[h + 1]!;
          b = HEAT_LUT[h + 2]!;
        } else {
          fieldColor(sim, view, x, y, 0);
          r = out.r;
          g = out.g;
          b = out.b;
          if (t) {
            colorOf(sim, i, t);
            const k = 0.45 * out.a;
            r = r * (1 - k) + out.r * k;
            g = g * (1 - k) + out.g * k;
            b = b * (1 - k) + out.b * k;
          }
        }
        buf[i] = 0xff000000 | (b << 16) | (g << 8) | r;
        if (glow > 0) {
          anyGlow = true;
          gbuf[i] = 0xff000000 | ((b * glow) << 16) | ((g * glow) << 8) | (r * glow);
        } else gbuf[i] = 0;
      }
    }
    this.octx.putImageData(this.img, 0, 0);
    const ctx = this.ctx;
    const dpr = this.canvas.width / parseFloat(this.canvas.style.width || '1');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#07080b';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.imageSmoothingEnabled = false;
    const W = nx * this.scale,
      H = ny * this.scale;
    ctx.drawImage(this.off, this.ox, this.oy, W, H);
    if (anyGlow && view === VIEW.NORMAL) {
      this.gctx.putImageData(this.gimg, 0, 0);
      this.sctx.globalCompositeOperation = 'copy';
      this.sctx.imageSmoothingEnabled = true;
      this.sctx.drawImage(this.glow, 0, 0, this.small.width, this.small.height);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.imageSmoothingEnabled = true;
      ctx.globalAlpha = 0.9;
      ctx.drawImage(this.small, this.ox, this.oy, W, H);
      ctx.globalAlpha = 0.5;
      ctx.drawImage(this.glow, this.ox, this.oy, W, H);
      ctx.restore();
    }
    // Frame and brush.
    ctx.strokeStyle = 'rgba(120,130,150,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(this.ox - 0.5, this.oy - 0.5, W + 1, H + 1);
    if (cursor.show) {
      const cx = this.ox + (cursor.x + 0.5) * this.scale,
        cy = this.oy + (cursor.y + 0.5) * this.scale;
      const rr = (cursor.r + 0.5) * this.scale;
      ctx.strokeStyle = cursor.color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (cursor.round) ctx.arc(cx, cy, Math.max(rr, 2), 0, Math.PI * 2);
      else ctx.rect(cx - rr, cy - rr, rr * 2, rr * 2);
      ctx.stroke();
    }
  }
}
