/** Bloodwork: boot, input, what is in hand, and the frame. */
import '../core/power';
import RAPIER from '@dimforge/rapier3d-compat';
import { PerspectiveCamera, Vector3 } from 'three';
import { FpsAudio } from '../fps/audio';
import { load as loadFps } from '../fps/render/assets';
import { RELOAD_CUES, ViewModel } from '../fps/render/viewmodel';
import { NO_ATTACHMENTS, type WeaponDef, WEAPONS } from '../fps/sim/weapons';
import { Sound } from './audio';
import { Gfx } from './render/gfx';
import { ASSETS } from './render/place';
import { CAST, person, type PersonId } from './render/person';
import { pictures, send } from './render/tex';
import { type PlaceId, Session } from './session';
import { ACTOR, type Round, ROUNDS } from './sim/ballistics';
import { clamp, damp } from './sim/math';
import { MotionLib, type MotionMeta } from './sim/motion';
import { ownerOf } from './sim/ragdoll';
import { Ui } from './ui';
import './styles.css';

interface Tool {
  kind: 'hand' | 'gun' | 'knife' | 'grenade' | 'aid' | 'place';
  name: string;
  icon: string;
  hint: string;
  weapon?: string;
  round?: Round;
}
const AIM = '<b>Right button</b> aims, <b>R</b> reloads';
const TOOLS: Tool[] = [
  { kind: 'hand', name: 'Hands', icon: 'hand', hint: '<b>Hold left</b> to take hold and drag, <b>right</b> pushes, <b>wheel</b> while holding moves closer or further' },
  { kind: 'gun', name: 'Pistol', icon: 'pistol', weapon: 'x9', round: ROUNDS.pistol, hint: AIM },
  { kind: 'gun', name: 'Heavy pistol', icon: 'heavy', weapon: 'deagle', round: ROUNDS.heavy, hint: AIM },
  { kind: 'gun', name: 'Shotgun', icon: 'shotgun', weapon: 'r725', round: ROUNDS.shot, hint: AIM },
  { kind: 'gun', name: 'Rifle', icon: 'rifle', weapon: 'kr47', round: ROUNDS.rifle, hint: AIM },
  { kind: 'gun', name: 'Long rifle', icon: 'long', weapon: 'ebr', round: ROUNDS.long, hint: AIM },
  { kind: 'knife', name: 'Knife', icon: 'knife', hint: '<b>Left button</b> strikes' },
  { kind: 'grenade', name: 'Grenade', icon: 'grenade', hint: '<b>Left button</b> throws, two and a half seconds' },
  { kind: 'aid', name: 'First aid', icon: 'aid', hint: '<b>Left button</b> dresses a wound, <b>right</b> makes them well again' },
  { kind: 'place', name: 'Place', icon: 'place', hint: '<b>Left button</b> places it, <b>Q</b> chooses who or what' },
];
const defOf = (t: Tool): WeaponDef => WEAPONS.find((w) => w.id === t.weapon)!;
const query = new URLSearchParams(location.search), auto = query.has('auto');

const host = document.getElementById('game')!;
const settings = Ui.read();
for (const k of ['place', 'mode', 'hour', 'quality', 'blood'] as const) if (query.has(k)) (settings as unknown as Record<string, string>)[k] = query.get(k)!;
if (query.has('people')) settings.people = Number(query.get('people'));
const ui = new Ui(settings, TOOLS);
const gfx = new Gfx(host);
const snd = new Sound(), gun = new FpsAudio();
let lib: MotionLib, vm: ViewModel | null = null, S: Session | null = null;
let phase: 'menu' | 'play' | 'pause' | 'busy' = 'busy';
let tool = 0, timeScale = 1, frozen = false, lmb = false, rmb = false, showFps = query.has('fps');
let reload = -1, reloadLen = 1, swap = 0, next = 0, melee = -1, struck = false, throwT = -1, ads = 0, heat = 0, kickP = 0, kickY = 0, shake = 0, menuT = 0;
let grabDist = 2;
let choice: { person?: PersonId; prop?: string } = {};
const mags = TOOLS.map((t) => (t.weapon ? defOf(t).mag : 0));
const stats = { frame: 0, sim: 0, cpu: 0, n: 0, worst: 0, list: [] as number[] };

function apply(): void {
  gfx.setQuality(settings.quality);
  pictures.half = settings.quality === 'low';
  S?.place.setQuality();
  snd.setVolumes(settings.volume, settings.voices, settings.ambience);
  gun.setVolume(settings.volume * 0.8);
  const k = settings.blood === 'off' ? 0 : settings.blood === 'reduced' ? 0.4 : 1;
  if (S) {
    if (k === 0 && S.bleed.amount > 0) S.clean();
    S.bleed.amount = S.marks.amount = S.trails.amount = k;
    S.sim.mild = k < 1;
    for (const p of S.sim.people) p.trauma.mild = k < 1;
  }
}
const view = (): void => vm?.resize(gfx.camera.aspect);

/** Whether the scene that is open is the one the settings ask for. */
const dark = (): boolean => settings.mode === 'night' || settings.hour === 'night';
const same = (): boolean => !!S && S.id === settings.place && S.mode === settings.mode && !!S.place.data.rig.dark === dark();

async function open(id: PlaceId): Promise<void> {
  phase = 'busy';
  ui.loading(0.05, 'Unlocking the works');
  S?.dispose();
  S = null;
  S = await Session.open(id, settings.mode, { gfx, snd, gun, lib, dark: dark(), seed: query.has('seed') ? Number(query.get('seed')) : undefined }, (k) => ui.loading(0.1 + 0.6 * k, id === 'hall' ? 'Pump Hall' : 'Goods Yard'));
  S.onMessage = (t): void => ui.toast(t, 2.4);
  apply();
  snd.room(id);
  gun.setIndoors(id === 'hall' ? 1 : 0.15);
  await S.spawn();
  ui.loading(0.9, 'Lighting the lamps');
  // Draw everything once behind the loading sign, so nothing is compiled mid-play.
  aimMenu(0);
  S.update(0, 1 / 60);
  for (const v of S.views.values()) v.warm(true);
  S.place.warm();
  await gfx.renderer.compileAsync(S.place.scene, gfx.camera);
  if (vm) {
    vm.scene.environment = S.place.scene.environment;
    vm.scene.environmentIntensity = 0.5;
  }
  gfx.render(S.place.scene, null, S.place.air);
  for (const v of S.views.values()) v.warm(false);
  await new Promise((r) => setTimeout(r, 60));
  ui.loading(null);
}
/** While nothing else is going on, get the rest of the cast ready, one at a time. */
let casting = false;
async function castReady(): Promise<void> {
  if (casting) return;
  casting = true;
  for (const c of CAST) {
    await new Promise((r) => setTimeout(r, 250));
    await send(Object.values((await person(c.id)).tex), gfx.renderer);
  }
}
async function toMenu(): Promise<void> {
  if (!S || !same() || S.sim.people.length !== 1 || S.wave) await open(settings.place);
  else S.player.keys.clear();
  timeScale = 1;
  frozen = false;
  phase = 'menu';
  gfx.fade = 1;
  ui.playing(false);
  ui.show('main');
  void castReady().catch(() => (casting = false));
}
async function start(): Promise<void> {
  unlock();
  lock();
  if (!S || !same() || S.over || S.wave) await open(settings.place);
  await S!.reset(settings.mode === 'free' ? settings.people : 0);
  const m = S!.place.data.marks;
  S!.player.teleport(new Vector3(...m.start![0]!));
  S!.player.hp = 100;
  ui.show(null);
  ui.playing(true);
  phase = 'play';
  mags.forEach((_, i) => (mags[i] = TOOLS[i]!.weapon ? defOf(TOOLS[i]!).mag : 0));
  select(settings.mode === 'night' ? 1 : tool);
  // The person's shaders and textures are on the card before the first look.
  for (const v of S!.views.values()) v.warm(false);
}
function unlock(): void {
  snd.unlock();
  gun.unlock();
}
function lock(): void {
  if (!auto && document.pointerLockElement !== gfx.renderer.domElement) void Promise.resolve(gfx.renderer.domElement.requestPointerLock()).catch(() => undefined);
}
function pause(): void {
  if (phase !== 'play') return;
  phase = 'pause';
  S?.player.keys.clear();
  lmb = rmb = false;
  drop();
  snd.pause(true);
  ui.playing(false);
  ui.show('pause');
}
function resume(): void {
  snd.pause(false);
  lock();
  ui.show(null);
  ui.playing(true);
  phase = 'play';
}
ui.onStart = (): void => void start();
ui.onResume = resume;
ui.onReset = (): void => {
  snd.pause(false);
  void start();
};
ui.onLeave = (): void => {
  snd.pause(false);
  if (document.pointerLockElement) document.exitPointerLock();
  void toMenu();
};
ui.onClick = unlock;
ui.onSetting = (k): void => {
  if (k === 'fov' || k === 'sens' || k === 'sway' || k === 'hints' || k === 'people') return;
  if (k === 'place' || k === 'mode' || k === 'hour') {
    if (phase === 'menu' && !same()) void toMenu();
  } else (apply(), view());
};
ui.onPick = (c): void => {
  choice = c;
  ui.openPick(false);
  lock();
  select(9);
};

// ───────── in hand ─────────

const fwd = new Vector3(), tmp = new Vector3(), at = new Vector3();
function select(i: number): void {
  tool = (i + TOOLS.length) % TOOLS.length;
  reload = -1;
  gun.stopReload();
  swap = 1;
  melee = throwT = -1;
  drop();
  ui.select(tool);
  const t = TOOLS[tool]!;
  if (t.weapon) {
    vm?.setWeapon(defOf(t), NO_ATTACHMENTS, 'none');
    gun.swap();
  }
}
function drop(): void {
  if (S) S.sim.grab = null;
}
function startReload(): void {
  const t = TOOLS[tool]!;
  if (!t.weapon || reload >= 0) return;
  const d = defOf(t), m = mags[tool]!;
  if (m >= d.mag) return;
  reload = 0;
  reloadLen = m === 0 ? d.reloadEmpty : d.reload;
  gun.reload(d.cls, reloadLen, { dry: m === 0, cues: RELOAD_CUES, kind: d.mode === 'pump' ? 'pump' : 'mag' });
}
function shoot(now: number): void {
  const s = S!, t = TOOLS[tool]!, d = defOf(t);
  if (reload >= 0 || swap > 0.25 || now < next) return;
  if (mags[tool]! <= 0) {
    next = now + 0.3;
    gun.empty();
    startReload();
    lmb = false;
    return;
  }
  mags[tool]!--;
  next = now + 60 / d.rpm;
  s.player.forward(fwd);
  s.sim.fire(s.player.eye, fwd, t.round!, (1 - 0.8 * ads) * (1 + heat * 1.6) + 0.12);
  heat = Math.min(1, heat + 0.16);
  vm?.fire();
  vm?.muzzleWorld(at, gfx.camera);
  s.fx.muzzle(at, fwd, d.cls === 'pistol' ? 0.8 : 1.1);
  const k = 1 - 0.35 * ads;
  kickP += d.recoilV * 0.017 * k;
  kickY += (Math.random() - 0.5) * d.recoilH * 0.03 * k;
  gun.shot(d.id, d.cls, false);
  if (d.mode === 'pump') gun.bolt(Math.min(0.75, (60 / d.rpm) * 0.8), true);
  const g = s.sim.level.ray(s.player.eye, DOWN, 3);
  gun.casing(g?.surface === 'metal' || g?.surface === 'tile' || g?.surface === 'concrete' ? 'hard' : 'soft', d.cls === 'shotgun');
  if (d.mode !== 'auto') lmb = false;
}
const DOWN = new Vector3(0, -1, 0);
function press(): void {
  const s = S!, t = TOOLS[tool]!, e = s.player.eye;
  s.player.forward(fwd);
  if (t.kind === 'hand') {
    const h = s.sim.level.ray(e, fwd, 3.2, 0xffff_fffb);
    if (!h) return;
    const o = ownerOf(h.handle), local = new Vector3();
    grabDist = clamp(h.t, 1, 3);
    if (o) s.sim.grab = { who: ACTOR.get(o.rag)!, part: o.part, prop: null, local: o.rag.toLocal(o.part, h.point, local), to: h.point.clone() };
    else if (h.prop) {
      const p = h.prop.body.translation(), q = h.prop.body.rotation();
      local.copy(h.point).sub(tmp.set(p.x, p.y, p.z)).applyQuaternion(s.gfx.camera.quaternion.clone().set(-q.x, -q.y, -q.z, q.w));
      s.sim.grab = { who: null, part: 0, prop: h.prop, local, to: h.point.clone() };
      h.prop.body.wakeUp();
    }
  } else if (t.kind === 'knife') {
    if (melee < 0) (melee = 0, struck = false);
  } else if (t.kind === 'grenade') {
    if (throwT < 0) (throwT = 0, gun.grenadePin());
  } else if (t.kind === 'aid') aid(false);
  else if (t.kind === 'place') put();
}
function aid(full: boolean): void {
  const a = S!.aimed(2.8);
  if (!a) return ui.toast('Go closer', 1);
  a.heal(full);
  S!.bleed.forget(a);
  if (full) S!.views.get(a)?.clean();
  snd.play('cloth', a.rag.p[0]!, 0.9);
  ui.toast(full ? `${S!.names.get(a)} is well again` : 'Wounds dressed', 1.2);
}
function put(): void {
  const s = S!, h = s.sim.level.ray(s.player.eye, s.player.forward(fwd), 9);
  if (!h || h.normal.y < 0.6) return ui.toast('No room there', 1);
  if (choice.prop) {
    const p = s.sim.level.addProp(choice.prop, at.copy(h.point).setY(h.point.y + 0.45), s.player.yaw);
    if (!p) ui.toast('That is as much as fits', 1.4);
    return;
  }
  if (s.sim.people.length >= s.limit) return ui.toast(`${s.limit} people is as many as fit`, 1.6);
  if (h.point.distanceTo(s.player.pos) < 1 || s.sim.people.some((p) => p.rag.p[0]!.distanceTo(tmp.copy(h.point).setY(h.point.y + 0.9)) < 0.75) || s.sim.level.free(tmp.copy(h.point).setY(h.point.y + 0.3), UP, 1.7) < 1.65) return ui.toast('No room there', 1);
  const who = choice.person;
  void s.spawn({ who, at: h.point.clone(), yaw: Math.atan2(s.player.pos.x - h.point.x, s.player.pos.z - h.point.z) });
}
const UP = new Vector3(0, 1, 0);

// ───────── input ─────────

const canvas = gfx.renderer.domElement;
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== canvas && !ui.picking && !auto) pause();
});
window.addEventListener('mousemove', (e) => {
  if (phase !== 'play' || !S || (!auto && document.pointerLockElement !== canvas)) return;
  const k = (0.0021 * settings.sens * gfx.camera.fov) / 72;
  S.player.look(e.movementX * k, e.movementY * k);
});
window.addEventListener('mousedown', (e) => {
  if (phase !== 'play' || !S || ui.picking || S.over) return;
  if (!auto && document.pointerLockElement !== canvas) return lock();
  if (e.button === 0) {
    lmb = true;
    press();
  } else if (e.button === 2) {
    rmb = true;
    const t = TOOLS[tool]!;
    if (t.kind === 'aid') aid(true);
    else if (t.kind === 'hand' || t.kind === 'grenade' || t.kind === 'place') {
      drop();
      S.player.forward(fwd);
      const r = S.sim.shove(S.player.eye, fwd, 46, 1.7);
      kickP -= 0.02;
      snd.play('cloth', null, r ? 0.9 : 0.5, { key: 'arm', gap: 0.2 });
    }
  }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) (lmb = false, drop());
  else if (e.button === 2) rmb = false;
});
window.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('wheel', (e) => {
  if (phase !== 'play' || !S || ui.picking) return;
  if (S.sim.grab) grabDist = clamp(grabDist - Math.sign(e.deltaY) * 0.2, 0.9, 3.4);
  else select(tool + (e.deltaY > 0 ? 1 : -1));
}, { passive: true });
window.addEventListener('keydown', (e) => {
  if (phase === 'pause' && e.code === 'Escape' && ui.screen === 'pause') return resume();
  if (phase !== 'play' || !S) return;
  if (ui.picking) {
    if (e.code === 'KeyQ' || e.code === 'Escape') (ui.openPick(false), lock());
    return;
  }
  if (['Space', 'Tab', 'Backspace', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
  S.player.keys.add(e.code);
  if (e.repeat) return;
  const dig = /^Digit(\d)$/.exec(e.code), free = S.mode === 'free';
  if (dig) return select((Number(dig[1]) + 9) % 10);
  switch (e.code) {
    case 'Escape': pause(); break;
    case 'KeyR': startReload(); break;
    case 'KeyT':
      timeScale = timeScale === 1 ? 0.2 : 1;
      snd.time(timeScale);
      break;
    case 'KeyF': frozen = !frozen; break;
    case 'KeyX':
      S.clean();
      ui.toast('Cleaned up', 1);
      break;
    case 'KeyH':
      ui.hidden = !ui.hidden;
      ui.playing(true);
      break;
    case 'KeyP': showFps = !showFps; break;
    case 'KeyL': void start(); break;
    case 'KeyV':
      if (free) S.player.fly = !S.player.fly;
      break;
    case 'KeyQ':
      if (!free) break;
      drop();
      ui.openPick(true);
      if (document.pointerLockElement) document.exitPointerLock();
      break;
    case 'KeyN':
      if (free) void S.spawn().then((a) => ui.toast(a ? `${S!.names.get(a)} has come in` : S!.sim.people.length >= S!.limit ? `${S!.limit} people is as many as fit` : 'No free spot', 1.4));
      break;
    case 'Backspace': {
      const a = S.aimed();
      if (a && free) S.remove(a);
      break;
    }
    default:
  }
});
window.addEventListener('keyup', (e) => S?.player.keys.delete(e.code));
window.addEventListener('blur', () => S?.player.keys.clear());
window.addEventListener('resize', () => (gfx.resize(), view()));

// ───────── frame ─────────

const cam: PerspectiveCamera = gfx.camera;
cam.rotation.order = 'YXZ';
function aimMenu(t: number): void {
  const m = S!.place.data.marks, f = new Vector3(...m.first![0]!), st = new Vector3(...m.start![0]!).sub(f).setY(0).normalize();
  const a = Math.atan2(st.x, st.z) + 0.16 * Math.sin(t * 0.09);
  cam.position.set(f.x + Math.sin(a) * 2.7, f.y + 1.5, f.z + Math.cos(a) * 2.7);
  // The sign hangs on the left, so the person stands right of the middle.
  cam.rotation.set(-0.1, a + 0.27, 0);
  cam.fov = 48;
  cam.updateProjectionMatrix();
}
const STATUS: Record<string, string> = { steady: 'Steady', shaken: 'Shaken', hurt: 'Hurt', 'badly hurt': 'Badly hurt', unresponsive: 'Not responding' };
/** Tests can put the camera anywhere. */
let view3: ((c: PerspectiveCamera) => void) | null = null;
/** Test mode: time moves only through `advance`, in exact sixtieths. */
let manual = false, draw = true;
function advance(sec: number): void {
  manual = true;
  const n = Math.max(1, Math.round(sec * 60));
  for (let i = 0; i < n; i++) {
    draw = i === n - 1;
    step(1 / 60);
  }
  draw = true;
}
let last = performance.now(), clock = 0, whoT = 0, whoS = '';

function frame(now: number): void {
  requestAnimationFrame(frame);
  const rdt = Math.min(0.1, (now - last) / 1000);
  stats.list.push(now - last);
  if (stats.list.length > 600) stats.list.shift();
  last = now;
  if (!S || phase === 'busy' || manual) return;
  step(rdt);
}
function step(rdt: number): void {
  const s = S!, t0 = performance.now(), p = s.player, t = TOOLS[tool]!;
  let over: { scene: typeof s.place.scene; camera: PerspectiveCamera } | null = null;
  if (phase === 'menu') {
    menuT += rdt;
    aimMenu(menuT);
    p.eye.copy(cam.position);
    s.update(rdt, rdt);
  } else {
    const gdt = phase === 'play' && !frozen ? rdt * timeScale : 0;
    if (phase === 'play') {
      clock += rdt;
      const slow = s.over ? 0 : (1 - 0.35 * ads) * (s.sim.grab ? 0.7 : 1);
      p.update(rdt, slow);
      hands(rdt, gdt);
    }
    // Recoil climbs, then most of it settles back.
    const up = kickP * damp(22, rdt), side = kickY * damp(22, rdt);
    p.pitch = clamp(p.pitch + up, -1.5, 1.5);
    p.yaw += side;
    kickP -= up;
    kickY -= side;
    heat = Math.max(0, heat - rdt * 1.6);
    shake = Math.max(0, shake - rdt * 1.8);
    const sway = settings.sway ? 1 : 0, w = p.stride * 4.03;
    cam.position.copy(p.eye);
    if (!sway && !p.fly) cam.position.y = p.eye.y;
    cam.rotation.set(p.pitch + Math.sin(clock * 47) * shake * 0.012, p.yaw + Math.sin(clock * 39) * shake * 0.012, sway * (Math.sin(w) * 0.0022 * Math.min(1, p.speed / 3) + Math.sin(clock * 43) * shake * 0.01));
    const d = t.weapon ? defOf(t) : null, zoom = d ? 1 + (d.zoom - 1) * ads : 1, fov = (Math.atan(Math.tan((settings.fov * Math.PI) / 360) / zoom) * 360) / Math.PI;
    if (Math.abs(cam.fov - fov) > 0.01) (cam.fov = fov, cam.updateProjectionMatrix());
    cam.updateMatrixWorld();
    s.update(phase === 'play' ? rdt : 0, gdt);
    if (vm && (t.weapon || t.kind === 'knife' || t.kind === 'grenade') && !p.fly) {
      vm.update(phase === 'play' ? rdt : 0, { adsT: ads, speed: p.speed, sprint: p.sprinting && p.speed > 4 && ads < 0.1, grounded: p.grounded, crouch: p.crouch > 0.5, slide: false, reload: reload >= 0 ? reload : -1, swap: t.weapon ? swap : 1, melee: t.kind === 'knife' ? Math.max(0.0001, melee) : -1, cooking: t.kind === 'grenade' && throwT < 0.25, lookDX: p.lookDX, lookDY: p.lookDY, empty: mags[tool] === 0, dry: mags[tool] === 0 });
      if (t.weapon || t.kind === 'knife' || throwT < 0.25) over = { scene: vm.scene, camera: vm.camera };
    }
    p.lookDX = p.lookDY = 0;
    light();
    gfx.hurt = p.hurt;
    if (s.over && phase === 'play') {
      gfx.fade = Math.max(0.25, gfx.fade - rdt * 0.6);
      if (gfx.fade <= 0.26) {
        phase = 'pause';
        ui.playing(false);
        ui.result = `You held out until wave ${s.wave} and stopped ${s.stopped}.`;
        ui.show('over');
        if (document.pointerLockElement) document.exitPointerLock();
      }
    } else if (phase === 'play') gfx.fade = Math.min(1, gfx.fade + rdt * 2);
  }
  const t1 = performance.now();
  gfx.exposure = s.place.data.rig.exposure;
  if (view3) {
    view3(cam);
    over = null;
  }
  if (draw) gfx.render(s.place.scene, over, s.place.air);
  stats.sim += (s.sim.cost - stats.sim) * 0.08;
  stats.cpu += (performance.now() - t0 - stats.cpu) * 0.08;
  void t1;
  overlay(rdt);
}
function hands(rdt: number, gdt: number): void {
  const s = S!, p = s.player, t = TOOLS[tool]!;
  swap = Math.max(0, swap - rdt * 3.2);
  ads += ((t.weapon && rmb && reload < 0 && !p.sprinting ? 1 : 0) - ads) * damp(t.weapon ? 3.4 / defOf(t).ads : 12, rdt);
  if (ads < 0.002) ads = 0;
  if (reload >= 0 && (reload += rdt / reloadLen) >= 1) {
    reload = -1;
    mags[tool] = defOf(t).mag;
  }
  if (t.weapon && lmb && !s.over) shoot(clock);
  if (s.sim.grab) {
    s.sim.grab.to.copy(p.eye).addScaledVector(p.forward(fwd), grabDist);
    // Out of reach: the grip opens.
    const g = s.sim.grab, q = g.who ? g.who.rag.p[g.part]! : tmp.copy(g.prop!.body.translation() as Vector3);
    if (q.distanceTo(p.eye) > 4.4) drop();
  }
  if (melee >= 0) {
    melee += rdt * 2.6;
    if (melee > 0.32 && !struck) {
      struck = true;
      const hit = s.sim.shove(p.eye, p.forward(fwd), 9, 1.75, 'blade');
      gun.knife(!!hit && 'rag' in hit);
    }
    if (melee >= 1) melee = -1;
  }
  if (throwT >= 0) {
    const was = throwT;
    throwT += rdt;
    if (was < 0.25 && throwT >= 0.25) {
      p.forward(fwd);
      if (!s.throwGrenade(tmp.copy(p.eye).addScaledVector(fwd, 0.55), fwd)) ui.toast('Wait for the last one', 1);
    }
    if (throwT > 0.9) throwT = -1;
  }
  void gdt;
}
/** The weapon is lit like the spot the player stands in. */
const sh = Array.from({ length: 9 }, () => new Vector3()), sun = new Vector3();
let sunT = 0, lit = 0;
function light(): void {
  if (!vm || !S) return;
  const r = S.place.data.rig;
  sun.set(...r.sun.dir);
  if ((sunT -= 1) < 0) {
    sunT = 8;
    lit = S.sim.level.free(S.player.eye, sun, 30) > 28 ? 1 : 0;
    S.place.sample(S.player.eye, sh);
  }
  const amb = clamp((sh[0]!.x + sh[0]!.y + sh[0]!.z) * 0.3, 0.12, 1.4);
  sun.transformDirection(cam.matrixWorldInverse);
  vm.setLight(sun, lit, S.place.sun.color, amb);
}
function overlay(rdt: number): void {
  const s = S!, t = TOOLS[tool]!;
  if (phase !== 'play') return;
  if ((whoT -= rdt) < 0) {
    whoT = 0.12;
    const a = s.aimed(9);
    whoS = a && !a.infected && !(ads > 0.5) ? `${s.names.get(a)}<small>${STATUS[a.cond.status]}</small>` : '';
  }
  const l = [...stats.list].sort((a, b) => a - b), mid = l[Math.floor(l.length / 2)] ?? 16;
  ui.update(rdt, {
    name: t.kind === 'place' ? (choice.prop ? `Place: ${choice.prop}` : 'Place: person') : t.name,
    ammo: t.weapon ? (reload >= 0 ? '…' : String(mags[tool])) : '',
    hint: t.hint,
    who: whoS,
    state: frozen ? 'Frozen' : timeScale < 1 ? 'Slow motion' : s.player.fly ? 'Free camera' : '',
    spread: t.weapon ? (1 - ads) * (0.25 + 0.6 * heat + Math.min(0.4, s.player.speed * 0.08)) * (t.weapon === 'r725' ? 2.4 : 1) : 0,
    scope: !!vm?.scoped && !!t.weapon,
    wave: s.mode === 'night' && s.wave ? `Wave ${s.wave}` : '',
    hp: s.player.hp,
    fps: showFps ? `${(1000 / mid).toFixed(0)} fps\n${stats.cpu.toFixed(1)} ms work\n${gfx.gpuMs.toFixed(1)} ms picture` : '',
  });
}

async function boot(): Promise<void> {
  ui.loading(0.02, 'Unlocking the works');
  await RAPIER.init();
  const [meta, bin] = await Promise.all([fetch(`${ASSETS}motion.json`).then((r) => r.json() as Promise<MotionMeta>), fetch(`${ASSETS}motion.bin`).then((r) => r.arrayBuffer()), ...['arms', 'att-frag', 'att-knife', ...TOOLS.filter((t) => t.weapon).map((t) => defOf(t).model)].map((n) => loadFps(n).catch(() => undefined))]);
  lib = new MotionLib(meta, bin);
  gfx.setQuality(settings.quality);
  pictures.half = settings.quality === 'low';
  vm = new ViewModel(0);
  vm.setWeapon(defOf(TOOLS[1]!), NO_ATTACHMENTS, 'none');
  view();
  // For the test scripts in tools/.
  (window as unknown as { __bw: unknown }).__bw = { get session() { return S; }, get phase() { return phase; }, gfx, snd, gun, vm, ui, settings, stats, select, start, toMenu, step, advance, press, apply, Vector3, set manual(v: boolean) { manual = v; }, set view(f: typeof view3) { view3 = f; }, get tool() { return tool; }, set time(k: number) { timeScale = k; }, set hold(v: boolean) { lmb = v; }, set aim(v: boolean) { rmb = v; }, set frozen(v: boolean) { frozen = v; }, mags };
  await toMenu();
  requestAnimationFrame(frame);
  if (auto) await start();
}
boot().catch((e: unknown) => {
  console.error(e);
  ui.loading(0, 'Something went wrong while loading. Reload the page to try again.');
});
