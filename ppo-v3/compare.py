"""Run a new PPO export in offline Airheart, comparing equal starting populations."""
from pathlib import Path
import hashlib, json, os, subprocess, zipfile

def compare(reports, baseline, expected_model):
    rows = []
    for (mode,stage),r in reports.items():
        assert r['model']==expected_model and r['profile']==mode
        for scope in ('high','artcc'):
            ref = baseline['profiles'][mode][scope]
            start = ref[{'independent':'initial','solverPPO':'solver','stacked':'solverLuna'}[stage]]
            if stage=='solverPPO':
                assert r['deterministic'][scope]==start
                m = r['comparison'][scope]['ppoChanges']
            else:
                m = r['metrics'][scope]
                assert m['before']==start
            assert m['new']==0 and m['worsened']==0
            end = m['remaining']
            rows.append(dict(profile=mode,scope=scope,stage=stage,initial=ref['initial'],beforePPO=start,
                             remaining=end,cleared=start-end,previousRemaining=ref[stage],
                             previousRate=(start-ref[stage])/start,rate=(start-end)/start,
                             deltaPP=100*(ref[stage]-end)/start,totalRate=(ref['initial']-end)/ref['initial']))
    print('Profile        Scope  PPO stage      Before  Left   v2 rate  New rate  Delta pp   End-to-end')
    for r in rows:
        print('{profile:14} {scope:6} {stage:13} {beforePPO:6} {remaining:5} {previousRate:9.2%} {rate:9.2%} {deltaPP:+9.2f} {totalRate:12.2%}'.format(**r))
    return rows

def run_replay(archive, weights, output, baseline, profiles, stages):
    output.mkdir(parents=True,exist_ok=False)
    root = (output/'sim').resolve()
    with zipfile.ZipFile(archive) as z:
        z.extractall(root)
    node = ['node']
    if int(subprocess.check_output(['node','-p','process.versions.node.split(".")[0]']))<22:
        node = ['npx','--yes','--package=node@22','--','node']
    model_sha = hashlib.sha256(weights.read_bytes()).hexdigest()
    reports = {}
    for mode in profiles:
        for stage in stages:
            name = mode+'-'+stage
            path = output/(name+'.json')
            args = (['ppo-v3/evaluate.mjs',mode] if stage=='solverPPO'
                    else ['ppo-v3/stages.mjs',mode,stage])
            args += [str(weights.resolve()),str(path.resolve())]
            if stage=='independent':
                args.append('graph.gz')
            print('Replaying',name,flush=True)
            with (output/(name+'.log')).open('w') as log:
                subprocess.run(node+['--max-old-space-size=7200']+args,cwd=root,check=True,stdout=log,
                               env=dict(os.environ,AIRHEART_ROOT=str(root)))
            reports[mode,stage] = json.loads(path.read_text())
    rows = compare(reports,baseline,model_sha)
    (output/'rates.json').write_text(json.dumps(dict(model=model_sha,rows=rows),indent=2)+'\n')
    return rows
