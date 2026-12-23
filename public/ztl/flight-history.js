import {install} from './hybrid.js'
import {replayFeeds,stateAt} from './transfers.js'
import {decisionRows,describeDecision} from './fleet-decisions.js'

// Snapshot the original segment paths before the current planner replaces them.
export function archiveTracks(flights,airports,log,compiled){
 const archive={airports,flights:flights.map(f=>({...f,sim:f.sim.slice(),times:f.times.slice()})),log:log.map(r=>r.slice())}
 install(archive,compiled)
 return archive
}

export function history(world){
 const {flights,airports,log,fleet,review}=world
 const input=fleet?log.map(row=>Object.assign(row.slice(),{phase:'operation',source:'Plan'})):log
 const {instructions,coordination,navigation}=replayFeeds({flights,airports,log:input})
 const reviews=decisionRows(review).map(d=>Object.assign(
  [d.at,d.id,'Review','ZTL',describeDecision(d,flights,review.provider)],
  {phase:'review',participants:d.decision.ids,source:'Plan review'}))
 // One timeline drives the default feed, inspector and full flight log. The
 // coordination filter references the very same entries, including failures.
 const rows=[...coordination,...instructions,...navigation,...reviews].sort((a,b)=>a[0]-b[0])
 const byFlight=new Map()
 for(const row of rows){
  for(const id of row.participants||[row[1]]){
   if(!byFlight.has(id))byFlight.set(id,[])
   byFlight.get(id).push(row)
  }
 }
 return {flights,rows,byFlight,coordination}
}

export function matches(row,flights,{segment,query,kind,facility}){
 const primary=(!kind||kind===row[2])&&(!facility||facility===row[3])
 if(!primary&&(!row.other||(kind&&kind!==row.other[0])||(facility&&facility!==row.other[1])))return false
 const ids=row.participants||[row[1]]
 if(segment!=null)return ids.includes(segment)
 return !query||ids.some(id=>flights[id].search.includes(query))
}

const label=site=>!site?'Unassigned':site[0]==='ARTCC'?site[1]:site[1]+' '+site[0]
export function radioStatus(f,t,airports){
 if(!f)return 'Select a flight for control and radio status'
 const event=stateAt(f,t,airports)
 return f.call+' · '+(event?'Control '+label(event.control)+' · Radio '+label(event.radio):'Outside track time')
}
export function speaker(row){
 if(row.phase==='guidance')return 'Route'
 return row.speaker||row.source?.split(' · ')[0]||'Record'
}
