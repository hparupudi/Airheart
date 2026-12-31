"""Generate segment-only profiles. Inputs are the replay traces, NAARMO
workbook directory, previous RVSM output directory and output JSON path.
Run in the flight-lab root. No registrations or serials are exported."""
import gzip, hashlib, json, sys
from collections import Counter, defaultdict
from zipfile import ZipFile
import xml.etree.ElementTree as ET
from pathlib import Path
import re
def rows(path):
 with ZipFile(path) as z:
  strings=[''.join(i.itertext()) for i in ET.fromstring(z.read('xl/sharedStrings.xml'))]
  for _,r in ET.iterparse(z.open('xl/worksheets/sheet1.xml')):
   if not r.tag.endswith('}row'): continue
   row={}
   for c in r:
    k=re.sub(r'\d','',c.attrib['r'])
    v=c.findtext('{*}v')
    if v is not None:row[k]=strings[int(v)] if c.get('t')=='s' else v
   yield row
   r.clear()

traces, books, previous, output = map(Path, sys.argv[1:])
region = Path('public/ztl/region.json')
flights = json.load(gzip.open(region))['flights']
profiles = json.loads((previous/'classifications.json').read_text())
assert profiles['date'] == '2026-11-13'
assert profiles['regionSHA256'] == hashlib.sha256(region.read_bytes()).hexdigest()
assert len(flights) == len(profiles['classes'])

def norm(value):
    return (value or '').upper().replace('-', '').replace(' ', '').strip()

registrations = {}
for f in flights:
    key = f['hex']
    if key in registrations:
        continue
    with gzip.open(traces/(key+'.gz')) as handle:
        header = handle.read(4096).split(b'"trace"')[0]
        d = json.loads(header.rstrip().rstrip(b',')+b'}')
    assert d['icao'] == key and (d.get('t') or '?') == f['type']
    assert 1794528000 <= d['timestamp'] < 1794614400
    registrations[key] = norm(d.get('r'))
frequency = Counter(registrations.values())
candidates = defaultdict(set)
profiles['sources'] = []
for record in json.loads((previous/'sources.json').read_text()):
    if record['date'] > '20261113':
        continue
    book = books/record['file']
    assert hashlib.sha256(book.read_bytes()).hexdigest() == record['sha256']
    data = iter(rows(book))
    assert record['date'] in next(data)['A']
    header = next(row for row in data if 'Registration' in row.values())
    profiles['sources'].append(record)
    for row in data:
        obj = {v: row.get(k, '').strip() for k,v in header.items()}
        reg = norm(obj['Registration'])
        typ = norm(obj.get('ICAO Type') or obj.get('Aircraft Type'))
        if reg and frequency[reg] == 1:
            candidates[reg].add((typ, obj['Serial Number'].upper()))

for i, (f, entry) in enumerate(zip(flights, profiles['classes'])):
    assert i == f['id']
    entry.pop('stable', None)  # omit post-replay corroboration
    rows_for_reg = candidates[registrations[f['hex']]]
    if f['type'] == '?' and len(rows_for_reg) == 1:
        typ, serial = next(iter(rows_for_reg))
        if typ and serial and re.fullmatch('[A-Z0-9]{2,4}', typ):
            entry['candidateType'] = typ
            assert entry['status'] == 'unknown'
print(Counter(e['candidateType'] for e in profiles['classes'] if 'candidateType' in e))
output.write_text(json.dumps(profiles,indent=1)+'\n')
