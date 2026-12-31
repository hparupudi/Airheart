// Generate one independent perturbation of the entire scheduled day, then interact with the live reservation index.
import {setup,modes,packed,scan,wire,verify,identity,candidate,counts,centerResults} from './world.mjs'
import fs from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {encode} from './policy.mjs'
import {centerPolicy,matchEpisodes,digest} from './world.mjs'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {guardCandidates} from './neighbors.mjs'
import {restoreIndependent} from './independent.mjs'
import {root} from './world.mjs'
const {context}=await import(new URL('public/ztl/fleet-review.js',root))
const [mode,seedText,file,graph]=process.argv.slice(2)
const seed=Number(seedText)
assert(Number.isSafeInteger(seed)&&file)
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
const original=flights.map(f=>f.sim)
const {sample}=await import(new URL('public/ztl/sample.js',root))
const saved=JSON.parse(gunzipSync(fs.readFileSync(new URL('data/center-20261113-v4/'+mode+'.json.gz',root))))
assert.equal(saved.schedule,centerResults.schedule)
world.separationPolicy=centerPolicy(world,saved.evidence,mode)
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

const folder=join(file,mode)
fs.mkdirSync(folder,{recursive:true})
function publish(name,data){
 const path=join(folder,name+'.json')
 fs.writeFileSync(path+'.tmp',JSON.stringify(data))
 fs.renameSync(path+'.tmp',path)
}
const queue=[]
for(const task of tasks){
 const {e}=task
 if(e.ids.some(id=>held.has(flights[id].hex)))continue
 // Require an actual change within the observation, not just an edit elsewhere on the route.
 if(!e.ids.some(id=>changed.has(id)&&[-120,-60,0,60,120].some(dt=>{
  const p=sample(flights[id].sim,e.t+dt),q=sample(original[id],e.t+dt)
  return p&&q&&p.some((v,j)=>Math.abs(v-q[j])>[1,.00002,.00002,.2,.2,.2][j])
 })))continue
 const item=itemFor(task)
 if(!item)continue
 queue.push({...task,item,obs:encode(item)})
}
console.log('Cases',mode,queue.length,counts(before),time())
const meta={mode,seed,schedule:saved.schedule,provenance,flights:flights.length,perturbed:changed.size,
 heldAircraft:held.size,initial:counts(before),tasks:tasks.length,eligible:queue.length}
publish('inputs',{meta,rows:queue.map(({e,obs})=>({obs,ids:e.ids,t:e.t}))})
const narrow=guardCandidates(flights)
const scoped=tasks.map(t=>t.e)
const pairs=new Set(scoped.map(e=>e.ids.join('/')))
let attempts=0,checks=0
async function step(batch){
 let events=base
 const committed=new Map(),out=[]
 try{
  for(const [i,a] of batch){
   const {e,obs}=queue[i]
   if(e.ids.some(id=>committed.has(id))||!events[0].includes(e)){out.push([0,'superseded']);continue}
   const choice=obs.choices[a],reply={caseId:identity(e),choice}
   assert(Number.isInteger(choice))
   if(choice===-1){out.push([0,'abstained']);continue}
   const opt=context(e,flights,true).options[choice]
   const path=candidate(e,opt,flights).path
   const view=narrow(path,committed.keys())
   const result=await verify(e,reply,view,airports,events,index)
   if(++attempts%100===1){
    const check=await verify(e,reply,flights,airports,events,index)
    assert.deepEqual([result.status,result.reason],[check.status,check.reason])
    checks++
   }
   if(result.status!=='accepted'){out.push([-1,'rejected']);continue}
   const {f,updated}=result
   const affected=rows=>rows.filter(p=>p.ids.includes(f.id)&&pairs.has(p.ids.join('/'))&&
    scoped.some(t=>p.ids[0]===t.ids[0]&&p.ids[1]===t.ids[1]&&p.start<t.end&&t.start<p.end))
   const delta=affected(events[0]).length-affected(updated[0]).length
   assert(delta>=1)
   committed.set(f.id,f.sim)
   f.sim=result.path
   index.commit(f,f.sim)
   events=updated
   out.push([delta,'accepted'])
  }
  return out
 }finally{
  for(const [id,path] of committed){
   flights[id].sim=path
   index.commit(flights[id],path)
  }
 }
}
for(let seq=0;;seq++){
 const path=join(folder,'request'+seq+'.json')
 const end=Date.now()+1200000
 while(!fs.existsSync(path)&&Date.now()<end)await sleep(12)
 const request=JSON.parse(fs.readFileSync(path))
 if(request.stop)break
 const steps=[]
 for(const batch of request.batches)steps.push(await step(batch))
 publish('response'+seq,{steps,attempts,checks})
 if(seq%10===0)console.log('Update',seq,attempts,checks,time())
}
