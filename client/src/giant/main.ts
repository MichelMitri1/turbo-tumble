/**
 * Hillbreaker: you're a giant in a valley full of tiny villagers. Smash the ridge to break rocks
 * loose, rip trees out, pick people up, and throw it all. The villagers are Bloodwork subjects
 * (active ragdolls with bones, organs and blood), so everything breaks properly.
 *
 * Plays in VR through WebXR (two tracked hands: trigger/grip to grab, swing and let go to throw, slam
 * the ground for rocks, squeeze hard to crush) or on a screen (mouse aims the hand).
 */
import '../bloodwork/styles.css';
import './styles.css';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { PARTS } from '../bloodwork/anatomy';
import { OUTFITS, loadTemplate, type Template } from '../bloodwork/assets';
import { sever, type ShotCtx } from '../bloodwork/ballistics';
import { Gore } from '../bloodwork/blood';
import { GoreAudio } from '../bloodwork/audio';
import { GROUP, RAG_HOOKS, groups } from '../bloodwork/ragdoll';
import type { SkinWorld } from '../bloodwork/skin';
import { Subject } from '../bloodwork/subject';
import { World } from '../bloodwork/world';
import { GiantHand } from './hands';
import { S, buildValley, heightAt, isRock, normalAt, type Tree, type Valley } from './terrain';
import { Sfx } from './sfx';

const H = 1 / 120;
/** Throws: hand speed (world m/s, already ×S) → launch speed. */
const THROW_K = 0.55;
const MAX_THROW = 70;
/** A hand moving down faster than this (world m/s) into the ground smashes it. */
const SLAM_V = 8;
const MAX_THINGS = 46;

// ───────────────────────────── setup ─────────────────────────────

const host = document.getElementById('game')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.autoClear = false;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFramebufferScaleFactor(0.9);
host.appendChild(renderer.domElement);

/** The giant: the rig's scale makes 1 m of the player S m of the world (eyes ~16 m up). */
const rig = new THREE.Group();
rig.scale.setScalar(S);
const camera = new THREE.PerspectiveCamera(72, 1, 0.02, 300);
camera.position.set(0, 1.62, 0);
rig.add(camera);

const audio = new GoreAudio();
audio.reverb = 0.12;
const sfx = new Sfx();

interface Thing {
  body: RAPIER.RigidBody;
  mesh: THREE.Object3D;
  kind: 'rock' | 'clod' | 'tree' | 'prop';
  r: number;
  mass: number;
  /** Velocity before the last physics step (impacts). */
  v: THREE.Vector3;
  born: number;
  tree?: Tree;
}

interface Game {
  world: World;
  scene: THREE.Scene;
  gore: Gore;
  valley: Valley;
  subjects: Subject[];
  byHandle: Map<number, Subject>;
  things: Thing[];
  thingByCol: Map<number, Thing>;
  hands: [GiantHand, GiantHand];
  handByCol: Map<number, GiantHand>;
  legs: RAPIER.RigidBody;
  deadAt: Map<Subject, number>;
  crushed: number;
  spawnT: number;
  time: number;
  dust: Puff[];
  chips: Chip[];
  shake: number;
}
let G: Game | null = null;
const settings = { villagers: 10 };
const templates = new Map<string, Template>();
const HUMANS = OUTFITS.filter((o) => !o.id.startsWith('zombie'));

async function getTemplate(id: string): Promise<Template> {
  let t = templates.get(id);
  if (!t) templates.set(id, (t = await loadTemplate(id)));
  return t;
}

// ───────────────────────────── UI ─────────────────────────────

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};
const loading = el('div', 'hb-loading', 'Waking the giant…');
document.body.appendChild(loading);
const hud = el('div', 'hb-hud');
hud.innerHTML = `<div class="hb-cross"></div><div class="hb-score"></div><div class="hb-keys">
  <b>Mouse</b> aim hand · <b>LMB</b> hold to grab (flick + release throws) · <b>RMB</b> throw at crosshair / swat ·
  <b>Space</b> smash ground · <b>E</b> squeeze · <b>Q</b> other hand · <b>WASD</b> walk · <b>Esc</b> menu</div><div class="hb-toast"></div>`;
hud.style.display = 'none';
document.body.appendChild(hud);
const scoreEl = hud.querySelector('.hb-score') as HTMLElement;
const toastEl = hud.querySelector('.hb-toast') as HTMLElement;
let toastT = 0;
function toast(t: string, s = 2): void {
  toastEl.textContent = t;
  toastEl.style.opacity = '1';
  toastT = s;
}

const menu = el('div', 'hb-menu');
document.body.appendChild(menu);
let xrOk = false;
function renderMenu(): void {
  menu.innerHTML = `<a class="hb-back" href="/">← Arcade</a>
  <div class="hb-card">
    <h1>HILLBREAKER</h1>
    <p class="hb-tag">You are the giant. Smash the hill for rocks, rip up trees, pick up the villagers, and throw everything.</p>
    <label class="hb-row">Villagers <input type="range" min="2" max="20" value="${settings.villagers}" id="hb-n"><b>${settings.villagers}</b></label>
    <div class="hb-btns">
      <button id="hb-vr" ${xrOk ? '' : 'disabled'}>${xrOk ? 'Enter VR' : 'VR not available'}</button>
      <button id="hb-flat">${G ? 'Resume on screen' : 'Play on screen'}</button>
      ${G ? '<button id="hb-new" class="ghost">New valley</button>' : ''}
    </div>
    <details class="hb-help"><summary>VR controls · PSVR</summary>
      <p><b>Trigger or grip</b> grabs (hold it). Swing and let go to throw. <b>Punch the ground</b> to break a rock loose. <b>Squeeze fully</b> to crush what you hold.
      <b>Thumbstick</b> or any other button on the left controller walks; the right one turns.</p>
      <p>The PS4's browser has no WebXR, so a PSVR has to run through a computer: on Windows, iVRy (headset) + PSMoveService (Move controllers, PS Camera) into SteamVR, then open this page in Chrome or Edge and press Enter VR.
      Any WebXR headset (Quest browser, PC VR) works as is.</p>
    </details>
  </div>`;
  const n = menu.querySelector('#hb-n') as HTMLInputElement;
  n.oninput = () => {
    settings.villagers = Number(n.value);
    (n.nextElementSibling as HTMLElement).textContent = n.value;
  };
  (menu.querySelector('#hb-flat') as HTMLButtonElement).onclick = async () => {
    audio.unlock();
    sfx.unlock();
    if (!G) await startGame();
    showMenu(false);
    lock();
  };
  const nw = menu.querySelector('#hb-new') as HTMLButtonElement | null;
  if (nw)
    nw.onclick = async () => {
      await startGame();
      showMenu(false);
      lock();
    };
  (menu.querySelector('#hb-vr') as HTMLButtonElement).onclick = async () => {
    audio.unlock();
    sfx.unlock();
    if (!G) await startGame();
    await enterVR();
  };
}
function showMenu(on: boolean): void {
  menu.style.display = on ? 'flex' : 'none';
  hud.style.display = on || !G ? 'none' : '';
  if (on) renderMenu();
}

// ───────────────────────────── game ─────────────────────────────

function lights(scene: THREE.Scene): void {
  scene.add(new THREE.HemisphereLight('#cfe2ff', '#5d6a3a', 1.15));
  const sun = new THREE.DirectionalLight('#fff1dc', 2.6);
  sun.position.set(40, 70, 25);
  sun.target.position.set(0, 0, -28);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 220 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  scene.background = new THREE.Color('#9cc6ee');
  scene.fog = new THREE.Fog('#b9d3ea', 120, 330);
}

async function startGame(): Promise<void> {
  if (G) teardown();
  loading.style.display = 'flex';
  loading.textContent = 'Shaping the valley…';
  let valley!: Valley;
  const world = new World('impact', (w) => (valley = buildValley(w)));
  const scene = new THREE.Scene();
  scene.add(world.group);
  lights(scene);
  scene.add(rig);
  const gore = new Gore(scene);
  gore.world = world;
  gore.level = 1;
  const hands: [GiantHand, GiantHand] = [new GiantHand(-1, world.world), new GiantHand(1, world.world)];
  for (const h of hands) scene.add(h.root);
  // The giant's shins: villagers bump into them (and get kicked aside when he walks).
  const legs = world.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
  const lg = groups(GROUP.PLAYER, 0xffff & ~(GROUP.WORLD | GROUP.PLAYER));
  for (const sx of [-1, 1]) world.world.createCollider(RAPIER.ColliderDesc.capsule(0.3 * S, 0.075 * S).setTranslation(sx * 0.12 * S, 0.38 * S, 0).setCollisionGroups(lg), legs);
  const g: Game = {
    world,
    scene,
    gore,
    valley,
    subjects: [],
    byHandle: new Map(),
    things: [],
    thingByCol: new Map(),
    hands,
    handByCol: new Map(),
    legs,
    deadAt: new Map(),
    crushed: 0,
    spawnT: 6,
    time: 0,
    dust: [],
    chips: [],
    shake: 0,
  };
  for (const h of hands) for (const c of h.colliders) g.handByCol.set(c.handle, h);
  G = g;
  for (const t of valley.trees) {
    const th: Thing = { body: t.body, mesh: t.mesh, kind: 'tree', r: 1.5, mass: 950, v: new THREE.Vector3(), born: 0, tree: t };
    g.things.push(th);
    for (let i = 0; i < t.body.numColliders(); i++) g.thingByCol.set(t.body.collider(i).handle, th);
  }
  // Loose boulders on the ridge to start with.
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * 3.6 - 1.8 + Math.PI,
      r = 6.5 + Math.random() * 2;
    const x = Math.sin(a + Math.PI) * r,
      z = Math.cos(a + Math.PI) * r;
    spawnThing(isRock(x, z) ? 'rock' : 'clod', new THREE.Vector3(x, heightAt(x, z) + 1.6, z), new THREE.Vector3(), 1 + Math.random() * 0.4);
  }
  rig.position.set(0, 0, 0);
  rig.rotation.set(0, 0, 0);
  yaw = 0;
  pitch = -0.45;
  world.world.step();
  loading.textContent = 'Villagers moving in…';
  await Promise.all(HUMANS.slice(0, 4).map((o) => getTemplate(o.id)));
  for (let k = 0; k < settings.villagers; k++) await spawnVillager(k);
  loading.style.display = 'none';
}

function teardown(): void {
  if (!G) return;
  for (const s of G.subjects) s.dispose(G.scene);
  G.world.dispose();
  G.gore.clear();
  G.scene.remove(rig);
  G = null;
}

async function spawnVillager(k: number, edge = false): Promise<void> {
  const g = G!;
  const homes = g.valley.homes;
  let p: THREE.Vector3;
  if (edge) {
    // Walking in from the far side of the valley.
    const x = (Math.random() - 0.5) * 60;
    p = new THREE.Vector3(x, 0, -72 - Math.random() * 8);
  } else p = homes[k % homes.length]!.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, 0, (Math.random() - 0.5) * 4));
  if (heightAt(p.x, p.z) > 0) return;
  for (const s of g.subjects) if (Math.hypot(s.rag.pos(0).x - p.x, s.rag.pos(0).z - p.z) < 1.4) p.x += 1.6;
  const o = HUMANS[(Math.random() * HUMANS.length) | 0]!;
  const t = await getTemplate(o.id);
  if (G !== g) return;
  const s = new Subject(g.world.world, g.scene, t, p, Math.random() * Math.PI * 2, o.id);
  for (const c of s.rag.colliders) g.byHandle.set(c.handle, s);
  g.world.world.forEachCollider((c) => {
    const b = c.parent();
    if (b && s.rag.bodies.includes(b)) g.byHandle.set(c.handle, s);
  });
  wireSubject(s);
  s.crowd = g.subjects;
  const home = homes[(Math.random() * homes.length) | 0]!;
  s.home.copy(home);
  if (edge) s.goal = home.clone();
  g.subjects.push(s);
}

function removeSubject(s: Subject): void {
  const g = G!;
  for (const h of g.hands) if (h.held?.subject === s) h.held = null;
  g.gore.removeWounds(s.phys.wounds);
  for (const [h, o] of g.byHandle) if (o === s) g.byHandle.delete(h);
  s.dispose(g.scene);
  g.subjects.splice(g.subjects.indexOf(s), 1);
  g.deadAt.delete(s);
}

const _eye = new THREE.Vector3();
function panOf(p: THREE.Vector3): { dist: number; pan: number } {
  camera.getWorldPosition(_eye);
  const d = p.clone().sub(_eye);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
  // (A giant's ears are big: villagers carry further than the raw distance says.)
  return { dist: d.length() / 3.5, pan: d.normalize().dot(right) * 0.8 };
}

function wireSubject(s: Subject): void {
  const female = s.rag.plan.template.id === 'woman';
  const pitchV = female ? 1.45 : 0.9 + Math.random() * 0.25;
  audio.person(s, female, 0.93 + Math.random() * 0.14);
  s.events.pain = (sub, level) => {
    if (sub.phys.paralysis === 3 || !sub.phys.breathing) return;
    const { dist, pan } = panOf(sub.headPos());
    audio.voice(level > 0.55 ? 'scream' : level > 0.2 ? 'grunt' : 'gasp', level, dist, pan, pitchV, sub);
  };
  s.events.vocal = (sub, kind, level) => {
    if (sub.phys.paralysis === 3 || (!sub.phys.breathing && kind !== 'gasp')) return;
    const { dist, pan } = panOf(sub.headPos());
    audio.voice(kind, level, dist, pan, pitchV, sub);
  };
  s.events.plead = (sub) => {
    const { dist, pan } = panOf(sub.headPos());
    audio.voice('sob', 0.4, dist, pan, pitchV * 1.05, sub);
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
    if (w.kind === 'cut') G.gore.spray(sub.rag.toWorld(w.part, w.local), new THREE.Vector3(0, 0.6, 0), 14, 1.6, 0.7, 1.1, 30);
  };
  s.events.beat = (sub) => {
    for (const w of sub.phys.wounds) if (w.arterial && w.bleed > 0.15 && w.clot < 0.9 && w.kind !== 'orifice') G?.gore.jet(sub, w, sub.rag.slotBit);
  };
  s.events.hurt = (sub) => {
    if (G) for (const o of G.subjects) o.witness(sub, false);
  };
  s.events.died = (sub) => {
    if (!G) return;
    for (const o of G.subjects) o.witness(sub, true);
    G.deadAt.set(sub, G.time);
    G.crushed++;
  };
}

function shotCtx(): ShotCtx {
  const g = G!;
  return {
    world: g.world,
    gore: g.gore,
    scene: g.scene,
    subjectOf: (h) => g.byHandle.get(h),
    onSever: (s) => {
      const { dist, pan } = panOf(s.rag.pos(0));
      audio.rip(dist, pan);
    },
  };
}

const _down = new THREE.Vector3(0, -1, 0);
const skinWorld: SkinWorld = {
  rayDown: (from, max, n) => (G ? G.world.rayStatic(from, _down, max, n) : -1),
  drip: (p, v, vol, owner) => G?.gore.drip(p, v, vol, owner),
  poolAt: (p) => (G ? G.gore.poolAt(p) : 0),
  smear: (p, n, along, w, l, k) => G?.gore.smear(p, n, along, w, l, k),
};

// ───────────────────────────── things (rocks, clods, trees) ─────────────────────────────

const rockMats = [new THREE.MeshStandardMaterial({ color: '#8d877b', roughness: 0.92, flatShading: true }), new THREE.MeshStandardMaterial({ color: '#77736a', roughness: 0.92, flatShading: true })];
const clodMat = new THREE.MeshStandardMaterial({ color: '#6b5235', roughness: 1, flatShading: true });
const grassTop = new THREE.MeshStandardMaterial({ color: '#6d9a3e', roughness: 1, flatShading: true });

function spawnThing(kind: 'rock' | 'clod', at: THREE.Vector3, vel: THREE.Vector3, size = 1): Thing | null {
  const g = G!;
  if (g.things.filter((t) => t.kind !== 'tree').length >= MAX_THINGS) {
    // Recycle the oldest loose rock nobody's holding.
    const old = g.things.filter((t) => t.kind !== 'tree' && !g.hands.some((h) => h.held?.body === t.body)).sort((a, b) => a.born - b.born)[0];
    if (old) removeThing(old);
  }
  // Hand-sized for the giant (his palm is ~0.9 m across).
  const r = (kind === 'rock' ? 0.55 + Math.random() * 0.4 : 0.45 + Math.random() * 0.25) * size;
  const geo = new THREE.IcosahedronGeometry(1, kind === 'rock' ? 1 : 1);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const sx = r * (0.85 + Math.random() * 0.4),
    sy = r * (0.65 + Math.random() * 0.3),
    sz = r * (0.85 + Math.random() * 0.4);
  // Jitter shared vertices identically (the geometry isn't indexed: key by rounded position).
  const jit = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let k = jit.get(key);
    if (k === undefined) jit.set(key, (k = 0.78 + Math.random() * 0.34));
    pos.setXYZ(i, pos.getX(i) * sx * k, pos.getY(i) * sy * k, pos.getZ(i) * sz * k);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, kind === 'rock' ? rockMats[(Math.random() * 2) | 0]! : clodMat);
  mesh.castShadow = mesh.receiveShadow = true;
  if (kind === 'clod') {
    const top = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r * 0.9, r * 0.25, 7), grassTop);
    top.position.y = sy * 0.72;
    mesh.add(top);
  }
  const grp = new THREE.Group();
  grp.add(mesh);
  grp.userData.prop = true;
  g.scene.add(grp);
  const pts = new Float32Array(pos.array as Float32Array);
  // Lighter than real stone (~650 kg/m³): heavy enough to flatten people, light enough for the solver.
  const vol = (4 / 3) * Math.PI * sx * sy * sz * 0.8;
  const mass = vol * (kind === 'rock' ? 650 : 450);
  const body = g.world.world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(at.x, at.y, at.z)
      .setLinvel(vel.x, vel.y, vel.z)
      .setAngvel({ x: (Math.random() - 0.5) * 4, y: (Math.random() - 0.5) * 4, z: (Math.random() - 0.5) * 4 })
      .setCcdEnabled(true)
      .setAngularDamping(0.4),
  );
  const desc = (RAPIER.ColliderDesc.convexHull(pts) ?? RAPIER.ColliderDesc.ball(r)).setMass(mass).setFriction(0.9).setRestitution(0.1).setCollisionGroups(groups(GROUP.PROP, 0xffff)).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(mass * 4);
  const col = g.world.world.createCollider(desc, body);
  const th: Thing = { body, mesh: grp, kind, r, mass, v: vel.clone(), born: g.time };
  g.things.push(th);
  g.thingByCol.set(col.handle, th);
  return th;
}

function removeThing(t: Thing): void {
  const g = G!;
  for (let i = 0; i < t.body.numColliders(); i++) g.thingByCol.delete(t.body.collider(i).handle);
  g.world.world.removeRigidBody(t.body);
  g.scene.remove(t.mesh);
  t.mesh.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  g.things.splice(g.things.indexOf(t), 1);
}

// ───────────────────────────── effects ─────────────────────────────

interface Puff {
  mesh: THREE.Mesh;
  v: THREE.Vector3;
  t: number;
  life: number;
  grow: number;
}
interface Chip {
  mesh: THREE.Mesh;
  v: THREE.Vector3;
  w: THREE.Vector3;
  t: number;
}
const puffGeo = new THREE.IcosahedronGeometry(1, 1);
const chipGeo = new THREE.TetrahedronGeometry(1, 0);
function dust(at: THREE.Vector3, n: number, size: number, color: string): void {
  const g = G!;
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(puffGeo, new THREE.MeshStandardMaterial({ color, roughness: 1, transparent: true, opacity: 0.55, depthWrite: false }));
    const a = Math.random() * Math.PI * 2;
    const v = new THREE.Vector3(Math.cos(a) * (2 + Math.random() * 5), 1 + Math.random() * 4, Math.sin(a) * (2 + Math.random() * 5));
    m.position.copy(at).addScaledVector(v, 0.1);
    m.scale.setScalar(size * (0.5 + Math.random() * 0.5));
    g.scene.add(m);
    g.dust.push({ mesh: m, v, t: 0, life: 1.4 + Math.random() * 1.2, grow: size * 1.5 });
  }
}
function chips(at: THREE.Vector3, n: number, mat: THREE.Material, speed: number): void {
  const g = G!;
  for (let i = 0; i < n && g.chips.length < 160; i++) {
    const m = new THREE.Mesh(chipGeo, mat);
    m.scale.setScalar(0.12 + Math.random() * 0.3);
    m.position.copy(at);
    m.castShadow = true;
    const v = new THREE.Vector3((Math.random() - 0.5) * 2, 0.8 + Math.random(), (Math.random() - 0.5) * 2).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.6));
    g.scene.add(m);
    g.chips.push({ mesh: m, v, w: new THREE.Vector3(Math.random() * 9, Math.random() * 9, Math.random() * 9), t: 0 });
  }
}
function tickFx(dt: number): void {
  const g = G!;
  for (let i = g.dust.length - 1; i >= 0; i--) {
    const p = g.dust[i]!;
    p.t += dt;
    p.v.multiplyScalar(Math.exp(-dt * 2.2));
    p.mesh.position.addScaledVector(p.v, dt);
    p.mesh.scale.addScalar(p.grow * dt);
    (p.mesh.material as THREE.MeshStandardMaterial).opacity = 0.55 * Math.max(0, 1 - p.t / p.life);
    if (p.t > p.life) {
      g.scene.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
      g.dust.splice(i, 1);
    }
  }
  for (let i = g.chips.length - 1; i >= 0; i--) {
    const c = g.chips[i]!;
    c.t += dt;
    c.v.y -= 9.81 * dt;
    c.mesh.position.addScaledVector(c.v, dt);
    c.mesh.rotation.x += c.w.x * dt;
    c.mesh.rotation.y += c.w.y * dt;
    const gy = heightAt(c.mesh.position.x, c.mesh.position.z);
    if (c.mesh.position.y < gy) {
      c.mesh.position.y = gy;
      c.v.set(c.v.x * 0.3, Math.abs(c.v.y) * 0.25, c.v.z * 0.3);
      c.w.multiplyScalar(0.4);
    }
    if (c.t > 6) {
      g.scene.remove(c.mesh);
      g.chips.splice(i, 1);
    }
  }
}

// ───────────────────────────── crushing ─────────────────────────────

const crushCd = new Map<string, number>();
const ORGANS = ['heart', 'lungL', 'lungR', 'liver', 'spleen', 'bowel', 'kidneyL', 'kidneyR', 'stomach', 'aorta'];

/** Something big hit (or squeezed) this part at `v` m/s: bones go, then limbs come off, then it bursts. */
function crushPart(s: Subject, part: number, v: number, dir: THREE.Vector3): void {
  const g = G!;
  const key = `${s.id}:${part}`;
  if ((crushCd.get(key) ?? -1) > g.time) return;
  crushCd.set(key, g.time + 0.25);
  const id = PARTS[part]!.id;
  const at = s.rag.pos(part);
  const ctx = shotCtx();
  if (s.rag.severed[part] && !s.rag.severedFromRoot(part)) return;
  s.phys.impact(part, Math.min(40, v * 1.1));
  s.onHit(part, v * v * 20, true);
  const { dist, pan } = panOf(at);
  if (v > 9) {
    audio.crack(dist, pan, 1.3);
    g.gore.spray(at, new THREE.Vector3(dir.x * 0.3, 1, dir.z * 0.3).normalize(), 10 + v * 1.5, 2 + v * 0.12, 0.9, 1.2, v * 2);
    audio.splat(dist, pan, Math.min(1, v / 25));
  }
  if (v > 13) {
    if (id === 'head') {
      if (v > 15) {
        // Pulped.
        g.gore.chunks(at, new THREE.Vector3(0, 1, 0), 10, 4 + v * 0.1, 1, 'brain');
        g.gore.chunks(at, new THREE.Vector3(0, 1, 0), 6, 3 + v * 0.1, 0.8, 'bone');
        g.gore.mist(at, new THREE.Vector3(0, 0.6, 0), 3);
        g.gore.spray(at, new THREE.Vector3(0, 1, 0), 70, 5, 1.2, 1.5, 120);
        sever(ctx, s, part);
        s.phys.die('Head crushed');
      }
    } else if (id === 'chest' || id === 'abdomen' || id === 'pelvis') {
      if (v > 17) {
        for (const p of ['chest', 'abdomen', 'pelvis']) {
          const pi = PARTS.findIndex((q) => q.id === p);
          for (const st of s.rag.plan.structures[pi] ?? []) if (ORGANS.includes(st.id) || st.kind === 'bone') if (Math.random() < 0.75) s.phys.hit(st, 1, 9999, true);
        }
        g.gore.chunks(at, new THREE.Vector3(0, 1, 0), 14, 3.5 + v * 0.08, 1.3);
        g.gore.mist(at, new THREE.Vector3(0, 0.4, 0), 3);
        g.gore.spray(at, new THREE.Vector3(0, 1, 0), 90, 4.5, 1.3, 1.6, 400);
        g.gore.pour(new THREE.Vector3(at.x, heightAt(at.x, at.z) + 0.02, at.z), new THREE.Vector3(0, 1, 0), 0.9);
        if (v > 24)
          for (let i = 1; i < PARTS.length; i++) {
            const pid = PARTS[i]!.id;
            if (pid !== 'chest' && pid !== 'abdomen' && Math.random() < 0.3) sever(ctx, s, i);
          }
        s.phys.die('Crushed');
      }
    } else if (Math.random() < 0.35 + (v - 13) * 0.08) sever(ctx, s, part);
  }
  alarm(at, 1.2);
}

/** A crash: villagers nearby hear it (and flee from it). */
function alarm(at: THREE.Vector3, loud: number): void {
  for (const s of G!.subjects) s.hear(at, loud, s.rag.pos(2).distanceTo(at) < 8);
}

/** A hand slammed the ground at `at`, going down at `v` m/s. */
function smash(hand: GiantHand, at: THREE.Vector3, v: number): void {
  const g = G!;
  hand.smashCd = 0.32;
  hand.buzz(Math.min(1, v / 25), 90, padOf(hand));
  const rock = isRock(at.x, at.z);
  sfx.boom(Math.min(1, v / 30), rock);
  g.shake = Math.max(g.shake, Math.min(1, v / 30));
  dust(at, 5 + Math.min(10, v / 3), rock ? 1.2 : 1, rock ? '#9b9486' : '#8a7356');
  chips(at, 8 + Math.min(16, v / 2), rock ? rockMats[0]! : clodMat, 4 + v * 0.3);
  // Something breaks loose (a rock off the ridge, a clod of turf off the meadow) for the hand to grab.
  if (!hand.held && v > 10) {
    const n = normalAt(at.x, at.z);
    const count = v > 26 && rock ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const p = at.clone().addScaledVector(n, 1.2).add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.4, (Math.random() - 0.5) * 1.2));
      // It pops up towards the palm (a gentle lob: there to be caught, or it lands right by the hand).
      const up = hand.grabWorld().sub(p).multiplyScalar(0.6);
      up.y = Math.max(4, Math.min(7, up.y + 4));
      spawnThing(rock ? 'rock' : 'clod', p, up, rock ? 1 + Math.min(0.35, (v - 10) / 50) : 1);
    }
  }
  // Under the palm: flattened. Around it: knocked off their feet.
  for (const s of g.subjects) {
    for (let i = 0; i < PARTS.length; i++) {
      if (s.rag.severed[i] && s.rag.severedFromRoot(i)) continue;
      const p = s.rag.pos(i);
      const d = Math.hypot(p.x - at.x, p.z - at.z);
      if (d < 1.5 && p.y < at.y + 1.6) crushPart(s, i, v * 1.05, _down);
      else if (d < 9) {
        const k = (1 - d / 9) * Math.min(1, v / 20);
        const dir = new THREE.Vector3(p.x - at.x, 0, p.z - at.z).normalize();
        dir.y = 0.8;
        s.rag.applyImpulse(i, dir.multiplyScalar(k * s.rag.mass[i]! * 5), p);
      }
    }
  }
  alarm(at, 2);
}

// ───────────────────────────── grabbing ─────────────────────────────

const _gp = new THREE.Vector3();
function tryGrab(hand: GiantHand, radius = 0.13 * S, at?: THREE.Vector3): boolean {
  const g = G!;
  if (hand.held) return true;
  if (at) _gp.copy(at);
  else hand.grabWorld(_gp);
  let best: { d: number; body: RAPIER.RigidBody; s: Subject | null; part: number; thing: Thing | null } | null = null;
  const other = g.hands[hand.side === 1 ? 0 : 1];
  g.world.world.intersectionsWithShape(
    _gp,
    { x: 0, y: 0, z: 0, w: 1 },
    new RAPIER.Ball(radius),
    (c) => {
      const body = c.parent();
      if (!body || body === other.held?.body) return true;
      const s = g.byHandle.get(c.handle);
      if (s) {
        const part = s.rag.partOfCollider(c.handle);
        if (part === undefined) return true;
        const d = s.rag.pos(part).distanceTo(_gp);
        if (!best || d < best.d) best = { d, body, s, part, thing: null };
        return true;
      }
      const th = g.thingByCol.get(c.handle);
      if (th) {
        const t = body.translation();
        const d = Math.max(0, Math.hypot(t.x - _gp.x, t.y - _gp.y, t.z - _gp.z) - th.r * 0.6) + 0.3;
        if (!best || d < best.d) best = { d, body, s: null, part: -1, thing: th };
      }
      return true;
    },
    undefined,
    groups(0xffff, 0xffff & ~(GROUP.WORLD | GROUP.PLAYER)),
  );
  const b = best as { d: number; body: RAPIER.RigidBody; s: Subject | null; part: number; thing: Thing | null } | null;
  if (!b) return false;
  if (b.thing?.tree && !b.thing.tree.uprooted) {
    // Ripped out by the roots.
    b.thing.tree.uprooted = true;
    const t = b.body.translation();
    dust(new THREE.Vector3(t.x, 0.2, t.z), 8, 1.3, '#7a6244');
    chips(new THREE.Vector3(t.x, 0.2, t.z), 14, clodMat, 6);
    sfx.boom(0.5, false);
    alarm(new THREE.Vector3(t.x, 0, t.z), 1.5);
  }
  b.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
  hand.attach({ body: b.body, subject: b.s, part: b.part, kind: b.s ? 'person' : b.thing!.kind, mass: b.s ? 75 : b.thing!.mass }, b.thing && !b.thing.tree ? b.thing.r : 0);
  if (b.s) {
    b.s.onHit(b.part, 400, true);
    b.s.fear = Math.max(b.s.fear, 30);
    const { dist, pan } = panOf(b.s.headPos());
    audio.voice('scream', 1, dist, pan, 1, b.s);
  }
  hand.buzz(0.4, 40, padOf(hand));
  return true;
}

/** Let go. `vel` = launch velocity (world m/s); null = just open the hand (it keeps the hand's motion). */
function release(hand: GiantHand, vel: THREE.Vector3 | null): void {
  const h = hand.held;
  if (!h) return;
  hand.held = null;
  const v = (vel ?? hand.vel.clone().multiplyScalar(THROW_K)).clone();
  if (v.length() > MAX_THROW) v.setLength(MAX_THROW);
  h.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
  if (h.subject) {
    for (let i = 0; i < h.subject.rag.bodies.length; i++) {
      const b = h.subject.rag.bodies[i]!;
      b.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
    }
  } else {
    h.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
    const sp = Math.min(6, v.length() * 0.15);
    h.body.setAngvel({ x: (Math.random() - 0.5) * sp, y: (Math.random() - 0.5) * sp, z: (Math.random() - 0.5) * sp }, true);
  }
  if (v.length() > 12) sfx.whoosh(Math.min(1, v.length() / 50));
}

/** Squeezing what's held: people get crushed in the fist, turf crumbles. */
function squeeze(hand: GiantHand, k: number, dt: number): void {
  const h = hand.held;
  if (!h) return;
  h.squeeze = k;
  if (k < 0.9) {
    h.squeezeT = Math.max(0, h.squeezeT - dt);
    return;
  }
  h.squeezeT += dt;
  if (h.kind === 'clod' && h.squeezeT > 0.3) {
    const t = h.body.translation();
    const th = G!.things.find((x) => x.body === h.body);
    hand.held = null;
    if (th) removeThing(th);
    dust(new THREE.Vector3(t.x, t.y, t.z), 6, 0.8, '#7a6244');
    chips(new THREE.Vector3(t.x, t.y, t.z), 18, clodMat, 3);
    sfx.boom(0.25, false);
    return;
  }
  if (h.subject) {
    const s = h.subject;
    hand.buzz(0.3 + h.squeezeT * 0.5, 30, padOf(hand));
    if (h.squeezeT > 0.35 && h.squeezeT - dt <= 0.35) crushPart(s, h.part, 11, _down);
    if (h.squeezeT > 0.9 && h.squeezeT - dt <= 0.9) {
      // The fist closes all the way: whatever's in it bursts, and the neighbours go too.
      crushPart(s, h.part, 26, _down);
      const par = PARTS.findIndex((q) => q.id === PARTS[h.part]!.parent);
      if (par >= 0) crushPart(s, par, 18, _down);
      G!.shake = Math.max(G!.shake, 0.3);
    }
  }
}

// ───────────────────────────── input: desktop ─────────────────────────────

let yaw = 0;
let pitch = -0.45;
let active = 1; // 0 = left hand, 1 = right
const keys = new Set<string>();
let lmb = false,
  rmbEdge = false,
  slamT = -1,
  swatT = -1;
const slamFrom = new THREE.Vector3();
const swatDir = new THREE.Vector3();
let bend = 1.42;
const handGoal = [new THREE.Vector3(), new THREE.Vector3()];
const handVel = [new THREE.Vector3(), new THREE.Vector3()];
const canvas = renderer.domElement;

function lock(): void {
  if (renderer.xr.isPresenting) return;
  void canvas.requestPointerLock?.();
}
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== canvas && !renderer.xr.isPresenting && G) showMenu(true);
});
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  yaw -= e.movementX * 0.0022;
  pitch = Math.max(-1.35, Math.min(0.6, pitch - e.movementY * 0.0022));
});
canvas.addEventListener('mousedown', (e) => {
  if (document.pointerLockElement !== canvas) return lock();
  if (e.button === 0) lmb = true;
  if (e.button === 2) rmbEdge = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) lmb = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (!G || renderer.xr.isPresenting) return;
  if (e.code === 'Space' && slamT < 0) slamT = 0;
  if (e.code === 'KeyQ') active = 1 - active;
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

const _ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 });
/** Where the crosshair points (world), and what's there. */
function aimPoint(): { p: THREE.Vector3; hit: boolean } {
  const g = G!;
  const o = camera.getWorldPosition(new THREE.Vector3());
  const d = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
  _ray.origin = o;
  _ray.dir = d;
  const held = g.hands[active]!.held?.body;
  const hit = g.world.world.castRay(_ray, 400, true, undefined, groups(0xffff, 0xffff & ~GROUP.PLAYER), undefined, held);
  if (hit) return { p: o.addScaledVector(d, hit.timeOfImpact), hit: true };
  // Off into the sky / beyond the physics: the terrain mesh, roughly.
  for (let t = 5; t < 400; t += 2) {
    const p = o.clone().addScaledVector(d, t);
    if (p.y < heightAt(p.x, p.z)) return { p, hit: true };
  }
  return { p: o.addScaledVector(d, 200), hit: false };
}

/** Low-arc launch velocity from `from` that lands on `to`. */
function ballistic(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 {
  const d = to.clone().sub(from);
  const D = Math.hypot(d.x, d.z),
    dy = d.y,
    gr = 9.81;
  let v = Math.max(16, Math.sqrt(gr * D) * 1.25);
  for (let k = 0; k < 20; k++) {
    const disc = v ** 4 - gr * (gr * D * D + 2 * dy * v * v);
    if (disc >= 0) {
      const ang = Math.atan2(v * v - Math.sqrt(disc), gr * D);
      const hd = new THREE.Vector3(d.x, 0, d.z).normalize();
      return hd.multiplyScalar(Math.cos(ang) * v).setY(Math.sin(ang) * v);
    }
    v *= 1.15;
  }
  return d.normalize().multiplyScalar(MAX_THROW);
}

const _q = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _e = new THREE.Euler();
const PALM_DOWN = [new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)];

function desktopHands(dt: number): void {
  const g = G!;
  // Look + walk.
  const walk = new THREE.Vector3((keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0), 0, (keys.has('KeyS') ? 1 : 0) - (keys.has('KeyW') ? 1 : 0));
  if (walk.lengthSq() > 0) {
    walk.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiplyScalar((keys.has('ShiftLeft') ? 12 : 6.5) * dt);
    rig.position.add(walk);
    stepT += walk.length();
  }
  rig.rotation.y = yaw;
  const aim = aimPoint();
  const hand = g.hands[active]!;
  // Reach: from the shoulder, bending down for low targets (camera follows).
  const shoulder = (side: number, out = new THREE.Vector3()): THREE.Vector3 => out.set(side * 0.2, bend - 0.04, 0.07).multiplyScalar(S).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(rig.position);
  const REACH = 0.82 * S;
  const sh = shoulder(hand.side);
  const horiz = Math.hypot(aim.p.x - sh.x, aim.p.z - sh.z);
  let wantBend = 1.42;
  if (horiz < REACH * 1.05) wantBend = Math.max(0.6, Math.min(1.42, (aim.p.y - rig.position.y + Math.sqrt(Math.max(0, REACH * REACH - horiz * horiz)) * 0.7) / S));
  bend += (wantBend - bend) * Math.min(1, dt * 6);
  camera.position.set(0, bend + 0.2, 0);
  _e.set(pitch, 0, 0, 'YXZ');
  camera.quaternion.setFromEuler(_e);
  // Goal for the active hand: hover just above what's aimed at, within reach.
  const held = hand.held;
  const hover = held ? (held.kind === 'person' ? 2.4 : 0.4 + (G!.things.find((t) => t.body === held.body)?.r ?? 1)) : 0.55;
  const goal = aim.p.clone();
  goal.y += hover;
  shoulder(hand.side, sh);
  const off = goal.clone().sub(sh);
  if (off.length() > REACH) {
    off.setLength(REACH);
    goal.copy(sh).add(off);
    goal.y -= 1.2;
  }
  // Smash: up, then hard down through the ground, then back.
  if (slamT >= 0) {
    if (slamT === 0) slamFrom.copy(goal);
    slamT += dt / 0.36;
    const gy = heightAt(slamFrom.x, slamFrom.z);
    if (slamT < 0.4) goal.copy(slamFrom).setY(slamFrom.y + 2.5 * (slamT / 0.4));
    else if (slamT < 0.62) goal.copy(slamFrom).setY(gy - 1.5);
    else goal.copy(slamFrom);
    if (slamT >= 1) slamT = -1;
  }
  // Swat: a fast sideways sweep through the aim point.
  if (rmbEdge && !held && swatT < 0) {
    swatT = 0;
    swatDir.set(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(hand.side);
  }
  if (swatT >= 0) {
    swatT += dt / 0.3;
    const k = Math.min(1, swatT);
    goal.addScaledVector(swatDir, (0.5 - k) * 9);
    goal.y = Math.max(heightAt(goal.x, goal.z) + 0.8, aim.p.y + 0.6);
    if (swatT >= 1) swatT = -1;
  }
  handGoal[active]!.copy(goal);
  // The other hand rests by the hip.
  const rest = new THREE.Vector3(-hand.side * 0.3, bend - 0.62, -0.18).multiplyScalar(S).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(rig.position);
  handGoal[1 - active]!.copy(rest);
  for (let i = 0; i < 2; i++) {
    const h = g.hands[i]!;
    const fast = slamT >= 0 || swatT >= 0;
    // Critically damped follow (fast moves for slams/swats).
    const w = fast && i === active ? 38 : 11;
    const x = h.root.position,
      v = handVel[i]!;
    const a = handGoal[i]!.clone().sub(x).multiplyScalar(w * w).addScaledVector(v, -2 * w);
    v.addScaledVector(a, dt);
    // Ordinary moves are gentle (lifting someone shouldn't whiplash them); smashes and swats aren't.
    const vmax = fast && i === active ? 90 : h.held?.kind === 'person' ? 14 : 26;
    if (v.length() > vmax) v.setLength(vmax);
    x.addScaledVector(v, dt);
    // Palm down, fingers along the look direction (pitched down a bit when reaching low).
    const dir = handGoal[i]!.clone().sub(shoulder(h.side));
    const hy = i === active ? Math.atan2(-dir.x, -dir.z) : yaw;
    _q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hy);
    _q2.setFromAxisAngle(new THREE.Vector3(1, 0, 0), i === active ? -0.25 : -1.2);
    h.root.quaternion.copy(_q).multiply(_q2);
    // Palm down to reach; turned on its side while carrying, so what's in the fist stays in view.
    if (!(i === active && h.held)) h.root.quaternion.multiply(PALM_DOWN[i]!);
    if (i !== active) h.root.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (h.side * Math.PI) / 2));
    h.placeArm(shoulder(h.side));
  }
  // Grip.
  const wasDown = hand.gripDown;
  hand.gripDown = lmb;
  g.hands[1 - active]!.gripDown = false;
  if (lmb && !hand.held) {
    // Grab what the crosshair is on (if the hand can reach it), else whatever's at the hand — and keep
    // trying while the button's held, so you can hold it and sweep onto something.
    const near = aim.p.distanceTo(shoulder(hand.side)) < REACH + 2.5;
    if (!(near && tryGrab(hand, 2.4, aim.p)) && !tryGrab(hand)) hand.curlTarget = 1;
  }
  if (!lmb && wasDown) release(hand, null);
  for (const h of g.hands) {
    if (!h.gripDown && h.held) release(h, null);
    h.curlTarget = h.held ? 0.85 : h.gripDown ? 1 : 0.12;
  }
  if (rmbEdge && held) release(hand, ballistic(hand.grabWorld(), aim.p));
  rmbEdge = false;
  squeeze(hand, keys.has('KeyE') ? 1 : 0, dt);
}
let stepT = 0;

// ───────────────────────────── input: VR ─────────────────────────────

interface XrHand {
  grip: THREE.Group;
  source: XRInputSource | null;
  prevButtons: boolean[];
}
const xrHands: XrHand[] = [0, 1].map((i) => {
  const grip = renderer.xr.getControllerGrip(i);
  const x: XrHand = { grip, source: null, prevButtons: [] };
  grip.addEventListener('connected', (e) => (x.source = (e as unknown as { data: XRInputSource }).data));
  grip.addEventListener('disconnected', () => (x.source = null));
  rig.add(grip);
  return x;
});
function padOf(hand: GiantHand): Gamepad | null {
  if (!renderer.xr.isPresenting) return null;
  const x = xrHands.find((h) => h.source?.handedness === (hand.side === 1 ? 'right' : 'left'));
  return x?.source?.gamepad ?? null;
}

async function enterVR(): Promise<void> {
  const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
  if (!xr) return;
  try {
    const session = await xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    session.addEventListener('end', () => {
      showMenu(true);
    });
    await renderer.xr.setSession(session);
    showMenu(false);
    hud.style.display = 'none';
    camera.position.set(0, 0, 0);
  } catch (err) {
    toast(`Couldn't start VR: ${(err as Error).message}`, 4);
  }
}

const _p = new THREE.Vector3(),
  _s = new THREE.Vector3();
let snapCd = 0;
function vrHands(dt: number): void {
  const g = G!;
  rig.updateMatrixWorld(true);
  snapCd -= dt;
  for (const x of xrHands) {
    const src = x.source;
    if (!src || (src.handedness !== 'left' && src.handedness !== 'right')) continue;
    const hand = g.hands[src.handedness === 'right' ? 1 : 0]!;
    hand.root.visible = x.grip.visible;
    if (!x.grip.visible) continue;
    x.grip.updateMatrixWorld(true);
    x.grip.matrixWorld.decompose(_p, _q, _s);
    hand.root.position.copy(_p);
    hand.root.quaternion.copy(_q);
    const gp = src.gamepad;
    const btn = (i: number): number => gp?.buttons[i]?.value ?? (gp?.buttons[i]?.pressed ? 1 : 0);
    const grip = Math.max(btn(0), btn(1));
    hand.grip = grip;
    const was = hand.gripDown;
    hand.gripDown = grip > (was ? 0.35 : 0.55);
    if (hand.gripDown && !was && !tryGrab(hand)) hand.curlTarget = 1;
    if (!hand.gripDown && was) release(hand, null);
    hand.curlTarget = hand.held ? Math.max(0.75, grip) : 0.12 + grip * 0.88;
    squeeze(hand, grip > 0.97 ? 1 : 0, dt);
    // Locomotion: thumbsticks if there are any; otherwise any other button (PS Move face buttons).
    const ax = gp?.axes ?? [];
    const sx = ax[2] ?? ax[0] ?? 0,
      sy = ax[3] ?? ax[1] ?? 0;
    const other = gp ? gp.buttons.some((b, i) => i >= 2 && b.pressed) : false;
    const head = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    if (src.handedness === 'left') {
      const fwd = Math.abs(sy) > 0.2 ? -sy : other ? 1 : 0;
      const side = Math.abs(sx) > 0.2 ? sx : 0;
      if (fwd || side) {
        const right = new THREE.Vector3(-head.z, 0, head.x);
        rig.position.addScaledVector(head, fwd * 6.5 * dt).addScaledVector(right, side * 6.5 * dt);
        stepT += Math.hypot(fwd, side) * 6.5 * dt;
      }
    } else {
      const turn = Math.abs(sx) > 0.6 ? Math.sign(sx) : other && !x.prevButtons.some((b, i) => i >= 2 && b) ? 1 : 0;
      if (turn && snapCd <= 0) {
        // Snap turn about the head, not the rig origin.
        const hp = camera.getWorldPosition(new THREE.Vector3());
        const a = -turn * (Math.PI / 6);
        rig.position.sub(hp).applyAxisAngle(new THREE.Vector3(0, 1, 0), a).add(hp);
        rig.rotation.y += a;
        snapCd = 0.3;
      }
    }
    x.prevButtons = gp ? gp.buttons.map((b) => b.pressed) : [];
  }
}

// ───────────────────────────── frame ─────────────────────────────

let acc = 0;
let last = performance.now();
const _gw = new THREE.Vector3();
let wrist: { mesh: THREE.Mesh; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; text: string } | null = null;

function frame(now: number): void {
  const rdt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const xr = renderer.xr.isPresenting;
  if (!xr) {
    const w = window.innerWidth,
      h = window.innerHeight;
    if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  }
  const g = G;
  if (!g) {
    renderer.clear();
    return;
  }
  const live = xr || document.pointerLockElement === canvas || menu.style.display === 'none';
  const dt = live ? rdt : 0;
  g.time += dt;
  if (dt > 0) {
    if (xr) vrHands(dt);
    else desktopHands(dt);
  }
  // The giant stands on the ground under him (stepping over the ridge), inside the valley.
  rig.position.x = Math.max(-95, Math.min(95, rig.position.x));
  rig.position.z = Math.max(-95, Math.min(60, rig.position.z));
  const gy = heightAt(rig.position.x, rig.position.z) * 0.85;
  rig.position.y += (gy - rig.position.y) * Math.min(1, rdt * 5);
  // Footsteps: thuds that shake the valley.
  if (stepT > 5.5) {
    stepT = 0;
    sfx.boom(0.35, false);
    g.shake = Math.max(g.shake, 0.15);
    alarm(rig.position, 1);
  }
  // Hands: keep them above the ground; a fast enough hit on it is a smash.
  for (const h of g.hands) {
    h.smashCd -= dt;
    h.root.updateMatrixWorld(true);
    h.grabWorld(_gw);
    const ground = heightAt(_gw.x, _gw.z);
    const floor = ground + 0.35;
    if (_gw.y < floor) {
      if (h.vel.y < -SLAM_V && h.smashCd <= 0 && dt > 0) smash(h, new THREE.Vector3(_gw.x, ground, _gw.z), -h.vel.y);
      h.root.position.y += floor - _gw.y;
    }
    h.settle(rdt);
    h.pose(rdt, h.held ? (h.held.kind === 'person' ? 0.75 : h.held.kind === 'tree' ? 0.7 : 0.45) + h.held.squeeze * 0.3 : 1);
    if (dt > 0) h.track(g.time);
  }
  // Legs follow the rig.
  g.legs.setNextKinematicTranslation({ x: rig.position.x, y: rig.position.y, z: rig.position.z });
  g.legs.setNextKinematicRotation(rig.quaternion);
  // People: watch the giant (they run from his feet), and the ones in his hands are falling.
  for (const s of g.subjects) {
    s.look.set(rig.position.x, 0, rig.position.z);
    const hp = s.headPos();
    for (const h of g.hands) {
      const d = h.root.position.distanceTo(hp);
      if (d < 7 && h.vel.length() > 3) {
        s.incoming = Math.max(s.incoming, 1 - d / 7);
        s.incomingFrom.copy(h.root.position);
        if (d < 5) s.hear(h.root.position, 0.7, true);
      }
    }
    s.incoming = Math.max(0, s.incoming - dt * 2);
  }
  // Physics.
  for (const h of g.hands) h.beginStep();
  acc += dt;
  const n = Math.min(8, Math.floor(acc / H));
  for (let k = 0; k < n; k++) {
    for (const h of g.hands) h.step((k + 1) / n);
    for (const t of g.things) {
      if (t.body.isKinematic()) {
        const hd = g.hands.find((h) => h.held?.body === t.body);
        if (hd) t.v.copy(hd.vel);
      } else {
        const lv = t.body.linvel();
        t.v.set(lv.x, lv.y, lv.z);
      }
    }
    for (const s of g.subjects) s.rag.control();
    g.world.world.step(g.world.events, RAG_HOOKS);
    g.world.events.drainContactForceEvents((e) => contact(e.collider1(), e.collider2()));
    for (const s of g.subjects) s.rag.afterStep();
    acc -= H;
  }
  if (n === 8) acc = 0;
  if (dt > 0) {
    for (const s of g.subjects) {
      s.update(dt);
      s.impacts();
    }
    tickFx(dt);
    // New villagers wander in; old bodies get cleared.
    g.spawnT -= dt;
    const alive = g.subjects.filter((s) => s.alive).length;
    if (g.spawnT <= 0) {
      g.spawnT = 9 + Math.random() * 6;
      if (alive < settings.villagers) void spawnVillager(0, true);
    }
    const dead = g.subjects.filter((s) => !s.alive && !g.hands.some((h) => h.held?.subject === s));
    if (dead.length > 12) removeSubject(dead.sort((a, b) => (g.deadAt.get(a) ?? 0) - (g.deadAt.get(b) ?? 0))[0]!);
    // Things that fell out of the world.
    for (const t of [...g.things]) if (t.body.translation().y < -30) removeThing(t);
  }
  for (const s of g.subjects) s.syncBody();
  for (const t of g.things) {
    const p = t.body.translation(),
      r = t.body.rotation();
    t.mesh.position.set(p.x, p.y, p.z);
    t.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }
  // Camera shake (on screen only — never shake a VR headset).
  g.shake = Math.max(0, g.shake - rdt * 2.5);
  if (!xr && g.shake > 0) {
    camera.position.x = (Math.random() - 0.5) * g.shake * 0.02;
    camera.position.y += (Math.random() - 0.5) * g.shake * 0.02;
  } else if (!xr) camera.position.x = 0;
  rig.updateMatrixWorld(true);
  g.gore.phys = g.world.world;
  g.gore.near = g.subjects.map((s) => s.rag.pos(0));
  g.gore.bodyOf = (hd) => {
    const s = g.byHandle.get(hd);
    const part = s?.rag.partOfCollider(hd);
    return s && part !== undefined ? { skin: s.skin, part } : null;
  };
  g.gore.update(dt, camera, g.subjects);
  for (const s of g.subjects) if (dt > 0) s.skin.update(dt, s, skinWorld);
  // Bloodwork's offscreen passes (skin paint, blood field) must not go through the headset's camera:
  // three swaps in the XR camera for every render while presenting, render targets included.
  const prevRT = renderer.getRenderTarget();
  renderer.xr.enabled = false;
  for (const s of g.subjects) s.skin.flush(renderer);
  g.gore.render(renderer, camera);
  renderer.xr.enabled = true;
  renderer.setRenderTarget(prevRT);
  // HUD.
  const alive = g.subjects.filter((s) => s.alive).length;
  const text = `☠ ${g.crushed}   ☺ ${alive}`;
  if (!xr) {
    scoreEl.innerHTML = `<b>${g.crushed}</b> crushed · <b>${alive}</b> villagers left · ${active ? 'right' : 'left'} hand${g.hands[active]!.held ? ` · holding ${g.hands[active]!.held!.kind}` : ''}`;
    toastT -= rdt;
    if (toastT <= 0) toastEl.style.opacity = '0';
  } else updateWrist(text);
  if (wrist) wrist.mesh.visible = xr;
  for (const h of g.hands) h.showArm(!xr);
  renderer.clear();
  renderer.render(g.scene, camera);
}

/** VR: a little tally strapped to the left wrist. */
function updateWrist(text: string): void {
  const g = G!;
  if (!wrist) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 96;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.03), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
    wrist = { mesh, ctx: c.getContext('2d')!, tex, text: '' };
  }
  if (wrist.mesh.parent !== g.hands[0].model) {
    // On the back of the left forearm (+X is the back of the hand in the model).
    g.hands[0].model.add(wrist.mesh);
    wrist.mesh.position.set(0.034, 0, 0.12);
    wrist.mesh.rotation.set(0, Math.PI / 2, 0);
    wrist.mesh.scale.x = -1; // (the left hand's model is mirrored)
  }
  if (wrist.text === text) return;
  wrist.text = text;
  const x = wrist.ctx;
  x.clearRect(0, 0, 256, 96);
  x.fillStyle = 'rgba(20,14,10,0.85)';
  x.beginPath();
  x.roundRect(4, 4, 248, 88, 18);
  x.fill();
  x.fillStyle = '#ffe2b0';
  x.font = 'bold 50px system-ui, sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(text, 128, 50);
  wrist.tex.needsUpdate = true;
}

/** Contact force between two colliders: villagers hit by rocks, trees, hands. */
function contact(c1: number, c2: number): void {
  const g = G!;
  const a = g.byHandle.get(c1),
    b = g.byHandle.get(c2);
  if (a && a === b) return;
  a?.rag.markContact(c1);
  b?.rag.markContact(c2);
  const pairs: [Subject | undefined, number, number][] = [
    [a, c1, c2],
    [b, c2, c1],
  ];
  for (const [s, mine, other] of pairs) {
    if (!s) continue;
    const part = s.rag.partOfCollider(mine);
    if (part === undefined) continue;
    let v = 0,
      m = 0;
    const th = g.thingByCol.get(other);
    const hd = g.handByCol.get(other);
    if (th) {
      v = th.v.length();
      m = th.mass;
    } else if (hd) {
      // (Dangling from this very hand isn't a slap.)
      if (hd.held?.subject === s) continue;
      // A hand closing to grab someone is careful; only a real swing (≳1.2 m/s of your own hand) is a slap.
      if (hd.gripDown && !hd.held) continue;
      v = hd.vel.length();
      if (v < 12) continue;
      m = 3000;
    } else continue;
    const pv = s.rag.bodies[part]!.linvel();
    const rel = Math.max(0, v - Math.hypot(pv.x, pv.y, pv.z) * 0.5) * (m / (m + 60));
    if (rel > 7) crushPart(s, part, rel, th ? th.v.clone().normalize() : hd!.vel.clone().normalize());
  }
}

// ───────────────────────────── boot ─────────────────────────────

async function boot(): Promise<void> {
  await RAPIER.init();
  const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
  xrOk = !!xr && (await xr.isSessionSupported('immersive-vr').catch(() => false));
  loading.textContent = 'Loading villagers…';
  await getTemplate('casual');
  loading.style.display = 'none';
  showMenu(true);
  renderer.setAnimationLoop(frame);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && G && !renderer.xr.isPresenting) showMenu(true);
  });
  (window as unknown as { __hb: unknown }).__hb = {
    get G() {
      return G;
    },
    THREE,
    RAPIER,
    settings,
    startGame,
    showMenu,
    camera,
    rig,
    renderer,
    smash,
    tryGrab,
    release,
    squeeze,
    spawnThing,
    crushPart,
    ballistic,
    setAim: (y: number, p: number) => ((yaw = y), (pitch = p)),
    input: { keys, set lmb(v: boolean) { lmb = v; }, set rmb(v: boolean) { rmbEdge = v; }, slam: () => (slamT = 0), set active(v: number) { active = v; } },
  };
}
void boot();
