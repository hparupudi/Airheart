import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {useAtlantaAirspace} from '../public/ztl/geography.js'
import {ControlLoop,runControllers,controlledWorld} from '../public/ztl/sector-loop.js'
import {linear,commanded,probe} from '../public/ztl/sector-prediction.js'
import {sample} from '../public/ztl/sample.js'
const {airports,ring}=JSON.parse(gunzipSync(readFileSync(new URL('../public/ztl/region.json',import.meta.url))))
useAtlantaAirspace(airports)
const area={airports,ring}
const start=id=>[0,33,id?-83.5:-84.65,30000,360,id?270:90]
const flights=[0,1].map(id=>{
 const path=Array.from({length:45},(_,i)=>linear(start(id),i*15))
 return {id,sim:path,real:path,simSource:'model',hex:String(id)}
})
function tick(loop,t,model=true){
 const reports=[0,1].map(id=>({id,model,point:commanded(linear(start(id),t),loop.net.tracks.get(id)?.order)}))
 loop.step(t,reports)
}
function simulate(options={},end=660,model=true){
 const loop=new ControlLoop(area,options)
 for(let t=0;t<=end;t+=15)tick(loop,t,model)
 return loop
}
function run(world,key,options){
 const it=runControllers(world,key,options)
 let result
 do{result=it.next()}while(!result.done)
 return result.value
}
test('a distant crossing reaches both owners over four minutes ahead',()=>{
 const short=simulate({seconds:120},0),long=simulate({},0)
 assert.equal(short.alerts.length,0)
 const [a]=long.alerts
 assert.ok(a.entry>240&&a.entry<270)
 assert.notEqual(...a.desks)
 assert.ok(long.net.at(a.desks[0]).peers.has(a.desks[1]))
 assert.ok(long.net.at(a.desks[1]).peers.has(a.desks[0]))
 assert.throws(()=>new ControlLoop(area,{seconds:Infinity}))
})
test('simultaneous entry between ticks is detected, exact vertical boundary excluded',()=>{
 const a=[[0,33,-84.2,22000],[15,33,-83.8,22000]]
 const b=[[0,33,-83.8,22000],[15,33,-84.2,22000]]
 assert.ok(probe(a,b).entry>0&&probe(a,b).entry<7.5)
 for(const row of b)row[3]+=1000
 assert.equal(probe(a,b),undefined)
})
test('current observations only, separate bounded desks, no new or backdated reports',()=>{
 const loop=simulate({policy:{capacity:{'Model KATL high':1}}},30)
 for(const tr of loop.net.tracks.values()){
  assert.equal(tr.f.sim.length,1)
  assert.equal(tr.f.sim[0][0],30)
  assert.equal(tr.f.terminal,undefined)
  assert.ok(tr.owner.traffic.size<=tr.owner.limit)
 }
 assert.throws(()=>loop.step(30,[]))
 assert.throws(()=>loop.step(45,[{id:2,point:linear(start(0),60)}]))
 assert.throws(()=>loop.step(45,[{id:0,point:linear(start(0),45)},{id:0,point:linear(start(0),45)}]))
})
test('coordination veto, failed readback and passive traffic block execution',()=>{
 const veto=simulate({policy:{review:(desk,kind)=>!(desk.traffic.has(1)&&kind==='coordination')}})
 assert.equal(veto.stats.accepted,0)
 for(const policy of [{noReadback:[0,1]},{unable:[0,1]},{lostContact:[0,1]}]){
  const loop=simulate({policy})
  assert.equal(loop.stats.accepted,0)
  assert.ok(loop.stats.declined>0)
 }
 assert.equal(simulate({monitor:true}).orders.length,0)
 assert.equal(simulate({},660,false).orders.length,0)
})
test('readback rechecks changed traffic before executing an order',()=>{
 const loop=simulate({},45)
 assert.equal(loop.orders.length,1)
 assert.equal(loop.stats.accepted,0)
 loop.step(60,[0,1].map(id=>({id,model:true,point:[60,33,id?-83.5:-84.65,30000,360,id?90:270]})))
 assert.equal(loop.stats.cancelled,1)
 assert.equal(loop.stats.accepted,0)
})
test('the pilot response feeds the next forecast and rendered trajectory, then rejoins',()=>{
 const loop=simulate({},45)
 const o=loop.orders[0]
 assert.equal(o.status,'issued')
 assert.ok(o.coordinated.length>=2)
 assert.equal(o.start-o.issued,15)
 tick(loop,60)
 assert.equal(o.status,'executing')
 const tr=loop.net.tracks.get(o.id)
 tick(loop,75)
 assert.notDeepEqual(tr.intent.path[0],linear(start(o.id),75))
 for(let t=90;t<=660;t+=15)tick(loop,t)
 const result=loop.finish()
 assert.equal(result.stats.completed,1)
 assert.ok(result.stats.followups>0)
 const before=JSON.stringify(flights)
 const next=controlledWorld({...area,flights},result)
 const rows=next.flights[o.id].sim
 assert.deepEqual(sample(rows,o.start),sample(flights[o.id].sim,o.start))
 assert.deepEqual(sample(rows,o.end),sample(flights[o.id].sim,o.end))
 assert.equal(probe(next.flights[0].sim,next.flights[1].sim),undefined)
 assert.equal(JSON.stringify(flights),before)
 assert.equal(next.flights[0].real,flights[0].real)
 assert.throws(()=>controlledWorld({flights:flights.map(f=>({...f,simSource:'archive'}))},result))
})
test('all four instruction profiles recover their initial state and can be inverted',()=>{
 for(const [kind,change] of [['sequence',-40],['speed',35],['altitude',2000],['heading',20]]){
  const o={start:0,end:360,kind,change,ramp:90,axis:kind==='heading'?180:90,
   scale:60*Math.cos(33*Math.PI/180),velocity:kind==='heading'?120:change}
  for(const t of [0,90,180,270,360]){
   const p=linear(start(0),t),out=commanded(p,o)
   if(t===0||t===360)assert.deepEqual(p,out)
   else assert.notDeepEqual(p,out)
   assert.ok(commanded(out,o,-1).every((v,i)=>Math.abs(v-p[i])<1e-6))
  }
 }
})
test('future recorded turns cannot change earlier forecasts, no simulated instructions on ADS-B',()=>{
 const observe=heading=>{
  const fs=flights.map(f=>({...f,real:[...f.real.slice(0,7),[105,33,-84,30000,360,heading]]}))
  const r=run({...area,flights:fs},'real')
  assert.equal(r.orders.length,0)
  return r.alerts.filter(a=>a.at<105).map(({entry,at,desks})=>({entry,at,desks}))
 }
 const a=observe(45)
 assert.ok(a.length)
 assert.deepEqual(a,observe(135))
})
