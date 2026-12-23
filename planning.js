import {legacyOnly} from './public/ztl/scope.js'
// Read-only briefing derived from this worker's current replay, including any
// previously committed changes. All simulation times are relative to onset.
import {distance,inside} from './public/engine.js'
import {sample,pos} from './public/ztl/sample.js'
import {owner,slot} from './public/ztl/traffic.js'
import {runway} from './public/ztl/verify.js'
import {onRunway,threshold} from './geometry.js'

const round=(n,d=3)=>Number(n.toFixed(d))
const movement=r=>r.caseId==null&&r[2]==='Tower'&&/^Cleared (for takeoff|to land)/.test(r[4])
const ref=(e,id)=>e.ids.includes(id)?e.ids.indexOf(id):'T'+id
function appendRange(list,t){
 const prev=list.at(-1)
 if(prev&&prev[1]===t-1)prev[1]=t
 else list.push([t,t])
}
function state(p){
 return p?[round(p[1],5),round(p[2],5),p[3]==null?null:Math.round(p[3]),round(p[4],1),Math.round(p[5])]:null
}
// Integer delays, inclusive endpoints. The verifier allows exactly 65 s.
export function gaps(times,base,from,to){
 let start=from
 const windows=[]
 for(const t of times){
  const a=Math.floor(t-base-65)+1,b=Math.ceil(t-base+65)-1
  if(b<start)continue
  if(a>to)break
  if(start<a)windows.push([start,a-1])
  start=Math.max(start,b+1)
 }
 if(start<=to)windows.push([start,to])
 return windows
}
export function schedule(e,w){
 legacyOnly(w)
 const slots=w.log.filter(movement).sort((a,b)=>slot(a)-slot(b))
 const assigned=slots.filter(r=>e.ids.includes(r[1]))
 const airports=new Set(assigned.map(r=>r[3]))
 if(w.airports[e.site])airports.add(e.site)
 const byStrip={},linked=[],unknown=[]
 for(const row of slots){
  const airport=row[3]
  if(!airports.has(airport))continue
  const strip=runway(row[4]),time=slot(row)
  const name=row[4].match(/runway (\d{1,2}[LRC]?)/i)?.[1]
  const item=[time-e.t,ref(e,row[1]),airport,name||null,row[4].startsWith('Cleared to land')?'arrival':'departure']
  if(!strip){unknown.push(item);continue}
  // Retain every slot at each involved airport, including arrivals and reciprocal designators.
  const key=airport+'/'+strip
  ;(byStrip[key]??=[]).push(time-e.t)
  if(Math.abs(time-e.t)<=900||assigned.some(a=>a[3]===airport&&Math.abs(slot(a)-time)<=900))linked.push(item)
 }
 const pairSlots=assigned.map(row=>{
  const time=slot(row),key=row[3]+'/'+runway(row[4])
  const other=slots.filter(q=>q[1]!==row[1]&&q[3]===row[3]&&runway(q[4])===runway(row[4]))
  const options=others=>runway(row[4])?gaps(others.map(slot),time,-Math.min(900,Math.floor(time)),Math.min(900,Math.ceil(86400-time)-1)):[]
  return {aircraft:ref(e,row[1]),strip:key,clearanceSec:row[0]-e.t,slotSec:time-e.t,operation:row[4],
   soloSlotShiftSec:options(other),jointSlotShiftBeforePairCheckSec:options(other.filter(q=>!e.ids.includes(q[1])))}
 })
 return {byStrip,linked,unknown,pairSlots}
}

// The graph uses identical shared survey vertices, as in the route builder.
// Keep names per junction. Coordinates are only used to find nearby vertices.
const maps=new WeakMap()
function taxiGraph(field){
 if(!field)return
 if(maps.has(field))return maps.get(field)
 const vertices=new Map(),cells=new Map(),neighbors={}
 const grid=(lat,lon)=>[Math.floor(lat*2000),Math.floor(lon*2000)]
 for(const [name,line] of field.lines||[]){
  if(!name)continue
  for(const [lat,lon] of line){
   const key=lat+','+lon
   if(!vertices.has(key)){
    const v={lat,lon,names:new Set()}
    vertices.set(key,v)
    const cell=grid(lat,lon).join(',')
    if(!cells.has(cell))cells.set(cell,[])
    cells.get(cell).push(v)
   }
   vertices.get(key).names.add(name)
  }
 }
 const edges=new Map()
 for(const v of vertices.values())for(const a of v.names){
  if(!edges.has(a))edges.set(a,new Set())
  for(const b of v.names)if(a!==b)edges.get(a).add(b)
 }
 for(const [name,names] of edges)neighbors[name]=[...names].sort()
 const strips=(field.run||[]).map(r=>[r[0],threshold(field,r[0])])
 const map={neighbors,strips,at(p){
  const q=pos(p),[a,b]=grid(q.lat,q.lon),names=new Set()
  for(let i=a-1;i<=a+1;i++)for(let j=b-1;j<=b+1;j++)
   for(const v of cells.get(i+','+j)||[])if(distance(q,v)<.015)for(const s of v.names)names.add(s)
  return [...names]
 }}
 maps.set(field,map)
 return map
}
function routeLimits(e,w,f,graph){
 const first=Math.ceil(f.sim[0][0]),last=Math.floor(f.sim.at(-1)[0])
 const inRole=[],taxi=[],stops=[],profile=[],occupied={},access={},rates=[],windows=f.windows||[]
 const later=w.flights.filter(g=>g.id!==f.id&&g.hex===f.hex&&g.sim[0][0]>=f.sim.at(-1)[0])
 const maxDelay=Math.ceil(Math.min(86400,...later.map(g=>g.sim[0][0]))-f.sim.at(-1)[0])-1
 for(let j=1;j<f.sim.length;j++){
  const a=f.sim[j-1],b=f.sim[j],dt=b[0]-a[0]
  if(a[3]!=null&&b[3]!=null&&Math.abs(b[3]-a[3])>48*dt+.01){
   const v=round((b[3]-a[3])/dt,4),prev=rates.at(-1)
   if(prev&&prev[1]===a[0]-e.t&&Math.sign(prev[2])===Math.sign(v)){
    prev[1]=b[0]-e.t
    if(Math.abs(v)>Math.abs(prev[2]))prev[2]=v
   }else rates.push([a[0]-e.t,b[0]-e.t,v])
  }
 }
 const surface=e.kind==='Ground'||e.kind==='Tower'
 const clearances=w.log.filter(r=>r[1]===f.id&&r[3]===e.site&&r.caseId==null)
 const runwayEvent=clearances.find(movement)
 const release=clearances.find(r=>r[2]===e.kind&&(e.kind==='Tower'?r[4].startsWith('Cleared for takeoff'):e.kind==='Ground'&&r[4].startsWith('Taxi to')))
 const releaseAt=release?Math.max(f.sim[0][0],release[0]):null
 const initial=release?sample(f.sim,releaseAt):null
 const releaseInfo=initial?{at:round(releaseAt-e.t),speedKt:round(initial[4],2),onGround:initial[3]==null,
   speedEligible:initial[3]==null&&initial[4]<=8,overlap:windows.some(([,b])=>b>releaseAt)}:null
 const points=[]
 for(let t=first;t<=last;t++){
  const p=sample(f.sim,t),u=t-e.t
  const who=owner(f,t,w.airports)
  const role=e.kind==='Tower'?runwayEvent&&t<=slot(runwayEvent)&&distance(pos(p),pos([0,...w.airports[e.site].p]))<=15:
   who?.[0]===e.kind&&who[1]===e.site
  const free=!windows.some(([a,b])=>a<t&&b>t)
  if(role&&free)appendRange(inRole,u)
  if(free&&p[3]!=null&&p[3]>=5000&&p[3]<=45000&&p[4]>=50&&p[4]<=650&&inside(p[2],p[1],w.ring))appendRange(profile,u)
  if(surface&&p[3]==null){
   if(p[4]<=28&&free)appendRange(taxi,u)
   const strips=graph?.strips.filter(([,r])=>r&&onRunway(pos(p),r,.002))||[]
   for(const [name] of strips)appendRange(occupied[name]??=[],u)
   if(role&&u<=0&&p[4]<=8&&!strips.length&&!windows.some(([,b])=>b>t)&&maxDelay>0&&
      (e.kind!=='Tower'||runwayEvent[4].startsWith('Cleared for takeoff')))appendRange(stops,u)
   if(free&&p[4]<=28)for(const name of graph?.at(p)||[])appendRange(access[name]??=[],u)
  }
  const step=p[3]==null?5:15
  if(t===first||t===last||u%step===0&&u>=-360&&u<=e.end-e.t+360)
   points.push([u,...state(p)])
 }
 const baseline=sample(f.sim,e.t)
 const taxiSpan=taxi.find(([a,b])=>a<0&&b>e.end-e.t)
 return {roleStartRanges:inRole,profileRanges:profile,taxiRanges:taxi,stopsBeforeConflict:stops,release:releaseInfo,
  occupiedRunways:occupied,taxiwayAccess:access,baselineVerticalRateViolations:rates,
  maxDelayBeforeNextSegmentOrMidnightSec:maxDelay,
  noShiftBeforeSec:windows.length?Math.max(...windows.map(r=>r[1]))-e.t:null,
  maxSymmetricTaxiShiftSec:taxiSpan?Math.max(0,Math.ceil(Math.min(-taxiSpan[0],taxiSpan[1]-(e.end-e.t))/1.5)-1):0,
  phaseAtOnset:baseline?(baseline[3]==null?'ground':'air'):'outside track',track:points}
}
// A track changes identity when a verified trajectory is installed. Cache
// bounding boxes by track, never by flight, so retiming cannot stale the scan.
const cache=new WeakMap()
function blocks(track){
 if(cache.has(track))return cache.get(track)
 const result=new Map()
 for(let t=Math.ceil(track[0][0]);t<=track.at(-1)[0];){
  const n=Math.floor(t/30),last=Math.min(n*30+29,Math.floor(track.at(-1)[0]))
  const box={from:t,to:last,south:90,north:-90,west:180,east:-180}
  const add=p=>{
   box.south=Math.min(box.south,p[1]);box.north=Math.max(box.north,p[1])
   box.west=Math.min(box.west,p[2]);box.east=Math.max(box.east,p[2])
  }
  add(sample(track,t));add(sample(track,last))
  result.set(n,box);t=last+1
 }
 for(const p of track){
  const b=result.get(Math.floor(p[0]/30))
  if(!b)continue
  b.south=Math.min(b.south,p[1]);b.north=Math.max(b.north,p[1])
  b.west=Math.min(b.west,p[2]);b.east=Math.max(b.east,p[2])
 }
 cache.set(track,result)
 return result
}
function traffic(e,w,pair,graph){
 const closest=[],contacts=[],occupancy=[]
 const limits=pair.map(f=>blocks(f.sim))
 const lo=Math.min(...pair.map(f=>f.sim[0][0])),hi=Math.max(...pair.map(f=>f.sim.at(-1)[0]))
 for(const f of w.flights){
  if(f.sim[0][0]>hi||f.sim.at(-1)[0]<lo||pair.some(g=>f.hex===g.hex))continue
  let nearest=Infinity,index,due
  const id=ref(e,f.id),boxes=blocks(f.sim),overlap=[[],[]]
  for(const [i,g] of pair.entries()){
   const begin=Math.floor(Math.max(g.sim[0][0],f.sim[0][0])/30)
   const finish=Math.floor(Math.min(g.sim.at(-1)[0],f.sim.at(-1)[0])/30)
   for(let n=begin;n<=finish;n++){
    const a=limits[i].get(n),b=boxes.get(n)
    if(!a||!b)continue
    const local=a.to>=e.t-360&&a.from<=e.end+600
    const wide=local&&e.type==='air'
    const lat=wide ? .51 : .105,lon=wide ? .67 : .14
    if(a.south>b.north+lat||b.south>a.north+lat||a.east<b.west-lon||b.east<a.west-lon)continue
    for(let t=Math.max(a.from,b.from);t<=Math.min(a.to,b.to);t++){
     const p=sample(g.sim,t),q=sample(f.sim,t),air=p[3]!=null
     if(air!==(q[3]!=null)||Math.abs(p[3]-q[3])>5000||Math.abs(p[1]-q[1])>lat)continue
     const d=distance(pos(p),pos(q))
     const onScreen=t>=e.t-360&&t<=e.end+600&&d<(e.type==='air'?30:3)
     const close=d<(air?6:.05)&&Math.abs(p[3]-q[3])<2500
     if(!onScreen&&!close)continue
     if(d<nearest){nearest=d;index=i;due=t}
     if(close){
      const last=overlap[i].at(-1)
      if(last&&last[1]===t-1&&last[4]===air){
       last[1]=t;last[2]=Math.min(last[2],d);last[3]=Math.min(last[3],Math.abs(p[3]-q[3]))
      }else overlap[i].push([t,t,d,Math.abs(p[3]-q[3]),air])
     }
    }
   }
   for(const [s,t,d,z,air] of overlap[i])contacts.push([i,id,s-e.t,t-e.t,round(d,5),air?Math.round(z):null])
  }
  if(!Number.isFinite(nearest))continue
  closest.push([round(nearest,5),index,due-e.t,f.type,...[-60,0,60].map(dt=>state(sample(f.sim,due+dt))),id])
  if(graph){
   const used={}
   for(let t=Math.max(e.t-360,Math.ceil(f.sim[0][0]));t<=Math.min(e.end+600,f.sim.at(-1)[0]);t++){
    const p=sample(f.sim,t)
    if(p[3]!=null)continue
    for(const name of graph.at(p))appendRange(used[name]??=[],t-e.t)
   }
   if(Object.keys(used).length)occupancy.push([id,used])
  }
 }
 closest.sort((a,b)=>a[0]-b[0])
 return {closest,contacts,occupancy}
}
function feedback(e,w){
 const history=[]
 for(const row of w.log){
  const a=row.audit
  if(!a?.actions||!a.participants)continue
  for(const act of a.actions){
   const i=e.ids.indexOf(a.participants[act.aircraft])
   if(i<0)continue
   const {intent,aircraft,...args}=act
   history.push([i,a.at-e.t,Object.fromEntries(Object.entries(args).filter(([,v])=>Array.isArray(v)?v.length:v)),a.why])
  }
 }
 return history
}
export function planning(e,w){
 legacyOnly(w)
 const pair=e.ids.map(id=>w.flights[id])
 const graph=taxiGraph(w.airports[e.site])
 const runways=schedule(e,w)
 const limits=pair.map(f=>routeLimits(e,w,f,graph))
 const {closest,contacts,occupancy}=traffic(e,w,pair,graph)
 const actions=w.log.filter(r=>r.caseId==null&&r[3]===e.site&&Math.abs(r[0]-e.t)<=120&&
  ['Tower','Ground'].includes(r[2])).map(r=>[r[0]-e.t,r[2],r[4].split(' for traffic')[0],ref(e,r[1])])
 return {closest,actions,brief:{runways,limits,contacts,taxiwayNeighbors:graph?.neighbors,
  inferredTaxiwayUse:occupancy,priorOutcomes:feedback(e,w),regionLatLon:w.ring}}
}
