#!/bin/sh
# Look round both locations at the same time: tools/bw-shots.sh <out dir> [extra query]
D=$1; mkdir -p "$D"
for p in hall yard; do OUT=$D/$p- W=1600 H=900 TIMEOUT=90000 node tools/bw-shots.mjs "place=$p&seed=3&$2" bw-look.mjs > "$D/$p.log" 2>&1 & done; wait; tail -qn 2 "$D/hall.log" "$D/yard.log"
python3 - "$D" <<'P'
import sys
from PIL import Image
D=sys.argv[1]
for p in ('hall','yard'):
    n=['menu','w','n','e','s','corner','face','body','back']; W,H=640,360; s=Image.new('RGB',(W*3,H*3))
    for i,k in enumerate(n):
        try: s.paste(Image.open(f'{D}/{p}-{k}.png').convert('RGB').resize((W,H)),(i%3*W,i//3*H))
        except OSError as e: print(k,e)
    s.save(f'{D}/{p}-sheet.png')
P
