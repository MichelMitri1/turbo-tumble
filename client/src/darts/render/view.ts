import * as THREE from 'three';
import { BOARD } from '../sim/board';
import { at, type Launch } from '../sim/flight';
import { boardMesh } from './board';
import { dartMesh, type DartSet } from './dart';
import { buildVenue, type Venue, type VenueId } from './venue';

/**
 * The darts view: you at the oche looking at the board (zoomable), your dart in hand, the aim on the
 * board, darts in flight along their real arc, sticking in at the angle they arrive (with a crisp
 * shadow from the board light), bouncing off the wire, and pulled out between visits.
 */
interface Stuck {
  mesh: THREE.Group;
  /** Falling (a bounce-out): velocity and spin. */
  fall?: { v: THREE.Vector3; spin: THREE.Vector3 };
  out?: number;
}

interface Flying {
  mesh: THREE.Group;
  launch: Launch;
  t: number;
  bounced: boolean;
  done: () => void;
}

export class DartsView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(24, 16 / 9, 0.02, 60);
  readonly venue: Venue;
  private readonly reticle: THREE.Group;
  private readonly spread: THREE.Mesh;
  private hand: THREE.Group | null = null;
  private handSet: DartSet | null = null;
  private draw = 0;
  private readonly stuck: Stuck[] = [];
  private readonly flying: Flying[] = [];
  /** View: zoom (field of view) and a gentle look towards the aim. */
  fov = 20;
  private look = new THREE.Vector3(0, BOARD.height, 0);
  private lookWant = new THREE.Vector3(0, BOARD.height, 0);

  constructor(venueId: VenueId) {
    this.venue = buildVenue(venueId);
    this.scene.add(this.venue.group);
    this.scene.background = new THREE.Color(this.venue.sky);
    this.scene.fog = new THREE.Fog(this.venue.sky, 6, 18);
    const board = boardMesh();
    board.position.set(0, BOARD.height, 0);
    this.scene.add(board);
    this.lights(venueId);
    // The aim: a thin ring and a dot on the board face, plus a faint circle for the sway.
    this.reticle = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.0055, 0.0075, 32), new THREE.MeshBasicMaterial({ color: '#e7f53a', transparent: true, opacity: 0.9, depthTest: false }));
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0016, 16), new THREE.MeshBasicMaterial({ color: '#e7f53a', depthTest: false }));
    this.spread = new THREE.Mesh(new THREE.RingGeometry(0.98, 1, 48), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.18, depthTest: false }));
    this.reticle.add(ring, dot, this.spread);
    this.reticle.renderOrder = 10;
    this.reticle.traverse((o) => (o.renderOrder = 10));
    this.scene.add(this.reticle);
    this.camera.position.set(0, BOARD.height - 0.03, BOARD.oche + 0.12);
    this.scene.add(this.camera);
  }

  private lights(v: VenueId): void {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(v === 'pub' ? '#ffd9a8' : '#cfe0ff', v === 'pub' ? '#2a1608' : '#101218', v === 'stage' ? 0.25 : 0.55));
    // The board light: from above and in front, casting the darts' shadows on the face.
    const key = new THREE.SpotLight(v === 'pub' ? '#ffd8a0' : '#ffffff', v === 'stage' ? 9 : 6, 6, 0.42, 0.55, 1.2);
    key.position.set(0, BOARD.height + 1.1, 1.2);
    key.target.position.set(0, BOARD.height, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 3;
    key.shadow.bias = -0.0004;
    s.add(key, key.target);
    if (v === 'stage') {
      // Front fill so the board reads on TV, and coloured rims from the stage rig.
      const fill = new THREE.DirectionalLight('#ffffff', 0.45);
      fill.position.set(0, 1.8, 4);
      s.add(fill);
      for (const [x, c] of [[-3, '#3d8bff'], [3, '#ff5a3c']] as const) {
        const rim = new THREE.PointLight(c, 6, 8);
        rim.position.set(x, 3, 2);
        s.add(rim);
      }
    } else {
      const fill = new THREE.PointLight(v === 'pub' ? '#ffcf8a' : '#e8f0ff', v === 'pub' ? 4 : 5, 8);
      fill.position.set(0, 2.4, 2.4);
      s.add(fill);
    }
  }

  setAspect(a: number): void {
    this.camera.aspect = a;
    this.applyFov();
  }

  private applyFov(): void {
    // Portrait screens need more height to fit the board.
    this.camera.fov = this.camera.aspect < 1 ? this.fov * 1.6 : this.fov;
    this.camera.updateProjectionMatrix();
  }

  zoom(delta: number): void {
    this.fov = Math.max(11, Math.min(34, this.fov * Math.exp(delta * 0.0012)));
    this.applyFov();
  }

  /** The aim on the board (board coords, m), and how far the hand is swaying (m). */
  setAim(x: number, y: number, show: boolean, sway = 0.01): void {
    this.reticle.visible = show;
    this.reticle.position.set(x, BOARD.height + y, 0.004);
    this.spread.scale.setScalar(Math.max(0.006, sway));
    // The view leans gently towards where you're aiming (a real player's eyes follow the target).
    this.lookWant.set(x * 0.35, BOARD.height + y * 0.35, 0);
  }

  /** Your next dart, held up by your face; `draw` 0 … 1 pulls it back for the throw. */
  holdDart(set: DartSet | null, draw = 0): void {
    if (set !== this.handSet) {
      if (this.hand) this.camera.remove(this.hand);
      this.hand = set ? dartMesh(set) : null;
      this.handSet = set;
      if (this.hand) this.camera.add(this.hand);
    }
    this.draw = draw;
  }

  /** Throw: fly `launch`, then stick (or bounce out). */
  throwDart(launch: Launch, set: DartSet, bounced: boolean, done: () => void): void {
    const mesh = dartMesh(set);
    this.scene.add(mesh);
    this.flying.push({ mesh, launch, t: 0, bounced, done });
  }

  /** Pull the darts out (between visits). */
  clear(): void {
    for (const s of this.stuck)
      if (s.out === undefined) {
        s.out = 0;
        // Their own materials to fade (the set's are shared with the dart in your hand).
        s.mesh.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.material) m.material = (m.material as THREE.Material).clone();
        });
      }
  }

  get flightBusy(): boolean {
    return this.flying.length > 0;
  }

  update(dt: number): void {
    // Flights.
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i]!;
      f.t += dt;
      const t = Math.min(f.t, f.launch.t);
      const { pos, dir } = at(f.launch, t);
      f.mesh.position.set(...pos);
      f.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(...dir));
      if (f.t >= f.launch.t) {
        this.flying.splice(i, 1);
        const d = new THREE.Vector3(...dir);
        if (f.bounced) {
          // Off the wire: a small rebound and down to the floor.
          f.mesh.position.set(...pos).addScaledVector(d, -0.01);
          this.stuck.push({ mesh: f.mesh, fall: { v: new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.4, 1.1), spin: new THREE.Vector3(Math.random() * 8, Math.random() * 4, Math.random() * 6) } });
        } else {
          // Tip ~6 mm into the sisal.
          f.mesh.position.set(f.launch.impact[0], BOARD.height + f.launch.impact[1], 0).addScaledVector(d, 0.006);
          this.stuck.push({ mesh: f.mesh });
        }
        f.done();
      }
    }
    // Stuck darts: bounce-outs fall; pulled darts slide out and vanish.
    for (let i = this.stuck.length - 1; i >= 0; i--) {
      const s = this.stuck[i]!;
      if (s.fall) {
        s.fall.v.y -= 9.81 * dt;
        s.mesh.position.addScaledVector(s.fall.v, dt);
        s.mesh.rotation.x += s.fall.spin.x * dt;
        s.mesh.rotation.z += s.fall.spin.z * dt;
        if (s.mesh.position.y < 0.01) {
          s.mesh.position.y = 0.01;
          s.fall.v.set(0, 0, 0);
          s.fall.spin.set(0, 0, 0);
        }
      }
      if (s.out !== undefined) {
        s.out += dt;
        s.mesh.position.z += dt * 0.6;
        s.mesh.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.Material | undefined;
          if (m) {
            m.transparent = true;
            m.opacity = Math.max(0, 1 - s.out! * 3);
          }
        });
        if (s.out > 0.35) {
          this.scene.remove(s.mesh);
          this.stuck.splice(i, 1);
        }
      }
    }
    // The dart in hand: bottom right, pointing at the board, drawn back for the throw.
    if (this.hand) {
      const d = this.draw;
      // Far enough from the eye to look like a dart in a hand (not a pole across the view).
      this.hand.position.set(0.075 + d * 0.01, -0.055 + d * 0.012, -0.42 + d * 0.08);
      this.hand.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(-0.12, 0.2 - d * 0.12, -1).normalize());
    }
    // Camera: eyes over the oche, easing towards the target.
    this.look.lerp(this.lookWant, Math.min(1, dt * 4));
    this.camera.lookAt(this.look);
  }

  dispose(): void {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }
}
