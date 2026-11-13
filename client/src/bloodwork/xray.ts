/**
 * X-ray view: draws a subject's internal anatomy through the skin — bones (white, red when
 * fractured), organs (pink → dark when damaged), arteries (red), veins (blue), nerves and spinal
 * cord (yellow). Detailed surfaces share the injury volumes' locations and follow the skeleton.
 */
import * as THREE from 'three';
import type { Structure } from './anatomy';
import type { Subject } from './subject';
import { anatomyGeometry } from './anatomy-visual';

const COL = {
  broken: new THREE.Color('#ff3030'),
  artery: new THREE.Color('#ff2a2a'),
  vein: new THREE.Color('#3a6dff'),
  nerve: new THREE.Color('#ffd84a'),
  dead: new THREE.Color('#401010'),
};

const isVein = (s: Structure): boolean => /vein|jugular|vena|ivc/i.test(s.id + s.name);

export class XRay {
  readonly group = new THREE.Group();
  private subject: Subject | null = null;
  private envelope: THREE.SkinnedMesh | null = null;
  private items: { s: Structure; mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }[] = [];

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.group.renderOrder = 10;
  }

  private build(s: Subject): void {
    // Its geometry and skeleton belong to the body; only the mask material is owned here.
    (this.envelope?.material as THREE.Material | undefined)?.dispose();
    for (const it of this.items) {
      it.mesh.geometry.dispose();
      it.mat.dispose();
    }
    this.group.clear();
    this.items = [];
    this.subject = s;
    this.envelope = s.body.createXrayEnvelope();
    if (this.envelope) this.group.add(this.envelope);
    for (const list of s.rag.plan.structures)
      for (const st of list) {
        const geo = anatomyGeometry(st, s.rag.plan);
        const mat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, roughness: st.kind === 'bone' ? .65 : .4, opacity: .8 });
        if (this.envelope) {
          mat.stencilWrite = true;
          mat.stencilWriteMask = 0;
          mat.stencilRef = 1;
          mat.stencilFunc = THREE.EqualStencilFunc;
        }
        const mesh = new THREE.Mesh(geo, mat);
        mesh.renderOrder = 10 + (st.kind === 'bone' ? 0 : st.kind === 'organ' || st.kind === 'brain' ? 1 : 2);
        mesh.matrixAutoUpdate = false;
        mesh.frustumCulled = false;
        this.group.add(mesh);
        this.items.push({ s: st, mesh, mat });
      }
  }

  update(s: Subject | null, on: boolean): void {
    this.group.visible = on && !!s;
    if (!on || !s) return;
    if (s !== this.subject) this.build(s);
    const p = s.phys;
    const t = performance.now() / 1000;
    for (const it of this.items) {
      const st = it.s;
      s.partMatrix(st.part, it.mesh.matrix);
      const ss = p.state(st);
      let c: THREE.Color | undefined;
      if (st.kind === 'bone' && ss.broken) c = COL.broken;
      else if (st.kind === 'vessel') c = isVein(st) ? COL.vein : COL.artery;
      else if (st.kind === 'nerve') c = COL.nerve;
      it.mat.color.set(c ?? '#ffffff');
      if (st.kind !== 'bone' && ss.dmg > 0.05) it.mat.color.lerp(COL.dead, Math.min(1, ss.dmg));
      // Damaged structures pulse.
      const hurt = ss.broken || (st.kind !== 'bone' && ss.dmg > 0.08);
      it.mat.opacity = hurt ? 0.7 + 0.25 * Math.sin(t * 8) : st.kind === 'organ' || st.kind === 'brain' ? 0.6 : 0.9;
    }
  }
}

