"""Audit a completed direct-training session, including stored rollouts and input splits."""
from collections import Counter
from pathlib import Path
import json, hashlib, sys

root = Path(sys.argv[1])
def read(path):
    return json.loads(path.read_text())

training=read(root/'training.json')
modes=('standardized','context')
cfg=training['config']
assert hashlib.sha256((root/'model.json').read_bytes()).hexdigest()==training['model']
model=read(root/'model.json')
assert model['dataset']==hashlib.sha256(b''.join((root/m/'inputs.json').read_bytes() for m in modes)).hexdigest()
assert model['update']==max(training['history'][1:],key=lambda r:r['score'])['update']
packets={m:read(root/m/'inputs.json')['rows'] for m in modes}
held={f for rows in packets.values() for p in rows if p['t']>=cfg['validationStart'] for f in p['ids']}
counts=Counter()
lengths=Counter()
seen=set()
for m in modes:
    k=0
    trials=0
    for step in range(cfg['updates']+1):
        for validation in ([True] if not step else [False,True] if step%5==0 else [False]):
            requests=read(root/m/f'request{k}.json')['batches']
            outcomes=read(root/m/f'response{k}.json')['steps']
            assert len(requests)==len(outcomes)
            matches=Counter()
            for group,results in zip(requests,outcomes):
                assert len(group)==len(results) and 1<=len(group)<=16
                if not validation:
                    lengths[len(group)]+=1
                changed=set()
                for (i,a),(r,status) in zip(group,results):
                    packet=packets[m][i]
                    assert (packet['t']>=cfg['validationStart'])==validation
                    assert 0<=a<len(packet['obs']['choices'])
                    if not validation:
                        assert not held.intersection(packet['ids'])
                        counts[status]+=1
                        seen.add((m,i))
                    if status=='accepted':
                        assert r>0 and a!=0
                        side=0 if packet['obs']['actions'][a][1] else 1
                        assert not changed.intersection(packet['ids'])
                        changed.add(packet['ids'][side])
                    elif status=='rejected':
                        assert r==-1 and a!=0
                    elif status=='abstained':
                        assert r==0 and a==0
                    else:
                        assert status=='superseded' and r==0
                    trials+=int(status in ('accepted','rejected'))
                    matches[status]+=1
                    matches['cleared']+=max(r,0)
            if validation:
                assert dict(matches)==training['history'][step//5]['outcomes'][m]
            k+=1
    assert read(root/m/f'request{k}.json')['stop']
    assert trials==training['counters'][m]['attempts']
assert sum(counts.values())-counts['superseded']==training['activeTrainingDecisions']
assert sum(lengths.values())==training['episodes']
print(json.dumps(dict(sampledDistinct=len(seen),trainingSlots=counts,episodeLengths=lengths),indent=2))
