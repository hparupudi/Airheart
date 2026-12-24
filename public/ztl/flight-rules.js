// Typed flight-rule context. Scores are uncalibrated research priors, not
// validated probabilities. Verified historical evidence stays immutable.
import {category} from './coverage.js'
export const rules=['IFR','VFR','UNKNOWN']
export const provenances=['verified','inferred','simulated','unknown']
const airlineCall=/^[A-Z]{3}\d/
const nNumber=/^N[0-9]/
export function rng(seed=1){
 let s=seed>>>0||1
 return ()=>{s+=0x6D2B79F5;let t=s;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296}
}
export function hashId(id,seed=13){
 const text=String(id)+':'+seed
 let h=2166136261
 for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619)
 return h>>>0
}
export function context(input={}){
 const rule=rules.includes(input.rule)?input.rule:'UNKNOWN'
 const provenance=provenances.includes(input.provenance)?input.provenance:'unknown'
 return {rule,confidence:Number.isFinite(input.confidence)?input.confidence:null,
  calibrated:false,provenance,at:input.at??null,until:input.until??null,
  reasons:[...(input.reasons||[])],features:{...(input.features||{})},
  transitions:[...(input.transitions||[])],verified:input.verified===true}
}
export function features(flight,sample,extra={}){
 const missing=[]
 const type=flight?.type&&flight.type!=='?'?flight.type:null
 if(!type)missing.push('aircraft type')
 const call=flight?.call||null
 if(!call)missing.push('callsign')
 const alt=sample?.[3]
 if(!Number.isFinite(alt))missing.push('altitude')
 const origin=flight?.origin?.[0]&&flight.origin[0]!=='?'?flight.origin[0]:null
 const dest=flight?.dest?.[0]&&flight.dest[0]!=='?'?flight.dest[0]:null
 if(!origin)missing.push('origin')
 if(!dest)missing.push('destination')
 if(extra.squawk==null)missing.push('transponder code')
 if(extra.plan==null)missing.push('flight plan')
 if(extra.weather==null)missing.push('weather')
 const military=extra.military||new Set()
 const group=type?category({...flight,type,origin:['AAA',''],dest:['BBB',''],call:call||'',hex:flight?.hex},military):null
 const local=!!(origin&&dest&&origin===dest)
 return {type,call,alt:Number.isFinite(alt)?alt:null,origin,dest,group,local,
  squawk:extra.squawk??null,plan:extra.plan??null,weather:extra.weather??null,
  military:extra.military?.has?.(flight?.hex)===true,missing}
}
function prior(feat){
 const reasons=[]
 if(feat.alt!=null&&feat.alt>=18000&&feat.alt<=60000){
  reasons.push('Ordinary Class A operations require IFR')
  return {rule:'IFR',confidence:0.99,reasons}
 }
 if(feat.plan==='IFR'||feat.plan==='VFR'){
  reasons.push('Filed flight-plan rule')
  return {rule:feat.plan,confidence:0.95,reasons}
 }
 if(feat.group==='airliner'||feat.group==='cargo'||airlineCall.test(feat.call||'')){
  reasons.push(feat.group==='cargo'?'Cargo callsign prior':'Scheduled airline/cargo type or callsign prior')
  return {rule:'IFR',confidence:0.93,reasons}
 }
 if(feat.squawk==='1200')reasons.push('Squawk 1200 is evidence of VFR, not proof')
 else if(feat.squawk)reasons.push('Discrete transponder code does not establish IFR')
 if(feat.group==='light'||feat.group==='rotor'||nNumber.test(feat.call||'')){
  const low=feat.alt!=null&&feat.alt<10000
  if(feat.local&&low){
   reasons.push('Light or rotor aircraft on a same-airport leg below 10,000 ft')
   return {rule:'VFR',confidence:feat.squawk==='1200'?0.78:0.7,reasons}
  }
  if(feat.alt!=null&&feat.alt>=18000){
   reasons.push('High-altitude GA still requires Class A IFR')
   return {rule:'IFR',confidence:0.9,reasons}
  }
  reasons.push('GA or helicopter evidence is insufficient for a firm rule')
  return {rule:'UNKNOWN',confidence:0.45,reasons}
 }
 if(feat.group==='jet'){
  if(feat.alt!=null&&feat.alt>=18000){
   reasons.push('Business jet in Class A')
   return {rule:'IFR',confidence:0.95,reasons}
  }
  reasons.push('Business jet may operate IFR or VFR; altitude and plan are incomplete')
  return {rule:feat.alt!=null&&feat.alt>=12000?'IFR':'UNKNOWN',confidence:feat.alt>=12000?0.72:0.4,reasons}
 }
 reasons.push('Insufficient features for flight-rule assignment')
 return {rule:'UNKNOWN',confidence:0.3,reasons}
}
export function infer(flight,sample,extra={}){
 if(extra.verified?.rule&&['IFR','VFR'].includes(extra.verified.rule)){
  return context({...extra.verified,provenance:'verified',verified:true,calibrated:false,
   reasons:[...(extra.verified.reasons||['Verified historical flight rule'])],
   features:features(flight,sample,extra),at:sample?.[0]??extra.at??null})
 }
 const feat=features(flight,sample,extra)
 const guess=prior(feat)
 return context({rule:guess.rule,confidence:guess.confidence,provenance:guess.rule==='UNKNOWN'?'unknown':'inferred',
  reasons:guess.reasons,features:feat,at:sample?.[0]??null})
}
export function persist(flight,path,extra={}){
 const samples=(path||[]).filter(p=>p&&p[3]!=null)
 const start=infer(flight,samples[0]||path?.[0],extra)
 const peak=samples.reduce((a,b)=>!a||b[3]>a[3]?b:a,null)
 const inClassA=samples.some(p=>p[3]>=18000&&p[3]<=60000)
 const airline=start.features.group==='airliner'||start.features.group==='cargo'||airlineCall.test(flight?.call||'')
 let rule=start.rule,reasons=[...start.reasons],confidence=start.confidence
 if(airline){rule='IFR';reasons.push('Airline and cargo flights remain IFR from departure to arrival in this model');confidence=Math.max(confidence||0,0.93)}
 if(inClassA&&rule==='VFR'){
  reasons.push('Observed Class A occupancy conflicts with a VFR assignment; pickup is not inferred from the track')
  return context({rule:'UNKNOWN',confidence:0.35,provenance:'unknown',reasons,features:start.features,
   at:path?.[0]?.[0]??null,until:path?.at(-1)?.[0]??null,transitions:[]})
 }
 if(inClassA&&rule==='UNKNOWN'){
  rule='IFR';confidence=0.9;reasons.push('Class A occupancy requires IFR for ordinary operations')
 }
 const transitions=[]
 for(const event of extra.events||[]){
  const next=applyTransition({rule,provenance:start.provenance,features:start.features},event)
  if(next.accepted){
   transitions.push(next.event)
   rule=next.rule
   reasons.push(next.event.reason)
  }else transitions.push({...event,accepted:false,reason:next.reason})
 }
 return context({rule,confidence,provenance:rule==='UNKNOWN'?'unknown':start.provenance==='verified'?'verified':'inferred',
  reasons,features:start.features,at:path?.[0]?.[0]??null,until:path?.at(-1)?.[0]??null,transitions,
  peakAlt:peak?.[3]??null})
}
export function applyTransition(state,event){
 if(!event||!['ifr-pickup','ifr-cancel'].includes(event.type))return {accepted:false,reason:'Unsupported transition'}
 if(event.modeled!==true)return {accepted:false,reason:'Historical clearance events are not inferred from ADS-B'}
 if(state.features?.group==='airliner'||state.features?.group==='cargo')
  return {accepted:false,reason:'Airline and cargo flights remain IFR unless an explicit modeled exception exists'}
 if(event.classA===true)return {accepted:false,reason:'Class A does not permit a VFR cancellation'}
 if(event.eligible!==true)return {accepted:false,reason:'Eligibility unknown or unmet; permissive transition denied'}
 if(event.type==='ifr-pickup'){
  if(state.rule!=='VFR')return {accepted:false,reason:'IFR pickup requires a current VFR state'}
  if(event.clearance!==true)return {accepted:false,reason:'Airborne IFR pickup requires an explicit simulated clearance'}
  return {accepted:true,rule:'IFR',event:{...event,accepted:true,reason:'Modeled airborne IFR pickup'}}
 }
 if(state.rule!=='IFR')return {accepted:false,reason:'IFR cancellation requires a current IFR state'}
 if(event.cancellation!==true)return {accepted:false,reason:'IFR cancellation requires an explicit simulated cancellation'}
 if(event.vmc!==true)return {accepted:false,reason:'VFR after cancellation requires known VMC eligibility'}
 return {accepted:true,rule:'VFR',event:{...event,accepted:true,reason:'Modeled IFR cancellation to VFR'}}
}
export function samplePersistent(flight,path,extra={},seed=13){
 const base=persist(flight,path,extra)
 if(base.rule!=='UNKNOWN')return {...base,sample:'map'}
 const draw=rng(hashId(flight?.hex||flight?.id||flight?.call,seed))()
 const light=base.features.group==='light'||base.features.group==='rotor'
 const rule=light?(draw<0.62?'VFR':'IFR'):(draw<0.55?'IFR':'VFR')
 return context({...base,rule,confidence:null,provenance:'simulated',
  reasons:[...base.reasons,'Monte Carlo draw from uncalibrated prior; persistent for the flight'],sample:draw})
}
