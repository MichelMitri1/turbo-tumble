# Bloodwork bodies

The runtime uses `human-male-detailed.glb` and `human-female-detailed.glb`. Both can
be imported directly into Blender. The original `human-{sex}.glb` files remain
unchanged as the source for a reproducible refinement pass.

From the repository root:

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/human/refine-bodies.py
node tools/bw-model-test.mjs
BW_URL=http://127.0.0.1:5200 node tools/bw-rigidity-test.mjs
BW_URL=http://127.0.0.1:5200 node tools/bw-containment-test.mjs
npm run build -w client
```

The Blender pass welds topology across UV seams, reconstructs quad flow, sculpts
the adult female torso with a continuous falloff, and applies one Catmull-Clark
subdivision pass to skin. Hair cards, brows, lashes, and eyeballs retain their
own topology. Each skin is one connected surface with approximately 57,000
exported vertices and 109,000 triangles, including UV seam duplicates.

UVs, scalp/toe attributes, normalized skin weights, facial landmarks, texture
metadata, bone names, and the original animation-compatible rest pose are
preserved. The browser reconstructs smooth normals in the posed template frame
so lighting and the underlying muscle layer remain aligned after skinning.

`client/src/bloodwork/anatomy-visual.ts` supplies the same detailed render shapes
to the exposed interior and X-ray view: ribs, skull/orbital arches, vertebrae and
discs, long-bone joint ends, finger bones, organ surfaces, intestinal coils,
vessels, and nerves. Injury hit testing still uses the existing coarse volumes;
the render shapes are game anatomy rather than clinical scan data. Internal
surfaces are constrained beneath the fitted skin, and rigid finger/toe internals
are limited to X-ray because the external fingers/toes have their own detail rig.
An animated skin silhouette and an intact-skin stencil pass restrict internal
rendering to genuine wounds, even when rigid innards cross a blended joint.
Healthy bodies skip internal rendering. X-ray uses its own skin silhouette mask.
The containment test checks GPU pixels for healthy, wounded, healed, and X-ray
views on both rigs, including an intentionally oversized internal test surface.

The bodies and textures retain their original MakeHuman/MPFB CC0 provenance
(see `make-human.mjs` and `blender-finish.py`). No generated bitmap assets are used.
