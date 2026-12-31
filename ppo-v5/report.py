"""Check the event traces, training counts and paired November 13 comparison."""
import json, hashlib, sys
from pathlib import Path
from collections import Counter
folder=Path(sys.argv[1])
def read(name):
    return json.loads((folder/(name+'.json')).read_text())
training=read('training')
model=read('model')
model_sha=hashlib.sha256((folder/'model.json').read_bytes()).hexdigest()
assert model_sha==training['model'] and model['update']==training['update']
history=training['history']
totals=Counter()
pending=set()
for batch in history:
    assert batch['start'] not in pending and 14400<=batch['start']<72000
    pending.add(batch['start'])
    if batch['logpError'] is not None:
        totals['updates']+=1
        assert batch['logpError']<1e-4
    for r in batch['rollouts']:
        assert r['ticks']==120
        totals.update({k:r[k] for k in ['ticks','deskTicks','decisions','issued','accepted','dual','cross']})
        assert sum(r['reasons'].values())==r['decisions']
assert len(pending)==32
assert max((b for b in history if 'score' in b),key=lambda b:b['score'])['update']==training['update']
results={'training':dict(totals),'update':training['update'],'model':model_sha,'profiles':{}}
print('Training',dict(totals))
print('Profile       Scope   Initial     v4      v5    v4 rate  v5 rate   delta pp   New   Worse')
for mode in ['standardized','context']:
    d=read(mode)
    assert d['model']==model_sha and d['profile']==mode
    st=d['stats']
    assert st['ticks']==5760 and sum(st['reasons'].values())==st['decisions']
    assert len(d['commands'])==st['accepted']
    assert all(s['peak']<=s['limit'] for s in d['desks'])
    dual=cross=0
    kinds=Counter()
    busy={}
    for c in d['commands']:
        assert c['at']%15==0 and c['removed']>=1
        assert len(set(c['ids']))==2 and len(c['orders']) in [1,2]
        assert len(set(o['id'] for o in c['orders']))==len(c['orders'])
        assert set(c['owners']).issubset(c['confirmed'])
        dual+=len(c['orders'])==2
        cross+=c['owners'][0]!=c['owners'][1]
        for o in c['orders']:
            assert o['id'] in c['ids'] and o['start']==c['at']+15
            assert o['start']<o['end']<=c['at']+600
            assert o['by']==c['owners'][c['ids'].index(o['id'])]
            assert busy.get(o['id'],0)<=c['at']
            busy[o['id']]=o['end']+60
            kinds[o['kind']]+=1
    assert st['dual']==dual and st['cross']==cross
    results['profiles'][mode]={k:d[k] for k in ['baseline','schedule','stats','source','metrics','audit']}
    results['profiles'][mode]['maneuvers']=dict(kinds)
    for scope,m in d['metrics'].items():
        assert m['net']==m['before']-m['remaining']
        print(f"{mode:14}{scope:6}{m['before']:8}{m['v4']:8}{m['net']:8}{m['v4Rate']:10.2%}{m['rate']:9.2%}{m['deltaPP']:11.2f}{m['new']:6}{m['worsened']:8}")
    for k,a in {**d['metrics'],**d['audit']}.items():
        if a['new'] or a['worsened']:
            print('Check regressions in',mode,k,a)
(folder/'comparison.json').write_text(json.dumps(results,indent=2)+'\n')
