// Shared separation evaluation for detection and resolution.
// Historical findings stay verified-only. Inferred and Monte Carlo results are
// labeled simulated. No-obligation and unknown cases are never verified compliant.
import {assess,classes,margin} from './separation.js'
import {vertical} from './separation-rules.js'
import {lookup,pairAirspace} from './airspace.js'
import {pairKind,service,classBCriteria} from './services.js'
import {surveillance,verticalNeed,wakeNeed,visualNeed,proceduralNeed,modeledRvsm} from './surveillance.js'
import {simulateWake} from './wake-sim.js'

export const modes=['historical','inferred','montecarlo']
export const modeled=['MODELED_SHORTFALL','MODELED_COMPLIANT','NO_OBLIGATION','SEQUENCING','ADVISORY','INDETERMINATE','INSUFFICIENT_TELEMETRY']

const finite=Number.isFinite
function collision(nm,ft){
 return finite(nm)&&finite(ft)?{inside:nm<5&&ft<1000,nm,ft,screen:'5 NM / 1,000 ft geometric'}: {inside:null,nm,ft,screen:'5 NM / 1,000 ft geometric'}
}
function point(ac){
 if(!ac)return null
 return [ac.t??ac.quality?.at??0,ac.lat,ac.lon,ac.baro??ac.alt]
}
export function evaluate(input={}){
 const mode=modes.includes(input.mode)?input.mode:'historical'
 const a=input.a||{},b=input.b||{}
 let nm=input.nm,ft=input.ft
 const error=input.error||{nm:0,ft:0}
 const risk=collision(nm,ft)
 const historical=assess(a,b,nm,ft,input.verified||{},error,input.stage||'full')
 if(mode==='historical'){
  return {...historical,mode,modeled:false,simulated:false,collisionRisk:risk,
   obligation:historical.missing.length?'indeterminate':'required-separation',
   provenance:'verified-only',explanation:historical.rationale,
   flightRules:[a.rules||'UNKNOWN',b.rules||'UNKNOWN'],
   airspace:pairAirspace(point(a),point(b))}
 }
 const filled=fillPair(a,b,nm,ft)
 nm=filled.nm;ft=filled.ft
 const rules=[modeledRule(input.ruleA||a.flightRule||{rule:a.rules||'UNKNOWN',provenance:'unknown'}),
  modeledRule(input.ruleB||b.flightRule||{rule:b.rules||'UNKNOWN',provenance:'unknown'})]
 const space=modeledSpace(filled.a,filled.b,input.t)
 const controlling=space.controlling
 const kind=pairKind(rules[0].rule,rules[1].rule)
 const svc=service(kind,controlling)
 const z=Math.max(filled.a.baro??filled.a.alt??0,filled.b.baro??filled.b.alt??0)
 const radar=surveillance(z,input.verified)
 const vis=visualNeed(input.verified,filled.a,filled.b,z,ft)
 const proc=proceduralNeed(input.verified)
 const wake=input.verified?.wake?{...wakeNeed(input.verified.wake),simulated:false}:simulateWake(filled.a,filled.b,{space:{...space,controlling},nm,ft})
 const reasons=[svc.reason,space.reason,radar.reason,wake.reason]
 if(filled.filled)reasons.push('Missing track samples were filled from the nearest usable report')
 if(!space.same)reasons.push('Mixed classes use the more restrictive controlling class '+controlling)
 if(input.verified?.visualClaim&&!vis.authorized)reasons.push('A visual approach, VMC or runway proximity is not visual-separation authorization')
 if(vis.authorized){
  const status=nm>=0?'MODELED_COMPLIANT':'MODELED_SHORTFALL'
  return modeledResult(status,vis.reason,{mode,historical,risk,a:filled.a,b:filled.b,rules,space,svc,h:0,v:null,radar,wake,reasons})
 }
 if(proc.authorized){
  const fail=proc.elapsed<proc.seconds
  return modeledResult(fail?'MODELED_SHORTFALL':'MODELED_COMPLIANT',proc.reason,
   {mode,historical,risk,a:filled.a,b:filled.b,rules,space,svc,h:0,seconds:proc.seconds,radar,wake,reasons})
 }
 if(['none','traffic-advisories'].includes(svc.obligation))
  return modeledResult(svc.obligation==='none'?'NO_OBLIGATION':'ADVISORY',svc.reason,
   {mode,historical,risk,a:filled.a,b:filled.b,rules,space,svc,radar,wake,reasons})
 if(svc.obligation==='sequencing')
  return modeledResult('SEQUENCING',svc.reason,{mode,historical,risk,a:filled.a,b:filled.b,rules,space,svc,radar,wake,reasons})
 let h=svc.h??radar.h,v=svc.v??null
 if(kind==='IFR-IFR'&&controlling!=='G'){
  const altA=filled.a.baro??filled.a.alt,altB=filled.b.baro??filled.b.alt
  const rvsmA=filled.a.rvsm||modeledRvsm(filled.a.type),rvsmB=filled.b.rvsm||modeledRvsm(filled.b.type)
  const modeledNonRvsm=rvsmA==='negative'||rvsmB==='negative'
  if(!finite(altA)||!finite(altB)){
   v=modeledNonRvsm?2000:1000
   reasons.push('Missing altitude modeled with the '+v+' ft IFR vertical minimum')
  }else{
   const vert=verticalNeed(altA,altB,{rvsmA,rvsmB,nonRVSM:input.verified?.nonRVSM||modeledNonRvsm})
   v=vert.v
   reasons.push(vert.unknown?'RVSM approval modeled from aircraft type':vert.reason)
   if(modeledNonRvsm)reasons.push('RVSM approval modeled from aircraft type')
  }
  h=radar.h
  if(wake.known&&wake.h>h)h=wake.h
 }
 if(controlling==='B'&&kind!=='IFR-IFR'){
  const crit=classBCriteria(filled.a,filled.b)
  reasons.push(crit.reason)
  v=500
  h=crit.h??0
 }
 if(controlling==='C'&&kind==='IFR-VFR'){
  v=500
  h=0
  reasons.push('Class C mixed operations: unverified target resolution is not credited, so 500 ft applies')
 }
 const inside=modeledInside(nm,ft,h,v)
 const wakeInside=wake.known&&wake.h>0&&modeledInside(nm,ft,wake.h,v??1000)
 if(wakeInside||inside)return modeledResult('MODELED_SHORTFALL','Simultaneous modeled separation shortfall',
  {mode,historical,risk,a:filled.a,b:filled.b,rules,space,svc,h,v,radar,wake,reasons})
 return modeledResult('MODELED_COMPLIANT',
  'Modeled criteria established on the reported closest approach; this is not a verified historical finding',
  {mode,historical,risk,a:filled.a,b:filled.b,rules,space,svc,h,v,radar,wake,reasons})
}
function modeledInside(nm,ft,h,v){
 const needH=finite(h)&&h>0,needV=finite(v)
 if(needH&&needV)return nm<h&&ft<v
 if(needH)return nm<h
 if(needV)return ft<v
 return false
}
function modeledSpace(a,b,t){
 const space=pairAirspace(point({...a,t}),point({...b,t}))
 if(space.controlling!=='UNKNOWN')return space
 const known=[space.a,space.b].filter(side=>side.class&&side.class!=='UNKNOWN')
 if(known.length===1)return {...space,controlling:known[0].class,same:false,
  reason:space.reason+'; missing side modeled from the classified aircraft in Class '+known[0].class}
 return {...space,controlling:'E',same:false,reason:space.reason+'; missing airspace modeled as Class E'}
}
function modeledRule(rule){
 if(rule?.rule==='IFR'||rule?.rule==='VFR')return rule
 return {...rule,rule:'IFR',provenance:rule?.provenance||'inferred',
  reasons:[...(rule?.reasons||[]),'Missing flight rule modeled as IFR']}
}
function fillPair(a,b,nm,ft){
 const left={...a},right={...b}
 let filled=false
 if(!finite(left.lat)||!finite(left.lon)||!finite(left.baro??left.alt))filled=true
 if(!finite(right.lat)||!finite(right.lon)||!finite(right.baro??right.alt))filled=true
 let range=nm,vert=ft
 if(!finite(range)&&finite(left.lat)&&finite(right.lat)&&finite(left.lon)&&finite(right.lon)){
  range=Math.hypot(left.lat-right.lat,(left.lon-right.lon)*Math.cos((left.lat+right.lat)*Math.PI/360))*3440.065*Math.PI/180
  filled=true
 }
 if(!finite(vert)&&finite(left.baro??left.alt)&&finite(right.baro??right.alt)){
  vert=Math.abs((left.baro??left.alt)-(right.baro??right.alt));filled=true
 }
 if(!finite(range)){range=0;filled=true}
 if(!finite(vert)){vert=0;filled=true}
 return {a:left,b:right,nm:range,ft:vert,filled}
}
function modeledResult(status,explanation,x){
 return {mode:x.mode,modeled:true,simulated:true,classification:status,historical:x.historical?.classification||null,
  obligation:x.svc?.obligation||'indeterminate',h:x.h??null,v:x.v??null,seconds:x.seconds??null,
  collisionRisk:x.risk,flightRules:x.rules||[],airspace:x.space||null,service:x.svc||null,
  surveillance:x.radar||null,wake:x.wake||null,provenance:x.mode==='montecarlo'?'simulated':'inferred',
  explanation,reasons:x.reasons||[explanation],missing:x.historical?.missing||[],
  sources:x.svc?.source?[x.svc.source]:[]}
}
export function planningBuffer(){
 return {h:10,v:1000,reason:'Conservative planning buffer; not an FAA reduced minimum. Unknown RVSM is treated as non-approved in guard.js.'}
}
export {classes,margin,vertical,lookup}
