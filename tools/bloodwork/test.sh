#!/bin/bash
# All headless Bloodwork tests, side by side: tools/bloodwork/test.sh
cd "$(dirname "$0")/../.."; R=tools/bloodwork/.run; mkdir -p $R
npx esbuild tools/bloodwork/test-sim.ts tools/bloodwork/test-hits.ts --bundle --platform=node --format=esm --external:@dimforge/rapier3d-compat --external:three --outdir=$R --out-extension:.js=.mjs --log-level=error || exit 1
for g in stand move turn wounded impact aim fall settle soak-hall soak-yard repeat firm gore crawl joints-0 joints-1 joints-2 joints-3; do (node --expose-gc $R/test-sim.mjs $g > $R/t-$g.txt 2>&1; echo $? > $R/t-$g.code) & done
(node $R/test-hits.mjs > $R/t-hits.txt 2>&1; echo $? > $R/t-hits.code) & wait
F=0; for g in stand move turn wounded impact aim fall settle soak-hall soak-yard repeat firm gore crawl joints-0 joints-1 joints-2 joints-3 hits; do cat $R/t-$g.txt; [ "$(cat $R/t-$g.code)" = 0 ] || F=$((F+1)); done
[ $F = 0 ] && echo "ALL PASSED" || echo "$F group(s) FAILED"; exit $F
