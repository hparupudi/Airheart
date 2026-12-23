import test from 'node:test'
import assert from 'node:assert/strict'
import {Ledger} from '../public/ztl/ledger.js'
import {fixture,setup,exercise} from '../public/ztl/exercise.js'
import {owner,geography} from '../public/ztl/authority.js'
import {decideAt,propose,commitTrial} from '../public/ztl/causal.js'
import {compare,forecast} from '../public/ztl/probe.js'
import {loss,detect} from '../public/ztl/traffic.js'

function pending(config=fixture(),method='manual'){
 const l=new Ledger(config)
 l.batch(setup())
 let n=0
 const send=(type,data={})=>l.append({id:'e'+(++n),flight:'EX1',time:l.snapshot().time,source:'West',recipient:'East',type,...data})
 const out={transferId:'X',version:1},back={...out,source:'East',recipient:'West',ack:true}
 const evaluate=(version=1)=>send('evaluate',{...back,version,track:'EX1',restrictionsReviewed:true})
 const accept=(version=1)=>send('accept',{...back,version})
 const deliver=()=>l.snapshot().flights.EX1.notices.filter(n=>!n.superseded&&!n.delivered).forEach(n=>send('delivery',{source:n.source,recipient:n.recipient,notice:n.id}))
 send('initiate',{transferId:'X',expires:300,method,conditions:{time:20,entry:true}})
 const enter=()=>{
  send('radio',{source:'East',recipient:'EX1'})
  send('observe',{track:'EX1',entry:'East',time:20,value:[20,33,-85,30000,300,90]})
 }
 return {l,send,out,back,evaluate,accept,deliver,enter}
}
test('Tower overhead, bounded configurations, advisory exception and ledger precedence',()=>{
 const p=[0,33.64,-84.43,1600,100,0],a={K:{p:[33.64,-84.43,1000],tower:true,app:'A80'}}
 const f={id:'EX1',origin:['K'],dest:['?'],sim:[p]}
 assert.deepEqual(owner(f,0,a),['Tower','K'])
 const {l}=pending()
 assert.equal(owner(f,0,a,{ledger:l})[1],'Exercise West')
 const c=fixture(),w=c.windows[0]
 w.volumes=[{position:'East',bottomFt:1000,topFt:1601,ring:[[32,-85],[35,-85],[35,-84],[32,-84]]}]
 w.combined={East:'West'}
 assert.equal(geography(f,p,a,c)[1],'Exercise West')
 w.volumes[0].topFt=1600
 assert.equal(geography(f,p,a,c),undefined)
 a.K.tower=false
 assert.equal(geography(f,[0,33.64,-84.43,null],a)[0],'Advisory')
})
test('Nominal and reverse, repeated minimum fuel delivery, arbitrary seeks and routine zero calls',()=>{
 for(const reverse of [false,true]){
  const {ledger,config}=exercise(reverse),copy=new Ledger(config)
  for(const e of JSON.parse(JSON.stringify(ledger.log)))copy.append(e)
  for(const t of [300,20,200,50,0,300])assert.deepEqual(copy.snapshot(t),ledger.snapshot(t))
  const f=ledger.snapshot().flights.EX1
  assert.equal(f.owner,reverse?'West':'Tower');assert.equal(f.version,4)
  assert.equal(f.notices.filter(n=>n.kind==='minimumFuel'&&n.delivered).length,3)
  assert.ok(!f.priority&&!f.emergency&&f.request.status==='pending')
  assert.equal(decideAt(ledger,300,{infer:()=>assert.fail()}).calls,0)
 }
})
test('No boundary or late acceptance transfers control. Duplicate, misaddressed and stale messages fail',()=>{
 const {l,send,enter,out,back,evaluate,accept,deliver}=pending()
 enter();deliver()
 assert.throws(()=>send('commit',out))
 assert.throws(()=>send('evaluate',{...back,track:'other',restrictionsReviewed:true}))
 evaluate()
 assert.throws(()=>send('accept',{...back,source:'Tower'}))
 accept()
 assert.throws(accept)
 assert.throws(()=>l.append(l.log.at(-1)))
 assert.equal(l.snapshot().flights.EX1.owner,'West')
 send('commit',out)
 assert.throws(()=>send('commit',out))
})
test('Late minimum fuel, delay monitoring, stale package and delivery recovery',()=>{
 const {l,send,evaluate,accept,enter,deliver,out}=pending()
 evaluate();accept()
 send('minimumFuel',{source:'EX1',value:true})
 send('delay',{value:40})
 assert.throws(()=>send('commit',out))
 evaluate(3);accept(3);enter()
 assert.throws(()=>send('commit',{...out,version:3}),/Undelivered/)
 deliver()
 assert.throws(()=>send('delivery',{notice:'X/3/minimumFuel'}))
 send('commit',{...out,version:3})
 assert.ok(l.snapshot().flights.EX1.delayReview)
})
test('Changed clearance, incorrect readback, inferred route and cancellation retain history',()=>{
 const {l,send,accept,evaluate,out}=pending()
 evaluate();accept()
 assert.throws(()=>send('issue',{revision:2,affected:[],text:'early'}),/Receiving/)
 send('coordinate',{...out,source:'East',recipient:'West',ack:true})
 send('issue',{revision:2,value:{altitudeFt:30000},text:'test',affected:['Tower'],coordination:[{position:'Tower',revision:2,ack:true,from:0,until:10}]})
 send('readback',{source:'EX1',recipient:'West',revision:3,value:'incorrect'})
 send('inferred',{value:{altitudeFt:31000}})
 const f=l.snapshot().flights.EX1
 assert.equal(f.assigned.altitudeFt,30000);assert.ok(f.readbackError)
 assert.throws(()=>send('commit',out))
 send('coordinate',{...out,version:4,source:'East',recipient:'West',ack:true})
 send('withdraw',{revision:4,text:'cancel',affected:[]})
 assert.equal(l.snapshot().flights.EX1.assigned,null)
 assert.equal(l.snapshot().flights.EX1.history[2].source,'West')
})
test('Aborted transfer, timeout, automation outage, failed contact and expired agreement',()=>{
 for(const type of ['timeout','cancel']){
  const {send,out,l}=pending()
  send(type,{...out,time:type==='timeout'?300:5})
  assert.throws(()=>send('commit',out));assert.equal(l.snapshot().flights.EX1.owner,'West')
 }
 const a=pending(fixture(),'automated')
 a.evaluate();a.accept();a.send('link',{online:false});assert.throws(()=>a.send('commit',a.out),/Automation/)
 const b=pending()
 b.evaluate();b.accept();b.enter();b.send('lost',{recipient:'EX1'})
 assert.throws(()=>b.send('commit',b.out))
 const c=fixture();c.windows[0].agreements.forEach(a=>a.until=0)
 assert.throws(()=>pending(c,'prearranged').evaluate(),/authority/)
})
test('Point out and traffic coordination have no implicit control or radio effect',()=>{
 const {l,send}=pending()
 const h={transferId:'P',version:1,source:'East',recipient:'West',ack:true}
 send('pointOut',{transferId:'P',expires:50,limits:'exercise limit',method:'manual'})
 send('evaluate',{...h,track:'EX1',restrictionsReviewed:true})
 send('delivery',{notice:'P/1/rvsm'})
 send('approvePoint',h)
 assert.deepEqual([l.snapshot().flights.EX1.owner,l.snapshot().flights.EX1.radio],['West','West'])
})
test('Third-sector coordination and conflicting or incomplete tracks prevent commit',()=>{
 for(const z of [30000,null,35000]){
  const {l,send,out,evaluate,accept,enter,deliver}=pending()
  l.batch(setup('EX2','Tower',33,-85,z).filter(e=>z!==null||e.type!=='identify'))
  send('context',{affected:['Tower']})
  evaluate(2);accept(2);deliver();enter()
  const commit=()=>send('commit',{...out,version:2})
  assert.throws(commit,/Affected/)
  send('coordinate',{...out,source:'Tower',recipient:'West',ack:true,version:2})
  if(z===35000)commit()
  else assert.throws(commit,/traffic/)
 }
})
test('Malfunction, emergency and simultaneous safety duties invalidate acceptance',()=>{
 for(const type of ['emergency','malfunction','TCAS','TAWS']){
  const {send,evaluate,accept,enter,deliver,out,l}=pending()
  evaluate();accept()
  send(type,{source:'EX1',value:type==='malfunction'?{navigation:'lost'}:true})
  evaluate(2);accept(2);deliver();enter()
  assert.throws(()=>send('commit',{...out,version:2}),/review/)
  assert.equal(l.snapshot().flights.EX1.owner,'West')
  if(['TCAS','TAWS'].includes(type)){
   assert.throws(()=>send(type,{source:'EX1',value:false,time:40}))
   send(type,{source:'EX1',value:false,completed:true,separationObserved:true})
  }
 }
 const {l,send,out,evaluate,accept,enter,deliver}=pending()
 evaluate();accept();enter();deliver()
 const e={time:20,source:'West',flight:'EX1'}
 assert.throws(()=>l.batch([{...e,...out,id:'c',type:'commit',recipient:'East'},{...e,id:'a',type:'alert',recipient:'EX1',kind:'traffic'}]))
 assert.equal(l.log.at(-1).type,'alert')
 deliver();send('resolved',{independent:true});send('commit',out)
})
test('Position relief requires a current briefing, assumption, release and review',()=>{
 const {l,send}=pending(),b={to:'Relief',checked:true,ack:true,weather:true,status:true,traffic:true,communications:true,questions:true}
 send('preview',b);send('brief',b);send('request',{value:'open'})
 assert.throws(()=>send('assume',b))
 for(const type of ['brief','assume','release'])send(type,b)
 send('reviewPosition',{...b,equipment:true,omissionsChecked:true,signed:true})
 assert.equal(l.snapshot().roles.West.operator,'Relief')
 assert.equal(l.snapshot().flights.EX1.owner,'West')
})

function crossing(){
 const l=new Ledger(fixture())
 for(const [id,x,heading] of [['EX1',-85,90],['EX2',-84.68,270]]){
  l.batch(setup(id,'West',33,x,30000,heading))
  l.append({flight:id,id:'context-'+id,type:'context',source:'West',time:0,authorization:{
   scope:'vertical',from:0,until:400,verified:true,owner:'West',coordinated:[]},
   terrain:true,recovery:true,noticeReview:true,restrictions:[],limits:{minFt:25000,maxFt:35000},probeUntil:50})
 }
 return l
}
test('Causal packet, choice and cache key are invariant under divergent future evidence',()=>{
 function run(n){
  const l=crossing(),cache=new Map()
  for(const [i,type] of ['observe','inferred','issue'].entries())l.append({
   id:'later'+i,flight:'EX1',source:'West',time:45+i,type,track:'EX1',text:'future '+n,
   revision:4,affected:[],value:i?{destination:'later'+n}:[45,33,n,30000,300,90]})
  const result=decideAt(l,0,{seed:14,cache,infer:p=>{assert.ok(Object.isFrozen(p.input.traffic[0].forecast[0]));return 0}})
  assert.equal(result.disposition,'proposal');assert.equal(result.calls,1)
  assert.equal(decideAt(l,0,{seed:14,cache,infer:()=>assert.fail()}).calls,0)
  assert.throws(()=>commitTrial(l,result.trial,0),/Backdated/)
  return [result,[...cache.keys()]]
 }
 assert.deepEqual(run(-82),run(-89))
})
test('Local, mock and cache trials recheck versions and reject partial joint commits',()=>{
 const l=crossing(),r=decideAt(l,0)
 assert.equal(r.disposition,'proposal')
 const a=r.trial.actions[0],b={...a,id:'EX2',deltaFt:-a.deltaFt}
 for(const origin of ['local','mock','baseline','cache','replay']){
  assert.throws(()=>propose(l,0,[{...a,at:-1}],origin))
  assert.throws(()=>propose(l,0,[a,{...b,position:'East'}],origin))
 }
 const trial=propose(l,0,[a,b])
 const bad=structuredClone(trial);bad.actions[1].deltaFt=1
 assert.throws(()=>commitTrial(l,bad,0));assert.ok(!l.snapshot().flights.EX1.trial)
 commitTrial(l,trial,0)
 assert.equal(l.snapshot().flights.EX2.trial.length,3)
 assert.throws(()=>commitTrial(l,r.trial,0),/Stale/)
 const other=crossing(),choice=decideAt(other,0,{infer:()=>0})
 other.append({id:'failure',source:'West',flight:'EX1',type:'sensor',time:0,value:{available:false}})
 assert.throws(()=>commitTrial(other,choice.trial,0),/Stale/)
 assert.equal(decideAt(other,0).disposition,'humanReview')
})
test('Continuous geometry covers between-sample encounters below dashboard floor, exact vertical threshold and RVSM change',()=>{
 const f=crossing().snapshot().flights.EX1
 const p=[[0,33,-85,6000,300,0],[10,33,-84.78,6000,300,0]]
 const q=[[0,33,-84.78,6000,300,0],[10,33,-85,6000,300,0]]
 assert.equal(compare(f,f,p,q),'proximity')
 assert.equal(loss(p[0],q[0]),false)
 assert.deepEqual(detect([p,q].map((sim,id)=>({sim,id,hex:String(id)})),[]),[])
 for(const r of p)r[3]=30000
 for(const r of q)r[3]=31000
 assert.equal(compare(f,f,p,q),'clear')
 assert.equal(compare({...f,rvsm:'degraded'},f,p,q),'proximity')
 assert.equal(compare({...f,wake:null},f,p,q),'unknown')
 assert.equal(forecast(f,700).length,0)
})

import {prerequisites,distanceNM} from '../public/ztl/applicability.js'
test('Scope gates for aids, releases, report age, holds, weather, reference, speed and deviations',()=>{
 assert.throws(()=>distanceNM({value:3,unit:'m'}))
 assert.equal(distanceNM({value:3,unit:'NM'}),3)
 const from=0,until=50,source='exercise',aid={from,until,key:'FIX',status:'available',coverage:true}
 const valid={weather:{from,until,source},route:['FIX'],aids:[aid],pressureRequired:true,pressure:{from,until,source,hPa:1013},
  hold:{fix:'FIX',legs:[1],limit:'FIX',expectFurther:40},release:{from,until},speed:{kt:200,reference:'IAS',from,until},
  deviation:{volumes:[{id:'V',from,until,status:'scheduled'}],coordinated:['V']}}
 assert.deepEqual(prerequisites(valid,30),[])
 for(const edit of [{release:{from,until:20}},{weather:{}},{pressure:null},{hold:{delay:20}},{aids:[aid,aid]},
  {aids:[{...aid,status:'suspected'}]},{speed:{kt:250,reference:'GS'}},{deviation:{...valid.deviation,coordinated:[]}},
  {request:{status:'pending',remindAt:12}},{urgent:{due:10}},{reportDue:20},{approach:{intercept:true}}])
  assert.ok(prerequisites({...valid,...edit},30).length)
})
import {evaluateDecision} from '../public/ztl/evaluator.js'
import {describe} from '../public/ztl/solver.js'
import {planning} from '../planning.js'
import {guide} from '../guide.js'
import {expand} from '../context.js'
test('Retrospective sources cannot enter causal plans or evaluation',()=>{
 for(const run of [describe,planning,guide])assert.throws(()=>run({},{mode:'causal'}),/Retrospective/)
 assert.throws(()=>expand({},{},{mode:'causal'}),/Retrospective/)
 const l=crossing(),s=l.snapshot(),a=forecast(s.flights.EX1,0),b=forecast(s.flights.EX2,0)
 const clear=forecast(s.flights.EX1,0,120,2000)
 assert.equal(evaluateDecision(s,{EX1:a,EX2:b},{EX1:clear}).verifiedResolutions,1)
 assert.equal(evaluateDecision(s,{EX1:clear,EX2:b},{EX1:a}).newConflicts,1)
 assert.equal(evaluateDecision(s,{EX1:a},{}).unknown,1)
})
test('A requested change, agreement conditions and evidence of delivery must match the current version',()=>{
 const {l,send,back,out,evaluate,accept,enter,deliver}=pending()
 send('requestChange',{...back,change:'fix'})
 assert.throws(()=>evaluate(2))
 send('amend',{...out,version:2,addressed:'fix',conditions:{fix:'X',altitudeFt:30000}})
 evaluate(3);accept(3);enter()
 assert.throws(()=>send('delivery',{notice:'X/3/rvsm',version:2}))
 deliver()
 assert.throws(()=>send('commit',{...out,version:3}),/Agreed fix/)
 send('observe',{time:21,value:[21,33,-85,30000,300,90],entry:'East',fix:'X',track:'EX1'})
 send('commit',{...out,version:3})
 assert.equal(l.snapshot().flights.EX1.owner,'East')
})
test('Explicit crew reports, other recipients, revocation and unknown inputs',()=>{
 const {l,send}=pending()
 send('fuelEstimate',{value:10})
 assert.ok(!l.snapshot().flights.EX1.minimumFuel)
 assert.throws(()=>send('minimumFuel',{value:true}))
 assert.throws(()=>send('priority',{reviewed:true,value:true,evidence:'estimate'}))
 send('emergency',{source:'EX1',recipients:['Tower'],value:true})
 send('priority',{reviewed:true,value:true,evidence:'crew report'})
 assert.ok(l.snapshot().flights.EX1.notices.some(n=>n.recipient==='Tower'))
 send('emergency',{source:'EX1',value:false})
 assert.ok(!l.snapshot().flights.EX1.priority)
 send('identificationLost')
 assert.throws(()=>send('identify',{method:'address',evidence:true,track:'EX1',until:30}))
 assert.throws(()=>send('formation',{value:{members:['EX1']}}))
 send('formation',{value:{members:['EX1','EX2'],extentNM:1},confirmed:true})
 assert.ok(l.snapshot().flights.EX1.review.includes('Formation review'))
})
test('Decision clock rejects backdated events and reads do not rewind it',()=>{
 const l=crossing()
 decideAt(l,10);l.snapshot(1)
 assert.throws(()=>l.advance(2),/Backdated/)
 assert.throws(()=>l.append({id:'old',type:'request',source:'EX1',flight:'EX1',time:5}),/Backdated/)
})
