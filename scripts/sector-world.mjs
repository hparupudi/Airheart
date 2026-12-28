import {readFileSync,existsSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {combinedReview,installReview} from '../public/ztl/fleet-review.js'
import {applyFleet,metrics} from '../public/ztl/fleet-view.js'
import {applyTerminal} from '../public/ztl/terminal-view.js'
import {restoreStops} from '../public/ztl/motion.js'
import {enrich} from '../public/ztl/benchmark.js'
import {useAtlantaAirspace} from '../public/ztl/geography.js'
import {useMetar} from '../public/ztl/weather.js'

export function loadSectorWorld(){
 const hash=buf=>createHash('sha256').update(buf).digest('hex')
 const hashes={}
 function read(name){
  const buf=readFileSync(new URL('../public/ztl/'+name+'.json',import.meta.url))
  hashes[name]=hash(buf)
  return buf
 }
 const unzip=name=>JSON.parse(gunzipSync(read(name)))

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
 useMetar(JSON.parse(read('metar')))
 for(const f of flights){
  f.real=f.observed
  delete f.observed
  f.markers=cadence.markers[f.id]||[]
 }
 const fleet=w.fleet=unzip('fleet'),terminal=unzip('schedule')
 fleet.hash=hash(read('fleet'))
 terminal.hash=hash(read('schedule'))
 assert.equal(terminal.base,fleet.hash)
 applyFleet(flights,log,airports,ring,JSON.parse(read('coverage')),fleet)
 applyTerminal(flights,airports,log,fleet,terminal,metrics)

 function loadLuna(){
  const path='data/fleet-luna-20261113-v1/verified.json.gz'
  if(existsSync(path)){
   const saved=gunzipSync(readFileSync(path))
   hashes.review=hash(saved)
   const run=combinedReview(w,JSON.parse(saved),unzip('schedule-review'),hashes.review)
   installReview(w,run)
   return true
  }
  return false
 }
 return {w,hashes,loadLuna}
}
