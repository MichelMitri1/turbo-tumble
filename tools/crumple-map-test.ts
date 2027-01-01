// Headless map checks: npx tsx tools/crumple-map-test.ts [map]
import { MAPS } from '../client/src/crumple/world/maps';
import { buildMap, spawnPose } from '../client/src/crumple/world/mapgen';
import { PhysicsWorld } from '../client/src/crumple/sim/world';
import { Vehicle } from '../client/src/crumple/sim/vehicle';
import { buildStructure } from '../client/src/crumple/sim/structure';
import { procShape } from '../client/src/crumple/sim/shape';
import { carById } from '../client/src/crumple/sim/specs';
for (const def of MAPS.filter((m) => !process.argv[2] || m.id === process.argv[2])) {
  const t0 = performance.now();
  const m = buildMap(def);
  const t1 = performance.now();
  const bridges = m.roads.map((r) => r.bridge.reduce((a, b) => a + b, 0) * 2);
  console.log(`${def.id}: ${(t1 - t0).toFixed(0)}ms roads=${m.roads.map((r) => (r.s[r.n - 1]! / 1000).toFixed(2) + 'km').join(',')} bridges(m)=${bridges.join(',')} n=${m.roads.map((r) => r.n).join(',')} statics=${m.statics.boxes.length} lanes=${m.lanes.length} trees=${m.trees.length} props=${m.props.length}`);
  const spec = carById('meridian');
  for (let k = 0; k < def.spawns.length; k++) {
    const sp = spawnPose(m, k);
    const w = new PhysicsWorld(m.hf, m.statics);
    const v = new Vehicle(spec, buildStructure(spec, procShape(spec.shape)));
    v.place(sp.x, sp.y + 0.15, sp.z, sp.yaw);
    w.add(v);
    for (let f = 0; f < 120; f++) w.step(1 / 60);
    v.ctl.throttle = 0.6;
    for (let f = 0; f < 240; f++) w.step(1 / 60);
    const c = new Float64Array(6);
    v.centre(c);
    if (v.frame.uy < 0.9 || v.damage > 3000 || v.fwdSpeed < 5) {
      process.exitCode = 1;
      console.log('  BAD spawn:');
    }
    console.log(`  spawn ${sp.name}: y=${sp.y.toFixed(1)} after 6s pos=(${c[0]!.toFixed(0)},${c[1]!.toFixed(1)},${c[2]!.toFixed(0)}) v=${(v.fwdSpeed * 3.6).toFixed(0)}km/h up=${v.frame.uy.toFixed(2)} dmg=${(v.damage / 1000).toFixed(1)}kJ surf=${v.wheels.map((x) => x.surf).join('')}`);
  }
}
