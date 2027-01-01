#!/bin/zsh
# Every headless Crumple Zone check, fourteen at a time: tools/crumple-check.sh [filter] ["car car…"]
# Physics, handling, wheels, guard rails, maps, traffic, race rules, AI, and the netcode over simulated lines.
# All 53 cars take several minutes; name a few cars, or a filter such as '^(maps|places|traffic|rules|race|net)', for less.
cd ${0:h}/..
D=$(mktemp -d); CARS=(${=2:-$(npx tsx -e "import { CARS } from './client/src/crumple/sim/specs'; console.log(CARS.map((c) => c.id).join(' '))")})
{
  for c in $CARS; do print "drive-$c|npx tsx tools/crumple-drive-audit.ts $c"; print "feel-$c|npx tsx tools/crumple-feel-test.ts $c"; print "wheels-$c|npx tsx tools/crumple-wheel-test.ts $c"; print "wall-$c|npx tsx tools/crumple-physics-test.ts $c"; print "rail-$c|npx tsx tools/crumple-rail-test.ts $c"; print "tip-$c|npx tsx tools/crumple-tip-test.ts $c"; print "rigid-$c|npx tsx tools/crumple-rigid-test.ts $c"; print "putback-$c|npx tsx tools/crumple-putback-test.ts $c"; print "turn-$c|npx tsx tools/crumple-turn-test.ts $c"; print "weight-$c|npx tsx tools/crumple-weight-test.ts $c"; print "wreck-$c|npx tsx tools/crumple-wreck-test.ts $c 9"; done
  print "tbone|npx tsx tools/crumple-tbone-test.ts"
  for m in proving pinecrest redmesa portcalder costabrisa skarvik; do print "maps-$m|npx tsx tools/crumple-map-test.ts $m"; print "places-$m|npx tsx tools/crumple-places-test.ts $m"; for k in 1 2 3; do print "traffic-$m-$k|npx tsx tools/crumple-traffic-test.ts $m 60 12 $k"; done; done
  print "rules|npx tsx tools/crumple-rules-test.ts"
  for q in handling speedbowl mesa harbour brisa ice; do print "race-$q|npx tsx tools/crumple-race-sim.ts $q 2 0.95 6 1"; print "rescue-$q|npx tsx tools/crumple-rescue-test.ts $q"; print "rescue-repairs-$q|npx tsx tools/crumple-rescue-test.ts $q repairs"; done
  for q in "handling 1" "speedbowl 2" "mesa 3" "speedbowl 4" "mesa 5" "handling 6" "harbour 7" "brisa 8" "ice 9"; do print "derby-${q/ /-}|npx tsx tools/crumple-derby-test.ts $q"; done
  for q in AI player catcher; do print "pit-$q|npx tsx tools/crumple-pit-test.ts $q"; done
  print "net-lan|npx tsx tools/crumple-net-test.ts 2 1 0 2 2"
  print "net-home|npx tsx tools/crumple-net-test.ts 60 15 2 2 2"
  print "net-awful|npx tsx tools/crumple-net-test.ts 120 40 5 2 2"
  print "net-eight|npx tsx tools/crumple-net-test.ts 40 10 1 8 0"
  print "net-crash|CIRCUIT=speedbowl npx tsx tools/crumple-net-test.ts 40 10 1 2 0 crash"
  print "net-crash-repairs|CIRCUIT=speedbowl npx tsx tools/crumple-net-test.ts 40 10 1 2 0 crash repairs"
  print "net-mesa|CIRCUIT=mesa npx tsx tools/crumple-net-test.ts 60 15 2 2 2"
} | grep -E "${1:-.}" | while IFS='|' read -r n c; do print -r -- "$n"; print -r -- "$c"; done | tr '\n' '\0' |
  xargs -0 -n 2 -P 14 zsh -c 'if eval "$2" > "$0/$1" 2>&1; then print "ok   $1"; else print "FAIL $1"; fi' $D
print "output: $D"
