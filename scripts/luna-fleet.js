// Offline 13 Nov ZTL review. No network unless explicitly invoked with
// --artcc --execute or legacy --execute --cap-usd=10. Menu indices only.
import fs from 'node:fs'
import path from 'node:path'
import {parseEnv} from 'node:util'
import {fileURLToPath} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import {gzipSync,gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {applyFleet} from '../public/ztl/fleet-view.js'
import {restoreStops} from '../public/ztl/motion.js'
import {packet,groundedPacket,centerPair} from './fleet-packet.js'
import {useAtlantaAirspace} from '../public/ztl/geography.js'
import {enrich} from '../public/ztl/benchmark.js'
import {identity,noHarm,verify} from '../public/ztl/fleet-review.js'
import {reservations,fleetScan} from './fleet-optimize.js'
import {digest,lock,ledger,atomic,sendGroup,requestBody,reserve} from './luna-budget.js'

const root=fileURLToPath(new URL('../',import.meta.url))
const rag=process.argv.includes('--artcc')
const folder=path.join(root,'data',rag?'fleet-luna-20261113-artcc-v2':'fleet-luna-20261113-v1')
const args=process.argv.slice(2).filter(x=>x!=='--artcc'),paid=args.includes('--execute')
if(paid&&args.join(' ')!==(rag?'--execute':'--execute --cap-usd=10'))throw Error('Invalid execution flags')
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
 if(rag)useAtlantaAirspace(airports)
 const all=fleet.scans['terminal/0/sim'].events,high=fleet.scans['terminal/10000/sim'].events
 const cases=all.filter(e=>e.ids.some(id=>flights[id].fleet.path)).sort((a,b)=>b.rank-a.rank||a.slant-b.slant)
 assert.deepEqual([flights.length,all.length,high.length,cases.length],[13292,8578,170,6145])
 assert.equal(new Set(cases.map(identity)).size,cases.length)
 const index=reservations(airports),changed=new Map(),decisions=[]
 index.legacy=!rag
 for(const f of flights)index.commit(f,f.sim)
 const prior=flights.map(()=>[])
 for(const e of all)for(const id of e.ids)prior[id].push(e)
 const tasks=[],eligible=[],groups=[]
 for(const e of cases){
  const item={e,packet:packet(e,flights,airports,index,prior)}
  if(rag&&item.packet.menu.length&&centerPair(e,flights,airports))item.packet=groundedPacket(item.packet,e,flights,airports)
  tasks.push(item)
  if(tasks.length%1000===0)console.log("Screened",tasks.length)
  if(item.packet.menu.length)eligible.push(item)
 }
 for(let i=0;i<eligible.length;i+=rag?5:10)groups.push(eligible.slice(i,i+(rag?5:10)))
 const bodies=groups.map(g=>requestBody(g.map(c=>c.packet)))
 const binding=digest(JSON.stringify([hashes,cases.map(identity),bodies.map(digest)]))
 console.log('Plan',JSON.stringify({cases:cases.length,eligible:eligible.length,groups:groups.length,
  close:eligible.filter(c=>c.e.rank>=1).length,maxHeldUSD:Math.max(...bodies.map(reserve))/1e9}))
 if(!paid&&!audit&&!mock)return
 const book=mock?null:ledger(folder,binding,rag?Infinity:undefined)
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
