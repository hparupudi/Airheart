// Shared separation evaluation for detection and resolution.
// Historical findings stay verified-only. Inferred and Monte Carlo results are
// labeled simulated. No-obligation and unknown cases are never verified compliant.
import {assess,classes,margin} from './separation.js'
import {vertical} from './separation-rules.js'
import {lookup,pairAirspace} from './airspace.js'
import {pairKind,service,classBCriteria} from './services.js'
import {surveillance,verticalNeed,wakeNeed,visualNeed,proceduralNeed} from './surveillance.js'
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
 const nm=input.nm,ft=input.ft,error=input.error||{nm:0,ft:0}
 const risk=collision(nm,ft)
 const historical=assess(a,b,nm,ft,input.verified||{},error,input.stage||'full')
 if(mode==='historical'){
  return {...historical,mode,modeled:false,simulated:false,collisionRisk:risk,
   obligation:historical.missing.length?'indeterminate':'required-separation',
   provenance:'verified-only',explanation:historical.rationale,
   flightRules:[a.rules||'UNKNOWN',b.rules||'UNKNOWN'],
   airspace:pairAirspace(point(a),point(b))}
 }
 if(!finite(nm)||!finite(ft)||a.quality?.valid===false||b.quality?.valid===false)
  return modeledResult('INSUFFICIENT_TELEMETRY','Unsupported track interval',{mode,historical,risk,a,b})
 const rules=[input.ruleA||a.flightRule||{rule:a.rules||'UNKNOWN',provenance:'unknown'},
  input.ruleB||b.flightRule||{rule:b.rules||'UNKNOWN',provenance:'unknown'}]
 const space=pairAirspace(point({...a,t:input.t}),point({...b,t:input.t}))
 const kind=pairKind(rules[0].rule,rules[1].rule)
 const svc=service(kind,space.controlling)
 const z=Math.max(a.baro??a.alt,b.baro??b.alt)
 const radar=surveillance(z,input.verified)
 const vis=visualNeed(input.verified,a,b,z,ft)
 const proc=proceduralNeed(input.verified)
 const wake=input.verified?.wake?{...wakeNeed(input.verified.wake),simulated:false}:simulateWake(a,b,{space,nm,ft})
 const reasons=[svc.reason,space.reason,radar.reason,wake.reason]
 if(input.verified?.visualClaim&&!vis.authorized)reasons.push('A visual approach, VMC or runway proximity is not visual-separation authorization')
 if(vis.authorized){
  const status=nm-error.nm>=0?'MODELED_COMPLIANT':'MODELED_SHORTFALL'
  return modeledResult(status,vis.reason,{mode,historical,risk,a,b,rules,space,svc,h:0,v:null,radar,wake,reasons})
 }
 if(proc.authorized){
  const fail=proc.elapsed<proc.seconds
  return modeledResult(fail?'MODELED_SHORTFALL':'MODELED_COMPLIANT',proc.reason,
   {mode,historical,risk,a,b,rules,space,svc,h:0,seconds:proc.seconds,radar,wake,reasons})
 }
 if(svc.obligation==='indeterminate'||kind==='UNKNOWN'||space.controlling==='UNKNOWN')
  return modeledResult('INDETERMINATE',svc.reason,{mode,historical,risk,a,b,rules,space,svc,radar,wake,reasons})
 if(!space.same&&kind!=='IFR-IFR')
  return modeledResult('INDETERMINATE','Airspace classes differ; mixed or VFR obligations are not taken from one aircraft',
   {mode,historical,risk,a,b,rules,space,svc,radar,wake,reasons})
 if(['none','traffic-advisories'].includes(svc.obligation))
  return modeledResult(svc.obligation==='none'?'NO_OBLIGATION':'ADVISORY',svc.reason,
   {mode,historical,risk,a,b,rules,space,svc,radar,wake,reasons})
 if(svc.obligation==='sequencing')
  return modeledResult('SEQUENCING',svc.reason,{mode,historical,risk,a,b,rules,space,svc,radar,wake,reasons})
 let h=svc.h??radar.h,v=svc.v??null
 if(kind==='IFR-IFR'){
  const vert=verticalNeed(a.baro??a.alt,b.baro??b.alt,{rvsmA:a.rvsm,rvsmB:b.rvsm,nonRVSM:input.verified?.nonRVSM})
  v=vert.v
  reasons.push(vert.reason)
  h=radar.h
  if(vert.unknown&&ft-error.ft>=1000&&ft+error.ft<2000)
   return modeledResult('INDETERMINATE',vert.reason,{mode,historical,risk,a,b,rules,space,svc,h,v,radar,wake,reasons})
  if(!wake.known&&nm<10&&ft<(v||1000)+error.ft)
   return modeledResult('INDETERMINATE',wake.reason,{mode,historical,risk,a,b,rules,space,svc,h,v,radar,wake,reasons})
  if(wake.known&&wake.h>h)h=wake.h
 }
 if(space.controlling==='B'&&kind!=='IFR-IFR'){
  const crit=classBCriteria(a,b)
  reasons.push(crit.reason)
  v=500
  if(crit.h)h=crit.h
  else if(ft-error.ft>=500){h=0}
  else return modeledResult('INDETERMINATE',crit.reason,{mode,historical,risk,a,b,rules,space,svc,h:crit.h,v,radar,wake,reasons})
 }
 if(space.controlling==='C'&&kind==='IFR-VFR'){
  v=500
  if(ft-error.ft>=500)h=0
  else return modeledResult('INDETERMINATE','Class C mixed operations need target resolution or 500 ft; resolution is unverified from tracks',
   {mode,historical,risk,a,b,rules,space,svc,h:null,v,radar,wake,reasons})
 }
 const inside=h>0&&nm+error.nm<h&&(v==null||ft+error.ft<v)
 const outside=h===0||nm-error.nm>=h||v>0&&ft-error.ft>=v
 const wakeInside=wake.known&&wake.h&&nm+error.nm<wake.h&&ft<(v||1000)
 if(wakeInside||inside)return modeledResult('MODELED_SHORTFALL','Simultaneous modeled separation shortfall',
  {mode,historical,risk,a,b,rules,space,svc,h,v,radar,wake,reasons})
 if(!outside)return modeledResult('INDETERMINATE','Uncertainty spans the modeled boundary',
  {mode,historical,risk,a,b,rules,space,svc,h,v,radar,wake,reasons})
 return modeledResult('MODELED_COMPLIANT','Modeled criteria established; this is not a verified historical finding',
  {mode,historical,risk,a,b,rules,space,svc,h,v,radar,wake,reasons})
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
