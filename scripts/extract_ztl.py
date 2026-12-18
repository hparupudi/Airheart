import orjson as json, gzip,sys,os,hashlib,tarfile,re,shapely,multiprocessing as mp
from pathlib import Path
lab=Path.home()/'adsb-replay-lab'
sys.path.insert(0,str(lab))
from atc.archive import JoinedParts,sha256_file
poly=shapely.Polygon(json.loads((Path(__file__).resolve().parents[1]/'public/data/nasr.json').read_bytes())['centers']['ZTL'])
shapely.prepare(poly)
out=Path(sys.argv[2])
def parse(buf):
 d=json.loads(gzip.decompress(buf) if buf[:2]==bytes([31,139]) else buf)
 if not re.fullmatch('[0-9a-f]{6}',d['icao']):return 0
 pts=[(r[1],r[2]) for r in d['trace'] if r[1] and r[2] and 31.2<r[1]<37.4 and -88.4<r[2]<-79.7 and r[9] in ('adsb_icao','adsr_icao')]
 if pts and shapely.contains_xy(poly,*zip(*pts)).any():
  (out/(d['icao']+'.gz')).write_bytes(buf)
  return 2
 return 1
if __name__=='__main__':
 assets=json.loads((lab/'data/daily/2026-11-13/demand.json').read_bytes())['source_assets']
 paths=[Path(sys.argv[1])/a['name'] for a in assets]
 for p,a in zip(paths,assets):assert sha256_file(p)==a['sha256']
 print('SHA256 verified',flush=True)
 with JoinedParts(paths) as stream,tarfile.open(fileobj=stream,mode='r|',bufsize=1024*1024) as ar,mp.get_context('fork').Pool(5) as pool:
  it=(ar.extractfile(m).read() for m in ar if m.isfile() and m.name.endswith('.json') and 'trace_full_' in m.name)
  n=c=0
  for i,v in enumerate(pool.imap(parse,it,chunksize=12)):
   n+=int(v>0);c+=int(v==2)
   if i%5000==0:print(i,n,c,flush=True)
  print('complete',i+1,n,c,flush=True)
