/**
 * Bloodwork — a ragdoll injury sandbox. One (or many) test subjects with a skeleton, organs,
 * vessels and nerves inside an active ragdoll; guns, a knife, grenades and a physics grabber;
 * a lab and a drop-tower impact site; and a zombie-wave survival mode.
 */
import './styles.css';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PARTS } from './anatomy';
import { OUTFITS, loadTemplate, type Template } from './assets';
import type { SkinWorld } from './skin';
import { XRay } from './xray';
import { AMMO, explode, fire, orifice, sever, stab, type Ammo, type ShotCtx } from './ballistics';
import { Gore } from './blood';
import { GoreAudio } from './audio';
import { Hud, el } from './hud';
import { Player } from './player';
import { DEBUG, RAG_HOOKS, GROUP, groups } from './ragdoll';
import { Subject } from './subject';
import { MAP_NAMES, World, type MapId, type Prop } from './world';
import { ViewModel } from '../fps/render/viewmodel';
import { load as loadFps } from '../fps/render/assets';
import { WEAPONS, NO_ATTACHMENTS, type WeaponDef } from '../fps/sim/weapons';
import { FpsAudio } from '../fps/audio';

const H = 1 / 120;

// ───────────────────────────── tools ─────────────────────────────

type ToolKind = 'grab' | 'gun' | 'knife' | 'grenade' | 'med' | 'spawn';
interface Tool {
  kind: ToolKind;
  name: string;
  icon: string;
  weapon?: string;
  ammo?: Ammo;
  pellets?: number;
  mag?: number;
  auto?: boolean;
  rpm?: number;
  spread?: number;
  /** Loads you can switch between with B (bullet type changes the wound). */
  loads?: { label: string; ammo: Ammo; pellets?: number }[];
}
const TOOLS: Tool[] = [
  { kind: 'grab', name: 'Grabber', icon: '✋' },
  { kind: 'gun', name: '9 mm Pistol', icon: '🔫', weapon: 'x9', ammo: AMMO.p9, mag: 15, rpm: 420, spread: 0.6, loads: [{ label: 'FMJ', ammo: AMMO.p9 }, { label: 'Hollow point', ammo: AMMO.p9hp }] },
  { kind: 'gun', name: '.50 Magnum', icon: '💥', weapon: 'deagle', ammo: AMMO.ae50, mag: 7, rpm: 180, spread: 0.8, loads: [{ label: 'Hollow point', ammo: AMMO.ae50 }, { label: 'FMJ', ammo: AMMO.ae50fmj }] },
  { kind: 'gun', name: 'Pump Shotgun', icon: '🧨', weapon: 'r725', ammo: AMMO.buck, pellets: 9, mag: 6, rpm: 75, spread: 2.6, loads: [{ label: '00 Buck', ammo: AMMO.buck, pellets: 9 }, { label: 'Slug', ammo: AMMO.slug }, { label: 'Birdshot', ammo: AMMO.bird, pellets: 40 }] },
  { kind: 'gun', name: '7.62 Rifle', icon: '⚔️', weapon: 'kr47', ammo: AMMO.r762, mag: 30, rpm: 600, auto: true, spread: 1.1, loads: [{ label: 'FMJ', ammo: AMMO.r762 }, { label: 'Soft point', ammo: AMMO.r762sp }] },
  { kind: 'gun', name: '.308 Marksman', icon: '🎯', weapon: 'ebr', ammo: AMMO.r308, mag: 10, rpm: 200, spread: 1.6, loads: [{ label: 'FMJ', ammo: AMMO.r308 }, { label: 'Soft point', ammo: AMMO.r308sp }, { label: 'Armour-piercing', ammo: AMMO.r308ap }] },
  { kind: 'knife', name: 'Knife', icon: '🔪' },
  { kind: 'grenade', name: 'Grenade', icon: '💣' },
  { kind: 'med', name: 'Med Kit', icon: '💉' },
  { kind: 'spawn', name: 'Spawner', icon: '🧍' },
];

// ───────────────────────────── setup ─────────────────────────────

const host = document.getElementById('game')!;
const loading = el('div', 'bw-loading', 'Preparing the lab…');
document.body.appendChild(loading);

const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.autoClear = false;
host.appendChild(renderer.domElement);
const camera = new THREE.PerspectiveCamera(75, 1, 0.03, 400);

const hud = new Hud(document.body, TOOLS.map((t, i) => ({ key: String((i + 1) % 10), name: t.name, icon: t.icon })));
hud.root.style.display = 'none';
const audio = new GoreAudio();
const fpsAudio = new FpsAudio();
let vm: ViewModel | null = null;

interface Grenade {
  body: RAPIER.RigidBody;
  mesh: THREE.Object3D;
  fuse: number;
}

interface Game {
  map: MapId;
  mode: 'sandbox' | 'survival';
  world: World;
  scene: THREE.Scene;
  gore: Gore;
  player: Player;
  subjects: Subject[];
  byHandle: Map<number, Subject>;
  grenades: Grenade[];
  focus: Subject | null;
  wave: number;
  toSpawn: number;
  spawnT: number;
  kills: number;
  over: boolean;
  deadAt: Map<Subject, number>;
}

let G: Game | null = null;
const settings = { map: 'lab' as MapId, mode: 'sandbox' as 'sandbox' | 'survival', gore: 1, outfit: 'casual', crowd: 1 };
const templates = new Map<string, Template>();
let tool = 0;
const mag = TOOLS.map((t) => t.mag ?? 0);
let reloadT = -1;
let reloadLen = 0;
let fireCd = 0;
let adsT = 0;
let rmb = false;
let lmb = false;
let lmbEdge = false;
let rmbEdge = false;
let timeScale = 1;
let frozen = false;
let swapT = 0;
let meleeT = -1;
let recoilPitch = 0;
let spreadK = 0;
let spawnOutfit = 1;
let spawnProp = 0;
let paused = true;
let shotTime = 0;
let xrayOn = false;
let xray: XRay | null = null;

// Grabber state.
interface Grab {
  body: RAPIER.RigidBody;
  local: THREE.Vector3;
  dist: number;
  subject: Subject | null;
  part: number;
  mass: number;
}
let grab: Grab | null = null;

async function getTemplate(id: string): Promise<Template> {
  let t = templates.get(id);
  if (!t) templates.set(id, (t = await loadTemplate(id)));
  return t;
}

function lights(scene: THREE.Scene, outdoor: boolean): void {
  scene.add(new THREE.HemisphereLight(outdoor ? '#cfe2ff' : '#e8ecf2', outdoor ? '#6b6457' : '#4c4a46', outdoor ? 1.1 : 0.9));
  const sun = new THREE.DirectionalLight(outdoor ? '#fff1dc' : '#ffffff', outdoor ? 2.4 : 1.4);
  sun.position.set(outdoor ? 30 : 6, outdoor ? 45 : 14, outdoor ? 20 : 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const s = outdoor ? 40 : 22;
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 140 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  if (!outdoor) {
    const fill = new THREE.PointLight('#ffffff', 25, 30, 1.6);
    fill.position.set(0, 6, 2);
    scene.add(fill);
    scene.background = new THREE.Color('#1a1c1f');
  } else {
    scene.background = new THREE.Color('#9cc0e6');
    scene.fog = new THREE.Fog('#b4cbe2', 70, 220);
  }
}

async function startGame(): Promise<void> {
  if (G) teardown();
  loading.style.display = 'flex';
  loading.textContent = 'Building the test site…';
  const world = new World(settings.map);
  const scene = new THREE.Scene();
  scene.add(world.group);
  lights(scene, world.outdoor);
  const gore = new Gore(scene);
  gore.onLand = (p, vol, speed) => {
    const { dist, pan } = panOf(p);
    audio.drip(dist, pan, Math.min(1, 0.18 + vol * 0.25 + speed * 0.04));
  };
  gore.world = world;
  gore.level = settings.gore;
  const player = new Player(world);
  player.onPad = (l) => hud.toast(l === 'Down' ? 'Ground level' : `Platform: ${l}`, 1.4);
  G = { map: settings.map, mode: settings.mode, world, scene, gore, player, subjects: [], byHandle: new Map(), grenades: [], focus: null, wave: 0, toSpawn: 0, spawnT: 0, kills: 0, over: false, deadAt: new Map() };
  if (settings.mode === 'sandbox') {
    world.world.step(); // (builds the broad phase so spawn-spot ray casts see the room)
    await spawnCrowd(settings.crowd);
  } else {
    await Promise.all([getTemplate('zombie-male'), getTemplate('zombie-female')]);
    player.hp = 100;
    nextWave();
  }
  loading.style.display = 'none';
  hud.root.style.display = '';
  selectTool(settings.mode === 'survival' ? 4 : 1);
}

function teardown(): void {
  if (!G) return;
  for (const s of G.subjects) s.dispose(G.scene);
  G.world.dispose();
  G.gore.clear();
  G = null;
  grab = null;
}

/** A free standing spot for the k-th person: the first on the subject mark, the rest spread around it. */
function crowdSpot(k: number): THREE.Vector3 | null {
  const g = G!;
  const w = g.world;
  if (k === 0 && !g.subjects.some((s) => s.rag.pos(0).distanceTo(w.subjectSpawn) < 1.4)) return w.subjectSpawn.clone();
  const base = g.map === 'lab' ? w.subjectSpawn : new THREE.Vector3(w.spawn.x, 0, w.spawn.z - 7);
  for (let tries = 0; tries < 60; tries++) {
    const a = Math.random() * Math.PI * 2,
      r = 1.8 + Math.random() * (3 + tries * 0.12);
    const p = new THREE.Vector3(base.x + Math.sin(a) * r, 0, base.z + Math.cos(a) * r);
    const hit = w.world.castRay(new RAPIER.Ray({ x: p.x, y: 3, z: p.z }, { x: 0, y: -1, z: 0 }), 6, true, undefined, groups(0xffff, GROUP.WORLD | GROUP.PROP));
    if (!hit) continue;
    p.y = 3 - hit.timeOfImpact;
    if (Math.abs(p.y - base.y) > 0.05) continue; // on a crate / off the floor
    // Room to stand: nothing at waist height within 0.45 m.
    let free = true;
    for (let j = 0; j < 16 && free; j++) {
      const d = { x: Math.cos((j * Math.PI) / 8), y: 0, z: Math.sin((j * Math.PI) / 8) };
      for (const h of [0.25, 0.9]) if (w.world.castRay(new RAPIER.Ray({ x: p.x, y: p.y + h, z: p.z }, d), 0.75, true, undefined, groups(0xffff, GROUP.WORLD | GROUP.PROP))) free = false;
    }
    if (!free || p.distanceTo(g.player.pos) < 2.5 || g.subjects.some((s) => Math.hypot(s.rag.pos(0).x - p.x, s.rag.pos(0).z - p.z) < 1.3)) continue;
    return p;
  }
  return null;
}

/** Add `n` people (outfits cycle, starting with the chosen one). */
async function spawnCrowd(n: number): Promise<void> {
  const g = G!;
  const humans = OUTFITS.filter((x) => !x.id.startsWith('zombie'));
  const start = Math.max(0, humans.findIndex((o) => o.id === settings.outfit));
  for (let k = 0; k < n; k++) {
    const p = crowdSpot(g.subjects.length);
    if (!p) break;
    const o = humans[(start + g.subjects.length) % humans.length]!;
    const yaw = Math.atan2(g.player.pos.x - p.x, g.player.pos.z - p.z) + (k ? (Math.random() - 0.5) * 1.2 : 0);
    const s = await spawnSubject(o.id, p, yaw);
    if (G !== g) return;
    if (!g.focus) g.focus = s;
  }
}

/** A loud noise (gunshot, blast): people nearby react; `ray` = the shot's path for near misses. */
function alarm(at: THREE.Vector3, loud: number, ray?: { o: THREE.Vector3; d: THREE.Vector3 }, hits: Subject[] = []): void {
  for (const s of G!.subjects) {
    let near = hits.includes(s);
    if (ray && !near) {
      const c = s.rag.pos(2);
      const t = c.clone().sub(ray.o).dot(ray.d);
      near = t > 0 && c.distanceTo(ray.o.clone().addScaledVector(ray.d, t)) < 1.6;
    } else if (!ray) near = s.rag.pos(2).distanceTo(at) < 10;
    s.hear(at, loud, near);
  }
}

async function spawnSubject(outfit: string, pos: THREE.Vector3, yaw: number): Promise<Subject> {
  const g = G!;
  const t = await getTemplate(outfit);
  const s = new Subject(g.world.world, g.scene, t, pos, yaw, outfit);
  for (const c of s.rag.colliders) g.byHandle.set(c.handle, s);
  g.world.world.forEachCollider((c) => {
    const b = c.parent();
    if (b && s.rag.bodies.includes(b)) g.byHandle.set(c.handle, s);
  });
  wireSubject(s);
  s.crowd = g.subjects;
  g.subjects.push(s);
  return s;
}

function panOf(p: THREE.Vector3): { dist: number; pan: number } {
  if (!G) return { dist: 0, pan: 0 };
  const e = G.player.eye;
  const d = p.clone().sub(e);
  const right = new THREE.Vector3(Math.cos(G.player.yaw), 0, -Math.sin(G.player.yaw));
  return { dist: d.length(), pan: d.normalize().dot(right) * 0.8 };
}

function wireSubject(s: Subject): void {
  const female = s.rag.plan.template.id === 'woman' || s.rag.plan.template.id === 'zombie-female';
  const pitch = female ? 1.45 : 0.9 + Math.random() * 0.25;
  // Their own voice: a little deeper or higher than the recording.
  audio.person(s, female, s.zombie ? 0.8 : 0.93 + Math.random() * 0.14);
  s.events.pain = (sub, level) => {
    const { dist, pan } = panOf(sub.headPos());
    if (sub.phys.paralysis === 3 || !sub.phys.breathing) return;
    if (sub.phys.dmgOf('trachea') > 0.3 || sub.phys.dmgOf('lungL') + sub.phys.dmgOf('lungR') > 0.8) audio.gurgle(dist, pan, sub);
    // Being hit knocks a grunt out of you; the scream comes when it's bad.
    else audio.voice(level > 0.55 ? 'scream' : level > 0.2 ? 'grunt' : 'gasp', level, dist, pan, pitch, sub);
  };
  s.events.breath = (sub, out, level) => {
    const { dist, pan } = panOf(sub.headPos());
    if (dist > 9 || audio.speaking(sub)) return;
    // Breathing out is the louder half; wet when there's blood in the chest.
    audio.voice('breath', level * (out ? 1 : 0.7), dist, pan, pitch, sub);
  };
  s.events.step = (sub, foot, speed) => {
    const ft = PARTS.findIndex((q) => q.id === (foot === 0 ? 'footL' : 'footR'));
    const fp = sub.rag.pos(ft);
    const { dist, pan } = panOf(fp);
    audio.step(dist, pan, Math.min(0.9, 0.22 + speed * 0.16), !!G && G.gore.poolAt(fp) > 0.15);
  };
  s.events.thud = (sub, part, dv) => {
    const { dist, pan } = panOf(sub.rag.pos(part));
    if (dv > 4) audio.thud(dv, dist, pan);
  };
  s.events.crack = (sub) => {
    const { dist, pan } = panOf(sub.rag.pos(0));
    audio.crack(dist, pan, 1.2);
  };
  s.events.wound = (sub, w) => {
    if (!G) return;
    G.gore.addWound(w);
    if (w.kind === 'cut') {
      const p = sub.rag.toWorld(w.part, w.local);
      G.gore.spray(p, new THREE.Vector3(0, 0.6, 0), 14, 1.6, 0.7, 1.1, 30);
      const { dist, pan } = panOf(p);
      audio.splat(dist, pan, 0.7);
    }
  };
  s.events.beat = (sub) => {
    // Arterial wounds spurt with each heartbeat.
    for (const w of sub.phys.wounds)
      if (w.arterial && w.bleed > 0.15 && w.clot < 0.9 && w.kind !== 'orifice' && G) {
        G.gore.jet(sub, w, sub.rag.slotBit);
        if ((w.rate ?? 0) > 0.25) {
          const { dist, pan } = panOf(sub.rag.toWorld(w.part, w.local));
          audio.squirt(dist, pan, Math.min(0.8, 0.25 + (w.rate ?? 0) * 0.25));
        }
      }
    // Blood in the airway: he coughs it up, and it runs from his mouth.
    const lung = sub.phys.dmgOf('lungL') + sub.phys.dmgOf('lungR'),
      tr = sub.phys.dmgOf('trachea');
    if (G && sub.alive && sub.phys.breathing && (lung > 0.2 || tr > 0.2) && Math.random() < 0.035 + lung * 0.05) {
      const head = PARTS.findIndex((q) => q.id === 'head');
      const lm = sub.body.shape.landmark('mouth');
      const p = sub.rag.toWorld(head, lm.local);
      const n = lm.normal.clone().applyQuaternion(sub.rag.rot(head));
      G.gore.spray(p, n.clone().add(new THREE.Vector3(0, 0.15, 0)).normalize(), 18 + lung * 14, 2.4, 0.25, 0.55, 3, sub.rag.slotBit);
      G.gore.mist(p, n, 0.35);
      if (!sub.phys.wounds.some((w) => w.hole === 'mouth')) orifice(shotCtx(), sub, 'mouth', 0.015 + lung * 0.01);
      const { dist, pan } = panOf(p);
      audio.gurgle(dist, pan, sub);
    }
  };
  s.events.hurt = (sub) => {
    if (G) for (const o of G.subjects) o.witness(sub, false);
  };
  s.events.vocal = (sub, kind, level) => {
    // (An agonal gasp is the one sound someone who has stopped breathing still makes.)
    if (sub.phys.paralysis === 3 || (!sub.phys.breathing && kind !== 'gasp')) return;
    const { dist, pan } = panOf(sub.headPos());
    // A holed chest or throat: what comes out is wet.
    const wet = sub.phys.dmgOf('trachea') > 0.3 || sub.phys.dmgOf('lungL') + sub.phys.dmgOf('lungR') > 0.9;
    if (wet && (kind === 'scream' || kind === 'groan' || kind === 'sob' || kind === 'shout')) audio.gurgle(dist, pan, sub);
    else audio.voice(kind, level, dist, pan, pitch, sub);
  };
  s.events.plead = (sub) => {
    const { dist, pan } = panOf(sub.headPos());
    audio.voice('sob', 0.3 + Math.random() * 0.2, dist, pan, pitch * 1.05, sub);
  };
  s.events.died = (sub) => {
    if (!G) return;
    for (const o of G.subjects) o.witness(sub, true);
    G.deadAt.set(sub, performance.now() / 1000);
    {
      // The last breath going out — unless there's no airway or no head left to make it.
      const { dist, pan } = panOf(sub.headPos());
      const head = PARTS.findIndex((q) => q.id === 'head');
      audio.hush(sub);
      if (!sub.zombie && !sub.rag.severed[head] && sub.phys.dmgOf('trachea') < 0.8 && sub.phys.paralysis < 3 && sub.phys.brainDmg < 0.7) setTimeout(() => audio.voice('death', 0.5, dist, pan, pitch, sub), 250);
    }
    if (sub.zombie) {
      G.kills++;
      hud.hit(true);
    }
    if (sub === G.focus) hud.toast(`${sub.name}: ${sub.phys.causeOfDeath}`, 3);
  };
  s.events.attack = (sub) => {
    if (!G || G.over) return;
    const d = sub.rag.pos(2).distanceTo(G.player.eye.setY(G.player.pos.y + 1.2));
    const { dist, pan } = panOf(sub.headPos());
    fpsAudio.zSwing(dist, pan, false);
    if (d < 1.45) {
      // A person throwing punches hurts less than a zombie mauling you (and never kills you in the sandbox).
      if (sub.zombie || G.mode === 'survival') G.player.hp -= sub.zombie ? 18 + Math.random() * 8 : 6 + Math.random() * 5;
      G.player.hurtT = sub.zombie ? 0.5 : 0.3;
      if (!sub.zombie) {
        audio.thud(5, dist, pan);
        G.player.yaw += (Math.random() - 0.5) * 0.08;
      }
    }
  };
}

// ───────────────────────────── waves ─────────────────────────────

function nextWave(): void {
  const g = G!;
  g.wave++;
  g.toSpawn = 4 + 2 * g.wave;
  g.spawnT = 2.5;
  hud.toast(`Wave ${g.wave}`, 2.5);
  fpsAudio.zRound(true, false);
}

function zombieSpawnPoint(): THREE.Vector3 {
  const g = G!;
  const pp = g.player.pos;
  for (let k = 0; k < 20; k++) {
    let p: THREE.Vector3;
    if (g.map === 'lab') {
      const side = (Math.random() * 4) | 0;
      p = side === 0 ? new THREE.Vector3(-16.5, 0, (Math.random() - 0.5) * 20) : side === 1 ? new THREE.Vector3(16.5, 0, (Math.random() - 0.5) * 20) : side === 2 ? new THREE.Vector3((Math.random() - 0.5) * 30, 0, 10.5) : new THREE.Vector3(Math.random() * 10, 0, -10.5);
    } else {
      const a = Math.random() * Math.PI * 2;
      p = new THREE.Vector3(pp.x + Math.cos(a) * 26, 0, pp.z + Math.sin(a) * 26);
    }
    if (p.distanceTo(pp) > 9) return p;
  }
  return new THREE.Vector3(0, 0, -10);
}

function survivalTick(dt: number): void {
  const g = G!;
  if (g.over) return;
  const alive = g.subjects.filter((s) => s.zombie && s.alive && s.state !== 'down').length;
  const live = g.subjects.filter((s) => s.alive).length;
  g.spawnT -= dt;
  if (g.toSpawn > 0 && g.spawnT <= 0 && live < 10) {
    g.toSpawn--;
    g.spawnT = Math.max(0.6, 2.2 - g.wave * 0.15);
    const p = zombieSpawnPoint();
    void spawnSubject(Math.random() < 0.5 ? 'zombie-male' : 'zombie-female', p, Math.atan2(g.player.pos.x - p.x, g.player.pos.z - p.z)).then((s) => (s.speed *= 1 + g.wave * 0.06));
  }
  if (g.toSpawn === 0 && g.subjects.every((s) => !s.alive || !s.zombie) && g.spawnT < 0) {
    g.spawnT = 4;
    hud.toast(`Wave ${g.wave} cleared`, 2);
    setTimeout(() => G === g && !g.over && nextWave(), 3500);
    g.toSpawn = -1;
  }
  // Zombies groan.
  for (const s of g.subjects)
    if (s.zombie && s.alive && Math.random() < dt * 0.25) {
      const { dist, pan } = panOf(s.headPos());
      if (dist < 30) audio.voice('snarl', 0.5, dist, pan, 0.8 + Math.random() * 0.2);
    }
  // Clear old bodies.
  const now = performance.now() / 1000;
  const dead = g.subjects.filter((s) => !s.alive);
  if (dead.length > 8) removeSubject(dead.sort((a, b) => (g.deadAt.get(a) ?? 0) - (g.deadAt.get(b) ?? 0))[0]!);
  for (const s of dead) if (now - (g.deadAt.get(s) ?? now) > 45) removeSubject(s);
  if (g.player.hp <= 0) {
    g.over = true;
    document.exitPointerLock();
    const o = el('div', 'bw-over', `YOU DIED<small>Wave ${g.wave} · ${g.kills} zombies put down</small>`);
    const b = el('button', 'bw-go', 'Try again');
    b.onclick = () => {
      o.remove();
      void startGame().then(() => lock());
    };
    o.appendChild(b);
    document.body.appendChild(o);
  }
  void alive;
}

const _down = new THREE.Vector3(0, -1, 0);
const skinWorld: SkinWorld = {
  rayDown: (from, max, n) => (G ? G.world.rayStatic(from, _down, max, n) : -1),
  drip: (p, v, vol, owner) => G?.gore.drip(p, v, vol, owner),
  poolAt: (p) => (G ? G.gore.poolAt(p) : 0),
  smear: (p, n, along, w, l, k) => G?.gore.smear(p, n, along, w, l, k),
};

function removeSubject(s: Subject): void {
  const g = G!;
  if (grab?.subject === s) grab = null;
  g.gore.removeWounds(s.phys.wounds);
  for (const c of s.rag.colliders) g.byHandle.delete(c.handle);
  for (const [h, o] of g.byHandle) if (o === s) g.byHandle.delete(h);
  s.dispose(g.scene);
  g.subjects.splice(g.subjects.indexOf(s), 1);
  g.deadAt.delete(s);
  if (g.focus === s) g.focus = g.subjects[g.subjects.length - 1] ?? null;
}

// ───────────────────────────── shooting ─────────────────────────────

function shotCtx(): ShotCtx {
  const g = G!;
  return {
    world: g.world,
    gore: g.gore,
    scene: g.scene,
    subjectOf: (h) => g.byHandle.get(h),
    dump: new Map(),
    onFlesh: (p, e, bone) => {
      const { dist, pan } = panOf(p);
      audio.flesh(e, bone, dist, pan);
      hud.hit(false);
    },
    onSurface: (p, prop) => {
      const { dist, pan } = panOf(p);
      audio.surface(prop, dist, pan);
    },
    onSever: (s) => {
      const { dist, pan } = panOf(s.rag.pos(0));
      audio.rip(dist, pan);
    },
  };
}

function aimRay(spreadDeg: number): { o: THREE.Vector3; d: THREE.Vector3 } {
  const p = G!.player;
  const o = p.eye;
  const d = p.forward();
  if (spreadDeg > 0) {
    const r = (Math.random() ** 0.7 * spreadDeg * Math.PI) / 180;
    const a = Math.random() * Math.PI * 2;
    const up = new THREE.Vector3(0, 1, 0);
    const rt = new THREE.Vector3().crossVectors(d, up).normalize();
    const u = new THREE.Vector3().crossVectors(rt, d);
    d.addScaledVector(rt, Math.cos(a) * Math.tan(r)).addScaledVector(u, Math.sin(a) * Math.tan(r)).normalize();
  }
  return { o, d };
}

/** Selected load per tool (B cycles). */
const loadSel: number[] = TOOLS.map(() => 0);

function shoot(t: Tool): void {
  const g = G!;
  const i = TOOLS.indexOf(t);
  if (mag[i]! <= 0) {
    fpsAudio.empty();
    startReload();
    return;
  }
  mag[i]!--;
  const def = WEAPONS.find((w) => w.id === t.weapon)!;
  fpsAudio.shot(def.id, def.cls, false, 0, 0);
  vm?.fire();
  const ctx = shotCtx();
  const ads = adsT > 0.8;
  const spread = (ads ? (t.pellets ? t.spread! * 0.8 : 0.05) : t.spread!) + spreadK * (t.auto ? 1.6 : 0.5);
  const hits: Subject[] = [];
  const ld = t.loads?.[loadSel[i] ?? 0];
  const pellets = ld ? (ld.pellets ?? 1) : (t.pellets ?? 1);
  const ammo = ld?.ammo ?? t.ammo!;
  for (let k = 0; k < pellets; k++) {
    const { o, d } = aimRay(pellets > 1 ? t.spread! * (ads ? 0.8 : 1) * (pellets > 20 ? 1.3 : 1) : t.pellets ? (ads ? 0.05 : t.spread! * 0.35) : spread);
    for (const h of fire(ctx, o, d, ammo)) if (!hits.includes(h.subject)) hits.push(h.subject);
  }
  if (hits[0] && g.mode === 'sandbox') g.focus = hits[0];
  const ar = aimRay(0);
  alarm(ar.o, def.cls === 'pistol' ? 0.8 : 1.1, ar, hits);
  recoilPitch += (def.recoilV * (ads ? 0.6 : 1) * Math.PI) / 180;
  g.player.yaw += ((Math.random() - 0.5) * def.recoilH * Math.PI) / 180;
  spreadK = Math.min(1, spreadK + 0.25);
  fireCd = 60 / t.rpm!;
  shotTime = performance.now();
  if (t.weapon === 'r725') setTimeout(() => fpsAudio.bolt(), 280);
}

function startReload(): void {
  const t = TOOLS[tool]!;
  if (t.kind !== 'gun' || reloadT >= 0 || mag[tool] === t.mag) return;
  const def = WEAPONS.find((w) => w.id === t.weapon)!;
  reloadLen = mag[tool] === 0 ? def.reloadEmpty : def.reload;
  reloadT = 0;
  fpsAudio.reload(def.cls, reloadLen);
}

function useKnife(alt: boolean): void {
  if (meleeT >= 0) return;
  meleeT = 0;
  const g = G!;
  const { o, d } = aimRay(0);
  const ctx = shotCtx();
  const h = stab(ctx, o, d, 1.8);
  fpsAudio.knife(!!h);
  if (h) {
    const hp = panOf(h.subject.rag.pos(h.part));
    audio.stab(hp.dist, hp.pan);
    if (g.mode === 'sandbox') g.focus = h.subject;
    if (alt) {
      // Slash: a second shallow cut beside the first, wider and bloodier.
      const d2 = d.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.08);
      stab(ctx, o, d2, 1.8);
    }
  }
}

function throwGrenade(): void {
  const g = G!;
  const p = g.player;
  const fw = p.forward();
  const o = p.eye.addScaledVector(fw, 0.5);
  const body = g.world.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(o.x, o.y, o.z).setLinvel(fw.x * 14, fw.y * 14 + 3, fw.z * 14).setAngvel({ x: 6, y: 2, z: 1 }).setCcdEnabled(true));
  g.world.world.createCollider(RAPIER.ColliderDesc.ball(0.05).setMass(0.4).setRestitution(0.35).setFriction(0.8).setCollisionGroups(groups(GROUP.PROP, 0xffff & ~GROUP.PLAYER)), body);
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), new THREE.MeshStandardMaterial({ color: '#3d4a2c', roughness: 0.6 }));
  mesh.castShadow = true;
  g.scene.add(mesh);
  g.grenades.push({ body, mesh, fuse: 3 });
  fpsAudio.grenadePin();
}

function tickGrenades(dt: number): void {
  const g = G!;
  for (let i = g.grenades.length - 1; i >= 0; i--) {
    const gr = g.grenades[i]!;
    gr.fuse -= dt;
    const t = gr.body.translation(),
      r = gr.body.rotation();
    gr.mesh.position.set(t.x, t.y, t.z);
    gr.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    if (gr.fuse > 0) continue;
    const at = new THREE.Vector3(t.x, t.y, t.z);
    g.world.world.removeRigidBody(gr.body);
    g.scene.remove(gr.mesh);
    g.grenades.splice(i, 1);
    explode(shotCtx(), at, g.subjects.slice());
    alarm(at, 2.5);
    const { dist, pan } = panOf(at);
    fpsAudio.explosion(dist, pan);
    flash(at);
    // Scorch.
    g.gore.splat(at.clone().setY(at.y - 0.04), new THREE.Vector3(0, 1, 0), 0.01);
    if (dist < 6 && g.mode === 'survival') {
      g.player.hp -= (6 - dist) * 14;
      g.player.hurtT = 0.6;
    }
  }
}

const flashes: { light: THREE.PointLight; t: number }[] = [];
function flash(at: THREE.Vector3): void {
  const l = new THREE.PointLight('#ffb050', 120, 25, 2);
  l.position.copy(at).setY(at.y + 0.5);
  G!.scene.add(l);
  flashes.push({ light: l, t: 0.25 });
  const smoke = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: '#555', transparent: true, opacity: 0.55, depthWrite: false }));
  smoke.position.copy(at);
  G!.scene.add(smoke);
  const t0 = performance.now();
  const anim = (): void => {
    const k = (performance.now() - t0) / 1600;
    if (k >= 1 || !G) {
      smoke.parent?.remove(smoke);
      return;
    }
    smoke.scale.setScalar(0.6 + k * 2.6);
    (smoke.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - k);
    smoke.position.y = at.y + k * 1.5;
    requestAnimationFrame(anim);
  };
  anim();
}

function useMed(alt: boolean): void {
  const g = G!;
  const s = aimedSubject(3) ?? g.focus;
  if (!s) return;
  audio.syringe();
  if (alt) {
    // Full restore (can't regrow severed limbs).
    g.gore.removeWounds(s.phys.wounds);
    s.heal();
    s.state = 'down';
    s.stateT = 0;
    g.deadAt.delete(s);
    hud.toast(`${s.name} restored`);
  } else {
    s.phys.stopBleeding();
    s.phys.painTarget *= 0.4;
    s.phys.note('Bleeding controlled, morphine given', 0);
    hud.toast(`${s.name}: bleeding stopped`);
  }
  g.focus = s;
}

const PROPS: Prop['kind'][] = ['crate', 'barrel', 'cone', 'chair', 'plank', 'mat'];
function useSpawner(alt: boolean): void {
  const g = G!;
  const { o, d } = aimRay(0);
  const hit = g.world.world.castRay(new RAPIER.Ray(o, d), 40, true, undefined, groups(0xffff, GROUP.WORLD | GROUP.PROP));
  const p = o.clone().addScaledVector(d, hit ? hit.timeOfImpact : 6);
  if (alt) {
    const k = PROPS[spawnProp++ % PROPS.length] as 'crate';
    const pr = g.world.prop(k, p.x - d.x * 0.6, p.y + 0.6, p.z - d.z * 0.6, Math.random() * 6);
    pr.mesh.traverse((n) => ((n as THREE.Mesh).isMesh ? (n.castShadow = true) : null));
    hud.toast(`Spawned ${k}`, 1);
    return;
  }
  const humans = OUTFITS.filter((x) => !x.id.startsWith('zombie') || g.mode === 'sandbox');
  const outfit = humans[spawnOutfit++ % humans.length]!;
  const pos = p.clone().addScaledVector(d, -0.5).setY(p.y + 0.02);
  if (hit) {
    const gy = g.world.world.castRay(new RAPIER.Ray({ x: pos.x, y: pos.y + 2, z: pos.z }, { x: 0, y: -1, z: 0 }), 6, true, undefined, groups(0xffff, GROUP.WORLD | GROUP.PROP));
    if (gy) pos.y = pos.y + 2 - gy.timeOfImpact;
  }
  void spawnSubject(outfit.id, pos, Math.atan2(g.player.pos.x - pos.x, g.player.pos.z - pos.z)).then((s) => {
    g.focus = s;
    hud.toast(`${s.name} spawned (${outfit.name})`, 1.5);
  });
}

function aimedSubject(max = 60): Subject | null {
  const g = G!;
  const { o, d } = aimRay(0);
  const hit = g.world.world.castRay(new RAPIER.Ray(o, d), max, true, undefined, groups(0xffff, 0xffff & ~GROUP.PLAYER));
  return hit ? (g.byHandle.get(hit.collider.handle) ?? null) : null;
}

// Grabber.
function grabStart(): void {
  const g = G!;
  const { o, d } = aimRay(0);
  const hit = g.world.world.castRay(new RAPIER.Ray(o, d), 12, true, undefined, groups(0xffff, 0xffff & ~(GROUP.PLAYER | GROUP.WORLD)));
  if (!hit) return;
  const body = hit.collider.parent();
  if (!body || !body.isDynamic()) return;
  const p = o.clone().addScaledVector(d, hit.timeOfImpact);
  const r = body.rotation(),
    t = body.translation();
  const local = p.clone().sub(new THREE.Vector3(t.x, t.y, t.z)).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w).invert());
  const s = g.byHandle.get(hit.collider.handle) ?? null;
  grab = { body, local, dist: hit.timeOfImpact, subject: s, part: s ? s.rag.partOfCollider(hit.collider.handle)! : -1, mass: body.mass() };
  if (s && g.mode === 'sandbox') g.focus = s;
}
function grabStep(): void {
  if (!grab || !G) return;
  const p = G.player;
  const target = p.eye.addScaledVector(p.forward(), grab.dist);
  const b = grab.body;
  const r = b.rotation(),
    t = b.translation();
  const wp = grab.local.clone().applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w)).add(new THREE.Vector3(t.x, t.y, t.z));
  // Dampen the point being held, including its rotational velocity. Using only the centre's
  // velocity feeds energy into a spinning hand/foot instead of settling the grip.
  const v = b.velocityAtPoint(wp);
  const want = target.sub(wp).multiplyScalar(14);
  const dv = new THREE.Vector3(want.x - v.x, want.y - v.y, want.z - v.z);
  // Lifting a whole person by one limb: allow up to ~1.6 × their weight.
  const M = grab.subject ? 75 : grab.mass;
  const J = dv.multiplyScalar(M * 0.12);
  const max = M * 9.81 * 1.6 * H + grab.mass * 30 * H;
  if (J.length() > max) J.setLength(max);
  b.applyImpulseAtPoint({ x: J.x, y: J.y, z: J.z }, wp, true);
  const w = b.angvel();
  b.setAngvel({ x: w.x * 0.97, y: w.y * 0.97, z: w.z * 0.97 }, true);
}
function grabLaunch(): void {
  if (!grab || !G) return;
  const d = G.player.forward();
  const M = grab.subject ? 25 : grab.mass;
  grab.body.applyImpulse({ x: d.x * M * 14, y: d.y * M * 14 + M * 2, z: d.z * M * 14 }, true);
  grab = null;
}

// ───────────────────────────── input ─────────────────────────────

const canvas = renderer.domElement;
function lock(): void {
  audio.unlock();
  audio.ambience(true);
  fpsAudio.unlock();
  void canvas.requestPointerLock();
}
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  paused = !locked;
  if (!locked && G && !G.over) showMenu(true);
});
document.addEventListener('mousemove', (e) => {
  if (!paused && G) G.player.look(e.movementX, e.movementY, 0.0022 / (adsT > 0.8 && TOOLS[tool]!.weapon === 'ebr' ? 3.5 : 1 + adsT * 0.4));
});
canvas.addEventListener('mousedown', (e) => {
  if (paused) return;
  if (e.button === 0) {
    lmb = true;
    lmbEdge = true;
  } else if (e.button === 2) {
    rmb = true;
    rmbEdge = true;
  }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) lmb = false;
  else if (e.button === 2) rmb = false;
});
window.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('wheel', (e) => {
  if (paused || !G) return;
  if (grab) {
    grab.dist = Math.max(1, Math.min(14, grab.dist - Math.sign(e.deltaY) * 0.4));
    return;
  }
  selectTool((tool + (e.deltaY > 0 ? 1 : -1) + TOOLS.length) % TOOLS.length);
});
window.addEventListener('keydown', (e) => {
  if (!G || paused) return;
  const p = G.player;
  p.keys.add(e.code);
  if (e.code === 'Tab') e.preventDefault();
  if (e.repeat) return;
  const dig = /^Digit(\d)$/.exec(e.code);
  if (dig) selectTool((Number(dig[1]) + 9) % 10);
  switch (e.code) {
    case 'KeyR':
      startReload();
      break;
    case 'KeyB': {
      const t = TOOLS[tool]!;
      if (t.loads) {
        loadSel[tool] = ((loadSel[tool] ?? 0) + 1) % t.loads.length;
        const ld = t.loads[loadSel[tool]!]!;
        hud.toast(`${ld.label} — ${ld.ammo.name}${ld.pellets ? ` ×${ld.pellets}` : ''}`, 1.4);
        reloadT = -1;
        mag[tool] = 0;
        startReload();
      }
      break;
    }
    case 'KeyZ':
      xrayOn = !xrayOn;
      hud.toast(xrayOn ? 'X-ray: bones, organs, vessels, nerves' : 'X-ray off', 1.2);
      break;
    case 'KeyV':
      p.noclip = !p.noclip;
      hud.toast(p.noclip ? 'Fly mode' : 'Walk mode', 1);
      break;
    case 'KeyT':
      timeScale = timeScale === 1 ? 0.2 : 1;
      hud.toast(timeScale < 1 ? 'Slow motion' : 'Normal speed', 1);
      break;
    case 'KeyF':
      frozen = !frozen;
      hud.toast(frozen ? 'Time frozen' : 'Time resumed', 1);
      break;
    case 'KeyN':
      if (G.mode === 'sandbox') {
        if (e.shiftKey) {
          // Start over with the chosen crowd.
          for (const s of G.subjects.slice()) removeSubject(s);
          G.gore.clear();
          G.focus = null;
          void spawnCrowd(settings.crowd);
        } else if (G.subjects.length >= 16) hud.toast('That’s enough people (16)', 1.5);
        else {
          const n = G.subjects.length;
          void spawnCrowd(1).then(() => {
            if (G && G.subjects.length > n) {
              G.focus = G.subjects[n]!;
              hud.toast(`${G.focus.name} joined (${G.subjects.length} people)`, 1.5);
            } else hud.toast('No room to spawn', 1.5);
          });
        }
      }
      break;
    case 'KeyX':
      G.gore.clear();
      for (const s of G.subjects) for (const w of s.phys.wounds) G.gore.addWound(w);
      hud.toast('Cleaned up', 1);
      break;
    case 'KeyK': {
      const s = aimedSubject() ?? G.focus;
      if (s && s.alive) {
        s.phys.consciousness = 0;
        s.phys.concussion = 1;
        s.phys.note('Knocked out', 1);
      }
      break;
    }
    case 'Delete':
    case 'Backspace': {
      const s = aimedSubject();
      if (s) removeSubject(s);
      break;
    }
    case 'Tab':
      hud.monitorOn = !hud.monitorOn;
      break;
    case 'KeyH':
      hud.help.style.display = hud.help.style.display === 'none' ? '' : 'none';
      break;
    case 'KeyG': {
      // Cycle focus between subjects.
      const i = G.focus ? G.subjects.indexOf(G.focus) : -1;
      G.focus = G.subjects[(i + 1) % Math.max(1, G.subjects.length)] ?? null;
      break;
    }
  }
});
window.addEventListener('keyup', (e) => G?.player.keys.delete(e.code));
window.addEventListener('blur', () => G?.player.keys.clear());

function selectTool(i: number): void {
  if (i === tool && vm) return;
  tool = i;
  reloadT = -1;
  swapT = 0.25;
  grab = null;
  hud.select(i);
  const t = TOOLS[i]!;
  if (t.kind === 'gun' && vm) vm.setWeapon(WEAPONS.find((w) => w.id === t.weapon)!, NO_ATTACHMENTS, 'none');
}

// ───────────────────────────── menu ─────────────────────────────

const menu = el('div', 'bw-menu');
document.body.appendChild(menu);
const back = el('a', 'bw-back', '← Arcade');
back.setAttribute('href', '/');
document.body.appendChild(back);

function showMenu(on: boolean): void {
  menu.classList.toggle('hidden', !on);
  back.style.display = on ? '' : 'none';
  if (on) renderMenu();
}

function renderMenu(): void {
  const opt = (group: string, val: string, label: string, sub = ''): string => `<button class="bw-opt ${String((settings as Record<string, unknown>)[group]) === val ? 'on' : ''}" data-g="${group}" data-v="${val}">${label}${sub ? `<small>${sub}</small>` : ''}</button>`;
  const humans = OUTFITS.filter((o) => !o.id.startsWith('zombie'));
  menu.innerHTML = `<div class="bw-card">
    <h1 class="bw-title">BLOOD<span>WORK</span></h1>
    <div class="bw-sub">Ragdoll injury sandbox: bones, organs, arteries and nerves under a physical body.</div>
    <div class="bw-row"><h4>Mode</h4><div class="bw-opts">${opt('mode', 'sandbox', 'Sandbox', 'Test subjects, every tool')}${opt('mode', 'survival', 'Zombie survival', 'Endless waves')}</div></div>
    <div class="bw-row"><h4>Map</h4><div class="bw-opts">${(Object.keys(MAP_NAMES) as MapId[]).map((m) => opt('map', m, MAP_NAMES[m], m === 'lab' ? 'Indoor test lab' : 'Drop tower 2–16 m, ramp')).join('')}</div></div>
    <div class="bw-row"><h4>People</h4><div class="bw-opts">${[1, 3, 5, 8].map((n) => opt('crowd', String(n), String(n), n === 1 ? 'One subject' : 'A crowd')).join('')}</div></div>
    <div class="bw-row"><h4>Subject</h4><div class="bw-opts">${humans.map((o) => opt('outfit', o.id, o.name)).join('')}</div></div>
    <div class="bw-row"><h4>Gore</h4><div class="bw-opts">${opt('gore', '0', 'Off')}${opt('gore', '1', 'Normal')}${opt('gore', '2', 'Extreme')}</div></div>
    <button class="bw-go" id="bw-start">${G ? 'Restart' : 'Start'}</button>${G && !G.over ? '<button class="bw-go sec" id="bw-resume">Resume</button>' : ''}
    <div class="bw-note">Graphic violence and gore.<br>Inspired by ragdoll injury sandboxes such as Project C.A.R.L.; all names, art and code here are original.</div>
  </div>`;
  menu.querySelectorAll<HTMLButtonElement>('.bw-opt').forEach((b) => {
    b.onclick = () => {
      const g = b.dataset.g!,
        v = b.dataset.v!;
      (settings as Record<string, unknown>)[g] = g === 'gore' || g === 'crowd' ? Number(v) : v;
      if (g === 'gore' && G) G.gore.level = settings.gore;
      renderMenu();
    };
  });
  menu.querySelector<HTMLButtonElement>('#bw-start')!.onclick = () => {
    showMenu(false);
    lock();
    void startGame();
  };
  const r = menu.querySelector<HTMLButtonElement>('#bw-resume');
  if (r)
    r.onclick = () => {
      showMenu(false);
      lock();
    };
}

// ───────────────────────────── loop ─────────────────────────────

let acc = 0;
let last = performance.now();
const _fw = new THREE.Vector3();

function frame(now: number): void {
  requestAnimationFrame(frame);
  const rdt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const w = window.innerWidth,
    h = window.innerHeight;
  if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) {
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    vm?.resize(w / h);
  }
  const g = G;
  if (!g) return;
  const p = g.player;
  const t = TOOLS[tool]!;
  const live = !paused && !g.over;
  // Player.
  if (live) p.update(rdt, adsT > 0.5 ? 0.6 : 1);
  // Aim down sights.
  const wantAds = live && rmb && t.kind === 'gun' && reloadT < 0;
  const def: WeaponDef | undefined = t.weapon ? WEAPONS.find((x) => x.id === t.weapon) : undefined;
  adsT = Math.max(0, Math.min(1, adsT + (wantAds ? 1 : -1) * (rdt / (def?.ads ?? 0.2))));
  // Tools.
  fireCd -= rdt;
  swapT = Math.max(0, swapT - rdt);
  spreadK = Math.max(0, spreadK - rdt * 2.2);
  if (meleeT >= 0) {
    meleeT += rdt / 0.45;
    if (meleeT >= 1) meleeT = -1;
  }
  if (reloadT >= 0) {
    reloadT += rdt;
    if (reloadT >= reloadLen) {
      reloadT = -1;
      mag[tool] = t.mag!;
    }
  }
  if (live && swapT <= 0) {
    if (t.kind === 'gun' && reloadT < 0 && fireCd <= 0 && (t.auto ? lmb : lmbEdge)) shoot(t);
    else if (t.kind === 'knife' && (lmbEdge || rmbEdge)) useKnife(rmbEdge);
    else if (t.kind === 'grenade' && lmbEdge) throwGrenade();
    else if (t.kind === 'med' && (lmbEdge || rmbEdge)) useMed(rmbEdge);
    else if (t.kind === 'spawn' && (lmbEdge || rmbEdge)) useSpawner(rmbEdge);
    else if (t.kind === 'grab') {
      if (lmbEdge) grabStart();
      if (!lmb && grab) grab = null;
      if (rmbEdge && grab) grabLaunch();
    }
  }
  lmbEdge = rmbEdge = false;
  // Recoil recovery.
  const rec = recoilPitch * Math.min(1, rdt * 14);
  p.pitch = Math.min(1.55, p.pitch + rec);
  recoilPitch -= rec;
  // Aim reaction: people put their hands up when a gun points at them.
  // (Anyone the muzzle points at or close to — not just the one under the crosshair.)
  const aimed = live && t.kind === 'gun' ? aimedSubject(40) : null;
  const aimEye = p.eye,
    fw = p.forward();
  for (const s of g.subjects) {
    s.look.copy(p.pos);
    let on = s === aimed;
    if (!on && live && t.kind === 'gun') {
      const c = s.rag.pos(2).sub(aimEye);
      const d = c.length();
      if (d < 40 && c.angleTo(fw) < Math.max(0.07, 0.5 / d)) {
        const hit = g.world.world.castRay(new RAPIER.Ray(aimEye, c.divideScalar(d)), d, true, undefined, groups(0xffff, GROUP.WORLD | GROUP.PROP));
        on = !hit || hit.timeOfImpact > d - 0.4;
      }
    }
    s.aimedAt = Math.max(0, Math.min(1, s.aimedAt + (on ? rdt * 3 : -rdt * 1.2)));
    s.frozen = frozen;
    // A knife coming at them (held close and pointed their way; a swing is the real thing).
    let inc = 0;
    if (live && t.kind === 'knife') {
      const hp = s.headPos();
      const c = hp.clone().sub(aimEye);
      const d = c.length();
      if (d < 2.4 && c.angleTo(fw) < 0.6) inc = meleeT >= 0 ? 1 : 0.55;
    }
    s.incoming = Math.max(inc, s.incoming - rdt * 2.5);
    if (inc > 0) s.incomingFrom.copy(aimEye);
    // A live grenade close by.
    let gn: THREE.Vector3 | null = null,
      gd = 8;
    const sp = s.rag.pos(0);
    for (const gr of g.grenades) {
      const q = gr.body.translation();
      const d = Math.hypot(q.x - sp.x, q.z - sp.z);
      if (d < gd && Math.abs(q.y - sp.y) < 3) {
        gd = d;
        gn = new THREE.Vector3(q.x, q.y, q.z);
      }
    }
    s.grenade = gn;
  }
  // Physics.
  const gdt = frozen || paused ? 0 : rdt * timeScale;
  acc += gdt;
  let steps = 0;
  while (acc >= H && steps < 8) {
    for (const s of g.subjects) s.rag.control();
    grabStep();
    g.world.world.step(g.world.events, RAG_HOOKS);
    g.world.events.drainContactForceEvents((e) => {
      const a = g.byHandle.get(e.collider1()),
        b = g.byHandle.get(e.collider2());
      // Touching his own body isn't an impact.
      if (a && a === b) return;
      a?.rag.markContact(e.collider1());
      b?.rag.markContact(e.collider2());
    });
    for (const s of g.subjects) s.rag.afterStep();
    acc -= H;
    steps++;
  }
  if (steps === 8) acc = 0;
  if (gdt > 0) {
    for (const s of g.subjects) {
      s.update(gdt);
      s.impacts();
    }
    tickGrenades(gdt);
    if (g.mode === 'survival') survivalTick(gdt);
    else if (live && p.hp < 100) p.hp = Math.min(100, p.hp + rdt * 5);
  }
  for (const s of g.subjects) s.syncBody();
  g.world.syncProps();
  for (let i = flashes.length - 1; i >= 0; i--) {
    const f = flashes[i]!;
    f.t -= rdt;
    f.light.intensity = Math.max(0, f.t / 0.25) * 120;
    if (f.t <= 0) {
      f.light.parent?.remove(f.light);
      flashes.splice(i, 1);
    }
  }
  // Camera.
  const eye = p.eye;
  camera.position.copy(eye);
  camera.lookAt(_fw.copy(eye).add(p.forward()));
  const zoom = def && adsT > 0 ? 1 + (def.scoped ? 3.2 : def.zoom - 1) * adsT : 1;
  const fov = 75 / zoom;
  if (Math.abs(camera.fov - fov) > 0.01) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  camera.updateMatrixWorld();
  g.gore.phys = g.world.world;
  g.gore.near = g.subjects.map((s) => s.rag.pos(0));
  g.gore.bodyOf = (h) => {
    const s = g.byHandle.get(h);
    const part = s?.rag.partOfCollider(h);
    return s && part !== undefined ? { skin: s.skin, part } : null;
  };
  g.gore.update(gdt, camera, g.subjects);
  for (const s of g.subjects) {
    if (gdt > 0) s.skin.update(gdt, s, skinWorld);
    s.skin.flush(renderer);
  }
  // HUD.
  const focus = g.focus && g.subjects.includes(g.focus) ? g.focus : (g.subjects[0] ?? null);
  hud.update(rdt, g.mode === 'survival' ? (aimed ?? null) : focus, t.kind === 'gun' ? Math.min(1, spreadK + (adsT > 0.8 ? 0 : (t.spread ?? 1) / 4)) : 0);
  hud.setTool(t.loads ? `${t.name} · ${t.loads[loadSel[tool] ?? 0]!.label}` : t.name, t.kind === 'gun' ? (reloadT >= 0 ? 'Reloading…' : `${mag[tool]} / ∞`) : t.kind === 'grab' ? (grab ? 'Wheel: distance · RMB: launch' : 'Hold LMB to grab') : t.kind === 'med' ? 'LMB stop bleeding · RMB full heal' : t.kind === 'spawn' ? 'LMB person · RMB prop' : t.kind === 'knife' ? 'LMB stab · RMB slash' : 'LMB throw');
  hud.setStatus(`${frozen ? 'TIME FROZEN\n' : timeScale < 1 ? 'SLOW MOTION\n' : ''}${p.noclip ? 'FLY\n' : ''}${g.mode === 'survival' ? '' : `${g.subjects.length} subject${g.subjects.length === 1 ? '' : 's'}`}`);
  hud.setSurvival(g.mode === 'survival', p.hp, `Wave ${g.wave}<small>${g.kills} kills · ${g.subjects.filter((s) => s.zombie && s.alive).length} left${g.toSpawn > 0 ? ` (+${g.toSpawn})` : ''}</small>`, p.hurtT);
  if (xrayOn && (!xray || xray.group.parent !== g.scene)) xray = new XRay(g.scene);
  xray?.update(xrayOn ? (g.mode === 'survival' ? (aimed ?? focus) : focus) : null, xrayOn);
  // Render.
  g.gore.render(renderer, camera);
  renderer.clear();
  renderer.render(g.scene, camera);
  const showVm = t.kind === 'gun' || t.kind === 'knife' || t.kind === 'grenade';
  if (vm && showVm) {
    const vs = {
      adsT,
      speed: p.speed,
      sprint: p.keys.has('ShiftLeft') && p.speed > 4.5 && adsT < 0.1,
      grounded: p.grounded,
      crouch: false,
      slide: false,
      reload: reloadT >= 0 ? reloadT / reloadLen : -1,
      swap: t.kind === 'gun' ? swapT / 0.25 : 1,
      melee: t.kind === 'knife' ? (meleeT >= 0 ? meleeT : 0.0001) : -1,
      cooking: t.kind === 'grenade',
      lookDX: p.lookDX,
      lookDY: p.lookDY,
    };
    if (t.kind !== 'gun') vs.swap = 1;
    vm.update(rdt, vs);
    hud.scope.style.display = vm.scoped ? 'block' : 'none';
    renderer.clearDepth();
    renderer.render(vm.scene, vm.camera);
  } else hud.scope.style.display = 'none';
  p.lookDX = p.lookDY = 0;
  void shotTime;
}

// ───────────────────────────── boot ─────────────────────────────

async function boot(): Promise<void> {
  await RAPIER.init();
  loading.textContent = 'Loading test subjects…';
  const gunModels = TOOLS.filter((t) => t.weapon).map((t) => WEAPONS.find((w) => w.id === t.weapon)!.model);
  await Promise.all([getTemplate('casual'), ...['item-grenade', 'item-knife-1', 'acc-scope-3', 'acc-silencer-1', 'acc-grip', 'acc-flashlight', ...gunModels].map((n) => loadFps(n).catch(() => undefined))]);
  vm = new ViewModel(0);
  vm.resize(window.innerWidth / window.innerHeight);
  loading.style.display = 'none';
  showMenu(true);
  requestAnimationFrame(frame);
  (window as unknown as { __bw: unknown }).__bw = {
    get G() {
      return G;
    },
    THREE,
    audio,
    settings,
    startGame,
    spawnSubject,
    spawnCrowd,
    alarm,
    selectTool,
    shoot: (i: number) => shoot(TOOLS[i]!),
    throwGrenade,
    useKnife,
    fire,
    AMMO,
    sever,
    PARTS,
    explode,
    shotCtx,
    setPaused: (v: boolean) => (paused = v),
    camera,
    renderer,
    RAPIER,
    DEBUG,
  };
}
void boot();
