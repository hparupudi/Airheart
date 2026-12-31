// Deterministic simulator fixtures. These are software checks outside the study.
import test from 'node:test'
import assert from 'node:assert/strict'
import {centerPolicy,reservations} from './world.mjs'
import {ControlLoop,reports,tick} from './environment.mjs'
import {commit} from './guard.mjs'
import {propose} from './policy.mjs'

function scene(){
 const flights=[0,1].map(id=>{
  const sim=Array.from({length:81},(_,i)=>{
   const t=i*10,d=(t-300)/10
   return [t,34+(id?0:d/60),-84+(id?d/50:0),32000,360,id?90:0]
  })
  return {sim,id,hex:'test'+id,type:'A320',times:[0,800],simSource:'model',demand:true}
 })
 const world={flights,airports:{KATL:{p:[33.64,-84.43,1026]}},ring:[[28,-90],[28,-77],[40,-77],[40,-90]]}
 world.separationPolicy=centerPolicy(world,undefined,'standardized')
 const index=reservations(world.airports,world.separationPolicy)
 index.indexed=true
 for(const f of flights)index.commit(f,f.sim)
 return {world,index,mode:'standardized',buckets:Array.from({length:54},()=>[0,1])}
}
function pair(a,b){
 return {ids:[0,1],now:120,orders:[a,b].map((change,id)=>({id,kind:'altitude',change,start:135,end:495,ramp:90}))}
}
test('joint edits commit together and remove the crossing',()=>{
 const env=scene(),edited=new Map()
 const result=commit(env,pair(2000,-2000),edited)
 assert.equal(result.reason,'accepted')
 assert.equal(edited.size,2)
 assert.equal(result.removed,1)
 for(const f of env.world.flights)assert.equal(env.index.scan(f,f.sim).length,0)
})
test('failed joint edit restores both paths and reservations',()=>{
 const env=scene(),before=env.world.flights.map(f=>f.sim),edited=new Map()
 const result=commit(env,pair(2000,2000),edited)
 assert.equal(result.reason,'fleet')
 assert.equal(edited.size,0)
 for(const f of env.world.flights){
  assert.equal(f.sim,before[f.id])
  assert.equal(env.index.scan(f,f.sim).length,1)
 }
})
test('locked participants cannot receive a maneuver',()=>{
 const env=scene()
 env.world.flights[1].terminal={}
 assert.equal(commit(env,pair(2000,-2000),new Map()).reason,'profile')
})
test('15-second observations, actor shape and causal prefix',()=>{
 const env=scene(),net=new ControlLoop(env.world,{seconds:600,monitor:true})
 assert.equal(tick,15)
 for(let t=0;t<=120;t+=tick)net.step(t,reports(env,t))
 const [x,y]=[...net.net.tracks.values()]
 x.editable=y.editable=true
 x.executing=y.executing=false
 const layer=n=>({weight:[Array(n).fill(.01)],bias:[0]})
 const layers={state:layer(224),hidden:layer(17),head:layer(1)}
 const call=()=>propose(env,net.net,x,y,120,{entry:260,nm:0,feet:0},layers)
 const a=call()
 assert.equal(a.decisions.length,2)
 for(const d of a.decisions){
  assert.equal(d.state.length,224)
  assert(d.actions.every(o=>o.length===16))
  assert(Number.isFinite(d.logp))
 }
 env.world.flights[0].sim.at(-1)[3]=39000
 assert.deepEqual(a,call())
 assert.throws(()=>net.step(150,[]),/Nonsequential/)
})
