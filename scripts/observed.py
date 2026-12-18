"""Build the recorded side from the original adsb.lol trace archive, UTC 2026-11-13."""
from pathlib import Path
import json, gzip, hashlib, sys, math
base=Path(__file__).resolve().parents[1]/'public/data'
archive=Path(sys.argv[1])/'data/daily/2026-11-13'
legs={f['id']:f for f in json.loads((archive/'demand.json').read_text())['flights']}
replay=json.loads((base/'replay.json').read_text())
out={}
for f in replay['flights']:
    leg=legs[f['id']]
    assert all(leg[k]==f[j] for k,j in [('origin','origin'),('destination','dest'),('callsign','call')])
    raw=gzip.decompress((archive/'traces'/(leg['aircraft_icao24']+'.json.gz')).read_bytes())
    assert hashlib.sha256(raw).hexdigest()==leg['trace_sha256']
    trace=json.loads(raw)
    assert trace['icao']==leg['aircraft_icao24']
    dep=leg['departure_time_window']
    arr=leg['observed_arrival_time_window']
    pts=[]
    for row in trace['trace']:
        offset,lat,lon,alt,gs,track=row[:6]
        t=round(trace['timestamp']+offset,2)
        if not dep[1]<=t<=arr[0] or alt=='ground' or not all(isinstance(x,(int,float)) for x in [lat,lon]):continue
        if pts and t<=pts[-1][0]:continue
        pts.append([t,lat,lon,alt,gs,track])
    assert pts[0][0]==dep[1] and pts[-1][0]==arr[0]
    # Retain boundary reports and observations approximately every 5 seconds.
    kept=[pts[0]]
    for i,p in enumerate(pts[1:],1):
        if p[0]-kept[-1][0]>=5 or i==len(pts)-1 or pts[i+1][0]-p[0]>30:kept.append(p)
    out[f['id']]=dict(departure=dep,arrival=arr,points=kept)
print(len(out),sum(len(v['points']) for v in out.values()))
(base/'observed.json').write_text(json.dumps(out,separators=(',',':'),allow_nan=False))
