// Generate one independent perturbation of the entire scheduled day, then reset for each decision.
import {setup,modes,packed,scan,wire,verify,identity,candidate,counts,centerResults} from './world.mjs'
import fs from 'node:fs'
import {gzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {guardCandidates} from './neighbors.mjs'
import {restoreIndependent} from './independent.mjs'
import {root} from './world.mjs'
const {context}=await import(new URL('public/ztl/fleet-review.js',root))
const [mode,seedText,file,graph,maxText]=process.argv.slice(2)
const seed=Number(seedText),limit=Number(maxText||'Infinity')
assert(Number.isSafeInteger(seed)&&file&&limit>0)
let state=seed>>>0
function random(){
 state=(Math.imul(state,1664525)+1013904223)>>>0
 return state/4294967296
}
const start=Date.now(),time=()=>Math.round((Date.now()-start)/100)/10
const world=setup(mode),{flights,airports}=world
// Hold out every review aircraft (including other segments of that address), across both profiles.
const held=new Set(modes.flatMap(k=>packed(k).review.flatMap(e=>e.ids.map(id=>flights[id].hex))))
const provenance=await restoreIndependent(world,graph)
const changed=new Map()
for(const f of flights){
 if(!f.demand||held.has(f.hex))continue
 const slowPct=[1,2,3,6,9][Math.floor(random()*5)]
 const e={ids:[f.id]}
 let edit={slowPct},trial
 if(seed>=131128){
  const u=random()
  if(u<.35&&f.coverage.from&&f.coverage.from!=='ZTL'){
   const shiftSeconds=[30,60,90,120,180,240,300][Math.floor(random()*7)]
   edit={shiftSeconds:f.fleet.delay+shiftSeconds<=300?shiftSeconds:-shiftSeconds}
  }else if(u<.62){
   const t=f.sim[0][0]+(.2+.6*random())*(f.sim.at(-1)[0]-f.sim[0][0])
   Object.assign(e,{t,start:t-90,end:t+90})
   edit={stepFt:[-3000,-2000,-1000,1000,2000,3000][Math.floor(random()*6)]}
  }
  trial=candidate(e,{aircraft:0,...edit},flights)
 }
 if(!trial){
  edit={slowPct}
  trial=candidate(e,{aircraft:0,...edit},flights)
 }
 if(!trial)continue
 f.sim=trial.path
 if(edit.shiftSeconds)f.fleet={...f.fleet,delay:f.fleet.delay+edit.shiftSeconds}
 changed.set(f.id,edit)
}
console.log('Perturbed',mode,seed,changed.size,'of',flights.length,time())
const {base,before,index,tasks,itemFor}=await scan(world)
const eligible=tasks.filter(({e})=>e.ids.some(id=>changed.has(id))&&!e.ids.some(id=>held.has(flights[id].hex)))
console.log('Eligible',eligible.length,counts(before),time())
const library={},rows=[],narrow=guardCandidates(flights)
// Pseudonymous segment groups share one index per airframe across seeds and modes.
const groups=new Map(flights.map(f=>[f.hex,f.id]))
let tried=0,accepted=0
for(const task of eligible){
 const {e,high,center}=task,item=itemFor(task)
 if(!item)continue
 const outcomes=[],opts=context(e,flights,true).options
 for(const choice of [-1,...item.menu.map(m=>m[0])]){
  const reply={caseId:identity(e),choice}
  const view=choice===-1?flights:narrow(candidate(e,opts[choice],flights).path)
  const r=await verify(e,reply,view,airports,base,index)
  if(rows.length%40===0){
   const check=await verify(e,reply,flights,airports,base,index)
   assert.deepEqual([r.status,r.reason],[check.status,check.reason])
  }
  outcomes.push([choice,r.status,r.reason])
  tried++
  accepted+=Number(r.status==='accepted')
 }
 rows.push({groups:e.ids.map(id=>groups.get(flights[id].hex)),edits:e.ids.map(id=>changed.get(id)??null),
  high,artcc:center,packet:wire(item,library),outcomes})
 if(rows.length%50===0||rows.length===1)console.log('Scored',rows.length,tried,accepted,time())
 if(rows.length>=limit)break
}
const meta={mode,seed,provenance,schedule:centerResults.schedule,flights:flights.length,perturbed:changed.size,
 heldAircraft:held.size,eligible:eligible.length,scopes:counts(before)}
fs.writeFileSync(file,gzipSync(JSON.stringify({meta,rows,library})))
console.log('Saved',file,rows.length,tried,accepted,time())
