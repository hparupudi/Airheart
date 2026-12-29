// Replay both full-day plans under both scoring rules. A mock or audit
// cannot issue provider requests. The archived dashboard is never modified.
import fs from 'node:fs'
import {studyDirectory} from './center-study-dir.js'
import assert from 'node:assert/strict'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {parseEnv} from 'node:util'
import {loadSchedule,measure} from './artcc-world.js'
import {reservations,fleetScan} from './fleet-optimize.js'
import {centerPolicy,defaultMode} from '../public/ztl/center-policy.js'
import {identity,noHarm,verify} from '../public/ztl/fleet-review.js'
import {packet,groundedPacket} from './fleet-packet.js'
import {digest,ledger,lock,sendGroup,requestBody,reserve,atomic} from './luna-budget.js'

const args=process.argv.slice(2)
const pack=args.includes('--pack')
if(pack&&(!args.includes('--audit')||args.includes('--v3')||args.includes('original')))throw Error('Pack only a current offline audit')
const legacy=args.includes('--v3')||args[0]==='original'
const modes=[legacy?'original':defaultMode,'context']
const options=args.filter(a=>a!=='--v3'&&a!=='--pack')
const key=options.length===1?modes[0]:options.shift()
const [mode]=options
if(options.length!==1||!modes.includes(key)||!['--mock','--execute','--audit','--plan'].includes(mode))
 throw Error('Choose [standardized|context] and --plan, --mock, --execute or --audit. Use --v3 for the previous study.')
const root=fileURLToPath(studyDirectory(undefined,legacy))
const folder=root+key+'/',paid=mode==='--execute',mock=mode==='--mock'
const counts=s=>({high:s.high.length,artcc:s.artcc.length})
const overlap=(e,p)=>e.ids[0]===p.ids[0]&&e.ids[1]===p.ids[1]&&e.start<p.end&&p.start<e.end
function rates(before,after){
 return Object.fromEntries(['high','artcc'].map(k=>[k,{before:before[k],remaining:after[k],
  net:before[k]-after[k],percent:before[k]?100*(before[k]-after[k])/before[k]:null}]))
}
async function main(){
 const bytes=fs.readFileSync(root+key+'.json.gz'),saved=JSON.parse(gunzipSync(bytes))
 const world=loadSchedule(),{flights,airports,fleet}=world
 assert.equal(saved.key,key)
 assert.equal(saved.schedule,fleet.terminal.hash)
 const select=name=>name==='original'?undefined:centerPolicy(world,saved.evidence,name)
 const policy=select(key)
 world.separationPolicy=policy
 for(const [id,plan] of saved.changes){
  const f=flights[id]
  assert.ok(f.demand&&!f.terminal)
  f.sim=plan.path
  f.fleet={...f.fleet,...plan}
  f.route=plan.route
 }
 const before=await measure(world)
 assert.deepEqual(counts(before),saved.deterministic)
 const base={}
 for(const floor of [0,10000])base[floor]=(await fleetScan(flights,'sim',airports,floor||-Infinity,policy)).events
 const prior=flights.map(()=>[]),index=reservations(airports,policy)
 index.indexed=true
 for(const f of flights)index.commit(f,f.sim)
 for(const e of base[0])for(const id of e.ids)prior[id].push(e)
 const tasks=[]
 for(const e of base[0]){
  if(!e.ids.some(id=>flights[id].demand))continue
  const center=before.artcc.some(p=>overlap(e,p)),high=before.high.some(p=>overlap(e,p))
  if(!center&&!high)continue
  const plain=packet(e,flights,airports,index,prior)
  if(!plain.menu.length)continue
  const item=center?groundedPacket(plain,e,flights,airports):plain
  tasks.push({e,center,high,item})
  if(tasks.length%200===0)console.log('Menus',tasks.length)
 }
 const groups=[]
 for(const center of [true,false]){
  const rows=tasks.filter(t=>t.center===center)
  for(let i=0;i<rows.length;){
   let batch=rows.slice(i,i+8)
   while(batch.length>1&&Buffer.byteLength(requestBody(batch.map(t=>t.item)))>64000)batch.pop()
   const items=batch.map(t=>t.item),body=requestBody(items)
   reserve(body)
   groups.push({items,batch,stamp:digest(body)})
   i+=batch.length
  }
 }
 const binding=digest(JSON.stringify([digest(bytes),tasks.map(t=>identity(t.e)),groups.map(g=>g.stamp)]))
 const plan={binding,key,cases:tasks.length,grounded:tasks.filter(t=>t.center).length,requests:groups.length,
  possible:tasks.filter(t=>t.item.menu.some(m=>!m[4]&&m[6]===false)).length}
 console.log('Plan',plan)
 if(mode==='--plan')return
 if(!mock&&!paid&&!fs.existsSync(folder+'baseline'))throw Error('No recorded study')
 const book=mock?null:ledger(folder,binding,Infinity)
 let apiKey
 if(paid){
  apiKey=process.env.OPENAI_API_KEY||parseEnv(fs.readFileSync(new URL('../api-keys.env',import.meta.url),'utf8')).OPENAI_API_KEY
  if(!apiKey)throw Error('No configured Luna API key')
 }
 // Serialize verification in scenario order even if requests finish out of order.
 let next=0,failure,done=0
 async function worker(){
  while(!failure&&next<groups.length){
   const i=next++,{items,stamp,batch}=groups[i]
   try{
    const row=mock?{choices:items.map(item=>item.menu.find(r=>!r[4]&&r[6]===false)?.[0]??-1)}:
     paid?await sendGroup(book,i,items,apiKey):book.records.get(i)
    if(!mock)assert.ok(row?.state==='complete'&&row.stamp===stamp&&row.choices.length===items.length,'Missing result '+i)
    batch.forEach((t,j)=>t.choice=row.choices[j])
    if(paid)console.log(key,++done,'/',groups.length)
   }catch(error){failure??=error}
  }
 }
 await Promise.all(Array.from({length:paid?3:1},worker))
 if(failure)throw failure
 let events={...base}
 const changed=new Set(),decisions=[]
 for(const {e,choice,item,high,center} of tasks){
  const caseId=identity(e)
  const selected=item.menu.find(r=>r[0]===choice)
  const result=choice!==-1&&!selected?{status:'rejected',reason:'Invalid proposal'}:
   e.ids.some(id=>changed.has(id))||!events[0].includes(e)?{status:'skipped',reason:'Superseded'}:
   await verify(e,{caseId,choice},flights,airports,events,index)
  if(result.status==='accepted'){
   const {f,path}=result
   f.sim=path
   index.commit(f,path)
   changed.add(f.id)
   events=result.updated
  }
  decisions.push({caseId,center,high,choice,selected,status:result.status,reason:result.reason,
   changedId:result.f?.id,limits:item.limits,separation:item.separation,passages:item.artcc?.passages.map(p=>p.id)})
 }
 const outcomes=Object.fromEntries(Object.entries(Object.groupBy(decisions,d=>d.status)).map(([k,v])=>[k,v.length]))
 console.log('Review',outcomes)
 for(const floor of [0,10000]){
  const scan=await fleetScan(flights,'sim',airports,floor||-Infinity,policy)
  assert.equal(scan.events.length,events[floor].length)
  assert.ok(noHarm(events[floor],scan.events)&&noHarm(base[floor],scan.events),'Fleet regression at '+floor)
 }
 const after=await measure(world)
 for(const k of ['high','artcc'])assert.ok(noHarm(before[k],after[k]),'Scope regression '+k)
 const other=modes.find(k=>k!==key)
 world.separationPolicy=select(other)
 const cross=await measure(world)
 const {initial,scheduled,coverage,deterministic}=saved
 const report={provider:mock?'mock':'gpt-6-luna',plan,initial,scheduled,coverage,reoptimized:saved.changes.length,
  ...(!legacy?{crossProfile:other}:{}),deterministic,combined:counts(after),increment:rates(deterministic,counts(after)),
  total:rates(initial[key],counts(after)),crossScore:rates(initial[other],counts(cross)),outcomes,
  allocatedUSD:book?.used/1e9||0,decisions}
 console.log('Combined',report.total,'Cross-score',report.crossScore,'USD allocation',report.allocatedUSD)
 if(paid)atomic(folder+'report.json',JSON.stringify(report))
 if(mode==='--audit')assert.equal(digest(JSON.stringify(report)),digest(fs.readFileSync(folder+'report.json')))
 if(pack){
  const {packStudy}=await import('./center-replay.js')
  packStudy(saved,before,after,flights,tasks,decisions)
 }
}
const unlock=paid?lock(folder):()=>{}
try{await main()}finally{unlock()}
