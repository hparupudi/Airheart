import {freeze,requireEvidence as check} from './evidence.js'
import {forecast,projection,conflicts,usable} from './probe.js'
import {current} from './authority.js'

// No world, paths, retrospective queue, segment duration, endpoints or later
// operations cross this boundary. Forecast relative to observation time.
export function packet(ledger,time,seed=1){
 const s=ledger.snapshot(time)
 const traffic=Object.values(s.flights).map(f=>({
  id:f.id,owner:f.owner,observed:f.observed??null,assumedIntent:'constant motion',
  assigned:f.assigned??null,issued:f.issued??null,readback:f.readback??null,
  filed:f.filed??null,inferred:f.inferred??null,forecast:projection(f,time),eligibleSensor:usable(f,time),
  contacts:conflicts(s,f.id),restrictions:f.restrictions??null,
  radio:f.radio,frequency:f.frequency,capability:f.rvsm,minimumFuel:f.minimumFuel,
  emergency:f.emergency,malfunction:f.malfunction,TCAS:f.TCAS,TAWS:f.TAWS,
  review:f.review,advisory:f.advisory,pending:f.pending,request:f.request
 }))
 return freeze({mode:'causal',seed,profile:s.profile,time,sequence:s.sequence,traffic,
  guide:'120 s linear forecast. Unknown evidence requires review. Only indexed simulation choices.'})
}
export function checkTrial(s,actions){
 check(!s.unsupported.length&&s.profile.edition&&Array.isArray(actions)&&actions.length>0&&actions.length<=2,'Human review')
 const paths={}
 for(const a of actions){
  const f=s.flights[a.id]
  check(f&&!paths[a.id]&&f.owner&&f.owner===a.position&&a.at===s.time,'Wrong position or backdated action')
  check(usable(f,s.time)&&f.identification?.track===f.track&&f.track&&s.time<f.identification.until,'Identification or sensor')
  check(!f.review.length&&f.radio===f.owner&&!f.readbackError&&!f.discrepancy&&!f.TCAS&&!f.TAWS&&!f.emergency&&!f.malfunction&&
   !f.alertOpen&&!f.delayReview&&!f.pending&&f.conflicts?.length===0,'Open duty or recovery')
  check(!f.notices.some(n=>!n.delivered&&!n.superseded),'Outstanding notification')
  const permit=f.authorization
  check(current(permit,s.time)&&permit.until>s.time+120&&permit.verified===true&&permit.owner===f.owner&&
   permit.scope==='vertical'&&f.noticeReview===true&&Array.isArray(f.affected)&&
   f.affected.every(p=>p===f.owner||Object.hasOwn(s.roles,p)&&permit.coordinated?.includes(p)),'Coordination required')
  check(f.probeUntil>s.time&&s.roles[f.owner].online&&f.terrain===true&&f.recovery===true&&
   f.restrictions?.length===0&&f.rvsm==='approved'&&f.reference==='standard'&&
   f.wake?.applicable===false&&f.rules==='IFR'&&f.regime==='domestic'&&f.service==='radar','Unresolved evidence')
  check([1000,-1000,2000,-2000].includes(a.deltaFt)&&Object.keys(a).every(k=>['id','at','deltaFt','position'].includes(k)),'Unsupported effect')
  const path=forecast(f,s.time,120,a.deltaFt)
  check(path.every(p=>p[3]>=f.limits?.minFt&&p[3]<=f.limits?.maxFt)&&Math.abs(path.at(-1)[3]-path[0][3])<=48*120,'Outside reviewed envelope')
  paths[f.id]=path
 }
 for(const a of actions)check(!conflicts(s,a.id,paths).length,'Residual, secondary or unknown traffic')
 return paths
}
export function propose(ledger,time,actions,origin='local'){
 const s=ledger.snapshot(time)
 checkTrial(s,actions)
 return freeze({origin,stamp:JSON.stringify(s),time,actions:structuredClone(actions)})
}
export function commitTrial(ledger,trial,time){
 return ledger.commit(trial,time)
}
export function decideAt(ledger,time,{seed=1,infer,cache}={}){
 // Historical seeks are read-only. An active decision advances the clock.
 if(time>=ledger.snapshot().time)ledger.advance(time)
 const input=packet(ledger,time,seed)
 const hazards=input.traffic.filter(f=>f.contacts.length)
 if(ledger.snapshot(time).unsupported.length||!input.profile.edition||input.traffic.some(f=>!f.owner||!f.eligibleSensor||!f.forecast.length||f.review.length))return {input,disposition:'humanReview',calls:0}
 if(!hazards.length)return {input,disposition:'monitor',calls:0}
 if(hazards.some(f=>f.contacts.some(c=>c.status==='unknown')))return {input,disposition:'humanReview',calls:0}
 const options=[]
 for(const f of hazards)for(const deltaFt of [1000,-1000,2000,-2000]){
  try{options.push(propose(ledger,time,[{id:f.id,position:f.owner,at:time,deltaFt}]))}
  catch(error){if(!(error instanceof RangeError))throw error}
 }
 if(!options.length)return {input,disposition:'coordinationRequired',calls:0}
 const modelPacket=freeze({input,options:options.map(o=>o.actions)})
 const key=JSON.stringify([modelPacket,options[0].stamp])
 const cached=cache?.has(key)
 const pick=cached?cache.get(key):infer?infer(modelPacket):0
 const calls=Number(!cached&&!!infer)
 if(!Number.isInteger(pick)||!options[pick])return {input,disposition:['abstain','coordinationRequired'].includes(pick)?pick:'humanReview',calls}
 if(infer)cache?.set(key,pick)
 return {input,disposition:'proposal',calls,trial:propose(ledger,time,options[pick].actions,cached?'cache':infer?'mock':'local')}
}
