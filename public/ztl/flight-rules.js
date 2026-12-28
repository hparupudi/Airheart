// Typed flight-rule context. Scores are uncalibrated research priors, not
// validated probabilities. Verified historical evidence stays immutable.
// Inferred assignments retrieve packaged FAA rule cards and always return
// IFR or VFR. Historical mode does not use these assignments.
import {category} from './coverage.js'
import {retrieve,flightQuery} from './rule-rag.js'
export const rules=['IFR','VFR','UNKNOWN']
export const provenances=['verified','inferred','simulated','unknown']
// A three-letter designator also occurs on instruction and private flights.
// Retain a scoped operator prior on missing types. Never override known GA
// types solely because they share a callsign format with a carrier.
const operators=/^(FDX|UPS|GTI|ABX|ATN|CKS|PAC|CLX|DHK|NCR|AJT|DAL|AAL|UAL|SWA|SKW|JBU|NKS|ASA|RPA|FFT|ENY|JIA|PDT|EDV|BAW|DLH|ACA|AAY|GJS|VXP|EJA|LXJ)\d/
const commercial=f=>f.group==='airliner'||f.group==='cargo'||(!f.group||f.group==='other')&&operators.test(f.call||'')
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
  retrieved:[...(input.retrieved||[])],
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
 const speed=sample?.[4]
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
 return {type,call,alt:Number.isFinite(alt)?alt:null,speed:Number.isFinite(speed)?speed:null,
  origin,dest,group,local,squawk:extra.squawk??null,plan:extra.plan??null,weather:extra.weather??null,
  military:extra.military?.has?.(flight?.hex)===true,missing}
}
function prior(feat){
 const reasons=[]
 const retrieved=retrieve(flightQuery(feat),{topic:'flight-rule'})
 let ifr=0,vfr=0
 if(feat.alt!=null&&feat.alt>=18000&&feat.alt<=60000){
  ifr+=8;reasons.push('Ordinary Class A operations require IFR')
 }
 if(feat.plan==='IFR'){ifr+=6;reasons.push('Filed flight-plan rule')}
 if(feat.plan==='VFR'){vfr+=6;reasons.push('Filed flight-plan rule')}
 if(commercial(feat)){
  ifr+=6
  reasons.push(feat.group==='cargo'?'Cargo callsign prior':feat.group==='airliner'?'Airliner type prior':'Recognized operator prior')
 }
 if(feat.group==='jet'){
  ifr+=5;reasons.push('Business jet operations are modeled as IFR')
 }
 if(feat.squawk==='1200'){
  vfr+=1.5;reasons.push('Squawk 1200 is evidence of VFR, not proof')
 }else if(feat.squawk)reasons.push('Discrete transponder code does not establish IFR')
 if(feat.group==='light'||feat.group==='rotor'||nNumber.test(feat.call||'')){
  vfr+=2
  if(feat.group==='rotor'){vfr+=2;reasons.push('Helicopter operations are modeled as VFR unless Class A or a filed IFR plan applies')}
  if(feat.local&&feat.alt!=null&&feat.alt<10000){
   vfr+=3;reasons.push('Light or rotor aircraft on a same-airport leg below 10,000 ft')
  }else if(feat.alt!=null&&feat.alt<10000){
   vfr+=2;reasons.push('Light or N-number flight below 10,000 ft without an IFR plan')
  }else if(feat.alt!=null&&feat.alt<18000){
   if(feat.speed!=null&&feat.speed>=220){
    ifr+=2;reasons.push('Higher-speed GA below Class A is modeled as IFR')
   }else{
    vfr+=1.5;reasons.push('GA below 18,000 ft without an IFR plan is modeled as VFR')
   }
  }
 }
 if(feat.military){ifr+=1;reasons.push('Military flag is weak IFR evidence in this model')}
 if(!feat.group||feat.group==='other'){
  if(feat.alt!=null&&feat.alt>=10000||feat.speed!=null&&feat.speed>=250){
   ifr+=2;reasons.push('Unknown type with high altitude or speed is modeled as IFR')
  }else{
   vfr+=1.5;reasons.push('Unknown type at low altitude or speed is modeled as VFR')
  }
 }
 if(ifr===0&&vfr===0){
  if(feat.alt!=null&&feat.alt>=10000){ifr+=1;reasons.push('No stronger VFR evidence; modeled as IFR')}
  else{vfr+=1;reasons.push('No stronger IFR evidence; modeled as VFR')}
 }
 const rule=ifr>vfr||ifr===vfr&&(feat.alt>=10000||feat.group==='jet'||feat.group==='airliner')?'IFR':'VFR'
 const margin=Math.abs(ifr-vfr)
 const confidence=Math.min(0.99,0.56+margin*0.07)
 if(retrieved.length)reasons.push('Retrieved '+retrieved.map(card=>card.id).join(', '))
 return {rule,confidence,reasons,retrieved}
}
export function infer(flight,sample,extra={}){
 if(extra.verified?.rule&&['IFR','VFR'].includes(extra.verified.rule)){
  return context({...extra.verified,provenance:'verified',verified:true,calibrated:false,
   reasons:[...(extra.verified.reasons||['Verified historical flight rule'])],
   features:features(flight,sample,extra),at:sample?.[0]??extra.at??null})
 }
 const feat=features(flight,sample,extra)
 const guess=prior(feat)
 return context({rule:guess.rule,confidence:guess.confidence,provenance:'inferred',
  reasons:guess.reasons,features:feat,retrieved:guess.retrieved,at:sample?.[0]??null})
}
export function persist(flight,path,extra={}){
 const samples=(path||[]).filter(p=>p&&p[3]!=null)
 const start=infer(flight,samples[0]||path?.[0],extra)
 const peak=samples.reduce((a,b)=>!a||b[3]>a[3]?b:a,null)
 const inClassA=samples.some(p=>p[3]>=18000&&p[3]<=60000)
 const airline=commercial(start.features)
 let rule=start.rule,reasons=[...start.reasons],confidence=start.confidence
 if(airline&&!start.verified){rule='IFR';reasons.push('Airline and cargo flights remain IFR from departure to arrival in this model');confidence=Math.max(confidence||0,0.93)}
 if(!start.verified&&inClassA&&rule==='VFR'){
  rule='IFR';confidence=0.9
  reasons.push('Observed Class A occupancy is modeled as IFR; pickup is not inferred as a historical clearance')
 }
 const transitions=[]
 for(const event of start.verified?[]:extra.events||[]){
  const next=applyTransition({rule,provenance:start.provenance,features:start.features},event)
  if(next.accepted){
   transitions.push(next.event)
   rule=next.rule
   reasons.push(next.event.reason)
  }else transitions.push({...event,accepted:false,reason:next.reason})
 }
 return context({rule,confidence,provenance:start.provenance==='verified'?'verified':'inferred',
  reasons,features:start.features,retrieved:start.retrieved,at:path?.[0]?.[0]??null,until:path?.at(-1)?.[0]??null,transitions,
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
 if(base.provenance==='verified'||(base.confidence??0)>=0.75)return {...base,sample:'map'}
 const draw=rng(hashId(flight?.hex||flight?.id||flight?.call,seed))()
 const light=base.features.group==='light'||base.features.group==='rotor'
 const favor=base.rule==='VFR'?(light?0.62:0.55):(light?0.38:0.45)
 const rule=draw<favor?base.rule:(base.rule==='VFR'?'IFR':'VFR')
 return context({...base,rule,confidence:null,provenance:'simulated',
  reasons:[...base.reasons,'Monte Carlo draw from the inferred prior; persistent for the flight'],sample:draw})
}
