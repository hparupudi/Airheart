// Offline Atlanta replay. Typed facts are separate from model text and priors.
import {sample} from './sample.js'
import {inside} from '../engine.js'
import {segmentKey} from './coverage.js'
import {sectorAt} from './sector-map.js'
import {charts} from './sector-volumes.js'
import {radar,vertical,wake} from './separation-rules.js'
import {wakeTypes} from './ztl-wake.js'

const dated=r=>r.verified===true&&typeof r.source==='string'&&r.source.trim()&&
 Number.isFinite(r.start)&&Number.isFinite(r.end)&&0<=r.start&&r.start<r.end&&r.end<=86400
const active=(rows,t)=>rows?.filter(r=>r.start<=t&&t<r.end)||[]
const one=rows=>rows.length===1?rows[0]:undefined
const pair=(a,b)=>a<b?a+'/'+b:b+'/'+a
const at=(leg,t)=>[t,leg.y+(t-leg.t)*leg.dy,leg.x+(t-leg.t)*leg.dx,leg.z+(t-leg.t)*leg.dz]
const validRing=r=>Array.isArray(r)&&r.length>=3&&r.every(p=>p.length===2&&p.every(Number.isFinite))
const has=(ring,p)=>inside(p[2],p[1],ring)
const validRules=new Set(['IFR','VFR'])
const rvsmStates=new Set(['approved','negative','degraded'])
const weight=([cwt,w])=>cwt==='E'?'B757':({H:'heavy',L:'large',S:'small','S+':'small',J:'super'})[w]

// Cut each straight leg at every directive/sector edge. A midpoint alone
// could otherwise grant reduced spacing to the portion outside the area.
function cuts(leg,from,to,ring,out){
 const [,y,x]=at(leg,from)
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [u,v]=ring[j],dy=ring[i][0]-u,dx=ring[i][1]-v
  const det=leg.dy*dx-leg.dx*dy
  if(!det)continue
  const dt=((u-y)*dx-(v-x)*dy)/det
  const frac=((u-y)*leg.dx-(v-x)*leg.dy)/det
  if(dt>0&&dt<to-from&&frac>=0&&frac<=1)out.push(dt)
 }
}

export const defaultMode='standardized'
export const centerModes={standardized:'Standardized',context:'Context-aware'}
export function centerPolicy(world,evidence={date:'2026-11-13'},mode=defaultMode){
 if(!Object.hasOwn(centerModes,mode))throw Error('Unknown separation mode')
 const standard=mode==='standardized'
 if(evidence.date!=='2026-11-13')throw Error('Wrong evidence date')
 const planes=new Map(),pairs=new Map(),areas=[]
 const add=(map,key,r)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(r)}
 const keys=world.flights.map(f=>segmentKey(f))
 for(const r of evidence.aircraft||[]){
  if(!dated(r)||!Number.isInteger(r.id)||!keys[r.id]||keys[r.id]!==r.key)throw Error('Unbound aircraft evidence')
  add(planes,r.id,r)
 }
 for(const r of evidence.pairs||[]){
  if(!dated(r)||r.ids?.length!==2||r.ids[0]===r.ids[1]||
    !r.ids.every((id,i)=>Number.isInteger(id)&&keys[id]&&keys[id]===r.keys?.[i]))throw Error('Unbound pair evidence')
  add(pairs,pair(...r.ids),r)
 }
 for(const r of evidence.directives||[]){
  const chart=charts.find(c=>'ZTL '+c.id===r.sector)
  if(!dated(r)||!chart||!validRing(r.ring)||!Number.isFinite(r.floor)||!Number.isFinite(r.top)||
    r.floor<chart.floor||r.top>chart.top||r.floor>=r.top)throw Error('Invalid sector directive')
  areas.push({...r,chart})
 }
 const types=world.flights.map(f=>Object.hasOwn(wakeTypes,f.type)?wakeTypes[f.type]:null)
 function aircraft(id,t){
  const row=one(active(planes.get(id),t)),entry=types[id]
  return {rules:validRules.has(row?.rules)?row.rules:null,rvsm:rvsmStates.has(row?.rvsm)?row.rvsm:null,
   cwt:entry?.[0]??null,weight:entry?weight(entry):null,page:entry?.[2]??null,source:row?.source??null}
 }
 function boundaries(a,b,from,to,out){
  const rows=pairs.get(pair(a.f.id,b.f.id))
  for(const list of [planes.get(a.f.id),planes.get(b.f.id),rows]){
   if(list)for(const r of list)for(const t of [r.start,r.end])if(t>from&&t<to)out.push(t-from)
  }
  if(!rows)return
  for(const r of areas)if(r.start<to&&r.end>from){
   for(const t of [r.start,r.end])if(t>from&&t<to)out.push(t-from)
   for(const l of [a,b]){
    for(const z of [r.floor,r.top]){
     const t=l.t+(z-l.z)/l.dz
     if(t>from&&t<to)out.push(t-from)
    }
    cuts(l,from,to,r.ring,out)
    cuts(l,from,to,r.chart.ring,out)
   }
  }
 }
 function resolve(a,b,t,za,zb,planning=false){
  const i=a.f.id,j=b.f.id,high=Math.max(za,zb)
  // The baseline is a simulation assumption. Never write an approval
  // into the aircraft record, and never infer a wake relationship by type.
  if(standard&&!planes.size&&!pairs.size)return {h:5,v:vertical(za,zb),context:'Standardized',sector:null}
  // Unknown status uses the wider domestic research envelope. No inference
  // of military affiliation, non-RVSM status or actual wake applicability.
  if(!planes.size&&!pairs.size)return {h:planning||high>=60000?10:5,
   v:high>60000?5000:vertical(za,zb,true),context:planning?'Planning buffer':'Center fallback',sector:null}
  const x=aircraft(i,t),y=aircraft(j,t)
  const both=x.rules==='IFR'&&y.rules==='IFR'
  const approved=both&&x.rvsm==='approved'&&y.rvsm==='approved'
  const rows=active(pairs.get(pair(i,j)),t),r=one(rows)
  // Even with conflicting records, a negative report must never be
  // discarded just because a positive report overlaps it.
  const adverse=id=>active(planes.get(id),t).some(p=>p.rvsm==='negative'||p.rvsm==='degraded')
  const v=standard?vertical(za,zb,adverse(i)||adverse(j),r??{}):high>60000?5000:vertical(za,zb,!approved)
  let h=!standard&&high>=60000?10:5,context=standard?'Standardized':'Center fallback',sector=null
  // Pair observations must explicitly apply to the simulation, including
  // edited paths. An observed historical crossing cannot authorize a trial.
  const covered=r?.scope==='simulation-envelope'&&r.coordinated===true&&r.altitudesVerified===true&&
   !r.procedure&&!r.formationUnit&&!r.militaryPair&&!r.oceanicSupersonic
  let wakeH=null
  if(covered&&r.wake?.kind==='none')wakeH=0
  if(covered&&r.wake?.kind==='enroute'){
   const {leader,knots}=r.wake
   const lead=leader===i?x:leader===j?y:null,follow=leader===i?y:x
   if(lead?.weight&&follow.weight){
    const w=wake({kind:'enroute',lead:lead.weight,follow:follow.weight,level:leader===i?za:zb,knots})
    if(w)wakeH=w.h
   }
  }
  if(covered&&both&&high<=23000&&wakeH===0&&r.mode==='eram'&&r.sector){
   const points=[at(a,t),at(b,t)]
   const area=one(active(areas,t).filter(d=>d.sector===r.sector&&points.every(p=>
    d.floor<=p[3]&&p[3]<d.top&&has(d.ring,p)&&has(d.chart.ring,p))))
   if(area&&points.every((p,k)=>sectorAt(k?b.f:a.f,p,world)===area.sector)){
    const result=radar({mode:'eram',identified:r.identified,trk:r.trk,trackBased:r.trackBased,
     range:r.maxRangeNm,mssr:r.mssr===true,reliable:r.reliable,symbols3:r.symbols3,
     directive:true,displayable:area.displayable,inArea:true},high)
    if(result?.id==='reduced'){h=result.h;context='Verified ERAM area';sector=area.sector}
   }
  }
  if(wakeH>h){h=wakeH;context='En route wake'}
  if(rows.length>1||r?.wake?.kind==='enroute'&&wakeH==null){h=10;context='Unresolved pair evidence'}
  if(!standard&&planning&&(!covered||wakeH!==0)){h=10;context='Planning buffer'}
  return {h,v,context,sector}
 }
 function describe(e){
  const members=e.ids.map(id=>{
   const {rules,rvsm,cwt}=aircraft(id,e.t)
   const f=world.flights[id],p=sample(f.sim,e.t)
   const site=p&&sectorAt(f,p,world)
   return {rules,rvsm,cwt,modeledSector:/^ZTL [0-9]+$/.test(site)?site:null}
  })
  return {...(standard?{mode}:{}),members,profile:e.context,sector:e.sector,unknown:standard?'Simulated 5 NM and 1000 ft through FL410, 2000 ft above. Unknown RVSM is assumed only for scoring and planning.':'No reduced spacing credit for missing evidence'}
 }
 const coverage={segments:types.length,typed:types.filter(Boolean).length,aircraftRecords:(evidence.aircraft||[]).length,
  pairRecords:(evidence.pairs||[]).length,directives:areas.length}
 const detection={mode,resolve,boundaries,planning:false}
 detection.guard={resolve,boundaries,planning:true}
 return Object.assign(detection,{aircraft,describe,coverage})
}
