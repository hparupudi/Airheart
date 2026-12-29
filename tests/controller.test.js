import test from 'node:test'
import assert from 'node:assert/strict'
import {authorized,decide,model} from '../controllers.js'
import {loadWorld,dispatch,queue} from '../dispatch.js'
import {verify} from '../public/ztl/verify.js'
import {applyPlan} from '../public/ztl/maneuver.js'
import {resolution} from '../resolution.js'
import {applyEntry,groups} from '../public/ztl/hybrid.js'
import {detect,active} from '../public/ztl/traffic.js'
import {sample} from '../public/ztl/sample.js'
const leg=(id,z=30000)=>({id,rvsm:'approved',hex:'test'+id,origin:['?'],dest:['?'],route:[],sim:[[0,33,-84.497,z,400,90],[360,33,-83.703,z,400,90]],times:[0,360,0,360]})
function crossing(){
 const a=leg(0),b=leg(1)
 a.real=a.sim
 b.sim.reverse();b.sim[0][0]=0;b.sim[1][0]=360
 const world={flights:[a,b],log:[],airports:{},ring:[[31,-88],[36,-88],[36,-78],[31,-78]]}
 const [e]=detect(world.flights,[])
 Object.assign(e,{kind:'ARTCC',site:'ZTL SW',key:1})
 const row=[e.t,0,e.kind,e.site,'conflict'];row.caseId=1;world.log.push(row)
 return {world,e}
}
const proposalRow={aircraft:0,effect:'profile',altitudeFt:2000,speedKt:0,turnDeg:0,level:false,
 delaySec:0,startSec:-100,durationSec:250,via:[],intent:'Test climb and return'}
const record=(e,a,w)=>resolution(e,{actions:[a],instruction:a.intent,reason:'Test conflict'},w)
function proposal(e,a,w){
 const {audit,plans}=record(e,a,w)
 return {ok:audit.ok,reason:audit.why,path:plans[0]?.path}
}
test('Clear traffic never invokes the provider',async()=>{
 const {world,e}=crossing();world.flights[1]=leg(1,35000)
 assert.equal(await dispatch(e,world,'fake',()=>assert.fail()),null)
})
test('A routine conflict resolves locally with no provider access and rejoins',async()=>{
 const {world,e}=crossing()
 const entry=await dispatch(e,world,'fake',()=>assert.fail())
 assert.equal(entry.audit.source,'Local solver')
 assert.ok(entry.audit.ok)
 assert.ok(!active(e,world.flights,world.log))
 assert.equal(world.flights[0].real.length,2)
 assert.equal(world.flights[0].sim.at(-1)[3],30000)
})
test('Verifier independently rejects a secondary conflict and refuses free-form execution',()=>{
 const {world,e}=crossing()
 assert.ok(proposal(e,proposalRow,world).ok)
 world.flights.push(leg(2,32000))
 assert.equal(proposal(e,proposalRow,world).reason,'Secondary conflict')
 assert.equal(proposal(e,{...proposalRow,effect:'review',intent:'Go around'},world).ok,false)
 assert.equal(proposal(e,{...proposalRow,altitudeFt:50000},world).ok,false)
 assert.equal(proposal(e,{...proposalRow,aircraft:4},world).ok,false)
})
test('Speed and vector adjustments change position and rejoin the timed profile',()=>{
 const {world,e}=crossing()
 for(const alt of [{speedKt:-25},{turnDeg:15}]){
  const p=proposal(e,{...proposalRow,...alt},world)
  assert.ok(p.ok,p.reason)
  assert.notDeepEqual(sample(p.path,180).slice(1,3),sample(world.flights[0].sim,180).slice(1,3))
  assert.deepEqual(p.path.at(-1),world.flights[0].sim.at(-1))
 }
})
test('Ground delay respects reciprocal runway slots and shifts instructions',()=>{
 const f=leg(0,null),g=leg(1,null)
 f.sim[0][4]=0
 const log=[[0,0,'Ground','KATL','Taxi to runway 09L.'],[90,0,'Tower','KATL','Cleared for takeoff runway 09L.'],[170,1,'Tower','KATL','Cleared for takeoff runway 27R.']]
 assert.equal(verify(log[0],{delay:30},[f,g],log).reason,'Runway spacing')
 log.pop()
 const check=verify(log[0],{delay:30},[f],log)
 assert.ok(check.ok)
 applyPlan({...check,delay:30,id:0,at:0,kind:'Ground',site:'KATL',label:'Hold'}, {flights:[f],log})
 assert.equal(f.sim.at(-1)[0],390)
 assert.equal(log[1][0],120)
})
test('Cache restores a trajectory or a rejected maneuver and never requeues it',()=>{
 for(const altitudeFt of [2000,50000]){
  const {world,e}=crossing()
  const entry=record(e,{...proposalRow,altitudeFt},world)
  applyEntry(entry,world)
  const copy=crossing().world
  applyEntry(JSON.parse(JSON.stringify(entry)),copy)
  assert.deepEqual(copy,world)
  assert.equal(groups(copy.log,0,[null,e],copy).length,0)
 }
})
test('Verifier rejects out-of-role and non-finite proposals',()=>{
 const log=[[0,0,'ARTCC','ZTL NW','Radar contact.']],f=leg(0,35000)
 assert.ok(!verify(log[0],'wait',[f],log).ok)
 f.sim[0][3]=NaN
 assert.ok(!verify(log[0],'keep',[f],log).ok)
})
const action={aircraft:0,intent:'Test level change',effect:'profile',startSec:-60,durationSec:120,
 altitudeFt:-1200,speedKt:0,turnDeg:0,delaySec:0,level:true,via:[]}
const packet={index:0,actions:[action],reason:'Exercise response',citationIds:[]}
const response=results=>Response.json({status:'completed',output:[{type:'reasoning'},{content:[{type:'output_text',text:JSON.stringify({results})}]}]})
test('Invalid, duplicate and missing results fail closed',async()=>{
 const args={kind:'Tower',facility:'KATL',cases:[{index:0}]}
 for(const bad of [[],[packet,packet],[{...packet,actions:[]}],[{...packet,index:1}],[{...packet,actions:[{...action,aircraft:4}]}]]){
  await assert.rejects(decide('fake',args,async()=>response(bad)))
 }
 assert.ok(!authorized(args,queue))
 await assert.rejects(decide('fake',args,async()=>Response.json({error:{code:'insufficient_quota'}},{status:429})),/insufficient_quota/)
})
test('Full day reproduces the residual queue and sends one request per edge case with its own manual',async()=>{
 const w=loadWorld()
 const pending=groups(w.log,0,queue,w)
 assert.equal(pending.length,queue.length)
 assert.ok(queue.every(e=>e.tried&&e.failed.length))
 assert.equal(detect(w.flights,w.log).length,855)
 for(const kind of ['ARTCC','Tower','Ground','TRACON']){
  const e=queue.find(e=>e.kind===kind)
  let calls=0
  const entry=await dispatch(e,w,'fake',async(url,init)=>{
   calls++
   const body=JSON.parse(init.body)
   assert.equal(body.model,model);assert.equal(body.store,false)
   assert.ok(body.instructions.includes(e.site+' '+kind))
   if(kind==='ARTCC')assert.match(body.instructions,/ARTCC research only/)
   else{assert.match(body.instructions,/7110.65BB/);assert.match(body.instructions,/3120.4S/)}
   const data=JSON.parse(body.input)
   assert.equal(data.length,1);assert.equal(data[0].aircraft.length,2)
   assert.ok(data[0].failed.length)
   const schema=body.text.format.schema.properties.results
   assert.equal(schema.minItems,1)
   assert.equal(schema.maxItems,1)
   const fields=schema.items.properties
   assert.deepEqual(fields.index.enum,[0])
   assert.deepEqual(fields.actions.items.properties.aircraft.enum,[0,1])
   assert.equal(fields.actions.items.properties.effect.enum,undefined)
   assert.ok(data[0].movementWindows)
   const {passages,details}=data[0]
   if(kind==='ARTCC'){
    assert.ok(passages.every(p=>p.id.startsWith('ZTL-')&&p.excerpt))
    assert.ok(passages.some(p=>p.paragraph==='5-5-4d1–2'&&p.excerpt.includes('ERAM')))
    assert.ok(data[0].artcc.missing.includes('flight rules'))
   }else for(const prefix of ['ATC-','TRN-'])assert.ok(passages.some(p=>p.id.startsWith(prefix)&&p.excerpt))
   assert.ok(details.weather.every(w=>w.ageSec===null||w.ageSec>=0&&w.ageSec<=5400))
   return response([{...packet,actions:[{...action,effect:'special coordination'}],
    citationIds:[passages[0].id,'bogus']}])
  })
  assert.equal(calls,1);assert.deepEqual(entry.plans,[]);assert.match(entry.audit.why,/Unsupported/)
  assert.deepEqual(entry.audit.citations,[entry.audit.retrieved[0]])
 }
})
test('The planning buffer rejects a previously accepted secondary encounter',async()=>{
 const w=loadWorld(),e=queue[34]
 const entry=await dispatch(e,w,'fake',async()=>response([packet]))
 assert.equal(entry.audit.ok,false)
 assert.equal(entry.audit.why,'Secondary conflict')
})
test('A verified numeric model response changes the ZTL path and replays identically from storage',async()=>{
 // Use a reproducible alternative to the local solver grid on a recorded encounter.
 const w=loadWorld(),e=queue[666],id=e.ids[0]
 const original=sample(w.flights[id].sim,e.t)
 let calls=0
 const entry=await dispatch(e,w,'fake',async()=>{
  calls++
  return response([packet])
 })
 assert.equal(calls,1)
 assert.ok(entry.audit.ok,entry.audit.why)
 assert.equal(entry.audit.source,'LLM')
 assert.equal(sample(w.flights[id].sim,e.t)[3],original[3]-1200)
 const replay=loadWorld()
 applyEntry(JSON.parse(JSON.stringify(entry)),replay)
 assert.deepEqual(replay.flights[id].sim,w.flights[id].sim)
 assert.equal(replay.log.at(-1).source,'LLM')
})
