import test from 'node:test'
import assert from 'node:assert/strict'
import {replayPolicy} from '../public/ztl/wake-policy.js'
import {wakeCategory} from '../public/ztl/wake-type.js'
import {reservations,fleetScan} from '../scripts/fleet-optimize.js'
import {compare,piece} from '../public/ztl/benchmark.js'
const deg=3440.065*Math.PI/180
function setup(type='C172',leader='A388',classes=[{status:'unknown'},{status:'unknown'}]){
 const flights=[leader,type].map((type,id)=>({type,id,hex:String(id),demand:true}))
 const observed=[]
 const policy=replayPolicy({flights},{date:'2026-11-13',classes},{observe:(...args)=>observed.push(args)})
 return {flights,policy,observed}
}
function path(distance,z=20000,speed=240,endZ=z,endSpeed=speed){
 return [[0,33-distance/deg,-84,z,speed,0],[10,33+(.6-distance)/deg,-84,endZ,endSpeed,0]]
}
function scan({flights,policy},a,b,flip=false){
 const legs=[a,b].map((p,i)=>piece(flights[i],...p,0,10))
 const hits=[]
 if(flip)legs.reverse()
 compare(...legs,0,10,{},policy,e=>hits.push(e))
 return hits
}
test('shared FAA table preserves starred rows and unknown types',()=>{
 for(const [type,cwt] of Object.entries({HAWK:'H',L39:'I',F5:'H',T38:'I'})){
  const category=wakeCategory(type)
  assert.equal(category.designator,type+'*')
  assert.equal(category.cwt,cwt)
 }
 assert.equal(wakeCategory('GLID').weightClass,null)
 assert.equal(wakeCategory('UNKNOWN').weightClass,null)
 assert.equal(wakeCategory('B752').weightClass,'B757')
})
test('super boundaries, reversed pair, climbing and speed transitions',()=>{
 for(const [type,h] of [['C172',8],['A320',7],['B752',7],['B744',6]]){
  const p=setup(type)
  for(const flip of [true,false]){
   const hit=scan(p,path(0,24000,249),path(h-.1,23500),flip)
   assert.equal(hit[0].h,h)
   assert.equal(scan(p,path(0,24000,250),path(h-.1,23500),flip).length,0)
   assert.equal(scan(p,path(0,24001),path(h-.1,23500),flip).length,0)
  }
 }
 assert.equal(scan(setup(),path(0,20000,240,20000,260),path(7))[0].end,5)
 assert.equal(scan(setup(),path(0,23900,240,24100),path(7,23800))[0].end,5)
 assert.equal(scan(setup(),path(0),path(7,19900,240,20100))[0].end,5)
 assert.equal(scan(setup(),path(0),path(7,19000)).length,0)
 assert.equal(scan(setup(),path(0),path(7,19001))[0].h,8)
})
test('lateral corridor entry, crossing, reciprocal and overtaking',()=>{
 const side=path(7)
 side[0][2]+=.8/(deg*Math.cos(33*Math.PI/180))
 side[1][2]+=.3/(deg*Math.cos(33*Math.PI/180))
 const enter=scan(setup(),path(0),side)[0]
 assert.ok(enter.start>7&&enter.start<8)
 const crossing=path(7)
 crossing[1][1]=crossing[0][1]
 crossing[1][2]+=.01
 assert.equal(scan(setup(),path(0),crossing).length,0)
 assert.equal(scan(setup(),path(0),path(7).map((p,i,arr)=>[p[0],arr[1-i][1],...p.slice(2)])).length,0)
 const p=setup('B744'),faster=path(.2)
 faster[1][1]+=.4/deg
 scan(p,path(0),faster)
 assert.deepEqual(p.observed.map(o=>o[0]),[0,1])
})
test('B757 500 ft window, radar floor and unchanged RVSM sensitivity',()=>{
 for(const drop of [499,500]){
  const p=setup('C172','B752')
  assert.equal(scan(p,path(0),path(3,20000-drop))[0].h,5)
  assert.equal(p.observed.length,drop===499?1:0)
 }
 for(const [status,expected] of [['unknown',2000],['domestic_section9',1000]]){
  const p=setup('A320','B738',[{status:'full_listing'},{status}])
  for(const [z1,z2,v] of [[29000,30000,expected],[40000,41000,expected],[28000,29000,1000],[41000,42000,2000]]){
   const [a,b]=p.flights.map(f=>({f}))
   for(const rule of [p.policy,p.policy.guard])assert.equal(rule.resolve(a,b,0,z1,z2,rule.planning).v,v)
  }
 }
 const pair=setup('?','A388',[{status:'full_listing'},{status:'unknown',candidateType:'C172'}])
 assert.equal(scan(pair,path(0),path(7))[0].h,8)
 assert.equal(pair.policy.aircraft[1].rvsm,'unknown')
 assert.equal(pair.flights[1].type,'?')
 assert.throws(()=>setup('?','A388',[{status:'full_listing'},{status:'full_listing',candidateType:'C172'}]))
})
test('candidate and guard rescan against latest committed path beyond five miles',async()=>{
 const {flights,policy}=setup(),[leader,follower]=flights
 const index=reservations({},policy)
 leader.sim=path(0)
 follower.sim=path(9)
 index.commit(leader,leader.sim)
 index.commit(follower,follower.sim)
 assert.equal(index.scan(follower,follower.sim).length,0)
 assert.equal(index.scan(follower,path(7))[0].h,8)
 assert.equal(index.scan(follower,path(7),-Infinity,policy.guard)[0].h,8)
 follower.sim=path(7)
 index.commit(follower,follower.sim)
 assert.equal(index.scan(leader,leader.sim)[0].h,8)
 assert.equal((await fleetScan(flights,'sim',{},-Infinity,policy)).events[0].h,8)
 leader.sim=path(0,20000,260)
 index.commit(leader,leader.sim)
 assert.equal(index.scan(follower,follower.sim).length,0)
 assert.equal((await fleetScan(flights,'sim',{},-Infinity,policy)).events.length,0)
})
test('FAA weight, ICAO WTC and consolidated category stay distinct',()=>{
 const row=wakeCategory('HAWK')
 assert.equal(row.icaoWtc,'Light/Medium')
 assert.equal(row.faaWeight,'S+')
 assert.equal(row.cwt,'H')
 assert.equal(row.effective,'2025-06-12')
 assert.equal(wakeCategory('A35K').weightClass,'heavy')
 assert.equal(wakeCategory('E75L').weightClass,'large')
 assert.equal(wakeCategory('TEX2').weightClass,'small')
})
test('missing wake data cannot grant reduced radar separation or narrow a low Super window',()=>{
 const p=setup('?')
 assert.equal(scan(p,path(0),path(4))[0].h,5)
 assert.equal(p.policy.aircraft[1].weightClass,null)
 const missing=path(0,20000,null)
 assert.equal(scan(setup(),missing,path(7))[0].h,8)
})
