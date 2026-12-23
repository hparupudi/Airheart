// Evaluation consumes the sealed decision and a separate reference branch.
// Never feed a branch, its score or its future samples back to packet().
import {compare} from './probe.js'
export function evaluateDecision(snapshot,reference,changed){
 const ids=Object.keys(snapshot.flights),out={pairs:0,unknown:0,verifiedResolutions:0,newConflicts:0,remaining:0}
 for(const [i,id] of ids.entries())for(const other of ids.slice(i+1)){
  const a=snapshot.flights[id],b=snapshot.flights[other]
  const assess=paths=>{
   const x=paths[id]??reference[id],y=paths[other]??reference[other]
   if(![x,y].every(p=>p?.[0]?.[0]===snapshot.time&&p.at(-1)[0]===snapshot.time+120))return 'unknown'
   return compare(a,b,x,y)
  }
  const before=assess({}),after=assess(changed)
  out.pairs++
  if([before,after].includes('unknown'))out.unknown++
  else if(before==='proximity'&&after==='clear')out.verifiedResolutions++
  else if(before==='clear'&&after==='proximity')out.newConflicts++
  else if(after==='proximity')out.remaining++
 }
 return out
}
export function report(cohort,s,decision,score,runtimeMs){
 const transfers=Object.values(s.transfers),flights=Object.values(s.flights)
 const pending=transfers.filter(x=>['pending','failedContact','accepted','evaluated'].includes(x.status))
 return {cohort,date:s.profile.date,time:s.time,edition:s.profile.edition,flights:flights.length,
  disposition:decision.disposition,modelCalls:decision.calls,proposals:Number(!!decision.trial),
  appliedPlans:flights.filter(f=>f.trial).length,...score,
  missedNotifications:flights.flatMap(f=>f.notices).filter(n=>!n.delivered&&!n.superseded).length,
  pendingTransfers:pending.length,staleTransfers:pending.filter(x=>x.expires<=s.time).length,
  committedTransfers:transfers.filter(x=>x.status==='committed').length,
  ownershipGaps:flights.filter(f=>!f.owner&&f.exception==='unassigned').length,
  surface:'unassessed',runtimeMs:Math.round(runtimeMs)}
}
