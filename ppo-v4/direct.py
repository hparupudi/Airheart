"""Launch both live simulations, then optionally run full-day tests on unchanged routes."""
import os, sys, subprocess, time
from pathlib import Path

def run(root, run_dir, graph, replay=True):
    root, run_dir, graph = [Path(p).resolve() for p in (root,run_dir,graph)]
    code=root/'ppo-v4'
    v3=root/'ppo-v3/model.json'
    assert v3.is_file() and graph.is_file()
    assert not run_dir.exists(), 'Choose a fresh run directory'
    node=['node']
    if int(subprocess.check_output(['node','-p','process.versions.node.split(".")[0]']))<22:
        node=['npx','--yes','--package=node@22','--','node']
        subprocess.run(node+['--version'],check=True)
    env=dict(os.environ,AIRHEART_ROOT=str(root),PYTHONDONTWRITEBYTECODE='1')
    modes=['standardized','context']
    run_dir.mkdir(parents=True)
    workers=[]
    try:
        for i,m in enumerate(modes):
            args=node+['--max-old-space-size=7200',code/'live.mjs',m,str(240401+i),run_dir,graph]
            with (run_dir/(m+'.log')).open('w') as f:
                workers.append(subprocess.Popen(args,stdout=f,env=env))
        print('Building the two day-long simulations',flush=True)
        trainer=subprocess.Popen([sys.executable,'-u',code/'train.py',run_dir,v3],env=env)
        workers.append(trainer)
        while any(job.poll() is None for job in workers):
            for job in workers:
                if job.poll() not in (None,0):
                    raise RuntimeError('Process failed. Check the log for '+str(job.args))
            time.sleep(.5)
    finally:
        for job in workers:
            if job.poll() is None:job.terminate()
        for job in workers:job.wait()
    if not replay:return
    for mode in modes:
        for stage in ['independent','solver','stacked']:
            print('Replaying',mode,stage,flush=True)
            args=[code/'evaluate.mjs',mode] if stage=='solver' else [code/'stages.mjs',mode,stage]
            report=run_dir/(mode+'-'+stage+'.json')
            args+=[run_dir/'model.json',report]
            if stage=='independent':args.append(graph)
            with report.with_suffix('.log').open('w') as f:
                subprocess.run(node+['--max-old-space-size=7200']+args,check=True,stdout=f,env=env)
    subprocess.run([sys.executable,code/'report.py',run_dir],check=True,env=env)
if __name__=='__main__':
    run(Path(__file__).resolve().parents[1],sys.argv[1],sys.argv[2],'--train-only' not in sys.argv)
