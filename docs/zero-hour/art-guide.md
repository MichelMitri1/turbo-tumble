# Zero Hour: technical art guide

## Weapons (`tools/blender/zh/`)

- **Space:** +x muzzle, +y up, +z right, metres. The origin is the web of the right hand on the pistol grip.
- **Parts:** the body, `mag` and `bolt` (slide, pump, cylinder or barrels) are separate nodes, so the game can move them.
- **Sockets** (scene extras): muzzle, ejection port, fore-end, sight line, magazine direction, action stroke, hinge.
- **Finishes** are chosen by material name in `gunmodel.ts`. The baked wear map is packed R = occlusion, G = worn edges, B = grime.
- **Two versions:** the detailed first-person model, and a one-draw-call `-lod` for other players.
- **Hands:** never type hand positions in. `node tools/zh-grips.mjs [model]` fits both hands to each weapon by contact (`graspfit.ts`) and writes `grips.json`, which first person and soldiers share. Run it again after changing a weapon model, its `hold`/`fore` sockets, or the arms, then look at `tools/zh-vm.mjs` with `+o-90_5`, `+o90_5` and `+fore`. `POSES` in `arms.ts` are only for reloads, the knife and the grenade.
- **Timing:** `RELOAD_CUES` in `viewmodel.ts` drives the hands, the magazine *and* the sound. Change it there only.

```sh
tools/blender/zh/build.sh m13 kr47       # .blend sources + raw exports (no ids = everything)
node tools/zh-assets.mjs m13 kr47        # compressed models for the game
node tools/zh-vm.mjs out.jpg "m13:hip,m13:ads+reddot,m13:r0.3,m13:tp" 4 480
```

## Soldier and arms

`soldier.py` builds both from the CC0 MakeHuman body: about 15k triangles near, 4k far, and 34k for the first-person arms. Each body draws as one mesh. Both arms are solved onto the weapon's sockets with IK, so a new gun needs correct sockets and no new animation.

```sh
node tools/blender/zh/unpack.mjs         # recreates the build inputs from models already in the repo
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/zh/soldier.py
node tools/zh-assets.mjs                 # writes soldier-op.glb and arms.glb
```

## Maps (`client/src/fps/sim/maps/`)

- `box` collides and draws; `deco` only draws. Use a hidden `box` plus `deco` when a shape is more detailed than its collision.
- Frames, sills, bands and plinths come from `TRIM` in `mapkit.ts`. Do not add them by hand.
- Weathering is a world-space shader in `world3d.ts`; `CLEAN` turns it down per material.
- `b.car(x, z, rot, tint, kind)` places a sedan, hatch, pickup or van. `node tools/zh-cars.mjs` rebuilds them and their bounds.
- Do not use transmissive glass: three.js then renders the whole scene twice.

## Sound (`client/src/fps/audio.ts`)

- Guns: `GUN_SFX` picks a recording, a playback rate and two shelf gains per weapon.
- Everything else: `take(bank, …)` from `fps/foley/`, built by `tools/zh-sfx.mjs`. Every call has a synthesised fallback.
- Pass the `Dir` from `distTo()` on: it carries panning and how much wall is in the way.

## Budgets and checks

Under 16.7 ms at the 95th percentile, 1920×1080, 9v9.

```sh
npx tsx tools/fps-sim.ts 60 --maps=terminal        # bots on every mode; nobody idle, nobody out of the map
node tools/zh-check.mjs perf,leak,split,zombies,audio out/      # needs a dev client on :5199
node tools/zh-online.mjs out/ dsl                               # two browsers; see the file header
```
