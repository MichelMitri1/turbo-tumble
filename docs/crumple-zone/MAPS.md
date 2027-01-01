# Crumple Zone maps

Six maps, each about 2.4 to 2.8 km across, all built by code: no downloaded scenes. The server builds the same maps for online races, so everything in `world/` must stay free of three.js and the page, and come out the same every time.

| Map | What is there | Circuit |
| --- | --- | --- |
| Halvorsen Proving Grounds | car maker's test centre: banked oval, crash lab, airfield, stunt park with stands and a drift circle, off-road course, mock town | Handling Circuit, Speedbowl |
| Pinecrest Valley | mountain town in autumn: main street, park, suburbs, farms, sawmill, railway, lake, switchback pass, interstate | – |
| Red Mesa Desert | mesas, canyon with highway bridge and trestle, neon roadside town, open-pit mine, dunes, dry-lake airstrip | Rallycross (dirt) |
| Port Calder | city at dusk: skyscrapers, elevated ring road, suspension bridge, container port, funfair pier with big wheel, marina | Grand Prix |
| Costa Brisa | Mediterranean coast: harbour town, corniche, beach, stone rail viaduct, motorway, hill town, marble quarry | Autodromo Brisa |
| Skarvik Fjord | winter: painted cabins, cable-stayed bridge, ski resort, a ski jump cars can use, railway | Ice Race (frozen lake) |

## Where things are

| File in `client/src/crumple/` | What |
| --- | --- |
| `world/maps/<map>.ts` | one map: shape of the land, roads, plots, and `build()`, which puts things on it |
| `world/mapgen.ts` | turns that into ground, roads, bridges, rails, traffic lanes and trees |
| `world/kit.ts` | `Site`: a spot with its own axes, on which `house`, `put`, `yard`, `fence`, `tree`, `parking` place things; `SOLID` and `LOOSE` say what a car hits and what it knocks over |
| `world/places.ts` | whole places: `street`, `suburb`, `park`, `square`, `gasStation`, `farm`, `marina`, `cityBlock`, `carPark` and so on |
| `render/buildings.ts`, `render/models.ts` | what houses and props look like |
| `render/surfaces.ts`, `render/ground.ts` | materials |
| `race/circuits.ts` | a road with `circuit: '<id>'` becomes a race track here |

## Adding a map

1. Write `world/maps/<id>.ts` and add it to `MAPS` in `world/maps.ts`.
2. `npx tsx tools/crumple-places-test.ts <id>`, `tools/crumple-map-test.ts <id>` and `tools/crumple-traffic-test.ts <id>` name what is wrong and where.
3. Look at it: `CAMS='[["<id>",x,height,z,toX,toHeight,toZ,"name"]]' node tools/cz-shots.mjs "x=1" cz-scn-fly.mjs` (page on port 5199; x is east, z is south).
4. Put a 480 × 270 picture for the menu in `client/public/assets/crumple/places/<id>.webp`, and one for each circuit.

## Rules the generator keeps

- A road that runs into or alongside a wider one takes on its height and tilt. `over: [road]` lifts it over instead; `prof` or `slope` fixes its heights by hand.
- From the edge of a road the land rises no steeper than about 50°, except in the desert.
- Lamps, hedges, boulders and the like are left out where they would stand on a road.
- Asphalt circuits have 24 m without trees on either side.
- Paving lies above open ground. A `yard` with a `lift` of 0.02 or more is a raised bed with a stone kerb.
- Traffic slows down at the end of a side road, waits for a gap, and gives way to the right at crossroads. It does not obey the traffic lights, which do not change.

## Known limits

- Buildings are solid and cannot be entered or damaged. There are no people walking about.
- Trains and ships stand still.
- Traffic has an accident now and then: about three in 250 km with twelve cars.
