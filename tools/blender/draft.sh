#!/bin/zsh
# Quick shape review: tools/blender/draft.sh <out dir> [car,car...]
OUT=$1
CARS=${2:-aurelia,meridian,kestrel,vantor,ridgeback,atlas,porter}
${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender} -b -P ${0:h}/crumple_cars.py -- $CARS --draft --render $OUT > $OUT/draft.log 2>&1
grep -hE "tris body|COST|Error|error|line [0-9]+, in" $OUT/draft.log
