// Baseline-versus-upgraded classification on unchanged November 13 trajectories.
// Historical assess() is unchanged. Inferred and Monte Carlo overlays are simulated.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {applyFleet,metrics} from '../public/ztl/fleet-view.js'
import {applyTerminal} from '../public/ztl/terminal-view.js'
import {restoreStops} from '../public/ztl/motion.js'
import {enrich} from '../public/ztl/benchmark.js'
import {useAtlantaAirspace} from '../public/ztl/geography.js'
import {analyze} from '../public/ztl/encounters.js'
import {overlay,monteCarlo,transitionMatrix,roleCounts} from '../public/ztl/modes.js'
import {useMetar} from '../public/ztl/weather.js'

const out=process.argv[2]||'/tmp/airheart-context'
mkdirSync(out,{recursive:true})
const hash=buf=>createHash('sha256').update(buf).digest('hex')
const hashes={}
function read(name){
 const buf=readFileSync(new URL('../public/ztl/'+name+'.json',import.meta.url))
 hashes[name]=hash(buf)
 return buf
}
const unzip=name=>JSON.parse(gunzipSync(read(name)))
const t0=performance.now()
const w=unzip('region')
const {flights,airports,log,ring}=w
const cadence=JSON.parse(read('cadence'))
for(let i=0;i*500<flights.length;i++){
 const paths=unzip('paths'+i),block=flights.slice(i*500,i*500+paths.length)
 paths.forEach(([real,sim],j)=>Object.assign(block[j],{real,legacy:real,sim}))
 enrich(block,unzip('reports'+i),i*500).forEach(({real},j)=>block[j].observed=real)
}
restoreStops(w)
useAtlantaAirspace(airports)
useMetar(JSON.parse(readFileSync(new URL('../public/ztl/metar.json',import.meta.url))))
for(const f of flights){
 f.real=f.observed
 delete f.observed
 f.markers=cadence.markers[f.id]||[]
}
const fleet=w.fleet=unzip('fleet'),terminal=unzip('schedule')
fleet.hash=hash(read('fleet'))
terminal.hash=hash(read('schedule'))
applyFleet(flights,log,airports,ring,JSON.parse(read('coverage')),fleet)
applyTerminal(flights,airports,log,fleet,terminal,metrics)

async function side(key){
 const start=performance.now()
 const historical=await analyze(w,key)
 const scanMs=performance.now()-start
 const inferredStart=performance.now()
 const inferred=overlay(historical,w,key,'inferred')
 const inferredMs=performance.now()-inferredStart
 const mcStart=performance.now()
 const mc=monteCarlo(historical,w,key,{seeds:[13,29,47,61,83]})
 const mcMs=performance.now()-mcStart
 return {
  key,hours:historical.seconds/3600,raw:historical.events.length,
  historical:historical.counts,rate:historical.rate,
  inferred:inferred.counts,roles:inferred.roles||roleCounts(inferred.counts),monteCarlo:mc.distribution,
  transitions:transitionMatrix(historical,inferred),
  scanMs,inferredMs,mcMs
 }
}
const real=await side('real')
const sim=await side('sim')
const result={
 capturedAt:new Date().toISOString(),
 date:'2026-11-13',
 segments:flights.length,
 aircraft:new Set(flights.map(f=>f.hex)).size,
 hashes,
 note:'Historical counts use verified evidence only. Inferred and Monte Carlo results are simulated. No-obligation is not verified compliant. Inferred flights receive IFR or VFR; unpublished Class E/G below 14,500 ft is modeled.',
 real,sim,totalMs:performance.now()-t0
}
writeFileSync(out+'/upgraded.json',JSON.stringify(result,null,2)+'\n')
console.log(JSON.stringify({
 realRaw:real.raw,simRaw:sim.raw,
 realHistorical:real.historical,realInferred:real.inferred,realRoles:real.roles,
 simHistorical:sim.historical,simInferred:sim.inferred,simRoles:sim.roles,
 totalMs:result.totalMs
},null,2))
