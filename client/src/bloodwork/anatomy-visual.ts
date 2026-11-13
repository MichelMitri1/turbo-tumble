/** Detailed render surfaces for the injury structures, in each ragdoll part's bind frame.
 * The same surfaces are used under wounds and in X-ray. Hit testing retains the inexpensive
 * anatomical volumes in anatomy.ts; these render meshes are not medical simulation geometry.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PARTS, type BodyPlan, type Structure } from './anatomy';
import { bonesOf } from './assets';

type V = [number, number, number];
const BONE = '#dfd3b7', CARTILAGE = '#b9c6c0';
const ORGAN: Record<string, string> = {
  heart: '#913b3b', lungL: '#bf8b91', lungR: '#bf8b91', liver: '#682e30', stomach: '#b78078',
  spleen: '#64334d', kidneyL: '#893f3b', kidneyR: '#893f3b', bowel: '#c69889', bowelLow: '#c69889',
  bladder: '#caa79a', brain: '#d1b6aa', cerebellum: '#c5aa9e', brainstem: '#c4ab9a',
};

export function anatomyGeometry(st: Structure, plan: BodyPlan): THREE.BufferGeometry {
  const pieces: THREE.BufferGeometry[] = [];
  const center = st.a.clone().add(st.b).multiplyScalar(0.5);
  const r = st.r, k = plan.height / 1.78;
  const color = st.kind === 'bone' ? BONE : st.kind === 'vessel' ? (st.art ? '#b32935' : '#42678c') : st.kind === 'nerve' ? '#d9bc66' : ORGAN[st.id] ?? '#b58b7b';
  const add = (g: THREE.BufferGeometry, c = color): void => {
    g.deleteAttribute('uv');
    const pos = g.getAttribute('position'), rgb = new Float32Array(pos.count * 3);
    const base = new THREE.Color(c), tint = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const grain = Math.sin(pos.getX(i) * 391 + pos.getY(i) * 173) * Math.sin(pos.getZ(i) * 277) * 0.035;
      tint.copy(base).multiplyScalar(1 + grain).toArray(rgb, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    pieces.push(g);
  };
  const oval = (p: V, size: V, c = color, warp?: (v: THREE.Vector3) => void): void => {
    const g = new THREE.SphereGeometry(1, 24, 16), a = g.getAttribute('position'), v = new THREE.Vector3();
    if (warp) for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); warp(v); a.setXYZ(i, v.x, v.y, v.z); }
    g.scale(...size).translate(...p);
    g.computeVertexNormals();
    add(g, c);
  };
  const tube = (points: V[], radius: number, c = color, closed = false): void => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, 'centripetal');
    add(new THREE.TubeGeometry(curve, Math.max(16, points.length * 6), radius, 8, closed), c);
  };
  const segment = (a: THREE.Vector3, b: THREE.Vector3, radius: number, c = color): void => {
    const len = a.distanceTo(b);
    if (len < 0.0001) { oval(a.toArray(), [radius, radius, radius], c); return; }
    const g = new THREE.CapsuleGeometry(radius, len, 4, 10);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    g.translate(...a.clone().add(b).multiplyScalar(.5).toArray());
    add(g, c);
  };
  const at = (x: number, y: number, z: number): V => [center.x + x, center.y + y, center.z + z];
  if (st.id === 'ribs') {
    const f = plan.fits[st.part]!, height = (f.t1 - f.t0) * .86;
    const width = f.hx * .88, depth = f.hz * .78;
    for (let row = 0; row < 10; row++) for (const side of [-1, 1]) {
      const u = row / 9, flare = .65 + .35 * Math.sin(u * Math.PI * .85);
      const y = f.t1 - .025 * k - height * u;
      const points: V[] = [];
      for (let j = 0; j <= 18; j++) {
        const t = .06 + j / 18 * (u > .75 ? 2.5 : 2.98);
        points.push([center.x + side * width * flare * Math.sin(t), y - .022 * k * Math.sin(t), center.z - depth * Math.cos(t)]);
      }
      tube(points, .0038 * k, BONE);
      if (u < .75) {
        const end = points[points.length - 1]!;
        tube([end, [center.x + side * .012 * k, end[1] + .005 * k, end[2]]], .0035 * k, CARTILAGE);
      }
    }
  } else if (st.id === 'pelvisBone') {
    const f = plan.fits[st.part]!, w = f.hx * .88, h = .105 * k, d = f.hz * .72;
    for (const side of [-1, 1]) {
      // Flared iliac blade: a cupped plate, open around the obturator foramen below it.
      const g = new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 1.45, .25, Math.PI * .65);
      g.scale(w * .65, h * .7, .018 * k).rotateY(side * .45).translate(...at(side * w * .52, h * .35, -d * .28));
      add(g);
      tube([at(side * w * .9, 0, 0), at(side * w * .65, -h * .7, d * .2), at(side * .025 * k, -h * .6, d), at(side * w * .32, -h * .1, d * .5)], .012 * k);
      oval(at(side * w * .64, -h * .22, d * .05), [.024 * k, .026 * k, .019 * k]);
    }
  } else if (st.id === 'skull') {
    // Cranial vault, cheek arches and orbital rims leave actual openings at the eyes/nose.
    const g = new THREE.SphereGeometry(1, 32, 20, 0, Math.PI * 2, 0, Math.PI * .71);
    g.scale(r * .8, r * 1.02, r * .91).translate(...at(0, r * .12, -r * .08));
    add(g);
    for (const side of [-1, 1]) {
      const points: V[] = [];
      for (let j = 0; j <= 24; j++) { const t = j / 24 * Math.PI * 2; points.push(at(side * r * .35 + Math.cos(t) * r * .23, -r * .13 + Math.sin(t) * r * .22, r * .65)); }
      tube(points, .005 * k, BONE, true);
      tube([at(side * r * .68, -r * .12, r * .15), at(side * r * .56, -r * .4, r * .55), at(side * r * .18, -r * .5, r * .7)], .009 * k);
    }
    oval(at(0, -r * .5, r * .55), [r * .3, r * .16, r * .25]);
  } else if (st.id === 'jaw') {
    tube([at(-r * 1.3, r * .6, -r * .5), at(-r * 1.15, -r * .6, r * .4), at(0, -r * .85, r * 1.05), at(r * 1.15, -r * .6, r * .4), at(r * 1.3, r * .6, -r * .5)], .009 * k);
    for (let j = 0; j < 12; j++) { const t = (j / 11 - .5) * 2.2; oval(at(Math.sin(t) * r, -r * .35, Math.cos(t) * r), [.0035 * k, .006 * k, .0045 * k], '#ece5cf'); }
  } else if (/^[ctl]spine$/.test(st.id)) {
    const count = st.id === 'tspine' ? 12 : st.id === 'cspine' ? 7 : 5;
    const length = st.a.distanceTo(st.b), axis = st.b.clone().sub(st.a).normalize();
    for (let j = 0; j < count; j++) {
      const p = st.a.clone().lerp(st.b, (j + .5) / count);
      oval(p.toArray(), [r * .86, length / count * .34, r * .8]);
      const disc = p.clone().addScaledVector(axis, -length / count * .43);
      oval(disc.toArray(), [r * .82, length / count * .09, r * .76], CARTILAGE);
      tube([[p.x - r * .8, p.y, p.z], [p.x - r, p.y, p.z - r], [p.x, p.y, p.z - r * 1.55], [p.x + r, p.y, p.z - r], [p.x + r * .8, p.y, p.z]], r * .2);
      segment(new THREE.Vector3(p.x, p.y, p.z - r), new THREE.Vector3(p.x, p.y - .006 * k, p.z - r * 2.2), r * .23);
    }
  } else if (st.id === 'heart') {
    oval(at(0, -r * .18, 0), [r * .72, r * 1.08, r * .66], color, (v) => { v.x += v.y * .24; v.x *= .75 + .25 * (v.y + 1) / 2; });
    oval(at(-r * .42, r * .55, 0), [r * .45, r * .4, r * .5], '#a45a57');
    oval(at(r * .35, r * .62, -r * .1), [r * .4, r * .32, r * .46], '#a45a57');
    tube([at(-r * .1, r * .5, 0), at(-r * .18, r * 1.25, 0), at(r * .35, r * 1.3, -.01 * k), at(r * .5, r * .6, -r * .5)], .009 * k, '#aa3e44');
    tube([at(-r * .4, r * .6, r * .48), at(-r * .1, 0, r * .68), at(r * .05, -r * .8, r * .45)], .002 * k, '#c6a178');
  } else if (/^lung[LR]$/.test(st.id)) {
    const side = st.id === 'lungL' ? 1 : -1;
    oval(at(0, 0, 0), [r * .8, r * 1.55, r * .86], color, (v) => {
      v.x *= .78 - .22 * v.y;
      v.x += side * .16 * Math.exp(-v.y * v.y * 5) * Math.max(0, -side * v.x);
      v.y += .1 * v.z * v.z;
    });
    tube([at(-r * .5, r * .55, r * .5), at(0, -r * .05, r * .81), at(r * .6, -r * .65, r * .45)], .0015 * k, '#8e656c');
    if (side === -1) tube([at(-r * .5, r * .3, r * .5), at(0, r * .22, r * .82), at(r * .6, r * .15, r * .4)], .0015 * k, '#8e656c');
  } else if (st.id === 'liver') {
    oval(at(0, 0, 0), [r * 1.5, r * .67, r * .9], color, (v) => { v.y += .28 * v.x; v.z *= .82 + .18 * (v.y + 1) / 2; });
    oval(at(r * .95, -r * .08, -r * .1), [r * .8, r * .4, r * .65]);
    oval(at(r * .15, -r * .56, r * .1), [r * .17, r * .36, r * .2], '#6e7955');
  } else if (/^kidney[LR]$/.test(st.id)) {
    const side = st.id.endsWith('L') ? 1 : -1;
    oval(at(0, 0, 0), [r * .8, r * 1.4, r * .58], color, (v) => { v.x += side * .4 * Math.exp(-v.y * v.y * 6); });
    tube([at(-side * r * .3, 0, 0), at(-side * r * .4, -r * 1.3, 0), at(-side * r * .25, -r * 2.3, r * .15)], .002 * k, '#bf9f86');
  } else if (st.id === 'stomach') {
    oval(at(-r * .18, r * .12, 0), [r * .9, r * 1.15, r * .65], color, (v) => { v.x += .35 * v.y * v.y; });
    tube([at(r * .45, -r * .4, 0), at(r * 1.1, -r * .55, 0), at(r * 1.25, -r * .1, 0)], r * .22);
    tube([at(-r * .25, r * .8, 0), at(-r * .25, r * 1.6, 0)], r * .18);
  } else if (st.id === 'bowel' || st.id === 'bowelLow') {
    // Continuous convoluted small bowel inside the frame of the ascending/transverse/descending colon.
    const points: V[] = [];
    for (let j = 0; j <= 150; j++) { const t = j / 150; points.push(at(Math.sin(t * Math.PI * 12) * r * .72, (t - .5) * r * 1.55, Math.cos(t * Math.PI * 12) * r * .3)); }
    tube(points, .008 * k);
    tube([at(-r * .9, -r * .8, 0), at(-r * .97, r * .6, 0), at(-r * .6, r * .92, 0), at(r * .65, r * .8, 0), at(r * .98, r * .4, 0), at(r * .85, -r * .85, 0)], .013 * k, '#b78d7f');
  } else if (st.id === 'hand') {
    const bones = bonesOf(plan.template.scene), side = PARTS[st.part]!.side === 1 ? 'L' : 'R';
    const point = (name: string): THREE.Vector3 | null => {
      const bone = bones.get(name);
      return bone ? new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld).sub(plan.fits[st.part]!.origin) : null;
    };
    const wrist = point(`Wrist${side}`) ?? st.a;
    for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
      let last = wrist;
      for (let j = 1; j <= (finger === 'Thumb' ? 3 : 4); j++) {
        const p = point(`${finger}${j}${side}`);
        if (!p) continue;
        segment(last, p, (j === 1 ? .0035 : .0025) * k);
        oval(p.toArray(), [.003 * k, .003 * k, .003 * k], CARTILAGE);
        last = p;
      }
    }
  } else if (st.id === 'footBones') {
    const f = plan.fits[st.part]!, heel = st.a.clone();
    for (let j = 0; j < 5; j++) {
      const a = heel.clone().addScaledVector(f.ax, (j - 2) * .009 * k);
      const b = a.clone().addScaledVector(f.az, (.10 - j * .008) * k);
      segment(a, b, .004 * k);
      const tip = b.clone().addScaledVector(f.az, (.035 - j * .004) * k);
      segment(b, tip, .003 * k);
    }
  } else if (st.kind === 'brain') {
    oval(at(0, 0, 0), [r, r * .83, r * 1.12], color, (v) => {
      // Gyri and sulci alter the actual surface, with a central longitudinal fissure.
      const fold = 1 + .035 * Math.sin(v.x * 35 + Math.sin(v.z * 18) * 2) * Math.sin(v.y * 27 + v.z * 14);
      v.multiplyScalar(fold); v.y -= .06 * Math.exp(-v.x * v.x * 900) * Math.max(0, v.y);
    });
  } else if (st.kind === 'bone' && st.a.distanceTo(st.b) > .035 * k) {
    const len = st.a.distanceTo(st.b), axis = st.b.clone().sub(st.a).normalize();
    const profile: THREE.Vector2[] = [];
    for (let j = 0; j <= 24; j++) {
      const t = j / 24;
      const flare = .65 + .75 * Math.exp(-t * t * 90) + .65 * Math.exp(-((1 - t) ** 2) * 90);
      profile.push(new THREE.Vector2(r * flare * Math.sin(Math.PI * Math.min(1, t * 15, (1 - t) * 15) / 2), (t - .5) * len));
    }
    const shaft = new THREE.LatheGeometry(profile, 14);
    shaft.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis));
    shaft.translate(...center.toArray()); add(shaft);
    const radius = r * (/femur|humerus/.test(st.id) ? 1.5 : 1.1);
    oval(st.a.toArray(), [radius, radius, radius]);
    const across = new THREE.Vector3(1, 0, 0).cross(axis).normalize().multiplyScalar(r * .65);
    for (const side of [-1, 1]) { const p = st.b.clone().addScaledVector(across, side); oval(p.toArray(), [r, r, r], CARTILAGE); }
  } else if (st.kind === 'vessel' || st.kind === 'nerve' || st.id === 'trachea') {
    const points = [st.a.toArray(), st.a.clone().lerp(st.b, .3).add(new THREE.Vector3(r * .5, 0, r)).toArray(), st.b.toArray()];
    tube(points, st.id === 'trachea' ? r * .8 : r * .65);
    if (st.id === 'trachea') for (let j = 0; j < 8; j++) { const p = st.a.clone().lerp(st.b, j / 8); const ring = new THREE.TorusGeometry(r * .85, .001 * k, 6, 14); ring.rotateX(Math.PI / 2).translate(...p.toArray()); add(ring, CARTILAGE); }
  } else {
    oval(at(0, 0, 0), [r, r * 1.15, r * .8]);
  }
  const merged = mergeGeometries(pieces)!;
  for (const g of pieces) g.dispose();
  return merged;
}
