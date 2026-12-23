import {scope} from './scope.js'
import {prerequisites} from './applicability.js'
// All events describe a local exercise. Evidence is supplied explicitly by the
// scenario, never inferred from arrival at a boundary or supplied by a model.
import {current,configuration} from './authority.js'
import {profile} from './profiles.js'
import {conflicts,usable} from './probe.js'
import {freeze,requireEvidence} from './evidence.js'
import {checkTrial} from './causal.js'
const check=requireEvidence
const named=s=>typeof s==='string'&&s.trim().length>0&&!Object.hasOwn(Object.prototype,s)
const trialKey=Symbol('verified trial')
const open=x=>['pending','evaluated','accepted','failedContact'].includes(x.status)
const roleEvents=['preview','brief','assume','release','reviewPosition','link']
const priority=e=>e.type==='register'?-1:['alert','emergency','TCAS','TAWS','malfunction','lost','sensor','minimumFuel'].includes(e.type)?0:
 ['commit','accept','issue','plan'].includes(e.type)?2:1
const channels={radio:'communication',lost:'communication',readback:'communication',frequency:'communication',alert:'communication',delivery:'communication'}
const controlled=(f,e)=>check(f.owner&&f.owner===e.source,'Owner required')
function fresh(f,t){
 return usable(f,t)&&f.track&&f.identification?.track===f.track&&f.identification.until>t
}
function relief(s,e){
 const r=s.roles[e.source],b=r?.relief
 check(r,'Unknown position')
 if(e.type==='link'){r.online=e.online===true;return}
 const flights=Object.values(s.flights).filter(f=>f.owner===e.source)
 const digest=JSON.stringify([flights,s.transfers,r.online])
 if(e.type==='preview'){
  check(!b&&named(e.to)&&e.to!==r.operator&&e.checked,'Position preview required')
  r.relief={to:e.to,stage:'preview'}
 }else{
  check(b&&b.to===e.to,'Wrong relief')
  if(e.type==='brief'){
   check(['preview','brief','assume'].includes(b.stage)&&['weather','status','traffic','communications','questions'].every(k=>e[k]===true),'Incomplete briefing')
   Object.assign(b,{stage:'brief',digest,openItems:structuredClone(flights)})
  }else if(e.type==='assume'){
   check(b.stage==='brief'&&b.digest===digest&&e.ack===true,'Refresh briefing')
   b.stage='assume'
  }else if(e.type==='release'){
   check(b.stage==='assume'&&b.digest===digest&&e.ack===true,'Refresh briefing')
   b.stage='review';r.operator=b.to;r.since=e.time
  }else{
   check(b.stage==='review'&&e.equipment&&e.omissionsChecked&&e.signed,'Review required')
   delete r.relief
  }
 }
}
function outstanding(f){
 return f.notices.filter(n=>!n.delivered&&!n.superseded)
}
function relay(f,transfer,at){
 for(const n of outstanding(f))if(n.transfer===transfer.id)n.superseded=true
 for(const k of ['minimumFuel','emergency','malfunction','assistance','advisory','rvsm','TCAS','TAWS']){
  if(f[k]!=null)f.notices.push({id:transfer.id+'/'+transfer.version+'/'+k,kind:k,transfer:transfer.id,
   source:f.owner,recipient:transfer.to,at,origin:f.origins[k],value:f[k],delivered:false})
 }
}
function refresh(f,x,time){
 x.package=structuredClone(Object.fromEntries(['assigned','restrictions','vector','request','readback','readbackError','conflicts','malfunction','emergency','minimumFuel','delay','rvsm','advisory','assistance','affected','frequency','formation','weather','annotation','wakeCaution','traffic','TCAS','TAWS'].map(k=>[k,f[k]??null])))
 x.version++;x.status='pending';x.coordinated=[];x.revision=f.revision
 delete x.accepted;delete x.evaluation
 relay(f,x,time)
}
function transfer(s,f,e,config){
 const {type,source,recipient,transferId:id,time:t}=e
 const x=s.transfers[id]
 check(named(id),'Transfer ID required')
 if(type==='initiate'||type==='pointOut'){
  controlled(f,e)
  check(!x&&source!==recipient&&Object.hasOwn(s.roles,recipient)&&(!f.pending||type==='pointOut'),'Invalid transfer')
  check(['manual','automated','prearranged'].includes(e.method),'Unknown method')
  check(type!=='pointOut'||named(e.limits),'Point-out limits required')
  const next=s.transfers[id]={id,flight:e.flight,from:source,to:recipient,method:e.method,version:0,
   conditions:e.conditions||{},pointOut:type==='pointOut',limits:e.limits,expires:e.expires}
  if(!next.pointOut)f.pending=id
  check(Number.isFinite(e.expires)&&e.expires>t,'Missing expiry')
  refresh(f,next,t);return
 }
 check(x&&open(x)&&x.flight===e.flight&&x.version===e.version&&f.owner===x.from,'Stale transfer')
 const inbound=['accept','evaluate','approvePoint','coordinate','requestChange'].includes(type)
 check(inbound?recipient===x.from&&(source===x.to||type==='coordinate'&&f.affected?.includes(source)):
  source===x.from&&recipient===x.to,'Misaddressed transfer')
 if(type==='cancel'||type==='timeout'){
  check(type!=='timeout'||t>=x.expires,'Premature timeout')
  x.status=type
  if(!x.pointOut)delete f.pending
  for(const n of outstanding(f))if(n.transfer===id)n.superseded=true
  return
 }
 check(t<x.expires,'Expired transfer')
 if(type==='amend'){
  if(x.pointOut&&e.limits)check(named(e.limits),'Point-out limits required')
  if(x.requested){
   check(e.addressed===x.requested,'Resolve requested change')
   delete x.requested
  }
  if(e.conditions)x.conditions=e.conditions
  if(e.limits)x.limits=e.limits
  refresh(f,x,t);return
 }
 if(type==='requestChange'){
  check(named(e.change)&&!x.requested,'Missing or duplicate request')
  x.requested=e.change;refresh(f,x,t);return
 }
 const w=configuration(config,t)
 const agreement=w?.agreements?.find(a=>a.verified===true&&a.fromRole===x.from&&a.toRole===x.to&&
  a.method===x.method&&a.scope===(x.pointOut?'pointOut':'control')&&current(a,t))
 if(type==='coordinate'){
  check(e.ack===true&&!x.coordinated.includes(source)&&s.roles[source],'Missing or duplicate coordination')
  x.coordinated.push(source);return
 }
 check(!s.unsupported.length&&s.profile.edition&&agreement?.id&&w.adjacent?.[x.from]?.includes(x.to),'Local authority unavailable')
 if(x.method==='automated')check(s.roles[x.from].online&&s.roles[x.to].online,'Automation unavailable')
 check(fresh(f,t)&&f.sensor.available&&f.track,'Identification unavailable')
 if(type==='evaluate'){
  check(!x.requested&&x.status==='pending'&&e.track===f.track&&e.restrictionsReviewed===true,'Correlation or restriction review required')
  x.evaluation={track:f.track,time:t,agreement:agreement.id};x.status='evaluated';return
 }
 check(x.evaluation?.agreement===agreement.id&&x.evaluation.track===f.track,'Evaluate current track')
 if(type==='accept'||type==='approvePoint'){
  check(x.status==='evaluated'&&x.pointOut===(type==='approvePoint')&&e.ack===true,'Wrong or duplicate acknowledgement')
  if(x.pointOut){
   check(!outstanding(f).some(n=>n.transfer===id),'Missing point-out advisory')
   check(!conflicts(s,f.id).length,'Unresolved point-out traffic')
  }
  x.status=x.pointOut?'approved':'accepted';x.accepted=t;return
 }
 check(type==='commit'&&!x.pointOut&&x.status==='accepted'&&x.revision===f.revision,'Acceptance required')
 const c=x.conditions
 check((['time','fix','altitudeFt'].some(k=>k in c)||c.entry===true||c.radioHandoff===true)&&
  Object.keys(c).every(k=>['time','fix','altitudeFt','entry','radioHandoff'].includes(k)),'Unknown transfer conditions')
 if(c.radioHandoff)check(agreement.radioHandoff===true&&f.radio===x.to&&f.frequency,'Radio handoff agreement required')
 if('time' in c)check(Number.isFinite(c.time)&&t>=c.time,'Agreed time')
 if('fix' in c)check(named(c.fix)&&c.fix===f.fix,'Agreed fix')
 if('altitudeFt' in c)check(Number.isFinite(c.altitudeFt)&&c.altitudeFt===f.observed[3],'Agreed altitude')
 check(f.entry===x.to||agreement.early===true&&!c.entry,'Entry evidence required')
 check(Array.isArray(f.affected)&&f.affected.every(r=>r===x.from||r===x.to||x.coordinated.includes(r)),'Affected sectors')
 check(f.rules==='IFR'&&f.service==='radar'&&f.regime==='domestic'&&f.reference==='standard'&&
  f.wake?.applicable===false&&['approved','negative','degraded'].includes(f.rvsm),'Unknown service or capability')
 check(Array.isArray(f.conflicts)&&!f.conflicts.length&&!conflicts(s,f.id).length,'Residual or unknown traffic')
 check(!outstanding(f).some(n=>n.transfer===id||!n.transfer),'Undelivered notification')
 check(f.radio!==null&&(f.radio===x.to||agreement.independentRadio===true),'Missing contact')
 check(!prerequisites(f,t).length&&!f.discrepancy,'Review changed conditions')
 check(!f.TCAS&&!f.TAWS&&!f.readbackError&&!f.malfunction&&!f.emergency&&!f.alertOpen,'Simulator review required')
 f.owner=x.to;f.version++;delete f.pending;x.status='committed';x.effective=t
 for(const p of Object.values(s.transfers))if(p.flight===f.id&&open(p)){
  p.status='superseded'
  for(const n of outstanding(f))if(n.transfer===p.id)n.superseded=true
 }
}
const reports=['inferred','filed','request','advisory','assistance','malfunction','rvsm','fuelEstimate','delay','minimumFuel','emergency','TCAS','TAWS','vector','weather','priority','beacon','formation','overdue','wakeCaution','traffic','supervisor']
function reduce(s,e,config){
 const {type,flight:id,time:t,source,recipient,value}=e
 if(type==='plan'){
  for(const [key,path] of Object.entries(e.paths)){
   const flight=s.flights[key]
   flight.trial=path;flight.probeUntil=t
   flight.history.push({id:e.id,time:t,type,source,value:path})
  }
  return
 }
 if(roleEvents.includes(type)){
  check(Object.hasOwn(s.roles,source),'Unknown position')
  return relief(s,e)
 }
 check(named(id),'Invalid flight ID')
 if(type==='register'){
  check(!s.flights[id]&&(named(e.owner)&&Object.hasOwn(s.roles,e.owner)&&!e.exception||['unassigned','external','advisory'].includes(e.exception)&&!e.owner),'Unknown owner')
  s.flights[id]={id,owner:e.owner??null,exception:e.exception,version:1,revision:0,radio:null,notices:[],origins:{},history:[]}
  return
 }
 const f=s.flights[id]
 check(f,'Flight required')
 if(type==='delivery'){
  const n=f.notices.find(n=>n.id===e.notice)
  check(n&&!n.delivered&&!n.superseded&&n.source===source&&n.recipient===recipient,'Stale or misaddressed delivery')
  n.delivered=true;n.atDelivery=t;return
 }
 if(type==='alert'||type==='notify'){
  controlled(f,e)
  check(named(recipient)&&named(e.kind),'Unknown recipient or purpose')
  f.notices.push({id:e.id,kind:type==='alert'?'alert':e.kind,at:t,source,recipient,origin:e.id,delivered:false})
  if(type==='alert')f.alertOpen=true
  return
 }
 if(type==='resolved'){
  check(e.independent===true&&f.alertOpen&&!outstanding(f).some(n=>n.kind==='alert')&&usable(f,t)&&!conflicts(s,id).length,'Resolution evidence required')
  f.alertOpen=false;return
 }
 if(type==='observe'){
  const prevTrack=f.track
  check(Array.isArray(value)&&Number.isFinite(value[0])&&value[0]<=t&&(!f.observed||value[0]>f.observed[0]),'Stale observation')
  f.previous=f.observed;f.observed=value;f.track=e.track
  if(prevTrack&&prevTrack!==f.track){
   delete f.identification
   for(const x of Object.values(s.transfers))if(x.flight===id&&open(x))refresh(f,x,t)
  }
  f.entry=e.entry;f.fix=e.fix
  f.discrepancy=Number.isFinite(f.assigned?.altitudeFt)&&value[3]!==f.assigned.altitudeFt
  return
 }
 if(type==='identify'){
  controlled(f,e)
  check(e.method!=='address'&&named(e.method)&&e.evidence&&usable(f,t)&&e.track&&e.track===f.track&&e.until>t,'Identification evidence required')
  f.identification={method:e.method,track:e.track,until:e.until,evidence:e.evidence};return
 }
 if(type==='identificationLost'){
  delete f.identification
  for(const x of Object.values(s.transfers))if(x.flight===id&&open(x))refresh(f,x,t)
  return
 }
 if(type==='sensor'){
  f.sensor=value
  if(!usable(f,t)){
   delete f.identification
   for(const x of Object.values(s.transfers))if(x.flight===id&&open(x))refresh(f,x,t)
  }
  return
 }
 if(type==='radio'||type==='lost'||type==='frequency'){
  check(Object.hasOwn(s.roles,source)&&recipient===id,'Invalid radio address')
  if(type==='frequency'){
   controlled(f,e);check(named(value)||Number.isFinite(value),'Missing frequency')
   f.frequency=value
  }
  else f.radio=type==='lost'?null:source
  if(type==='lost'&&f.pending){
   const x=s.transfers[f.pending]
   refresh(f,x,t);x.status='failedContact'
  }
  return
 }
 if(type==='readback'){
  check(source===id&&recipient===f.owner&&f.issued&&e.revision===f.issued.revision,'Stale readback')
  f.readback=value;f.readbackError=value!==f.issued.text
  for(const x of Object.values(s.transfers))if(x.flight===id&&open(x))refresh(f,x,t)
  return
 }
 if(type==='context'){
  controlled(f,e)
  for(const k of ['affected','conflicts','rules','service','regime','reference','wake','restrictions','terrain','recovery','limits','probeUntil','authorization','noticeReview','urgent','reportDue','reportReceived','release','hold','approach','speed','pressure','pressureRequired','annotation','deviation','route','aids'])
   if(Object.hasOwn(e,k))f[k]=e[k]
 }else if(type==='issue'||type==='withdraw'){
  // Scenario evidence of an issued message is distinct from a proposed trial.
  const pending=s.transfers[f.pending]
  if(pending)check(pending.coordinated.includes(pending.to),'Receiving approval required before change')
  check(!f.TCAS&&!f.TAWS&&Array.isArray(e.affected)&&e.affected.every(r=>r===f.owner||
   (s.roles[r]&&e.coordination?.some(c=>c.position===r&&c.revision===f.revision&&c.ack===true&&current(c,t)))),'Missing clearance coordination')
  controlled(f,e)
  check(e.revision===f.revision&&named(e.text),'Stale clearance')
  f.assigned=type==='withdraw'?null:value
  f.issued={text:e.text,revision:f.revision+1,issuer:source,time:t}
  f.readback=null;f.readbackError=type==='issue'
  f.affected=e.affected
  f.discrepancy=Number.isFinite(f.assigned?.altitudeFt)&&f.observed?.[3]!==f.assigned.altitudeFt
 }else if(reports.includes(type)){
  if(['minimumFuel','emergency','TCAS','TAWS'].includes(type)){
   check(source===id&&typeof value==='boolean','Explicit crew report required')
   if(['TCAS','TAWS'].includes(type)&&!value)check(f[type]&&
    (Number.isFinite(f.assigned?.altitudeFt)&&f.observed?.[3]===f.assigned.altitudeFt||
     (e.completed||e.alternateExecuted)&&e.separationObserved===true)&&usable(f,t),'Recovery evidence required')
  }
  if(type==='rvsm')check(['approved','negative','degraded','unknown'].includes(value),'Unknown RVSM state')
  if(type==='emergency'&&!value)delete f.priority
  if(type==='priority')check(f.emergency&&e.evidence&&e.reviewed,'Priority review required')
  if(type==='formation')check(value===null||value?.members?.includes(id)&&value.extentNM>0&&e.confirmed,'Unconfirmed formation')
  f[type]=value
  if(type==='delay'&&f.minimumFuel&&value>0)f.delayReview=true
  if(type==='minimumFuel')f.delayReview=value&&f.delay>0
  if(['advisory','malfunction','weather','emergency'].includes(type)){
   for(const role of new Set([...(f.affected||[]),...(e.recipients||[])])){
    if(role===f.owner||s.transfers[f.pending]?.to===role)continue
    check(Object.hasOwn(s.roles,role),'Unknown advisory recipient')
    f.notices.push({id:e.id+'/'+role,kind:type,source:f.owner,recipient:role,origin:e.id,at:t,delivered:false})
   }
  }
  if(type==='malfunction'&&value?.surveillance)delete f.identification
 }else return transfer(s,f,e,config)
 f.history.push({id:e.id,time:t,source,type,value,revision:f.revision+1})
 f.origins[type]=e.id;f.revision++
 for(const x of Object.values(s.transfers))if(x.flight===id&&open(x))refresh(f,x,t)
}
export class Ledger{
 #config;#state;#log=[];#ids=new Set();#clock=0
 constructor(config){
  this.#config=freeze(structuredClone(config))
  this.#state=this.#initial()
 }
 #initial(){
  return {unsupported:(this.#config.requires||[]).filter(id=>scope(id)==='unsupported'),profile:profile(this.#config.date),time:0,sequence:0,roles:structuredClone(this.#config.roles),flights:{},transfers:{}}
 }
 get log(){return this.#log.slice()}
 advance(t){
  check(Number.isFinite(t)&&t>=this.#clock&&t<86400,'Backdated clock')
  this.#clock=t
 }
 snapshot(t=this.#clock){
  check(Number.isFinite(t)&&t>=0,'Invalid clock')
  const s=t>=this.#state.time?structuredClone(this.#state):this.#initial()
  if(t<this.#state.time)for(const e of this.#log){
   if(e.time>t)break
   s.time=e.time;s.sequence=e.sequence;reduce(s,e,this.#config)
  }
  s.time=t
  for(const f of Object.values(s.flights))f.review=prerequisites(f,t)
  return freeze(s)
 }
 commit(trial,time){
  const s=this.snapshot(time)
  check(trial.time===time&&trial.stamp===JSON.stringify(s),'Stale trial')
  const paths=checkTrial(s,trial.actions)
  return this.append({id:'trial-'+(this.#state.sequence+1),time:trial.time,type:'plan',source:trial.origin,paths},trialKey)
 }
 append(input,key){
  check(input.type!=='plan'||key===trialKey,'Unverified trial')
  const e=structuredClone(input),s=structuredClone(this.#state)
  if(e.type==='delivery'&&s.flights[e.flight]){
   const notice=s.flights[e.flight].notices.find(n=>n.id===e.notice)
   e.transferId=notice?.transfer??null
   if(e.transferId&&e.version!=null)check(e.version===s.transfers[e.transferId]?.version,'Stale delivery')
  }
  check(named(e.id)&&named(e.source)&&!this.#ids.has(e.id),'Duplicate or missing event')
  check(Number.isFinite(e.time)&&e.time>=this.#clock&&e.time<86400&&(!('effective' in e)||e.effective===e.time),'Backdated event')
  if(e.type==='initiate'||e.type==='pointOut')check(e.version==null||e.version===1,'Stale initiation')
  e.effective=s.time=e.time;e.sequence=++s.sequence;e.channel=channels[e.type]||'coordination'
  e.reason??=e.type;e.ack??=null;e.transferId??=null;e.recipient??=null
  reduce(s,e,this.#config)
  e.version??=s.transfers[e.transferId]?.version??s.flights[e.flight]?.version??s.sequence
  this.#log.push(freeze(e));this.#ids.add(e.id);this.#state=s;this.#clock=e.time
  return e
 }
 batch(events){
  return [...events].sort((a,b)=>a.time-b.time||priority(a)-priority(b)).map(e=>this.append(e))
 }
}
