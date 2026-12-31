#!/bin/bash
# Unprompted falls while moving about: twelve seeds of each way of moving, side by side. roam-all.sh [seconds]
cd "$(dirname "$0")/../.."; R=tools/bloodwork/.run
npx esbuild tools/bloodwork/try-roam.ts --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat --external:three --outfile=$R/try-roam.mjs --log-level=error || exit 1
for b in 0 4 8; do for m in ${MOODS:-flee rush+hunt hop+limp calm+back+cower}; do SEED=$b LOG=$LOG node $R/try-roam.mjs ${1:-30} 4 ${m//+/ } > "$R/ro$TAG-$b-${m%%+*}.txt" 2>&1 & done; done; wait
cat $R/ro$TAG-?-*.txt | grep falls | awk '{f[$1]+=$3; n[$1]++; v[$1]+=$9; if ($11>m[$1]) m[$1]=$11} END {for (k in f) printf "%-6s falls/min %.1f  mean speed %.2f  top %.1f\n", k, f[k]/(n[k]*4*'${1:-30}'/60), v[k]/n[k], m[k]}' | sort
