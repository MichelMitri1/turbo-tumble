/** Runs inside the dev page for tools/wf-motion.mjs: lays each movement out as a strip of poses, seen from the side or the front. */
import * as THREE from 'three';
import { Actor, SKINS, WHEEL } from '../client/src/windfall/render/people';
import { idle, type Player } from '../client/src/windfall/sim/game';
import { GUNS } from '../client/src/windfall/sim/config';
import { kitMesh } from '../client/src/windfall/render/scene';
import { RIDES, seatAt, type Ride } from '../client/src/windfall/sim/rides';
type Row = { name: string; n: number; dt: number; warm: number; set: (p: Player, t: number, look: { yaw: number; pitch: number }) => void; act?: (a: Actor, t: number) => void; front?: boolean; left?: boolean; close?: boolean; tool?: number; car?: (t: number) => Ride; tall?: boolean };
const gun = { k: 'gun' as const, id: 'drover', g: 2, mag: 30 }, pistol = { k: 'gun' as const, id: 'latch', g: 2, mag: 10 };
const go = (fwd: number, right = 0, it: Player['items'][0] = null, more: Partial<Player> = {}) => (p: Player) => { Object.assign(p, { vz: -fwd, vx: right, slot: it ? 1 : 0, items: [it, null, null, null, null], ...more }); p.input.bits = fwd > 5.5 ? 2 : 0; };
const jump = (v: number, it: Player['items'][0] = null) => (p: Player, t: number) => { const j = t - 0.5, up = 7.4 - 19 * j, on = j < 0 || j > 0.78; go(v, 0, it)(p); p.vy = on ? 0 : up; p.onFloor = on; p.y = on ? 0 : 7.4 * j - 9.5 * j * j; };
const shot = { k: 'gun' as const, id: 'gatepost', g: 2, mag: 2 };
/** Someone in a seat, steering from one lock to the other, or a passenger turning to aim. */
const seat = (kind: number, n: number): Row => { const r = { id: 0, kind, x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, steer: 0, steam: 1, pitch: 0, roll: 0, floor: true, hp: 100, seats: [0], tint: 0, moved: true, knock: 0 } as Ride; return { name: `${n ? 'pass' : 'drive'}${kind}`, n: 5, dt: 0.5, warm: 0.4, set: (p, t, l) => { go(0, 0, n ? gun : null)(p); p.mode = 'ride'; p.ride = 0; p.seat = n; p.crouch = true; if (n) { l.yaw = (t - 1.4) * 1.2; p.input.bits = 8; } }, car: (t) => { r.steer = Math.sin((t - 0.4) * 1.6) * 0.6; return r; } }; };
/** One gun up close: at the hip, at the eye, going off, and three moments of a reload. */
const hands = (id: string, left: boolean): Row => { const it = { k: 'gun' as const, id, g: 2, mag: 5 }, d = GUNS[id]!.reload; return { name: id, n: 7, dt: 1, warm: 1, left, close: true, set: (p, t) => { go(0, 0, it)(p); const k = Math.ceil(t - 0.001) - 1, u = [0, 0, 0, 0.14, 0.30, 0.55, 0.83][k]!; p.input.bits = k === 1 || k === 2 ? 8 : 0; const into = t - k - (1 - u * d); p.reload = u && u * d <= 1 ? (into > 0 ? d - into : 0) : u ? Math.max(0.01, d - (t - (k + 1 - u * d))) : 0; if (u && t < k + 1 - u * d) p.reload = 0; }, act: (a, t) => { if (Math.abs(t - 2.962) < 0.009) a.fired(); } }; };
const ROWS: Record<string, Row> = {
  ...Object.fromEntries(Object.keys(GUNS).flatMap((id) => [[id, hands(id, false)], [`${id}L`, hands(id, true)]])),
  idle: { name: 'idle', n: 8, dt: 0.5, warm: 1, set: go(0) }, walk: { name: 'walk', n: 8, dt: 1.45 / 1.7 / 8, warm: 1, set: go(1.7) }, jog: { name: 'jog', n: 8, dt: 2.75 / 4.6 / 8, warm: 1, set: go(4.6) }, sprint: { name: 'sprint', n: 8, dt: 3.75 / 6.9 / 8, warm: 1, set: go(6.9) },
  jogfront: { name: 'jogfront', n: 8, dt: 2.75 / 4.6 / 8, warm: 1, set: go(4.6), front: true }, walkfront: { name: 'walkfront', n: 8, dt: 1.45 / 1.7 / 8, warm: 1, set: go(1.7), front: true },
  jump: { name: 'jump', n: 10, dt: 0.105, warm: 0.45, set: jump(4.6) }, hop: { name: 'hop', n: 10, dt: 0.105, warm: 0.45, set: jump(0) }, crouch: { name: 'crouch', n: 8, dt: 0.07, warm: 0.02, set: (p, t) => { go(0)(p); p.crouch = t > 0.04; } }, sneak: { name: 'sneak', n: 8, dt: 1.45 / 2.5 / 8, warm: 1, set: go(2.5, 0, null, { crouch: true }) },
  gunidle: { name: 'gunidle', n: 8, dt: 0.4, warm: 1, set: go(0, 0, gun) }, gunjog: { name: 'gunjog', n: 8, dt: 2.75 / 4.6 / 8, warm: 1, set: go(4.6, 0, gun) }, gunsprint: { name: 'gunsprint', n: 8, dt: 3.75 / 6.9 / 8, warm: 1, set: go(6.9, 0, gun) }, gunsneak: { name: 'gunsneak', n: 8, dt: 1.45 / 2.5 / 8, warm: 1, set: go(2.5, 0, gun, { crouch: true }) }, aim: { name: 'aim', n: 8, dt: 2.1 / 3.2 / 8, warm: 1, set: (p) => { go(3.2, 0, gun)(p); p.input.bits = 8; } },
  back: { name: 'back', n: 8, dt: 2.75 / 4.6 / 8, warm: 1, set: go(-4.6, 0, gun) }, strafe: { name: 'strafe', n: 8, dt: 2.75 / 4.6 / 8, warm: 1, set: go(0, 4.6, gun), front: true }, pistol: { name: 'pistol', n: 8, dt: 3.75 / 6.9 / 8, warm: 1, set: go(6.9, 0, pistol) }, gunjump: { name: 'gunjump', n: 10, dt: 0.105, warm: 0.45, set: jump(6.9, gun) },
  swing: { name: 'swing', n: 10, dt: 0.055, warm: 0.5, set: go(0), act: (a, t) => { if (Math.abs(t - 0.5) < 0.009) a.swung(); } }, out: { name: 'out', n: 10, dt: 0.11, warm: 0.5, set: (p, t) => { go(0, 0, gun)(p); if (t > 0.5) p.mode = 'out'; } }, turn: { name: 'turn', n: 10, dt: 0.12, warm: 0.6, set: (p, t, l) => { go(0)(p); l.yaw = Math.max(0, t - 0.6) * 1.6; }, front: true },
  glide: { name: 'glide', n: 9, dt: 0.42, warm: 1.2, set: (p, t) => { const mx = t < 2 ? 0 : t < 3.3 ? 1 : -1; go(12, mx * 9)(p); p.onFloor = false; p.vy = -6; p.mode = 'kite'; p.input.mx = mx; p.input.mz = 1; }, front: true, tall: true }, unfurl: { name: 'unfurl', n: 10, dt: 0.07, warm: 0.96, set: (p, t) => { go(12)(p); p.onFloor = false; p.vy = -20; p.mode = t < 1 ? 'dive' : 'kite'; p.input.mz = 1; }, tall: true },
  dives: { name: 'dives', n: 9, dt: 0.4, warm: 1.2, set: (p, t) => { const mx = t < 1.9 ? 0 : t < 3 ? 1 : 0; go(20, mx * 9)(p); p.onFloor = false; p.vy = t > 3.2 ? -36 : -24; p.mode = 'dive'; p.input.mx = mx; }, front: true }, leap: { name: 'leap', n: 10, dt: 0.12, warm: 0.36, set: (p, t) => { go(20)(p); p.onFloor = false; p.vy = -10; p.mode = t < 0.3 ? 'ferry' : 'dive'; } }, touch: { name: 'touch', n: 10, dt: 0.08, warm: 0.55, set: (p, t) => { go(9)(p); p.mode = t < 0.6 ? 'kite' : 'ground'; p.onFloor = t >= 0.6; p.vy = t < 0.6 ? -6 : 0; } },
  slide: { name: 'slide', n: 9, dt: 0.13, warm: 0.4, set: (p, t) => { go(t < 0.5 ? 6.9 : 8)(p); p.crouch = t > 0.5; p.slide = t > 0.5 && t < 1.3 ? 0.5 : 0; } }, load: { name: 'load', n: 11, dt: 0.21, warm: 0.42, set: (p, t) => { go(0, 0, gun)(p); p.reload = t > 0.4 && t < 2.6 ? 2.6 - t : 0; } }, loadp: { name: 'loadp', n: 10, dt: 0.15, warm: 0.42, set: (p, t) => { go(0, 0, pistol)(p); p.reload = t > 0.4 && t < 1.8 ? 1.8 - t : 0; } }, loads: { name: 'loads', n: 10, dt: 0.1, warm: 0.5, set: (p, t) => { go(0, 0, shot)(p); p.reload = t > 0.4 && t < 4.2 ? 4.2 - t : 0; } },
  pump: { name: 'pump', n: 9, dt: 0.08, warm: 0.46, set: (p) => { go(0, 0, shot)(p); p.input.bits = 8; }, act: (a, t) => { if (Math.abs(t - 0.5) < 0.009) a.fired(); } }, swap: { name: 'swap', n: 9, dt: 0.05, warm: 0.96, set: (p, t) => { go(0, 0, t < 1 ? gun : pistol)(p); } }, sights: { name: 'sights', n: 8, dt: 0.05, warm: 0.96, set: (p, t) => { go(0, 0, gun)(p); p.input.bits = t < 1 ? 0 : 8; } }, sightsfront: { name: 'sightsfront', n: 7, dt: 0.3, warm: 1.2, set: (p, t, l) => { go(0, 0, gun)(p); p.input.bits = 8; l.pitch = (t - 2) * 0.6; }, front: true },
  build: { name: 'build', n: 9, dt: 0.07, warm: 0.94, set: go(0), tool: 3, act: (a, t) => { if (Math.abs(t - 1) < 0.009) a.swung(); } }, buildrun: { name: 'buildrun', n: 8, dt: 2.75 / 4.6 / 8, warm: 1, set: go(4.6), tool: 3 }, gear: { name: 'gear', n: 6, dt: 0.4, warm: 1, set: go(0), tool: 7 }, wave: { name: 'wave', n: 8, dt: 0.13, warm: 0.5, set: (p) => { go(0)(p); p.emote = 1; }, front: true }, jig: { name: 'jig', n: 10, dt: 0.093, warm: 1, set: (p) => { go(0)(p); p.emote = 2; }, front: true }, bow: { name: 'bow', n: 9, dt: 0.27, warm: 0.05, set: (p) => { go(0)(p); p.emote = 3; } }, cheer: { name: 'cheer', n: 9, dt: 0.09, warm: 1, set: (p) => { go(0)(p); p.emote = 4; }, front: true },
  flinch: { name: 'flinch', n: 9, dt: 0.045, warm: 0.5, set: go(0, 0, gun), act: (a, t) => { if (Math.abs(t - 0.5) < 0.009) a.struck(0, 1, 1); } }, grab: { name: 'grab', n: 9, dt: 0.055, warm: 0.5, set: go(0, 0, gun), act: (a, t) => { if (Math.abs(t - 0.5) < 0.009) a.gesture('take'); } }, toss: { name: 'toss', n: 9, dt: 0.055, warm: 0.5, set: go(0, 0, gun), act: (a, t) => { if (Math.abs(t - 0.5) < 0.009) a.gesture('toss'); } },
  winded: { name: 'winded', n: 9, dt: 0.16, warm: 0.4, set: (p, t) => { go(0, 0, t < 0.5 ? gun : null)(p); p.down = t > 0.5; } }, crawl: { name: 'crawl', n: 8, dt: 0.13, warm: 2, set: (p) => { go(1.45)(p); p.down = true; } }, crawlfront: { name: 'crawlfront', n: 8, dt: 0.13, warm: 2, set: (p) => { go(1.45)(p); p.down = true; }, front: true },
  rise: { name: 'rise', n: 9, dt: 0.22, warm: 2, set: (p, t) => { go(0)(p); p.down = t < 3; p.aid = t < 3 ? t + 2 : 0; } }, helpup: { name: 'helpup', n: 8, dt: 0.25, warm: 0.4, set: (p, t) => { go(0, 0, t < 0.5 ? gun : null)(p); p.helps = t > 0.5 ? 1 : -1; p.crouch = t > 0.5; } },
  drive0: seat(0, 0), drive1: seat(1, 0), drive2: seat(2, 0), pass0: seat(0, 1), pass2: seat(2, 1),
  air: { name: 'air', n: 8, dt: 0.3, warm: 1.5, set: (p, t) => { go(8)(p); p.onFloor = false; p.vy = -6; p.mode = t < 2.6 ? 'dive' : 'kite'; } }, sip: { name: 'sip', n: 8, dt: 0.12, warm: 0.5, set: (p, t) => { go(0, 0, { k: 'cure', id: 'flask', n: 2 })(p); p.using = t > 0.55 ? t - 0.5 : 0; } },
};
let r: THREE.WebGLRenderer | null = null;
export function sheet(names: string[], skins: number[]): string[] {
  const W = 1900, H = 330;
  r ??= new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(W, H); r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true;
  return names.map((n, ni) => {
    const row = ROWS[n]!, s = new THREE.Scene(), gap = row.close ? 1.42 : row.tall ? (row.front ? 2.25 : 1.9) : row.car ? 2.9 : row.front ? 1.35 : 1.75, z = row.close ? 0.36 : row.tall ? 1.62 : /jump|hop|leap/.test(n) ? 1.45 : row.n > 8 ? 1.12 : 1, cam = new THREE.OrthographicCamera(-W / H * 1.28 * z, W / H * 1.28 * z, row.close ? 1.86 : 2.56 * z - 0.28, row.close ? 0.94 : -0.28, 0.1, 60);
    s.background = new THREE.Color(0x8fa3ad); s.add(new THREE.HemisphereLight(0xdfeaf2, 0x8a7a60, 2.2));
    const sun = new THREE.DirectionalLight(0xfff0d8, 3.4); sun.position.set(row.front ? 5 : -4, 7, 5); s.add(sun);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x7d8a72 })); s.add(floor);
    const lines = new THREE.GridHelper(60, 120, 0x55604f, 0x6b7763); lines.position.y = 0.002; s.add(lines);
    const made: Actor[] = [];
    for (let k = 0; k < row.n; k++) {
      const a = new Actor(SKINS[skins[ni % skins.length]!]!), p = { mode: 'ground', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, onFloor: true, crouch: false, slot: 0, items: [null, null, null, null, null], using: 0, reload: 0, input: idle() } as unknown as Player, look = { yaw: 0, pitch: 0 }, end = row.warm + k * row.dt, dt = 1 / 60;
      a.gait.phase = 0; a.detail(0);
      const x = (k - (row.n - 1) / 2) * gap;
      for (let t = 0; t < end; t += dt) { row.set(p, t, look); row.act?.(a, t); a.update(p, { ...seated(row, p, row.front ? x : 0, p.y, row.front ? 0 : -x), yaw: look.yaw, pitch: look.pitch }, Math.min(dt, end - t), row.tool ?? 0, undefined, 0, row.car?.(t) ?? null); }
      if (row.car) { const r = row.car(end), m = kitMesh(RIDES[r.kind]!.id); m.rotation.y = Math.PI; m.position.z = -x; s.add(m); const w = kitMesh('steerwheel'), W = WHEEL[r.kind]!, q = RIDES[r.kind]!.seats[0]!; w.position.set(q[0], q[1] + W[1], q[2] - x - W[2]); w.rotation.set(Math.atan2(W[3], W[4]) - Math.PI, 0, 0); s.add(w); }
      s.add(a.root); made.push(a);
    }
    if (row.front) { cam.position.set(0, 0, -20); cam.lookAt(0, 0, 0); } else { cam.position.set(row.left ? -20 : 20, 0, 0); cam.lookAt(0, 0, 0); }
    r!.render(s, cam);
    const url = r!.domElement.toDataURL('image/jpeg', 0.9);
    for (const a of made) a.dispose();
    return url;
  });
}
/** Put them in their seat, if the row has one. */
function seated(row: Row, p: Player, x: number, y: number, z: number): { x: number; y: number; z: number } { if (!row.car) return { x, y, z }; const a = seatAt({ ...row.car(0), x, y, z } as Ride, p.seat); return { x: a[0], y: a[1], z: a[2] }; }
