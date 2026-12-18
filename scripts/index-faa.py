"""Build the local FAA passage collection from pinned order PDFs and replay-day weather."""
from pathlib import Path
import re, json, gzip, csv, sys, hashlib, datetime, unicodedata
import pymupdf
root=Path(__file__).resolve().parents[1]/'manuals'
src=Path(sys.argv[1])
docs={
 'ATC':dict(file='atc.pdf',order='JO 7110.65BB Change 3',url='https://www.faa.gov/documentLibrary/media/Order/7110.65BB_Bsc_w_Chg_1_2_and_3_dtd_7-9-26_Final.pdf'),
 'TRN':dict(file='training.pdf',order='JO 3120.4S',url='https://www.faa.gov/documentLibrary/media/Order/FAA_Order_JO_3120.4S_AdminUpdate_VP_--Correct_Updated_Version-Dec_6.pdf')}
def save(name,obj):
 (root/(name+'.json.gz')).write_bytes(gzip.compress(json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
passages=[]
for key,meta in docs.items():
 path=src/meta['file']
 doc=pymupdf.open(path)
 meta.update(pages=len(doc),sha256=hashlib.sha256(path.read_bytes()).hexdigest())
 assert len(doc)==(927 if key=='ATC' else 285)
 toc=doc.get_toc();heading='';part='';para='';title=''
 for num,page in enumerate(doc,1):
  for depth,name,n in toc:
   if n!=num:continue
   if depth==1:part=name;heading='';para=''
   if depth==2:heading=name;para=''
  lines=[]
  for line in page.get_text().splitlines():
   s=' '.join(unicodedata.normalize('NFKC',line).replace('−','-').split())
   if not s or re.fullmatch(r'(?:\d{1,2}/\d{1,2}/\d{2,4}|(?:JO )?7110\.65\w+(?: CHG \d+)?|JO 3120\.4S|[A-Z0-9]+-\d+(?:-\d+)?|Appendix [A-Z])',s):continue
   lines.append(s)
  if lines and lines[-1].lower() in heading.lower():lines.pop()
  chunks=[];buf=''
  def push():
   if len(buf)>40:chunks.append((para,buf))
  for line in lines:
   m=re.match(r'^(\d+-\d+-\d+)\.\s+[A-Z]',line) if key=='ATC' else None
   if m:
    push();buf='';para=m[1]
   if len(buf)>545 and (len(buf)+len(line)>740 or re.match(r'^(?:[a-z]\.|NOTE|REFERENCE|EXAMPLE|PHRASEOLOGY|\d+\.)',line)):
    push();buf=''
   buf=(buf+' '+line).strip()
  push()
  for i,(ref,body) in enumerate(chunks):
   passages.append(dict(id=f'{key}-{num}-{i+1}',book=key,page=num,section=ref,heading=(heading or part)[:105],text=body))
 print(key,meta['pages'],len(set(p['page'] for p in passages if p['book']==key)),len([p for p in passages if p['book']==key]))
save('faa',dict(docs=docs,passages=passages))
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
