// Build the small evidence file for the ZTL viewer. Only the original archive
// has the reports immediately before and after a clipped segment.
import fs from 'node:fs'
import path from 'node:path'
import {gunzipSync} from 'node:zlib'
import {inside} from '../public/engine.js'
import {segmentKey, crosses} from '../public/ztl/coverage.js'

const folder=process.argv[2]
if(!folder)throw Error('Usage: node scripts/coverage.js /path/to/traces')
const read=file=>JSON.parse(gunzipSync(fs.readFileSync(file)))
const {flights,ring}=read(new URL('../public/ztl/region.json',import.meta.url))
const military=new Set(),boundary={}
let previous,rows
for(const f of flights){
 if(previous!==f.hex){
  const trace=read(path.join(folder,f.hex+'.gz'))
  if(trace.icao!==f.hex)throw Error('Archive address mismatch')
  if(trace.dbFlags&1)military.add(f.hex)
  rows=trace.trace.filter(p=>['adsb_icao','adsr_icao'].includes(p[9])&&p[1]&&p[2]&&p[3]!=null&&p[0]>=0&&p[0]<86400)
  previous=f.hex
 }
 const start=rows.findIndex(r=>Math.abs(r[0]-f.times[0])<.0051)
 const end=rows.findIndex(r=>Math.abs(r[0]-f.times[1])<.0051)
 if(start<0||end<=start)throw Error('Trace mismatch for segment '+f.id)
 const outside=p=>!inside(p[2],p[1],ring)
 const enter=crosses(rows[start],rows[start-1],outside)
 const exit=crosses(rows[end],rows[end+1],outside)
 if(enter||exit)boundary[segmentKey(f)]=enter&&exit?'both':enter?'enter':'exit'
}
fs.writeFileSync(new URL('../public/ztl/coverage.json',import.meta.url),
 JSON.stringify({military:[...military],boundary})+'\n')
