import * as THREE from 'three';
import { DART } from '../sim/world';

/**
 * The suction dart, modelled from the real thing: an all-silicone dart about 13 cm long — a 40 mm
 * cup that flares to a thin rim, a heavy nose bulb (front-weighted so it lands cup-first), a soft
 * tapering stem, four thin fins and a flat back cap. Built along +y with the cup's rim at the
 * origin, opening down −y. `jack` is the black target dart (with a white band).
 */
const H = DART.height;

function profile(): THREE.Vector2[] {
  const p: Array<[number, number]> = [
    // Inside the cup, from its centre out to the rim (concave).
    [0.0001, 0.0068],
    [0.006, 0.0062],
    [0.012, 0.0046],
    [0.0168, 0.0024],
    [0.0193, 0.0006],
    // The rim, then the outside of the cup up to the neck.
    [0.0202, 0.0],
    [0.0199, 0.0016],
    [0.0172, 0.0048],
    [0.0128, 0.0082],
    [0.0088, 0.0112],
    [0.0078, 0.0135],
    // The weighted nose.
    [0.0094, 0.0175],
    [0.0106, 0.0235],
    [0.0104, 0.0295],
    [0.009, 0.0355],
    [0.0076, 0.041],
    // The stem, tapering, then flaring into the back cap.
    [0.0072, 0.055],
    [0.0066, 0.085],
    [0.0064, 0.108],
    [0.0076, 0.118],
    [0.0118, 0.1225],
    [0.0142, 0.1245],
    [0.0143, H - 0.0012],
    [0.0128, H],
    [0.0001, H],
  ];
  return p.map(([r, y]) => new THREE.Vector2(r, y));
}

function finShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0.0058, 0.066);
  s.quadraticCurveTo(0.012, 0.074, 0.0175, 0.092);
  s.lineTo(0.0215, 0.113);
  s.quadraticCurveTo(0.0218, 0.119, 0.0172, 0.12);
  s.lineTo(0.0068, 0.117);
  s.closePath();
  return s;
}

const geoCache: { body?: THREE.LatheGeometry; fin?: THREE.ShapeGeometry; band?: THREE.TorusGeometry } = {};
const matCache = new Map<string, THREE.Material[]>();

function silicone(hex: string): THREE.Material[] {
  let m = matCache.get(hex);
  if (!m) {
    const c = new THREE.Color(hex);
    const body = new THREE.MeshPhysicalMaterial({
      color: c,
      roughness: 0.42,
      metalness: 0,
      clearcoat: 0.35,
      clearcoatRoughness: 0.45,
      sheen: 0.5,
      sheenRoughness: 0.6,
      sheenColor: c.clone().lerp(new THREE.Color('#ffffff'), 0.4),
    });
    const fin = body.clone();
    fin.side = THREE.DoubleSide;
    const band = new THREE.MeshPhysicalMaterial({ color: '#f4f4f0', roughness: 0.4, clearcoat: 0.3 });
    m = [body, fin, band];
    matCache.set(hex, m);
  }
  return m;
}

export function dartMesh(hex: string, jack = false): THREE.Group {
  geoCache.body ??= new THREE.LatheGeometry(profile(), 28);
  geoCache.fin ??= new THREE.ShapeGeometry(finShape(), 6);
  geoCache.band ??= new THREE.TorusGeometry(0.0072, 0.0016, 8, 24);
  const [body, fin, band] = silicone(hex) as [THREE.Material, THREE.Material, THREE.Material];
  const g = new THREE.Group();
  const b = new THREE.Mesh(geoCache.body, body);
  g.add(b);
  for (let k = 0; k < 4; k++) {
    const f = new THREE.Mesh(geoCache.fin, fin);
    f.rotation.y = (k * Math.PI) / 2 + Math.PI / 4;
    g.add(f);
  }
  if (jack) {
    for (const y of [0.06, 0.1]) {
      const r = new THREE.Mesh(geoCache.band, band);
      r.rotation.x = Math.PI / 2;
      r.position.y = y;
      g.add(r);
    }
  }
  g.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  return g;
}

/** The same, standing up (cup at the bottom). */
export function dartSvgUp(hex: string, jack = false, h = 120): string {
  const inner = dartSvg(hex, jack).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  return `<svg viewBox="0 0 40 120" width="${(h * 40) / 120}" height="${h}"><g transform="translate(0,120) rotate(-90)">${inner}</g></svg>`;
}

/** A flat little dart for menus (SVG, side view). */
export function dartSvg(hex: string, jack = false, w = 120): string {
  const h = (w * 40) / 120;
  return `<svg viewBox="0 0 120 40" width="${w}" height="${h}"><path d="M2 6 Q8 20 2 34 L6 34 Q14 28 16 24 L24 25 Q30 26 34 23 L96 22 L104 27 L110 27 L110 13 L104 13 L96 18 L34 17 Q30 14 24 15 L16 16 Q14 12 6 6 Z" fill="${hex}"/><path d="M78 18 L100 6 L112 6 L104 17 Z M78 22 L100 34 L112 34 L104 23 Z" fill="${hex}" opacity=".85"/>${jack ? '<rect x="50" y="17" width="3" height="6" fill="#f4f4f0"/><rect x="70" y="17" width="3" height="6" fill="#f4f4f0"/>' : ''}<path d="M24 16.5 Q30 15 34 18" stroke="rgba(255,255,255,.35)" stroke-width="1.5" fill="none"/></svg>`;
}
