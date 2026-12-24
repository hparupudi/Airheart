// Surveillance, RVSM, wake, visual and procedural eligibility.
// Unknown inputs never unlock reduced minima. Modeled capability is distinct
// from verified facility authorization.
import {radar,vertical,wake,procedure} from './separation-rules.js'
import {propulsion} from './services.js'
export function surveillance(z,verified){
 const known=verified&&radar(verified,z)
 if(known)return {...known,verified:true,reason:'Verified surveillance mode and coverage'}
 return {id:z>=60000?'eram':'eram',h:z>=60000?10:5,verified:false,
  reason:'Surveillance unverified; 3 NM terminal or ERAM reductions are withheld'}
}
export function modeledRvsm(type){
 return propulsion(type).turbojet===true?'approved':'negative'
}
export function verticalNeed(a,b,context={}){
 const high=Math.max(a,b),low=Math.min(a,b)
 const negative=context.nonRVSM===true||context.rvsmA==='negative'||context.rvsmB==='negative'
 const unknown=low>=29000&&high<=41000&&context.rvsmA!=='approved'&&context.rvsmB!=='approved'&&!negative
  &&context.rvsmA!=='negative'&&context.rvsmB!=='negative'
 const v=vertical(a,b,negative||unknown&&false,context)
 if(unknown)return {v:1000,unknown:true,band:2000,
  reason:'RVSM approval unknown in FL290–FL410; 2,000 ft is not assumed and 1,000 ft is not credited'}
 return {v,unknown:false,reason:v===2000?'Non-RVSM or high-altitude vertical minimum':'Standard IFR vertical minimum'}
}
export function wakeNeed(verified){
 if(!verified)return {known:false,h:null,reason:'Wake relationship and categories unverified'}
 const w=wake(verified)
 if(!w)return {known:false,h:null,reason:'Wake table inputs incomplete'}
 return {known:true,...w,reason:'Verified wake overlay'}
}
export function visualNeed(c,a,b,z,ft){
 if(!c||c.procedure!=='visual'&&c.procedure!=='multiple')
  return {authorized:false,reason:'Visual separation requires an explicit instruction, acknowledgment and termination conditions'}
 const p=procedure(c,a,b,z,null,ft,null)
 if(!p)return {authorized:false,reason:'Visual or multiple-runway predicates unmet'}
 return {authorized:true,h:0,reason:'Verified visual separation'}
}
export function proceduralNeed(c){
 if(!c||c.procedure!=='procedural')
  return {authorized:false,reason:'Procedural separation requires explicit simulated or verified events'}
 if(c.authorized===true&&c.coordinated===true&&c.sameFix===true&&c.nonDistance===true&&c.enroute===true&&
   Number.isFinite(c.speedAdvantage)&&c.speedAdvantage>=44&&Number.isFinite(c.elapsed))
  return {authorized:true,seconds:180,elapsed:c.elapsed,reason:'Verified nonradar same-fix longitudinal'}
 return {authorized:false,reason:'Procedural eligibility incomplete'}
}
