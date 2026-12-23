import test from 'node:test'
import assert from 'node:assert/strict'
import {resolution} from '../resolution.js'
import {build} from '../trajectory.js'
import {applyEntry} from '../public/ztl/hybrid.js'
import {sample} from '../public/ztl/sample.js'
import {detect} from '../public/ztl/traffic.js'
import {distance} from '../public/engine.js'
const flight=(id,sim)=>({id,rvsm:'approved',wake:{applicable:false},hex:'hex'+id,call:'Test'+id,sim,route:[],origin:['FIELD'],dest:['FIELD'],times:[0,0,sim[0][0],sim.at(-1)[0]]})
const ring=[[29,-92],[39,-92],[39,-75],[29,-75]]
const make=(effect,params={})=>({effect,aircraft:0,intent:'Simulation test',startSec:0,durationSec:0,delaySec:0,level:false,altitudeFt:0,turnDeg:0,speedKt:0,via:[],...params})
function encounter(){
 const flights=[flight(0,[[0,33,-86,30000,302,90],[1200,33,-84,30000,302,90]]),
  flight(1,[[0,32,-85,30000,360,0],[1200,34,-85,30000,360,0]])]
 const [e]=detect(flights,[])
 Object.assign(e,{key:0,kind:'ARTCC',site:'ZTL SW'})
 const row=[e.t,0,e.kind,e.site,'pending'];row.caseId=0
 return {e,w:{flights,airports:{},log:[row],ring}}
}
const decide=(e,w,...actions)=>resolution(e,{actions,instruction:'Test',reason:'Test'},w)
test('Long coordinated moves resolve jointly, never partially, and survive persistence',()=>{
 const {e,w}=encounter(),a=make('profile',{altitudeFt:700,startSec:-450,durationSec:950})
 const b={...a,aircraft:1,altitudeFt:-700}
 assert.equal(decide(e,w,a).audit.ok,false)
 const failed=decide(e,w,a,{...b,effect:'unmodeled coordination'})
 assert.equal(failed.plans.length,0)
 assert.equal(w.flights[0].changed,undefined)
 const entry=decide(e,w,a,b)
 assert.ok(entry.audit.ok,entry.audit.why)
 applyEntry(JSON.parse(JSON.stringify(entry)),w)
 assert.equal(w.log.filter(r=>r.source==='LLM').length,2)
 assert.deepEqual(w.flights.map(f=>sample(f.sim,600)[3]),[30700,29300])
})
test('A 5000 ft sustained offset need not return to the original profile',()=>{
 const {e,w}=encounter()
 const entry=decide(e,w,make('profile',{altitudeFt:5000,startSec:-470}))
 assert.ok(entry.audit.ok,entry.audit.why)
 assert.equal(entry.plans[0].path.at(-1)[3],35000)
})
test('An inserted airborne circuit shifts subsequent events and resolves the crossing',()=>{
 const {e,w}=encounter()
 w.log.push([1050,0,'ARTCC','ZTL SW','Later event'])
 const entry=decide(e,w,make('hold',{durationSec:300,startSec:-450}))
 assert.ok(entry.audit.ok,entry.audit.why)
 applyEntry(entry,w)
 assert.equal(w.flights[0].sim.at(-1)[0],1500)
 assert.equal(w.log[1][0],1350)
})
test('Named routes use actual fixes and reject invented ones',()=>{
 const {e,w}=encounter()
 const f=w.flights[0]
 f.route=[[0,'FIXA',33,-85.3],[1,'FIXB',33,-84.9]]
 const direct=make('direct',{via:['FIXB'],startSec:-300,durationSec:700,delaySec:120})
 for(const a of [direct,{...direct,effect:'route',via:['FIXA','FIXB']}]){
  const p=build(a,e,w)
  assert.ok(p.path.some(r=>Math.abs(r[2]+84.9)<1e-6))
  assert.equal(p.path.at(-1)[0],1320)
 }
 assert.match(decide(e,w,{...direct,via:['UNKNOWN']}).audit.why,/Unknown route fix/)
})
test('A long surface stop moves future messages and cannot create a secondary conflict',()=>{
 const f=flight(0,[[0,33,-85.002,null,6,90],[120,33,-84.998,null,6,90]])
 const g=flight(1,[[0,32.998,-85,null,7,0],[120,33.002,-85,null,7,0]])
 const w={flights:[f,g],airports:{FIELD:{p:[33,-85,1100],tower:true,run:[]}},log:[[100,0,'Ground','FIELD','Later event']],ring}
 const [e]=detect(w.flights,[])
 Object.assign(e,{kind:'Ground',site:'FIELD'})
 const a=make('stop',{startSec:10-e.t,delaySec:380})
 const entry=decide(e,w,a)
 assert.ok(entry.audit.ok,entry.audit.why)
 assert.equal(entry.plans[0].path.at(-1)[0],500)
 const same=decide(e,w,{...a,durationSec:380},make('pace',{aircraft:1}))
 assert.ok(same.audit.ok,same.audit.why)
 assert.deepEqual(same.plans,entry.plans)
 assert.equal(decide(e,w,make('pace')).audit.why,'No trajectory change')
 assert.equal(decide(e,w,{...a,durationSec:200}).audit.ok,false)
 w.flights.push(flight(2,[[150,33,-85.002,null,6,0],[160,33,-85.002,null,6,0]]))
 assert.equal(decide(e,w,a).audit.why,'Secondary conflict')
})
test('Taxi amendments require connected named geometry',()=>{
 const f=flight(0,[[0,33,-85.002,null,6,90],[120,33,-84.998,null,6,90]])
 const field={lines:[['A',[[33,-85.002],[33.001,-85]]],['B',[[33.001,-85],[33,-84.998]]]]}
 const w={flights:[f],log:[],airports:{FIELD:field}},e={ids:[0],t:45,site:'FIELD'}
 const a=make('taxiRoute',{startSec:-45,durationSec:120,via:['A','B']})
 const p=build(a,e,w)
 assert.ok(p.path.some(v=>Math.abs(v[1]-33.001)<1e-8))
 assert.throws(()=>build({...a,via:['B','A']},e,w),/connected/)
})
function arrivals(){
 const field={p:[33,-85,1000],tower:true,run:[['09L','27R',33,-85,33,-84.97,150],['09R','27L',32.99,-85,32.99,-84.97,150]]}
 const f=flight(0,[[0,33,-85.2,3000,121,90],[299,33,-85.00067,1010,121,90],[300,33,-85,null,121,90],[310,33,-84.99334,null,120,90]])
 const g=flight(1,[[320,33,-85,null,0,90],[335,33,-85,null,15,90]])
 const log=[[235,0,'Tower','FIELD','Cleared to land runway 09L.'],[320,1,'Tower','FIELD','Cleared for takeoff runway 09L.']]
 const w={flights:[f,g],airports:{FIELD:field},log,ring}
 const marker=[300,0,'Tower','FIELD','Pending'];marker.caseId=0;log.push(marker)
 const e={key:0,t:300,end:300,gap:20,kind:'Tower',site:'FIELD',rw:'9L',type:'runway',ids:[0,1]}
 return {e,w}
}
test('A go-around adds a climb and schedules a later approach',()=>{
 const {e,w}=arrivals()
 const entry=decide(e,w,make('goAround',{startSec:-180,durationSec:240,altitudeFt:1500}))
 assert.ok(entry.audit.ok,entry.audit.why)
 assert.ok(sample(entry.plans[0].path,240)[3]>3500)
 assert.equal(entry.plans[0].path.at(-1)[0],550)
})
test('Runway reassignment changes both the actual landing geometry and the slot',()=>{
 const {e,w}=arrivals()
 const entry=decide(e,w,make('runway',{startSec:-290,via:['09R']}))
 assert.ok(entry.audit.ok,entry.audit.why)
 const p=sample(entry.plans[0].path,300)
 assert.ok(distance({lat:p[1],lon:p[2]},{lat:32.99,lon:-85})<.001)
 applyEntry(entry,w)
 assert.match(w.log[0][4],/runway 09R/)
 assert.equal(detect(w.flights,w.log).filter(e=>e.type==='runway').length,0)
})
test('Direct and amended routes can clear a conflict and replace the flown segment',()=>{
 const {e,w}=encounter(),f=w.flights[0]
 f.sim=[[0,32.8,-86,30000,303,90],[600,33,-85,30000,303,90],[1200,32.8,-84,30000,303,90]]
 f.route=[[0,'WEST',32.8,-85.3],[1,'EAST',32.8,-84.7]]
 for(const [effect,via] of [['direct',['EAST']],['route',['WEST','EAST']]]){
  const result=decide(e,w,make(effect,{startSec:-e.t,durationSec:1200,via}))
  assert.ok(result.audit.ok,result.audit.why)
  assert.ok(sample(result.plans[0].path,600)[1]<32.81)
 }
})
test('An alternate named taxi path can resolve a crossing through the independent verifier',()=>{
 const f=flight(0,[[0,33,-85.002,null,6,90],[120,33,-84.998,null,6,90]])
 const g=flight(1,[[40,32.9998,-85,null,7,0],[80,33.0002,-85,null,7,0]])
 const field={p:[33,-85,1100],tower:true,run:[],lines:[['A',[[33,-85.002],[33.001,-85]]],['B',[[33.001,-85],[33,-84.998]]]]}
 const w={flights:[f,g],airports:{FIELD:field},log:[],ring}
 const [e]=detect(w.flights,[])
 Object.assign(e,{kind:'Ground',site:'FIELD'})
 const result=decide(e,w,make('taxiRoute',{startSec:-e.t,durationSec:120,via:['A','B']}))
 assert.ok(result.audit.ok,result.audit.why)
})
