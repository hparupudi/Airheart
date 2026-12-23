import {useAtlantaAirspace} from '../public/ztl/geography.js'
import {restoreStops} from '../public/ztl/motion.js'
import fs from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {detect,owner,active} from '../public/ztl/traffic.js'
import {solve} from '../public/ztl/solver.js'
import {applyPlan} from '../public/ztl/maneuver.js'
const root=new URL('../public/ztl/',import.meta.url)
const read=name=>JSON.parse(gunzipSync(fs.readFileSync(new URL(name+'.json',root))))
const world=read('region'),{flights,log,airports}=world
for(let i=0;i*500<flights.length;i++)read('paths'+i).forEach(([real,sim],j)=>Object.assign(flights[500*i+j],{real,sim}))
restoreStops(world)
useAtlantaAirspace(airports)
const stats=arr=>Object.fromEntries(['air','surface','runway'].map(type=>[type,arr.filter(e=>e.type===type).length]))
const events=detect(flights,log),plans=[],cases=[]
console.log('initial',stats(events))
let after=events
for(let pass=0;pass<5;pass++){
 const prev=plans.length
 cases.length=0
 for(const e of after){
  const decision=solve(e,world)
  if(decision.clear)continue
  if(decision.plan){
   const p=decision.plan
   applyPlan(p,world)
   plans.push({...p,type:e.type,path:p.delay?p.path:p.path.filter(r=>r[0]>=p.at&&r[0]<=p.end)})
   continue
  }
  const assignment=e.type==='runway'?['Tower',e.site]:e.ids.map(id=>owner(flights[id],e.t,airports)).find(Boolean)
  if(!assignment)continue
  const [kind,site]=assignment
  cases.push({...e,kind,site,failed:decision.failed,tried:decision.tried,key:cases.length})
 }
 if(prev===plans.length)break
 if(pass===4)throw Error('Nonconvergent deterministic pass')
 after=detect(flights,log)
 console.log('plans',stats(plans),'remaining',stats(after))
}
const report={initial:stats(events),plans:stats(plans),remaining:stats(after),queued:stats(cases)}
console.log(report)
fs.writeFileSync(new URL('hybrid.json',root),JSON.stringify({report,plans,cases}))
