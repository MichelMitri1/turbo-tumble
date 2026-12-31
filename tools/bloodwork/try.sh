#!/bin/bash
# try.sh <out dir> [seconds] [seeds]: the hit cases and free-roaming trials, side by side.
cd "$(dirname "$0")/../.."; O=$1; mkdir -p "$O"
npx esbuild tools/bloodwork/try-hit.ts tools/bloodwork/try-roam.ts --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat --external:three --outdir=tools/bloodwork/.run --out-extension:.js=.mjs --log-level=error || exit 1
for g in "push30 push60 push90" "pushSide pushBack chest" "belly back armL" "thigh shin head" "buck rifle" "big" "bigFwd" "bigSide" "stairs" "slope" "wall props"; do node tools/bloodwork/.run/try-hit.mjs $O $g > "$O/h-${g%% *}.txt" 2>&1 & done
for m in calm flee back cower hunt limp hop; do node tools/bloodwork/.run/try-roam.mjs ${2:-30} ${3:-4} $m > "$O/r-$m.txt" 2>&1 & done
wait; cat $O/h-*.txt | cut -c1-230; cat $O/r-*.txt
