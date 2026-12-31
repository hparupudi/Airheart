// Offline only. Run from flight-lab root with the same route inputs as fleet-initial.
import {loadReplay,measure,compare,counts} from './wake-study-lib.js'
import {replayPolicy} from '../public/ztl/wake-policy.js'
import {writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {buildRoutes} from './fleet-initial.js'
import {optimize} from './fleet-optimize.js'
import {segmentKey} from '../public/ztl/coverage.js'
import {useAtlantaAirspace} from '../public/ztl/geography.js'
const [profile,graph,visits,out]=process.argv.slice(2)
mkdirSync(out,{recursive:true})
const {world,profiles,initial:reset,scheduled:restore}=loadReplay(profile)
const {flights,airports}=world
const pairs=new Map()
function observe(i,j,h,planning){
 const key=(planning?'guard':'score')+'-'+h
 if(!pairs.has(key))pairs.set(key,new Set())
 pairs.get(key).add(i+'/'+j)
}
function stats(){
 const result=Object.fromEntries([...pairs].map(([k,v])=>[k,v.size]))
 pairs.clear()
 return result
}
world.separationPolicy=replayPolicy(world,profiles,{observe})
reset()
const initial=await measure(world)
const wakePairs={initial:stats()}
console.log('Initial',counts(initial))
restore()
const scheduled=await measure(world)
wakePairs.scheduled=stats()
console.log('Scheduled',counts(scheduled))
const {world:raw,alternatives}=buildRoutes(graph,visits)
useAtlantaAirspace(raw.airports)
for(const f of flights){
 const r=raw.flights[f.id]
 assert.equal(segmentKey(r),segmentKey(f))
 assert.equal(r.type,f.type)
 assert.equal(Boolean(r.plan),!!f.fleet.path)
}
const eligible=new Set([...scheduled.high,...scheduled.artcc].flatMap(e=>e.ids))
for(const id of eligible){
 const f=flights[id],r=raw.flights[id]
 if(f.terminal||!f.fleet.path)continue
 f.demand=r.demand
 f.guides=r.guides
}
function* trials(f,pass,hits){
 for(const p of alternatives(f,pass,hits)){
  if(!p||f.siblings.some(g=>g!==f&&g.sim[0][0]<p.path.at(-1)[0]&&g.sim.at(-1)[0]>p.path[0][0]))continue
  yield p
 }
}
console.log('Eligible',flights.filter(f=>f.demand).length)
await optimize(flights,airports,trials,world.separationPolicy)
const changes=flights.filter(f=>f.plan!==f.fleet).map(f=>[f.id,f.plan.path])
assert.ok(changes.every(([id])=>flights[id].demand&&!flights[id].terminal))
wakePairs.optimization=stats()
const result=await measure(world)
wakePairs.final=stats()
const report={wakePairs,changedSegments:changes.length,independentToScheduled:compare(initial,scheduled),scheduledToReoptimized:compare(scheduled,result),independentToReoptimized:compare(initial,result)}
console.log(JSON.stringify(report))
writeFileSync(join(out,'new-solve.json'),JSON.stringify(report,null,2)+'\n')
writeFileSync(join(out,'new-paths.json.gz'),gzipSync(JSON.stringify(changes)))
