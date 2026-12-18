"""Build ZTL visits from full UTC traces. Run after extract_ztl and surfaces."""
import csv,io,zipfile,orjson as j,gzip,sys,shapely,math
from pathlib import Path
from collections import Counter,defaultdict
from scipy.spatial import cKDTree
base=Path(sys.argv[1])
lab=Path.home()/'adsb-replay-lab/data'
daily=lab/'daily/2026-11-13'
nav=j.loads((Path(__file__).resolve().parents[1]/'public/data/nasr.json').read_bytes())
ring=nav['centers']['ZTL']
area=shapely.Polygon(ring)
shapely.prepare(area)
def inside(p):return shapely.contains_xy(area,*p[:2])
def xy(p):return (p[0]*60,p[1]*49.5)
def rows(key):
 z=zipfile.ZipFile(lab/'nasr/2026-10-29'/(key.split('_')[0]+'.zip'))
 return csv.DictReader(io.TextIOWrapper(z.open(key+'.csv'),encoding='latin1'))
fix=[]
for k in ['FIX','NAV']:
 for r in rows(k+'_BASE'):
  if not r['LAT_DECIMAL']:continue
  p=[round(float(r[a+'_DECIMAL']),6) for a in ['LAT','LONG']]
  if 31<p[0]<38 and -89<p[1]<-79 and inside(p):fix.append([r[k+'_ID'],*p])
ft=cKDTree([xy(f[1:]) for f in fix])
edges={tuple(sorted((r['FROM_POINT'],r['TO_POINT']))):r['AWY_ID'] for r in rows('AWY_SEG_ALT') if r['AWY_SEG_GAP_FLAG']=='N'}
apt={}
for r in csv.DictReader(open(lab/'airports/airports.csv')):
 if r['type'] in ('closed','heliport','seaplane_base','balloonport'):continue
 apt[r['ident']]=[float(r['latitude_deg']),float(r['longitude_deg']),int(float(r['elevation_ft'] or 0)),r['type']]
ids=list(apt)
tree=cKDTree([xy(p) for p in apt.values()])
local={k:dict(p=p[:3],size=p[3],run=[],tower=False,app='') for k,p in apt.items() if 31<p[0]<38 and -89<p[1]<-79 and inside(p)}
for r in csv.DictReader(open(lab/'airports/runways.csv')):
 k=r['airport_ident']
 if k in local and r['closed']!='1' and all(r[a+'_'+b+'itude_deg'] for a in ['le','he'] for b in ['lat','long']):
  local[k]['run'].append([r['le_ident'],r['he_ident'],*[float(r[a+'_'+b+'itude_deg']) for a in ['le','he'] for b in ['lat','long']],int(float(r['width_ft'] or 75))])
for r in csv.DictReader(io.TextIOWrapper(zipfile.ZipFile(base/'nav.zip').open('ATC_BASE.csv'),encoding='latin1')):
 k=r['ICAO_ID'] or r['FACILITY_ID']
 if k in local:
  local[k].update(tower=bool(r['TWR_CALL']) and r['FACILITY_TYPE']!='NON-ATCT',app=r['APCH_P_PROVIDER'] if r['APCH_P_PROV_TYPE_CD']!='C' else '')
# Fill missing published runway endpoints from the archive cycle.
lookup={r['ARPT_ID']:r['ICAO_ID'] or r['ARPT_ID'] for r in rows('APT_BASE')}
ends=defaultdict(list)
for r in rows('APT_RWY_END'):
 k=lookup.get(r['ARPT_ID'])
 if k in local and not local[k]['run'] and r['LAT_DECIMAL'] and r['LONG_DECIMAL']:
  ends[(k,r['RWY_ID'])].append([r['RWY_END_ID'],float(r['LAT_DECIMAL']),float(r['LONG_DECIMAL'])])
for r in rows('APT_RWY'):
 k=lookup.get(r['ARPT_ID'])
 pair=ends.get((k,r['RWY_ID']),[])
 if len(pair)==2:
  a,b=pair
  local[k]['run'].append([a[0],b[0],*a[1:],*b[1:],float(r['RWY_WIDTH'] or 60)])
for layer in ['Apron' ,'Taxiway','Runway']:
 for f in j.loads((base/(layer+'.json')).read_bytes()):
  a=f['attributes'];k=a['ICAO_ID']
  if k in local:
   for poly in f['geometry']['rings']:
    local[k].setdefault('surface',[]).append([layer,a.get('DESIGNATOR') or '',[[y,x] for x,y in poly]])
if (base/'osmways.json').exists():
 for f in j.loads((base/'osmways.json').read_bytes())['elements']:
  pts=[[p['lat'],p['lon']] for p in f['geometry']]
  d,i=tree.query(xy(pts[0]))
  if d<4 and ids[i] in local:local[ids[i]].setdefault('lines',[]).append([f['tags'].get('ref',''),pts])
matches=defaultdict(list)
for f in j.loads((daily/'demand.json').read_bytes())['flights']:matches[f['aircraft_icao24']].append(f)
def endpoint(r):
 d,idx=tree.query(xy(r[1:]))
 k=ids[idx];a=apt[k]
 if r[3]=='ground' and d<2.5:return [k,'ground proximity']
 if r[3]!='ground' and d<4 and abs(r[3]-a[2])<1600:return [k,'low altitude estimate']
 return ['?','insufficient coverage']
def dist(a,b):return math.dist(xy(a[1:]),xy(b[1:]))
def infer(points):
 # Nearest approach on each observed segment, preserving order
 line=shapely.LineString([xy(p[1:]) for p in points])
 if line.length<2:return []
 candidates=set()
 for p in points:candidates.update(ft.query_ball_point(xy(p[1:]),3.5))
 chosen=[]
 for i in candidates:
  f=fix[i];q=shapely.Point(xy(f[1:]));err=line.distance(q)
  if err>.65:continue
  s=line.project(q)
  if 1<s<line.length-1:chosen.append((s,err,i))
 keep=[]
 for s,e,i in sorted(chosen,key=lambda c:c[1]):
  if all(abs(s-x)>2 for x,_ in keep):keep.append((s,i))
 route=[];last=0
 for s,i in sorted(keep):
  p=fix[i];name=p[0];awy=edges.get(tuple(sorted((route[-1][1],name))),'') if route else ''
  if awy and s-last>math.dist(xy(p[1:]),xy(route[-1][2:]))*1.04:awy=''
  route.append([round(s,3),*p,awy]);last=s
 return route
def visits(d):
 raw=[p for p in d['trace'] if p[9] in ('adsb_icao','adsr_icao') and p[1] and p[2] and p[3]!=None and 0<=p[0]<86400]
 if not raw:return
 within=shapely.contains_xy(area,*zip(*[(p[1],p[2]) for p in raw]))
 # Break at surface transitions and long telemetry gaps.
 blocks=[]
 for i,r in enumerate(raw):
  if i==0 or (r[3]=='ground')!=(raw[i-1][3]=='ground') or r[0]-raw[i-1][0]>300:blocks.append([i,i])
  blocks[-1][1]=i
 for b,(lo,hi) in enumerate(blocks):
  if raw[lo][3]=='ground' or not any(within[lo:hi+1]):continue
  if hi-lo<2 or raw[hi][0]-raw[lo][0]<20:continue
  st,en=lo,hi
  if lo and raw[lo-1][3]=='ground' and raw[lo][0]-raw[lo-1][0]<180:
   st=blocks[b-1][0]
   cut=max(raw[lo][0]-1800,(raw[lo][0]+raw[st-1][0])/2 if st else 0)
   while st<lo-1 and raw[st][0]<cut:st+=1
  if hi+1<len(raw) and raw[hi+1][3]=='ground' and raw[hi+1][0]-raw[hi][0]<180:
   en=blocks[b+1][1]
   cut=min(raw[hi][0]+1800,(raw[hi][0]+raw[en+1][0])/2 if en+1<len(raw) else 86400)
   while en>hi+1 and raw[en][0]>cut:en-=1
  origin=endpoint(raw[max(st,lo-1)]);dest=endpoint(raw[min(en,hi+1)])
  # A low point in the middle of a truncated approach is not a departure.
  if origin[1]=='low altitude estimate':
   climb=max(p[3] for p in raw[lo:hi+1] if p[0]-raw[lo][0]<=100)-raw[lo][3]
   if raw[lo][0]<90 or climb<125:origin=['?','insufficient climb evidence']
  if dest[1]=='low altitude estimate':
   descent=max(p[3] for p in raw[lo:hi+1] if raw[hi][0]-p[0]<=100)-raw[hi][3]
   if raw[hi][0]>86310 or descent<125:dest=['?','insufficient descent evidence']
  for m in matches[d['icao']]:
   if abs(m['departure_time']-1794528000-raw[lo][0])<90 and abs(m['observed_arrival_time_window'][0]-1794528000-raw[hi][0])<90:
    origin=[m['origin'],'paired transitions'];dest=[m['destination'],'paired transitions']
  calls=Counter((p[8] or {}).get('flight','').strip() for p in raw[lo:hi+1]);calls.pop('',None)
  call=calls.most_common(1)[0][0] if calls else d.get('r') or d['icao'].upper()
  chunks=[];part=[]
  for i in range(st,en+1):
   r=raw[i]
   if not within[i] or (part and (r[0]-part[-1][0]>(45 if r[3]=='ground' else 100) or dist(r,part[-1])>max(.3,(r[0]-part[-1][0])*.23))):
    if part:chunks.append(part)
    part=[]
   if within[i] and (not part or r[0]>part[-1][0]):part.append(r)
  chunks.append(part)
  for chunk in chunks:
   pts=[]
   for i,r in enumerate(chunk):
    g=r[3]=='ground'
    if pts and i<len(chunk)-1 and g==(pts[-1][3]==None)==(chunk[i+1][3]=='ground') and r[0]-pts[-1][0]<(3 if g else 12):continue
    pts.append([round(r[0],2),r[1],r[2],None if g else r[3],round(r[4] or 0),round(r[5] or 0)])
   air=[p for p in pts if p[3]!=None]
   if len(air)<3 or air[-1][0]-air[0][0]<20:continue
   yield dict(hex=d['icao'],call=call,type=d.get('t') or '?',leg=str(lo),origin=origin,dest=dest,real=pts,route=infer(air))
flights=[]
for file in sorted((base/'traces').glob('*.gz')):
 flights.extend(visits(j.loads(gzip.decompress(file.read_bytes()))))
print('visits',len(flights),'aircraft',len(set(f['hex'] for f in flights)), 'legs',len(set((f['hex'],f['leg']) for f in flights)), Counter(f[k][1] for f in flights for k in ['origin','dest']),flush=True)
frames=[]
for frame in j.loads(gzip.open(daily/'wind.json.gz').read())['frames']:
 levels=[[[round(v) for row in l[key][16:78:2] for v in row[178:304:2]] for key in ['height_ft','u','v']] for l in [frame['surface']]+frame['levels']]
 frames.append([frame['time'],levels])
(base/'visits.json').write_bytes(j.dumps(dict(flights=flights,airports=local,ring=ring,frames=frames)))
