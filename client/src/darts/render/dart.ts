import * as THREE from 'three';

/**
 * Darts: a steel point, a knurled tungsten barrel (its shape and weight per set), a shaft and four
 * printed flights — modelled to real sizes (about 15 cm, 18–26 g). Built along +y with the tip at the
 * origin; the tip points down −y (turn it onto a flight direction with setFromUnitVectors((0,−1,0), d)).
 */
export { DART_SETS, DART_BY_ID, type DartSet } from '../sim/sets';
import type { DartSet } from '../sim/sets';

const TIP = 0.032;
const BARREL = 0.045;
const SHAFT = 0.035;
const FLIGHT = 0.042;
export const DART_LENGTH = TIP + BARREL + SHAFT + FLIGHT * 0.7;

function barrelProfile(set: DartSet): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  const y0 = TIP;
  const N = 60;
  const base = set.barrel === 'bomb' ? 0.0042 : 0.0035;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    let r = base;
    if (set.barrel === 'torpedo') r = base * (1.15 - 0.3 * u);
    if (set.barrel === 'bomb') r = base * (0.8 + 0.45 * Math.sin(Math.PI * (0.25 + u * 0.6)));
    // Ends taper; the grip has knurled rings.
    r *= Math.min(1, u * 8, (1 - u) * 10);
    if (u > 0.18 && u < 0.82 && Math.floor(u * 40) % 2 === 0) r *= 0.93;
    pts.push(new THREE.Vector2(Math.max(0.0012, r), y0 + u * BARREL));
  }
  return pts;
}

function flightTexture(set: DartSet): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 128, 128);
  grad.addColorStop(0, set.flight[0]);
  grad.addColorStop(1, set.flight[1]);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(10, 118);
  g.lineTo(118, 10);
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.font = '800 30px "Barlow Condensed", sans-serif';
  g.save();
  g.translate(64, 70);
  g.rotate(-Math.PI / 4);
  g.textAlign = 'center';
  g.fillText(set.name.split(' ')[0]!.toUpperCase(), 0, 0);
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** One wing's outline (in its own plane: x out from the shaft, y along the dart). */
function wingShape(set: DartSet): THREE.Shape {
  const s = new THREE.Shape();
  const L = FLIGHT;
  const W = set.flightShape === 'slim' ? 0.013 : set.flightShape === 'kite' ? 0.02 : 0.018;
  s.moveTo(0, 0);
  if (set.flightShape === 'kite') {
    s.lineTo(W, L * 0.6);
    s.lineTo(W * 0.75, L);
    s.lineTo(0, L);
  } else {
    s.lineTo(W * 0.55, L * 0.2);
    s.lineTo(W, L * 0.62);
    s.lineTo(W, L);
    s.lineTo(0, L);
  }
  s.closePath();
  return s;
}

const cache = new Map<string, { geo: THREE.BufferGeometry[]; mats: THREE.Material[] }>();

export function dartMesh(set: DartSet): THREE.Group {
  let parts = cache.get(set.id);
  if (!parts) {
    const tip = new THREE.LatheGeometry(
      [new THREE.Vector2(0.00001, 0), new THREE.Vector2(0.0006, 0.004), new THREE.Vector2(0.00105, 0.012), new THREE.Vector2(0.00115, TIP)],
      12,
    );
    const barrel = new THREE.LatheGeometry(barrelProfile(set), 20);
    const shaft = new THREE.LatheGeometry(
      [new THREE.Vector2(0.0016, TIP + BARREL - 0.002), new THREE.Vector2(0.0022, TIP + BARREL + 0.003), new THREE.Vector2(0.002, TIP + BARREL + SHAFT), new THREE.Vector2(0.0024, TIP + BARREL + SHAFT + 0.003)],
      12,
    );
    const wing = new THREE.ShapeGeometry(wingShape(set));
    // UVs across the wing for the print.
    const pos = wing.attributes.position as THREE.BufferAttribute;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = pos.getX(i) / 0.02;
      uv[i * 2 + 1] = pos.getY(i) / FLIGHT;
    }
    wing.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const mats: THREE.Material[] = [
      new THREE.MeshStandardMaterial({ color: '#cfd3d8', metalness: 1, roughness: 0.3 }),
      new THREE.MeshStandardMaterial({ color: set.barrelColor, metalness: 0.9, roughness: 0.35 }),
      new THREE.MeshStandardMaterial({ color: set.shaft, metalness: 0.3, roughness: 0.4 }),
      new THREE.MeshStandardMaterial({ map: flightTexture(set), side: THREE.DoubleSide, roughness: 0.5 }),
      new THREE.MeshStandardMaterial({ color: set.accent, metalness: 0.6, roughness: 0.3 }),
    ];
    parts = { geo: [tip, barrel, shaft, wing], mats };
    cache.set(set.id, parts);
  }
  const [tip, barrel, shaft, wing] = parts.geo as [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  const [mTip, mBarrel, mShaft, mFlight, mAccent] = parts.mats as THREE.Material[];
  const g = new THREE.Group();
  g.add(new THREE.Mesh(tip, mTip), new THREE.Mesh(barrel, mBarrel), new THREE.Mesh(shaft, mShaft));
  // A coloured ring at the back of the barrel (the set's accent).
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0033, 0.0007, 6, 16), mAccent!);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = TIP + BARREL * 0.86;
  g.add(ring);
  const fy = TIP + BARREL + SHAFT - FLIGHT * 0.3;
  for (let k = 0; k < 4; k++) {
    const w = new THREE.Mesh(wing, mFlight);
    w.position.y = fy;
    w.rotation.y = (k * Math.PI) / 2;
    g.add(w);
  }
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}
