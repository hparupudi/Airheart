"""Dated main-body index and structural diff. Preserve archived ids in faa.json.gz."""
import gzip, hashlib, json, re, unicodedata
from pathlib import Path
import pymupdf

pins = {
 'BB': ('atc.pdf', 'f91f7aea144ad9c8ac12a5c9106d113e1403c79e9ec4f4b5815cd7c05b48114e'),
 'CC': ('cc.pdf', '5abe094a4878fdc0e05837a554f92ed0ae09e5022196bd655da9644696f2b3ba'),
 'original': ('cc-original.pdf', '711cb9ef8f0c8af506cb53c3bed285ca6f4b5fd9e1deef32914e7d01fcc8f257'),
 'training': ('training.pdf','51fa3cc1d4642975e666b34c69578b299fa4517fae95fcf120ca5664f758875c')}
def norm(line):
 return ' '.join(re.sub('[−‐–‑]', '-',unicodedata.normalize('NFKC',line)).split())
def read(src,key):
 name,sha=pins[key]
 path=src/name
 if hashlib.sha256(path.read_bytes()).hexdigest()!=sha: raise ValueError('Unverified '+name)
 return pymupdf.open(path)
def extract(doc,key):
 starts={}
 for depth,name,n in doc.get_toc():
  m=re.match(r'Chapter (\d+)\.',name)
  if m: chapter=m[1]
  m=re.match(r'Section (\d+)\.',name)
  if m: starts[n]=(chapter+'-'+m[1],name)
  if name.startswith('Appendix '): starts[n]=(name[9],name)
  if name=='Index' or name.startswith('Pilot/Controller Glossary'): break
 end=n
 rows=[]; info={}; refs={}; duplicate=[]; headings={}; mixed=[]
 for page in range(min(starts),end):
  if page in starts:
   group,title=starts[page]
   ref=group
  buf=[]; i=0
  def push():
   nonlocal i
   if not buf:return
   i+=1
   text=' '.join(buf)
   if re.search(r' \d+-\d+-\d+\.\s+[“"A-Z]{3}',text): mixed.append([page,ref])
   rows.append(dict(book='ATC',edition=key,page=page,id=f'ATC-{key}-{page}-{i}',heading=title,group=group,section=ref,text=text))
   buf.clear()
  for raw in doc[page-1].get_text().splitlines():
   s=norm(raw)
   if not s or re.fullmatch(r'(?:\d+/\d+/\d+|(?:JO )?7110\.65\w+(?: CHG \d+)?|[A-Z0-9]+-\d+(?:-\d+)?|Appendix [A-Z])',s):continue
   m=re.match(r'^(\d+-\d+-\d+)\.\s*(.*)',s)
   if m and len(m[2])>2 and m[1].rsplit('-',1)[0]==group:
    push();ref=m[1]
    if ref in headings: duplicate.append([ref,page])
    headings[ref]=m[2]
   if len(' '.join(buf))>540 and (len(s)+len(' '.join(buf))>740 or re.match(r'^(?:[a-z]\.|NOTE|REFERENCE|EXAMPLE|PHRASEOLOGY|\d+\.)',s)):push()
   buf.append(s)
   record=info.setdefault(ref,dict(page=page,clauses=[],notes=[],exceptions=[],tables=[],references=[]))
   mark=re.match(r'^([a-z]\.|\d+\.|\([a-z0-9]+\))\s',s)
   if mark:record['clauses'].append([page,mark[1]])
   if s.startswith('NOTE'):record['notes'].append(page)
   if re.search(r'\b(except|unless|exception)\b',s,re.I):record['exceptions'].append(page)
   if re.match(r'^(TBL|FIG) ',s):record['tables'].append(page)
   refs.setdefault(ref,[]).append(s)
  push()
 for ref,lines in refs.items():
  body=' '.join(lines)
  info[ref]['references']=sorted(set(re.findall(r'\b\d+-\d+-\d+\b',body))-{ref})
  info[ref]['digest']=hashlib.sha256(re.sub(r'\s','',body).encode()).hexdigest()
 return rows,dict(sections=starts,headings=headings,records=info,duplicates=duplicate,mixed=mixed)
def build(src,root):
 docs={k:read(src,k) for k in pins}
 rows=[];report={'sources':pins}
 for key in ['BB','CC']:
  part,report[key]=extract(docs[key],key)
  rows.extend(part)
  print(key,len(part),len(report[key]['headings']),report[key]['duplicates'],report[key]['mixed'][:10])
 a,b=[report[k]['records'] for k in ['BB','CC']]
 report['delta']={k:[r for r in sorted(a.keys()&b.keys()) if a[r][k]!=b[r][k]] for k in ['digest','references']}
 report['delta'].update(added=sorted(b.keys()-a.keys()),removed=sorted(a.keys()-b.keys()),
  heading=[r for r,h in report['BB']['headings'].items() if r in b and report['CC']['headings'].get(r)!=h])
 report['correctionPages']=[i+1 for i,(x,y) in enumerate(zip(docs['original'],docs['CC'])) if norm(x.get_text())!=norm(y.get_text())]
 print('corrections',report['correctionPages'][:30])
 (root/'orders.json.gz').write_bytes(gzip.compress(json.dumps(rows,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
 (root.parent/'docs/order-diff.json').write_text(json.dumps(report,ensure_ascii=False,indent=1)+'\n')
if __name__=='__main__':
 import sys
 build(Path(sys.argv[1]),Path(__file__).resolve().parents[1]/'manuals')
