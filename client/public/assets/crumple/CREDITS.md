# Crumple Zone: where the assets come from

Made for this game, no third-party material:

- `cars/*.glb`: 46 models of real cars and seven original ones, all built in Blender by the scripts in `tools/blender/`. No downloaded models. The real cars were shaped from published dimensions and photos on Wikimedia Commons, listed in `docs/crumple-zone/CAR-PHOTOS.md`; the photos are not in the game.
- `thumbs/*.webp`: pictures of those models, taken in the game by `tools/crumple-thumbs.mjs`.
- `sfx/*.m4a`: engines, tires, wind and crashes, computed by `tools/crumple-sfx/`. No recordings.
- All maps, the soft-body physics, tire model, drivetrain, AI and netcode (`client/src/crumple/`, `server/src/crumple/`).

Car names and designs belong to their makers, who have nothing to do with this game. No maker's logo is drawn on any car.

## Third-party

| File | Source | Licence |
| --- | --- | --- |
| `fonts/barlow*.woff2` | Barlow and Barlow Condensed by Jeremy Tribby. | SIL OFL 1.1 |
| `fonts/russo-one.woff2` | Russo One by Jovanny Lemonad. | SIL OFL 1.1 |
| `concept.glb` (no longer used) | "Car Concept" glTF sample model by the Khronos Group (KhronosGroup/glTF-Sample-Assets), based on a CC0 model by Unity Fan. Re-compressed (meshopt, simplified wipers/rims/brake pads) by `tools/crumple-assets.mjs`. | CC BY 4.0 |
| (no longer used) `basis/basis_transcoder.js`, `basis/basis_transcoder.wasm` | Basis Universal transcoder, as shipped with three.js (`examples/jsm/libs/basis`). | Apache 2.0 |

Also used by the game, credited elsewhere:

- Ground, road and sky textures under `/assets/fps/` — Poly Haven (CC0).
