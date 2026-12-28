// Run from the repository root. No network, provider or live traffic inputs.
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {applyFleet,metrics} from '../public/ztl/fleet-view.js'
import {applyTerminal} from '../public/ztl/terminal-view.js'
import {restoreStops} from '../public/ztl/motion.js'
import {enrich,evaluate} from '../public/ztl/benchmark.js'
import {combinedReview,installReview} from '../public/ztl/fleet-review.js'
import {useAtlantaAirspace} from '../public/ztl/geography.js'
import {encounter,report} from '../public/ztl/encounters.js'
import {classes} from '../public/ztl/separation.js'
const out=process.argv[2]||'separation-results'
mkdirSync(out,{recursive:true})
const hashes={}
const hash=buf=>createHash('sha256').update(buf).digest('hex')
function read(name){
 const buf=readFileSync('public/ztl/'+name+'.json')
 hashes[name]=hash(buf)
 return buf
}
const unzip=name=>JSON.parse(gunzipSync(read(name)))
const w=unzip('region'),{flights,airports,log,ring}=w
const cadence=JSON.parse(read('cadence'))
for(let i=0;i*500<flights.length;i++){
 const paths=unzip('paths'+i),block=flights.slice(i*500,i*500+paths.length)
 paths.forEach(([real,sim],j)=>Object.assign(block[j],{real,legacy:real,sim}))
 enrich(block,unzip('reports'+i),i*500).forEach(({real},j)=>block[j].observed=real)
}
restoreStops(w)
useAtlantaAirspace(airports)
for(const f of flights){f.real=f.observed;delete f.observed;f.markers=cadence.markers[f.id]||[]}
const fleet=w.fleet=unzip('fleet'),terminal=unzip('schedule')
fleet.hash=hash(read('fleet'));terminal.hash=hash(read('schedule'))
assert.equal(terminal.base,fleet.hash)
applyFleet(flights,log,airports,ring,JSON.parse(read('coverage')),fleet)
applyTerminal(flights,airports,log,fleet,terminal,metrics)

const rows=[],aircraft=new Set(flights.map(f=>f.hex)).size
const csv=(name,records)=>{
 const keys=Object.keys(records[0]),safe=v=>'"'+String(v??'').replace(/^[=+@]/,"'$&").replaceAll('"','""')+'"'
 writeFileSync(out+'/'+name+'.csv',[keys,...records.map(r=>keys.map(k=>safe(r[k])))].map(r=>r.join(',')).join('\n')+'\n')
}
function save(label,raw,events,classified=true){
 const s=report(events,raw.seconds)
 const closest=events.reduce((a,b)=>a.slant<=b.slant?a:b)
 const archived=label==='A'||label==='B'
 const row={label,aircraft,segments:flights.length,hours:+(raw.seconds/3600).toFixed(3),raw:events.length,
  hits:archived?null:s.hits,inside:archived?null:s.common.inside||0,runway_review:archived?null:s.runwayReview,
  ...Object.fromEntries(classes.map(k=>[k,classified?s.counts[k]:null])),
  marginal:s.common.marginal||0,median_s:s.median,min_raw_cpa_nm:closest.horizontal,raw_simultaneous_ft:closest.verticalFt,
  min_supported_cpa_nm:archived?null:s.closest?.[0],simultaneous_ft:archived?null:s.closest?.[1],
  raw_seconds:s.duration,supported_seconds:s.supported,per1000h:s.rate,delta_pct:100*(events.length/(rows[0]?.raw||events.length)-1),
  established_shortfalls:s.shortfalls,established_seconds:s.below,gap:events.filter(e=>e.issues.includes('gap')).length,
  jumps:events.filter(e=>e.issues.includes('jump')).length,ambiguous:events.filter(e=>e.issues.includes('ambiguous report')).length,
  fixedPairs:events.filter(e=>e.ids.every(i=>flights[i].fleet.reason)).length}
 if(archived)for(const k of ['marginal','supported_seconds','gap','jumps','ambiguous'])row[k]=null
 if(!classified)row.established_shortfalls=row.established_seconds=null
 if(classified)assert.equal(classes.reduce((n,k)=>n+s.counts[k],0),row.raw)
 rows.push(row)
 console.log(label,row.raw,row.INDETERMINATE,row.INSUFFICIENT_TELEMETRY,row.hours)
 csv('study',rows)
 if(['F','Plan','Luna'].includes(label)){
  csv(label,events.map(e=>({ids:e.ids.join('/'),callsigns:e.callsigns.join('/'),start:e.start,end:e.end,duration:e.duration,
   closest:e.t,nm:e.horizontal,ft:e.verticalFt,min_nm:e.minH,min_ft:e.minV,max_gap:e.maxGap,supported:e.supported,
   hits:e.hits,track_sources:e.aircraft.map(p=>p.quality.source).join('/'),runway_warnings:e.runwayWarnings.join(' / '),
   common:e.common,classification:e.assessment.classification,reason:e.assessment.rationale,issues:e.issues.join('/'),
   facility_hints:e.aircraft.map(p=>p.facility).join('/'),airspace:e.aircraft.map(p=>p.airspace).join('/'),
   rules:e.assessment.rules.join('/'),sources:(e.assessment.sources.length?e.assessment.sources:e.screenSources).join('/')})))
 }
}
csv('runway-checks',flights.flatMap(f=>(f.runwayChecks||[]).map((check,i)=>({
 id:f.id,call:f.call,at:f.terminal.events[i].at,runway:check.key,cycle:check.cycle,status:check.status,
 threshold_lat:check.threshold?.[0],threshold_lon:check.threshold?.[1]
}))))
const scan=(key,scenario,continuous)=>evaluate(flights.map(f=>({...f,start:0,end:86400})),key,airports,{floor:-Infinity,scenario,continuous})
async function original(label,key){
 const original=await scan(key,'terminal',false)
 const unassessed=original.events.map(e=>({...e,issues:[],assessment:{},intervals:[],supported:0,belowSeconds:0}))
 save(label,original,unassessed,false)
 const raw=await scan(key,'terminal',true)
 const events=raw.events.map(e=>encounter(e,key,w))
 save(label+' normalized',raw,events,false)
 if(label==='B')save('C',raw,events)
}
await original('A','legacy')
await original('B','real')
async function analyze(key,label){
 const raw=await scan(key,'common',true)
 const classify=(stage,maxGap)=>raw.events.map(e=>encounter(e,key,w,{stage,settings:{maxGap}}))
 if(label==='F'){
  save('D',raw,classify('radar',30))
  save('E',raw,classify('procedures',30))
 }
 const events=classify('full',30)
 save(label,raw,events)
 if(label==='F')for(const gap of [5,10,15,30,60]){
  // A lower cutoff cannot validate an event already unsupported at 30 s.
  const varied=gap===30?events:events.map((e,i)=>e.maxGap<=Math.min(gap,30)?e:
   encounter(raw.events[i],key,w,{settings:{maxGap:gap}}))
  save('G'+gap,raw,varied)
 }
 return events.map(e=>({ids:e.ids,t:e.t,start:e.start,end:e.end,classification:e.assessment.classification}))
}
await analyze('real','F')
const before=await analyze('sim','Plan')
const path='data/fleet-luna-20261113-v1/verified.json.gz'
const attribution={initialProxy:fleet.stats.initial.count,planProxy:fleet.scans['terminal/0/sim'].events.length,
 deterministicChanges:flights.filter(f=>f.fleet.changed).length}
if(existsSync(path)){
 const saved=gunzipSync(readFileSync(path))
 hashes.review=hash(saved)
 const run=combinedReview(w,JSON.parse(saved),unzip('schedule-review'),hashes.review)
 installReview(w,run)
 const after=await analyze('sim','Luna')
 const relevant=e=>e.ids.some(id=>run.changed.has(id))
 const matches=(e,g)=>e.ids.join('/')===g.ids.join('/')&&e.start<g.end&&g.start<e.end
 const a=before.filter(relevant),b=after.filter(relevant)
 Object.assign(attribution,{applied:run.accepted,netProxy:run.net,changedBefore:a.length,changedAfter:b.length,
  absentAfter:a.filter(e=>!b.some(g=>matches(e,g))).length,newAfter:b.filter(e=>!a.some(g=>matches(e,g))).length})
}
writeFileSync(out+'/inputs.json',JSON.stringify({hashes,attribution},null,2)+'\n')
console.log(attribution)
