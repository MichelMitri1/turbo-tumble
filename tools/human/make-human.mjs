// Builds Bloodwork's human GLB from the MakeHuman / MPFB2 CC0 assets (base mesh, macro targets,
// "game_engine" rig + weights): https://github.com/makehumancommunity/mpfb2 (src/mpfb/data, CC0).
//
//   node tools/human/make-human.mjs <mpfb data dir> [male|female] [out.glb] --assets <packs dir> [--work dir]
//
// --assets: the MakeHuman CC0 asset packs, unzipped into one folder (static.makehumancommunity.org/
// assets/assetpacks.html: makehuman_system_assets, skins01, skins02, eyebrows01, eyelashes01). With it
// the body gets a designed face/build, haircuts, brows and lashes (fitted .mhclo proxies), and the
// Blender pass (tools/human/blender-finish.py, run headless) bakes AO into the skin textures and writes
// client/public/assets/bloodwork/human/*.webp. HAIR=short04,short02 overrides the haircuts.
//
// The result is a drop-in Bloodwork template: the realistic MakeHuman body (one continuous skinned
// mesh, face, fingers, eyes) skinned to a copy of the Velora "casual" skeleton — same bone names,
// hierarchy and rest orientations, so the shared Velora clips (Idle/Walk/Run…) drive it — with the
// joints moved to where MakeHuman's joints are. Limbs whose rest direction differs (MakeHuman's
// arms/legs vs the casual A-pose) are bound in MakeHuman's pose and rest in the casual one.
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import * as THREE from 'three';
import { readGlb, worldMats } from './casual-joints.mjs';

const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(n); if (i < 0) return undefined; const v = argv[i + 1]; argv.splice(i, 2); return v; };
// --assets: extracted MakeHuman CC0 asset packs (system assets, skins, eyebrows, eyelashes) — hair,
// brows, lashes and skin textures. --work: scratch dir for the Blender pass (tools/human/blender-finish.py).
const ASSETS = flag('--assets');
const WORK = flag('--work') ?? path.join(os.tmpdir(), 'bw-human');
const BLENDER = flag('--blender') ?? '/Applications/Blender.app/Contents/MacOS/Blender';
const DATA = argv[0];
const SEX = argv[1] ?? 'male';
const OUT = argv[2] ?? `client/public/assets/bloodwork/human-${SEX}.glb`;
if (!DATA) throw new Error('usage: make-human.mjs <mpfb data dir> [male|female] [out]');
const D = (...p) => path.join(DATA, ...p);

// ───────────── base mesh ─────────────
const obj = fs.readFileSync(D('3dobjs', 'base.obj'), 'utf8').split('\n');
const V = [], VT = [], faces = [];
let group = '';
for (const l of obj) {
  if (l.startsWith('v ')) V.push(l.split(/\s+/).slice(1, 4).map(Number));
  else if (l.startsWith('vt ')) VT.push(l.split(/\s+/).slice(1, 3).map(Number));
  else if (l.startsWith('g ')) group = l.slice(2).trim();
  else if (l.startsWith('f ')) faces.push({ g: group, v: l.split(/\s+/).slice(1).filter(Boolean).map((t) => t.split('/').map((x) => Number(x) - 1)) });
}
const groupsJson = JSON.parse(fs.readFileSync(D('mesh_metadata', 'basemesh_vertex_groups.json'), 'utf8'));
const vg = (name) => { const out = []; for (const [a, b] of groupsJson[name]) for (let i = a; i <= b; i++) out.push(i); return out; };

// ───────────── macro targets (young adult, average build, mixed ancestry) ─────────────
const pos = V.map((p) => p.slice());
const apply = (file, w, dir = 'macrodetails') => {
  if (w <= 0) return;
  const f = D('targets', dir, file);
  if (!fs.existsSync(f)) { console.warn('missing target', file); return; }
  for (const l of zlib.gunzipSync(fs.readFileSync(f)).toString().split('\n')) {
    const t = l.trim().split(/\s+/);
    if (t.length < 4) continue;
    const i = Number(t[0]);
    pos[i][0] += w * Number(t[1]); pos[i][1] += w * Number(t[2]); pos[i][2] += w * Number(t[3]);
  }
};
const g = SEX === 'female' ? 'female' : 'male';
for (const [race, k] of [['caucasian', 0.6], ['african', 0.2], ['asian', 0.2]]) apply(`${race}-${g}-young.target.gz`, k);
const muscle = SEX === 'female' ? 0.5 : 0.62; // a little fitter than average
const mHi = (muscle - 0.5) / 0.5;
apply(`universal-${g}-young-averagemuscle-averageweight.target.gz`, 1 - mHi);
apply(`universal-${g}-young-maxmuscle-averageweight.target.gz`, mHi);
apply(`proportions/${g}-young-averagemuscle-averageweight-idealproportions.target.gz`, 0.5 * (1 - mHi));
apply(`proportions/${g}-young-maxmuscle-averageweight-idealproportions.target.gz`, 0.5 * mHi);
// A designed face and build (not the bland average): a defined jaw, cheekbones and brow on him, a softer
// oval face, fuller lips and a narrower waist on her. Folder/target → weight; l-/r- targets both sides.
const SHAPE = SEX === 'female'
  ? { 'head/head-oval': 0.35, 'chin/chin-width-decr': 0.2, 'chin/chin-prominent-incr': 0.1, 'cheek/@-cheek-bones-incr': 0.35, 'cheek/@-cheek-volume-decr': 0.15,
      'nose/nose-scale-horiz-decr': 0.2, 'nose/nose-point-width-decr': 0.25, 'nose/nose-point-up': 0.15, 'nose/nose-volume-decr': 0.15,
      'mouth/mouth-upperlip-volume-incr': 0.35, 'mouth/mouth-lowerlip-volume-incr': 0.35, 'mouth/mouth-cupidsbow-incr': 0.3, 'mouth/mouth-angles-up': 0.1,
      'eyes/@-eye-scale-incr': 0.15, 'eyes/@-eye-corner2-up': 0.15, 'eyebrows/eyebrows-angle-up': 0.2, 'neck/neck-scale-horiz-decr': 0.15,
      'torso/measure-waist-circ-decr': 0.35, 'torso/measure-shoulder-dist-decr': 0.1, 'hip/hip-scale-horiz-incr': 0.1 }
  : { 'head/head-square': 0.3, 'chin/chin-width-incr': 0.3, 'chin/chin-prominent-incr': 0.3, 'chin/chin-bones-incr': 0.35, 'chin/chin-height-incr': 0.1,
      'cheek/@-cheek-bones-incr': 0.4, 'cheek/@-cheek-volume-decr': 0.25, 'eyebrows/eyebrows-trans-down': 0.25, 'eyebrows/eyebrows-trans-forward': 0.25,
      'eyes/@-eye-height2-decr': 0.15, 'nose/nose-point-width-decr': 0.15, 'nose/nose-width1-incr': 0.1, 'nose/nose-hump-incr': 0.15,
      'mouth/mouth-lowerlip-volume-incr': 0.15, 'mouth/mouth-scale-horiz-incr': 0.05, 'neck/neck-scale-horiz-incr': 0.25,
      'torso/torso-vshape-incr': 0.4, 'torso/torso-muscle-pectoral-incr': 0.25, 'torso/measure-waist-circ-decr': 0.15 };
for (const [k, w] of Object.entries(SHAPE)) {
  const [dir, name] = k.split('/');
  for (const n of name.includes('@') ? [name.replace('@', 'l'), name.replace('@', 'r')] : [name]) apply(`${n}.target.gz`, w, dir);
}
// dm → m, feet on the ground.
let minY = Infinity;
for (const i of vg('body')) minY = Math.min(minY, pos[i][1]);
const P = pos.map((p) => new THREE.Vector3(p[0] * 0.1, (p[1] - minY) * 0.1, p[2] * 0.1));
const mean = (name) => { const ids = vg(name); const c = new THREE.Vector3(); for (const i of ids) c.add(P[i]); return c.divideScalar(ids.length); };

// ───────────── MakeHuman joints → Velora bones ─────────────
const J = (n) => mean(`joint-${n}`);
const ground = 0;
const ankle = { L: J('l-ankle'), R: J('r-ankle') };
// Velora's foot joint sits at the bottom of the heel (the IK clips put it there): keep that.
const heel = (s) => new THREE.Vector3(ankle[s].x, ground + 0.024, ankle[s].z - 0.035);
const target = {
  Hips: J('pelvis'), Abdomen: J('spine-4'), Torso: J('spine-3'), Chest: J('spine-2'), Neck: J('neck'), Head: J('head'),
};
for (const [s, m] of [['L', 'l'], ['R', 'r']]) {
  Object.assign(target, {
    [`Shoulder.${s}`]: J(`${m}-clavicle`), [`UpperArm.${s}`]: J(`${m}-shoulder`), [`LowerArm.${s}`]: J(`${m}-elbow`), [`Wrist.${s}`]: J(`${m}-hand`),
    [`UpperLeg.${s}`]: J(`${m}-upper-leg`), [`LowerLeg.${s}`]: J(`${m}-knee`), [`Foot.${s}`]: heel(s),
  });
  const fing = { Thumb: 1, Index: 2, Middle: 3, Ring: 4, Pinky: 5 };
  for (const [f, k] of Object.entries(fing)) for (let j = 1; j <= (f === 'Thumb' ? 3 : 4); j++) target[`${f}${j}.${s}`] = J(`${m}-finger-${k}-${j}`);
}
// Bones whose rest direction we re-aim (head → this child) — the rest of the chain keeps its frame.
const AIM = {};
for (const s of ['L', 'R']) Object.assign(AIM, {
  [`UpperArm.${s}`]: `LowerArm.${s}`, [`LowerArm.${s}`]: `Wrist.${s}`, [`Wrist.${s}`]: `Middle1.${s}`,
  [`UpperLeg.${s}`]: `LowerLeg.${s}`, [`LowerLeg.${s}`]: `Foot.${s}`,
});

// ───────────── skeleton: the casual rig, re-jointed ─────────────
const cas = readGlb('client/public/assets/velora/people/casual.glb');
const cj = cas.json;
const { W: cW, par: cPar } = worldMats(cj);
const jointIdx = cj.skins[0].joints;
const names = jointIdx.map((i) => cj.nodes[i].name);
const armIdx = cj.nodes.findIndex((n) => n.name === 'CharacterArmature');
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const casPos = new Map(), casRot = new Map();
for (const i of [armIdx, ...jointIdx]) { cW[i].decompose(_p, _q, _s); casPos.set(i, _p.clone()); casRot.set(i, _q.clone()); }
const S = 100; // the armature's scale: bone-local units are centimetres
// New world positions: mapped joints from MakeHuman; others carried along by their parent.
const newPos = new Map();
const byName = new Map(names.map((n, k) => [n, jointIdx[k]]));
const scaleK = target.Head.y / casPos.get(byName.get('Head')).y;
for (const i of jointIdx) {
  const n = cj.nodes[i].name;
  if (target[n]) newPos.set(i, target[n].clone());
}
const order = []; // parents before children
const visit = (i) => { order.push(i); for (const c of cj.nodes[i].children ?? []) if (jointIdx.includes(c)) visit(c); };
visit(byName.get('Root'));
for (const i of order) {
  if (newPos.has(i)) continue;
  const p = cPar.get(i);
  const n = cj.nodes[i].name;
  if (n === 'Root') newPos.set(i, new THREE.Vector3(0, 0, casPos.get(i).z * scaleK));
  else if (n === 'Body') newPos.set(i, target.Hips.clone().add(casPos.get(i).clone().sub(casPos.get(byName.get('Hips'))).multiplyScalar(scaleK)));
  else newPos.set(i, newPos.get(p).clone().add(casPos.get(i).clone().sub(casPos.get(p)).multiplyScalar(scaleK)));
}
// Clavicles: the clips swing them along the casual rig's (steeper) clavicle line. Keep that line and
// the real shoulder joint, and slide the inner end (inside the chest) instead.
for (const s of ['L', 'R']) {
  const sh = byName.get(`Shoulder.${s}`), ua = byName.get(`UpperArm.${s}`);
  const dir = casPos.get(ua).clone().sub(casPos.get(sh)).normalize();
  const L = newPos.get(ua).distanceTo(newPos.get(sh));
  newPos.set(sh, newPos.get(ua).clone().addScaledVector(dir, -L));
}
// Bind rotation per bone: the casual rest rotation, re-aimed for AIM bones.
const bindRot = new Map();
for (const i of order) {
  const n = cj.nodes[i].name;
  const r = casRot.get(i).clone();
  const ch = AIM[n];
  if (ch) {
    const c = byName.get(ch);
    const from = casPos.get(c).clone().sub(casPos.get(i)).normalize();
    const to = newPos.get(c).clone().sub(newPos.get(i)).normalize();
    r.premultiply(new THREE.Quaternion().setFromUnitVectors(from, to));
  }
  bindRot.set(i, r);
}
const armRot = casRot.get(armIdx);
// Local TRS. Rest rotation = casual's local rotation; rest translation = the child's offset as seen
// from its parent in the bind pose (so the bind pose reproduces MakeHuman's joints exactly).
const nodesOut = [];
const localOf = new Map();
for (const i of order) {
  const p = cPar.get(i);
  const pRot = p === armIdx ? armRot : bindRot.get(p);
  const pPos = p === armIdx ? new THREE.Vector3() : newPos.get(p);
  const t = newPos.get(i).clone().sub(pPos).applyQuaternion(pRot.clone().invert()).divideScalar(S);
  localOf.set(i, { t, r: new THREE.Quaternion(...(cj.nodes[i].rotation ?? [0, 0, 0, 1])), s: cj.nodes[i].scale });
}
// IK bones (feet, knee pole targets) hang off Root, not the leg: in the rest pose they must sit where
// the rest-pose leg chain ends, or the ankle tears open. Rest FK through the leg, then re-express.
{
  const restW = new Map();
  const armM = new THREE.Matrix4().compose(new THREE.Vector3(), armRot, new THREE.Vector3(S, S, S));
  for (const i of order) {
    const p = cPar.get(i);
    const l = localOf.get(i);
    const lm = new THREE.Matrix4().compose(l.t.clone(), l.r.clone(), new THREE.Vector3(...(l.s ?? [1, 1, 1])));
    restW.set(i, (p === armIdx ? armM : restW.get(p)).clone().multiply(lm));
  }
  for (const s of ['L', 'R']) {
    const shin = byName.get(`LowerLeg.${s}`);
    const root = byName.get('Root');
    // Heel (foot joint) and pole target, rigid with the shin.
    for (const ik of [`Foot.${s}`, `PT.${s}`]) {
      const f = byName.get(ik);
      const inShin = new THREE.Vector3().copy(newPos.get(f)).sub(newPos.get(shin)).applyQuaternion(bindRot.get(shin).clone().invert()).divideScalar(S);
      const wpos = inShin.applyMatrix4(restW.get(shin));
      localOf.get(f).t.copy(wpos.applyMatrix4(restW.get(root).clone().invert()));
    }
  }
}
// Bind world matrices (positions = MakeHuman joints, rotations = bindRot, armature scale).
const bindW = new Map();
for (const i of order) bindW.set(i, new THREE.Matrix4().compose(newPos.get(i), bindRot.get(i), new THREE.Vector3(S, S, S)));

// ───────────── skin weights: MakeHuman game_engine bones → Velora bones ─────────────
const MAP = { pelvis: 'Hips', spine_01: 'Abdomen', spine_02: 'Torso', spine_03: 'Chest', neck_01: 'Neck', head: 'Head' };
for (const [s, m] of [['L', 'l'], ['R', 'r']]) {
  Object.assign(MAP, {
    [`clavicle_${m}`]: `Shoulder.${s}`, [`upperarm_${m}`]: `UpperArm.${s}`, [`lowerarm_${m}`]: `LowerArm.${s}`, [`hand_${m}`]: `Wrist.${s}`,
    [`thigh_${m}`]: `UpperLeg.${s}`, [`calf_${m}`]: `LowerLeg.${s}`, [`foot_${m}`]: `Foot.${s}`, [`ball_${m}`]: `Foot.${s}`,
  });
  for (const [f, v] of [['thumb', 'Thumb'], ['index', 'Index'], ['middle', 'Middle'], ['ring', 'Ring'], ['pinky', 'Pinky']]) for (let j = 1; j <= 3; j++) MAP[`${f}_0${j}_${m}`] = `${v}${j}.${s}`;
}
const wj = JSON.parse(fs.readFileSync(D('rigs', 'standard', 'weights.game_engine.json'), 'utf8')).weights;
const jointNo = new Map(jointIdx.map((i, k) => [cj.nodes[i].name, k]));
const vw = new Map(); // vertex → Map(joint → w)
for (const [bone, list] of Object.entries(wj)) {
  const vb = MAP[bone];
  if (!vb) continue;
  const k = jointNo.get(vb);
  for (const [v, w] of list) {
    let m = vw.get(v);
    if (!m) vw.set(v, (m = new Map()));
    m.set(k, (m.get(k) ?? 0) + w);
  }
}

// Toes: the Velora rig has no toe bone (ball_* is merged into the foot above); keep MakeHuman's ball
// weight as its own attribute so the game can bend the toes.
const toeW = new Map();
for (const s of ['l', 'r']) {
  const tot = new Map();
  for (const b of [`foot_${s}`, `ball_${s}`]) for (const [v, w] of wj[b] ?? []) tot.set(v, (tot.get(v) ?? 0) + w);
  for (const [v, w] of wj[`ball_${s}`] ?? []) toeW.set(v, w / (tot.get(v) || 1));
}

// ───────────── geometry: body (+ eyes) ─────────────
const keep = (gname) => gname === 'body';
const eyeL = vg('helper-l-eye'), eyeR = vg('helper-r-eye');
const headJ = jointNo.get('Head');
function build(filter) {
  const map = new Map(); // "v/vt" → new index
  const pos = [], uv = [], joints = [], weights = [], idx = [], toe = [];
  const add = (v, t) => {
    const key = `${v}/${t}`;
    let k = map.get(key);
    if (k !== undefined) return k;
    k = pos.length / 3;
    map.set(key, k);
    pos.push(P[v].x, P[v].y, P[v].z);
    toe.push(toeW.get(v) ?? 0);
    uv.push(VT[t]?.[0] ?? 0, 1 - (VT[t]?.[1] ?? 0));
    const m = [...(vw.get(v) ?? new Map([[headJ, 1]]))].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = m.reduce((a, [, w]) => a + w, 0) || 1;
    for (let q = 0; q < 4; q++) { joints.push(m[q]?.[0] ?? 0); weights.push((m[q]?.[1] ?? 0) / sum); }
    return k;
  };
  for (const f of faces) {
    if (!filter(f)) continue;
    const ids = f.v.map(([v, t]) => add(v, t));
    for (let q = 1; q + 1 < ids.length; q++) idx.push(ids[0], ids[q], ids[q + 1]);
  }
  // Smooth normals, welded across UV seams (same position = same normal).
  const nrm = new Float32Array(pos.length);
  const key = (k) => `${pos[k * 3].toFixed(5)},${pos[k * 3 + 1].toFixed(5)},${pos[k * 3 + 2].toFixed(5)}`;
  const weld = new Map();
  const wid = [];
  for (let k = 0; k < pos.length / 3; k++) { const kk = key(k); if (!weld.has(kk)) weld.set(kk, weld.size); wid.push(weld.get(kk)); }
  const acc = new Float32Array(weld.size * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < idx.length; t += 3) {
    a.fromArray(pos, idx[t] * 3); b.fromArray(pos, idx[t + 1] * 3); c.fromArray(pos, idx[t + 2] * 3);
    const n = b.sub(a).cross(c.sub(a));
    for (let q = 0; q < 3; q++) { const w = wid[idx[t + q]]; acc[w * 3] += n.x; acc[w * 3 + 1] += n.y; acc[w * 3 + 2] += n.z; }
  }
  for (let k = 0; k < wid.length; k++) { const w = wid[k]; const v = new THREE.Vector3(acc[w * 3], acc[w * 3 + 1], acc[w * 3 + 2]).normalize(); nrm[k * 3] = v.x; nrm[k * 3 + 1] = v.y; nrm[k * 3 + 2] = v.z; }
  return { pos, uv, joints, weights, idx, toe, nrm: [...nrm] };
}
const body = build((f) => keep(f.g));
const eyeSet = new Set([...eyeL, ...eyeR]);
const eyes = build((f) => f.v.every(([v]) => eyeSet.has(v)));
for (let i = 0; i < eyes.joints.length; i += 4) { eyes.joints.splice(i, 4, headJ, 0, 0, 0); eyes.weights.splice(i, 4, 1, 0, 0, 0); }
// ───────────── proxies: hair, eyebrows, eyelashes (MakeHuman .mhclo, fitted to this body) ─────────────
// Each proxy vertex = a weighted triangle of base-mesh vertices + an offset scaled by the body's size
// along each axis (MakeHuman's proxy fitting). All rigid on the head.
// Several haircuts per body (each look picks one): hair, hair2, hair3, hair4.
const HAIRS = (process.env.HAIR ?? (SEX === 'female' ? 'ponytail01,bob02' : 'short04,short02,short01,short03')).split(',');
const STYLE = Object.fromEntries([
  ...HAIRS.slice(0, 4).map((h, i) => [i ? `hair${i + 1}` : 'hair', `hair/${h}/${h}.mhclo`]),
  ['brows', SEX === 'female' ? 'eyebrows/eyebrow010/eyebrow010.mhclo' : 'eyebrows/eyebrow009/eyebrow009.mhclo'],
  ['lashes', SEX === 'female' ? 'eyelashes/eyelashes02/eyelashes02.mhclo' : 'eyelashes/eyelashes01/eyelashes01.mhclo'],
]);
const isHair = (k) => k.startsWith('hair');
// Skin textures (MakeHuman CC0 skins: albedo + normal map) per tone, relative to --assets.
const SKINS = {
  male: { light: { albedo: 'skins/young_caucasian_male/young_lightskinned_male_diffuse.png', normal: '-' },
    dark: { albedo: 'skins/mindfront_skin_male_african_middleage/skin_male_african_middleage.png', normal: 'skins/mindfront_skin_male_african_middleage/skin_male_african_middleage_NRM.png' } },
  female: { light: { albedo: 'skins/darthfurby_caucasian_female/darthfurby_caucasian_female.png', normal: '-' } },
};
const toM = (p) => new THREE.Vector3(p[0] * 0.1, (p[1] - minY) * 0.1, p[2] * 0.1);
function loadProxy(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const sc = {}, refs = [];
  let objFile = null, material = null, inVerts = false;
  for (const l of lines) {
    const t = l.trim().split(/\s+/);
    if (!t[0] || t[0].startsWith('#')) continue;
    if (inVerts && /^-?\d/.test(t[0])) {
      if (t.length >= 9) refs.push({ v: t.slice(0, 3).map(Number), w: t.slice(3, 6).map(Number), o: t.slice(6, 9).map(Number) });
      else refs.push({ v: [Number(t[0]), Number(t[0]), Number(t[0])], w: [1, 0, 0], o: [0, 0, 0] });
      continue;
    }
    // (Other keywords can sit between "verts" and its lines; a new section ends it.)
    if (/^(delete_verts|weights|vertexboneweights|offsets)/.test(t[0])) inVerts = false;
    if (t[0] === 'obj_file') objFile = t[1];
    else if (t[0] === 'material') material = t[1];
    else if (/^[xyz]_scale$/.test(t[0])) sc[t[0][0]] = [Number(t[1]), Number(t[2]), Number(t[3])];
    else if (t[0] === 'verts') inVerts = true;
  }
  const S3 = ['x', 'y', 'z'].map((a, k) => (sc[a] ? Math.abs(pos[sc[a][0]][k] - pos[sc[a][1]][k]) / sc[a][2] : 1));
  const fit = refs.map(({ v, w, o }) => toM([0, 1, 2].map((k) => w[0] * pos[v[0]][k] + w[1] * pos[v[1]][k] + w[2] * pos[v[2]][k] + o[k] * S3[k])));
  // Geometry: the proxy's own faces and UVs, positions from the fit.
  const dir = path.dirname(file);
  const src = fs.readFileSync(path.join(dir, objFile), 'utf8').split('\n');
  const vt = [], fc = [];
  for (const l of src) {
    if (l.startsWith('vt ')) vt.push(l.split(/\s+/).slice(1, 3).map(Number));
    else if (l.startsWith('f ')) fc.push(l.split(/\s+/).slice(1).filter(Boolean).map((x) => x.split('/').map((y) => Number(y) - 1)));
  }
  const map = new Map(), P3 = [], UV = [], idx = [];
  const add = (v, t) => { const key = `${v}/${t}`; let k = map.get(key); if (k === undefined) { k = P3.length / 3; map.set(key, k); P3.push(fit[v].x, fit[v].y, fit[v].z); UV.push(vt[t]?.[0] ?? 0, 1 - (vt[t]?.[1] ?? 0)); } return k; };
  for (const f of fc) { const ids = f.map(([v, t]) => add(v, t)); for (let q = 1; q + 1 < ids.length; q++) idx.push(ids[0], ids[q], ids[q + 1]); }
  // Material: the texture (with alpha) if it has one.
  let texture = null;
  if (material && fs.existsSync(path.join(dir, material))) {
    for (const l of fs.readFileSync(path.join(dir, material), 'utf8').split('\n')) { const t = l.trim().split(/\s+/); if (t[0] === 'diffuseTexture') texture = path.join(dir, t[1]); }
  }
  return { pos: P3, uv: UV, idx, texture };
}
const writeObj = (file, m) => {
  const L = [];
  for (let i = 0; i < m.pos.length; i += 3) L.push(`v ${m.pos[i].toFixed(6)} ${m.pos[i + 1].toFixed(6)} ${m.pos[i + 2].toFixed(6)}`);
  for (let i = 0; i < m.uv.length; i += 2) L.push(`vt ${m.uv[i].toFixed(6)} ${(1 - m.uv[i + 1]).toFixed(6)}`);
  for (let i = 0; i < m.idx.length; i += 3) { const [a, b, c] = [m.idx[i] + 1, m.idx[i + 1] + 1, m.idx[i + 2] + 1]; L.push(`f ${a}/${a} ${b}/${b} ${c}/${c}`); }
  fs.writeFileSync(file, L.join('\n') + '\n');
};
const readObj = (file) => {
  const v = [], t = [], fc = [];
  for (const l of fs.readFileSync(file, 'utf8').split('\n')) {
    if (l.startsWith('v ')) v.push(l.split(/\s+/).slice(1, 4).map(Number));
    else if (l.startsWith('vt ')) t.push(l.split(/\s+/).slice(1, 3).map(Number));
    else if (l.startsWith('f ')) fc.push(l.split(/\s+/).slice(1).filter(Boolean).map((x) => x.split('/').map((y) => Number(y) - 1)));
  }
  const map = new Map(), pos = [], uv = [], idx = [];
  const add = (a, b) => { const key = `${a}/${b}`; let k = map.get(key); if (k === undefined) { k = pos.length / 3; map.set(key, k); pos.push(...v[a]); uv.push(t[b]?.[0] ?? 0, 1 - (t[b]?.[1] ?? 0)); } return k; };
  for (const f of fc) { const ids = f.map(([a, b]) => add(a, b ?? a)); for (let q = 1; q + 1 < ids.length; q++) idx.push(ids[0], ids[q], ids[q + 1]); }
  return { pos, uv, idx };
};
// Rigid on the head; smooth normals; per-vertex shade (hair near the scalp is darker — self-shadowing).
const headVertsB = [];
for (let k = 0; k < body.pos.length / 3; k++) if (body.pos[k * 3 + 1] > target.Neck.y) headVertsB.push(k);
function rigid(m, shade) {
  const n = m.pos.length / 3;
  m.joints = []; m.weights = [];
  for (let k = 0; k < n; k++) { m.joints.push(headJ, 0, 0, 0); m.weights.push(1, 0, 0, 0); }
  const nrm = new Float32Array(n * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < m.idx.length; t += 3) {
    a.fromArray(m.pos, m.idx[t] * 3); b.fromArray(m.pos, m.idx[t + 1] * 3); c.fromArray(m.pos, m.idx[t + 2] * 3);
    const f = b.sub(a).cross(c.sub(a));
    for (let q = 0; q < 3; q++) { const i = m.idx[t + q] * 3; nrm[i] += f.x; nrm[i + 1] += f.y; nrm[i + 2] += f.z; }
  }
  for (let k = 0; k < n; k++) { a.fromArray(nrm, k * 3).normalize(); if (!Number.isFinite(a.x)) a.set(0, 1, 0); a.toArray(nrm, k * 3); }
  m.nrm = [...nrm];
  if (shade) {
    m.col = [];
    for (let k = 0; k < n; k++) {
      let best = Infinity;
      for (const h of headVertsB) { const dx = body.pos[h * 3] - m.pos[k * 3], dy = body.pos[h * 3 + 1] - m.pos[k * 3 + 1], dz = body.pos[h * 3 + 2] - m.pos[k * 3 + 2]; const d = dx * dx + dy * dy + dz * dz; if (d < best) best = d; }
      const s = 0.45 + 0.55 * Math.min(1, Math.sqrt(best) / 0.025);
      m.col.push(s, s, s, 1);
    }
  }
  return m;
}
const proxies = {};
if (ASSETS) {
  fs.mkdirSync(path.join(WORK, SEX), { recursive: true });
  const W = (f) => path.join(WORK, SEX, f);
  writeObj(W('body.obj'), body);
  writeObj(W('eyes.obj'), eyes);
  const tex = {};
  for (const [k, rel] of Object.entries(STYLE)) {
    const f = path.join(ASSETS, rel);
    if (!fs.existsSync(f)) { console.warn('missing proxy', rel); continue; }
    const m = loadProxy(f);
    writeObj(W(`${k}.obj`), m);
    if (m.texture) tex[k] = m.texture;
    console.log(`${k}: ${m.pos.length / 3} verts, ${m.idx.length / 3} tris${m.texture ? ' + ' + path.basename(m.texture) : ''}`);
  }
  fs.writeFileSync(W('job.json'), JSON.stringify({ sex: SEX, tex, skins: Object.fromEntries(Object.entries(SKINS[SEX]).map(([k, v]) => [k, { albedo: path.join(ASSETS, v.albedo), normal: path.join(ASSETS, v.normal) }])), out: path.resolve('client/public/assets/bloodwork/human'), work: path.join(WORK, SEX), proxies: Object.keys(STYLE) }, null, 1));
  // The Blender pass: AO bake into the skin, decimated brows/lashes, textures for the game, a preview render.
  if (!process.env.NO_BLENDER) execFileSync(BLENDER, ['-b', '--factory-startup', '-P', path.resolve('tools/human/blender-finish.py'), '--', W('job.json')], { stdio: 'inherit' });
  for (const k of Object.keys(STYLE)) {
    const f = fs.existsSync(W(`${k}.final.obj`)) ? W(`${k}.final.obj`) : W(`${k}.obj`);
    if (fs.existsSync(f)) proxies[k] = rigid(readObj(f), isHair(k));
  }
}

console.log(`body: ${body.pos.length / 3} verts, ${body.idx.length / 3} tris; eyes: ${eyes.pos.length / 3} verts; height ${target.Head.y.toFixed(3)} head joint, top ${Math.max(...vg('body').map((i) => P[i].y)).toFixed(3)}`);

// Landmarks (world, bind pose) for wounds / blood: nose tip, mouth, eyes, ears.
const headVerts = vg('body').filter((i) => P[i].y > target.Neck.y + 0.04);
const front = (y0, y1) => headVerts.filter((i) => P[i].y > y0 && P[i].y < y1 && Math.abs(P[i].x) < 0.012).sort((a, b) => P[b].z - P[a].z)[0];
const eyeC = (ids) => ids.reduce((c, i) => c.add(P[i]), new THREE.Vector3()).divideScalar(ids.length);
const eL = eyeC(eyeL), eR = eyeC(eyeR);
const noseTip = P[front(eL.y - 0.07, eL.y - 0.01)];
const mouthFront = P[front(noseTip.y - 0.065, noseTip.y - 0.03)];
const side = (s) => headVerts.filter((i) => Math.abs(P[i].y - (eL.y - 0.02)) < 0.02).sort((a, b) => s * (P[b].x - P[a].x))[0];
const landmarks = { nose: noseTip.toArray(), mouth: mouthFront.toArray(), eyeL: eL.toArray(), eyeR: eR.toArray(), earL: P[side(1)].toArray(), earR: P[side(-1)].toArray(),
  eyeRadius: Math.max(...eyeL.map((i) => P[i].distanceTo(eL))) };

// Scalp: the skin under the hair cards (painted the hair's colour in game so no pale skin shows
// between the cards). Body vertices above the ears lying close under a hair vertex.
// Scalp, per haircut (vec4: hair, hair2…): the skin under the hair cards, painted the hair's colour in
// game so no pale skin shows between the cards. Body vertices above the ears lying just under a hair
// vertex (tight, so the paint never reaches past the hairline).
const hairKeys = Object.keys(proxies).filter(isHair);
if (hairKeys.length) {
  const eyeY = (eL.y + eR.y) / 2;
  const nb = body.pos.length / 3;
  body.scalp = new Array(nb * 4).fill(0);
  const tri = new THREE.Triangle(), q = new THREE.Vector3(), pv = new THREE.Vector3(), nv = new THREE.Vector3();
  hairKeys.slice(0, 4).forEach((k, c) => {
    const { pos: H, idx: I } = proxies[k];
    // Hair triangles with their bounding spheres (quick reject).
    const T = [];
    for (let t = 0; t < I.length; t += 3) {
      const a = new THREE.Vector3().fromArray(H, I[t] * 3), b = new THREE.Vector3().fromArray(H, I[t + 1] * 3), cc = new THREE.Vector3().fromArray(H, I[t + 2] * 3);
      const ctr = a.clone().add(b).add(cc).divideScalar(3);
      T.push({ a, b, c: cc, ctr, r: Math.max(ctr.distanceTo(a), ctr.distanceTo(b), ctr.distanceTo(cc)) });
    }
    let n = 0;
    for (let v = 0; v < nb; v++) {
      pv.fromArray(body.pos, v * 3);
      if (pv.y < eyeY - 0.03) continue;
      nv.fromArray(body.nrm, v * 3);
      let best = Infinity;
      for (const t of T) {
        if (pv.distanceTo(t.ctr) - t.r > 0.012) continue;
        tri.set(t.a, t.b, t.c).closestPointToPoint(pv, q);
        // Only hair lying over the skin (not hair hanging beside it).
        if (q.clone().sub(pv).dot(nv) < -0.002) continue;
        best = Math.min(best, q.distanceTo(pv));
      }
      const s = Math.max(0, Math.min(1, (0.011 - best) / 0.005));
      body.scalp[v * 4 + c] = s;
      if (s > 0.5) n++;
    }
    console.log(`scalp ${k}: ${n} verts`);
  });
}

// ───────────── write GLB ─────────────
const chunks = [];
let off = 0;
const views = [], accessors = [];
const push = (arr, Type, target, comp, type, count, extra = {}) => {
  const buf = Buffer.from(new Type(arr).buffer);
  const pad = (4 - (buf.length % 4)) % 4;
  views.push({ buffer: 0, byteOffset: off, byteLength: buf.length, ...(target ? { target } : {}) });
  chunks.push(buf, Buffer.alloc(pad));
  off += buf.length + pad;
  accessors.push({ bufferView: views.length - 1, componentType: comp, count, type, ...extra });
  return accessors.length - 1;
};
const minmax = (a) => { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < a.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], a[i + k]); mx[k] = Math.max(mx[k], a[i + k]); } return { min: mn, max: mx }; };
const prim = (m, material) => ({
  attributes: {
    ...(m.col ? { COLOR_0: push(m.col, Float32Array, 34962, 5126, 'VEC4', m.col.length / 4) } : {}),
    ...(m.toe && m.toe.some((x) => x > 0) ? { _TOE: push(m.toe, Float32Array, 34962, 5126, 'SCALAR', m.toe.length) } : {}),
    ...(m.scalp ? { _SCALP: push(m.scalp, Float32Array, 34962, 5126, 'VEC4', m.scalp.length / 4) } : {}),
    POSITION: push(m.pos, Float32Array, 34962, 5126, 'VEC3', m.pos.length / 3, minmax(m.pos)),
    NORMAL: push(m.nrm, Float32Array, 34962, 5126, 'VEC3', m.nrm.length / 3),
    TEXCOORD_0: push(m.uv, Float32Array, 34962, 5126, 'VEC2', m.uv.length / 2),
    JOINTS_0: push(m.joints, Uint16Array, 34962, 5123, 'VEC4', m.joints.length / 4),
    WEIGHTS_0: push(m.weights, Float32Array, 34962, 5126, 'VEC4', m.weights.length / 4),
  },
  indices: push(m.idx, Uint32Array, 34963, 5125, 'SCALAR', m.idx.length),
  material,
});
const primBody = prim(body, 0), primEyes = prim(eyes, 1);
const PKEYS = Object.keys(proxies);
const primProxies = PKEYS.map((k, i) => prim(proxies[k], 2 + i));
// What the Blender pass made (texture files + average skin colour per tone), for the game's skin material.
const RES = path.join(WORK, SEX, 'result.json');
const skinInfo = ASSETS && fs.existsSync(RES) ? JSON.parse(fs.readFileSync(RES, 'utf8')) : null;
const ibm = [];
for (const i of jointIdx) ibm.push(...bindW.get(i).clone().invert().toArray());
const ibmAcc = push(ibm, Float32Array, undefined, 5126, 'MAT4', jointIdx.length);
// Node list: 0 = scene root, 1 = armature, then joints (same order as the casual skin), last = mesh.
const nIndex = new Map([[armIdx, 1], ...jointIdx.map((i, k) => [i, 2 + k])]);
const nodes = [{ name: 'RootNode', children: [1, 2 + jointIdx.length] }, { name: 'CharacterArmature', rotation: armRot.toArray(), scale: [S, S, S], children: [] }];
for (const i of jointIdx) {
  const l = localOf.get(i);
  nodes.push({ name: cj.nodes[i].name, translation: l.t.toArray(), rotation: l.r.toArray(), ...(l.s ? { scale: l.s } : {}), children: [] });
}
for (const i of jointIdx) nodes[nIndex.get(cPar.get(i))].children.push(nIndex.get(i));
for (const n of nodes) if (n.children && !n.children.length) delete n.children;
// The armature itself is unscaled here (scale lives in the bind matrices): fix its TRS to match.
nodes[1].rotation = armRot.toArray();
nodes.push({ name: `Human_${SEX}`, mesh: 0, skin: 0 });
const json = {
  asset: { version: '2.0', generator: 'bloodwork make-human (MakeHuman CC0 assets)' },
  scene: 0, scenes: [{ nodes: [0] }], nodes,
  meshes: [{ name: 'body', primitives: [primBody, primEyes, ...primProxies], extras: { landmarks, ...(skinInfo ? { skin: skinInfo } : {}) } }],
  materials: [{ name: 'skin', pbrMetallicRoughness: { baseColorFactor: [0.85, 0.66, 0.53, 1], metallicFactor: 0, roughnessFactor: 0.6 } },
    { name: 'eyes', pbrMetallicRoughness: { baseColorFactor: [0.95, 0.95, 0.93, 1], metallicFactor: 0, roughnessFactor: 0.15 } },
    ...PKEYS.map((k) => ({ name: k, pbrMetallicRoughness: { baseColorFactor: [0.1, 0.07, 0.05, 1], metallicFactor: 0, roughnessFactor: 0.7 } }))],
  skins: [{ name: 'skin', joints: jointIdx.map((i) => nIndex.get(i)), inverseBindMatrices: ibmAcc, skeleton: 1 }],
  accessors, bufferViews: views, buffers: [{ byteLength: off }],
};
const js = Buffer.from(JSON.stringify(json));
const jsPad = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
const bin = Buffer.concat(chunks);
const head = Buffer.alloc(12);
head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + jsPad.length + 8 + bin.length, 8);
const ch = (b, t) => { const h = Buffer.alloc(8); h.writeUInt32LE(b.length, 0); h.writeUInt32LE(t, 4); return Buffer.concat([h, b]); };
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, Buffer.concat([head, ch(jsPad, 0x4e4f534a), ch(bin, 0x004e4942)]));
console.log('wrote', OUT, (fs.statSync(OUT).size / 1e6).toFixed(2), 'MB', 'landmarks', JSON.stringify(landmarks).slice(0, 200));
