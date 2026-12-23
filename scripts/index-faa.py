"""Build the local FAA passage collection from pinned order PDFs and replay-day weather."""
from pathlib import Path
import re, json, gzip, csv, sys, hashlib, datetime, unicodedata
import pymupdf
root=Path(__file__).resolve().parents[1]/'manuals'
src=Path(sys.argv[1])
from order_index import build
build(src,root)
# Archived request citations retain the original id space in faa.json.gz.
def save(name,obj):
 (root/(name+'.json.gz')).write_bytes(gzip.compress(json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
if '--orders-only' in sys.argv: sys.exit(0)
wx={}
for r in csv.DictReader(open(src/'metar.csv')):
 t=(datetime.datetime.fromisoformat(r['valid'])-datetime.datetime(2026,11,13)).total_seconds()
 if -7200<=t<86400 and r['metar'].startswith('K'+r['station']+' '):
  wx.setdefault('K'+r['station'],[]).append([int(t),r['metar']])
for rows in wx.values():rows.sort()
print('METAR', {k:len(v) for k,v in wx.items()})
perf=json.load(gzip.open(Path.home()/'adsb-replay-lab/data/daily/2026-11-13/performance.json.gz'))['types']
types={k:{name:v[name] for name in ['name','cruise_mach','cruise_height_ft','oew_kg','mtow_kg','mlw_kg','engine','turn_model']} for k,v in perf.items()}
save('environment',dict(metar=wx,types=types,frames=json.load(open(src.parent/'visits.json'))['frames']))
