import { Vector3 } from 'three';
import { person } from './bench';
for (const id of ['m08', 'f08', 'm12', 'f14', 'm05', 'm06', 'f05', 'm14']) { const b = person(id), f = (v: Vector3): string => v.toArray().map((x) => x.toFixed(2)).join(','); const t = b.offset;
  const s = b.sole[0].map((p) => p.clone()), x = s.map((p) => p.x), y = s.map((p) => p.y), z = s.map((p) => p.z);
  console.log(id, 'mass', b.mass.toFixed(0), 'leg', b.legLen.toFixed(3), 'hip', f(t[10]!), 'knee', f(t[11]!), 'ankle', f(t[12]!), 'sole x', Math.min(...x).toFixed(3), Math.max(...x).toFixed(3), 'y', Math.min(...y).toFixed(3), Math.max(...y).toFixed(3), 'z', Math.min(...z).toFixed(3), Math.max(...z).toFixed(3), 'R z', Math.min(...b.sole[1].map((p) => p.z)).toFixed(3), Math.max(...b.sole[1].map((p) => p.z)).toFixed(3), 'flex0', (b.flex0[11]! * 57.3).toFixed(0), (b.flex0[14]! * 57.3).toFixed(0)); }
