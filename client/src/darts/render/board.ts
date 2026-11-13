import * as THREE from 'three';
import { BOARD, ORDER } from '../sim/board';

/**
 * The dartboard, to regulation sizes: a bristle (sisal) face — black and cream singles, red and green
 * doubles and trebles — a raised metal spider (round ring wires, radial wires), the wire number ring,
 * and the black catch ring round it. Built in board coordinates: the face in the XY plane, bull at the
 * origin, facing +z; the caller places it on the wall.
 */
const TEX = 2048;

function faceTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = TEX;
  const g = c.getContext('2d')!;
  const R = BOARD.radius;
  const px = (m: number) => (m / R) * (TEX / 2);
  const cx = TEX / 2;
  const SEG = (Math.PI * 2) / 20;
  // Board edge (outside the doubles): black, where the numbers sit.
  g.fillStyle = '#121212';
  g.fillRect(0, 0, TEX, TEX);
  const ring = (r0: number, r1: number, i: number, colA: string, colB: string) => {
    const a0 = -Math.PI / 2 + (i - 0.5) * SEG;
    g.beginPath();
    g.arc(cx, cx, px(r1), a0, a0 + SEG);
    g.arc(cx, cx, px(r0), a0 + SEG, a0, true);
    g.closePath();
    g.fillStyle = i % 2 === 0 ? colA : colB;
    g.fill();
  };
  // Segment colours: 20 is black-single / red-scoring-beds.
  for (let i = 0; i < 20; i++) {
    ring(BOARD.bullOut, BOARD.trebleIn, i, '#141414', '#efe2c2');
    ring(BOARD.trebleIn, BOARD.trebleOut, i, '#c8231e', '#118a3c');
    ring(BOARD.trebleOut, BOARD.doubleIn, i, '#141414', '#efe2c2');
    ring(BOARD.doubleIn, BOARD.doubleOut, i, '#c8231e', '#118a3c');
  }
  g.beginPath();
  g.arc(cx, cx, px(BOARD.bullOut), 0, Math.PI * 2);
  g.fillStyle = '#118a3c';
  g.fill();
  g.beginPath();
  g.arc(cx, cx, px(BOARD.bullIn), 0, Math.PI * 2);
  g.fillStyle = '#c8231e';
  g.fill();
  // Sisal: the face is the ends of compressed fibres — a fine, irregular stipple and swirl.
  const img = g.getImageData(0, 0, TEX, TEX);
  const d = img.data;
  let seed = 7;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let y = 0; y < TEX; y++)
    for (let x = 0; x < TEX; x++) {
      const i = (y * TEX + x) * 4;
      const fib = (Math.sin(x * 0.9 + Math.sin(y * 0.07) * 6) * Math.sin(y * 0.85 + Math.sin(x * 0.05) * 5)) * 7;
      const n = (rnd() - 0.5) * 34 + fib;
      d[i] = Math.max(0, Math.min(255, d[i]! + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1]! + n));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2]! + n * 0.9));
    }
  g.putImageData(img, 0, 0);
  // Numbers, upright-ish round the outside (as on a real number ring).
  g.fillStyle = '#f4f4f4';
  g.font = `700 ${px(0.03)}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const rn = (BOARD.doubleOut + BOARD.radius) / 2 + 0.004;
  ORDER.forEach((n, i) => {
    const a = i * SEG;
    const x = cx + Math.sin(a) * px(rn);
    const y = cx - Math.cos(a) * px(rn);
    g.save();
    g.translate(x, y);
    // Rotate with the ring, but never upside down.
    let rot = a;
    if (rot > Math.PI / 2 && rot < (Math.PI * 3) / 2) rot += Math.PI;
    g.rotate(rot);
    g.fillText(String(n), 0, 0);
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A bump map from the same fibre pattern, for the face's light texture. */
function bumpTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const img = g.createImageData(S, S);
  let seed = 3;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < S * S; i++) {
    const v = 110 + rnd() * 120;
    img.data.set([v, v, v, 255], i * 4);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(10, 10);
  return t;
}

export function boardMesh(): THREE.Group {
  const g = new THREE.Group();
  const R = BOARD.radius;
  // The face: a flat disc (its UVs map the canvas straight across: canvas top = board top).
  const face = new THREE.Mesh(new THREE.CircleGeometry(R, 160), new THREE.MeshStandardMaterial({ map: faceTexture(), bumpMap: bumpTexture(), bumpScale: 0.6, roughness: 0.95 }));
  face.receiveShadow = true;
  g.add(face);
  const edge = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.038, 96, 1, true), new THREE.MeshStandardMaterial({ color: '#191919', roughness: 0.9 }));
  edge.rotation.x = Math.PI / 2;
  edge.position.z = -0.019;
  g.add(edge);
  // Spider: polished steel, round wire.
  const steel = new THREE.MeshStandardMaterial({ color: '#d8dde2', metalness: 1, roughness: 0.25 });
  const w = BOARD.wire;
  for (const r of [BOARD.bullIn, BOARD.bullOut, BOARD.trebleIn, BOARD.trebleOut, BOARD.doubleIn, BOARD.doubleOut]) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, w, 6, 128), steel);
    m.position.z = w * 0.6;
    m.castShadow = true;
    g.add(m);
  }
  const SEG = (Math.PI * 2) / 20;
  for (let i = 0; i < 20; i++) {
    const a = (i + 0.5) * SEG;
    const len = BOARD.doubleOut - BOARD.bullOut;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(w, w, len, 6), steel);
    const rm = (BOARD.doubleOut + BOARD.bullOut) / 2;
    m.position.set(Math.sin(a) * rm, Math.cos(a) * rm, w * 0.6);
    m.rotation.z = -a;
    m.castShadow = true;
    g.add(m);
  }
  // The number ring (a wire round the numbers) and the catch ring (black foam surround).
  const nr = new THREE.Mesh(new THREE.TorusGeometry(R - 0.004, 0.0012, 6, 128), steel);
  nr.position.z = 0.001;
  g.add(nr);
  const surround = new THREE.Mesh(new THREE.RingGeometry(R, R + 0.11, 96), new THREE.MeshStandardMaterial({ color: '#0b0b0d', roughness: 0.95 }));
  surround.position.z = -0.005;
  surround.receiveShadow = true;
  g.add(surround);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(R + 0.11, 0.008, 8, 96), new THREE.MeshStandardMaterial({ color: '#161618', roughness: 0.7 }));
  lip.position.z = -0.002;
  g.add(lip);
  return g;
}
