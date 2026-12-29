// Offline exports for the fixed November replay. Only trajectory data, measured
// episodes and the verifier's structured outcomes belong in the public bundle.
import {readFileSync,writeFileSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {buildRoutes} from './fleet-initial.js'
import {measure} from './artcc-world.js'
import {useAtlantaAirspace} from '../public/ztl/geography.js'
import {segmentKey} from '../public/ztl/coverage.js'
import {centerPolicy} from '../public/ztl/center-policy.js'
import {centerResults} from '../public/ztl/center-results.js'
import {digest} from './luna-budget.js'

const file=name=>new URL('../public/ztl/'+name+'.json',import.meta.url)
const write=(name,data)=>{
 const bytes=gzipSync(JSON.stringify({schedule:centerResults.schedule,...data}))
 writeFileSync(file('center-'+name),bytes)
 console.log('Packed',name,bytes.length,digest(bytes))
}
function episodes(scan,expected){
 return Object.fromEntries(['high','artcc'].map(k=>{
  assert.equal(scan[k].length,expected[k])
  return [k,scan[k].map(({ids,start,end,t,horizontal,verticalFt,duration,minH,minV,slant,rank,h,v})=>
   ({ids,start,end,t,horizontal,verticalFt,duration,minH,minV,slant,rank,h,v}))]
 }))
}
export function packStudy(saved,before,after,flights,tasks,decisions){
 const {key,changes,schedule,coverage}=saved,counts=centerResults.plans[key]
 assert.equal(schedule,centerResults.schedule)
 assert.ok(!coverage.aircraftRecords&&!coverage.pairRecords&&!coverage.directives,'Private evidence requires separate packaging')
 const solver=changes.map(([id,{path,route}])=>[id,{path,route}])
 const luna=decisions.filter(d=>d.status==='accepted').map(d=>[d.changedId,flights[d.changedId].sim])
 const review=decisions.map(({status,reason,changedId,passages},i)=>{
  const {ids,t,start,end}=tasks[i].e
  return {ids,t,start,end,status,reason,changedId,passages}
 })
 write(key,{key,solver,luna,review,deterministic:episodes(before,counts.deterministic),combined:episodes(after,counts.combined)})
}

export async function packInitial(graph,visits){
 const {world}=buildRoutes(graph,visits)
 useAtlantaAirspace(world.airports)
 const bytes=readFileSync(file('schedule'))
 assert.equal(digest(bytes),centerResults.schedule)
 const fleet=readFileSync(file('fleet'))
 assert.equal(digest(fleet),JSON.parse(gunzipSync(bytes)).base)
 const {entries}=JSON.parse(gunzipSync(fleet)),paths=[],initial={}
 for(const f of world.flights){
  const entry=entries[f.id]
  assert.equal(segmentKey(f),entry.key)
  assert.equal(!!entry.path,!!f.plan)
  if(f.plan&&JSON.stringify(entry.path)!==JSON.stringify(f.sim))paths.push([f.id,f.sim])
 }
 for(const [mode,counts] of Object.entries(centerResults.plans)){
  world.separationPolicy=centerPolicy(world,undefined,mode)
  initial[mode]=episodes(await measure(world),counts.initial)
 }
 write('initial',{paths,initial})
}
if(process.argv[1]===fileURLToPath(import.meta.url))await packInitial(...process.argv.slice(2))
