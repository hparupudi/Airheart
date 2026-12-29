import {inside} from '../public/engine.js'
import fs from 'node:fs'
import {gunzipSync,gzipSync} from 'node:zlib'
import {segmentKey} from '../public/ztl/coverage.js'
import {buildRoutes} from './fleet-initial.js'
import {optimize,fleetScan} from './fleet-optimize.js'
const file=name=>new URL('../public/ztl/'+name+'.json',import.meta.url)
const unzip=path=>JSON.parse(gunzipSync(fs.readFileSync(path)))
const {world:{flights,airports,ring},planned,alternatives}=buildRoutes(...process.argv.slice(2))
const summary=({events,levels,seconds})=>({
 count:events.length,levels,seconds,inside:Math.round(events.reduce((n,e)=>n+e.duration,0)),
 background:events.filter(e=>e.ids.every(id=>!flights[id].plan)).length
})
if(process.argv.includes('--initial')){
 const initial=summary(await fleetScan(flights,'sim',airports))
 const high=summary(await fleetScan(flights,'sim',airports,10000))
 const packed=unzip(file('fleet'))
 const {default:assert}=await import('node:assert/strict')
 assert.deepEqual(initial,packed.stats.initial)
 for(const f of flights)assert.equal(!!f.plan,!!packed.entries[f.id].path)
 console.log({initial,high})
 fs.writeFileSync(file('initial'),JSON.stringify({initial,high})+'\n')
 process.exit(0)
}
const real=summary(await fleetScan(flights,'real',airports))
console.log('Recorded',real)
const {before,audit}=await optimize(flights,airports,alternatives)
const stats={real,initial:summary(before),final:summary(audit)}
stats.high=summary(await fleetScan(flights,'sim',airports,10000))
console.log(stats)
const entries=flights.map(f=>{
 const row={key:segmentKey(f),reason:f.reason}
 if(f.plan)Object.assign(row,{...f.plan,changed:f.initial!==f.plan})
 return row
})
for(const f of planned){
 const path=f.plan.path
 if(path[0][0]!==+(f.demand.start+f.plan.delay).toFixed(3)||path.at(-1)[0]>f.until)throw Error('Timing mismatch '+f.id)
 if(path.some(p=>!inside(p[2],p[1],ring)))throw Error('Outside ZTL '+f.id)
}
const output=gzipSync(JSON.stringify({version:1,stats,entries}),{level:6})
const drafts=new URL('../data/',import.meta.url)
fs.mkdirSync(drafts,{recursive:true})
fs.writeFileSync(new URL('fleet-draft.json.gz',drafts),output)
console.log('Output bytes',output.length)
