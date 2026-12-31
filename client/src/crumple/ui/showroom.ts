/** The menu's backdrop: the chosen car on a turntable in a lit studio, in its own small scene. */
import * as THREE from 'three';
import { carById } from '../sim/specs';
import { Vehicle } from '../sim/vehicle';
import { loadCar } from '../render/carModel';
import { CarView } from '../render/carView';
import { structureOf } from '../race/session';

export class Showroom {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
  private readonly turn = new THREE.Group();
  private view: CarView | null = null;
  private want = '';
  private yaw = 0.62;
  private spin = 0;
  /** Length of the car on show (m). */
  private long = 4.6;
  error: string | null = null;
  /** Share of the window (from the left) covered by the menu panel. */
  inset = 0;
  onError: ((m: string) => void) | null = null;

  constructor(renderer: THREE.WebGLRenderer) {
    const s = this.scene;
    s.background = new THREE.Color('#15171a');
    s.fog = new THREE.Fog('#15171a', 14, 34);
    s.environment = studio(renderer);
    s.environmentIntensity = 0.85;
    const key = new THREE.SpotLight('#fff3e2', 260, 30, 0.62, 0.8, 1.7);
    key.position.set(-4.5, 7, -4.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 6;
    s.add(key, key.target);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ color: '#2a2c2f', roughness: 0.55, metalness: 0 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    // Crash-lab floor: a measuring grid and the quartered target the car stands on.
    const marks = new THREE.Mesh(new THREE.RingGeometry(3.28, 3.34, 96), new THREE.MeshStandardMaterial({ color: '#e9b91c', roughness: 0.7 }));
    marks.rotation.x = -Math.PI / 2;
    marks.position.y = 0.004;
    const ticks = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.03, 0.22), new THREE.MeshStandardMaterial({ color: '#cfcdc5', roughness: 0.8 }), 72);
    const o = new THREE.Object3D();
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      o.position.set(Math.cos(a) * 3.55, 0.004, Math.sin(a) * 3.55);
      o.rotation.set(-Math.PI / 2, 0, -a + Math.PI / 2);
      o.scale.set(1, i % 6 ? 0.5 : 1, 1);
      o.updateMatrix();
      ticks.setMatrixAt(i, o.matrix);
    }
    s.add(floor, marks, ticks, this.turn);
  }

  async show(id: string, paint: string): Promise<void> {
    const key = `${id}${paint}`;
    if (key === this.want) return;
    const same = this.view && this.view.vehicle.spec.id === id;
    this.want = key;
    if (same) return this.view!.setPaint(paint);
    try {
      const spec = carById(id);
      const tpl = await loadCar(spec);
      if (this.want !== key) return;
      const v = new Vehicle(spec, structureOf(spec));
      v.place(0, 0, 0, 0);
      const old = this.view;
      this.view = new CarView(this.scene, v, tpl, paint);
      this.view.enableDash();
      old?.dispose();
      this.error = null;
      const S = spec.shape;
      this.long = S.zR - S.zF;
    } catch (e) {
      this.want = '';
      this.error = e instanceof Error ? e.message : String(e);
      this.onError?.(this.error);
    }
  }

  /** Drag to turn. */
  nudge(dx: number): void {
    this.spin = -dx * 0.35;
  }

  update(dt: number, w: number, h: number): void {
    this.spin += (0.11 - this.spin) * Math.min(1, dt * 1.6);
    this.yaw += this.spin * dt;
    const v = this.view?.vehicle;
    if (v) {
      v.place(0, 0, 0, this.yaw);
      v.steer = 0.35;
      for (const wh of v.wheels) {
        const f = v.frame;
        const a = wh.front ? 0.24 : 0;
        const c = Math.cos(a),
          s = Math.sin(a);
        wh.ax = f.rx * c - f.fx * s;
        wh.ay = 0;
        wh.az = f.rz * c - f.fz * s;
      }
      this.view!.update(dt);
    }
    const narrow = w / h < 1;
    const c = this.cam;
    c.aspect = w / h;
    c.fov = narrow ? 46 : 31;
    // Shift the picture so the car sits in the part of the window the panel leaves free.
    c.setViewOffset(w, h, -w * this.inset * 0.5, narrow ? h * 0.2 : h * 0.11, w, h);
    // Far enough back for the car to fit there side on.
    const wide = (w * (1 - this.inset)) / h;
    const dist = Math.max(4.7 + this.long * 0.62, (this.long + 0.5) / (2 * Math.tan((c.fov * Math.PI) / 360) * 0.94 * wide) + 1);
    c.position.set(0, 1.55, -dist);
    c.lookAt(0, 0.62, 0);
    c.updateProjectionMatrix();
  }
}

/** Soft boxes in a dark room, for long clean highlights along the panels. */
function studio(renderer: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene();
  s.background = new THREE.Color('#1b1d20');
  const box = (w: number, h: number, x: number, y: number, z: number, i: number, c = '#ffffff') => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0.5, 0);
    s.add(m);
  };
  box(9, 2.6, 0, 7, -1, 7);
  box(1.2, 5, -8, 3, -3, 5, '#fff0dc');
  box(1.2, 5, 8, 3, -3, 4, '#e3eeff');
  box(8, 0.6, 0, 2.4, 9, 2.2);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(20, 32), new THREE.MeshBasicMaterial({ color: '#2b2d30' }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.5;
  s.add(floor);
  const pm = new THREE.PMREMGenerator(renderer);
  const t = pm.fromScene(s, 0.02).texture;
  pm.dispose();
  return t;
}
