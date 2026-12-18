import {test} from 'node:test'
import assert from 'node:assert/strict'
import {gunzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import {stationaryPath,restoreStops,displayPath,within} from '../public/ztl/motion.js'
import {sample,displaySample} from '../public/ztl/sample.js'
import {loss} from '../public/ztl/traffic.js'
import {measure,difference} from '../public/ztl/comparison.js'
import {install} from '../public/ztl/hybrid.js'
const read=name=>readFileSync(new URL('../public/ztl/'+name+'.json',import.meta.url))
const data=name=>JSON.parse(gunzipSync(read(name)))
const p=(t,m=0,z=null,v=0,h=90)=>[t,34+m/111195,-84,z,v,h]
const fast=()=>{}
test('Small jitter and stale headings cannot spin a stopped icon or erase a slow taxi',()=>{
 const path=[p(0),p(4,1,null,1,230),p(12,-1,null,1,20),p(25,0,null,0,180)]
 const original=structuredClone(path)
 const clean=displayPath(path)
 for(let t=0;t<25;t+=.2)assert.deepEqual(displaySample(clean,t).slice(1),path[0].slice(1))
 assert.deepEqual(path,original)
 const taxi=Array.from({length:20},(_,i)=>p(i*3,i*3,null,2))
 assert.equal(stationaryPath(taxi),undefined)
 assert.equal(displayPath(taxi).at(-1)[1],taxi.at(-1)[1])
 assert.equal(stationaryPath([p(0,0,1200),p(10,1,1500),p(20,2,1700)]),undefined)
})
test('Pair screen requires horizontal AND vertical proximity and requires surface motion',()=>{
 const a=p(0,0,32000)
 assert.ok(loss(a,p(0,9000,32999)))
 assert.ok(!loss(a,p(0,10,33000)))
 assert.ok(!loss(a,p(0,9400,32010)))
 assert.ok(loss(p(0,0,42000),p(0,2,40500)))
 assert.ok(!loss(p(0,0,42000),p(0,2,40000)))
 assert.ok(!loss(p(0),p(0,10)))
 assert.ok(loss(p(0),p(0,10,null,4)))
 assert.ok(!loss(p(0),p(0,50,null,5)))
 assert.equal(difference(0,3).percent,null)
 assert.equal(difference(8,6).percent,-25)
})
test('Merged encounters use the current track, exclude self and separate simulated tower slots',async()=>{
 const rows=[p(0,0,11000),p(110,100,11000)]
 const flights=['a','b','a'].map((hex,id)=>({hex,id,real:rows,sim:id===1?rows.map(r=>p(r[0],0,13000)):rows}))
 const log=[[0,0,'Tower','KATL','Cleared for takeoff runway 8.'],[45,1,'Tower','KATL','Cleared for takeoff runway 26.']]
 const real=await measure(flights,log,'real',fast),sim=await measure(flights,log,'sim',fast)
 assert.deepEqual(real.counts,{air:2,surface:0,runway:null,total:2})
 assert.deepEqual(sim.counts,{air:0,surface:0,runway:1,total:0})
 assert.equal(sim.rates.surface,null)
})
test('Full-day corrections preserve aircraft identity and reproduce the solver screens',async()=>{
 const w=data('region'),compiled=JSON.parse(read('hybrid'))
 for(let i=0;i*500<w.flights.length;i++)data('paths'+i).forEach(([real,sim],j)=>Object.assign(w.flights[500*i+j],{real,sim}))
 const f=w.flights.find(f=>f.call==='N652AM')
 const real=structuredClone(f.real)
 assert.equal(restoreStops(w),9)
 assert.equal(restoreStops(w),0)
 assert.deepEqual(f.real,real)
 assert.equal(f.times[3],f.times[1])
 assert.equal(sample(f.sim,1000)[4],0)
 for(const q of w.flights.filter(q=>q.stationary)){
  assert.ok(q.sim.every(p=>p[4]===0&&p[5]===q.sim[0][5]&&within(p,q.sim[0],.001)))
  assert.ok(!w.log.some(r=>r[1]===q.id))
  assert.ok(!compiled.cases.some(e=>e.ids.includes(q.id)))
 }
 const realDay=await measure(w.flights,w.log,'real',fast)
 assert.deepEqual(realDay.counts,{air:632,surface:35,runway:null,total:667})
 const initial=await measure(w.flights,w.log,'sim',fast)
 assert.deepEqual(initial.counts,{...compiled.report.initial,total:1255})
 install(w,compiled)
 const local=await measure(w.flights,w.log,'sim',fast)
 assert.deepEqual(local.counts,{...compiled.report.remaining,total:717})
 for(const q of w.flights)for(const path of [displayPath(q.real),displayPath(q.sim)]){
  for(let i=1;i<path.length;i++){
   const a=path[i-1],b=path[i]
   if(within(a,b,12))assert.ok(Math.abs((b[5]-a[5]+540)%360-180)<=48.001)
  }
 }
})
