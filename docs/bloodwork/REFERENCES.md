# Bloodwork: references and licences

Only non-graphic sources were used; wounds, flesh and blood are drawn by the game's own code. Gore and scream sounds are the CC0 recordings listed in `client/public/assets/bloodwork/sfx/CREDITS.md`. Nothing comes from Rockstar or any other commercial game.

## What each reference was used for

| Subject | Source | Used for |
|---|---|---|
| Body mass | P. de Leva, "Adjustments to Zatsiorsky-Seluyanov's segment inertia parameters", *Journal of Biomechanics* 29, 1996, pp. 1223–1230 | Share of body mass per part (average of the male and female values) |
| Balance | J. Pratt, J. Carff, S. Drakunov, A. Goswami, "Capture Point: A Step toward Humanoid Push Recovery", IEEE-RAS Humanoids 2006, pp. 200–207 | Whether a step is needed, and where it must land |
| Movement | S. Clavet, "Motion Matching and The Road to Next-Gen Animation", GDC 2016 | Choosing captured motion frame by frame |
| Walking, limping, hopping, crouching | I. Mason, S. Starke, T. Komura, "Real-Time Style Modelling of Human Locomotion…", 2022 (the 100STYLE recordings) | Captured motion |
| Running, getting up | CMU Graphics Lab Motion Capture Database | Captured motion |
| Faces, bodies, clothing | Microsoft Rocketbox avatars | Starting meshes and textures for all eight people |
| Brick, tile, iron, timber, paving | Poly Haven surface scans | Materials |
| Architecture | General knowledge of British waterworks and goods yards from around 1900; no single building was copied | Layout, tiling, iron columns, signs |

## Licences

| Part | Origin | Licence |
|---|---|---|
| People (`people/`) | [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox), rebuilt in Blender by `build-people.py` | MIT, © Microsoft Corporation |
| Motion (`motion.bin`) | [100STYLE](https://zenodo.org/records/8127870) by Ian Mason, Sebastian Starke and Taku Komura; trimmed, resampled and retargeted | CC BY 4.0 |
| Motion (`motion.bin`) | [mocap.cs.cmu.edu](http://mocap.cs.cmu.edu), created with funding from NSF EIA-0196217; BVH conversion by B. Hahne | Free to use |
| Surface textures and evening sky (`level/`) | [Poly Haven](https://polyhaven.com): file names are in `tools/bloodwork/sources.json` | CC0 |
| Lettering | Cabin and Cabin Condensed, from Google Fonts | SIL Open Font License 1.1 (`fonts/OFL.txt`) |
| Locations, props, signs, night sky | Original, built by `kit.py`, `build-level.py` and `build-signs.py` | Original |
| Recorded sounds (`sound/`) | Cut from recordings already in this project, credited in `bloodwork/sfx/CREDITS.md`, `fps/foley/CREDITS.md` and `windfall/sfx/CREDITS.md` | CC0 |
| Prop impacts, scuffs, drips, ambience | Synthesised by `build-sound.py` | Original |
| Guns, gloves, gunshots | Shared with Zero Hour, see `client/public/assets/LICENSES.md` | As listed there |
