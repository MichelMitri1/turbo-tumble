#!/bin/bash
# Build every person, three Blender processes at a time:  tools/bloodwork/build-people.sh <rocketbox dir>
cd "$(dirname "$0")/../.."; B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
echo m08 m12 m05 m06 m14 f08 f14 f05 | tr ' ' '\n' | xargs -P 3 -I{} sh -c "$B -b --factory-startup -P tools/bloodwork/build-people.py -- '$1' {} 2>&1 | grep -E 'BUILT|Error'"
