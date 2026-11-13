/**
 * Fizzbox — falling-sand chemistry sandbox with a 2D and a 3D world.
 * UI shell, input, undo, save/load and the main loop.
 */
import './styles.css';
import { CAT, CATS, COUNT, E, F, FLAGS, NAME, TOOL, TOOLS, itemColor, itemDesc, itemName } from './elements';
import type { Cat } from './elements';
import { Sim, type Snapshot } from './sim';
import { Render2D } from './render2d';
import { Render3D } from './render3d';
import { VIEW_NAMES } from './palette';
import { DEMOS } from './demos';

type Mode = '2d' | '3d';
type Tab = Cat | 'Tools';

const SIZES: Record<Mode, { name: string; dims: [number, number, number] }[]> = {
  '2d': [
    { name: 'Small', dims: [256, 160, 1] },
    { name: 'Normal', dims: [400, 256, 1] },
    { name: 'Large', dims: [600, 384, 1] },
  ],
  '3d': [
    { name: 'Small', dims: [56, 48, 56] },
    { name: 'Normal', dims: [80, 64, 80] },
    { name: 'Large', dims: [104, 80, 104] },
  ],
};

const params = new URLSearchParams(location.search);

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
const lum = (c: number): number => (((c >> 16) & 255) * 0.299 + ((c >> 8) & 255) * 0.587 + (c & 255) * 0.114) / 255;

class App {
  mode: Mode = params.get('mode') === '3d' ? '3d' : '2d';
  sizeIdx: Record<Mode, number> = { '2d': 1, '3d': 1 };
  sim!: Sim;
  r2: Render2D | null = null;
  r3: Render3D | null = null;
  primary = E.SAND;
  secondary: number = TOOL.ERASE;
  brush: Record<Mode, number> = { '2d': 4, '3d': 3 };
  round = true;
  view = 0;
  paused = false;
  stepOnce = false;
  drop = false;
  tab: Tab = 'Powders';
  search = '';
  private undo: Snapshot[] = [];
  // Pointer state.
  private down = -1;
  private downBtn = -1;
  private shape: 'free' | 'line' | 'rect' = 'free';
  private px = 0;
  private py = 0;
  private inside = false;
  private cell: [number, number] = [0, 0];
  private last: [number, number] = [0, 0];
  private start: [number, number] = [0, 0];
  private dragDX = 0;
  private dragDY = 0;
  /** 3D: brush depth locked at the start of a stroke, so holding still doesn't build a tower. */
  private lockDist = 0;
  // Stats.
  private frames = 0;
  private fps = 0;
  private simMs = 0;
  private lastStat = performance.now();
  // DOM.
  private root: HTMLElement;
  private stage!: HTMLElement;
  private hudTL!: HTMLElement;
  private hudBL!: HTMLElement;
  private hint!: HTMLElement;
  private elems!: HTMLElement;
  private cats!: HTMLElement;
  private selL!: HTMLElement;
  private selR!: HTMLElement;
  private help!: HTMLElement;

  constructor(root: HTMLElement) {
    this.root = root;
    this.buildDom();
    this.setMode(this.mode, true);
    const demo = params.get('demo');
    if (demo) this.loadDemo(demo);
    (window as unknown as { __fz: App }).__fz = this;
    requestAnimationFrame(this.loop);
  }

  // ───────────────────────────── DOM ─────────────────────────────

  private buildDom(): void {
    this.root.innerHTML = `
      <div class="fz">
        <header class="fz-top">
          <a class="fz-home" href="/" title="Back to the arcade">‹</a>
          <div class="fz-logo">FIZZ<b>BOX</b></div>
          <div class="fz-seg" data-modes>
            <button data-mode="2d">2D</button><button data-mode="3d">3D</button>
          </div>
          <div class="fz-group">
            <button data-act="pause" title="Pause (Space)">❚❚</button>
            <button data-act="step" title="Advance one frame (F)">Step</button>
          </div>
          <label class="fz-field">View <select data-view>${VIEW_NAMES.map((n, i) => `<option value="${i}">${n}</option>`).join('')}</select></label>
          <label class="fz-field">World <select data-size></select></label>
          <label class="fz-check"><input type="checkbox" data-air checked /> Air</label>
          <label class="fz-check"><input type="checkbox" data-heat checked /> Heat</label>
          <label class="fz-check" title="Air carries heat too (slower)"><input type="checkbox" data-amb /> Ambient heat</label>
          <div class="fz-spacer"></div>
          <select data-demo class="fz-demo"><option value="">Load an example…</option>${DEMOS.map((d) => `<option value="${d.id}">${d.name}</option>`).join('')}</select>
          <div class="fz-group">
            <button data-act="undo" title="Undo last stroke (Ctrl+Z)">Undo</button>
            <button data-act="clear" title="Empty the world">Clear</button>
            <button data-act="save" title="Download this world (Ctrl+S)">Save</button>
            <button data-act="open" title="Open a saved world (Ctrl+O)">Open</button>
            <button data-act="help" title="Controls (H)">?</button>
          </div>
        </header>
        <main class="fz-stage">
          <div class="fz-hud fz-hud-tl"></div>
          <div class="fz-hud fz-hud-bl"></div>
          <div class="fz-hint"></div>
        </main>
        <footer class="fz-bar">
          <nav class="fz-cats"></nav>
          <div class="fz-elems"></div>
          <div class="fz-tools">
            <div class="fz-sel"><span>L</span><div class="fz-chip" data-sel-l></div></div>
            <div class="fz-sel"><span>R</span><div class="fz-chip" data-sel-r></div></div>
            <button data-act="shape" title="Brush shape (Tab)">◯</button>
            <div class="fz-size"><button data-act="smaller">−</button><b data-size-val></b><button data-act="bigger">+</button></div>
            <input class="fz-search" placeholder="Search…" data-search />
          </div>
        </footer>
        <div class="fz-help fz-hidden">
          <div class="fz-help-in">
            <h2>Fizzbox controls</h2>
            <div class="fz-cols">
              <div>
                <h3>2D</h3>
                <p><b>Left drag</b> place the left element · <b>Right drag</b> place the right one (Erase by default)</p>
                <p><b>Shift + drag</b> straight line · <b>Ctrl + drag</b> filled box · <b>Middle click</b> pick the element under the cursor</p>
                <p><b>Wheel</b> brush size</p>
              </div>
              <div>
                <h3>3D</h3>
                <p><b>Left drag</b> place on the surface under the cursor · <b>Shift + left</b> right-hand element</p>
                <p><b>Right drag</b> orbit · <b>Middle drag</b> pan · <b>Wheel</b> zoom · <b>Ctrl + wheel</b> or <b>[ ]</b> brush size</p>
                <p><b>T</b> toggle pour-from-top · <b>Alt + click</b> pick element · <b>R</b> reset camera</p>
              </div>
            </div>
            <p><b>Space</b> pause · <b>F</b> step one frame · <b>M</b> switch 2D / 3D · <b>Tab</b> round / square brush · <b>1–4</b> views (normal, heat, pressure, air flow) · <b>Ctrl+Z</b> undo · <b>Ctrl+S</b> save · <b>Ctrl+O</b> open</p>
            <p class="fz-dim">Heat flows between touching particles; everything melts, boils, freezes, burns or explodes at its own temperature. Air pressure from explosions shatters glass and pushes powders and gases. Sparks run through conductors from batteries and sensors. Hover any element button for what it does.</p>
            <button data-act="help">Close</button>
          </div>
        </div>
      </div>`;
    const q = <T extends HTMLElement>(s: string): T => this.root.querySelector<T>(s)!;
    this.stage = q('.fz-stage');
    this.hudTL = q('.fz-hud-tl');
    this.hudBL = q('.fz-hud-bl');
    this.hint = q('.fz-hint');
    this.elems = q('.fz-elems');
    this.cats = q('.fz-cats');
    this.selL = q('[data-sel-l]');
    this.selR = q('[data-sel-r]');
    this.help = q('.fz-help');

    this.root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => (b.onclick = () => this.setMode(b.dataset.mode as Mode)));
    this.root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => (b.onclick = () => this.act(b.dataset.act!)));
    const view = q<HTMLSelectElement>('[data-view]');
    view.onchange = () => {
      this.view = Number(view.value);
      view.blur();
    };
    const size = q<HTMLSelectElement>('[data-size]');
    size.onchange = () => {
      this.sizeIdx[this.mode] = Number(size.value);
      size.blur();
      this.setMode(this.mode, true);
    };
    q<HTMLInputElement>('[data-air]').onchange = (e) => (this.sim.airOn = (e.target as HTMLInputElement).checked);
    q<HTMLInputElement>('[data-heat]').onchange = (e) => (this.sim.heatOn = (e.target as HTMLInputElement).checked);
    q<HTMLInputElement>('[data-amb]').onchange = (e) => (this.sim.ambient = (e.target as HTMLInputElement).checked);
    const demo = q<HTMLSelectElement>('[data-demo]');
    demo.onchange = () => {
      if (demo.value) this.loadDemo(demo.value);
      demo.value = '';
      demo.blur();
    };
    const search = q<HTMLInputElement>('[data-search]');
    search.oninput = () => {
      this.search = search.value.trim().toLowerCase();
      this.renderElems();
    };
    search.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        search.value = '';
        this.search = '';
        this.renderElems();
        search.blur();
      }
    };

    // Category tabs.
    const tabs: Tab[] = ['Tools', ...CATS];
    this.cats.innerHTML = tabs.map((t) => `<button data-tab="${t}">${t}</button>`).join('');
    this.cats.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => {
      b.onclick = () => {
        this.tab = b.dataset.tab as Tab;
        this.search = '';
        q<HTMLInputElement>('[data-search]').value = '';
        this.renderElems();
      };
    });
    this.renderElems();
    this.renderSel();

    // Input.
    this.stage.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    this.stage.addEventListener('contextmenu', (e) => e.preventDefault());
    this.stage.addEventListener('wheel', this.onWheel, { passive: false, capture: true });
    this.stage.addEventListener('pointerleave', () => (this.inside = false));
    window.addEventListener('keydown', this.onKey);
    new ResizeObserver(() => this.resize()).observe(this.stage);
  }

  private items(): number[] {
    if (this.search) {
      const all = [...TOOLS.map((t) => t.id)];
      for (let i = 1; i < COUNT; i++) if (!(FLAGS[i]! & F.HIDDEN)) all.push(i);
      return all.filter((id) => itemName(id).toLowerCase().includes(this.search));
    }
    if (this.tab === 'Tools') return TOOLS.map((t) => t.id);
    const out: number[] = [];
    for (let i = 1; i < COUNT; i++) if (CAT[i] === this.tab && !(FLAGS[i]! & F.HIDDEN)) out.push(i);
    return out;
  }

  private renderElems(): void {
    this.cats.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.classList.toggle('on', !this.search && b.dataset.tab === this.tab));
    this.elems.innerHTML = this.items()
      .map((id) => {
        const c = itemColor(id);
        const fg = lum(c) > 0.55 ? '#111' : '#f4f4f4';
        const cls = id === this.primary ? ' l' : id === this.secondary ? ' r' : '';
        return `<button class="fz-el${cls}" data-id="${id}" style="--c:${hex(c)};color:${fg}" title="${itemName(id)} — ${itemDesc(id)}">${itemName(id)}</button>`;
      })
      .join('');
    this.elems.querySelectorAll<HTMLButtonElement>('[data-id]').forEach((b) => {
      const id = Number(b.dataset.id);
      b.onclick = () => this.select(id, false);
      b.oncontextmenu = (e) => {
        e.preventDefault();
        this.select(id, true);
      };
    });
  }

  private select(id: number, right: boolean): void {
    if (right) this.secondary = id;
    else this.primary = id;
    this.renderElems();
    this.renderSel();
  }

  private renderSel(): void {
    const paint = (el: HTMLElement, id: number): void => {
      const c = itemColor(id);
      el.textContent = itemName(id);
      el.style.background = hex(c);
      el.style.color = lum(c) > 0.55 ? '#111' : '#f4f4f4';
    };
    paint(this.selL, this.primary);
    paint(this.selR, this.secondary);
    this.root.querySelector('[data-size-val]')!.textContent = String(this.brush[this.mode]);
    this.root.querySelector('[data-act="shape"]')!.textContent = this.round ? '◯' : '▢';
    this.root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === this.mode));
    this.root.querySelector('[data-act="pause"]')!.textContent = this.paused ? '▶' : '❚❚';
    const size = this.root.querySelector<HTMLSelectElement>('[data-size]')!;
    size.innerHTML = SIZES[this.mode].map((s, i) => `<option value="${i}">${s.name} ${s.dims[2] > 1 ? s.dims.join('×') : `${s.dims[0]}×${s.dims[1]}`}</option>`).join('');
    size.value = String(this.sizeIdx[this.mode]);
  }

  private showHint(text: string, ms = 3500): void {
    this.hint.textContent = text;
    this.hint.classList.add('on');
    clearTimeout((this.hint as unknown as { _t: number })._t);
    (this.hint as unknown as { _t: number })._t = window.setTimeout(() => this.hint.classList.remove('on'), ms);
  }

  // ───────────────────────────── world ─────────────────────────────

  setMode(mode: Mode, force = false): void {
    if (mode === this.mode && !force && this.sim) return;
    const keep = this.sim ? { air: this.sim.airOn, heat: this.sim.heatOn, amb: this.sim.ambient } : null;
    this.r2?.dispose();
    this.r3?.dispose();
    this.r2 = this.r3 = null;
    this.mode = mode;
    const [nx, ny, nz] = SIZES[mode][this.sizeIdx[mode]]!.dims;
    this.sim = new Sim(nx, ny, nz);
    if (keep) {
      this.sim.airOn = keep.air;
      this.sim.heatOn = keep.heat;
      this.sim.ambient = keep.amb;
    }
    this.undo = [];
    if (mode === '2d') this.r2 = new Render2D(this.stage, this.sim);
    else this.r3 = new Render3D(this.stage, this.sim);
    this.stage.prepend(this.r2?.canvas ?? this.r3!.canvas);
    this.resize();
    this.renderSel();
    this.showHint(mode === '2d' ? 'Left-click to place · right-click to erase · wheel = brush size · M = switch to 3D' : 'Left-click to place on a surface · right-drag to orbit · wheel = zoom · T = pour from the top · M = 2D');
  }

  private resize(): void {
    const r = this.stage.getBoundingClientRect();
    this.r2?.resize(r.width, r.height);
    this.r3?.resize(r.width, r.height);
  }

  loadDemo(id: string): void {
    const d = DEMOS.find((x) => x.id === id);
    if (!d) return;
    this.pushUndo();
    this.sim.clear();
    d.build(this.sim);
    this.showHint(`Example: ${d.name}`);
  }

  private pushUndo(): void {
    this.undo.push(this.sim.snapshot());
    const max = this.mode === '3d' ? 4 : 12;
    while (this.undo.length > max) this.undo.shift();
  }

  private act(a: string): void {
    switch (a) {
      case 'pause':
        this.paused = !this.paused;
        this.renderSel();
        break;
      case 'step':
        this.paused = true;
        this.stepOnce = true;
        this.renderSel();
        break;
      case 'undo': {
        const s = this.undo.pop();
        if (s) this.sim.restore(s);
        else this.showHint('Nothing to undo');
        break;
      }
      case 'clear':
        this.pushUndo();
        this.sim.clear();
        break;
      case 'save':
        void this.save();
        break;
      case 'open':
        this.open();
        break;
      case 'help':
        this.help.classList.toggle('fz-hidden');
        break;
      case 'shape':
        this.round = !this.round;
        this.renderSel();
        break;
      case 'smaller':
        this.brush[this.mode] = Math.max(0, this.brush[this.mode] - 1);
        this.renderSel();
        break;
      case 'bigger':
        this.brush[this.mode] = Math.min(this.mode === '3d' ? 24 : 60, this.brush[this.mode] + 1);
        this.renderSel();
        break;
    }
  }

  // ───────────────────────────── save / load ─────────────────────────────

  private async save(): Promise<void> {
    const s = this.sim.snapshot();
    const head = new Uint32Array([0x465a4231, s.nx, s.ny, s.nz]); // "FZB1"
    const parts = [head, s.type, s.ctype, s.temp, s.life, s.tmp, s.burn, s.shade] as unknown as BlobPart[];
    let blob = new Blob(parts);
    if ('CompressionStream' in window) blob = await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fizzbox-${this.mode}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.fizz`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    this.showHint('Saved — open the .fizz file later with Open');
  }

  private open(): void {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.fizz';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      try {
        let buf = await f.arrayBuffer();
        const magic = new Uint8Array(buf, 0, 2);
        if (magic[0] === 0x1f && magic[1] === 0x8b) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
        this.loadBuffer(buf);
      } catch (err) {
        this.showHint(`Could not open that file (${(err as Error).message})`);
      }
    };
    inp.click();
  }

  private loadBuffer(buf: ArrayBuffer): void {
    const head = new Uint32Array(buf, 0, 4);
    if (head[0] !== 0x465a4231) throw new Error('not a Fizzbox save');
    const [nx, ny, nz] = [head[1]!, head[2]!, head[3]!];
    const n = nx * ny * nz;
    const mode: Mode = nz > 1 ? '3d' : '2d';
    const idx = SIZES[mode].findIndex((s) => s.dims[0] === nx && s.dims[1] === ny && s.dims[2] === nz);
    if (idx < 0) throw new Error('unknown world size');
    this.sizeIdx[mode] = idx;
    this.setMode(mode, true);
    let o = 16;
    const take = <T>(C: { new (b: ArrayBuffer, o: number, n: number): T; BYTES_PER_ELEMENT: number }): T => {
      const copy = buf.slice(o, o + n * C.BYTES_PER_ELEMENT);
      o += n * C.BYTES_PER_ELEMENT;
      return new C(copy, 0, n);
    };
    const snap: Snapshot = {
      nx,
      ny,
      nz,
      type: take(Uint8Array),
      ctype: take(Uint8Array),
      temp: take(Float32Array),
      life: take(Int16Array),
      tmp: take(Int16Array),
      burn: take(Uint16Array),
      shade: take(Int8Array),
    };
    this.sim.restore(snap);
    this.showHint('World loaded');
  }

  // ───────────────────────────── input ─────────────────────────────

  private local(e: { clientX: number; clientY: number }): [number, number] {
    const r = this.stage.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private onDown = (e: PointerEvent): void => {
    if ((e.target as HTMLElement).closest('.fz-hud, .fz-hint')) return;
    [this.px, this.py] = this.local(e);
    this.inside = true;
    if (this.mode === '3d') {
      if (e.button !== 0) return;
      if (e.altKey) {
        this.eyedrop();
        return;
      }
      this.pushUndo();
      this.down = e.shiftKey ? this.secondary : this.primary;
      this.downBtn = 0;
      const b = this.drop ? null : this.brush3();
      this.lockDist = b ? this.r3!.distTo(b.x, b.y, b.z) : 0;
      return;
    }
    e.preventDefault();
    this.cell = this.r2!.cellAt(this.px, this.py);
    if (e.button === 1) {
      this.eyedrop();
      return;
    }
    this.pushUndo();
    this.down = e.button === 2 ? this.secondary : this.primary;
    this.downBtn = e.button;
    this.shape = e.shiftKey ? 'line' : e.ctrlKey || e.metaKey ? 'rect' : 'free';
    this.start = [...this.cell];
    this.last = [...this.cell];
    if (this.shape === 'free') this.paintLine(this.cell, this.cell);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  private onMove = (e: PointerEvent): void => {
    const [x, y] = this.local(e);
    this.dragDX += x - this.px;
    this.dragDY += y - this.py;
    this.px = x;
    this.py = y;
    const r = this.stage.getBoundingClientRect();
    this.inside = e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom;
    if (this.mode === '2d') {
      this.cell = this.r2!.cellAt(x, y);
      if (this.down >= 0 && this.shape === 'free') {
        this.paintLine(this.last, this.cell);
        this.last = [...this.cell];
      }
    }
  };

  private onUp = (e: PointerEvent): void => {
    if (this.down < 0 || e.button !== this.downBtn) return;
    if (this.mode === '2d' && this.shape !== 'free') {
      if (this.shape === 'line') this.paintLine(this.start, this.cell);
      else this.paintRect(this.start, this.cell);
    }
    this.down = -1;
    this.downBtn = -1;
    this.lockDist = 0;
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.mode === '3d' && !e.ctrlKey && !e.metaKey) return; // orbit-controls zoom
    e.preventDefault();
    e.stopPropagation();
    const d = e.deltaY > 0 ? -1 : 1;
    const b = this.brush[this.mode];
    const step = b >= 12 ? 2 : 1;
    this.brush[this.mode] = Math.max(0, Math.min(this.mode === '3d' ? 24 : 60, b + d * step));
    this.renderSel();
  };

  private onKey = (e: KeyboardEvent): void => {
    if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') {
      e.preventDefault();
      this.act('undo');
      return;
    }
    if ((e.ctrlKey || e.metaKey) && k === 's') {
      e.preventDefault();
      this.act('save');
      return;
    }
    if ((e.ctrlKey || e.metaKey) && k === 'o') {
      e.preventDefault();
      this.act('open');
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (k) {
      case ' ':
        e.preventDefault();
        this.act('pause');
        break;
      case 'f':
        this.act('step');
        break;
      case 'tab':
        e.preventDefault();
        this.act('shape');
        break;
      case '[':
        this.act('smaller');
        break;
      case ']':
        this.act('bigger');
        break;
      case 'm':
        this.setMode(this.mode === '2d' ? '3d' : '2d');
        break;
      case 't':
        if (this.mode === '3d') {
          this.drop = !this.drop;
          this.showHint(this.drop ? 'Pour from the top: things drop in from above the cursor' : 'Place on the surface under the cursor');
        }
        break;
      case 'r':
        if (this.r3) {
          const s = this.sim;
          const R = Math.max(s.nx, s.ny, s.nz);
          this.r3.camera.position.set(R * 0.95, R * 0.75, R * 1.25);
          this.r3.controls.target.set(0, -s.ny * 0.12, 0);
        }
        break;
      case 'h':
      case 'f1':
        e.preventDefault();
        this.act('help');
        break;
      case 'escape':
        this.help.classList.add('fz-hidden');
        break;
      case '1':
      case '2':
      case '3':
      case '4':
        this.view = Number(k) - 1;
        this.root.querySelector<HTMLSelectElement>('[data-view]')!.value = String(this.view);
        break;
    }
  };

  private eyedrop(): void {
    let t = 0;
    if (this.mode === '2d') {
      const i = this.sim.at(this.cell[0], this.cell[1], 0);
      if (i >= 0) t = this.sim.type[i]!;
    } else {
      const p = this.pick3();
      if (p) {
        const i = this.sim.at(p.x - p.nx, p.y - p.ny, p.z - p.nz);
        if (i >= 0) t = this.sim.type[i]!;
      }
    }
    if (t) {
      this.select(t, false);
      this.tab = CAT[t] ?? this.tab;
      this.renderElems();
    }
  }

  private windVec(): [number, number, number] {
    const dx = this.dragDX,
      dy = this.dragDY;
    const m = Math.hypot(dx, dy);
    if (m < 0.5) return [0, 0, 0];
    const k = Math.min(3, m / 6) / m;
    if (this.mode === '2d') return [dx * k, dy * k, 0];
    const cam = this.r3!.camera;
    const right = cam.matrixWorld.elements.slice(0, 3);
    const up = cam.matrixWorld.elements.slice(4, 7);
    // World → sim (y flips).
    return [(right[0]! * dx - up[0]! * dy) * k, -(right[1]! * dx - up[1]! * dy) * k, (right[2]! * dx - up[2]! * dy) * k];
  }

  private paintLine(a: [number, number], b: [number, number]): void {
    const r = this.brush['2d'];
    const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
    const stride = Math.max(1, Math.floor(r / 2));
    const wind = this.windVec();
    for (let k = 0; k <= n; k += stride) {
      const t = n ? k / n : 0;
      this.sim.paint(Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), 0, r, this.round, this.down, wind);
    }
    if (n % stride) this.sim.paint(b[0], b[1], 0, r, this.round, this.down, wind);
  }

  private paintRect(a: [number, number], b: [number, number]): void {
    const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
    const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.sim.paint(x, y, 0, 0, false, this.down);
  }

  private pick3(): ReturnType<Render3D['pick']> {
    const r = this.stage.getBoundingClientRect();
    return this.r3!.pick((this.px / r.width) * 2 - 1, -(this.py / r.height) * 2 + 1);
  }

  /** Where the 3D brush lands this frame. */
  private brush3(): { x: number; y: number; z: number } | null {
    const p = this.pick3();
    if (!p) return null;
    const r = this.brush['3d'];
    if (this.drop) return { x: p.x - p.nx, y: r + 1, z: p.z - p.nz };
    const k = Math.round(r * 0.6);
    return { x: p.x + p.nx * k, y: p.y + p.ny * k, z: p.z + p.nz * k };
  }

  // ───────────────────────────── loop ─────────────────────────────

  private loop = (): void => {
    requestAnimationFrame(this.loop);
    const sim = this.sim;
    // Hold-to-paint (continuous tools, 3D surface painting).
    let b3: { x: number; y: number; z: number } | null = null;
    if (this.mode === '3d' && this.inside) {
      if (this.down >= 0 && this.lockDist > 0) {
        const r = this.stage.getBoundingClientRect();
        b3 = this.r3!.rayAt((this.px / r.width) * 2 - 1, -(this.py / r.height) * 2 + 1, this.lockDist);
      } else b3 = this.brush3();
    }
    if (this.down >= 0) {
      if (this.mode === '3d') {
        if (b3) sim.paint(b3.x, b3.y, b3.z, this.brush['3d'], this.round, this.down, this.windVec());
      } else if (this.shape === 'free') this.paintLine(this.cell, this.cell);
    }
    this.dragDX = this.dragDY = 0;
    if (!this.paused || this.stepOnce) {
      const t0 = performance.now();
      sim.step();
      this.simMs = this.simMs * 0.9 + (performance.now() - t0) * 0.1;
      this.stepOnce = false;
    }
    const col = this.down === this.secondary && this.down !== this.primary ? '#ff8a8a' : '#ffffff';
    if (this.r2) {
      let show = this.inside;
      let cx = this.cell[0],
        cy = this.cell[1];
      if (this.down >= 0 && this.shape !== 'free') {
        cx = this.cell[0];
        cy = this.cell[1];
        show = true;
      }
      this.r2.draw(this.view, { x: cx, y: cy, r: this.brush['2d'], round: this.round, show, color: col });
    } else if (this.r3) {
      this.r3.setBrush(b3, this.brush['3d'], this.round, col);
      this.r3.draw(this.view);
    }
    this.frames++;
    const now = performance.now();
    if (now - this.lastStat > 250) {
      this.fps = (this.frames * 1000) / (now - this.lastStat);
      this.frames = 0;
      this.lastStat = now;
      this.updateHud();
    }
  };

  private updateHud(): void {
    const s = this.sim;
    this.hudTL.textContent = `${Math.round(this.fps)} fps · sim ${this.simMs.toFixed(1)} ms · ${s.count.toLocaleString()} particles${this.paused ? ' · PAUSED' : ''}${this.mode === '3d' && this.drop ? ' · pour mode' : ''}`;
    let i = -1;
    if (this.inside) {
      if (this.mode === '2d') i = s.at(this.cell[0], this.cell[1], 0);
      else {
        const p = this.pick3();
        if (p) i = s.at(p.x - p.nx, p.y - p.ny, p.z - p.nz);
      }
    }
    if (i < 0) {
      this.hudBL.textContent = '';
      return;
    }
    const [x, y, z] = s.xyz(i);
    const c = s.air.cell(x, y, z);
    const t = s.type[i]!;
    const ct = s.ctype[i]!;
    let name = t ? NAME[t]! : 'Empty';
    if (t === E.LAVA && ct) name = `Molten ${NAME[ct]!.toLowerCase()}`;
    if (t === E.CLONE && ct) name = `Clone (${NAME[ct]})`;
    const temp = t ? s.temp[i]! : s.air.t[c]!;
    const bits = [name, `${temp.toFixed(1)} °C`, `pressure ${s.air.p[c]!.toFixed(1)}`];
    if (s.burn[i]) bits.push('burning');
    if (s.spark[i]) bits.push('sparked');
    bits.push(this.mode === '3d' ? `${x}, ${s.ny - 1 - y}, ${z}` : `${x}, ${y}`);
    this.hudBL.textContent = bits.join(' · ');
  }
}

new App(document.getElementById('game')!);
