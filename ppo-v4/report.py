"""Compare new reports with the completed v3 run on the identical initial populations."""
from pathlib import Path
import sys,json,hashlib
folder=Path(sys.argv[1])
def read(file):return json.loads(file.read_text())
old=read(Path(__file__).resolve().parents[1]/'ppo-v3/replay.json')
new=read(folder/'training.json')
assert old['model']==new['parent']
assert new['model']==hashlib.sha256((folder/'model.json').read_bytes()).hexdigest()
out={'model':new['model'],'parent':old['model'],'profiles':{},'rows':[]}
print('Profile      Stage        Scope  Total Locked  Clear hint    v3    v4    v3 rate  v4 rate')
for mode in ['standardized','context']:
    out['profiles'][mode]={}
    for stage in ['independent','solver','stacked']:
        d=read(folder/f'{mode}-{stage}.json')
        assert d['model']==new['model'] and d['profile']==mode
        slot='solverPPO' if stage=='solver' else stage
        if stage=='solver':
            assert d['plan']['binding']==old['profiles'][mode][slot]['plan']['binding']
            d.pop('decisions')
        out['profiles'][mode][slot]=d
        for scope in ['high','artcc']:
            prior=next(r for r in old['rows'] if (r['profile'],r['scope'],r['stage'])==(mode,scope,slot))
            if stage=='solver':
                audit=d['comparison'][scope]['ppoChanges']
                first=d['deterministic'][scope]
                cov={}
            else:
                audit=d['metrics'][scope]
                first=audit['before']
                cov=d['contrast']['coverage'][scope]
                assert cov['locked']+cov['noMenu']+cov['clearHint']+cov['noClearHint']==first
            assert first==prior['beforePPO'] and audit['new']==audit['worsened']==0
            v3=prior['cleared']
            v4=first-audit['remaining']
            row=dict(profile=mode,stage=stage,scope=scope,before=first,coverage=cov,
                     v3=v3,v4=v4,difference=v4-v3,v3Rate=v3/first,v4Rate=v4/first,
                     totalRate=1-audit['remaining']/prior['initial'])
            out['rows'].append(row)
            print(f"{mode:13}{stage:13}{scope:7}{first:5} {cov.get('locked','-'):6} {cov.get('clearHint','-'):10} {v3:6}{v4:6} {v3/first:9.2%} {v4/first:8.2%}")
(folder/'replay.json').write_text(json.dumps(out,indent=2)+'\n')
