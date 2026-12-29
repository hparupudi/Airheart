// Paired experiment on the current scheduled day, separate from archived fleet reports.
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {parseEnv} from 'node:util'
import assert from 'node:assert/strict'
import {loadSchedule,measure,historical} from './artcc-world.js'
import {reservations,fleetScan} from './fleet-optimize.js'
import {guardPlan,guardPair} from '../public/ztl/guard.js'
import {identity,context,candidate,verify,noHarm,installReview} from '../public/ztl/fleet-review.js'
import {packet,groundedPacket} from './fleet-packet.js'
import {digest,ledger,lock,sendGroup,requestBody,reserve,atomic} from './luna-budget.js'

const legacy=process.argv[2]==='--audit-v1'
const mode=legacy?'--audit':process.argv.slice(2).join(' ')
if(!['--plan','--mock','--audit','--execute'].includes(mode))throw Error('Choose --plan, --mock, --audit or --execute')
const folder=fileURLToPath(new URL('../data/artcc-paired-20261113-'+(legacy?'v1':'v2')+'/',import.meta.url))
const saved=fileURLToPath(new URL('../data/fleet-luna-20261113-v1/verified.json.gz',import.meta.url))
const overlap=(a,b)=>a.ids[0]===b.ids[0]&&a.ids[1]===b.ids[1]&&a.start<b.end&&b.start<a.end
const counts=(events,inclusive)=>({high:events.high.length,artcc:events.artcc.length,inclusive})
function compareCounts(before,after){
 return Object.fromEntries(Object.keys(before).map(k=>{
  const net=before[k]-after[k]
  return [k,{before:before[k],remaining:after[k],net,percent:before[k]?100*net/before[k]:null}]
 }))
}
async function main(){
 const world=loadSchedule(),{flights,airports,fleet}=world
 const base={0:fleet.scans['terminal/0/sim'].events,10000:fleet.scans['terminal/10000/sim'].events}
 const scopes=await measure(world),before=counts(scopes,base[10000].length)
 const archived=fs.existsSync(saved)?await historical(world,saved):null
 console.log('Scheduled baseline',before,'Historical compatible run',archived)
 const prior=flights.map(()=>[]),index=reservations(airports)
 index.legacy=legacy
 for(const f of flights)index.commit(f,f.sim)
 for(const e of base[0])for(const id of e.ids)prior[id].push(e)
 const tasks=[]
 for(const e of base[0]){
  if(!e.ids.some(id=>flights[id].demand))continue
  const center=scopes.artcc.some(p=>overlap(p,e)),high=scopes.high.some(p=>overlap(p,e))
  if(!center&&!high)continue
  const plain=packet(e,flights,airports,index,prior)
  if(!plain.menu.length)continue
  const rag=center?groundedPacket(plain,e,flights,airports):plain
  tasks.push({e,plain,rag,center,high})
 }
 // Same grouping and order across arms. Reuse every non-Center decision.
 const groups=[]
 for(const center of [true,false]){
  const subset=tasks.filter(t=>t.center===center)
  for(let i=0;i<subset.length;i+=5){
   const batch=subset.slice(i,i+5)
   for(const arm of center?['plain','rag']:['shared']){
    const items=batch.map(t=>arm==='rag'?t.rag:t.plain)
    const body=requestBody(items)
    reserve(body)
    groups.push({arm,items,batch,stamp:digest(body)})
   }
  }
 }
 const binding=digest(JSON.stringify([fleet.terminal.hash,tasks.map(t=>identity(t.e)),groups.map(g=>g.stamp)]))
 // Independent feasibility check on the untouched schedule. Never supply
 // verifier outcomes to either model arm.
 const screened=legacy?{options:0,passingGuard:0,casesPassingGuard:0,existingSecondary:0,reasons:{}}:
  {options:0,clearHints:0,casesWithClearHint:0,byType:{}}
 if(!legacy)for(const {plain} of tasks){
  const clear=plain.menu.filter(o=>!o[4]&&o[6]===false)
  screened.options+=plain.menu.length
  screened.clearHints+=clear.length
  if(clear.length)screened.casesWithClearHint++
  for(const row of clear)screened.byType[row[2]]=(screened.byType[row[2]]||0)+1
 }
 if(legacy)for(const {e,plain} of tasks){
  const {options}=context(e,flights,'legacy')
  let passes=false
  for(const [i] of plain.menu){
   const {f,path}=candidate(e,options[i],flights)
   const reason=guardPlan(world,f,path,path[0][0],path.at(-1)[0],e.ids)
   screened.options++
   if(reason==='Secondary conflict'&&flights.some(g=>!e.ids.includes(g.id)&&g.hex!==f.hex&&
    g.sim[0][0]<f.sim.at(-1)[0]&&g.sim.at(-1)[0]>f.sim[0][0]&&
    guardPair(f,f.sim,g,g.sim,f.sim[0][0],f.sim.at(-1)[0])==='Airborne proximity'))screened.existingSecondary++
   if(reason)screened.reasons[reason]=(screened.reasons[reason]||0)+1
   else{screened.passingGuard++;passes=true}
  }
  if(passes)screened.casesPassingGuard++
 }
 const plan={binding,screened,cases:tasks.length,center:tasks.filter(t=>t.center).length,high:tasks.filter(t=>t.high).length,
  requests:groups.length,topics:[...new Set(tasks.flatMap(t=>t.rag.artcc?.passages.map(p=>p.id)||[]))]}
 console.log('Paired plan',plan)
 if(mode==='--plan')return
 const mock=mode==='--mock',paid=mode==='--execute'
 if(!mock&&!paid&&!fs.existsSync(folder+'baseline'))throw Error('No completed paired benchmark')
 const book=mock?null:ledger(folder,binding,Infinity)
 let key
 if(paid){
  const file=new URL('../api-keys.env',import.meta.url)
  key=process.env.OPENAI_API_KEY||(fs.existsSync(file)&&parseEnv(fs.readFileSync(file,'utf8')).OPENAI_API_KEY)
  if(!key)throw Error('No configured Luna API key')
 }
 for(const [i,{items,arm,batch,stamp}] of groups.entries()){
  const row=mock?{choices:items.map(item=>item.menu.find(r=>!r[4]&&r[6]===false)?.[0]??-1)}:
   paid?await sendGroup(book,i,items,key):book.records.get(i)
  if(!mock)assert.ok(row?.state==='complete'&&row.stamp===stamp&&row.choices.length===batch.length,'Incomplete group '+i)
  for(const [j,t] of batch.entries()){
   if(arm!=='rag')t.controlChoice=row.choices[j]
   if(arm!=='plain')t.ragChoice=row.choices[j]
  }
  console.log(arm,i+1,'/',groups.length)
 }
 async function evaluateArm(arm){
  let events={...base}
  const changed=new Set(),outcomes={},decisions=[]
  for(const t of tasks){
   const {e}=t,choice=t[arm+'Choice'],caseId=identity(e)
   const selected=t.plain.menu.find(r=>r[0]===choice)
   const result=choice!==-1&&!selected?{status:'rejected',reason:'Invalid proposal'}:e.ids.some(id=>changed.has(id))||!events[0].includes(e)?
    {status:'skipped',reason:'Superseded'}:await verify(e,{caseId,choice},flights,airports,events,index)
   const {status,reason,f,path}=result
   if(status==='accepted'){
    f.sim=path
    index.commit(f,path)
    changed.add(f.id)
    events=result.updated
   }
   outcomes[status]=(outcomes[status]||0)+1
   decisions.push({caseId,choice,status,reason,changedId:f?.id,
    ...(!legacy?{center:t.center,high:t.high,selected}:{}),
    retrieved:arm==='rag'?t.rag.artcc?.passages.map(p=>p.id):undefined})
  }
  for(const floor of [0,10000]){
   const scan=await fleetScan(flights,'sim',airports,floor||-Infinity)
   assert.equal(scan.events.length,events[floor].length)
   assert.ok(noHarm(events[floor],scan.events)&&noHarm(base[floor],scan.events))
  }
  const result=await measure(world)
  if(!legacy){
   assert.ok(noHarm(scopes.high,result.high),'Strict altitude regression')
   assert.ok(noHarm(scopes.artcc,result.artcc),'ZTL regression')
  }
  const metrics=compareCounts(before,counts(result,events[10000].length))
  console.log(arm,outcomes,metrics)
  installReview(world,null)
  for(const id of changed)index.commit(flights[id],flights[id].sim)
  return {outcomes,metrics,decisions}
 }
 const control=await evaluateArm('control'),rag=await evaluateArm('rag')
 const summary={provider:mock?'mock':'gpt-6-luna',plan,archived,control,rag,
  changedChoices:tasks.filter(t=>t.controlChoice!==t.ragChoice).length,allocatedUSD:book?.used/1e9||0}
 console.log('Different choices',summary.changedChoices,'Conservative allocation USD',summary.allocatedUSD)
 if(paid)atomic(folder+'report.json',JSON.stringify(summary))
 // Compare the persisted representation. Optional fields disappear in JSON.
 if(mode==='--audit')assert.equal(digest(JSON.stringify(summary)),digest(fs.readFileSync(folder+'report.json')))
}
const unlock=mode==='--execute'?lock(folder):()=>{}
try{await main()}catch(e){console.error(e.message.slice(0,200));process.exitCode=1}finally{unlock()}
