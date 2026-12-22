import {createHash} from 'node:crypto'
import {legDisplay,position} from '../public/ztl/legs.js'
// Reopen the serialized paths and recompute the full day, including every
// fixed aircraft. Publish the exact episodes that support the displayed totals.
import fs from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {inside} from '../public/engine.js'
import {applyFleet} from '../public/ztl/fleet-view.js'
import {restoreStops} from '../public/ztl/motion.js'
import {enrich} from '../public/ztl/benchmark.js'
import {fleetScan} from './fleet-optimize.js'

const file=name=>new URL('../public/ztl/'+name+'.json',import.meta.url)
const read=name=>JSON.parse(gunzipSync(fs.readFileSync(file(name))))
const world=read('region'),{flights,airports,log,ring}=world
const pack=process.argv.includes('--pack')
const fleet=pack?JSON.parse(gunzipSync(fs.readFileSync(new URL('../data/fleet-draft.json.gz',import.meta.url)))):read('fleet')
const archive=JSON.parse(fs.readFileSync(file('coverage')))
for(let i=0;i*500<flights.length;i++){
 const paths=read('paths'+i),block=flights.slice(i*500,i*500+paths.length)
 for(const [j,[real,sim]] of paths.entries())Object.assign(block[j],{real,sim})
 enrich(block,read('reports'+i),i*500).forEach(({real},j)=>block[j].observed=real)
}
restoreStops(world)
for(const f of flights)f.real=f.observed
applyFleet(flights,log,airports,ring,archive,fleet)
const next=new Map()
let planned=0
for(const f of [...flights].sort((a,b)=>b.times[0]-a.times[0])){
 const limit=next.get(f.hex)??86400
 next.set(f.hex,f.times[0])
 if(f.fleet.reason){assert.equal(f.sim,f.real);continue}
 planned++
 assert.notEqual(f.real,f.sim)
 assert.ok(f.coverage.complete)
 assert.ok(f.fleet.delay>=0&&f.fleet.delay<=300)
 assert.equal(f.times[2],+(f.real.find(p=>p[3]!=null)[0]+f.fleet.delay).toFixed(3))
 assert.ok(f.times[3]<=limit)
 if(f.coverage.from==='ZTL')assert.equal(f.fleet.delay,0)
 for(let i=0;i<f.sim.length;i++){
  const p=f.sim[i],q=f.sim[i-1]
  assert.ok(p.every(Number.isFinite)&&inside(p[2],p[1],ring)&&p[3]>=0&&p[4]>=25)
  if(!q)continue
  const dt=p[0]-q[0]
  assert.ok(dt>0&&dt<=100)
  assert.ok(Math.abs(p[3]-q[3])<=dt*45+1)
  assert.ok(Math.abs(p[4]-q[4])<=dt*1.5+.11)
  const turn=Math.abs((p[5]-q[5]+540)%360-180)*Math.PI/180
  assert.ok(turn*q[4]*.514444<=dt*9.81*Math.tan(35*Math.PI/180))
 }
}
assert.equal(log.length,planned)
// Rebuild every display span, sample the estimates, and prove the original
// clock, samples, plans, landing statistics and segment metadata are unchanged.
function fingerprint(){
 const hash=createHash('sha256')
 for(const f of flights)hash.update(JSON.stringify([f.id,f.leg,f.times,f.real,f.sim]))
 return hash.update(JSON.stringify([world.stats,world.counts])).digest('hex')
}
const baseline=fingerprint()
const {legs,byId}=legDisplay(world,read('leg-evidence'))
assert.equal(legs.length,world.counts.legs)
assert.equal(byId.size,flights.length)
let estimates=0,observations=0
for(const leg of legs)for(const key of ['real','sim']){
 for(const span of leg.side[key].spans){
  if(!span.estimate){
   if(key==='real')observations+=span.path.length
   continue
  }
  estimates++
  const t=(span.path[0][0]+span.path.at(-1)[0])/2
  assert.ok(position(leg,key,t))
  assert.ok(!position(leg,key,t,false)?.estimate)
 }
}
assert.equal(fingerprint(),baseline)
console.log({observations,estimates,legs:legs.length,unchanged:true})
const scans={}
for(const key of ['real','sim']){
 for(const floor of [-Infinity,10000]){
  const result=await fleetScan(flights,key,airports,floor)
  const expected=key==='real'?(floor===10000?null:fleet.stats.real):floor===10000?fleet.stats.high:fleet.stats.final
  if(expected){
   assert.deepEqual(result.levels,expected.levels)
   assert.equal(result.events.length,expected.count)
   assert.equal(result.seconds,expected.seconds)
   assert.equal(result.events.filter(e=>e.ids.every(i=>flights[i].fleet.reason)).length,expected.background)
  }
  scans['terminal/'+(floor===10000?10000:0)+'/'+key]=result
  console.log(key,floor,result.events.length,result.levels,'hours',result.seconds/3600)
 }
}
console.log('Plan count',planned,'of',flights.length)
if(pack){
 const target=file('fleet'),temp=new URL('fleet.tmp',target)
 fs.writeFileSync(temp,gzipSync(JSON.stringify({...fleet,scans}),{level:6}))
 fs.renameSync(temp,target)
}else assert.deepEqual(fleet.scans,scans)
