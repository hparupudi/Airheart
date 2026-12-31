"""Create an optional, local Colab replay archive using an explicit input allowlist."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import argparse, hashlib, json, os, re

here = Path(__file__).resolve().parent
root = Path(os.environ.get('AIRHEART_ROOT',here.parent)).resolve()
args = argparse.ArgumentParser()
args.add_argument('graph',type=Path)
args.add_argument('output',type=Path)
opt = args.parse_args()
assert hashlib.sha256(opt.graph.read_bytes()).hexdigest()=='e518ab2839b144e2e6cc10202817670a93a55d7a0452247d9866e096d385de24'
sources = set()
def include(name):
    path = (root/name).resolve()
    assert path.is_relative_to(root) and path.suffix=='.js'
    if path in sources:
        return
    sources.add(path)
    for dep in re.findall(r"""(?:from\s*|import\s*)['"](\.[^'"]+\.js)['"]""",path.read_text()):
        include(path.parent/dep)
for module in ['scripts/artcc-world','scripts/fleet-optimize','scripts/fleet-route','scripts/luna-budget',
               'scripts/fleet-packet','public/ztl/center-policy','public/ztl/center-results','public/ztl/fleet-review',
               'public/ztl/conflict-delta']:
    include(module+'.js')
with ZipFile(opt.output,'x',compression=ZIP_DEFLATED,compresslevel=2) as z:
    z.writestr('package.json',json.dumps({'private':True,'type':'module'}))
    z.write(opt.graph,'graph.gz')
    for path in sorted(sources):
        z.write(path,path.relative_to(root))
    for name in ['independent','evaluate','stages','policy','world']:
        z.write(here/(name+'.mjs'),'ppo-v3/'+name+'.mjs')
    for name in ['LICENSE','LICENSE-ODbL.txt','OPENAP-LICENSE.txt']:
        z.write(here/name,'licenses/'+name)
    for name in ['public/data/nasr.json','manuals/artcc.json.gz','manuals/artcc-sources.json']:
        z.write(root/name,name)
    for pattern in ['region','paths[0-9]*','reports[0-9]*','fleet','schedule','coverage','center-initial','center-context','center-standardized']:
        for f in sorted((root/'public/ztl').glob(pattern+'.json')):
            z.write(f,f.relative_to(root))
    for mode in ['context','standardized']:
        folder = Path('data/center-20261113-v4')
        f = folder/(mode+'.json.gz')
        z.write(root/f,f)
        path = folder/mode/'report.json'
        rpt = json.loads((root/path).read_text())
        keep = {k:rpt[k] for k in ['provider','combined','outcomes']}
        keep['plan'] = {'binding':rpt['plan']['binding']}
        keep['decisions'] = [dict(status='accepted',changedId=d['changedId'],selected=d['selected'])
                             for d in rpt['decisions'] if d['status']=='accepted']
        z.writestr(str(path),json.dumps(keep))
print('Replay archive SHA-256',hashlib.sha256(opt.output.read_bytes()).hexdigest())
