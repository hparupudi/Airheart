"""Python 3.9+ driver. Workers are independent Node processes, scheduled in deterministic shards."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from collections import Counter
import argparse, gzip, hashlib, json, shutil, subprocess, time

root = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument('directory', type=Path, help='new output directory')
parser.add_argument('--workers', type=int, default=6)
parser.add_argument('--cache', type=Path, help='prebuilt seeds.gz from seeds.mjs')
args = parser.parse_args()
out = args.directory.resolve()
out.mkdir(parents=True, exist_ok=False)
work = out / 'shards'
work.mkdir()
cache = args.cache or work / 'seeds.gz'
if not args.cache:
    subprocess.run(['node','--max-old-space-size=7200',root/'seeds.mjs',cache],check=True)
with gzip.open(cache) as f:
    meta = json.load(f)['meta']
splits = {'train':25000,'validation':1000,'test':1000}
batch = 250
tasks = [(name,i) for name,total in splits.items() for i in range(total//batch)]
def run(task):
    n,(name,i) = task
    path = work / f'{n:03}'
    subprocess.run(['node',root/'simulate.mjs',cache,name,str(n),str(batch),path],check=True,stdout=subprocess.DEVNULL)
    return name, path
start = time.monotonic()
stats = {name:Counter() for name in splits}
seen = set()
with ThreadPoolExecutor(max_workers=args.workers) as pool, (out/'encounters.bin.gz').open('wb') as data, (out/'packets.jsonl.gz').open('wb') as raw:
    for n,(name,path) in enumerate(pool.map(run,enumerate(tasks)),1):
        stats[name].update(json.loads(path.with_suffix('.json').read_text()))
        for h in path.with_suffix('.sha').read_text().splitlines():
            assert h not in seen, 'duplicate packet'
            seen.add(h)
        for dest,ext in [(data,'.bin.gz'),(raw,'.jsonl.gz')]:
            with path.with_suffix(ext).open('rb') as f:
                shutil.copyfileobj(f,dest)
        print(n,len(tasks),name,len(seen),round(time.monotonic()-start,1),flush=True)
assert len(seen)==sum(splits.values())*4
def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
manifest = dict(meta,episodes=splits,stats=stats,distinct=len(seen),horizon=4,shard=batch,
                encoder=sha(root/'policy.mjs'),files={f.name:sha(f) for f in out.glob('*.gz')})
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
print(manifest)
