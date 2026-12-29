import test from 'node:test'
import assert from 'node:assert/strict'
import {guardRevision,guardPlan} from '../public/ztl/guard.js'
import {conflictDelta} from '../public/ztl/conflict-delta.js'
import {context,candidate,verify,identity} from '../public/ztl/fleet-review.js'
import {evaluate} from '../public/ztl/benchmark.js'
import {reservations} from '../scripts/fleet-optimize.js'
import {packet} from '../scripts/fleet-packet.js'

const target={ids:[0,1],start:450,end:550,t:500,h:5,v:1000}
function flight(id,z=30000){
 const sim=Array.from({length:101},(_,i)=>[i*10,34,-85+i*.02,z,360,90])
 return {id,hex:'n'+id,sim,route:[[0,'A',34,-84,'J1']],fleet:id?{}:{path:sim,delay:0},
  demand:!id,coverage:{from:'ZTL'},start:0,end:1000}
}
function crossing(id,t,z=30000){
 const g=flight(id,z)
 g.sim=g.sim.map(p=>[p[0],34+(p[0]-t)/600,-85+t*.002,z,360,0])
 return g
}
test('Local profiles preserve the route, UTC endpoints, fixed schedules and segment limits',()=>{
 const f=flight(0),g=flight(1),flights=[f,g]
 const base=structuredClone(f.sim)
 const menu=context(target,flights).options
 assert.ok(menu.length<=32&&menu.every(o=>o.aircraft===0))
 for(const edit of [{stepFt:-2000},{stepFt:2000},{retimeSec:-15},{retimeSec:15}]){
  const option=menu.find(o=>o.stepFt===edit.stepFt&&o.retimeSec===edit.retimeSec)
  assert.ok(option)
  const {path}=candidate(target,option,flights)
  assert.deepEqual(path[0],base[0])
  assert.deepEqual(path.at(-1),base.at(-1))
  assert.deepEqual(path.map(p=>p.slice(1,3)),base.map(p=>p.slice(1,3)))
  assert.equal(path[50][0],500+(edit.retimeSec||0))
  assert.equal(path[50][3],30000+(edit.stepFt||0))
  for(const [i,p] of path.entries())if(i){
   const q=path[i-1],dt=p[0]-q[0]
   assert.ok(dt>0&&dt<=100&&Math.abs(q[3]-p[3])<=20*dt+1)
   assert.ok(Math.abs(p[4]-q[4])<=1.5*dt+.11)
  }
 }
 assert.deepEqual(f.sim,base)
 assert.equal(candidate(target,{aircraft:0,stepFt:500},flights),undefined)
 assert.equal(candidate(target,{aircraft:1,stepFt:1000},flights),undefined)
 assert.equal(candidate(target,{aircraft:0,stepFt:2000},[flight(0,40000),g]),undefined)
 assert.equal(candidate({...target,start:0},{aircraft:0,stepFt:2000},flights),undefined)
 f.terminal={path:f.sim}
 assert.equal(context(target,flights).options.length,0)
})
test('Guard distinguishes pre-existing, new and worsened proximity between samples',()=>{
 const f=flight(0),g=crossing(2,105,31500)
 const w={flights:[f,g]}
 assert.equal(guardPlan(w,f,f.sim,0,1000,target.ids),'Secondary conflict')
 assert.equal(guardRevision(w,f,f.sim,target),undefined)
 const alt=z=>f.sim.map(p=>[...p.slice(0,3),z,...p.slice(4)])
 assert.equal(guardRevision(w,f,alt(29900),target),undefined)
 assert.equal(guardRevision(w,f,alt(30200),target),'Worsened conflict')
 const h=crossing(3,505,32500)
 assert.equal(guardRevision({flights:[f,h]},f,alt(31000),target),'New conflict')
 const path=candidate(target,{aircraft:0,stepFt:2000},[f,g]).path
 assert.equal(guardRevision({flights:[f,crossing(1,500),g]},f,path,target),undefined)
 assert.equal(guardRevision({flights:[f,crossing(1,500),g]},f,f.sim,target),'Pair still conflicts')
 assert.equal(guardRevision({...w,separationEvidence:[{side:'sim',ids:[0,2],start:50,end:160}]},f,path,target),'Operational context requires review')
})
test('Pair matching permits only contained, no-worse episodes and preserves exact point events',()=>{
 const old={...target,duration:100,minH:2,minV:10,rank:1,slant:200}
 const safe={...old,ids:[1,0],start:460,end:520,duration:60,minH:3,minV:30,rank:0,slant:400}
 assert.equal(conflictDelta([old],[safe]),undefined)
 assert.equal(conflictDelta([old],[safe],target),'Pair still conflicts')
 assert.equal(conflictDelta([old],[safe,{...safe,start:530,end:540,duration:10}]),'New conflict')
 assert.equal(conflictDelta([old],[{...safe,start:550,end:610}]),'New conflict')
 assert.equal(conflictDelta([old],[{...safe,start:440}]),'Worsened conflict')
 assert.equal(conflictDelta([old],[{...safe,rank:2}]),'Worsened conflict')
 const point={...old,start:550,duration:1e-14}
 assert.equal(conflictDelta([point],[point]),undefined)
 assert.equal(conflictDelta([point],[point],point),'Pair still conflicts')
})
test('A sparse menu ID reconstructs the proposed maneuver and clears only the target',async()=>{
 const f=flight(0),g=crossing(1,500),other=crossing(2,105,31500)
 const flights=[f,g,other],index=reservations({}),events={}
 for(const plane of flights)index.commit(plane,plane.sim)
 for(const floor of [0,10000])events[floor]=(await evaluate(flights,'sim',{},{floor})).events
 const e=events[0].find(r=>r.ids.includes(1)&&r.ids.includes(0))
 const prior=flights.map(plane=>events[0].filter(x=>x.ids.includes(plane.id)))
 const item=packet(e,flights,{},index,prior)
 const row=item.menu.find(r=>r[2]==='step'&&!r[4]&&r[6]===false)
 assert.ok(row)
 const result=await verify(e,{caseId:identity(e),choice:row[0]},flights,{},events,index)
 assert.equal(result.status,'accepted')
 assert.equal(result.path[50][3],f.sim[50][3]+row[3])
 assert.ok(!result.updated[0].some(r=>r.ids.includes(0)&&r.ids.includes(1)))
 assert.equal(f.sim[50][3],30000)
})
