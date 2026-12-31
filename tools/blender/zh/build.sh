#!/bin/zsh
# Build every Zero Hour weapon + accessory in 4 parallel Blender processes, then compress them into the game.
#   tools/blender/zh/build.sh [--nobake] [--shot] [ids...]
cd ${0:h}/../../..
flags=(); ids=()
for a in $@; do [[ $a == --* ]] && flags+=$a || ids+=$a; done
(( $#ids )) || ids=($(sed -nE "s/^    '([a-z0-9]+)': .*/\1/p" tools/blender/zh/guns.py) reddot holo acog suppressor vgrip laser frag knife)
mkdir -p assets-src/zero-hour
for k in 1 2 3 4; do
  s=(); for ((i = k; i <= $#ids; i += 4)); do s+=$ids[i]; done
  (( $#s )) && ${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender} -b --factory-startup -P tools/blender/zh/build.py -- ${(j:,:)s} $flags 2>&1 | grep -E "^\[zh\]|Error|line [0-9]+, in" &
done
wait
