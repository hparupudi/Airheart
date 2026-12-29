import test from 'node:test'
import assert from 'node:assert/strict'
import {centerPolicy} from '../public/ztl/center-policy.js'
import {evaluate} from '../public/ztl/benchmark.js'
import {segmentKey} from '../public/ztl/coverage.js'
import {guardPair} from '../public/ztl/guard.js'
import {reservations} from '../scripts/fleet-optimize.js'
import {classifyCenter} from '../artcc-retrieval.js'

const stamp={start:0,end:10,verified:true,source:'Test fixture'}
function setup(z=20000,dz=0,dx=.075){
 const flights=[0,1].map(id=>({id,hex:'hex'+id,type:id?'A320':'A388',times:[0,10],start:0,end:10,
  sim:[0,10].map(t=>[t,33.6,-84.25+id*dx,z+id*dz,300,90])}))
 const world={flights,airports:{},ring:[[31,-89],[38,-89],[38,-79],[31,-79]]}
 const aircraft=flights.map(f=>({...stamp,id:f.id,key:segmentKey(f),rules:'IFR',rvsm:'approved'}))
 const pairs=[{...stamp,scope:'simulation-envelope',ids:[0,1],keys:flights.map(segmentKey),sector:'ZTL 16',
  wake:{kind:'none'},mode:'eram',trackBased:true,identified:true,trk:false,reliable:true,symbols3:true,
  coordinated:true,altitudesVerified:true}]
 const directives=[{...stamp,sector:'ZTL 16',floor:17000,top:22500,displayable:true,
  ring:[[33.5,-84.3],[33.7,-84.3],[33.7,-84.08],[33.5,-84.08]]}]
 const data={date:'2026-11-13',aircraft,pairs,directives}
 const policy=()=>centerPolicy(world,data,'context')
 async function scan(guard=false){
  const scenario=policy()
  const {events}=await evaluate(flights,'sim',world.airports,{scenario:guard?scenario.guard:scenario,continuous:true})
  return events
 }
 return {world,flights,data,policy,scan}
}
test('Unverified status receives no spacing credit, type lookup preserves source and unknowns',async()=>{
 const {world,flights,data,scan}=setup(30000,1500)
 assert.equal((await scan()).length,0)
 data.aircraft[0].end=4
 assert.equal((await scan())[0].start,4)
 data.aircraft[0].verified=false
 assert.throws(()=>centerPolicy(world,data),/Unbound/)
 flights[1].type='?'
 const p=centerPolicy(world)
 assert.equal(p.aircraft(1,1).cwt,null)
 assert.equal(p.aircraft(0,1).page,12)
 assert.equal(p.aircraft(0,1).rvsm,null)
 assert.equal(p.aircraft(0,1).rules,null)
 assert.equal(p.aircraft(0,1).cwt,'A')
 assert.throws(()=>centerPolicy(world,{date:'2025-11-13'}),/date/)
})
test('Three miles requires both targets in a single charted directive and verified surveillance',async()=>{
 const {data,scan,flights}=setup()
 assert.equal((await scan()).length,0)
 data.pairs[0].reliable=false
 assert.equal((await scan())[0].h,5)
 data.pairs[0].reliable=true
 data.directives[0].end=6
 assert.equal((await scan())[0].start,6)
 data.directives[0].end=10
 data.directives.push(data.directives[0])
 assert.equal((await scan())[0].h,5)
 data.directives.pop()
 data.directives[0].ring[2][1]=data.directives[0].ring[3][1]=-84.15
 for(const f of flights)f.sim[1][2]+=.05
 const [e]=await scan()
 assert.ok(Math.abs(e.start-5)<1e-6)
 data.pairs[0].sector='Model KATL low'
 assert.equal((await scan())[0].start,0)
})
test('Unknown or mixed rules never authorize reductions, overlapping aircraft evidence fails closed',async()=>{
 const {data,scan}=setup()
 data.aircraft[0].rules='VFR'
 assert.equal((await scan())[0].h,5)
 data.aircraft[0].rules='IFR'
 data.aircraft.push(data.aircraft[0])
 assert.equal((await scan())[0].h,5)
 data.aircraft.pop()
 data.pairs[0].scope='observed'
 assert.equal((await scan(true))[0].h,10)
})
test('Wake overlay and 10 NM planning buffer survive index and full-scan pruning',async()=>{
 const {data,scan,flights,policy}=setup(20000,0,.125)
 const [a,b]=flights
 data.pairs[0].wake={kind:'enroute',leader:0,knots:210}
 assert.equal((await scan())[0].h,7)
 assert.equal((await scan(true))[0].h,10)
 const p=policy(),index=reservations({},p)
 index.commit(b,b.sim)
 assert.equal(index.scan(a,a.sim)[0].h,7)
 assert.equal(index.scan(a,a.sim,-Infinity,p.guard,true)[0].h,10)
 assert.equal(guardPair(a,a.sim,b,b.sim,0,10,[],null,p),'Airborne proximity')
 data.pairs=[]
 assert.equal((await scan()).length,0)
 assert.equal((await scan(true))[0].h,10)
})
test('Context retrieval prioritizes wake without granting reduced spacing',()=>{
 const {policy}=setup()
 const separation=policy().describe({t:5,ids:[0,1],context:'Center fallback'})
 const c=classifyCenter({separation,aircraft:[{states:[]},{states:[]}]})
 assert.equal(c.topics[0],'wake')
 assert.equal(c.topics.includes('reduced'),false)
})
test('Pair expiry, FL230 boundary and missing scope prevent stale three-mile credit',async()=>{
 const {flights,data,scan}=setup()
 data.pairs[0].end=5
 assert.equal((await scan())[0].start,5)
 data.pairs[0].end=10
 data.directives[0].top=24000
 for(const f of flights)f.sim[1][3]=23500
 assert.ok(Math.abs((await scan())[0].start-30/3.5)<1e-6)
 data.pairs[0].scope='observed'
 assert.equal((await scan())[0].start,0)
 data.pairs[0].keys.reverse()
 assert.throws(()=>centerPolicy({flights},data),/Unbound pair/)
})
test('Context review recomputes the starting population, keeps the packed scans and verifies both floors',async()=>{
 const {review}=await import('../public/ztl/fleet-review.js')
 const {world,flights}=setup(30000,1500)
 world.fleet={scans:{}}
 for(const f of flights){
  f.route=[]
  f.coverage={from:'KLOC'}
  f.fleet=f.id?{reason:'fixed'}:{path:f.sim,delay:0}
 }
 world.separationPolicy=centerPolicy(world,undefined,'context')
 const run=await review(world,{n:1,provider:'mock',propose:async p=>{
  assert.deepEqual(p.limits,[5,2000])
  return {caseId:p.caseId,choice:0}
 }})
 assert.equal(run.accepted,1)
 assert.equal(run.net,-1)
 assert.equal(run.scans['context/10000/sim'].events.length,0)
 assert.deepEqual(world.fleet.scans,{})
})
test('A named evidence run cannot escape its private checkpoint directory',async()=>{
 const {studyDirectory}=await import('../scripts/center-study-dir.js')
 assert.notEqual(studyDirectory('day-a').href,studyDirectory('day-b').href)
 assert.throws(()=>studyDirectory('../cross'),/Invalid/)
})

test('Default standardized screen and verifier agree on strict separation at FL410 and above',async()=>{
 for(const [z,dz,dx,expected] of [
  [35000,1000,.07,false],[35000,999,.07,true],[40000,1000,.07,false],
  [40001,1000,.07,true],[42000,2000,.07,false],[42000,1999,.07,true],[34000,0,.12,false]
 ]){
  const {world,flights}=setup(z,dz,dx)
  const p=centerPolicy(world)
  assert.equal(p.mode,'standardized')
  assert.equal(p.aircraft(0,0).rvsm,null)
  const [a,b]=flights
  const index=reservations({},p)
  index.commit(b,b.sim)
  assert.equal(index.scan(a,a.sim).length,Number(expected))
  assert.equal(Boolean(guardPair(a,a.sim,b,b.sim,0,10,[],null,p)),expected)
  for(const scenario of [p,p.guard]){
   const {events}=await evaluate(flights,'sim',{},{scenario})
   assert.equal(events.length,Number(expected))
  }
 }
 assert.throws(()=>centerPolicy(setup().world,undefined,'wrong'),/Unknown separation/)
})
test('Standardized mode honors time-limited adverse RVSM evidence, even during an overlap',async()=>{
 const {world,flights,data}=setup(34000,1500)
 for(const rvsm of ['negative','degraded']){
  const evidence={...data,aircraft:[...data.aircraft,{...data.aircraft[0],start:3,end:8,rvsm}]}
  const p=centerPolicy(world,evidence)
  for(const scenario of [p,p.guard]){
   const {events}=await evaluate(flights,'sim',{},{scenario})
   assert.deepEqual(events.map(e=>[e.start,e.end,e.v]),[[3,8,2000]])
  }
 }
})
test('Standardized mode retains verified wake overlays and qualified sector reductions',async()=>{
 const {world,flights,data}=setup(20000,0,.075)
 async function limits(){
  const p=centerPolicy(world,data)
  return Promise.all([p,p.guard].map(async scenario=>(await evaluate(flights,'sim',{},{scenario})).events.map(e=>e.h)))
 }
 assert.deepEqual(await limits(),[[],[]])
 data.directives=[]
 assert.deepEqual(await limits(),[[5],[5]])
 data.pairs[0].wake={kind:'enroute',leader:0,knots:210}
 assert.deepEqual(await limits(),[[7],[7]])
})
test('Center scan uses the selected model and discards stale scans',async()=>{
 const {scanArtcc}=await import('../public/ztl/artcc.js')
 const {world}=setup(35000,1000)
 world.separationPolicy=centerPolicy(world)
 assert.equal((await scanArtcc(world,'luna')).count,0)
 world.separationPolicy=centerPolicy(world,undefined,'context')
 assert.equal((await scanArtcc(world,'luna')).count,1)
 assert.equal(await scanArtcc(world,'luna',undefined,()=>true),undefined)
})
