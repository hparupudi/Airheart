import {artccWindows,inWindows} from './artcc.js'
import {centerPolicy,defaultMode} from './center-policy.js'
import {usesAtlanta} from './geography.js'
import {steps,retimings,localProfile} from './fleet-profiles.js'
import {conflictDelta} from './conflict-delta.js'
import {guardPlan,guardRevision} from './guard.js'
import {legacyOnly} from './scope.js'
// Off by default. A review operates on a private copy of the deterministic
// simulation. No display leg, archive samples, forecasts or controller logs.
import {sample} from './sample.js'
import {evaluate} from './benchmark.js'

// The runway schedule, crossings and taxi paths are a single reservation.
const adjustable=f=>!!f.fleet.path&&!f.terminal
export const identity=e=>'fleet-ztl-20261113-v1-'+e.ids.join('-')+'-'+Math.round(e.t*1000)
const order=(a,b)=>b.rank-a.rank||a.slant-b.slant
const key=floor=>'terminal/'+floor+'/sim'
export const limit=10
// A saved selection must never be applied under a different separation model.
const storeKey=(provider,mode=defaultMode)=>'flight-lab/ztl/atlanta-review/v2/'+mode+'/'+provider
export function queue(events,flights,n){
 if(!Number.isInteger(n)||n<1||n>limit)throw Error('Invalid case limit')
 return events.filter(e=>e.ids.some(id=>adjustable(flights[id]))).sort(order).slice(0,n)
}

// Restrict release changes to local departures. For a direct route, allow a
// shallow temporary descent from level cruise without changing lateral timing.
function options(e,flights,expanded){
 const out=[]
 for(const [aircraft,id] of e.ids.entries()){
  const f=flights[id]
  if(!adjustable(f))continue
  if(f.coverage.from&&f.coverage.from!=='ZTL'){
   for(const shift of [30,-30,60,-60,90,-90,120,-120,180,-180,240,-240,300,-300]){
    const delay=f.fleet.delay+shift
    if(delay>=0&&delay<=300)out.push({aircraft,shiftSeconds:shift})
   }
  }
  if(expanded)for(const slowPct of [3,6,9,1,2])out.push({aircraft,slowPct})
  if(f.route.every(r=>r[4]==='DCT')&&e.t-f.sim[0][0]>180&&f.sim.at(-1)[0]-e.t>180&&sample(f.sim,e.t)?.[3]>=12000){
   for(const offset of [-1000,-2000])out.push({aircraft,offsetFt:offset})
  }
 }
 // Keep historical indices stable. A bulk menu can use sparse option
 // IDs after ranking. Interactive menus are limited to 32 compact entries.
 if(expanded!=='legacy'){
  const participants=e.ids.map(id=>flights[id])
  for(const edit of [...steps.map(stepFt=>({stepFt})),...retimings.map(retimeSec=>({retimeSec}))]){
   for(const [aircraft,f] of participants.entries()){
    if(!expanded&&out.length>=32)return out
    if(!adjustable(f)||!(sample(f.sim,e.t)?.[3]>=10000))continue
    const option={aircraft,...edit}
    if(expanded||candidate(e,option,flights))out.push(option)
   }
  }
 }
 return out
}
export function context(e,flights,expanded=false){
 return {caseId:identity(e),utcSeconds:e.t,slantFt:e.slant,limits:[e.h,e.v],
  aircraft:e.ids.map(id=>{
   const f=flights[id]
   return {fixed:!adjustable(f),states:[-120,-60,0,60,120].map(dt=>{
    const p=sample(f.sim,e.t+dt)
    return p?.[3]==null?null:p
   })}
  }),options:options(e,flights,expanded)}
}
// No provider can supply coordinates or unconstrained actions.
// Taper a slowdown to zero at both ends. Integrate each original distance
// with the revised endpoint speeds. Never move the entry or invent a hold.
function pace(rows,percent){
 const duration=rows.at(-1)[0]-rows[0][0]
 if(duration<60||![3,6,9,1,2].includes(percent))return
 const speeds=rows.map(r=>Math.max(25,r[4]*(1-percent/100*Math.min(1,(r[0]-rows[0][0])/120,(rows.at(-1)[0]-r[0])/120))))
 // Leave long intervals at the original speed to keep every gap within 100 s.
 for(let i=1;i<rows.length;i++)if(rows[i][0]-rows[i-1][0]>90){
  speeds[i]=rows[i][4];speeds[i-1]=rows[i-1][4]
 }
 // Preserve both terminal speeds and smooth the transition where the
 // existing profile already uses most of its acceleration allowance.
 function constrain(i,j){
  const dv=Math.abs(rows[i][0]-rows[j][0])*1.5
  speeds[i]=Math.min(rows[i][4],Math.max(speeds[i],speeds[j]-dv))
 }
 for(let i=1;i<rows.length;i++)constrain(i,i-1)
 for(let i=rows.length-2;i>=0;i--)constrain(i,i+1)
 let t=rows[0][0]
 return rows.map((row,i)=>{
  const p=row.slice(),q=rows[i-1]
  p[4]=speeds[i]
  if(q)t+=(row[0]-q[0])*(q[4]+row[4])/(speeds[i-1]+p[4])
  p[0]=t
  return p
 })
}
export function candidate(e,option,flights){
 const f=flights[e.ids[option.aircraft]]
 if(!f||!adjustable(f))return
 let path
 if(option.stepFt!=null||option.retimeSec!=null){
  path=localProfile(f.sim,e,option)
  if(!path)return
 }else if(option.slowPct){
  path=pace(f.sim,option.slowPct)
  if(!path||path.at(-1)[0]-f.sim.at(-1)[0]>300||path.at(-1)[0]-f.sim.at(-1)[0]<1)return
 }else if(option.shiftSeconds){
  const shift=option.shiftSeconds,delay=f.fleet.delay+shift
  if(f.coverage.from==='ZTL'||delay<0||delay>300)return
  path=f.sim.map(([t,...rest])=>[+(t+shift).toFixed(3),...rest])
 }else{
  if(!option.offsetFt||f.route.some(r=>r[4]!=='DCT'))return
  path=f.sim.map(p=>{
   const x=Math.abs(p[0]-e.t)/180
   if(x>=1)return p
   const q=p.slice()
   q[3]+=Math.round(option.offsetFt*(1+Math.cos(Math.PI*x))/2)
   return q
  })
  if(path[0]!==f.sim[0]||path.at(-1)!==f.sim.at(-1))return
 }
 const start=path[0][0],end=path.at(-1)[0]
 if(start<0||end>=86400||end>(f.until??86400)||(f.siblings||flights).some(g=>g!==f&&g.hex===f.hex&&g.sim[0][0]<end&&g.sim.at(-1)[0]>start))return
 for(let i=0;i<path.length;i++){
  const p=path[i],q=path[i-1]
  if(!p.every(Number.isFinite)||p[3]<0||p[4]<25||p[4]>685)return
  if(!q)continue
  const dt=p[0]-q[0],dz=p[3]-q[3]
  if(dt<=0||dt>100||Math.abs(dz)>45*dt+1||Math.abs(p[4]-q[4])>dt*1.5+.11)return
  const turn=Math.abs((p[5]-q[5]+540)%360-180)*Math.PI/180
  if(turn*q[4]*.514444>dt*9.81*Math.tan(35*Math.PI/180))return
  if(option.offsetFt&&(p!==f.sim[i]||q!==f.sim[i-1])){
   if(Math.min(p[3],q[3])<10000||f.sim[i][3]!==f.sim[i-1][3]||Math.abs(dz)>20*dt+1)return
  }
 }
 return {f,path}
}

// Only pairs containing the changed member can differ. Keep the exact
// benchmark's 10-second bin boundaries and 90-second episode merging.
async function neighbors(f,path,flights,airports,floor,scenario){
 const start=Math.floor(path[0][0]/10)*10,end=Math.ceil(path.at(-1)[0]/10)*10
 const entries=flights.filter(g=>g===f||g.sim[0][0]<end&&g.sim.at(-1)[0]>start)
  .map(g=>({...g,sim:g===f?path:g.sim,start,end}))
 return (await evaluate(entries,'sim',airports,{floor:floor||-Infinity,focus:f.id,scenario})).events
}
export function noHarm(before,after,target){
 return !conflictDelta(before,after,target)
}

export async function verify(e,reply,flights,airports,events,bulk,separationEvidence,separationPolicy=bulk?.policy){
 const reject=reason=>({status:'rejected',reason})
 if(!events[0].includes(e)||reply?.caseId!==identity(e))return reject('Stale case')
 if(Object.keys(reply).length!==2||!Number.isInteger(reply.choice))return reject('Invalid proposal')
 if(reply.choice===-1)return {status:'skipped',reason:'Abstained'}
 const option=options(e,flights,bulk?.legacy?'legacy':!!bulk)[reply.choice]
 if(!option)return reject('Option outside menu')
 const plan=candidate(e,option,flights)
 if(!plan)return reject('Endpoint, timing or profile constraint')
 const {f,path}=plan,updated={}
 for(const floor of [0,10000]){
  const prior=events[floor].filter(p=>p.ids.includes(f.id))
  const next=bulk&&(!floor||separationPolicy||bulk.indexed)?bulk.scan(f,path,floor||-Infinity):await neighbors(f,path,flights,airports,floor,separationPolicy)
  const reason=conflictDelta(prior,next,floor?null:e)
  if(reason)return reject(bulk?.legacy?'Target remains or another encounter worsens':reason)
  updated[floor]=events[floor].filter(p=>!p.ids.includes(f.id)).concat(next).sort(order)
 }
 const world={flights,separationEvidence,separationPolicy}
 // Quickly reject a failed buffer check, then independently verify
 // survivors against all overlapping tracks without the spatial index.
 if(bulk?.indexed&&!separationEvidence?.length){
  const guard=separationPolicy?.guard??'guard'
  const reason=conflictDelta(bulk.scan(f,f.sim,-Infinity,guard,true),bulk.scan(f,path,-Infinity,guard,true),e)
  if(reason)return reject(reason)
 }
 const unsafe=bulk?.legacy?guardPlan(world,f,path,path[0][0],path.at(-1)[0],e.ids):guardRevision(world,f,path,e)
 if(unsafe)return reject(unsafe)
 return {status:'accepted',reason:option.stepFt?'Local altitude '+option.stepFt+' ft':
  option.retimeSec?'Local time shift '+option.retimeSec+' s':option.slowPct?'Pace −'+option.slowPct+'%':option.shiftSeconds?'Release shift '+option.shiftSeconds+' s':'Temporary altitude '+option.offsetFt+' ft',f,path,updated}
}
export const mockProvider=async packet=>({caseId:packet.caseId,choice:0})
// Bind a saved menu index to the precise simulated states and options it
// referred to. A later run must still verify it against every current neighbor.
async function signature(packet){
 const data=new TextEncoder().encode(JSON.stringify(packet))
 const bytes=await crypto.subtle.digest('SHA-256',data)
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
}
export function saveReview(storage,run){
 const {provider,decisions}=run
 if(!['mock','luna'].includes(provider)||decisions.length>limit)throw Error('Invalid batch')
 storage.setItem(storeKey(provider,run.mode),JSON.stringify({provider,decisions:decisions.map(({caseId,choice,status,stamp})=>({caseId,choice,status,stamp}))}))
}
export function readReview(storage,provider,mode=defaultMode){
 const raw=storage.getItem(storeKey(provider,mode))
 if(!raw)return
 const run=JSON.parse(raw)
 if(run.provider!==provider||!Array.isArray(run.decisions)||!run.decisions.length||run.decisions.length>limit)throw Error('Invalid saved batch')
 return run.decisions
}
export async function review(world,{n,provider,propose,saved,progress=()=>{}}){
 legacyOnly(world)
 const {airports}=world
 // Always start with the packed deterministic paths, even after a prior run.
 const flights=world.flights.map(f=>({id:f.id,hex:f.hex,origin:f.origin,dest:f.dest,route:f.terminal?.route||f.fleet.route||f.route,
  coverage:f.coverage,fleet:f.fleet,terminal:f.terminal,sim:f.terminal?.path||f.fleet.path||f.sim}))
 const scans={},scenario=world.separationPolicy??centerPolicy(world)
 const scanKey=floor=>scenario.mode+'/'+floor+'/sim'
 const entries=flights.map(f=>({...f,start:0,end:86400}))
 for(const floor of [0,10000]){
  scans[scanKey(floor)]=await evaluate(entries,'sim',airports,{floor:floor||-Infinity,scenario,progress:async pct=>{
   progress('Scanning '+(floor?'≥ 10,000 ft':'all altitudes')+' · '+Math.round(100*pct)+'%')
   await new Promise(resolve=>setTimeout(resolve,0))
  }})
 }
 let events={0:scans[scanKey(0)].events,10000:scans[scanKey(10000)].events}
 const originalCount=events[0].length
 const cases=queue(events[0],flights,n),decisions=[],changed=new Map()
 if(saved&&saved.length!==cases.length)throw Error('Stale batch')
 for(const [i,e] of cases.entries()){
  const packet=context(e,flights),caseId=packet.caseId
  const stamp=await signature([scenario.mode,packet])
  if(saved&&(saved[i]?.caseId!==caseId||saved[i].stamp!==stamp))throw Error('Stale batch')
  progress('Checking '+(i+1)+' / '+cases.length)
  let result,choice=null
  if(!events[0].includes(e)||e.ids.some(id=>changed.has(id)))result={status:'skipped',reason:'Superseded'}
  else if(!packet.options.length)result={status:'skipped',reason:'No eligible maneuver'}
  else{
   if(!saved&&provider==='luna'&&usesAtlanta(airports)&&e.ids.every(id=>
    inWindows(artccWindows(flights[id],flights[id].sim,airports),e.t)))packet.artcc=true
   const reply=saved?{caseId,choice:saved[i].choice}:await propose(packet)
   result=await verify(e,reply,flights,airports,events,null,world.separationEvidence,scenario)
   if(reply?.caseId===caseId&&Number.isInteger(reply.choice)&&Object.keys(reply).length===2)choice=reply.choice
  }
  const {status,reason}=result
  if(saved&&saved[i].status!==status)throw Error('Saved decision no longer valid')
  decisions.push({caseId,choice,status,stamp,reason,ids:e.ids,t:e.t,changedId:result.f?.id})
  if(status==='accepted'){
   const {f,path}=result
   f.sim=path;changed.set(f.id,path);events=result.updated
  }
 }
 if(changed.size){
  const entries=flights.map(f=>({...f,start:0,end:86400}))
  for(const floor of [0,10000]){
   const result=await evaluate(entries,'sim',airports,{floor:floor||-Infinity,scenario,progress:async pct=>{
    progress('Rescanning '+(floor?'≥ 10,000 ft':'all altitudes')+' · '+Math.round(100*pct)+'%')
    await new Promise(resolve=>setTimeout(resolve,0))
   }})
   if(!noHarm(events[floor],result.events)||events[floor].length!==result.events.length)throw Error('Fleet audit mismatch')
   scans[scanKey(floor)]=result
  }
 }
 const count=status=>decisions.filter(d=>d.status===status).length
 const accepted=count('accepted'),rejected=count('rejected'),skipped=count('skipped')
 return {provider,mode:scenario.mode,decisions,changed,scans,accepted,rejected,skipped,reviewed:accepted+rejected,
  net:scans[scanKey(0)].events.length-originalCount}
}
export function installReview(world,run){
 legacyOnly(world)
 for(const f of world.flights){
  if(!adjustable(f))continue
  f.route=run?.study?.solver.get(f.id)?.route||f.fleet.route||[]
  f.sim=run?.changed.get(f.id)||f.fleet.path
  f.times[2]=f.sim[0][0];f.times[3]=f.sim.at(-1)[0]
  if(f.simStats)f.simStats[1]=Math.round(f.times[3]-f.times[2])
 }
 world.review=run
}

// A saved combined audit is valid only for the exact schedule and original
// report it checked. Keep earlier decisions visible without replaying stale paths.
export function combinedReview(world,run,check,reportHash){
 const {fleet,flights}=world
 if(!check?.reportHash||check.reportHash!==reportHash||check.terminalHash!==fleet.terminal.hash||
  run.sourceHash!==fleet.terminal.base||run.provider!=='luna'||!run.groups)throw Error('Stale audit')
 const changed=new Map(run.changed)
 if(changed.size!==run.accepted)throw Error('Incomplete saved run')
 const decisions=run.decisions.map(d=>{
  if(d.status!=='accepted')return d
  const id=d.changedId
  if(!changed.has(id)||!d.ids.includes(id))throw Error('Unmatched decision')
  if(!Object.hasOwn(check.excluded,id))return d
  changed.delete(id)
  return {...d,formerId:id,changedId:undefined,status:'archived',reason:d.reason+' · '+check.excluded[id]}
 })
 const archived=run.accepted-changed.size
 if(archived!==Object.keys(check.excluded).length||[...changed.keys()].some(id=>!adjustable(flights[id])))throw Error('Invalid schedule change')
 const scans={...fleet.scans,...check.scans}
 return {...run,changed,decisions,scans,archived,accepted:changed.size,
  net:scans[key(0)].events.length-fleet.scans[key(0)].events.length}
}
