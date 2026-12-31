import * as THREE from 'three';
import { GRADES } from '../sim/config';
import type { Loot } from '../sim/game';
import { Game, type Player } from '../sim/game';
import { Actor, lootModel, skinOf } from './people';
import { kitMesh, studio } from './scene';

/** Small pictures for the screen, photographed from the game's own models the first time each is needed. */
const W = 256, H = 160, seen = new Map<string, string>();
let booth: { s: THREE.Scene; cam: THREE.OrthographicCamera; face: THREE.PerspectiveCamera; rt: THREE.WebGLRenderTarget; r: THREE.WebGLRenderer } | null = null;
function open(r: THREE.WebGLRenderer) {
  if (booth) return booth;
  const s = new THREE.Scene(), key = new THREE.DirectionalLight(0xfff0dc, 4.2), rim = new THREE.DirectionalLight(0x9fd6e6, 2.6);
  s.environment = studio(r).env;
  s.environmentIntensity = 1.5;
  key.position.set(2, 4, 5);
  rim.position.set(-4, 2, -3);
  s.add(key, rim);
  return (booth = { s, r, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 20), face: new THREE.PerspectiveCamera(20, 1, 0.1, 20), rt: new THREE.WebGLRenderTarget(W, H, { samples: 4 }) });
}
function snap(o: THREE.Object3D, cam: THREE.Camera, w: number, h: number): string {
  const { s, r, rt } = booth!, was = r.getRenderTarget(), a = r.getClearAlpha(), c = r.getClearColor(new THREE.Color()).clone(), px = new Uint8Array(w * h * 4), cv = document.createElement('canvas'), x = cv.getContext('2d')!;
  rt.setSize(w, h);
  s.add(o);
  r.setRenderTarget(rt);
  r.setClearColor(0, 0);
  r.clear();
  r.render(s, cam);
  r.readRenderTargetPixels(rt, 0, 0, w, h, px);
  r.setRenderTarget(was);
  r.setClearColor(c, a);
  s.remove(o);
  cv.width = w; cv.height = h;
  const d = x.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const f = ((h - 1 - j) * w + i) * 4, t = (j * w + i) * 4, al = px[f + 3]! / 255;
    for (let k = 0; k < 3; k++) d.data[t + k] = al ? 255 * Math.min(1, (px[f + k]! / 255 / al) * 1.05) ** (1 / 2.2) : 0;
    d.data[t + 3] = px[f + 3]!;
  }
  x.putImageData(d, 0, 0);
  return cv.toDataURL();
}
/** A gun, cure, or (null) the Salvage Hook, seen from its side. */
export function itemPicture(r: THREE.WebGLRenderer, l: Loot | null): string {
  const k = l ? `${l.k}-${l.id}` : 'hook';
  let p = seen.get(k);
  if (p) return p;
  const b = open(r), o = new THREE.Group(), m = l ? lootModel(l) : kitMesh('hook');
  if (!l) m.rotation.set(0.7, Math.PI / 2, 0, 'YXZ'); else if (l.k === 'gun') m.rotation.set(0.16, Math.PI / 2 + 0.22, 0); else m.rotation.set(0.12, 0.5, 0);
  o.add(m);
  if (l?.k === 'gun') o.rotation.z = 0.16;
  o.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(o), c = box.getCenter(new THREE.Vector3()), q = box.getSize(new THREE.Vector3()), half = Math.max(q.x / 2, ((q.y / 2) * W) / H) * 1.06;
  Object.assign(b.cam, { left: -half, right: half, top: (half * H) / W, bottom: (-half * H) / W });
  b.cam.position.set(c.x, c.y, c.z + 8);
  b.cam.updateProjectionMatrix();
  seen.set(k, (p = snap(o, b.cam, W, H)));
  return p;
}
let model: Player | null = null;
/** Someone's face and shoulders, three-quarter on. */
export function portrait(r: THREE.WebGLRenderer, skin: number): string {
  const n = skinOf(skin).name;
  let p = seen.get(n);
  if (p) return p;
  const b = open(r), a = new Actor(skinOf(skin));
  model ??= Object.assign(new Game(1, []).players[0]!, { mode: 'ground', onFloor: true, vx: 0, vz: 0, slot: 0, bot: null });
  for (let i = 0; i < 12; i++) a.update(model, { x: 0, y: 0, z: 0, yaw: Math.PI + 0.42, pitch: 0 }, 0.05, 0);
  b.face.position.set(0.03, 1.66, 1.75);
  b.face.lookAt(0.03, 1.585, 0);
  seen.set(n, (p = snap(a.root, b.face, 144, 144)));
  a.dispose();
  return p;
}
export const gradeColor = (g: number) => GRADES[g]!.color;
