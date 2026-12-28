// Retrospective planning pass, separate from the evidence and scenario counts.
// Only a pre-coordinated, bounded maneuver with an exact rejoin can be tried.
import {makePlan} from './maneuver.js'
import {checkPlan} from './check-plan.js'
import {sample} from './sample.js'
import {sectorAt} from './sector-map.js'

function rejectPath(f,p,world,option){
 if(!p.ok)return p.reason
 if(p.at<option.since)return 'Outside owner window'
 for(const limit of f.terminal?.limits||[]){
  if(limit.t<p.at||limit.t>p.end)continue
  const alt=sample(p.path,limit.t)?.[3]
  if(!Number.isFinite(alt)||limit.min!=null&&alt<limit.min||limit.max!=null&&alt>limit.max)return 'Procedure limit'
 }
 // Do not authorize any sector change, runway edit, or surface retiming.
 const proposed={...f,sim:p.path}
 for(const point of p.path){
  if(point[0]<p.at||point[0]>p.end)continue
  if(point[3]<5000||point[3]>45000)return 'Outside altitude envelope'
  if(sectorAt(proposed,point,world)!==option.position||
      sectorAt(f,sample(f.sim,point[0]),world)!==option.position)return 'Needs another position'
 }
}
export function sectorTrials(replay,world){
 const edits=[],rejections={},busy=new Set()
 const reject=reason=>{rejections[reason]=(rejections[reason]||0)+1}
 const cases=replay.rows.filter(r=>r.sector?.options?.length).sort((a,b)=>a.event.start-b.event.start)
 for(const row of cases){
  const e=row.event
  if(e.ids.some(id=>busy.has(id))||e.issues.length){reject('Stale pair or unsupported');continue}
  const encounter={...e,t:Math.floor(e.start),type:'air'}
  let accepted=false
  for(const o of row.sector.options){
   const f=world.flights[o.id]
   if(f.simSource!=='model'||!Number.isFinite(o.since))continue
   const offsets=o.intent==='expedite climb'?[1000,2000]:o.intent==='adjust descent'?[-1000,1000,-2000,2000]:[1000,-1000,2000,-2000,3000,-3000]
   for(const altitudeFt of offsets){
    const leadSec=Math.abs(altitudeFt)>2000?150:100
    const durationSec=2*leadSec+Math.ceil(e.end-encounter.t)
    const trial=makePlan(encounter,o.id,{altitudeFt,leadSec,durationSec},world)
    const reason=rejectPath(f,trial,world,o)
    if(reason){reject(reason);continue}
    const verdict=checkPlan(trial,encounter,world)
    if(!verdict.ok){reject(verdict.reason);continue}
    f.sim=trial.path
    for(const id of e.ids)busy.add(id)
    edits.push({id:o.id,pair:e.ids,position:o.position,at:trial.at,end:trial.end,altitudeFt,
     coordinated:row.sector.posts,encounter:e.t})
    accepted=true
    break
   }
   if(accepted)break
  }
 }
 return {edits,rejections,cases:cases.length}
}
