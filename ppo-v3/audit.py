"""Replay all synthetic test windows in Airheart with fresh sequential verification."""
import argparse, gzip, json, hashlib, subprocess, tempfile
from concurrent.futures import ThreadPoolExecutor
from collections import Counter, deque
from pathlib import Path
root = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument('weights',type=Path,nargs='+')
parser.add_argument('--cache',type=Path)
args = parser.parse_args()
meta = json.loads((root/'manifest.json').read_text())
batch = meta['shard']
with gzip.open(root/'packets.jsonl.gz') as f:
    expected = [row['hash'] for line in deque(f,meta['episodes']['test']) for row in json.loads(line)['cases']]
start = (meta['episodes']['train']+meta['episodes']['validation'])//batch
with tempfile.TemporaryDirectory() as d:
    cache = args.cache or Path(d)/'seeds.gz'
    if not args.cache:
        subprocess.run(['node','--max-old-space-size=7200',root/'seeds.mjs',cache],check=True,stdout=subprocess.DEVNULL)
    def run(n):
        path = Path(d)/str(n)
        subprocess.run(['node',root/'simulate.mjs',cache,'test',str(n),str(batch),path,model],check=True)
        return json.loads(path.with_suffix('.json').read_text())
    results = []
    for model in args.weights:
        with ThreadPoolExecutor(max_workers=4) as pool:
            shards = list(pool.map(run,range(start,start+meta['episodes']['test']//batch)))
        assert [h for s in shards for h in s['hashes']]==expected
        totals = sum((Counter(s['live']) for s in shards),Counter())
        assert sum(totals.values())-totals['cleared']==len(expected)
        results.append(dict(model=hashlib.sha256(model.read_bytes()).hexdigest(),targets=len(expected),
                            rate=totals['cleared']/len(expected),**totals))
    print(json.dumps(results,indent=2))
