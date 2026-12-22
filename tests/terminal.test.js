import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {procedures,performance,fuel,hold,runwayOptions} from '../scripts/terminal-air.js'
import {schedule,overlaps,groundPlanner,observedSlots} from '../scripts/terminal-ground.js'
import {reservations} from '../scripts/fleet-optimize.js'
import {distance,course} from '../public/engine.js'

const airport={p:[33.6367,-84.4281,1026],run:[['09','27',33.6367,-84.45,33.6367,-84.41,150]]}
const frames=u=>{
 const grid=v=>Array(63*31).fill(v)
 return [0,86400].map(t=>[1794528000+t,[[grid(0),grid(u),grid(0)]]])
}
test('STARDP preserves the published order, branches and airport association',()=>{
 const lines=[
  'S0442     P  N3411388W08358248ONDRE K7ONDRE.ONDRE1 ONDRE ONE',
  'S0442     P  N3400000W08405454SMELY K7',
  'S0442     P  N3355038W08404427VOLTS K7',
  'S0442     AA N3338121W08425403ATL',
  'S0442     P  N3419454W08353168STRWY K7STRWY.ONDRE1 STRWY TRANSITION',
  'S0442     P  N3411388W08358248ONDRE K7']
 const paths=procedures(lines.join('\n'),{KATL:airport}).get('SKATL')
 assert.equal(paths.length,1)
 assert.deepEqual(paths[0].fixes.map(f=>f.name),['ONDRE','SMELY','VOLTS'])
 assert.equal(paths[0].fixes[1].lat,34)
 assert.equal(procedures(lines.join('\n'),{KATL:{p:[40,-110]}}).size,0)
})

test('Wind reverses active direction and short runways are screened',()=>{
 const select=(u,a=airport)=>runwayOptions('KATL',a,600,{slow:140,wake:'Heavy'},true,frames(u))
 assert.equal(select(10)[0].name,'27')
 assert.equal(select(-10)[0].name,'09')
 assert.equal(select(10,{run:[['09','27',33,-84,33,-83.997]],p:airport.p}).length,0)
})
test('Wake order, crossings and observed occupancy constrain the same physical strip',()=>{
 const slot={key:'KATL/0',kind:'flight',start:0,end:55,dep:true,wake:'Heavy'}
 const next={...slot,start:95,end:160,wake:'Medium'}
 assert.ok(overlaps(next,slot))
 assert.ok(!overlaps(next,{...slot,wake:'Medium'}))
 const scheduler=schedule()
 scheduler.book([slot])
 assert.equal(scheduler.free([{key:slot.key,kind:'cross',start:25,end:45}]),false)
 assert.equal(scheduler.free([{...next,key:'KATL/1'}]),true)
 scheduler.book(observedSlots('KATL',airport,[[260,33.6367,-84.43,null,10,90]]))
 assert.equal(scheduler.free([{...next,start:255,end:285}]),false)
})
test('No taxiway data gives a runway roll without invented parking',()=>{
 const a={lat:33.6367,lon:-84.45},b={lat:33.6367,lon:-84.41}
 const r={id:'KATL',index:0,a,b,h:course(a,b),length:distance(a,b),dep:false}
 const op=groundPlanner({KATL:airport})(r,[550,33.6367,-84.4464,1026,136,90])
 assert.equal(op.event.stand,undefined)
 assert.equal(op.event.taxi,0)
 assert.ok(op.rows.every((p,i)=>p[3]===null&&p[0]>(i?op.rows[i-1][0]:550)))
})
test('Racetrack rejoins its own path without shifting entry or leaving the footprint',()=>{
 const rows=Array.from({length:13},(_,i)=>[60*i,33+i*.05,-84,12000-900*i,180,0])
 const h=hold(rows,[[31,-87],[36,-87],[36,-81],[31,-81]])
 assert.ok(h.seconds>160)
 assert.deepEqual(h.path[0],rows[0])
 assert.deepEqual(h.path.at(-1).slice(1),rows.at(-1).slice(1))
 assert.equal(h.path.at(-1)[0],rows.at(-1)[0]+h.seconds)
 assert.equal(hold(rows,[[12,-87],[14,-87],[14,-81],[12,-81]]),undefined)
})
test('Fuel is unavailable for unknown types and integrates supported ground intervals',()=>{
 const path=[[10,33,-84,null,10,0],[60,33,-84,null,10,0]]
 assert.equal(fuel(path),null)
 assert.deepEqual(fuel(path,{max:45000},{idle_kg_s:.2}),{kg:10,ground:10,bounded:0})
 assert.equal(performance({type:'B77W'},{slow:145}).wake,'Heavy')
})
test('Reservation scan clips both flights at the altitude floor',()=>{
 const index=reservations({})
 const path=[[0,33,-84,9500],[10,33,-84,10500]]
 index.commit({id:0,hex:'A'},path)
 const f={id:1,hex:'B'}
 assert.equal(index.scan(f,path)[0].duration,10)
 assert.equal(index.scan(f,path,10000)[0].duration,5)
 assert.deepEqual(index.scan(f,path,11000),[])
})
test('Packed terminal schedule includes explicit fallback, procedures and taxi coverage',()=>{
 const t=JSON.parse(gunzipSync(readFileSync(new URL('../public/ztl/terminal.json',import.meta.url))))
 const rows=Object.values(t.entries),ops=rows.flatMap(e=>e.events)
 assert.ok(rows.some(p=>p.sid)&&rows.some(p=>p.star)&&rows.some(p=>p.hold))
 assert.ok(ops.some(e=>e.stand&&e.via.length)&&ops.some(e=>e.crossings.length))
 assert.ok(Object.keys(t.fallback).every(id=>!t.entries[id]))
 assert.ok(Object.values(t.fuel).every(f=>f.kg>=f.ground&&f.ground>=0))
})
