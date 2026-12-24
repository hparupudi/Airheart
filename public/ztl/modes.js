// Historical, inferred and Monte Carlo overlays on the unchanged geometric scan.
// Assignments persist for a flight. Monte Carlo reports a distribution, not a best run.
import {persist,samplePersistent} from './flight-rules.js'
import {evaluate} from './evaluate.js'
import {sample} from './sample.js'
import {flightWeather} from './weather.js'

const cache=new WeakMap()
export function assignment(flight,key,mode,seed=13){
 const path=flight[key]||flight.real
 const extra={weather:flightWeather(flight,path?.[0]?.[0])}
 if(mode==='montecarlo')return samplePersistent(flight,path,extra,seed)
 return persist(flight,path,extra)
}
export function assignments(world,key,mode,seed=13){
 let bag=cache.get(world)
 if(!bag){bag={};cache.set(world,bag)}
 const id=key+'/'+mode+'/'+seed
 if(!bag[id])bag[id]=world.flights.map(f=>assignment(f,key,mode,seed))
 return bag[id]
}
function plane(flight,key,t,rule){
 const p=sample(flight[key],t)
 return {id:flight.id,call:flight.call,type:flight.type,lat:p?.[1],lon:p?.[2],baro:p?.[3],alt:p?.[3],
  speed:p?.[4],track:p?.[5],phase:flight.phase||null,runway:flight.runway||null,
  t,rules:rule.provenance==='verified'?rule.rule:null,flightRule:rule,rvsm:flight.rvsm||null,quality:{valid:!!p&&p[3]!=null}}
}
export function classifyEvent(event,world,key,mode,seed=13){
 if(mode==='historical')return {mode,classification:event.assessment.classification,simulated:false,event}
 if(event.assessment?.classification==='INSUFFICIENT_TELEMETRY'||event.issues?.length)
  return {mode,classification:'INSUFFICIENT_TELEMETRY',simulated:true,explanation:'Unsupported track interval',event}
 const rules=assignments(world,key,mode,seed)
 const pair=event.ids.map(i=>world.flights[i])
 const ctx=pair.map((f,j)=>plane(f,key,event.t,rules[f.id]))
 const result=evaluate({mode,a:ctx[0],b:ctx[1],nm:event.horizontal,ft:event.verticalFt,t:event.t,
  error:event.uncertainty||{nm:0,ft:0},ruleA:rules[pair[0].id],ruleB:rules[pair[1].id]})
 return {...result,event}
}
const cleared=new Set(['ADVISORY','SEQUENCING','NO_OBLIGATION','MODELED_COMPLIANT'])
export function conflictRole(classification){
 if(classification==='MODELED_SHORTFALL')return 'conflict'
 if(cleared.has(classification))return 'cleared'
 return 'unresolved'
}
export function listed(classification,kind='open'){
 if(!kind||kind==='all')return true
 const role=conflictRole(classification)
 if(kind==='open')return role!=='cleared'
 return role===kind
}
export function roleCounts(counts={}){
 const roles={conflict:0,unresolved:0,cleared:0}
 for(const [classification,n] of Object.entries(counts))roles[conflictRole(classification)]+=n
 return roles
}
export function overlay(report,world,key,mode,seed=13){
 const rows=(report.events||[]).map(e=>classifyEvent(e,world,key,mode,seed))
 const counts={}
 for(const row of rows)counts[row.classification]=(counts[row.classification]||0)+1
 return {mode,seed,simulated:mode!=='historical',counts,roles:roleCounts(counts),events:rows.length,rows}
}
export function monteCarlo(report,world,key,{seeds=[13,29,47,61,83],}={}){
 const runs=seeds.map(seed=>overlay(report,world,key,'montecarlo',seed))
 const keys=[...new Set(runs.flatMap(r=>Object.keys(r.counts)))]
 const distribution={}
 for(const k of keys){
  const values=runs.map(r=>r.counts[k]||0).sort((a,b)=>a-b)
  const mid=Math.floor(values.length/2)
  distribution[k]={min:values[0],max:values.at(-1),median:values[mid],runs:values}
 }
 return {mode:'montecarlo',seeds,runs:runs.map(r=>({seed:r.seed,counts:r.counts})),distribution,
  note:'Persistent seeded draws. Intervals are the observed min/median/max across runs, not a selected best run. Scores are uncalibrated.'}
}
export function transitionMatrix(historical,modeled){
 const matrix={}
 for(let i=0;i<historical.events.length;i++){
  const from=historical.events[i].assessment.classification
  const to=modeled.rows[i].classification
  matrix[from]??={}
  matrix[from][to]=(matrix[from][to]||0)+1
 }
 return matrix
}
