import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DART, JACK_HEX, type Surface } from '../sim/world';
import { pos, vel, timeToZ, type Launch } from '../sim/flight';
import type { Outcome } from '../sim/physics';
import { dartMesh } from './dart';
import { buildVenue, matMesh, W, type Venue } from './venue';

/**
 * The view: you at the toss line, the floor (or table) ahead, your dart in hand, an aim ring on the
 * surface and (on the easier settings) the start of your arc. Darts fly their real arcs nose-first,
 * then: seal with a squash and a springy wobble; bounce and skitter onto their side; clip a stem and
 * glance off; peel slowly and flop over. Knocked darts topple. After a round the camera rises over
 * the jack to measure.
 */
type Pose = { p: THREE.Vector3; q: THREE.Quaternion };

interface Anim {
  mesh: THREE.Group;
  kind: 'stand' | 'hop' | 'topple' | 'still';
  t: number;
  /** stand: where the cup sits; the settled lean and the arrival lean (sim tilt vectors). */
  base?: THREE.Vector3;
  lean?: [number, number];
  wob?: [number, number];
  peelAt?: number;
  rest?: { x: number; y: number; z: number; yaw: number };
  from?: Pose;
  to?: Pose;
  dur?: number;
  hopH?: number;
  spin?: number;
  fade?: number;
}

interface Flight {
  mesh: THREE.Group;
  launch: Launch;
  t: number;
  tEnd: number;
  /** Called at contact; returns what happens next (null = wait, e.g. online outcome not here yet). */
  contact: () => Outcome | null;
  id: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const tmpV = new THREE.Vector3();

/** The dart's orientation for a sim axis (cup → back). */
function quatFor(axis: [number, number, number]): THREE.Quaternion {
  const a = new THREE.Vector3(axis[0], axis[2], -axis[1]).normalize();
  return new THREE.Quaternion().setFromUnitVectors(UP, a);
}
function standPose(x: number, y: number, z: number, lean: [number, number]): Pose {
  return { p: W(x, y, z), q: quatFor([lean[0], lean[1], 1]) };
}
function lyingPose(r: { x: number; y: number; z: number; yaw: number }): Pose {
  return { p: W(r.x, r.y, r.z + DART.cupR - 0.001), q: quatFor([Math.cos(r.yaw), Math.sin(r.yaw), -0.05]) };
}

export class StickyView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.02, 400);
  readonly venue: Venue;
  private readonly anims = new Map<number, Anim>();
  private flying: Flight | null = null;
  private readonly reticle = new THREE.Group();
  private readonly spread: THREE.Mesh;
  private readonly arc: THREE.Line;
  private readonly measureGroup = new THREE.Group();
  private mat: THREE.Mesh | null = null;
  private hand: THREE.Group | null = null;
  private handKey = '';
  private draw = 0;
  private eye = W(0, -0.12, 1.62);
  private eyeWant = this.eye.clone();
  private look: THREE.Vector3;
  private lookWant: THREE.Vector3;
  private baseFov = 30;
  /** 'aim' at the toss line, or 'over' (looking down on a spot). */
  mode: 'aim' | 'over' = 'aim';

  constructor(
    readonly surface: Surface,
    renderer: THREE.WebGLRenderer,
  ) {
    this.venue = buildVenue(surface);
    this.scene.add(this.venue.group);
    this.scene.background = this.venue.sky;
    this.scene.fog = new THREE.Fog(this.venue.sky, ...this.venue.fog);
    const pm = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = surface.id === 'rooftop' ? 0.18 : surface.id === 'patio' ? 0.45 : 0.6;
    pm.dispose();
    // Aim: a cup-sized ring on the surface, a dot, and a faint circle for the hand's sway.
    const z = surface.z + 0.003;
    const ringM = new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.95, toneMapped: false });
    const edgeM = new THREE.MeshBasicMaterial({ color: '#1b1430', transparent: true, opacity: 0.7 });
    const edge = new THREE.Mesh(new THREE.RingGeometry(DART.cupR * 0.7, DART.cupR * 1.25, 40), edgeM);
    const ring = new THREE.Mesh(new THREE.RingGeometry(DART.cupR * 0.82, DART.cupR * 1.12, 40), ringM);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0045, 16), ringM);
    ring.position.y = dot.position.y = 0.0004;
    this.spread = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 48), new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.45, toneMapped: false }));
    for (const m of [edge, ring, dot, this.spread]) {
      m.rotation.x = -Math.PI / 2;
      this.reticle.add(m);
    }
    this.reticle.position.y = z;
    this.scene.add(this.reticle);
    this.arc = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: '#ffffff', dashSize: 0.05, gapSize: 0.04, transparent: true, opacity: 0.55 }));
    this.arc.frustumCulled = false;
    this.scene.add(this.arc);
    this.scene.add(this.measureGroup);
    this.look = W(surface.home[0], surface.home[1], surface.z);
    this.lookWant = this.look.clone();
    this.camera.position.copy(this.eye);
    this.scene.add(this.camera);
  }

  setMat(kind: 'target' | 'tictac' | null, at: [number, number]): void {
    if (this.mat) this.scene.remove(this.mat);
    this.mat = kind ? matMesh(kind, at, this.surface.z) : null;
    if (this.mat) this.scene.add(this.mat);
  }

  private setFov(f: number): void {
    if (this.baseFov === f) return;
    this.baseFov = f;
    this.setAspect(this.camera.aspect);
  }

  setAspect(a: number): void {
    this.camera.aspect = a;
    this.camera.fov = a < 1 ? this.baseFov * 1.6 : this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  /** The aim (sim x, y on the surface), the hand's sway radius, and the arc to preview (fraction shown). */
  setAim(x: number, y: number, show: boolean, sway: number, arc: Launch | null, arcFrac: number): void {
    this.reticle.visible = show;
    this.reticle.position.x = x;
    this.reticle.position.z = -y;
    this.spread.scale.setScalar(Math.max(0.02, sway));
    if (arc && show && arcFrac > 0) {
      const tEnd = Math.max(0.05, timeToZ(arc, this.surface.z));
      const pts: THREE.Vector3[] = [];
      const N = 48;
      for (let i = 0; i <= N * arcFrac; i++) {
        const p = pos(arc, (i / N) * tEnd);
        pts.push(W(p[0], p[1], p[2]));
      }
      this.arc.geometry.dispose();
      this.arc.geometry = new THREE.BufferGeometry().setFromPoints(pts);
      this.arc.computeLineDistances();
      this.arc.visible = true;
    } else this.arc.visible = false;
    if (this.mode === 'aim' && show) this.lookAt(x * 0.75 + this.surface.home[0] * 0.25, y * 0.75 + this.surface.home[1] * 0.25);
  }

  lookAt(x: number, y: number): void {
    this.lookWant.copy(W(x, y, this.surface.z));
  }

  /** Back at the toss line. */
  aimView(): void {
    this.setFov(30);
    this.mode = 'aim';
    this.eyeWant.copy(W(0, -0.12, 1.62));
  }
  /** Down over a spot (to measure, or to have a look). */
  overView(x: number, y: number, h = 0.95): void {
    this.setFov(40);
    this.mode = 'over';
    this.eyeWant.copy(W(x, y - 0.42, this.surface.z + h));
    this.lookWant.copy(W(x, y + 0.02, this.surface.z));
  }

  /** The dart in your hand (colour, or null), drawn back 0 … 1. */
  holdDart(hex: string | null, jack: boolean, draw = 0): void {
    const key = hex ? `${hex}${jack}` : '';
    if (key !== this.handKey) {
      if (this.hand) this.camera.remove(this.hand);
      this.hand = hex ? dartMesh(hex, jack) : null;
      this.handKey = key;
      if (this.hand) {
        this.hand.traverse((o) => (o.castShadow = false));
        this.camera.add(this.hand);
      }
    }
    this.draw = draw;
  }

  /**
   * Throw a dart (new piece `id`). It flies `launch` until `tEnd` (contact), then asks `contact()`
   * for the outcome (online, it may not be here yet — it waits at the contact point).
   */
  throwDart(id: number, hex: string, jack: boolean, launch: Launch, tEnd: number, contact: () => Outcome | null): void {
    const mesh = dartMesh(hex, jack);
    this.scene.add(mesh);
    this.flying = { mesh, launch, t: 0, tEnd, contact, id };
  }

  get flightBusy(): boolean {
    return !!this.flying;
  }

  /** What happens at contact: the new dart sticks / bounces; any it knocked topple. */
  private land(f: Flight, o: Outcome): void {
    const v = vel(f.launch, o.tHit);
    const sp = Math.hypot(...v) || 1;
    // The arrival lean (axis = against the travel): tips back toward the thrower, then springs.
    const wob: [number, number] = [Math.max(-1.2, Math.min(1.2, v[0] / v[2])), Math.max(-1.2, Math.min(1.2, v[1] / v[2]))];
    const a: Anim = { mesh: f.mesh, kind: 'still', t: 0 };
    if (o.stuck) {
      a.kind = 'stand';
      a.base = W(o.x, o.y, o.base);
      a.lean = o.lean;
      a.wob = wob;
      if (o.peel) {
        a.peelAt = o.peel;
        a.rest = { x: o.x + o.lean[0] * 0.6 + Math.sign(o.lean[0] || 1) * 0.02, y: o.y + o.lean[1] * 0.6 + 0.04, z: o.base, yaw: Math.atan2(o.lean[1] || 0.1, o.lean[0] || 0.1) };
      }
    } else {
      const p = pos(f.launch, o.tHit);
      a.kind = 'hop';
      a.from = { p: W(p[0], p[1], p[2]), q: quatFor([-v[0] / sp, -v[1] / sp, -v[2] / sp]) };
      a.to = lyingPose(o.rest);
      const d = Math.hypot(o.rest.x - p[0], o.rest.y - p[1]);
      a.dur = 0.28 + Math.min(0.4, d * 0.9);
      a.hopH = 0.03 + Math.min(0.14, o.speed * 0.012) * (o.hit === 'miss' ? 0.5 : 1);
      a.spin = (Math.random() - 0.5) * 9;
    }
    this.anims.set(f.id, a);
    for (const k of o.knocked) this.topple(k.id, k.rest);
  }

  /** Knock a standing dart over onto `rest`. */
  topple(id: number, rest: { x: number; y: number; z: number; yaw: number }): void {
    const a = this.anims.get(id);
    if (!a) return;
    a.kind = 'topple';
    a.t = 0;
    a.from = { p: a.mesh.position.clone(), q: a.mesh.quaternion.clone() };
    a.to = lyingPose(rest);
    a.dur = 0.42;
    a.mesh.scale.set(1, 1, 1);
  }

  /** Place a piece without animation (joining a game in progress, or a redraw). */
  place(id: number, hex: string, jack: boolean, up: boolean, x: number, y: number, z: number, lean: [number, number], rest?: { x: number; y: number; z: number; yaw: number }): void {
    const mesh = dartMesh(hex, jack);
    const pose = up || !rest ? standPose(x, y, z, lean) : lyingPose(rest);
    mesh.position.copy(pose.p);
    mesh.quaternion.copy(pose.q);
    this.scene.add(mesh);
    this.anims.set(id, { mesh, kind: 'still', t: 0 });
  }

  /** Fade pieces out (removed by the rules), or all of them (a new round). */
  remove(ids: number[] | 'all'): void {
    for (const [id, a] of this.anims) {
      if (ids !== 'all' && !ids.includes(id)) continue;
      if (a.fade !== undefined) continue;
      a.fade = 0;
      a.mesh.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.material) m.material = (m.material as THREE.Material).clone();
      });
    }
    if (ids === 'all') this.clearMeasure();
  }

  /** The measure: lines from the jack to each player's best dart, rings round them. */
  measure(jack: { x: number; y: number }, items: Array<{ x: number; y: number; hex: string; best: boolean }>): void {
    this.clearMeasure();
    const z = this.surface.z + 0.004;
    for (const it of items) {
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([W(jack.x, jack.y, z), W(it.x, it.y, z)]), new THREE.LineBasicMaterial({ color: it.hex, transparent: true, opacity: 0.95 }));
      this.measureGroup.add(line);
      const ring = new THREE.Mesh(new THREE.RingGeometry(DART.cupR * 1.25, DART.cupR * (it.best ? 1.6 : 1.4), 40), new THREE.MeshBasicMaterial({ color: it.best ? '#ffffff' : it.hex, transparent: true, opacity: it.best ? 0.95 : 0.6 }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(W(it.x, it.y, z));
      this.measureGroup.add(ring);
    }
  }
  clearMeasure(): void {
    for (const c of [...this.measureGroup.children]) {
      this.measureGroup.remove(c);
      (c as THREE.Mesh).geometry?.dispose();
    }
  }

  /** Screen position (px) of a sim point. */
  project(x: number, y: number, z: number, w: number, h: number): [number, number, boolean] {
    tmpV.copy(W(x, y, z)).project(this.camera);
    return [(tmpV.x * 0.5 + 0.5) * w, (-tmpV.y * 0.5 + 0.5) * h, tmpV.z < 1];
  }

  update(dt: number): void {
    // The dart in flight.
    const f = this.flying;
    if (f) {
      f.t = Math.min(f.t + dt, f.tEnd);
      const p = pos(f.launch, f.t);
      const v = vel(f.launch, f.t);
      const sp = Math.hypot(...v) || 1;
      f.mesh.position.copy(W(p[0], p[1], p[2]));
      // Nose first, with a little fin wobble.
      const w = Math.sin(f.t * 38) * 0.05 * Math.exp(-f.t * 2);
      f.mesh.quaternion.copy(quatFor([-v[0] / sp + w, -v[1] / sp, -v[2] / sp + w * 0.5]));
      // Eyes follow it up the arc and down onto where it's going.
      if (this.mode === 'aim') {
        const e = pos(f.launch, f.tEnd);
        const k = Math.min(1, f.t / Math.max(0.05, f.tEnd));
        this.lookWant.copy(W(p[0], p[1], p[2])).lerp(W(e[0], e[1], e[2]), k < 0.35 ? 0.35 : 0.35 + ((k - 0.35) / 0.65) * 0.65);
      }
      if (f.t >= f.tEnd) {
        const o = f.contact();
        if (o) {
          this.flying = null;
          this.land(f, o);
        }
      }
    }
    // Pieces.
    for (const [id, a] of this.anims) {
      a.t += dt;
      if (a.kind === 'stand') {
        // The springy settle: from the arrival lean through upright to its own lean.
        const e = Math.exp(-a.t / 0.22);
        const c = Math.cos(a.t * 2 * Math.PI * 5.2);
        let lx = a.lean![0] + (a.wob![0] * 0.55 - a.lean![0]) * e * c;
        let ly = a.lean![1] + (a.wob![1] * 0.55 - a.lean![1]) * e * c;
        // A peeling dart starts to rock before it lets go.
        if (a.peelAt !== undefined) {
          const k = Math.min(1, a.t / a.peelAt);
          lx += Math.sin(a.t * 14) * 0.08 * k;
          ly += Math.cos(a.t * 11) * 0.05 * k;
        }
        const pose = standPose(0, 0, 0, [lx, ly]);
        a.mesh.position.copy(a.base!);
        a.mesh.quaternion.copy(pose.q);
        const sq = Math.exp(-a.t / 0.05);
        a.mesh.scale.set(1 + 0.12 * sq, 1 - 0.22 * sq, 1 + 0.12 * sq);
        if (a.peelAt !== undefined && a.t >= a.peelAt && a.rest) {
          const rest = a.rest;
          a.peelAt = undefined;
          this.topple(id, rest);
        }
      } else if (a.kind === 'hop' || a.kind === 'topple') {
        const u = Math.min(1, a.t / a.dur!);
        if (a.kind === 'hop') {
          a.mesh.position.lerpVectors(a.from!.p, a.to!.p, u);
          a.mesh.position.y += a.hopH! * 4 * u * (1 - u);
          const eo = 1 - (1 - u) * (1 - u);
          a.mesh.quaternion.slerpQuaternions(a.from!.q, a.to!.q, eo);
          a.mesh.rotateOnWorldAxis(UP, a.spin! * (1 - u) * u);
        } else {
          // Falls over faster and faster, then a small bounce flat.
          const e = u * u;
          a.mesh.position.lerpVectors(a.from!.p, a.to!.p, e);
          a.mesh.quaternion.slerpQuaternions(a.from!.q, a.to!.q, e);
        }
        if (u >= 1) a.kind = 'still';
      }
      if (a.fade !== undefined) {
        a.fade += dt;
        const op = Math.max(0, 1 - a.fade * 2.5);
        a.mesh.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.Material | undefined;
          if (m) {
            m.transparent = true;
            m.opacity = op;
          }
        });
        a.mesh.position.y += dt * 0.15;
        if (op <= 0) {
          this.scene.remove(a.mesh);
          this.anims.delete(id);
        }
      }
    }
    // The dart in hand: low on the right, cup forward; drawn back for the toss.
    if (this.hand) {
      const d = this.draw;
      this.hand.position.set(0.17 + d * 0.01, -0.165 - d * 0.03, -0.85 + d * 0.12);
      this.hand.quaternion.setFromUnitVectors(UP, new THREE.Vector3(0.22, 0.34 - d * 0.2, 0.91).normalize());
      this.hand.visible = this.mode === 'aim';
    }
    // Camera.
    const k = Math.min(1, dt * (this.mode === 'over' ? 3 : this.flying ? 10 : 5));
    this.eye.lerp(this.eyeWant, k);
    this.look.lerp(this.lookWant, k);
    this.camera.position.copy(this.eye);
    this.camera.lookAt(this.look);
  }

  /** Where a dart in flight would leave the hand (for the jack's colour etc. the caller decides). */
  static readonly JACK = JACK_HEX;

  dispose(): void {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }
}
