// All clearances, surveillance modes and authorizations below are synthetic.
import test from 'node:test'
import assert from 'node:assert/strict'
import {aircraft,assess,classes,evidenceAt} from '../public/ztl/separation.js'
import {rules,radar,vertical,wake} from '../public/ztl/separation-rules.js'
import {observation,parameters} from '../public/ztl/telemetry.js'
import {analyze} from '../public/ztl/encounters.js'
import {guardPair,guardPlan} from '../public/ztl/guard.js'
import {memberships} from '../public/ztl/geography.js'

const [ok,suspect,unknown,poor,confirmed]=classes
const plane=(id,x)=>aircraft({id,baro:8000,rules:'IFR',...x})
const center={mode:'eram',identified:true,trk:false,altitudesVerified:true,coordinated:true,wake:{kind:'none'}}
const terminal={...center,mode:'fusion',symbol:true,isr:false}
const allowed={...terminal,authorized:true}
const check=(nm,ft,c=center,a={},b={},error)=>assess(plane(0,a),plane(1,b),nm,ft,c,error).classification
test('rule records are traceable and independently identified',()=>{
 for(const [id,r] of Object.entries(rules)){
  assert.equal(id,r.id)
  assert.ok(r.name&&r.applies&&r.requires&&r.source.includes('7110.65BB'))
 }
})
test('ERAM equality is clear, a simultaneous inside pair is suspected only',()=>{
 assert.equal(check(5,0),ok)
 assert.equal(check(4,999),suspect)
 assert.equal(check(4,1000),ok)
 assert.equal(check(4,0,{...center,independentFinding:{verified:true}}),suspect)
 assert.equal(check(4,0,{...center,independentFinding:{verified:true,operational:true,reference:'synthetic case'}}),confirmed)
})
test('terminal distance alone cannot establish a surveillance reduction',()=>{
 assert.equal(check(4,0,terminal),ok)
 assert.equal(check(4,0,{...terminal,isr:true}),suspect)
 assert.equal(check(4,0,{...terminal,symbol:null}),unknown)
 assert.equal(check(4,0,{...terminal,trk:true}),unknown)
 assert.equal(check(4,0,{...terminal,mode:'stars'}),suspect)
 for(const [mode,range] of [['asr',40],['mssr',60]]){
  assert.equal(radar({...terminal,mode,range},4000).h,5)
  assert.equal(radar({...terminal,mode,range:range-.01},4000).h,3)
 }
})
test('ERAM reduction needs all five site conditions and a qualifying mode',()=>{
 const c={...center,directive:true,inArea:true,displayable:true,reliable:true,symbols3:true,trackBased:true}
 assert.equal(radar(c,23000).h,3)
 assert.equal(radar(c,23001).h,5)
 for(const k of ['directive','inArea','displayable','reliable','symbols3','trackBased'])assert.equal(radar({...c,[k]:false},20000).h,5)
})
test('RVSM, crossing FL290 and high operations',()=>{
 const a={baro:30000,rvsm:'approved'},b={...a,baro:31000}
 assert.equal(check(1,1000,center,a,b),ok)
 assert.equal(check(1,1000,center,a,{...b,rvsm:'negative'}),suspect)
 assert.equal(check(1,1000,center,a,{...b,rvsm:null}),unknown)
 assert.equal(vertical(28999,30000,true),1000)
 assert.equal(vertical(41000,40000),1000)
 assert.equal(vertical(41001,40000),2000)
 assert.equal(vertical(61000,62000,false,{militaryPair:true}),5000)
 assert.equal(vertical(46000,47000,false,{oceanicSupersonic:true}),4000)
 assert.equal(radar(center,60000).h,10)
})
const final={runway:'09L',approach:'ILS'}
const other={runway:'09R',approach:'ILS'}
test('final inside 10 NM, occupancy, tower display and independent wake',()=>{
 const c={...allowed,procedure:'final',established:true,finalNM:10,occupancy:50,rotArrivals:250,representative:true,rotCurrent:true,ctrd:true,quickGlance:true,turnoffsVisible:true,towerVisible:true}
 assert.equal(check(2.5,0,c,final,final),ok)
 assert.equal(check(2.49,0,c,final,final),suspect)
 assert.equal(check(2.5,0,{...c,rotArrivals:249},final,final),unknown)
 assert.equal(check(2.5,0,{...c,occupancy:51},final,final),unknown)
 assert.equal(check(4,0,{...c,wake:{kind:'threshold',lead:'B',follow:'I',atThreshold:true}},final,final),suspect)
 assert.equal(check(4,0,{...c,wake:undefined},final,final),unknown)
})
test('independent NTZ monitoring, dependent stagger and turn-on restrictions',()=>{
 const c={...allowed,procedure:'independent',dual:true,ntz:true,published:true,monitored:true,sameFinalProtected:true,established:true,parallel:true,spacing:3600}
 assert.equal(check(.8,0,c,final,other),ok)
 assert.equal(check(.8,0,{...c,authorized:null},final,other),unknown)
 assert.equal(check(.8,0,{...c,ntz:false},final,other),unknown)
 assert.equal(check(.8,0,{...c,turnOn:true},final,other),suspect)
 const dep={...c,procedure:'dependent',staggered:true}
 assert.equal(check(1,0,dep,final,other),ok)
 assert.equal(check(1,0,{...dep,spacing:3601},final,other),suspect)
 assert.equal(check(1.9,0,{...dep,spacing:8301},final,other),suspect)
})
test('passing and visual require affirmative, monitored evidence',()=>{
 const c={...allowed,procedure:'passing',normalRefresh:true,monitored:true,noTouch:true,crossed:true,angle:15}
 assert.equal(check(1,0,c),ok)
 assert.equal(check(1,0,{...c,angle:14}),unknown)
 const visual={...allowed,procedure:'visual',inCommunication:true,otherReachable:true,converging:false,inSight:true,maintainVisual:true,acknowledged:true,weather:true,before:true,after:true,trafficIssued:true,performanceChecked:true,superLead:false,merge:false}
 assert.equal(check(1,0,visual),ok)
 for(const k of ['authorized','acknowledged','before','after'])assert.equal(check(1,0,{...visual,[k]:false}),unknown)
 assert.equal(check(1,499,{...visual,merge:true}),unknown)
 assert.equal(check(1,0,{...visual,converging:true}),unknown)
 assert.equal(check(1,0,{...visual,procedure:'multiple',parallel:true,spacing:2000,established:true,advised:true,noOvertake:true,centerlines:true},final,other),ok)
})
test('same-runway RNAV, simultaneous departures, independent time and distance wake rules',()=>{
 const c={...allowed,procedure:'departure',sameAirport:true,performanceChecked:true,idNM:1,turnNM:2,angle:10,bothRnavSid:true}
 const a={departure:'SID1',runway:'09L'},b={departure:'SID2',runway:'09R'}
 assert.equal(check(1,0,c,a,a),ok)
 assert.equal(check(1,0,{...c,bothRnavSid:false},a,a),unknown)
 assert.equal(check(1,0,{...c,procedure:'simultaneous',parallel:true,spacing:2500,angle:15,sameDirection:true},a,b),ok)
 assert.equal(check(6,0,{...terminal,wake:{kind:'takeoff',lead:'A',follow:'I',spacing:0,elapsed:179}}),suspect)
 assert.equal(wake({kind:'behind',lead:'B',follow:'I'}).h,5)
 assert.equal(wake({kind:'enroute',lead:'super',level:24000,knots:249,follow:'small'}).h,8)
 assert.equal(check(9,0,{...terminal,wake:{kind:'nowgt'}}),suspect)
})
test('mixed service and formation membership cannot be inferred',()=>{
 for(const service of ['B','C']){
  const c={...terminal,service,weightId:0,weightLb:25000,jet:true},a={airspace:service},b={...a,rules:'VFR'}
  assert.equal(check(1,500,c,a,b),ok)
  assert.equal(check(1,100,c,a,b),service==='B'?suspect:unknown)
  assert.equal(check(1,100,{...c,weightLb:16000,jet:false,resolved:true,assignedCourses:true},a,b),ok)
 }
 assert.equal(check(.1,0,{formationUnit:true,established:true,authorized:true}),ok)
 assert.equal(check(.1,0,{formationUnit:true}),unknown)
 assert.equal(check(6,0,center,{formation:'standard'},{formation:'standard'}),suspect)
})
test('procedural longitudinal time uses verified same-fix evidence',()=>{
 const c={...center,mode:null,authorized:true,procedure:'procedural',enroute:true,sameFix:true,nonDistance:true,speedAdvantage:44,elapsed:180}
 assert.equal(check(1,0,c),ok)
 assert.equal(check(1,0,{...c,elapsed:179}),suspect)
 assert.equal(check(1,0,{...c,speedAdvantage:43}),unknown)
})
test('telemetry retains brackets, refuses ambiguous reports, jumps, sparse interpolation and extrapolation',()=>{
 const a=[0,33,-84,9000,240,90],b=[20,33,-83.99,9000,240,90],path=[a,b]
 const q=observation(path,6)
 assert.deepEqual([q.from,q.to,q.gap,q.age,q.measured,q.valid],[0,20,20,6,false,true])
 assert.equal(observation(path,20).measured,true)
 assert.equal(observation(path,-1).p,null)
 assert.equal(observation(path,21).p,null)
 assert.equal(observation(path,5,parameters({maxGap:15})).p,null)
 assert.equal(observation([a,a,b],0).valid,false)
 assert.equal(observation([a,[20,36,-80,9000,240,90]],10).reason,'jump')
 assert.equal(observation([a,[20,133,-84,9000,240,90]],10).valid,false)
 assert.equal(check(3,980,center,{},{},{nm:.1,ft:50}),unknown)
 assert.throws(()=>parameters({maxGap:-1}))
 assert.equal(assess(plane(0),plane(1),2,0).classification,unknown)
})
const make=(id,nm,gap=10)=>{
 const real=[[0,33+nm/60,-84,8000,220,90],[gap,33+nm/60,-83.99,8000,220,90]]
 return {id,call:'T'+id,hex:'h'+id,sim:real,real}
}
const record=(context,start=0,end=10)=>({side:'real',ids:[1,0],verified:true,source:'synthetic',start,end,context,aircraft:{0:{rules:'IFR'},1:{rules:'IFR'}}})
test('canonical pairs, changing surveillance and independent chronology',async()=>{
 const records=[record(center,0,4),record(terminal,4,6),record(center,6,10)]
 const w={flights:[make(0,0),make(1,4)],airports:{},separationEvidence:records}
 const result=await analyze(w,'real')
 assert.equal(result.events.length,1)
 assert.equal(result.events[0].timeline.length,3)
 assert.equal(result.shortfalls,2)
 assert.equal(result.below,8)
 assert.equal(evidenceAt(records,[0,1],4,'real').context.mode,'fusion')
 assert.deepEqual(evidenceAt([...records,records[0]],[1,0],1,'real'),{})
 assert.ok(memberships([44000,33.64,-84.42,1800]).some(v=>v.kind==='B'))
 assert.equal(memberships([44000,33.64,-84.42,25000]).length,0)
})
test('wake beyond 5 NM is checked separately without changing the common denominator',async()=>{
 const w={flights:[make(0,0),make(1,6)],airports:{},separationEvidence:[record({...terminal,wake:{kind:'behind',lead:'A',follow:'I'}})]}
 const r=await analyze(w,'real')
 assert.equal(r.events.length,0)
 assert.equal(r.additional[0].assessment.classification,suspect)
})
test('same pair exits and recurs within 90 s, same observable inputs give identical reports',async()=>{
 const f=make(0,0,60),g=make(1,4,60)
 f.real.splice(1,0,[30,33,-84,8000,220,90])
 g.real.splice(1,0,[30,33.1,-84,8000,220,90])
 const w={flights:[f,g],airports:{}}
 const a=await analyze(w,'real'),b=await analyze(w,'sim')
 assert.equal(a.events.length,2)
 assert.deepEqual(a,b)
 const sparse=await analyze(w,'real',{settings:{maxGap:10}})
 assert.equal(sparse.counts[poor],2)
 assert.equal(sparse.events[0].assessment.missing.includes('flight rules'),true)
})
test('validator catches between-step secondary conflicts and denies unknown RVSM and stale wake authorization',()=>{
 const f=make(0,0),g=make(1,0)
 g.sim=[[0,32.8,-84,8000,220,0],[1,33.2,-84,8000,220,0]]
 assert.equal(guardPlan({flights:[f,g]},f,f.sim,0,1,[0,2]),'Secondary conflict')
 f.sim.forEach(p=>p[3]=30000);g.sim.forEach(p=>p[3]=31400)
 assert.ok(guardPair(f,f.sim,g,g.sim,0,1))
 f.rvsm=g.rvsm='approved'
 assert.equal(guardPair(f,f.sim,g,g.sim,0,1),undefined)
 assert.match(guardPair(f,f.sim,g,g.sim,0,1,[{...record(terminal),side:'sim',context:{...terminal,wake:{kind:'nowgt'}}}]),/review/)
})
