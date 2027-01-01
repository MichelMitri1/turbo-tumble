# Crumple Zone: where the assets come from

Made for this game, no third-party material:

- `cars/*.glb`: 46 models of real cars and seven original ones, all built in Blender by the scripts in `tools/blender/`. No downloaded models. The real cars were shaped from published dimensions and photos on Wikimedia Commons, listed in `docs/crumple-zone/CAR-PHOTOS.md`; the photos are not in the game.
- `thumbs/*.webp`: pictures of those models, taken in the game by `tools/crumple-thumbs.mjs`.
- `sfx/*.m4a`: engines, tires, wind and crashes, computed by `tools/crumple-sfx/`. No recordings.
- `places/*.webp`: pictures of the maps and circuits for the menu, taken in the game.
- `world/parked.bin`: simplified copies of the game's own car models, for parked cars (`tools/crumple-parked.mts`).
- All maps, the soft-body physics, tire model, drivetrain, AI and netcode (`client/src/crumple/`, `server/src/crumple/`).

Car names and designs belong to their makers, who have nothing to do with this game. No maker's logo is drawn on any car.

## Third-party

| File | Source | Licence |
| --- | --- | --- |
| `fonts/barlow*.woff2` | Barlow and Barlow Condensed by Jeremy Tribby. | SIL OFL 1.1 |
| `fonts/russo-one.woff2` | Russo One by Jovanny Lemonad. | SIL OFL 1.1 |
| `concept.glb` (no longer used) | "Car Concept" glTF sample model by the Khronos Group (KhronosGroup/glTF-Sample-Assets), based on a CC0 model by Unity Fan. Re-compressed (meshopt, simplified wipers/rims/brake pads) by `tools/crumple-assets.mjs`. | CC BY 4.0 |
| (no longer used) `basis/basis_transcoder.js`, `basis/basis_transcoder.wasm` | Basis Universal transcoder, as shipped with three.js (`examples/jsm/libs/basis`). | Apache 2.0 |

| `world/*.webp` (surfaces, skies, foliage) | Photo scans by Poly Haven (polyhaven.com), resized and recoloured by `tools/crumple-world.mjs`. Surfaces and plants: `aerial_beach_01`, `aerial_grass_rock`, `box_profile_metal_sheet`, `brick_wall_001`, `brick_wall_09`, `brown_mud_leaves_01`, `castle_brick_01`, `clay_roof_tiles_02`, `cliff_side`, `cobblestone_floor_08`, `concrete_pavers_02`, `concrete_wall_008`, `cracked_red_ground`, `exterior_wall_cladding_03`, `farm_furrows`, `fern_02`, `fir_tree_01`, `grass_medium_02`, `gravel_floor_02`, `grey_roof_01`, `island_tree_01`, `large_square_pattern_01`, `leafy_grass`, `marble_cliff_03`, `mud_cracked_dry_03`, `oak`, `palm`, `pine`, `pine_tree_01`, `red_sand`, `rock_face_03`, `rusty_corrugated_iron`, `searsia_lucida`, `shrub_02`, `shrub_03`, `shrub_04`, `snow_02`, `white_stucco`, `wood_plank_wall`, `wood_planks_grey`. Skies: `kloofendal_48d_partly_cloudy_puresky`, `table_mountain_1_puresky`, `table_mountain_2_puresky`, `evening_road_01_puresky`, `overcast_soil_puresky`, `scythian_tombs_puresky`. | CC0 1.0 |

Also used by the game, credited elsewhere:

- Ground, road and sky textures under `/assets/fps/` — Poly Haven (CC0).
