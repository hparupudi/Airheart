// Independent November 13 routes, exact v4 masks, separation policies and scope scans.
import {build,tick} from './environment.mjs'
import {run} from './controller.mjs'
import {measure,fleetScan,matchEpisodes,worsened,digest,centerResults} from './world.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const [mode,graph,modelPath,out]=process.argv.slice(2)
const bytes=readFileSync(modelPath),model=JSON.parse(bytes)
assert.equal(model.schema,'airheart-sector-joint-v1')
assert.equal(model.encoder,digest(readFileSync(new URL('policy.mjs',import.meta.url))))
const base=JSON.parse(readFileSync(new URL('../ppo-v4/replay.json',import.meta.url)))
const old=base.profiles[mode].independent
assert.equal(old.schedule,centerResults.schedule)
const env=await build(mode,graph)
assert.deepEqual(env.source,old.source)
const {world,before}=env
const scan=async floor=>(await fleetScan(world.flights,'sim',world.airports,floor||-Infinity,world.separationPolicy)).events
const original=[await scan(0),await scan(10000)]
console.log('Restored',mode,env.source)
const result=await run(env,{layers:model.layers})
assert.equal(result.stats.ticks,86400/tick)
assert(world.flights.every(f=>f.demand||f.sim===env.original[f.id]))
console.log(result.stats)
function delta(a,b){
 const match=matchEpisodes(a)
 let added=0,worse=0
 for(const hit of b){
  const prior=match(hit)
  if(!prior)added++
  else if(worsened(prior,hit))worse++
 }
 return {before:a.length,remaining:b.length,net:a.length-b.length,new:added,worsened:worse,rate:(a.length-b.length)/a.length}
}
const audit={all:delta(original[0],await scan(0)),inclusive:delta(original[1],await scan(10000))}
const after=await measure(world)
const metrics={}
for(const k of ['high','artcc']){
 const current=delta(before[k],after[k]),v4=old.metrics[k]
 assert.equal(current.before,v4.before)
 metrics[k]={...current,v4:v4.net,v4Rate:v4.net/v4.before,deltaPP:100*(current.net-v4.net)/v4.before}
}
console.log(metrics,audit)
const report={profile:mode,model:digest(bytes),baseline:base.model,schedule:old.schedule,
 source:env.source,stats:result.stats,metrics,audit,commands:result.commands,desks:result.desks}
writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
