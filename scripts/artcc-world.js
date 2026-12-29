import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {applyFleet,metrics} from '../public/ztl/fleet-view.js'
import {applyTerminal} from '../public/ztl/terminal-view.js'
import {useAtlantaAirspace} from '../public/ztl/geography.js'
import {restoreStops} from '../public/ztl/motion.js'
import {enrich} from '../public/ztl/benchmark.js'
import {combinedReview,installReview} from '../public/ztl/fleet-review.js'
import {scanArtcc} from '../public/ztl/artcc.js'
import {fleetScan} from './fleet-optimize.js'
import {digest} from './luna-budget.js'

const bytes=name=>readFileSync(new URL('../public/ztl/'+name+'.json',import.meta.url))
const read=name=>JSON.parse(gunzipSync(bytes(name)))
// The first representable double above 10000, to exclude level flight at the boundary.
export const strictFloor=10000.000000000002
export function loadSchedule(){
 const world=read('region'),{flights,airports,log,ring}=world
 for(let i=0;i*500<flights.length;i++){
  const paths=read('paths'+i),block=flights.slice(i*500,i*500+paths.length)
  paths.forEach(([real,sim],j)=>Object.assign(block[j],{real,sim}))
  enrich(block,read('reports'+i),i*500).forEach(({real},j)=>block[j].observed=real)
 }
 restoreStops(world)
 useAtlantaAirspace(airports)
 for(const f of flights){f.real=f.observed;delete f.observed}
 const fleet=world.fleet=read('fleet'),terminal=read('schedule')
 terminal.hash=digest(bytes('schedule'))
 assert.equal(terminal.base,digest(bytes('fleet')))
 applyFleet(flights,log,airports,ring,JSON.parse(bytes('coverage')),fleet)
 applyTerminal(flights,airports,log,fleet,terminal,metrics)
 for(const group of Object.values(Object.groupBy(flights,f=>f.hex))){
  group.sort((a,b)=>a.times[0]-b.times[0])
  for(const [i,f] of group.entries()){
   f.siblings=group
   f.until=group[i+1]?.times[0]??86400
   f.demand=!!f.fleet.path&&!f.terminal
  }
 }
 return world
}

export async function measure(world){
 const high=await fleetScan(world.flights,'sim',world.airports,strictFloor,world.separationPolicy)
 const artcc=await scanArtcc(world,'luna')
 return {high:high.events,artcc:artcc.events}
}
export async function historical(world,file){
 const raw=gunzipSync(readFileSync(file))
 const run=combinedReview(world,JSON.parse(raw),read('schedule-review'),digest(raw))
 try{
  installReview(world,run)
  const {high,artcc}=await measure(world)
  return {high:high.length,artcc:artcc.length,inclusive:run.scans['terminal/10000/sim'].events.length}
 }finally{installReview(world,null)}
}
