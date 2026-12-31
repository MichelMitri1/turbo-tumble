#!/bin/sh
# sheet.sh <dir> <every> <yaw> name...  → <dir>/all.png (films rendered in parallel)
D=$1; E=$2; Y=$3; shift 3; T=$(dirname "$0")
for n in "$@"; do python3 $T/film.py $D/$n.json $D/$n.png 10 $Y 80 $E & done; wait
python3 - "$D" "$@" <<'P'
import sys
from PIL import Image
D=sys.argv[1]; ims=[Image.open(f'{D}/{n}.png') for n in sys.argv[2:]]; o=Image.new('RGB',(1900,sum(i.height for i in ims))); y=0
for i in ims: o.paste(i,(0,y)); y+=i.height
o.save(D+'/all.png')
P
