import fs from 'node:fs'
import path from 'node:path'

// Compare stable segment IDs. The segment-level CSV is the denominator.
// For airport views only, count a local-to-local flight at both endpoints.
export function recovery(flights,original,current,directory){
 const counts=new Map(),segments=[]
 const group=(airport,phase,reason,change)=>{
  const key=[airport,phase,reason].join('|')
  if(!counts.has(key))counts.set(key,{airport,phase,reason,n:0,changed:0})
  const row=counts.get(key)
  row.n++
  if(change)row.changed++
 }
 for(const f of flights){
  const before=original.fallback[f.id],after=current.fallback[f.id]
  if(!before&&!after)continue
  const {from,to}=f.coverage
  segments.push([f.id,from,to,before||'Scheduled',after||'Scheduled'])
  for(const field of new Set(['All',from,to])){
   if(field==='ZTL')continue
   if(before)group(field,'Standalone',before,!after)
   if(after)group(field,'Revised',after,!before)
  }
 }
 const sorted=[...counts.values()].sort((a,b)=>a.airport.localeCompare(b.airport)||b.phase.localeCompare(a.phase)||b.n-a.n)
 for(const field of ['All','KATL','KCLT']){
  for(const phase of ['Standalone','Revised']){
   const rows=sorted.filter(r=>r.airport===field&&r.phase===phase)
   console.log(field,phase,rows.reduce((n,r)=>n+r.n,0),'changed',rows.reduce((n,r)=>n+r.changed,0))
  }
 }
 if(directory){
  function csv(name,rows){
   const quote=v=>'"'+String(v).replaceAll('"','""')+'"'
   fs.writeFileSync(path.join(directory,name+'.csv'),rows.map(r=>r.map(quote).join(',')).join('\r\n')+'\r\n')
  }
  csv('Atlanta-fallbacks-by-airport',[['Airport','Schedule','Reason','Retained segments','Recovered from standalone','New fallback'],
   ...sorted.map(r=>[r.airport,r.phase,r.reason,r.n,r.phase==='Standalone'?r.changed:'',r.phase==='Revised'?r.changed:''])])
  csv('Atlanta-fallback-segments',[['Segment ID','From','To','Standalone','Revised'],...segments])
 }
}
