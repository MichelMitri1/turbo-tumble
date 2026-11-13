# Crumple Zone — third-party assets

| File | Source | Licence |
| --- | --- | --- |
| `concept.glb` | "Car Concept" glTF sample model by the Khronos Group (KhronosGroup/glTF-Sample-Assets), based on a CC0 model by Unity Fan. Re-compressed (meshopt, simplified wipers/rims/brake pads) by `tools/crumple-assets.mjs`. | CC BY 4.0 |
| `basis/basis_transcoder.js`, `basis/basis_transcoder.wasm` | Basis Universal transcoder, as shipped with three.js (`examples/jsm/libs/basis`). | Apache 2.0 |

Also used by the game, credited elsewhere:

- Ground, road and sky textures under `/assets/fps/` — Poly Haven (CC0).
- Engine recordings under `/assets/audio/engines/` — see `LICENSES.md` there (Wikimedia Commons, CC BY-SA).

The other six cars, all maps, the soft-body physics, tire model, drivetrain and AI are original code in
`client/src/crumple/`.
