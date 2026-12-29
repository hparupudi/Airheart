// Offline only. Rebuild independent routes once. The airport schedule and
// fixed background are identical warm starts for both en-route solves.
import fs from 'node:fs'
import {studyDirectory} from './center-study-dir.js'
import {fileURLToPath} from 'node:url'
import {gzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {buildRoutes} from './fleet-initial.js'
import {loadSchedule,measure} from './artcc-world.js'
import {fleetScan,optimize} from './fleet-optimize.js'
import {centerPolicy} from '../public/ztl/center-policy.js'
import {useAtlantaAirspace} from '../public/ztl/geography.js'
import {segmentKey} from '../public/ztl/coverage.js'
import {atomic,digest} from './luna-budget.js'

const args=process.argv.slice(2)
const legacy=args.includes('--v3')
const [graph,visits,source]=args.filter(arg=>arg!=='--v3')
const evidence=source?JSON.parse(fs.readFileSync(source)):{date:'2026-11-13'}
const dir=studyDirectory(undefined,legacy)
fs.mkdirSync(dir,{recursive:true,mode:0o700})
const {world:raw,alternatives}=buildRoutes(graph,visits)
useAtlantaAirspace(raw.airports)
const archive=JSON.parse(fs.readFileSync(new URL('../public/ztl/initial.json',import.meta.url)))
for(const floor of [0,10000]){
 const {events,levels,seconds}=await fleetScan(raw.flights,'sim',raw.airports,floor||-Infinity)
 assert.deepEqual({count:events.length,levels,seconds,inside:Math.round(events.reduce((n,e)=>n+e.duration,0)),
  background:events.filter(e=>e.ids.every(id=>!raw.flights[id].plan)).length},floor?archive.high:archive.initial)
}
const policies=[legacy?'original':'standardized','context']
const select=(world,key)=>key==='original'?undefined:centerPolicy(world,evidence,key)
async function counts(world,policy){
 world.separationPolicy=policy
 const {high,artcc}=await measure(world)
 return {high:high.length,artcc:artcc.length}
}
const initial={},scheduled={}
for(const key of policies){
 initial[key]=await counts(raw,select(raw,key))
 console.log('Independent',key,initial[key])
}
const world=loadSchedule(),{flights,airports,fleet}=world
const scenario=select(world,'context')
console.log('Coverage',scenario.coverage)
for(const f of flights){
 const r=raw.flights[f.id]
 assert.equal(segmentKey(r),segmentKey(f))
 assert.equal(r.type,f.type)
 assert.equal(Boolean(r.plan),!!f.fleet.path)
}
for(const key of policies){
 scheduled[key]=await counts(world,select(world,key))
 console.log('Scheduled',key,scheduled[key])
}
for(const key of policies){
 const policy=select(world,key)
 world.separationPolicy=policy
 for(const f of flights){
  f.sim=f.terminal?.path||f.fleet.path||f.real
  f.plan=f.fleet
  f.demand=null
 }
 const {high,artcc}=await measure(world)
 const eligible=new Set([...high,...artcc].flatMap(e=>e.ids))
 for(const id of eligible){
  const f=flights[id],r=raw.flights[id]
  if(f.terminal||!f.fleet.path)continue
  f.demand=r.demand
  f.guides=r.guides
 }
 // Same five-pass solver, restricted to unlocked participants. The guard
 // screens every aircraft, including those outside the target populations.
 function* trials(f,pass,hits){
  for(const p of alternatives(f,pass,hits)){
   if(!p||f.siblings.some(g=>g!==f&&g.sim[0][0]<p.path.at(-1)[0]&&g.sim.at(-1)[0]>p.path[0][0]))continue
   yield p
  }
 }
 console.log('Reoptimizing',key,flights.filter(f=>f.demand).length)
 await optimize(flights,airports,trials,policy)
 const changes=flights.filter(f=>f.plan!==f.fleet).map(f=>[f.id,f.plan])
 const deterministic=await counts(world,policy)
 console.log('Optimized',key,changes.length,deterministic)
 const payload={key,schedule:fleet.terminal.hash,initial,scheduled,deterministic,changes,evidence,coverage:scenario.coverage}
 const bytes=gzipSync(JSON.stringify(payload))
 const file=new URL(key+'.json.gz',dir)
 if(fs.existsSync(file))assert.equal(digest(bytes),digest(fs.readFileSync(file)),'Different study already prepared')
 else atomic(fileURLToPath(file),bytes)
}
