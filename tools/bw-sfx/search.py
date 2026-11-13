import re, sys, urllib.request, urllib.parse, html, json, os
def search(q, maxdur=30, pages=1):
    out=[]
    for pg in range(1,pages+1):
        url='https://freesound.org/search/?'+urllib.parse.urlencode({'q':q,'f':'license:"Creative Commons 0" duration:[0.2 TO %d]'%maxdur,'page':pg,'s':'Rating (highest first)' if False else 'Automatic by relevance'})
        try: h=urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'curl/8'}),timeout=25).read().decode('utf8','ignore')
        except Exception as e: print('ERR',q,e); continue
        for m in re.finditer(r'data-sound-id="(\d+)"\s+data-username="([^"]*)".*?data-mp3="([^"]*)".*?data-title="([^"]*)"\s+data-duration="([\d.]+)".*?data-num-downloads="(\d+)"',h,re.S):
            out.append(dict(id=m[1],user=m[2],mp3=m[3],title=html.unescape(m[4]),dur=float(m[5]),dl=int(m[6])))
    return out
if __name__=='__main__':
    db=json.load(open('db.json')) if os.path.exists('db.json') else {}
    for q in sys.argv[1:]:
        md=30
        if '@' in q: q,md=q.split('@'); md=int(md)
        r=search(q,md)
        print('##',q,len(r))
        for x in r[:15]:
            db[x['id']]=x
            print(f"  {x['id']:>7} {x['dur']:6.1f}s dl{x['dl']:>6} {x['user'][:16]:16} {x['title'][:70]}")
    json.dump(db,open('db.json','w'))
