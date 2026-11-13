/** DOM HUD: crosshair, hotbar, subject monitor (vitals, body chart, injury log), menus. */
import { FEELING_TEXT } from './emotion';
import { PARTS } from './anatomy';
import type { Subject } from './subject';

export interface ToolView {
  key: string;
  name: string;
  icon: string;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};

/** Body chart layout (front view, subject's left on the viewer's right). */
const CHART: Record<string, string> = {
  head: '<ellipse cx="50" cy="13" rx="9" ry="11"/>',
  chest: '<rect x="35" y="26" width="30" height="24" rx="6"/>',
  abdomen: '<rect x="37" y="50" width="26" height="16" rx="4"/>',
  pelvis: '<rect x="36" y="66" width="28" height="12" rx="5"/>',
  uarmR: '<rect x="24" y="27" width="10" height="26" rx="5"/>',
  farmR: '<rect x="20" y="54" width="9" height="28" rx="4.5"/>',
  uarmL: '<rect x="66" y="27" width="10" height="26" rx="5"/>',
  farmL: '<rect x="71" y="54" width="9" height="28" rx="4.5"/>',
  thighR: '<rect x="37" y="79" width="12" height="32" rx="6"/>',
  shinR: '<rect x="38" y="112" width="10" height="30" rx="5"/>',
  footR: '<rect x="35" y="143" width="13" height="7" rx="3"/>',
  thighL: '<rect x="51" y="79" width="12" height="32" rx="6"/>',
  shinL: '<rect x="52" y="112" width="10" height="30" rx="5"/>',
  footL: '<rect x="52" y="143" width="13" height="7" rx="3"/>',
};

export class Hud {
  readonly root = el('div', 'bw-hud');
  private cross = el('div', 'bw-cross');
  private hitmark = el('div', 'bw-hitmark');
  private bar = el('div', 'bw-bar');
  private slots: HTMLElement[] = [];
  private toolName = el('div', 'bw-tool');
  private ammo = el('div', 'bw-ammo');
  private mon = el('div', 'bw-mon');
  private monHead = el('div', 'bw-mon-head');
  private vit = el('div', 'bw-vitals');
  private chart = el('div', 'bw-chart');
  private parts: SVGElement[] = [];
  private log = el('div', 'bw-log');
  private ecg = el('canvas', 'bw-ecg');
  private ecgBuf = new Float32Array(160);
  private ecgI = 0;
  private toastEl = el('div', 'bw-toast');
  private toastT = 0;
  private status = el('div', 'bw-status');
  readonly scope = el('div', 'bw-scope');
  private vign = el('div', 'bw-vign');
  private hpBar = el('div', 'bw-hp', '<i></i>');
  private wave = el('div', 'bw-wave');
  readonly help = el('div', 'bw-help');
  private hitT = 0;
  monitorOn = true;

  constructor(parent: HTMLElement, tools: ToolView[]) {
    parent.appendChild(this.root);
    this.root.append(this.scope, this.vign, this.cross, this.hitmark, this.bar, this.toolName, this.ammo, this.mon, this.toastEl, this.status, this.hpBar, this.wave, this.help);
    this.cross.innerHTML = '<i></i><i></i><i></i><i></i><b></b>';
    tools.forEach((t) => {
      const s = el('div', 'bw-slot', `<span class="k">${t.key}</span><span class="i">${t.icon}</span><span class="n">${t.name}</span>`);
      this.slots.push(s);
      this.bar.appendChild(s);
    });
    this.mon.append(this.monHead, this.ecg, this.vit, this.chart, this.log);
    this.ecg.width = 320;
    this.ecg.height = 54;
    this.chart.innerHTML = `<svg viewBox="0 0 100 152">${PARTS.map((p) => `<g data-p="${p.id}">${CHART[p.id] ?? ''}</g>`).join('')}</svg><div class="bw-legend"><span><i style="background:#2fbf71"></i>OK</span><span><i style="background:#e0b030"></i>Hurt</span><span><i style="background:#d33"></i>Severe</span><span><i style="background:#555;border:1px dashed #aaa"></i>Missing</span></div>`;
    this.parts = PARTS.map((p) => this.chart.querySelector(`g[data-p="${p.id}"]`) as SVGElement);
    this.help.innerHTML = `<b>WASD</b> move · <b>Shift</b> run · <b>Space</b> jump · <b>V</b> fly<br><b>1–0</b> / wheel: tools · <b>LMB</b> use · <b>RMB</b> aim / alt · <b>R</b> reload · <b>B</b> bullet type<br><b>T</b> slow-mo · <b>F</b> freeze time · <b>N</b> add person · <b>Shift+N</b> reset · <b>G</b> next subject · <b>X</b> clean up<br><b>Z</b> x-ray · <b>K</b> knock out · <b>Del</b> remove aimed subject · <b>Tab</b> monitor · <b>H</b> hide help · <b>Esc</b> menu`;
  }

  select(i: number): void {
    this.slots.forEach((s, k) => s.classList.toggle('on', k === i));
  }
  setTool(name: string, ammo: string): void {
    this.toolName.textContent = name;
    this.ammo.textContent = ammo;
  }
  hit(kill = false): void {
    this.hitT = 0.18;
    this.hitmark.classList.toggle('kill', kill);
  }
  toast(text: string, t = 2.2): void {
    this.toastEl.textContent = text;
    this.toastT = t;
  }
  setStatus(text: string): void {
    this.status.textContent = text;
  }
  setSurvival(on: boolean, hp = 100, wave = '', hurt = 0): void {
    this.hpBar.style.display = on ? 'block' : 'none';
    this.wave.style.display = on ? 'block' : 'none';
    if (!on) return;
    (this.hpBar.firstChild as HTMLElement).style.width = `${Math.max(0, hp)}%`;
    this.wave.innerHTML = wave;
    this.vign.style.opacity = String(Math.min(0.9, hurt + (hp < 40 ? (40 - hp) / 60 : 0)));
  }

  update(dt: number, s: Subject | null, spread: number): void {
    this.hitT -= dt;
    this.hitmark.style.opacity = this.hitT > 0 ? '1' : '0';
    this.toastT -= dt;
    this.toastEl.style.opacity = this.toastT > 0 ? String(Math.min(1, this.toastT * 2)) : '0';
    this.cross.style.setProperty('--gap', `${6 + spread * 26}px`);
    this.mon.style.display = this.monitorOn && s ? '' : 'none';
    if (!s || !this.monitorOn) return;
    const p = s.phys;
    const bl = p.blood / p.bloodFull;
    const lostMl = Math.max(0, (p.bloodFull - p.blood) * 1000);
    const cls = (bad: boolean, worse: boolean): string => (worse ? 'bad' : bad ? 'warn' : '');
    const dead = !p.alive;
    this.monHead.innerHTML = `<div class="nm">${s.name}${s.zombie ? ' <em>infected</em>' : ''}</div><div class="st ${dead ? 'dead' : p.consciousness < 0.4 ? 'warn' : ''}">${dead ? 'DECEASED' : p.status}</div>`;
    const bleed = (p.extRate + p.intRate) * 1000;
    const row = (k: string, v: string, c = ''): string => `<div class="r ${c}"><span>${k}</span><b>${v}</b></div>`;
    this.vit.innerHTML =
      row('Heart rate', dead || p.arrest ? '— asystole' : `${Math.round(p.hr)} bpm`, cls(p.hr > 120 || p.hr < 50, p.arrest || p.hr > 150)) +
      row('Blood pressure', p.bpText, cls(p.map < 70, p.map < 50)) +
      row('SpO₂', `${Math.round(p.spo2 * 100)} %`, cls(p.spo2 < 0.92, p.spo2 < 0.8)) +
      row('Blood loss', `${Math.round(lostMl)} ml (${Math.round((1 - bl) * 100)} %)`, cls(bl < 0.85, bl < 0.65)) +
      row('Bleeding', bleed < 1 ? 'none' : `${Math.round(bleed)} ml/min${p.intRate > 0.01 ? ' (internal)' : ''}`, cls(bleed > 50, bleed > 400)) +
      row('Consciousness', dead ? '0 %' : `${Math.round(p.consciousness * 100)} %${p.concussion > 0.2 ? ' · concussed' : ''}`, cls(p.consciousness < 0.7, p.consciousness < 0.35)) +
      row('Pain', `${Math.round(Math.min(1, p.pain) * 100)} %`, cls(p.pain > 0.4, p.pain > 0.8)) +
      (!dead && !s.zombie ? row('Mood', `${FEELING_TEXT[s.emo.feeling()]}${s.mode === 'fight' ? ' · fighting back' : s.mode === 'hide' ? ' · hiding' : s.mode === 'surrender' ? ' · surrendering' : ''}`, cls(s.emo.fear > 0.4 || s.emo.distress > 0.5, s.emo.panic || s.emo.dazed || s.emo.despair)) : '') +
      (p.paralysis ? row('Spinal cord', p.paralysis === 3 ? 'cervical — quadriplegic' : p.paralysis === 2 ? 'thoracic — paraplegic' : 'lumbar — paraplegic', 'bad') : '') +
      (dead ? row('Cause of death', p.causeOfDeath, 'bad') : '');
    // Body chart.
    PARTS.forEach((_, i) => {
      const g = this.parts[i]!;
      let d = Math.min(1, p.partDmg[i]!);
      for (const st of p.st[i]!) if (st.broken) d = Math.max(d, 0.6);
      const sev = p.severed[i] || s.rag.severedFromRoot(i);
      const col = sev ? '#444' : d < 0.08 ? '#2fbf71' : d < 0.45 ? '#e0b030' : '#d33';
      g.setAttribute('fill', col);
      g.setAttribute('class', sev ? 'sev' : p.wounds.some((w) => w.part === i && w.bleed * (1 - w.clot) > 0.15) ? 'bleed' : '');
    });
    // Log.
    this.log.innerHTML = p.log
      .slice(0, 9)
      .map((l) => `<div class="s${l.sev}"><span>${fmtT(l.t)}</span>${l.text}</div>`)
      .join('');
    // ECG trace.
    this.drawEcg(dt, s);
  }

  private ecgPhase = 0;
  private drawEcg(dt: number, s: Subject): void {
    const p = s.phys;
    const n = this.ecgBuf.length;
    const steps = Math.max(1, Math.round(dt * 80));
    for (let k = 0; k < steps; k++) {
      let y = 0;
      if (p.alive && !p.arrest) {
        this.ecgPhase += (p.hr / 60) * (1 / 80);
        const f = this.ecgPhase % 1;
        y = f < 0.04 ? Math.sin((f / 0.04) * Math.PI) * 0.15 : f > 0.12 && f < 0.14 ? -0.2 : f >= 0.14 && f < 0.17 ? 1 : f >= 0.17 && f < 0.2 ? -0.35 : f > 0.35 && f < 0.48 ? Math.sin(((f - 0.35) / 0.13) * Math.PI) * 0.25 : 0;
      } else if (p.arrest && s.phys.time - (p.log.find((l) => l.text.startsWith('Cardiac'))?.t ?? 0) < 6 && p.alive) y = (Math.random() - 0.5) * 0.5; // VF
      this.ecgBuf[this.ecgI] = y + (Math.random() - 0.5) * 0.03;
      this.ecgI = (this.ecgI + 1) % n;
    }
    const c = this.ecg.getContext('2d')!;
    c.clearRect(0, 0, 320, 54);
    c.strokeStyle = p.alive && !p.arrest ? '#3df08a' : '#ff4d4d';
    c.lineWidth = 1.6;
    c.beginPath();
    for (let i = 0; i < n; i++) {
      const v = this.ecgBuf[(this.ecgI + i) % n]!;
      const x = (i / (n - 1)) * 320,
        y = 34 - v * 26;
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    }
    c.stroke();
  }
}

function fmtT(t: number): string {
  const m = Math.floor(t / 60),
    s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export { el };
