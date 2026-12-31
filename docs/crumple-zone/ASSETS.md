# Crumple Zone cars: files, names, rebuilding

53 cars, all built by script in Blender: 46 real ones and the seven original designs. No downloaded models.

The real cars are drawn from published dimensions and from photos on Wikimedia Commons ([CAR-PHOTOS.md](CAR-PHOTOS.md) lists each photo, its author and its licence). They are close, not factory scans: expect small differences in curves and details. Badges and logos are left out. **The names and designs belong to the car makers.** To drop a name, change `name` in the car's table and `make` in `export_specs.py`, then run steps 2 and 4 below.

| Group | Cars |
| --- | --- |
| Hypercars | `chiron` `veyron` `jesko` `huayra` `laferrari` `p1` `918` `senna` `valkyrie` `amgone` `nevera` |
| Supercars | `sf90` `296` `458` `revuelto` `aventador` `huracan` `720s` `mc20` `r8` `fordgt` `c8` `lfa` |
| Sports cars | `gt3rs` `812` `amggt` `vantage` `i8` `r35` `supra90` `m4` `gt500` `challenger` |
| Room for more | `taycan` `models` `rs6` `urus` `g63` `raptor` `cybertruck` |
| Icons | `f40` `enzo` `countach` `mclarenf1` `r34` `supra` |
| Original designs | `aurelia` `meridian` `kestrel` `vantor` `ridgeback` `atlas` `porter` |

## Adding or changing a real car

```sh
tools/blender/draft.sh /tmp/out sf90      # 0. quick look at a shape, no export
tools/blender/build.sh sf90               # 1. .blend + raw .glb (every car without a name)
python3 tools/blender/export_specs.py     # 2. physics → client/src/crumple/sim/realcars.ts
node tools/crumple-assets.mjs sf90        # 3. smaller .glb for the game + cars.json
node tools/crumple-thumbs.mjs sf90        # 4. garage picture (needs the dev server on port 5199)
tools/crumple-solo-laps.sh                # 5. lap times, which decide who races whom
tools/crumple-check.sh '' "sf90"          # 6. every check for that car
```

For one of the seven originals, step 2 is `npx tsx tools/crumple-export-specs.ts`, run before the build: there the numbers go from `sim/specs.ts` to Blender.

| Where | What |
| --- | --- |
| `tools/blender/real/*.py` | one table per real car: size, weight, power, gears, feature lines, glass, lamps, grilles, rims, paints |
| `tools/blender/realcar.py` | turns a table into a car; its first lines explain the feature lines |
| `tools/blender/export_specs.py` | turns a table into physics: springs, grip, gears, brakes, crash structure |
| `tools/blender/designs.py` | the shapes of the seven originals |
| `tools/blender/crumple_cars.py`, `meshkit.py` | the builder both share |
| `assets-src/crumple/blend/*.blend` | editable files, not in git: `build.sh` makes them again |
| `assets-src/crumple/raw/` | Blender's export before compression, not in git either |
| `client/public/assets/crumple/cars/` | what the game loads: 1.9–2.8 MB per car, 118 MB in all |
| `client/public/assets/crumple/thumbs/` | garage pictures |

A car's model is loaded only when it is on screen, so a player downloads a few of them, not all 53.

`build.sh` overwrites the `.blend` files. Changes made by hand in Blender belong in the tables, or in a copy. Blender's graphics driver sometimes crashes when several copies start at once; `build.sh` tries such a car again and prints `FAILED` if it still does not work.

## Conventions

- Metres. Up is +Y, forward is −Z, right is +X in the exported file. The origin is on the ground between the wheels.
- Object names end in the level of detail: `Panel_Hood_L0`, `_L1`, `_L2`.
- `Wheel`, `Disc` and `Caliper` have their pivot on the wheel's centre and are used for all four corners. `SteeringWheel` turns about its own column (`steer` in `cars.json`).
- Each object says how it moves in its `bind` property: `skin` parts follow the node-and-beam body, `wheel` parts follow a wheel.
- Vertex colour holds baked shade (ambient occlusion). One UV set.

| Level | Body triangles | Per wheel | Used |
| --- | --- | --- | --- |
| L0 | 95,000–169,000 | 7,600–9,500 | near |
| L1 | 29,000–59,000 | 2,500–3,300 | middle distance, traffic |
| L2 | 3,500–7,400 | 652 | far |

## Material slots

`paint` `trim` `gloss` `chrome` `metal` `grille` `glass` `mirror` `headlens` `headlight` `drl` `lampbowl` `taillens` `taillight` `plate` `amber` `amberlens` `carbon` `silver` `white` `gold` `tire` `rim` `disc` `caliper` `under` `liner` `interior` `seat` `gauges` `screen`

The game replaces them with its own shaders (`render/materials.ts`), so a slot's name matters and its Blender colour does not.

## Fitting the physics

Panels are drawn on the same curves as the physics body. Every vertex is tied to nearby physics nodes, and all layers of the skin share one crumple pattern, so a panel, its gap and what lies behind it move together.

## Sounds

`python3 tools/crumple-sfx/engines.py <dir>` and `foley.py <dir>` compute every sound with numpy and pack it with macOS's `afconvert`. No recordings are used. The real cars share fifteen engines by layout: flat-plane and cross-plane V8, V6 turbo, V10, V12, W16, flat six, turbo six, electric and so on.
