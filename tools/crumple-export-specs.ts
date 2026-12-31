// Dimensions of the seven original cars for Blender (the real ones come from tools/blender/real/): npx tsx tools/crumple-export-specs.ts → assets-src/crumple/specs.json
import { writeFileSync } from 'node:fs';
import { CARS, groupOf } from '../client/src/crumple/sim/specs';
writeFileSync('assets-src/crumple/specs.json', JSON.stringify(Object.fromEntries(CARS.filter((c) => groupOf(c) === 'own').map((c) => [c.id, { name: c.name, shape: c.shape, frontAxle: c.frontAxle, rearAxle: c.rearAxle, track: c.track, wheelR: c.wheelR, wheelW: c.wheelW, paint: c.paints[0] }])), null, 1));
console.log('assets-src/crumple/specs.json');
