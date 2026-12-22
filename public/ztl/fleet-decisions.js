// The review is in verifier priority order. Only the view uses encounter UTC.
// Keep these separate from the planner log and Replay's indexed controller cases.
export function decisionRows(run){
 return (run?.decisions||[]).map(decision=>{
  const {ids,t,changedId,status}=decision
  const id=changedId??decision.formerId??ids[0]
  return {at:t,id,other:ids.find(i=>i!==id),decision,
   result:status==='accepted'?'applied':status}
 }).sort((a,b)=>a.at-b.at)
}

export function matchDecisions(rows,flights,result,query){
 const term=query.trim().toUpperCase()
 return rows.filter(row=>(result==='all'||row.result===result)&&
  (!term||row.decision.ids.some(id=>flights[id].search.includes(term))))
}

export const decisionLabel=result=>({applied:'Applied',rejected:'Rejected',skipped:'Skipped',archived:'Archived'})[result]

export function describeDecision(row,flights,provider){
 const label=decisionLabel(row.result)
 return [provider==='mock'?'Mock':'Luna',label,flights[row.id].call+' / '+flights[row.other].call,row.decision.reason].join(' · ')
}
