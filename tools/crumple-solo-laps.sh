#!/bin/zsh
# One AI lap per car and circuit, eleven at a time (all 53 cars: about two minutes).
#   tools/crumple-solo-laps.sh ["handling mesa"] ["vantor kestrel"]
# With no arguments it does everything and writes client/src/crumple/race/pace.ts, which puts cars of
# similar speed on a grid. Prints BAD for a car that cannot get round.
if [[ $1 == --one ]]; then
  FIELD=$2 npx tsx tools/crumple-race-sim.ts $3 1 1 1 > $4/$3-$2 2>&1 || print "BAD $3 $2: $(tail -n 1 $4/$3-$2)"
  exit 0
fi
cd ${0:h}/..
D=$(mktemp -d)
cars=(${=2:-$(npx tsx -e "import { CARS } from './client/src/crumple/sim/specs'; console.log(CARS.map((c) => c.id).join(' '))")})
for c in ${=1:-handling speedbowl mesa}; do for f in $cars; do print -r -- "$f $c $D"; done; done | xargs -P 11 -n 3 tools/crumple-solo-laps.sh --one
if [[ -n $1 ]]; then
  grep -h P1 $D/* /dev/null
else
  # The table is replaced only when every car has a time.
  python3 - $D $cars > $D/pace.ts <<'PY' && cp $D/pace.ts client/src/crumple/race/pace.ts && print client/src/crumple/race/pace.ts
import os, re, sys
d, cars = sys.argv[1], sys.argv[2:]
print("/** Solo AI lap in seconds per circuit. Written by tools/crumple-solo-laps.sh; run it after a change to a car. */")
print("export const PACE: Record<string, Record<string, number>> = {")
for q in ('handling', 'speedbowl', 'mesa'):
    row = []
    for c in cars:
        m = re.search(r'best (\d+):([\d.]+)', open(os.path.join(d, f'{q}-{c}')).read())
        if not m: sys.exit(f'no lap for {c} on {q}')
        row.append((int(m[1]) * 60 + float(m[2]), c))
    print(f"  {q}: {{ " + ', '.join(f"{c if not c[0].isdigit() else repr(c)}: {t:.1f}" for t, c in sorted(row)) + " },")
print("};")
PY
fi
