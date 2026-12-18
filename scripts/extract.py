"""Rebuild the compact research fixtures. Arguments are the replay lab and FAA NASR CSV zip."""
import csv, gzip, json, sys, zipfile, io
from pathlib import Path
from collections import defaultdict

lab = Path(sys.argv[1])
daily = lab/'data/daily/2026-11-13'
out = Path(__file__).resolve().parents[1]/'public/data'
def save(name,obj):
    print(name,len(obj),flush=True)
    (out/(name+'.json')).write_text(json.dumps(obj,separators=(',',':'),allow_nan=False))

def replay():
    archive=json.load(open(lab/'web/daily-scenario.json'))
    now=archive['start']+44*60
    flights=[]
    for plan in archive['plans']:
        if not plan['states'][0][0]<=now<plan['completion']['time']: continue
        p=json.load(gzip.open(lab/plan['audit_file']))
        d=p['demand']
        path=[[d['origin'],*d['state'][1:4],0,'']]
        for leg in p['legs']:
            edge=leg['edge']
            name=edge['to'].split('|')
            name=name[1] if len(name)>1 else name[0][1:].upper()
            path.append([name,*leg['states'][-1][1:4],round(leg['tas_kt'],2),edge.get('airway','')])
        path[-1][0]=d['destination']
        j=next(i for i,x in enumerate(p['states']) if x[0]>now)
        a,b=p['states'][j-1:j+1]
        pos=[x+(y-x)*(now-a[0])/(b[0]-a[0]) for x,y in zip(a,b)]
        k=1+next(i for i,l in enumerate(p['legs']) if l['states'][-1][0]>now)
        flights.append(dict(id=p['icao24'],call=p['callsign'] or p['icao24'][:6].upper(),type=d['aircraft_type'],
             origin=d['origin'],dest=d['destination'],lat=pos[1],lon=pos[2],alt=pos[3],mass=pos[4],prior=d["state"][4]-pos[4],
             dry=p['mass_assumptions']['load']['zero_fuel_mass_kg'],tas=path[k][4],path=path,k=k,
             target=p['completion']['time']-p['departure_delay_s'],source='Replay Lab'))
    save('replay',dict(start=now,flights=flights))
    models={}
    for name,m in json.load(gzip.open(daily/'performance.json.gz'))['types'].items():
        axes=[]; indexes=[]
        for key,step in zip(('mass_kg','altitudes_ft','speeds_kt','vertical_speeds_fpm'),(2,4,4,5)):
            axis=m[key]
            idx=sorted(set(list(range(0,len(axis),step))+[len(axis)-1]))
            indexes.append(idx); axes.append([axis[i] for i in idx])
        flow=[round(m['kg_s'][a][b][c][d],5) for a in indexes[0] for b in indexes[1] for c in indexes[2] for d in indexes[3]]
        models[name]=dict(name=m['name'],engine=m['engine'],count=m.get('turn_model',{}).get('engine_count'),
                          axes=axes,flow=flow,empty=m['oew_kg'],max=m['mtow_kg'])
    save('models',models)
    frames=[]
    for frame in json.load(gzip.open(daily/'wind.json.gz'))['frames'][:4]:
        levels=[]
        for l in [frame['surface']]+frame['levels']:
            levels.append([[round(v) for row in l[key][16:78:2] for v in row[178:304:2]] for key in ['height_ft','u','v']])
        frames.append([frame['time'],levels])
    save('winds',frames)

def navigation():
    z=zipfile.ZipFile(sys.argv[2])
    def rows(name):
        return csv.DictReader(io.TextIOWrapper(z.open(name+'.csv'),encoding='latin1'))
    def coord(r):
        return [round(float(r[a+'_DECIMAL']),5) for a in ('LAT','LONG')]
    fixes=defaultdict(list);airports={};centers=defaultdict(list)
    for name,key in [('FIX_BASE','FIX_ID'),('NAV_BASE','NAV_ID')]:
        for r in rows(name):
            if r['LAT_DECIMAL']:fixes[r[key]].append(coord(r))
    for r in rows('APT_BASE'):
        if r['LAT_DECIMAL']:
            airports[r.get('ICAO_ID') or r['ARPT_ID']]=coord(r)+[round(float(r['ELEV'] or 0)),r['ARPT_ID']]
    for r in rows('ARB_SEG'):
        if r['ALTITUDE']=='HIGH' and r['TYPE']=='ARTCC': centers[r['LOCATION_ID']].append(coord(r))
    airways=[[r['AWY_ID'],r['FROM_POINT'],r['TO_POINT'],r['AWY_SEG_GAP_FLAG']] for r in rows('AWY_SEG_ALT') if r['TO_POINT']]
    save('nasr',dict(fixes=fixes,airports=airports,airways=airways,centers=centers))
navigation()
replay()
