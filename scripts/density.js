// Restore intermediate reports to the historical replay and benchmark. Keep solver inputs, saved
// decisions, replay IDs and common start/end samples unchanged.
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync,gzipSync} from 'node:zlib'
import {join} from 'node:path'
const root=new URL('../public/ztl/',import.meta.url)
const read=name=>JSON.parse(gunzipSync(readFileSync(new URL(name+'.json',root))))
const {flights}=read('region')
const gaps=[[],[],[],[]]
let points=0,restored=0,missing=0,duplicates=0
const markers={}
let prev,raw
for(let j=0;j*500<flights.length;j++){
 const pairs=read('paths'+j),extra=[]
 for(let i=0;i<pairs.length;i++){
  const f=flights[500*j+i],real=pairs[i][0]
  if(f.hex!==prev){
   prev=f.hex
   raw=JSON.parse(gunzipSync(readFileSync(join(process.argv[2],prev+'.gz')))).trace
    .filter(p=>['adsb_icao','adsr_icao'].includes(p[9])&&p[1]&&p[2]&&p[0]>=0&&p[0]<86400)
  }
  const added=[],dense=[]
  const seen=new Map(real.map(p=>[p[0],p]))
  const reports=raw.filter(r=>r[0]>=real[0][0]&&r[0]<=real.at(-1)[0])
  const marker=(r,why)=>(markers[f.id]??=[]).push([r[0],r[1],r[2],why])
  for(const r of reports){
   const old=seen.get(r[0])
   if(old){
    if(old[1]!==r[1]||old[2]!==r[2]){marker(r,'same time');duplicates++}
    continue
   }
   if(r[3]==null){marker(r,'no altitude');missing++;continue}
   const q=[r[0],r[1],r[2],r[3]==='ground'?null:r[3],Math.round(r[4]||0),Math.round(r[5]??0)]
   seen.set(r[0],q);added.push(q)
  }
  const included=new Set(reports.map(r=>r[0]))
  if(real.some(p=>!included.has(p[0])))throw Error('Unmatched timestamp for '+f.id)
  dense.push(...seen.values());dense.sort((a,b)=>a[0]-b[0])
  added.sort((a,b)=>a[0]-b[0])
  for(const [k,rows] of [real,dense].entries())for(let l=1;l<rows.length;l++){
   const a=rows[l-1],b=rows[l]
   if((a[3]==null)===(b[3]==null))gaps[2*k+Number(a[3]==null)].push(b[0]-a[0])
  }
  extra.push(added)
  points+=dense.length;restored+=added.length
 }
 writeFileSync(new URL('reports'+j+'.json',root),gzipSync(JSON.stringify(extra)))
}
const intervals=gaps.map(items=>{
 items.sort((a,b)=>a-b)
 const pct=n=>+items[Math.ceil(n*items.length)-1].toFixed(3)
 return {n:items.length,mean:+(items.reduce((a,b)=>a+b,0)/items.length).toFixed(3),median:pct(.5),p95:pct(.95),max:pct(1)}
})
const manifest={points,restored,intervals,duplicates,missing,markers}
console.log({...manifest,markers:Object.keys(markers).length})
writeFileSync(new URL('cadence.json',root),JSON.stringify(manifest))
