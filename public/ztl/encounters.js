import {rules} from './separation-rules.js'
import {evaluate,geometry} from './benchmark.js'
import {aircraft,assess,classes,evidenceAt,pairKey,margin} from './separation.js'
import {parameters,observation} from './telemetry.js'
import {geography,memberships} from './geography.js'
import {stateAt} from './transfers.js'
import {sample} from './sample.js'

function describe(f,key,t,q,airports,verified){
 const p=q.p,model=key==='sim'&&f.sim!==f.real
 const areas=p?memberships(p):[],control=model?stateAt(f,t,airports):null
 const site=control?.control||(p&&geography(model?f:{...f,sim:f[key]},p,airports))
 const event=model&&f.terminal?.events.find(e=>e.dep?t>=e.edge&&t<=e.at+480:t>=e.at-480&&t<=e.at)
 const strip=event&&airports[event.id]?.run?.find(r=>r.slice(0,2).includes(event.runway))
 const info=aircraft({type:f.type,wake:model?f.terminal?.wake:null,phase:event?(event.dep?'Departure':'Arrival'):null,
  runway:event?event.id+' '+event.runway:null,departure:event?.dep?f.terminal.sid:null,
  clearance:event?{source:'schedule',at:event.at,runway:event.runway}:null,coordination:control?.radio,facility:site?.join(' '),airspace:areas[0]?.kind,
  ...verified,id:f.id,call:f.call,quality:q,baro:p?.[3],lat:p?.[1],lon:p?.[2],speed:p?.[4],track:p?.[5],rate:q.rate})
 return {...info,areas,strip:strip||null,star:event&&!event.dep?f.terminal.star:null,model}
}
function readings(pair,key,t,o){
 return pair.map(f=>{
  const model=key==='sim'&&f.sim!==f.real
  return observation(f[key],t,o,model?[]:f.markers,model?'model':'archive',f.accuracy)
 })
}
const combine=qs=>({nm:qs.reduce((n,q)=>n+q.nm,0),ft:qs.reduce((n,q)=>n+q.ft,0)})
// Solve again inside each interval when operational evidence changes the limit.
// A time rule failing applies throughout its evidence window.
function shortfall(pair,key,l,r,a){
 if(a.missing.length||!a.quality)return
 if(a.elapsed<a.seconds||a.wake?.elapsed<a.wake?.seconds)return {start:l,end:r}
 const rel=t=>{
  const [p,q]=pair.map(f=>sample(f[key],t)),scale=3440.065*Math.PI/180
  return [(p[2]-q[2])*scale*Math.cos((p[1]+q[1])*Math.PI/360),(p[1]-q[1])*scale,p[3]-q[3]]
 }
 const d=rel(l),v=rel(r).map((n,i)=>(n-d[i])/(r-l))
 const spans=[[a.h,a.v],[a.wake?.h,null]].filter(([h])=>h>a.error.nm).map(([h,z])=>{
  if(z!=null&&z<=a.error.ft)return
  return geometry(...d,...v,0,r-l,h-a.error.nm,z==null?1e7:z-a.error.ft)
 }).filter(Boolean)
 return spans.map(s=>({start:l+s.start,end:l+s.end,t:l+s.t}))
}
const priority=[4,1,3,2,0]
function summarize(parts){
 const worst=priority.map(i=>parts.find(p=>p.classification===classes[i])).find(Boolean)
 return {...worst,missing:[...new Set(parts.flatMap(p=>p.missing))],
  sources:[...new Set(parts.flatMap(p=>p.sources))],rules:[...new Set(parts.flatMap(p=>p.rules))]}
}
export function encounter(e,key,world,{settings,stage='full',records=world.separationEvidence||[]}={}){
 const {flights,airports}=world,pair=e.ids.map(i=>flights[i]),o=parameters(settings)
 const side=key==='sim'?'sim':'real',facts=records.filter(r=>r.side===side&&Array.isArray(r.ids)&&pairKey(r.ids)===pairKey(e.ids))
 const changes=facts.flatMap(r=>[r.start,r.end])
 const timeline=[],states=[],problems=new Set(),breaches=[]
 let supported=0,maxGap=0,marginal=false,inside=false,closest,closestError
 for(const part of e.parts||[e]){
  const cuts=[part.start,...changes.filter(t=>t>part.start&&t<part.end),part.end].sort((a,b)=>a-b)
  for(let i=1;i<cuts.length;i++){
   const l=cuts[i-1],r=cuts[i],t=(l+r)/2
   if(r<=l)continue
   const rec=evidenceAt(facts,e.ids,t,side),c=rec.context||{}
   const qs=readings(pair,key,t,o),valid=qs.every(q=>q.valid)
   for(const q of qs){
    maxGap=Math.max(maxGap,q.gap||0)
    if(!q.valid)problems.add(q.reason)
   }
   const planes=pair.map((f,j)=>describe(f,key,t,qs[j],airports,rec.aircraft?.[f.id]))
   const error=valid?combine(qs):{nm:null,ft:null}
   if(valid)supported+=r-l
   const at=Math.max(l,Math.min(r,part.t)),points=valid?pair.map(f=>sample(f[key],at)):null
   const nm=points?Math.hypot(points[0][1]-points[1][1],(points[0][2]-points[1][2])*Math.cos((points[0][1]+points[1][1])*Math.PI/360))*3440.065*Math.PI/180:null
   const ft=points?Math.abs(points[0][3]-points[1][3]):null
   if(valid){
    const m=margin(nm,ft,part.h,part.v,error)
    marginal||=m==='marginal';inside||=m==='inside'
   }
   let a=assess(...planes,nm,ft,c,error,stage)
   const spans=shortfall(pair,key,l,r,a)
   if(spans){
    for(const s of Array.isArray(spans)?spans:[spans]){
     if(s.t!=null){
      const [p,q]=pair.map(f=>sample(f[key],s.t))
      const distance=Math.hypot(p[1]-q[1],(p[2]-q[2])*Math.cos((p[1]+q[1])*Math.PI/360))*3440.065*Math.PI/180
      const check=assess(...planes,distance,Math.abs(p[3]-q[3]),c,error,stage)
      if(check.classification!==classes[0])a=summarize([a,check])
     }
     breaches.push(s)
    }
   }
   const label=planes.map(p=>[p.facility,p.airspace,p.phase].filter(Boolean).join(' ')||'Unknown').join(' / ')
   const prev=timeline.at(-1)
   if(prev&&prev.context===a.context&&prev.label===label&&prev.rank===part.rank&&prev.classification===a.classification&&prev.source===rec.source)prev.end=r
   else timeline.push({start:l,end:r,context:a.context,label,rank:part.rank,classification:a.classification,source:rec.source})
   states.push(a)
   if(!closest||l<=e.t&&e.t<=r){
    closest=planes;closestError=error
    if(valid){
     const readingsAtCPA=readings(pair,key,e.t,o)
     if(readingsAtCPA.every(q=>q.valid)){
      closest=pair.map((f,j)=>describe(f,key,e.t,readingsAtCPA[j],airports,rec.aircraft?.[f.id]))
      closestError=combine(readingsAtCPA)
     }
    }
   }
  }
 }
 const intervals=[]
 for(const s of breaches.sort((a,b)=>a.start-b.start)){
  const prev=intervals.at(-1)
  if(prev&&prev.end>=s.start-1e-8)prev.end=Math.max(prev.end,s.end)
  else intervals.push({...s})
 }
 const assessment=summarize(states)
 if(problems.size)assessment.quality=false
 const result={...e,screenSources:[rules.eram.source,rules.vertical.source],pair:pairKey(e.ids),callsigns:pair.map(f=>f.call),aircraft:closest,timeline,assessment,
  intervals,belowSeconds:intervals.reduce((n,s)=>n+s.end-s.start,0),supported,maxGap,issues:[...problems],
  uncertainty:closestError,common:problems.size?'unsupported':inside?'inside':marginal?'marginal':'outside'}
 delete result.parts
 return result
}
export function report(events,seconds){
 const tally=fn=>Object.fromEntries(Object.entries(Object.groupBy(events,fn)).map(([k,rows])=>[k,rows.length]))
 const sum=k=>events.reduce((n,e)=>n+e[k],0)
 const counts={...Object.fromEntries(classes.map(c=>[c,0])),...tally(e=>e.assessment.classification)}
 const durations=events.map(e=>e.duration).sort((a,b)=>a-b),mid=Math.floor(events.length/2)
 const best=events.filter(e=>!e.issues.length).reduce((a,b)=>!a||b.slant<a.slant?b:a,null)
 return {events,seconds,counts,rate:seconds?events.length*3600000/seconds:null,common:tally(e=>e.common),
  limits:tally(e=>e.h+' NM / '+e.v+' ft'),contexts:tally(e=>e.assessment.context),duration:sum('duration'),
  supported:sum('supported'),below:sum('belowSeconds'),shortfalls:events.reduce((n,e)=>n+e.intervals.length,0),
  median:events.length?(durations[mid]+durations[Math.floor((events.length-1)/2)])/2:null,
  closest:best&&[best.horizontal,best.verticalFt,best.t],levels:[0,1,2].map(i=>events.filter(e=>e.rank===i).length)}
}
export async function analyze(world,key,options={}){
 const {flights,airports}=world
 const entries=flights.map(f=>({...f,start:0,end:86400}))
 const raw=await evaluate(entries,key,airports,{floor:-Infinity,scenario:'common',...options,continuous:true})
 if(!raw)return
 const events=[]
 for(const [i,e] of raw.events.entries()){
  if(options.stop?.())return
  if(i%500===0)await options.progress?.(1,i/raw.events.length)
  events.push(encounter(e,key,world,options))
 }
 const result=report(events,raw.seconds)
 const records=options.records||world.separationEvidence||[]
 result.additional=await additionalSearch(world,key,records,result.events,options)
 return result
}

// A supported rule may require more than the common screen. Inspect explicit
// evidence windows separately, without expanding the comparison on one side.
// Search only the specified pair. Keep the interval union for exact duration.
async function additionalSearch(world,key,records,common,options){
 const additional=[],seen=new Set()
 for(const rec of records){
  if(rec.side!==key||!rec.verified||!rec.source||rec.ids?.length!==2||
     !Number.isFinite(rec.start)||!Number.isFinite(rec.end)||rec.end<=rec.start)continue
  const id=pairKey(rec.ids),window=id+'/'+rec.start+'/'+rec.end
  if(seen.has(window))continue
  seen.add(window)
  const pair=rec.ids.map(i=>world.flights[i])
  if(!pair.every(Boolean))continue
  const scoped=pair.map(f=>({...f,start:Math.max(0,rec.start),end:Math.min(86400,rec.end)}))
  const scan=await evaluate(scoped,key,world.airports,{scenario:'extended',floor:-Infinity})
  const known=common.filter(e=>e.pair===id)
  for(const event of scan.events){
   const result=encounter(event,key,world,options)
   if(!result.intervals.some(s=>!known.some(e=>e.start<=s.start&&s.end<=e.end)))continue
   additional.push({...result,additional:true})
  }
 }
 return additional
}
