import {recovery} from './terminal-recovery.js'
import {surfaceAudit,procedureAudit} from './terminal-audit-lib.js'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {distance,course,inside} from '../public/engine.js'
import {applyFleet,metrics} from '../public/ztl/fleet-view.js'
import {restoreStops} from '../public/ztl/motion.js'
import {enrich} from '../public/ztl/benchmark.js'
import {fleetScan} from './fleet-optimize.js'
import {legDisplay} from '../public/ztl/legs.js'
import {applyTerminal} from '../public/ztl/terminal-view.js'
import {observedSlots,schedule,groundPlanner} from './terminal-ground.js'

const file=name=>new URL('../public/ztl/'+name+'.json',import.meta.url)
const read=name=>JSON.parse(gunzipSync(fs.readFileSync(file(name))))
const world=read('region'),{flights,airports,log,ring}=world
const fleet=read('fleet')
const archive=JSON.parse(fs.readFileSync(file('coverage')))
for(let i=0;i*500<flights.length;i++){
 const paths=read('paths'+i),block=flights.slice(i*500,i*500+paths.length)
 for(const [j,[real,sim]] of paths.entries())Object.assign(block[j],{real,sim})
 enrich(block,read('reports'+i),i*500).forEach(({real},j)=>block[j].observed=real)
}
restoreStops(world)
for(const f of flights)f.real=f.observed
applyFleet(flights,log,airports,ring,archive,fleet)
const standalone=process.argv.includes('--standalone')
const scheduleFile=standalone?'terminal':'schedule'
const terminal=read(scheduleFile)
assert.equal(terminal.base,createHash('sha256').update(fs.readFileSync(file('fleet'))).digest('hex'))
applyTerminal(flights,airports,log,fleet,terminal,metrics)
if(!standalone&&process.argv.includes('--sources'))procedureAudit(airports,terminal,process.argv.slice(process.argv.indexOf('--sources')+1))
const surface=surfaceAudit()
const original=read('terminal')
const population=t=>Object.keys({...t.entries,...t.fallback})
assert.deepEqual(population(terminal),population(original))
for(const id of Object.keys(terminal.fallback)){
 assert.ok(!terminal.entries[id])
 assert.equal(flights[id].sim,flights[id].fleet.path)
}
const book=schedule(standalone?{}:airports),ground=groundPlanner(airports)
let fixed=0,slots=0
for(const f of flights){
 if(!f.fleet.reason)continue
 fixed++
 assert.equal(f.sim,f.real)
 for(const id of new Set([f.origin[0],f.dest[0]])){
  if(airports[id]){
   book.book(observedSlots(id,airports[id],f.real))
   surface.add(id,f.real,null)
  }
 }
}
const faults={}
function check(test,label,f){
 if(!test)(faults[label]??=[]).push(f.id)
}
const prior=new Map()
for(const f of [...flights].sort((a,b)=>a.times[0]-b.times[0])){
 const last=prior.get(f.hex);prior.set(f.hex,f)
 if(last&&(last.terminal||f.terminal))check(last.times[3]<=f.times[2],'overlap',f)
 if(!f.terminal)continue
 assert.ok(f.fleet.path)
 const p=f.terminal
 for(const e of p.events){
  const a=airports[e.id],r=a.run[e.index],j=r.slice(0,2).indexOf(e.runway)
  assert.ok(j>=0)
  const contact=f.sim.find(row=>row[0]===e.at)
  assert.ok(contact&&Number.isFinite(contact[3]))
  const xy=k=>({lat:r[2+2*k],lon:r[3+2*k]})
  const start=xy(j),end=xy(1-j)
  const runway={...e,name:e.runway,a:start,b:end,h:course(start,end),length:distance(start,end)}
  const op=Array.from({length:10},(_,v)=>ground(runway,contact,v)).find(o=>o.event.stand===e.stand)
  assert.deepEqual(JSON.parse(JSON.stringify(op.event)),e)
  assert.deepEqual(op.rows,e.dep?f.sim.slice(0,op.rows.length):f.sim.slice(-op.rows.length))
  surface.add(e.id,e.dep?[...op.rows,contact]:[contact,...op.rows],f.id)
  assert.ok(book.free(op.slots))
  book.book(op.slots);slots+=op.slots.length
 }
 for(const [i,row] of f.sim.entries()){
  const q=f.sim[i-1]
  check(row.every((x,i)=>Number.isFinite(x)||i===3&&x===null),'invalid',f)
  check(row[0]>=0&&row[0]<86400,'UTC',f)
  check(inside(row[2],row[1],ring),'outside',f)
  if(!i)continue
  const dt=row[0]-q[0]
  check(dt>0,'time',f)
  if(q[3]==null||row[3]==null)continue
  check(Math.abs(row[3]-q[3])<=dt*45+1,'alt',f)
  check(Math.abs(row[4]-q[4])<=dt*1.5+.12,'speed',f)
  const turn=Math.abs((row[5]-q[5]+540)%360-180)*Math.PI/180
  check(turn*q[4]*.514444<=dt*9.81*Math.tan(35*Math.PI/180),'turn',f)
 }
}
assert.equal(fixed,5603)
if(!standalone)surface.check(airports)
console.log({eligible:population(terminal).length,revised:Object.keys(terminal.entries).length,fallback:Object.keys(terminal.fallback).length,slots,fixed,operations:terminal.events.length,failures:Object.fromEntries(Object.entries(faults).map(([k,v])=>[k,[v.length,v.slice(0,12)]]))})
const {legs}=legDisplay(world,read('leg-evidence'))
assert.equal(legs.length,world.counts.legs)
for(const floor of [0,10000]){
 const result=await fleetScan(flights,'sim',airports,floor||-Infinity)
 assert.deepEqual(result,terminal.scans['terminal/'+floor+'/sim'])
 console.log('Verified',floor,result.events.length,result.levels)
}
assert.deepEqual(Object.keys(faults),[])

if(!standalone){
 const out=process.argv.indexOf('--csv')
 recovery(flights,original,terminal,out<0?null:process.argv[out+1])
}
