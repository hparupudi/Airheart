import {screen} from './screen.js'
import {checkPlan} from './check-plan.js'
import {commit} from './changes.js'
import {solve,describe} from './solver.js'
import {applyPlan} from './maneuver.js'
import {active} from './traffic.js'

// Local build artifacts contain only modified spans. Preserve every other
// original point and the order of earlier interventions.
export function install(world,compiled){
 const {plans,cases}=compiled
 for(const p of plans){
  const base=world.flights[p.id].sim
  const path=p.delay?p.path:[...base.filter(r=>r[0]<p.at),...p.path,...base.filter(r=>r[0]>p.end)]
  applyPlan({...p,path},world,true)
 }
 for(const e of cases){
  const event=[e.t,e.ids[0],e.kind,e.site,'Unresolved '+e.type+' proximity · '+e.ids.map(id=>world.flights[id].call).join(' / ')]
  event.caseId=e.key;event.participants=e.ids;event.source='Pending escalation'
  world.log.push(event)
 }
 world.log.sort((a,b)=>a[0]-b[0])
}
function localRecord(e,plan){
 const source='Local solver'
 const audit={key:e.key,at:e.t,id:plan.id,kind:e.kind,site:e.site,ok:true,source,
  label:plan.label,why:'Passed checks',reason:'Resolved on deterministic recheck',suggestion:''}
 return {audit,encounter:e,plan:{...plan,source}}
}
export function applyEntry(entry,world){
 const {audit,plan}=entry
 const row=world.log.find(r=>r.caseId===audit.key)
 if(!row||row.audit)throw Error('Saved run does not match the encounter list')
 if((entry.plans?.length||plan)&&(!audit.ok||audit.disposition&&audit.disposition!=='proposal'))throw Error('Unverified change')
 if(entry.plans?.length){
  if(!audit.ok)throw Error('Unverified change')
  if(entry.encounter)screen(entry.encounter,world,entry.plans)
  commit(entry.plans,world)
  row[4]='Screened encounter · '+audit.label
 }else if(plan){
  if(entry.encounter){
   const checked=checkPlan(plan,entry.encounter,world)
   if(!checked.ok)throw new RangeError(checked.reason)
  }
  applyPlan(plan,world)
  row[4]='Screened encounter · '+audit.label
 }else row[4]='Unresolved · '+audit.why
 row.audit=audit
}
export function groups(rows,from,cases,world){
 const list=[]
 for(const row of rows){
  if(row.caseId==null||row.audit||row[0]<from)continue
  const e=cases[row.caseId]
  if(!active(e,world.flights,world.log))continue
  list.push([e])
 }
 return list
}
// The server checks the compiled queue too. Re-screen after previously
// accepted changes, then send only failures, with no callsigns or tail IDs.
export function gate(events,world){
 const local=[],pending=[]
 for(const e of events){
  const trial=solve(e,world)
  if(trial.clear)continue
  if(trial.plan){
   const entry=localRecord(e,trial.plan)
   applyEntry(entry,world);local.push(entry)
  }else pending.push({...e,...trial})
 }
 return {local,pending}
}
export function payload(pending,world){
 return {kind:pending[0].kind,facility:pending[0].site,confirm:true,
  cases:pending.map((e,index)=>({index,key:e.key,...describe(e,world)}))}
}
