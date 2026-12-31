import * as THREE from 'three';

export const box = new THREE.BoxGeometry(1, 1, 1);
/** A sloped sheet filling a unit cube, rising towards +x. */
function wedge(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 0.08, 1);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + p.getX(i) - 0.04);
  g.computeVertexNormals();
  return g;
}
export const slope = wedge();
/** Which way to turn it for each direction of rise. */
export const TURN = [0, 0, Math.PI, -Math.PI / 2, Math.PI / 2, 0, -Math.PI / 2, Math.PI / 2, Math.PI];
/** One solid that a shader bends into a wall, a sloping sheet, a hipped corner or a gable end. Its top and bottom are split from the near corner to the far one, which is where a hip folds. */
export const block = (() => {
  const g = new THREE.BufferGeometry(), pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const quad = (n: [number, number, number], c: number[][]) => { const b = pos.length / 3; for (const q of c) { pos.push(q[0]! - 0.5, q[1]! - 0.5, q[2]! - 0.5); nor.push(...n); } idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  quad([0, 1, 0], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]]); quad([0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]);
  quad([1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]); quad([-1, 0, 0], [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]]);
  quad([0, 0, 1], [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]]); quad([0, 0, -1], [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]]);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
})();
