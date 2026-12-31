// Offline sibling arm of scripts/center-study.js. Never opens a provider or writes to a study.
import {setup,root,scan,counts,centerResults,modes,identity,verify,noHarm,measure,fleetScan,centerPolicy,
 digest,requestBody,matchEpisodes,worsened,packed} from './world.mjs'
import {createPolicy} from './policy.mjs'
import {gunzipSync} from 'node:zlib'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
const [key,weights,reportPath]=process.argv.slice(2)
assert(modes.includes(key)&&weights&&reportPath,'Use evaluate.mjs standardized|context weights.json new-report.json')
const dir=new URL('data/center-20261113-v4/',root)
const raw=readFileSync(new URL(key+'.json.gz',dir)),saved=JSON.parse(gunzipSync(raw))
const reference=JSON.parse(readFileSync(new URL(key+'/report.json',dir)))
const summary=centerResults.plans[key]
const world=setup(key),{flights,airports}=world
assert.equal(saved.key,key)
assert.equal(saved.schedule,world.fleet.terminal.hash)
assert.equal(reference.provider,'gpt-6-luna')
assert.deepEqual(reference.combined,summary.combined)
assert.deepEqual(saved.deterministic,summary.deterministic)
assert.deepEqual(saved.initial[key],summary.initial)
world.separationPolicy=centerPolicy(world,saved.evidence,key)
for(const [id,plan] of saved.changes){
 const f=flights[id]
 assert(f.demand&&!f.terminal)
 f.sim=plan.path
 f.fleet={...f.fleet,...plan}
 f.route=plan.route
}
const {before,base,index,tasks,itemFor}=await scan(world)
assert.deepEqual(counts(before),summary.deterministic)
const queue=[]
for(const task of tasks){
 const item=itemFor(task)
 if(item)queue.push({...task,item})
}
// Recreate the exact Luna body digests in memory. Do not persist requests or send anything.
const stamps=[]
for(const center of [true,false]){
 const rows=queue.filter(q=>q.center===center)
 for(let i=0;i<rows.length;){
  let batch=rows.slice(i,i+8)
  while(batch.length>1&&Buffer.byteLength(requestBody(batch.map(t=>t.item)))>64000)batch.pop()
  stamps.push(digest(requestBody(batch.map(t=>t.item))))
  i+=batch.length
 }
}
const binding=digest(JSON.stringify([digest(raw),queue.map(t=>identity(t.e)),stamps]))
assert.equal(binding,reference.plan.binding,'Different study, packets or order')
console.log('Matched Luna cases',key,queue.length,binding)
if(process.env.PPO_WAIT==='1'){
 const deadline=Date.now()+1200000
 while(!existsSync(weights)&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,1000))
}
const bytes=readFileSync(weights),model=JSON.parse(bytes),policy=createPolicy(model)
assert.equal(model.encoder,digest(readFileSync(new URL('policy.mjs',import.meta.url))),'Wrong encoder')
assert.equal(model.schedule,saved.schedule)
let events={...base}
const changed=new Set(),decisions=[]
for(const {e,center,high,item} of queue){
 const caseId=identity(e),reply=policy.propose(caseId,item)
 const selected=item.menu.find(m=>m[0]===reply.choice)
 assert(reply.choice===-1||selected)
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
 decisions.push({...reply,center,high,status:result.status,reason:result.reason,selected,
  changedId:result.f?.id,limits:item.limits,separation:item.separation,passages:item.artcc?.passages.map(p=>p.id)})
}
for(const floor of [0,10000]){
 const full=(await fleetScan(flights,'sim',airports,floor||-Infinity,world.separationPolicy)).events
 assert.equal(full.length,events[floor].length)
 assert(noHarm(events[floor],full)&&noHarm(base[floor],full),'Fleet regression at '+floor)
}
const after=await measure(world)
for(const k of ['high','artcc'])assert(noHarm(before[k],after[k]),'Scope regression '+k)
const other=modes.find(k=>k!==key)
world.separationPolicy=centerPolicy(world,saved.evidence,other)
const cross=await measure(world)
const rates=(a,b)=>Object.fromEntries(['high','artcc'].map(k=>[k,{before:a[k],remaining:b[k],
 net:a[k]-b[k],percent:a[k]?100*(a[k]-b[k])/a[k]:null}]))
const combined=counts(after),outcomes=Object.fromEntries(Object.entries(Object.groupBy(decisions,d=>d.status)).map(([k,v])=>[k,v.length]))
const initial=packed('initial').initial[key]
function changes(a,b){
 const match=matchEpisodes(a)
 let added=0,worse=0
 for(const hit of b){
  const prior=match(hit)
  if(!prior)added++
  else if(worsened(prior,hit))worse++
 }
 return {resolved:a.length-b.length+added,new:added,worsened:worse,remaining:b.length}
}
const comparison=Object.fromEntries(['high','artcc'].map(k=>[k,{initial:summary.initial[k],solver:summary.deterministic[k],
 solverLuna:summary.combined[k],solverPPO:combined[k],solverChanges:changes(initial[k],before[k]),
 ppoChanges:changes(before[k],after[k])}]))
const report={provider:'ppo',profile:key,model:digest(bytes),dataset:model.dataset,plan:reference.plan,
 initial:saved.initial,scheduled:saved.scheduled,coverage:saved.coverage,reoptimized:saved.changes.length,
 deterministic:summary.deterministic,combined,increment:rates(summary.deterministic,combined),total:rates(summary.initial,combined),
 crossProfile:other,crossScore:rates(saved.initial[other],counts(cross)),outcomes,
 luna:{combined:summary.combined,outcomes:reference.outcomes},comparison,decisions}
console.log(JSON.stringify({outcomes,comparison},null,2))
writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
