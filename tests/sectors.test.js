import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Network,sectorReplay} from '../public/ztl/sector-agents.js'
import {terminalDecision,terminalPermit,scenario,clearWeather,visualAccepted} from '../public/ztl/sector-rules.js'
import {centerSector,sectorAt,finalAxis} from '../public/ztl/sector-map.js'
import {charts} from '../public/ztl/sector-volumes.js'
import {useAtlantaAirspace} from '../public/ztl/geography.js'
import {ends} from '../public/ztl/runway-reference.js'
import {sectorTrials} from '../public/ztl/sector-trials.js'
const {airports,ring}=JSON.parse(gunzipSync(readFileSync(new URL('../public/ztl/region.json',import.meta.url))))
useAtlantaAirspace(airports)
const region={airports,ring}
const p=(site,z)=>[45000,...airports[site].p.slice(0,2),z,140,0]
test('chart layers switch in altitude, with explicit residual and external positions',()=>{
 assert.equal(charts.length,20)
 for(const v of charts){
  assert.ok(v.floor<v.top&&v.ring.length>=3)
  assert.ok(v.ring.every(([y,x])=>y>=31&&y<=38&&x< -78&&x> -90))
 }
 const sector=z=>centerSector(p('KCLT',z),region)
 assert.equal(sector(23999),'ZTL 30')
 assert.equal(sector(24000),'ZTL 33')
 assert.equal(sector(35000),'ZTL 28')
 assert.match(centerSector(p('KATL',37000),region),/^Model /)
 assert.equal(centerSector([100,0,0,32000],region),'External')
})
test('the two hubs have distinct ground, tower, final, approach and departure positions',()=>{
 const net=new Network()
 for(const id of ['KATL','KCLT']){
  for(const role of ['Ground','Tower','Final','Approach','Departure'])assert.ok(net.posts.has(id+' '+role))
  const f={origin:[id]}
  assert.equal(sectorAt(f,p(id,1600),region),id+' Tower')
  const ground=p(id,null)
  ground[4]=7
  assert.equal(sectorAt(f,ground,region),id+' Ground')
 }
})
const flight=id=>({id,sim:[[0,33,-84,3000,150,90],[120,33,-84,3000,150,90]]})
test('a negotiated handoff keeps one owner, separates check-in from control and rejects stale commits',()=>{
 const n=new Network(),from='KATL Approach',to='KATL Final',tr=n.register(flight(5),from,0)
 assert.throws(()=>n.register(flight(5),to,1))
 const req=n.offer(tr,to,10,30)
 assert.equal(req.reply,'accept')
 assert.equal(n.commit(tr,req,12),false)
 assert.ok(n.checkIn(tr,req,22))
 assert.equal(tr.radio,to)
 assert.equal(tr.owner.id,from)
 assert.ok(n.commit(tr,req,30))
 assert.ok(n.at(to).traffic.has(5))
 assert.equal(n.at(from).traffic.size,0)
 assert.equal(n.commit(tr,req,30),false)
 assert.equal(tr.version,2)
})
test('offline, full, insufficient lead or lost contact retain the donor and block action',()=>{
 for(const policy of [{offline:['KCLT Final']},{capacity:{'KCLT Final':0}},{lostContact:[2]},{lead:1}]){
  const n=new Network(policy),tr=n.register(flight(2),'KCLT Approach',0)
  const req=n.offer(tr,'KCLT Final',10,10+(policy.lead??10))
  n.checkIn(tr,req,15)
  assert.equal(n.commit(tr,req,req.crossing),false)
  assert.equal(tr.owner.id,'KCLT Approach')
  assert.equal(tr.owner.consent(2,'maneuver'),false)
 }
})
const makeRow=()=>({classification:'MODELED_SHORTFALL',flightRules:[{rule:'IFR'},{rule:'IFR'}],
 event:{ids:[0,1],start:10,t:20,end:30,duration:20,issues:[],minH:3.2,minV:100,horizontal:3.2,verticalFt:100,assessment:{classification:'INDETERMINATE'}},wake:{applicable:false}})
const places=['KATL Tower','KATL Approach']
function pair(){
 return [0,1].map(i=>({id:i,type:'B738',hex:'ID'+i,call:'DAL'+(123+i),origin:['KATL'],dest:['KATL'],
 sim:[0,10,20,30,40].map(t=>[t,33.63+.054*i,-84.42+t/1800,2200+100*i,140,90])}))
}
test('terminal permits require scope, support, both IFR, coverage and no wake override',()=>{
 const r=makeRow(),f=pair()
 assert.equal(terminalDecision(r,f,places,region).h,3)
 assert.equal(terminalPermit(scenario,'KATL',4,86500),undefined)
 assert.equal(terminalDecision(r,f,places,region,{...scenario,fusion:false}),undefined)
 assert.equal(terminalDecision(r,f,['KCLT Approach',places[0]],region),undefined)
 assert.equal(terminalDecision({...r,wake:{applicable:true}},f,places,region),undefined)
 r.event.issues.push('gap')
 assert.equal(terminalDecision(r,f,places,region),undefined)
 r.event.issues=[]
 r.flightRules[0].rule='VFR'
 assert.equal(terminalDecision(r,f,places,region),undefined)
})
test('parallel finals require separate established and monitored axes for the whole encounter',()=>{
 const r=makeRow(),f=pair()
 r.event.minH=1.1
 for(const [i,key] of ['KATL 26R','KATL 27L'].entries()){
  const [,lat,lon]=ends[key]
  f[i].sim=[0,10,20,30,40].map(t=>[t,lat,lon+.1-t/1400,2800-t*10,135,270])
  assert.equal(finalAxis(f[i].sim[0],'KATL').axis.name,key.slice(5))
 }
 assert.equal(terminalDecision(r,f,places,region).mode,'parallel independent')
 assert.equal(terminalDecision(r,f,places,region,{...scenario,monitor:false}),undefined)
 f[1].sim[2][5]=210
 assert.equal(terminalDecision(r,f,places,region),undefined)
})
test('visual separation cannot be granted on METAR alone or when readback fails',()=>{
 const report={visibilitySM:10,text:'10SM CLR'}
 assert.ok(clearWeather(report,3000))
 assert.ok(!clearWeather({...report,text:'10SM SCT030'},3000))
 assert.ok(!clearWeather({...report,missing:true},3000))
 assert.ok(!visualAccepted(report))
 const ack={inSight:true,trafficIssued:true,maintainVisual:true,acknowledged:true,otherAdvised:true,
  weather:true,before:true,after:true,performanceChecked:true,inCommunication:true,otherReachable:true,
  superLead:false,merge:false,nm:1.5,ft:400,z:3000}
 assert.ok(visualAccepted(ack))
 for(const field of ['inSight','acknowledged','weather','before','after','otherAdvised'])assert.ok(!visualAccepted({...ack,[field]:false}))
 assert.ok(!visualAccepted({...ack,merge:true}))
})
test('sector replay is deterministic, respects a veto and preserves source tracks and evidence',()=>{
 const flights=pair().map(f=>({...f,real:f.sim}))
 const report={events:[makeRow().event]},w={...region,flights}
 const before=JSON.stringify([flights,report])
 const a=sectorReplay(report,w,'real')
 assert.equal(a.roles.conflict,0)
 assert.equal(a.effects['terminal radar'],1)
 assert.equal(sectorReplay(report,w,'real',{deny:['terminal radar']}).roles.conflict,1)
 assert.deepEqual(a.effects,sectorReplay(report,w,'real').effects)
 assert.equal(JSON.stringify([flights,report]),before)
})
test('archived background cannot be maneuvered by the trial pass',()=>{
 const flights=pair()
 const r=makeRow()
 r.sector={options:[{id:0,since:0,position:'KATL Approach'}]}
 assert.equal(sectorTrials({rows:[r]},{flights}).edits.length,0)
})

test('entry and re-entry use bounded independent controllers within one jurisdiction',()=>{
 const site='KATL Tower',n=new Network({capacity:{[site]:2}})
 const tracks=[0,1,2,3,4].map(id=>n.register(flight(id),site,0))
 const team=n.teams.get(site)
 assert.deepEqual(team.map(a=>[...a.traffic.keys()]),[[0,1],[2,3],[4]])
 assert.equal(tracks[2].radio,site+' #2')
 assert.equal(team[0].lanes,team[1].lanes)
 assert.equal(team[0].consent(2,'maneuver'),false)
 assert.throws(()=>team[0].acquire(tracks[2]),/Invalid acquisition/)
 n.release(0)
 assert.equal(n.register(flight(5),site,1).owner,team[0])
 assert.ok(team.every(a=>a.max<=a.limit))
 assert.throws(()=>new Network({capacity:{[site]:Infinity}}),/Invalid controller capacity/)
})
test('overlapping offers reserve distinct slots through check-in and transfer',()=>{
 const from='KCLT Approach',to='KCLT Final',n=new Network({capacity:{[to]:1}})
 const [a,b]=[1,2].map(id=>n.register(flight(id),from,0))
 const first=n.offer(a,to,5,25),second=n.offer(b,to,5,25)
 const [primary,extra]=n.teams.get(to)
 assert.equal(primary.free,false)
 assert.equal(primary.traffic.size,0)
 assert.equal(first.toDesk,primary.desk)
 assert.equal(second.toDesk,extra.desk)
 assert.ok(extra.peers.has(from)&&a.owner.peers.has(extra.desk))
 assert.ok(n.checkIn(b,second,15)&&n.checkIn(a,first,15))
 assert.equal(b.radio,extra.desk)
 assert.equal(b.owner.id,from)
 assert.ok(n.commit(b,second,25)&&n.commit(a,first,25))
 assert.equal(a.owner,primary)
 assert.equal(b.owner,extra)
 assert.ok([primary,extra].every(d=>d.max===1&&!d.reserved.size))
 assert.equal(n.at(from).traffic.size,0)
})
test('lost contact and track exit both free the reserved handoff slot',()=>{
 const to='KATL Final',from='KATL Approach'
 const n=new Network({capacity:{[to]:1},lostContact:[1]})
 const a=n.register(flight(1),from,0)
 const first=n.offer(a,to,1,10)
 assert.equal(n.checkIn(a,first,5),false)
 assert.equal(n.commit(a,first,10),false)
 assert.equal(a.owner.id,from)
 assert.equal(n.at(to).free,true)
 const b=n.register(flight(2),from,11)
 const next=n.offer(b,to,12,25)
 n.release(2)
 assert.equal(next.outcome,'cancelled')
 assert.equal(n.at(to).free,true)
 assert.equal(n.teams.get(to).length,1)
 assert.equal(n.commit(b,next,25),false)
 assert.throws(()=>n.offer(b,to,13,25),/Inactive/)
})
test('controllers exchange point-outs and a single owner can veto clearance',()=>{
 const flights=pair().map(f=>({...f,real:f.sim})),w={...region,flights}
 const report={events:[makeRow().event]}
 const sites=flights.map(f=>sectorAt(f,f.real[0],w))
 const capacity=Object.fromEntries(sites.map(id=>[id,1]))
 const replay=sectorReplay(report,w,'real',{capacity})
 const [left,right]=replay.decisions[0].controllers
 assert.notEqual(left,right)
 assert.equal(replay.roles.conflict,0)
 for(const [id,peer] of [[left,right],[right,left]]){
  const a=replay.agents.find(x=>x.id===id)
  assert.equal(a.peak,1)
  assert.ok(a.peers.includes(peer))
  assert.equal(a.actions['point-out'],1)
 }
 const veto=sectorReplay(report,w,'real',{capacity,review:(a,kind)=>a.desk!==right||kind!=='separation'})
 assert.equal(veto.roles.conflict,1)
})

import {infer,persist} from '../public/ztl/flight-rules.js'
import {towerCatalog,operation,towerContext,towerPermit,unsupported} from '../public/ztl/sector-tower.js'
import {useMetar} from '../public/ztl/weather.js'
const fields=towerCatalog(airports),pdk=fields.get('KPDK')
const axis=name=>fields.get(name.startsWith('05')?'KTYS':'KPDK').axes.find(a=>a.name===name)
function runwayPoint(name,t,along,z,cross=0,turn=0){
 const a=axis(name),h=a.heading*Math.PI/180
 return [t,a.lat+(-along*Math.cos(h)-cross*Math.sin(h))/60,
  a.lon+(-along*Math.sin(h)+cross*Math.cos(h))/(60*Math.cos(a.lat*Math.PI/180)),
  z,90,(a.heading+turn+360)%360]
}
test('operator format alone does not turn light training aircraft into airline IFR flights',()=>{
 const ga={type:'P28A',call:'CXK130',origin:['?'],dest:['KPDK']}
 const low=runwayPoint('03L',0,1,1450)
 assert.equal(infer(ga,low).rule,'VFR')
 assert.equal(persist({...ga,call:'ABC24'},[low]).rule,'VFR')
 assert.equal(persist(ga,[low],{plan:'IFR'}).rule,'IFR')
 assert.equal(persist(ga,[low,[50,34,-84,19000,150,10]]).rule,'IFR')
 for(const f of [{type:'?',call:'DAL924'},{type:'E55P',call:'YEL51'},{type:'B738',call:'XYZ7'}]){
  assert.equal(persist(f,[low]).rule,'IFR')
  assert.equal(persist(f,[low],{verified:{rule:'VFR'}}).rule,'VFR')
 }
})
test('all packaged towered airports have runway context, including single-digit ends and unvalidated headings',()=>{
 assert.deepEqual([...fields.keys()],Object.keys(airports).filter(id=>airports[id].tower))
 assert.ok([...fields.values()].every(f=>f.axes.length>=2))
 assert.ok(axis('03L').validated&&axis('03R').validated)
 assert.ok(fields.get('KHUA').axes.every(a=>!a.validated))
 assert.ok(fields.get('KCLT').axes.some(a=>!a.validated))
})
test('pattern, low approach, landing and touch-and-go need distinct track evidence',()=>{
 const pt=(...args)=>runwayPoint('03L',...args)
 const initial=[pt(0,.2,1850,.7,180),pt(8,.6,1800,.7,180),pt(15,.6,1600,.4,-90),
  pt(24,.5,1400),pt(34,.18,1190)]
 const run=rows=>operation({sim:[...initial,...rows]},30,pdk)
 const low=run([pt(44,-.1,1100),pt(54,-.4,1280)])
 assert.equal(low.phase,'low approach')
 assert.ok(low.pattern)
 assert.equal(run([pt(44,-.1,null),pt(54,-.4,1280)]).phase,'touch-and-go')
 assert.equal(run([pt(44,-.1,null),pt(54,-.4,null)]).phase,'landing')
 assert.equal(run([pt(74,-.1,null),pt(84,-.4,1280)]).phase,'final')
 assert.equal(run([]).phase,'final')
})
function visualPair(){
 return ['03L','03R'].map((rw,i)=>({id:i,type:'C525',call:'N55'+i,origin:['?'],dest:['KPDK'],
  sim:[0,5,10,15,20,25,30].map(t=>runwayPoint(rw,45000+t,1.1+i*.21-t*.025,1520-t*10))}))
}
test('tower visual parallel is distinct from instrument procedures and requires consent, weather and wake checks',()=>{
 const pair=visualPair().map((f,i)=>({...f,dest:['KTYS'],
  sim:f.sim.map(p=>runwayPoint(i?'05R':'05L',p[0],1.1+i*.31-(p[0]-45000)*.025,p[3]))})),posts=['KTYS Tower','KTYS Tower']
 const e={...makeRow().event,start:45005,t:45015,end:45025,horizontal:.23,minH:.23,verticalFt:0,minV:0}
 const w={...region,flights:pair}
 const row=makeRow()
 row.event=e
 row.wake={known:true,applicable:false,categoryA:{cwt:'I'},categoryB:{cwt:'I'}}
 row.tower=towerContext(row,pair,posts,fields)
 assert.equal(row.tower.kind,'close parallel geometry')
 assert.equal(terminalDecision(row,pair,posts,w),undefined)
 const permit=()=>towerPermit(row,pair,posts,fields,scenario)
 useMetar(null)
 assert.equal(permit(),undefined)
 useMetar({KTYS:[[44950,'KTYS 10SM CLR']]})
 try{
  assert.equal(permit()?.mode,'tower visual parallel')
  row.wake.applicable=true
  assert.equal(permit(),undefined)
  row.wake.applicable=false
  row.tower.ops[0].phase='touch-and-go'
  assert.equal(permit(),undefined)
  row.tower.ops[0].phase='final'
  const run=policy=>sectorReplay({events:[e]},w,'sim',policy)
  assert.equal(run().effects['tower visual parallel'],1)
  assert.equal(run({noReadback:[0]}).roles.conflict,1)
  assert.equal(run({deny:['tower visual parallel']}).roles.conflict,1)
  e.issues.push('gap')
  assert.equal(permit(),undefined)
  const review=run()
  assert.equal(review.roles.conflict,0)
  assert.equal(review.roles.cleared,0)
  assert.equal(review.roles.unresolved,1)
  assert.equal(review.rawCounts.MODELED_SHORTFALL,1)
  assert.equal(review.rows[0].classification,'INSUFFICIENT_TELEMETRY')
 }finally{useMetar(null)}
})
test('unsupported tracks go to review even when the pre-screen result is advisory',()=>{
 const flights=visualPair()
 flights[0].type='P28A'
 flights[0].call='CXK130'
 const event={...makeRow().event,start:45005,t:45015,end:45025,issues:['gap'],common:'unsupported'}
 const {rows,roles}=sectorReplay({events:[event]},{...region,flights},'sim')
 assert.equal(rows[0].rawClassification,'ADVISORY')
 assert.equal(roles.unresolved,1)
 assert.equal(roles.cleared,0)
 assert.ok(unsupported({...event,common:'inside',issues:[],duration:20,supported:19}))
})
