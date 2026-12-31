// Additional one-pass arms. Run in separate processes to keep paths and reservations independent.
import {setup,root,scan,counts,centerResults,modes,identity,verify,noHarm,measure,fleetScan,centerPolicy,
 digest,matchEpisodes,worsened,packed} from './world.mjs'
import {createPolicy} from './policy.mjs'
import {gunzipSync} from 'node:zlib'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
const [key,stage,weights,output,graph]=process.argv.slice(2)
assert(modes.includes(key)&&['stacked','scheduled','independent'].includes(stage)&&weights&&output,
 'Use stages.mjs standardized|context stacked|scheduled|independent weights.json new-report.json [nasr-graph-2.gz]')
const dir=new URL('data/center-20261113-v4/',root)
const saved=JSON.parse(gunzipSync(readFileSync(new URL(key+'.json.gz',dir))))
const world=setup(key),{flights,airports}=world
assert.equal(saved.schedule,world.fleet.terminal.hash)
assert.equal(saved.key,key)
world.separationPolicy=centerPolicy(world,saved.evidence,key)
const summary=centerResults.plans[key],start=Date.now(),time=()=>Math.round((Date.now()-start)/1000)
let expected=saved.scheduled[key],source
if(stage==='stacked'){
 const archive=packed(key)
 const report=JSON.parse(readFileSync(new URL(key+'/report.json',dir)))
 assert.deepEqual(report.combined,summary.combined)
 const accepted=new Map(report.decisions.filter(d=>d.status==='accepted').map(d=>[d.changedId,d]))
 assert.equal(accepted.size,archive.luna.length)
 for(const [id,plan] of saved.changes){
  const f=flights[id]
  assert(f.demand&&!f.terminal)
  Object.assign(f,{sim:plan.path,route:plan.route,fleet:{...f.fleet,...plan}})
 }
 for(const [id,path] of archive.luna){
  const f=flights[id],d=accepted.get(id)
  assert(f.demand&&!f.terminal&&d)
  const shift=d.selected[2]==='release'?d.selected[3]:0
  assert(Math.abs(path[0][0]-f.sim[0][0]-shift)<.002)
  f.fleet={...f.fleet,path,delay:f.fleet.delay+shift}
  f.sim=path
 }
 expected=summary.combined
 source={lunaAccepted:accepted.size,archive: centerResults.files['center-'+key]}
}else if(stage==='independent'){
 const {restoreIndependent}=await import('./independent.mjs')
 source=await restoreIndependent(world,graph)
 expected=summary.initial
}
console.log(key,stage,'ready',source,time())
const {before,base,index,tasks,itemFor}=await scan(world)
assert.deepEqual(counts(before),expected)
console.log('Starting counts',expected,'target cases',tasks.length,time())
const queue=[]
for(const task of tasks){
 const item=itemFor(task)
 if(!item)continue
 queue.push({...task,item})
 if(queue.length%500===0)console.log('menus',queue.length,time())
}
// A training run can build the menus in parallel and publish its selected model atomically.
if(process.env.PPO_WAIT==='1'){
 const deadline=Date.now()+1200000
 while(!existsSync(weights)&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,1000))
}
const bytes=readFileSync(weights),model=JSON.parse(bytes),actor=createPolicy(model)
assert.equal(model.encoder,digest(readFileSync(new URL('policy.mjs',import.meta.url))))
assert.equal(model.schedule,saved.schedule)
const old=createPolicy(JSON.parse(readFileSync(new URL('../ppo-v3/model.json',import.meta.url))))
const coverage={}
for(const k of ['high','artcc']){
 const stats={total:0,locked:0,noMenu:0,noClearHint:0,clearHint:0}
 for(const hit of before[k]){
  stats.total++
  if(!hit.ids.some(id=>flights[id].demand)){stats.locked++;continue}
  const cases=queue.filter(({e})=>e.ids[0]===hit.ids[0]&&e.ids[1]===hit.ids[1]&&
   hit.start<e.end&&e.start<hit.end)
  if(!cases.length)stats.noMenu++
  else if(cases.some(({item})=>item.menu.some(m=>m[4]===0&&m[6]===false)))stats.clearHint++
  else stats.noClearHint++
 }
 coverage[k]=stats
}
console.log('Initial coverage',coverage)
const contrast={clearHints:0,choiceChanges:0,abstentionChanges:0,coverage}
for(const task of queue){
 const {item,e}=task
 contrast.clearHints+=Number(item.menu.some(m=>m[4]===0&&m[6]===false))
 const reply=actor.propose(identity(e),item)
 const previous=old.propose(identity(e),item)
 contrast.choiceChanges+=Number(previous.choice!==reply.choice)
 contrast.abstentionChanges+=Number((previous.choice===-1)!==(reply.choice===-1))
 const selected=item.menu.find(m=>m[0]===reply.choice)
 assert(reply.choice===-1||selected)
 Object.assign(task,{reply,selected})
}
console.log('Scoring',queue.length,time(),contrast)
let events={...base}
const changed=new Set(),decisions=[]
for(const {e,center,high,reply,selected} of queue){
 const result=e.ids.some(id=>changed.has(id))||!events[0].includes(e)?
  {status:'skipped',reason:'Superseded'}:await verify(e,reply,flights,airports,events,index)
 if(result.status==='accepted'){
  const {f,path}=result
  assert(f.demand&&!f.terminal)
  f.sim=path
  index.commit(f,path)
  changed.add(f.id)
  events=result.updated
 }
 decisions.push({...reply,center,high,status:result.status,reason:result.reason,selected})
}
const totals=rows=>Object.fromEntries(['accepted','rejected','abstained','superseded'].map(k=>[k,rows.filter(d=>
 d.status===k||d.reason.toLowerCase()===k).length]))
const outcomes=totals(decisions)
assert.equal(Object.values(outcomes).reduce((a,b)=>a+b,0),queue.length)
console.log(outcomes,time())
const audit={}
function delta(a,b){
 const match=matchEpisodes(a)
 let added=0,worse=0
 for(const hit of b){
  const prior=match(hit)
  if(!prior)added++
  else if(worsened(prior,hit))worse++
 }
 return {before:a.length,resolved:a.length-b.length+added,new:added,worsened:worse,remaining:b.length,
  net:a.length-b.length,percent:100*(a.length-b.length)/a.length}
}
for(const floor of [0,10000]){
 const full=(await fleetScan(flights,'sim',airports,floor||-Infinity,world.separationPolicy)).events
 assert.equal(full.length,events[floor].length)
 assert(noHarm(events[floor],full)&&noHarm(base[floor],full),'Fleet regression at '+floor)
 audit[floor]=delta(base[floor],full)
}
const after=await measure(world)
const metrics={}
for(const k of ['high','artcc']){
 metrics[k]=delta(before[k],after[k])
 console.log(k,metrics[k])
 assert(noHarm(before[k],after[k]),'Scope regression '+k)
}
const report={profile:key,stage,model:digest(bytes),update:model.update,schedule:saved.schedule,source,
 cases:queue.length,contrast,outcomes,scopeDecisions:{high:totals(decisions.filter(d=>d.high)),artcc:totals(decisions.filter(d=>d.center))},
 metrics,audit,decisionsHash:digest(JSON.stringify(decisions))}
writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
console.log('Finished',key,stage,time())
