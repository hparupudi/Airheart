"""Offline allowlist for Atlanta Center. Rebuild with the four pinned PDFs."""
import gzip, hashlib, json, re, sys
from pathlib import Path
import pymupdf
from order_index import norm

root = Path(__file__).resolve().parents[1] / 'manuals'
docs = json.loads((root / 'artcc-sources.json').read_text())
orders = json.loads(gzip.decompress((root / 'orders.json.gz').read_bytes()))
rows = []


def pdf(key):
    path = Path(sys.argv[1]) / (key.lower() + '.pdf')
    if hashlib.sha256(path.read_bytes()).hexdigest() != docs[key]['sha256']:
        raise ValueError('Unverified ' + path.name)
    return pymupdf.open(path)


def add(key, section, topic, pages, start='', stop='', clause=None):
    # Join before slicing. Preserve continuation notes, conditions and PDF page spans.
    body = ' '.join(t for _, t in pages)
    lo = body.index(start)
    hi = body.index(stop, lo + 1) if stop else len(body)
    text = body[lo:hi].strip()
    text = re.sub(r' (?:and Oceanic )?Procedures \(ATOP\)$| (?:Radar Separation|General)$', '', text)
    used, offset = [], 0
    for page, part in pages:
        if offset < hi and offset + len(part) > lo:
            used.append(page)
        offset += len(part) + 1
    if len(text) < 50 or len(text) > 2100 or re.search(r'\bTERMINAL[.:]|\bMEARTS\b', text):
        raise ValueError((key, topic, len(text), text[:90]))
    book = 'NTC' if key.isdigit() else 'FAC' if key in ('EE','FF') else 'ATC'
    rows.append(dict(id=f'ZTL-{key}-{topic}', book=book, document=key, topic=topic,
                     group=section.rsplit('-', 1)[0], section=section, clause=clause or section,
                     page=used[0], endPage=used[-1], text=text))


for edition in ['BB', 'CC']:
    def atc(section, topic, start='', stop='', clause=None):
        parts = [(p['page'], p['text']) for p in orders
                 if p['edition'] == edition and p['section'] == section]
        add(edition, section, topic, parts, start, stop, clause)

    atc('5-5-4', 'eram', 'd. ERAM:', '3. Up to and including FL 230', '5-5-4d1–2')
    atc('5-5-4', 'reduced', '3. Up to and including FL 230', '4. When transitioning', '5-5-4d3')
    atc('5-5-4', 'transition', '4. When transitioning', 'REFERENCE- FAA Order JO 7210.3', '5-5-4d4')
    wake = 'f' if edition == 'BB' else 'g'
    atc('5-5-4', 'wake', wake + '. EN ROUTE.', '3. Separate an aircraft landing', '5-5-4'+wake+'1–2')
    atc('4-5-1', 'vertical', stop='NOTE- Oceanic')
    atc('5-5-5', 'level', stop='REFERENCE-', clause='5-5-5a')
    atc('5-5-5', 'vacating', 'b. Assign an altitude', 'REFERENCE-', '5-5-5b')
    atc('5-6-1', 'vectors', stop='REFERENCE-', clause='5-6-1a–c')
    atc('5-7-1', 'speed', stop='a. Consider')
    atc('5-7-1', 'compression', 'a. Consider', 'b. Do not assign', '5-7-1a')
    atc('5-7-1', 'consent', 'b. Do not assign', 'REFERENCE-', '5-7-1b1–3')
    atc('5-7-3', 'airspeed', stop='b. To aircraft operating', clause='5-7-3a')
    atc('5-4-5', 'handoff', stop='c. Advise', clause='5-4-5a–b')
    atc('5-4-6', 'receiving', stop='d. After accepting', clause='5-4-6a–c')
    atc('5-4-7', 'pointOut', stop='REFERENCE-', clause='5-4-7a1(a)')
    atc('2-1-14', 'coordination', stop='REFERENCE-')
    atc('2-1-15', 'transfer', stop='REFERENCE-', clause='2-1-15a')
    atc('2-10-1', 'team', stop='b. Terms.')
    atc('2-1-2', 'priority', stop='REFERENCE-')
    atc('2-1-6', 'safety', stop='NOTE-')
    atc('2-1-8', 'minimumFuel')
    atc('2-1-31', 'sensitive')
    atc('5-13-1', 'alert', stop='c. Suppressing')
    atc('5-13-3', 'interim', stop='NOTE-')
    atc('13-1-2', 'automation', stop='d. When a conflict')
    atc('13-1-2', 'resolution', 'd. When a conflict', clause='13-1-2d–e')
    atc('10-2-1', 'emergency', stop='b. After initiating')
    atc('A', 'relief', stop='2. DISCUSSION')
    atc('B', 'weatherDeviation', stop='2. DISCUSSION')
    if edition == 'CC':
        atc('2-1-21', 'advisories', stop='Provide this service')
        atc('7-6-2', 'mixed')

# Extract only selected en route paragraphs, stopping at the next numbered heading.
for key in ['EE','FF']:
    with pdf(key) as doc:
        sections = {}
        toc = doc.get_toc()
        ref = None
        for _, name, page in toc:
            if name.startswith('Append'):
                break
            if not name.startswith('Chapter '):
                continue
            chapter = name.split('.')[0].split()[1]
            if chapter not in ('6','8'):
                continue
            for n in range(page, len(doc)+1):
                if any(p == n and t.startswith('Chapter ') and p != page for _, t, p in toc):
                    break
                sheet = doc[n-1]
                for line in sheet.get_text(clip=(0,50,sheet.rect.width,sheet.rect.height-49)).splitlines():
                    line = norm(line)
                    if not line or line.startswith(('Section ', 'Chapter ', 'Part ')):
                        continue
                    match = re.match(r'^(\d+-\d+-\d+)\.\s+\S', line)
                    if match:
                        ref = match[1]
                        sections[ref] = []
                    if ref:
                        sections[ref].append((n, line))
    for ref, topic, stop in [('6-4-2','mia','Facilities must submit'), ('6-6-1','edst',''),
                             ('6-6-7','outage','b. Planned'), ('6-6-12','briefing',''),
                             ('8-2-1','directive','d. MEARTS'), ('8-2-4','parameters',''), ('8-2-7','interimDirective','')]:
        add(key, ref, topic, sections[ref], stop=stop)

# Keep only the general advisory and mixed-flight provisions. Exclude Class D
# parallel runway instructions and the subsequent terminal service sections.
for key, section, topic, start, stop in [
        ('802','2-1-21','advisories','2-1-21. TRAFFIC ADVISORIES','Provide this service'),
        ('803','7-6-2','mixed','7-6-2. SEPARATION','7-6-3. HELICOPTER')]:
    with pdf(key) as doc:
        pages = [(i, norm(doc[i-1].get_text())) for i in (1,2)]
        pages[0] = (1, pages[0][1].split('Distribution:')[0].strip())
        pages[1] = (2, pages[1][1].split('7110.' + key, 1)[1].strip())
        add(key, section, topic, pages, start, stop)

assert len(rows) == len({p['id'] for p in rows})
out = json.dumps(rows, ensure_ascii=False, separators=(',', ':')).encode()
(root / 'artcc.json.gz').write_bytes(gzip.compress(out, mtime=0))
print(len(rows), 'ARTCC passages')
