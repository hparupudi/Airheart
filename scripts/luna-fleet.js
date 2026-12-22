// Offline 13 Nov ZTL review. No network unless explicitly invoked with
// --execute --cap-usd=10. Model outputs select only local menu indices.
import fs from 'node:fs'
import path from 'node:path'
import {parseEnv} from 'node:util'
import {fileURLToPath} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import {gzipSync,gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {applyFleet} from '../public/ztl/fleet-view.js'
import {restoreStops} from '../public/ztl/motion.js'
import {enrich,compare,piece} from '../public/ztl/benchmark.js'
import {context,identity,candidate,noHarm,verify} from '../public/ztl/fleet-review.js'
import {reservations,fleetScan} from './fleet-optimize.js'
import {digest,lock,ledger,atomic,sendGroup,requestBody,reserve} from './luna-budget.js'

const root=fileURLToPath(new URL('../',import.meta.url))
const folder=path.join(root,'data','fleet-luna-20261113-v1')
const args=process.argv.slice(2),paid=args.includes('--execute')
if(paid&&args.join(' ')!=='--execute --cap-usd=10')throw Error('Explicit $10 authorization required')
const audit=args[0]==='--audit',mock=args[0]==='--mock'
if(!paid&&!audit&&!mock&&args[0]!=='--plan')throw Error('Select --plan, --mock or --audit')
const hashes=[]
function read(name,gzip=true){
 const data=fs.readFileSync(path.join(root,'public','ztl',name+'.json'))
 hashes.push(digest(data))
 return JSON.parse(gzip?gunzipSync(data):data)
}
function load(){
 const world=read('region'),{flights,log,airports,ring}=world,fleet=read('fleet')
 for(let i=0;i*500<flights.length;i++){
  const paths=read('paths'+i),block=flights.slice(i*500,i*500+paths.length)
  paths.forEach(([real,sim],j)=>Object.assign(block[j],{real,sim}))
  enrich(block,read('reports'+i),i*500).forEach(({real},j)=>block[j].observed=real)
 }
 restoreStops(world)
 for(const f of flights){f.real=f.observed;delete f.observed}
 applyFleet(flights,log,airports,ring,read('coverage',false),fleet)
 for(const group of Object.values(Object.groupBy(flights,f=>f.hex))){
  group.sort((a,b)=>a.times[0]-b.times[0])
  for(const [i,f] of group.entries()){
   f.siblings=group
   f.until=group[i+1]?.times[0]??86400
   f.demand=!!f.fleet.path
   delete f.real
  }
 }
 return {flights,airports,fleet}
}
// Project only the subject pair for the menu. Final validation is independent
// of these rounded hints, using the current full population at both floors.
function exposure(f,a,g,b,airports){
 let seconds=0
 for(let i=1,j=1;i<a.length&&j<b.length;){
  const p=a[i-1],q=a[i],r=b[j-1],s=b[j]
  const end=Math.min(q[0],s[0])
  if(p[3]!=null&&q[3]!=null&&r[3]!=null&&s[3]!=null){
   for(let t=Math.max(p[0],r[0]);t<end;){
    const next=Math.min(end,(Math.floor(t/10)+1)*10)
    compare(piece(f,p,q,t,next),piece(g,r,s,t,next),t,next,airports,'terminal',e=>seconds+=e.duration)
    t=next
   }
  }
  if(q[0]<=end)i++
  if(s[0]<=end)j++
 }
 return Math.ceil(seconds*10)/10
}
function packet(e,flights,airports,index,prior){
 const {aircraft,options,limits}=context(e,flights,true)
 const menu=[]
 for(const [i,o] of options.entries()){
  const trial=candidate(e,o,flights)
  if(!trial)continue
  const {f,path}=trial,g=flights[e.ids[1-o.aircraft]]
  const seconds=exposure(f,path,g,g.sim,airports)
  const risk=seconds?null:!noHarm(prior[f.id],index.scan(f,path),e)
  menu.push([i,o.aircraft,o.shiftSeconds?'release':o.slowPct?'pace':'altitude',o.shiftSeconds||o.slowPct||o.offsetFt,
   seconds,Math.round(path.at(-1)[0]-f.sim.at(-1)[0]),risk])
 }
 // Model sees only anonymous, rounded simulation states. Preserve null gaps.
 for(const a of aircraft)a.states=a.states.map(p=>p?.map((v,i)=>+v.toFixed(i===1||i===2?5:1))??null)
 return {aircraft,limits,menu}
}
async function propose(groups,book,key){
 let cursor=0,error,completed=0
 async function worker(){
  while(!error&&cursor<groups.length){
   const i=cursor++,batch=groups[i]
   for(let tries=0;;tries++){
    try{
     const row=await sendGroup(book,i,batch.map(c=>c.packet),key)
     completed+=batch.length
     if(i%25===0||i===groups.length-1)console.log('Returned',completed,'cases · allocated including reservations USD',(book.used/1e9).toFixed(4))
     assert.equal(row.choices.length,batch.length)
     break
    }catch(e){
     if(!e.retry||tries>=5){error=e;return}
     await wait(5000*2**tries)
     if(error)return
    }
   }
   if(i===0)return
  }
 }
 // One real response must pass validation before opening concurrent work.
 if(!book.records.has(0)||book.records.get(0).state!=='complete')await worker()
 if(!error){
  if(cursor===0)cursor=1
  await Promise.all(Array.from({length:10},worker))
 }
 if(error)throw error
}
async function run(){
 const {flights,airports,fleet}=load()
 const all=fleet.scans['terminal/0/sim'].events,high=fleet.scans['terminal/10000/sim'].events
 const cases=all.filter(e=>e.ids.some(id=>flights[id].fleet.path)).sort((a,b)=>b.rank-a.rank||a.slant-b.slant)
 assert.deepEqual([flights.length,all.length,high.length,cases.length],[13292,8578,170,6145])
 assert.equal(new Set(cases.map(identity)).size,cases.length)
 const index=reservations(airports),changed=new Map(),decisions=[]
 for(const f of flights)index.commit(f,f.sim)
 const prior=flights.map(()=>[])
 for(const e of all)for(const id of e.ids)prior[id].push(e)
 const tasks=[],eligible=[],groups=[]
 for(const e of cases){
  const item={e,packet:packet(e,flights,airports,index,prior)}
  tasks.push(item)
  if(tasks.length%1000===0)console.log("Screened",tasks.length)
  if(item.packet.menu.length)eligible.push(item)
 }
 for(let i=0;i<eligible.length;i+=10)groups.push(eligible.slice(i,i+10))
 const bodies=groups.map(g=>requestBody(g.map(c=>c.packet)))
 const binding=digest(JSON.stringify([hashes,cases.map(identity),bodies.map(digest)]))
 console.log('Plan',JSON.stringify({cases:cases.length,eligible:eligible.length,groups:groups.length,
  close:eligible.filter(c=>c.e.rank>=1).length,maxHeldUSD:Math.max(...bodies.map(reserve))/1e9}))
 if(!paid&&!audit&&!mock)return
 const book=mock?null:ledger(folder,binding)
 if(paid){
  const envFile=path.join(root,'api-keys.env')
  const key=process.env.OPENAI_API_KEY||(fs.existsSync(envFile)&&parseEnv(fs.readFileSync(envFile,'utf8')).OPENAI_API_KEY)
  if(!key)throw Error('No OpenAI key')
  await propose(groups,book,key)
 }
 let usage={input:0,output:0,cached:0}
 for(const [i,group] of groups.entries()){
  const row=mock?null:book.records.get(i)
  if(!mock){
   assert.ok(row?.state==='complete'&&row.stamp===digest(bodies[i])&&row.choices.length===group.length,'Missing or stale group '+i)
   for(const k of Object.keys(usage))usage[k]+=row[k]||0
  }
  for(const [j,c] of group.entries()){
   c.choice=mock?(c.packet.menu.find(o=>o[4]===0)?.[0]??-1):row.choices[j]
  }
 }
 console.log('Starting verification',usage)
 let events={0:all,10000:high}
 for(const {e,packet,choice} of tasks){
  const caseId=identity(e)
  let result
  if(!packet.menu.length)result={status:'skipped',reason:'No feasible maneuver'}
  else if(choice===-1)result={status:'skipped',reason:'Abstained'}
  else if(!packet.menu.some(o=>o[0]===choice))result={status:'rejected',reason:'Invalid proposal'}
  else if(e.ids.some(id=>changed.has(id))||!events[0].includes(e))result={status:'rejected',reason:'Superseded case'}
  else result=await verify(e,{caseId,choice},flights,airports,events,index)
  if(result.status==='accepted'){
   const {f,path,updated}=result
   assert.ok(f.fleet.path&&!changed.has(f.id))
   f.sim=path;index.commit(f,path);changed.set(f.id,path);events=updated
  }
  decisions.push({caseId,ids:e.ids,t:e.t,choice,status:result.status,reason:result.reason,changedId:result.f?.id})
 }
 const scans={}
 for(const floor of [0,10000]){
  const result=await fleetScan(flights,'sim',airports,floor||-Infinity)
  assert.equal(result.events.length,events[floor].length)
  assert.ok(noHarm(events[floor],result.events))
  assert.ok(noHarm(floor?high:all,result.events))
  scans['terminal/'+floor+'/sim']=result
  console.log('Verified',floor,result.events.length,result.levels)
 }
 const count=status=>decisions.filter(d=>d.status===status).length
 const accepted=count('accepted'),rejected=count('rejected'),skipped=count('skipped')
 const summary={provider:mock?'mock':'luna',binding,usage,allocatedUSD:mock?0:book.used/1e9,
  returned:eligible.length,groups:groups.length,reviewed:accepted+rejected,accepted,rejected,skipped,
  abstained:decisions.filter(d=>d.reason==='Abstained').length,net:events[0].length-all.length}
 console.log('Summary',JSON.stringify(summary))
 if(!mock){
  const report={...summary,sourceHash:hashes[1],decisions,scans,changed:[...changed]}
  const out=path.join(folder,'verified.json.gz')
  const raw=JSON.stringify(report)
  if(audit&&fs.existsSync(out))assert.equal(digest(gunzipSync(fs.readFileSync(out))),digest(raw))
  else atomic(out,gzipSync(raw))
 }
}
const unlock=paid||audit?lock(folder):()=>{}
try{await run()}catch(e){console.error(e.name,e.message.slice(0,140));process.exitCode=1}finally{unlock()}
