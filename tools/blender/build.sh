#!/bin/zsh
# Full export (3 LODs, baked AO, .blend + .glb), a few cars at once.
#   tools/blender/build.sh                 every car
#   tools/blender/build.sh gt3rs,sf90      just these
#   JOBS=2 tools/blender/build.sh          fewer at a time (each takes a minute or two)
cd ${0:h}/../..
log=assets-src/crumple/logs
if [[ $1 == --one ]]; then
  # Blender's Metal driver sometimes dies when several copies start together, so a car gets two tries.
  touch $log/$2.start
  for try in 1 2; do
    ${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender} -b -P tools/blender/crumple_cars.py -- $2 > $log/$2.log 2>&1
    grep -hE "tris body|Error:|line [0-9]+, in" $log/$2.log
    [[ assets-src/crumple/raw/$2.glb -nt $log/$2.start && assets-src/crumple/raw/$2.json -nt $log/$2.start ]] && exit 0
    print "[$2] no model after try $try"
  done
  print "FAILED $2, see $log/$2.log"
  exit 1
fi
mkdir -p $log
own=(aurelia meridian kestrel vantor ridgeback atlas porter)
real=($(sed -nE "s/^car\('([a-z0-9]+)'.*/\1/p" tools/blender/real/*.py))
cars=($own $real)
[[ -n $1 ]] && cars=(${(s:,:)1})
print -l $cars | xargs -P ${JOBS:-4} -n 1 tools/blender/build.sh --one
