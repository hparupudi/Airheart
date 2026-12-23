import {authority as policy} from './authority.js'
// The worker and browser replay the same transaction. Case timestamps stay
// anchored to the original scan. Only operational messages follow a retimed path.
export function revised(row,plan){
 if(row[1]!==plan.id||row.caseId!=null)return row
 const next=row.slice()
 const landing=plan.effect==='goAround'&&row[2]==='Tower'&&row[4].startsWith('Cleared to land')&&row[0]+65>plan.at
 if(plan.shift&&(row[0]>=plan.messageAt||landing)){
  const t=row[0],span=plan.until-plan.at
  if(plan.effect==='pace'&&t<plan.until){
   // Invert the eased retiming function used for the trajectory.
   const duration=span+plan.shift
   let lo=0,hi=1
   for(let i=0;i<36;i++){
    const x=(lo+hi)/2
    if(duration*x-plan.shift*x*x*(3-2*x)<t-plan.at)lo=x
    else hi=x
   }
   next[0]=plan.at+duration*(lo+hi)/2
  }else next[0]=t+plan.shift*(span?Math.min(1,Math.max(0,(t-plan.at)/span)):1)
 }
 if(plan.rename&&row[3]===plan.site){
  next[4]=next[4].replace(/runway (\d{1,2}[LRC]?)/i,(match,name)=>name===plan.rename.old?'runway '+plan.rename.name:match)
 }
 return next
}
export function commit(plans,world){
 if(new Set(plans.map(p=>p.id)).size!==plans.length)throw new RangeError('Duplicate aircraft')
 for(const p of plans){
  const denied=policy(p,world)
  if(denied||!world.flights[p.id].times)throw new RangeError(denied||'Unknown flight timing')
 }
 for(const p of plans){
  const f=world.flights[p.id]
  f.sim=p.path;f.times[3]=p.path.at(-1)[0];f.changed=true
  ;(f.windows??=[]).push([p.at,p.end])
  if(p.shift||p.rename)for(const r of world.log){
   const next=revised(r,p)
   r[0]=next[0];r[4]=next[4]
  }
  const event=[p.at,p.id,p.kind,p.site,p.label]
  event.maneuver=p.maneuver;event.end=p.until;event.recoveryAt=p.recoveryAt
  event.source='LLM'
  world.log.push(event)
 }
}
