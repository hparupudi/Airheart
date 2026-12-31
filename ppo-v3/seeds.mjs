// Cache disjoint source pools once. This scratch cache contains no aircraft identifiers.
import {setup,modes,packed,root,centerResults} from './world.mjs'
import {writeFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
const {sample}=await import(new URL('public/ztl/sample.js',root))
const {flights,ring,airports}=setup('standardized'),base=packed('initial')
const paths=new Map(base.paths)
const held=new Set(modes.flatMap(k=>packed(k).review.flatMap(e=>e.ids.map(id=>flights[id].hex))))
const pools={train:[],validation:[],test:[]},own=new Map(),seen=new Set()
let seed=43137
const rng=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
const events=modes.flatMap(k=>[...base.initial[k].high,...base.initial[k].artcc])
for(let i=events.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[events[i],events[j]]=[events[j],events[i]]}
for(const {ids,t} of events){
 const fs=ids.map(i=>flights[i])
 if(fs.some(f=>held.has(f.hex))||seen.has(ids.join('/')))continue
 const points=fs.map(f=>{
  const path=paths.get(f.id)??f.fleet.path??f.real
  const s=sample(path,t),a=sample(path,t-30),b=sample(path,t+30)
  if(!s||!(s[3]>7500)||s[3]>43000||!(s[4]>105&&s[4]<620)||!s.every(Number.isFinite))return null
  return {s,v:a?.[3]!=null&&b?.[3]!=null?(b[3]-a[3])/60:0,type:f.type,fixed:!f.demand,
   origin:f.origin?.[0],dest:f.dest?.[0],dep:f.coverage.from&&f.coverage.from!=='ZTL'}
 })
 if(points.includes(null))continue
 const assigned=new Set(fs.map(f=>own.get(f.hex)).filter(Boolean))
 if(assigned.size>1)continue
 const x=rng(),split=[...assigned][0]??(x<.1?'test':x<.2?'validation':'train')
 for(const f of fs)own.set(f.hex,split)
 seen.add(ids.join('/'))
 pools[split].push(points)
}
const meta={sourcePairs:{},sourceAircraft:{},held:held.size,schedule:centerResults.schedule}
for(const k in pools){
 meta.sourcePairs[k]=pools[k].length
 meta.sourceAircraft[k]=[...own.values()].filter(v=>v===k).length
 assert(pools[k].length>20)
}
console.log(meta)
const fields=Object.fromEntries(Object.entries(airports).map(([id,a])=>[id,{p:a.p,app:a.app,tower:a.tower}]))
writeFileSync(process.argv[2],gzipSync(JSON.stringify({meta,ring,airports:fields,pools})))
