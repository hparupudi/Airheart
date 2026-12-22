import test from 'node:test'
import assert from 'node:assert/strict'
import {network,demand,guide,route,trajectory} from '../scripts/fleet-route.js'
import {reservations,optimize,fleetScan,score,better} from '../scripts/fleet-optimize.js'
const ring=[[33,-87],[36,-87],[36,-81],[33,-81]]
const graph={
 nodes:{x:{id:'x',ident:'ABC',kind:'nav',point:[0,34,-85]},y:{id:'y',ident:'FIXED',kind:'fix',point:[0,34,-84]}},
 edges:[{kind:'airway',airway:'J10',from:'x',to:'y',source_row:{AWY_SEG_GAP_FLAG:'N'},floor_ft:18000,ceiling_ft:41000}]
}
const scope={category:'airliner',complete:true,from:'ZTL',to:'ZTL'}
const flight={id:0,hex:'aaaaaa',dest:['?'],real:[[100,34,-86,35000,430,90],[500,35,-84,31000,315,60],[1500,34,-83,30000,321,125]]}
const winds=[[0,[]],[1,[]]] // Outside forecast for this geometry-only fixture.
const nav={airports:{}}
test('a new route ignores intermediate observations, inferred fixes, exit UTC and exit profile',()=>{
 const f=structuredClone(flight)
 f.real[1]=[400,33.7,-84.2,9600,220,175]
 f.real[2]=[2000,34,-83,14000,265,140]
 f.route=[['unrelated']]
 const d=demand(f,scope,{},nav)
 assert.deepEqual(d,demand(flight,scope,{},nav))
 const net=network(graph,ring),points=route(d,net)
 const plan=trajectory(d,guide(points,d,ring),winds)
 assert.deepEqual(plan.route.map(p=>p[1]),['ABC','FIXED'])
 assert.equal(plan.route[1][4],'J10')
 assert.equal(plan.path[0][0],100)
 assert.equal(plan.path[0][3],35000)
 assert.equal(plan.path.at(-1)[2],-83)
 assert.equal(trajectory(d,guide(points,d,ring),winds,{delay:60}),undefined)
 const gap=structuredClone(graph)
 gap.edges[0].source_row.AWY_SEG_GAP_FLAG='Y'
 assert.equal(network(gap,ring).nodes[0].edges.length,0)
})
test('a delayed local flight uses field endpoints and maintains climb and descent limits',()=>{
 const fields={A:{p:[34,-86,980]},B:{p:[34,-83,1100]}}
 const d=demand(flight,{...scope,from:'A',to:'B'},fields,nav)
 const g=guide(route(d,network(graph,ring)),d,ring)
 const {path}=trajectory(d,g,winds,{delay:30})
 assert.equal(path[0][0],130)
 assert.equal(path[0][3],980)
 assert.equal(path.at(-1)[3],1100)
 for(let i=1;i<path.length;i++){
  const p=path[i-1],q=path[i],dt=q[0]-p[0]
  assert.ok(dt>0&&dt<=100)
  assert.ok(q[3]-p[3]<=dt*d.up+1&&p[3]-q[3]<=dt*d.down+1)
 }
 assert.equal(demand(flight,{...scope,category:'military'},fields,nav),undefined)
 assert.equal(demand(flight,{...scope,complete:false},fields,nav),undefined)
})
function crossing(){
 const path=(z,along)=>[0,60,120].map(t=>[t,34+(along?0:(t-60)/600),-84+(along?(t-60)/600:0),z,320,90])
 return [{id:0,hex:'a',sim:path(3100,true),demand:{}},{id:1,hex:'b',sim:path(3100,false)},{id:2,hex:'c',sim:path(4600,false)}]
}
test('all-altitude index agrees with full scan and removes superseded reservations',async()=>{
 const flights=crossing(),idx=reservations({})
 for(const f of flights)idx.commit(f,f.sim)
 const a=flights[0],hits=idx.scan(a,a.sim)
 assert.equal(hits.length,1)
 assert.deepEqual(score(hits),score((await fleetScan(flights,'sim',{})).events))
 assert.equal((await fleetScan(flights,'sim',{},10000)).events.length,0)
 idx.commit(a,a.sim.map(r=>[...r.slice(0,3),6500,...r.slice(4)]))
 assert.equal(idx.scan(flights[1],flights[1].sim).length,0)
})
test('fleet pass avoids introducing another close pair with fixed background traffic',async()=>{
 const flights=crossing(),fixed=structuredClone(flights.slice(1))
 const {before,audit}=await optimize(flights,{},function*(f){
  for(const z of [4600,6600])yield {path:f.sim.map(r=>[...r.slice(0,3),z,...r.slice(4)])}
 })
 assert.equal(before.events.length,1)
 assert.equal(audit.events.length,0)
 assert.equal(flights[0].sim[0][3],6600)
 assert.deepEqual(flights.slice(1),fixed)
})
test('only the last pass may accept a bounded trade for fewer highest-tier episodes',()=>{
 const previous=[1,2,4,100]
 assert.equal(better([0,2,6,145],previous),false)
 assert.equal(better([0,2,6,145],previous,true),true)
 assert.equal(better([0,2,7,105],previous,true),false)
 assert.equal(better([0,3,4,35],previous,true),false)
 assert.equal(better([1,2,5,35],previous,true),false)
})

test('same address and ground rows do not count as airborne pair losses',async()=>{
 const flights=crossing()
 flights[1].hex=flights[0].hex
 flights[2].sim.forEach(p=>p[3]=null)
 const idx=reservations({})
 for(const f of flights)idx.commit(f,f.sim)
 assert.equal(idx.scan(flights[0],flights[0].sim).length,0)
 assert.equal((await fleetScan(flights,'sim',{})).events.length,0)
})

test('a discontinuous or overnight route is infeasible',()=>{
 const d=demand(flight,scope,{},nav)
 const g=guide(route(d,network(graph,ring)),d,ring)
 assert.equal(trajectory({...d,start:86399},g,winds),undefined)
 assert.equal(guide([d.a,{...d.b,lat:41}],d,ring),undefined)
})
