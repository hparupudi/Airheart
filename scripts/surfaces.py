import time,json, urllib.parse, subprocess,sys
from pathlib import Path
for layer in ['Taxiway','Runway','Apron']:
 rows=[]
 while True:
  url='https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/ArcGIS/rest/services/AM_'+layer+'/FeatureServer/0/query?'+urllib.parse.urlencode(dict(where='1=1',geometry='-88.4,31.25,-79.7,37.4',geometryType='esriGeometryEnvelope',inSR=4326,outSR=4326,spatialRel='esriSpatialRelIntersects',outFields='*',geometryPrecision=6,resultOffset=len(rows),orderByFields='OBJECTID',resultRecordCount=150,f='json'))
  for attempt in range(6):
   d=json.loads(subprocess.check_output(['curl','-fsSL','--retry','2',url]))
   if d.get('error',{}).get('code')!=429:break
   print(d['error'],flush=True);time.sleep(62)
  if 'error' in d:raise ValueError(d['error'])
  rows.extend(d['features'])
  print(layer,len(rows),flush=True)
  if not d.get('exceededTransferLimit') or not d['features']:break
 (Path(sys.argv[1])/(layer+'.json')).write_text(json.dumps(rows))
