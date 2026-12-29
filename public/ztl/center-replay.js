import {centerResults} from './center-results.js'
import {matchEpisodes,worsened} from './conflict-delta.js'
import {sample} from './sample.js'

export const studyScopes={artcc:'ZTL ARTCC',high:'Above 10,000 ft'}
export const filters={existing:'Existing after Luna',solver:'Resolved by solver',luna:'Resolved by Luna',
 changes:'New or worsened',original:'All original conflicts'}

// Each transition consumes an overlapping prior episode at most once, using
// the same pair, interval and severity rules as independent verification.
export function traceEpisodes(initial,deterministic,combined){
 const rows=initial.map(e=>({initial:e}))
 let previous=new Map(rows.map(row=>[row.initial,row]))
 for(const [stage,events] of [['deterministic',deterministic],['combined',combined]]){
  const match=matchEpisodes([...previous.keys()]),next=new Map()
  for(const hit of events){
   const prior=match(hit)
   const row=prior?previous.get(prior):{}
   if(!prior)rows.push(row)
   row[stage]=hit
   if(!prior||worsened(prior,hit)){
    row.change=prior?'Worsened':'New'
    row.stage=stage
   }
   next.set(hit,row)
  }
  previous=next
 }
 const groups={existing:[],solver:[],luna:[],changes:[],original:[]}
 for(const row of rows){
  const {initial,deterministic,combined,stage}=row
  row.status=combined?'existing':deterministic?'luna':'solver'
  const add=(k,event)=>groups[k].push({row,event})
  add(row.status,combined||deterministic||initial)
  if(initial)add('original',initial)
  if(stage)add('changes',row[stage])
 }
 for(const list of Object.values(groups))list.sort((a,b)=>a.event.t-b.event.t)
 return groups
}

export function studyRun(world,base,plan,mode){
 const {schedule,plans}=centerResults
 if(!plans[mode]||mode!==plan.key||world.fleet.terminal.hash!==schedule||base.schedule!==schedule||plan.schedule!==schedule)
  throw Error('Benchmark schedule mismatch')
 const solver=new Map(plan.solver),initial=new Map(base.paths),luna=new Map(plan.luna)
 const decisions=plan.review,accepted=decisions.filter(d=>d.status==='accepted')
 const changed=new Map([...solver].map(([id,p])=>[id,p.path]))
 for(const [id,path] of luna)changed.set(id,path)
 if(accepted.length!==luna.size||accepted.some(d=>!luna.has(d.changedId)||!d.ids.includes(d.changedId))||
  [...changed.keys()].some(id=>!world.flights[id]?.fleet.path||world.flights[id].terminal))throw Error('Invalid study revision')
 const study={solver,initial,luna,groups:{}}
 for(const key of Object.keys(studyScopes)){
  const scans={initial:base.initial[mode][key],deterministic:plan.deterministic[key],combined:plan.combined[key]}
  for(const [stage,events] of Object.entries(scans)){
   if(events.length!==plans[mode][stage][key])throw Error('Stale study counts')
  }
  study.groups[key]=traceEpisodes(scans.initial,scans.deterministic,scans.combined)
 }
 return {provider:'luna',mode,changed,study,decisions,scans:{},accepted:accepted.length,
  rejected:decisions.filter(d=>d.status==='rejected').length,skipped:decisions.filter(d=>d.status==='skipped').length}
}
export function stagePath(study,f,stage){
 if(stage==='initial')return study.initial.get(f.id)||f.fleet.path||f.real
 if(stage==='combined'&&study.luna.has(f.id))return study.luna.get(f.id)
 return study.solver.get(f.id)?.path||f.terminal?.path||f.fleet.path||f.real
}
export function studyPair(world,event){
 const {study}=world.review
 return Object.fromEntries(['initial','deterministic','combined'].map(stage=>{
  const paths=event.ids.map(id=>stagePath(study,world.flights[id],stage))
  return [stage,{paths,points:paths.map(p=>sample(p,event.t))}]
 }))
}
