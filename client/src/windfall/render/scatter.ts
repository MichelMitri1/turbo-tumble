import * as THREE from 'three';

/** Thousands of copies of a few models: near ones drawn in full, far ones simpler, the rest not at all. */
export interface Copy { m: THREE.Matrix4; x: number; y: number; z: number; r: number; tint?: THREE.Color; gone?: boolean }
interface Part { geo: THREE.BufferGeometry; mat: THREE.Material; depth?: THREE.Material }
interface Level { to: number; meshes: THREE.InstancedMesh[]; n: number }
const F = new THREE.Frustum(), PV = new THREE.Matrix4(), BALL = new THREE.Sphere(), WHITE = new THREE.Color(1, 1, 1);

/** Copies are kept by neighbourhood, so a wood behind you or beyond reach costs one test, not a thousand. */
const BLOCK = 120;
interface Block { x: number; y: number; z: number; r: number; list: Copy[] }
class Kind {
  readonly levels: Level[];
  readonly blocks: Block[] = [];
  constructor(copies: Copy[], levels: Array<{ to: number; parts: Part[]; shadow: boolean; cap: number }>, group: THREE.Group) {
    const by = new Map<string, Copy[]>();
    for (const c of copies) { const k = `${Math.floor(c.x / BLOCK)},${Math.floor(c.z / BLOCK)}`, l = by.get(k); if (l) l.push(c); else by.set(k, [c]); }
    for (const list of by.values()) {
      let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9, big = 0;
      for (const c of list) { x0 = Math.min(x0, c.x); y0 = Math.min(y0, c.y); z0 = Math.min(z0, c.z); x1 = Math.max(x1, c.x); y1 = Math.max(y1, c.y); z1 = Math.max(z1, c.z); big = Math.max(big, c.r); }
      this.blocks.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + big + 3, list });
    }
    this.levels = levels.map((l) => ({
      to: l.to, n: 0,
      meshes: l.parts.map((p) => {
        const m = new THREE.InstancedMesh(p.geo, p.mat, Math.max(1, Math.min(l.cap, copies.length)));
        m.count = 0;
        m.castShadow = l.shadow;
        m.receiveShadow = true;
        m.frustumCulled = false;
        m.setColorAt(0, WHITE);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (p.depth) m.customDepthMaterial = p.depth;
        group.add(m);
        return m;
      }),
    }));
  }
}
export class Scatter {
  readonly group = new THREE.Group();
  private kinds: Kind[] = [];
  private seen = new THREE.Vector3(1e9, 0, 0);
  private dir = new THREE.Vector3();
  private look = new THREE.Vector3();
  private dirty = true;
  scale = 1;
  add(copies: Copy[], levels: Array<{ to: number; parts: Part[]; shadow: boolean; cap?: number }>): void { if (copies.length) this.kinds.push(new Kind(copies, levels.map((l) => ({ cap: 4000, ...l })), this.group)); }
  touch(): void { this.dirty = true; }
  /** Re-sorts copies into levels when the view has moved enough to matter. */
  update(cam: THREE.PerspectiveCamera): void {
    cam.getWorldDirection(this.look);
    if (!this.dirty && cam.position.distanceToSquared(this.seen) < 1.5 && this.look.dot(this.dir) > 0.9985) return;
    this.dirty = false;
    this.seen.copy(cam.position);
    this.dir.copy(this.look);
    F.setFromProjectionMatrix(PV.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const zoom = 74 / cam.fov, c = cam.position;
    for (const k of this.kinds) {
      for (const l of k.levels) l.n = 0;
      const reach = k.levels[k.levels.length - 1]!.to * zoom * this.scale;
      for (const b of k.blocks) {
        const away = Math.sqrt((b.x - c.x) ** 2 + (b.y - c.y) ** 2 + (b.z - c.z) ** 2) - b.r;
        if (away > reach) continue;
        BALL.center.set(b.x, b.y, b.z); BALL.radius = b.r + (away < 60 ? 16 : 0);
        if (!F.intersectsSphere(BALL)) continue;
       for (const o of b.list) {
        if (o.gone) continue;
        const d = Math.sqrt((o.x - c.x) ** 2 + (o.y - c.y) ** 2 + (o.z - c.z) ** 2) / (zoom * this.scale);
        let i = 0;
        while (i < k.levels.length && d > k.levels[i]!.to) i++;
        const l = k.levels[i];
        if (!l) continue;
        // Keep things just out of view while they are close enough to throw a shadow into it.
        BALL.center.set(o.x, o.y, o.z);
        BALL.radius = o.r + (d < 60 ? 16 : 3);
        if (!F.intersectsSphere(BALL)) continue;
        if (l.n >= l.meshes[0]!.instanceMatrix.count) continue;
        for (const m of l.meshes) { m.setMatrixAt(l.n, o.m); m.setColorAt(l.n, o.tint ?? WHITE); }
        l.n++;
       }
      }
      for (const l of k.levels) for (const m of l.meshes) {
        m.count = l.n;
        m.visible = l.n > 0;
        m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, l.n * 16); m.instanceMatrix.needsUpdate = true;
        m.instanceColor!.clearUpdateRanges(); m.instanceColor!.addUpdateRange(0, l.n * 3); m.instanceColor!.needsUpdate = true;
      }
    }
  }
}
