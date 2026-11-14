/**
 * Other players in a realm: a blocky person (shirt colour picked from their player id) with a name
 * tag, the item in their hand and walk / swing / sneak / sleep poses. Rendered straight into the
 * scene — avatars are not entities, so mobs never collide with or ignore them by accident.
 */
import * as T from 'three';
import { MODELS, buildModel, itemGeometry, skinTexture, type PartSpec } from '../render/models';
import type { Renderer } from '../render/renderer';
import type { World } from '../world';
import type { BhPose } from './protocol';

const SHIRTS = [0x3f76e4, 0xd64541, 0x3aa655, 0xe8a530, 0x8a4fd1, 0x2fb5b5, 0xe06aa8, 0x5b5b66];
const HAIR = [0x3b2414, 0x6b4423, 0x1d1d1d, 0xc99a4b, 0x8c3b1e, 0x2b1a10];
const SKIN = [0xc98d6a, 0xe0ac85, 0x9c6a48, 0x6e4a33, 0xf0c4a0];
function spec(shirt: number, hair: number, skin: number): PartSpec[] {
  const dark = (c: number, f = 0.85): number => (Math.floor(((c >> 16) & 255) * f) << 16) | (Math.floor(((c >> 8) & 255) * f) << 8) | Math.floor((c & 255) * f);
  return [
    { name: 'body', size: [8, 12, 4], at: [-4, 12, -2], pal: [shirt, dark(shirt, 0.92), shirt], paint: (f, w, h, set) => { if (f !== 'top' && f !== 'bottom') for (let x = 0; x < w; x++) set(x, h - 1, 0x3a3a52); } },
    { name: 'head', size: [8, 8, 8], at: [-4, 24, -4], pivot: [0, 24, 0], pal: [skin, dark(skin, 0.95)], paint: (f, w, h, set) => {
      for (let x = 0; x < w; x++) { set(x, 0, hair); if (f !== 'front') set(x, 1, hair); }
      if (f === 'top') for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, hair);
      if (f === 'back') for (let y = 0; y < 4; y++) for (let x = 0; x < w; x++) set(x, y, hair);
      if (f === 'front') { set(1, 4, 0xffffff); set(2, 4, 0x2a3d8f); set(5, 4, 0x2a3d8f); set(6, 4, 0xffffff); for (let x = 3; x < 5; x++) set(x, 6, dark(skin, 0.7)); }
    } },
    { name: 'armL', size: [4, 12, 4], at: [-8, 12, -2], pivot: [-6, 22, 0], pal: [skin, dark(skin, 0.95)], paint: (f, w, _h, set) => { if (f !== 'top' && f !== 'bottom') for (let y = 0; y < 4; y++) for (let x = 0; x < w; x++) set(x, y, shirt); if (f === 'top') for (let y = 0; y < 4; y++) for (let x = 0; x < w; x++) set(x, y, shirt); } },
    { name: 'armR', size: [4, 12, 4], at: [4, 12, -2], pivot: [6, 22, 0], pal: [skin, dark(skin, 0.95)], paint: (f, w, _h, set) => { if (f !== 'top' && f !== 'bottom') for (let y = 0; y < 4; y++) for (let x = 0; x < w; x++) set(x, y, shirt); if (f === 'top') for (let y = 0; y < 4; y++) for (let x = 0; x < w; x++) set(x, y, shirt); } },
    { name: 'leg0', size: [4, 12, 4], at: [-4, 0, -2], pivot: [-2, 12, 0], pal: [0x34406e, 0x2e3963, 0x38457a], paint: (f, w, h, set) => { if (f !== 'top') for (let x = 0; x < w; x++) { set(x, h - 1, 0x40332a); set(x, h - 2, 0x40332a); } } },
    { name: 'leg1', size: [4, 12, 4], at: [0, 0, -2], pivot: [2, 12, 0], pal: [0x34406e, 0x2e3963, 0x38457a], paint: (f, w, h, set) => { if (f !== 'top') for (let x = 0; x < w; x++) { set(x, h - 1, 0x40332a); set(x, h - 2, 0x40332a); } } },
  ];
}
const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
/** Look for a player id: one of a few dozen shirt/hair/skin combinations (built once each). */
function skinKey(pid: string): string {
  const h = hash(pid), key = `player.${h % SHIRTS.length}_${(h >>> 8) % HAIR.length}_${(h >>> 16) % SKIN.length}`;
  if (!MODELS[key]) MODELS[key] = spec(SHIRTS[h % SHIRTS.length], HAIR[(h >>> 8) % HAIR.length], SKIN[(h >>> 16) % SKIN.length]);
  return key;
}

function nameTag(text: string): T.Sprite {
  const c = document.createElement('canvas'), g = c.getContext('2d')!; g.font = '30px monospace';
  const w = Math.ceil(g.measureText(text).width) + 18; c.width = w; c.height = 42;
  g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(0, 0, w, 42); g.font = '30px monospace'; g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(text, 9, 22);
  const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace;
  const s = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false, transparent: true })); s.scale.set((w / 42) * 0.28, 0.28, 1); s.renderOrder = 10;
  return s;
}
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class Avatar {
  root = new T.Group(); private model: T.Group; private P: Record<string, T.Mesh>; private mat: T.ShaderMaterial; private tag: T.Sprite;
  private heldMesh?: T.Mesh; private heldId: string | null = null; private heldMat: T.ShaderMaterial;
  pose: BhPose | null = null;
  /** Smoothed position / body yaw, previous for interpolation. */
  x = 0; y = 0; z = 0; px = 0; py = 0; pz = 0; yaw = 0; bodyYaw = 0; pitch = 0; private walk = 0; private amt = 0; private swingT = 0; hurt = 0;
  constructor(r: Renderer, public pid: string, public name: string) {
    this.mat = r.makeEntityMaterial(skinTexture); this.heldMat = r.makeObjectMaterial();
    const m = buildModel(skinKey(pid), this.mat); this.model = m.group; this.P = m.parts;
    this.tag = nameTag(name); this.tag.position.y = 2.15;
    this.root.add(this.model, this.tag); r.scene.add(this.root);
  }
  rename(name: string, r: Renderer): void { if (name === this.name) return; this.name = name; this.root.remove(this.tag); this.tag.material.map?.dispose(); this.tag.material.dispose(); this.tag = nameTag(name); this.tag.position.y = 2.15; this.root.add(this.tag); void r; }
  /** A new pose from the network. Big jumps (respawn, teleport) snap. */
  set(p: BhPose): void {
    const first = !this.pose; this.pose = p;
    if (first || Math.hypot(p.x - this.x, p.y - this.y, p.z - this.z) > 10) { this.x = this.px = p.x; this.y = this.py = p.y; this.z = this.pz = p.z; this.yaw = this.bodyYaw = p.yaw; }
    if (p.flags & 16) this.swingT = 6;
    if (p.held !== this.heldId) this.hold(p.held);
  }
  private hold(id: string | null): void {
    this.heldId = id; this.heldMesh?.removeFromParent(); this.heldMesh = undefined;
    if (!id) return;
    try {
      const { geo, flat } = itemGeometry(id), m = new T.Mesh(geo, this.heldMat);
      const s = flat ? 0.75 : 0.38; m.scale.setScalar(s);
      if (flat) { m.rotation.set(0, -Math.PI / 2, -Math.PI / 4); m.position.set(0, -10 / 16, 0.2); } else m.position.set(0, -10 / 16, 0.12);
      this.P.armR.add(m); this.heldMesh = m;
    } catch { /* unknown item */ }
  }
  /** 20 Hz: glide toward the latest pose. */
  tick(): void {
    const p = this.pose; if (!p) return;
    this.px = this.x; this.py = this.y; this.pz = this.z;
    this.x += (p.x - this.x) * 0.5; this.y += (p.y - this.y) * 0.5; this.z += (p.z - this.z) * 0.5;
    this.yaw += wrap(p.yaw - this.yaw) * 0.5; this.pitch += (p.pitch - this.pitch) * 0.5;
    const moved = Math.hypot(this.x - this.px, this.z - this.pz);
    this.amt += (Math.min(1, moved * 5) - this.amt) * 0.4; this.walk += moved * 2.2;
    // The body turns only once the head is far off (or while walking), like Java.
    const d = wrap(this.yaw - this.bodyYaw); if (moved > 0.02) this.bodyYaw += d * 0.3; else if (Math.abs(d) > 0.9) this.bodyYaw += d - Math.sign(d) * 0.9;
    if (this.swingT > 0) this.swingT--; if (this.hurt > 0) this.hurt--;
  }
  render(a: number, w: World): void {
    const p = this.pose; this.root.visible = !!p && !!(p.flags & 1);
    if (!p || !this.root.visible) return;
    const x = this.px + (this.x - this.px) * a, y = this.py + (this.y - this.py) * a, z = this.pz + (this.z - this.pz) * a, P = this.P;
    const sneak = !!(p.flags & 4), sleeping = !!(p.flags & 32), riding = !!(p.flags & 128);
    this.root.position.set(x, y - (sneak ? 0.12 : 0), z);
    this.model.rotation.set(sleeping ? -Math.PI / 2 : 0, this.bodyYaw + Math.PI, 0);
    this.model.position.set(0, sleeping ? 0.25 : 0, 0);
    const c = Math.sin(this.walk) * 0.9 * this.amt;
    P.leg0.rotation.x = c; P.leg1.rotation.x = -c; P.armL.rotation.x = -c * 0.8; P.leg0.rotation.z = P.leg1.rotation.z = 0;
    // Sitting on a mount: legs forward and apart.
    if (riding) { P.leg0.rotation.x = P.leg1.rotation.x = -1.4; P.leg0.rotation.z = 0.2; P.leg1.rotation.z = -0.2; P.armL.rotation.x = -0.4; }
    const sw = this.swingT > 0 ? Math.sin(((6 - this.swingT + a) / 6) * Math.PI) : 0;
    P.armR.rotation.x = c * 0.8 - sw * 1.6 - (this.heldId ? 0.15 : 0); P.armR.rotation.z = sw * 0.3;
    P.body.rotation.x = sneak ? 0.45 : 0; P.head.position.z = sneak ? 0.2 : 0;
    P.head.rotation.set(-this.pitch, wrap(this.yaw - this.bodyYaw), 0);
    this.tag.visible = !sneak; this.tag.position.y = sleeping ? 0.8 : 2.15;
    if (riding) { this.model.position.y = -0.55; this.tag.position.y = 1.6; }
    const fx = Math.floor(x), fy = Math.floor(y + 1.2), fz = Math.floor(z), s = w.sky(fx, fy, fz) / 15, bl = w.blockLight(fx, fy, fz) / 15;
    this.mat.uniforms.uLightOv.value.set(s, bl); this.heldMat.uniforms.uLightOv.value.set(s, bl, 0);
    this.mat.uniforms.uFlash.value.set(1, 0.1, 0.1, this.hurt > 0 ? 0.5 : 0);
  }
  dispose(): void {
    this.root.removeFromParent(); this.mat.dispose(); this.heldMat.dispose(); this.tag.material.map?.dispose(); this.tag.material.dispose();
  }
}
