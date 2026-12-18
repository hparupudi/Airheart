import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {inside} from '../public/engine.js'
import {sample} from '../public/ztl/sample.js'
const read=file=>JSON.parse(gunzipSync(readFileSync(new URL('../public/ztl/'+file+'.json',import.meta.url))))
const {ring,counts,flights,airports,log,stats}=read('region')
test('No unpaired or invented aircraft and no timeline inversion',()=>{
 assert.equal(new Set(flights.map(f=>f.hex)).size,counts.aircraft)
 for(let i=0;i*500<flights.length;i++){
  const group=read('paths'+i)
  assert.equal(group.length,Math.min(500,flights.length-500*i))
  group.forEach(([real,sim],j)=>{
   const f=flights[500*i+j]
   assert.match(f.hex,/^[a-f0-9]{6}$/)
   assert.equal(f.id,500*i+j)
   assert.deepEqual(f.times,[real[0][0],real.at(-1)[0],sim[0][0],sim.at(-1)[0]])
   assert.equal(f.times[0],f.times[2])
   for(const path of [real,sim]){
    let last=-1
    for(const [t,lat,lon,z,gs,tr] of path){
     assert.ok(t>last&&t<86400)
     assert.ok(inside(lon,lat,ring))
     assert.ok(z===null||Number.isFinite(z))
     assert.ok(Number.isFinite(gs)&&Number.isFinite(tr))
     last=t
    }
   }
  })
 }
})
test('Controller records reference real segments and include both ground and airborne decisions',()=>{
 assert.ok(log.every(([t,i],j)=>flights[i]&&t>=0&&t<86400&&(!j||log[j-1][0]<=t)))
 for(const k of ['Tower','Ground','ARTCC','TRACON'])assert.ok(log.some(r=>r[2]===k))
 assert.ok(log.some(r=>r[4].includes('takeoff')))
 assert.ok(log.some(r=>r[4].includes('Taxi to runway')&&r[4].includes(' via ')))
 assert.ok(counts.changes>0&&counts.holds>0)
 assert.ok(airports.KATL.lines.length&&airports.KATL.run.length)
 assert.equal(stats.real.modeled,stats.sim.modeled)
 assert.ok(flights.some(f=>f.route.some(r=>r[4])))
})
test('Interpolation wraps tracks, preserves ground and hides absent traffic',()=>{
 const rows=[[100,33,-84,null,12,359],[110,33,-83.99,null,14,1]]
 assert.equal(sample(rows,105)[5],0)
 assert.equal(sample(rows,105)[3],null)
 assert.equal(sample(rows,99),undefined)
 assert.equal(sample(rows,111),undefined)
})
