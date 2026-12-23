// Conservative DOMESTIC planning screen. No clearance credit from inference.
// Analyze every overlapping airborne leg, including changes between samples.
import {piece,compare} from './benchmark.js'
import {assess,evidenceAt} from './separation.js'
import {sample,pos} from './sample.js'
import {distance} from '../engine.js'

export function guardPair(f,path,g,other,start,end,records=[]){
 const ids=[f.id,g.id]
 const facts=records.filter(r=>r.side==='sim'&&ids.every(id=>r.ids?.includes(id))&&r.start<end&&r.end>start)
 // A trajectory edit invalidates any previous geometry-dependent authorization.
 // Active special procedures and wake constraints need a fresh review.
 for(const r of facts){
  const t=Math.max(r.start,start),ev=evidenceAt(facts,ids,t,'sim')
  const points=[sample(path,t),sample(other,t)]
  if(points.some(p=>!p||p[3]==null))return 'Operational context requires review'
  const planes=points.map((p,j)=>({...ev.aircraft?.[ids[j]],id:ids[j],baro:p[3]}))
  const c=ev.context
  const decision=c&&assess(...planes,distance(...points.map(pos)),Math.abs(planes[0].baro-planes[1].baro),c)
  if(!c||c.militaryPair||c.oceanicSupersonic||c.procedure||c.wake?.kind!=='none'||c.formationUnit||planes.some(x=>x.formation)||
     !decision.quality||decision.missing.length)return 'Operational context requires review'
 }
 let i=1,j=1
 while(i<path.length&&j<other.length){
  const a=path[i-1],b=path[i],c=other[j-1],d=other[j]
  const l=Math.max(start,a[0],c[0]),r=Math.min(end,b[0],d[0])
  if(![a,b,c,d].every(p=>Number.isFinite(p[0]))||a[0]>=b[0]||c[0]>=d[0])return 'Invalid trajectory time'
  if(l>=end)break
  if(l<r&&[a,b,c,d].every(p=>p[3]!=null)){
   if([a,b,c,d].some(p=>!p.slice(0,4).every(Number.isFinite)))return 'Missing telemetry'
   let hit=false
   const approved=f.rvsm==='approved'&&g.rvsm==='approved'
   const wakeClear=[f,g].every(x=>x.wake?.applicable===false)
   const profile=wakeClear?(approved?'common':'strict'):(approved?'guardRVSM':'guard')
   compare(piece(f,a,b,l,r),piece(g,c,d,l,r),l,r,{},profile,()=>{hit=true})
   if(hit)return 'Airborne proximity'
  }
  if(b[0]<=d[0])i++
  if(d[0]<=b[0])j++
 }
}
export function guardPlan(world,f,path,start,end,ids=[],proposed=new Map()){
 for(const g of world.flights){
  const other=proposed.get(g.id)||g.sim
  if(f===g||g.hex&&g.hex===f.hex||other[0][0]>=end||other.at(-1)[0]<=start)continue
  const reason=guardPair(f,path,g,other,start,end,world.separationEvidence)
  if(reason)return reason!=='Airborne proximity'||!ids.length?reason:ids.includes(g.id)?'Pair still conflicts':'Secondary conflict'
 }
}
