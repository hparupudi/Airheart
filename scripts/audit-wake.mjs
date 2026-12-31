// Independent of the solver's reservation index. Restore the two saved path
// sets in a fresh process and scan the entire replay in chronological bins.
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync,gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {loadReplay,measure,compare,scopes} from './wake-study-lib.js'
import {replayPolicy} from '../public/ztl/wake-policy.js'
const [file,previous,current]=process.argv.slice(2)
const {world,profiles,initial,scheduled}=loadReplay(file)
const {flights}=world
const read=(dir,key)=>readFileSync(join(dir,key))
const save=(name,content)=>writeFileSync(join(current,name),content)
const input=dir=>gunzipSync(read(dir,'new-paths.json.gz'))
const digest=buf=>createHash('sha256').update(buf).digest('hex')
const summary={previousPaths:digest(input(previous)),currentPaths:digest(input(current))}
const policy=replayPolicy(world,profiles)
function describe(f){
 const a=policy.aircraft[f.id]
 return !a.weightClass?'unknown':a.inferred?'registration':a.designator!==a.type?'annotated':'reported'
}
function groups(array){
 return Object.fromEntries(Object.entries(Object.groupBy(array,describe)).map(([k,v])=>[k,v.length]))
}
summary.segments=groups(flights)
summary.addresses=groups([...new Map(flights.map(f=>[f.hex,f])).values()])
const superFlights=flights.filter(f=>policy.aircraft[f.id].weightClass==='super')
summary.superAddresses=new Set(superFlights.map(f=>f.hex)).size
summary.superSegments=superFlights.length
summary.altitude={}
function altitude(stage){
 const levels=superFlights.flatMap(f=>f.sim.map(p=>p[3])).filter(Number.isFinite)
 summary.altitude[stage]={minFt:levels.length?Math.min(...levels):null,atOrBelow24000:levels.filter(z=>z<=24000).length}
}
const toCSV=rows=>rows.map(r=>r.join(',')).join('\n')+'\n'
save('segments.csv',toCSV([['segment','reported','wake_type','source','cwt','weight','faa_pdf_page','rvsm_listing','faa_designator','faa_weight','icao_wtc','order_effective'],
 ...flights.map(f=>{
  const a=policy.aircraft[f.id]
  return [f.id,f.type,a.type,describe(f),a.cwt,a.weightClass,a.page,a.rvsm,a.designator,a.faaWeight,a.icaoWtc,a.effective]
 })]))
function restore(dir){
 scheduled()
 const changes=JSON.parse(input(dir))
 assert.equal(new Set(changes.map(([id])=>id)).size,changes.length)
 for(const [id,path] of changes){
  const f=flights[id]
  assert.ok(!f.terminal&&f.fleet.path&&path.length>1)
  f.sim=path
 }
}
const deltas=(start,schedule,end)=>({independentToScheduled:compare(start,schedule),
 scheduledToReoptimized:compare(schedule,end),independentToReoptimized:compare(start,end)})
async function rescan(dir,useWake){
 world.separationPolicy=useWake?policy:replayPolicy(world,profiles,{useWake:false})
 initial()
 if(useWake)altitude('initial')
 const start=await measure(world)
 scheduled()
 if(useWake)altitude('scheduled')
 const schedule=await measure(world)
 restore(dir)
 altitude(useWake?'wake':'previous')
 const end=await measure(world)
 const report=JSON.parse(read(dir,'new-solve.json'))
 const stats=deltas(start,schedule,end)
 for(const [key,value] of Object.entries(stats))assert.deepEqual(value,report[key])
 console.log(useWake?'Wake verified':'RVSM verified',stats.scheduledToReoptimized)
 summary[useWake?'wake':'rvsm']=stats
 return {start,schedule,end}
}
const before=await rescan(previous,false)
const after=await rescan(current,true)
summary.between={}
for(const k of ['start','schedule','end'])summary.between[k]=compare(before[k],after[k])
summary.finalCoverage={}
const rows=[['scope','a','b','start_utc_s','end_utc_s','duration_s','minimum_nm','minimum_ft','h_at_cpa_nm','v_at_cpa_ft','wake_type_a','wake_type_b','source_a','source_b','longer_leg_gap_at_cpa_s','rvsm_a','rvsm_b']]
for(const scope of scopes){
 const events=after.end[scope]
 const source=e=>e.ids.map(i=>describe(flights[i]))
 summary.finalCoverage[scope]={
  events:events.length,
  bothReported:events.filter(e=>source(e).every(s=>s==='reported'||s==='annotated')).length,
  bothClassified:events.filter(e=>!source(e).includes('unknown')).length,
  overFiveAtCPA:events.filter(e=>e.h>5).length
 }
 for(const e of events)rows.push([scope,...e.ids,e.start,e.end,e.duration,e.minH,e.minV,e.h,e.v,
  ...e.ids.map(i=>policy.aircraft[i].type),...source(e),e.gap,...e.ids.map(i=>policy.aircraft[i].rvsm)])
}
save('final-conflicts.csv',toCSV(rows))
save('rescans.json.gz',gzipSync(JSON.stringify({before,after})))
save('audit.json',JSON.stringify(summary,null,2)+'\n')
console.log(summary.finalCoverage,summary.altitude,summary.between.end)
