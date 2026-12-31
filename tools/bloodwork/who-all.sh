#!/bin/bash
# Falls at a run and at a walk for each of the eight bodies, side by side. who-all.sh [seconds] [seeds]
cd "$(dirname "$0")/../.."; R=tools/bloodwork/.run
npx esbuild tools/bloodwork/try-roam.ts --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat --external:three --outfile=$R/try-roam$TAG.mjs --log-level=error || exit 1
for w in m08 f08 m12 f14 m05 m06 f05 m14; do WHO=$w node $R/try-roam$TAG.mjs ${1:-30} ${2:-5} ${MOODS:-flee calm} > $R/who$TAG-$w.txt 2>&1 & done; wait
for w in m08 f08 m12 f14 m05 m06 f05 m14; do sed "s/^/$w /" $R/who$TAG-$w.txt; done
