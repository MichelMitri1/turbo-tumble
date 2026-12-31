#!/bin/sh
# Several hit cases at once, one sheet each: tools/bw-hits.sh <out dir> <place> case…
D=$1; P=$2; shift 2; mkdir -p "$D"
for c in "$@"; do CASE=$c OUT=$D/ W=960 H=600 TIMEOUT=55000 node tools/bw-shots.mjs "place=$P&seed=5&people=1" bw-hits.mjs > "$D/$c.log" 2>&1 & done; wait
for c in "$@"; do grep -v "^shot" "$D/$c.log" | tail -4; done
python3 - "$D" "$@" <<'Q'
import sys
from PIL import Image
D=sys.argv[1]; T=[0.1,0.35,0.8,1.6,3,7]; W,H=426,266; s=Image.new('RGB',(W*6,H*len(sys.argv[2:])))
for j,c in enumerate(sys.argv[2:]):
    for i,t in enumerate(T):
        try: s.paste(Image.open(f'{D}/{c}-{t}.png').convert('RGB').resize((W,H)),(i*W,j*H))
        except OSError as e: print(e)
s.save(f'{D}/hits.png')
Q
