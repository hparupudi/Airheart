// node assemble.mjs dataset.json.gz run1.gz run2.gz ...
import {readFileSync,writeFileSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {schema,encode} from './policy.mjs'
const [file,...files]=process.argv.slice(2)
assert(file&&files.length)
const digest=x=>createHash('sha256').update(x).digest('hex')
const seeds=[],library={},cases=[],seen=new Set()
let duplicates=0
const parent=new Map(),groups=new Map()
function anonymous(id){
 if(!groups.has(id))groups.set(id,groups.size)
 return groups.get(id)
}
function root(a){
 if(!parent.has(a))parent.set(a,a)
 if(parent.get(a)!==a)parent.set(a,root(parent.get(a)))
 return parent.get(a)
}
for(const path of files){
 const d=JSON.parse(gunzipSync(readFileSync(path)))
 assert(!seeds.some(m=>m.seed===d.meta.seed))
 assert(!seeds.length||seeds[0].schedule===d.meta.schedule)
 seeds.push(d.meta)
 Object.assign(library,d.library)
 for(const row of d.rows){
  const {packet,outcomes,high,artcc}=row
  const [a,b]=row.groups.map(anonymous)
  assert(high||artcc)
  const hash=digest(JSON.stringify(packet))
  if(seen.has(hash)){duplicates++;continue}
  seen.add(hash)
  parent.set(root(a),root(b))
  const obs=encode(packet)
  assert.deepEqual(obs.choices,outcomes.map(r=>r[0]))
  assert(outcomes[0][1]==='skipped'&&outcomes.slice(1).every(r=>['rejected','accepted'].includes(r[1])))
  const edits=row.edits??row.pace.map(slowPct=>slowPct?{slowPct}:null)
  assert(edits.some(Boolean))
  cases.push({id:hash.slice(0,20),seed:d.meta.seed,mode:d.meta.mode,groups:[a,b],edits,high,artcc,
   packet,obs,outcomes})
 }
}
// Assign entire connected components of the encounter graph, including all variants.
const components=Object.values(Object.groupBy(cases,c=>root(c.groups[0]))).sort((a,b)=>b.length-a.length)
const sizes={train:0,validation:0,test:0},target={train:.76,validation:.12,test:.12}
for(const group of components){
 const gap=k=>target[k]*cases.length-sizes[k]
 const split=Object.keys(sizes).sort((a,b)=>gap(b)-gap(a))[0]
 for(const c of group)c.split=split
 sizes[split]+=group.length
}
const stats={}
for(const k of Object.keys(sizes)){
 const rows=cases.filter(c=>c.split===k)
 const count=fn=>rows.filter(fn).length
 assert(rows.length&&count(c=>c.high)&&count(c=>c.artcc))
 stats[k]={cases:rows.length,high:count(c=>c.high),artcc:count(c=>c.artcc),both:count(c=>c.high&&c.artcc),
  standardized:count(c=>c.mode==='standardized'),context:count(c=>c.mode==='context'),
  solvable:count(c=>c.outcomes.some(o=>o[1]==='accepted')),
  trials:rows.reduce((s,c)=>s+c.packet.menu.length,0)}
}
const meta={schema,date:'2026-11-13',source:'Airheart ZTL • adsb.lol derived database, ODbL 1.0',
 synthetic:true,encoder:digest(readFileSync(new URL('policy.mjs',import.meta.url))),seeds,duplicates,
 components:components.length,largest:components[0].length,stats}
const bytes=gzipSync(JSON.stringify({meta,library,cases}),{level:9})
writeFileSync(file,bytes)
console.log(meta.components,meta.largest,duplicates,stats,digest(bytes))
