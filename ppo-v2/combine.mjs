// node combine.mjs expanded.json.gz original.json.gz run1.gz run2.gz ...
import {readFileSync,writeFileSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {schema,encode} from './policy.mjs'
const [file,original,...files]=process.argv.slice(2)
assert(file&&files.length)
const digest=x=>createHash('sha256').update(x).digest('hex')
const originalData=JSON.parse(gunzipSync(readFileSync(original)))
const seeds=[],library={},raw=[],seen=new Set()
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
  raw.push({id:hash.slice(0,20),seed:d.meta.seed,mode:d.meta.mode,groups:[a,b],edits,high,artcc,
   packet,obs,outcomes})
 }
}
// Reuse the frozen train, validation and test rows. The old run files are passed in seed order.
const old=originalData.cases
for(const [i,c] of old.entries()){
 assert.equal(raw[i].id,c.id)
 assert.deepEqual(raw[i].groups,c.groups)
 assert.deepEqual(raw[i].obs,c.obs)
}
const oldIds=new Set(old.flatMap(c=>c.groups))
const blocked=new Set(old.filter(c=>c.split!=='train').flatMap(c=>c.groups))
const extras=raw.slice(old.length).filter(c=>!c.groups.some(g=>blocked.has(g)))
// Partition unseen aircraft before scoring. Choose connected components among new-new
// pairs in a deterministic order independent of outcomes. Remove all train/test bridges.
parent.clear()
const fresh=extras.filter(c=>c.groups.every(g=>!oldIds.has(g)))
for(const {groups:[a,b]} of fresh)parent.set(root(a),root(b))
const components=Object.values(Object.groupBy(fresh,c=>root(c.groups[0])))
components.sort((a,b)=>digest(a[0].id).localeCompare(digest(b[0].id)))
const held=new Set(), tune=new Set()
let n=0
for(const group of components){
 if(n>=Math.ceil(.35*fresh.length))break
 const selected=n<Math.ceil(.23*fresh.length)?held:tune
 for(const c of group)for(const id of c.groups)selected.add(id)
 n+=group.length
}
const provisional=old.slice()
for(const c of extras){
 const count=c.groups.filter(g=>held.has(g)).length
 const validationCount=c.groups.filter(g=>tune.has(g)).length
 if(count===1||validationCount===1)continue
 c.split=count===2?'transfer':validationCount===2?'tune':'train'
 provisional.push(c)
}
const {geometryFilter}=await import('./filter.mjs')
const repeat=geometryFilter(groups)
const excluded=provisional.filter(c=>['train','validation','tune'].includes(c.split)&&repeat(c))
const excludedSet=new Set(excluded)
const cases=provisional.filter(c=>!excludedSet.has(c))
const filtered=Object.fromEntries(Object.entries(Object.groupBy(excluded,c=>c.split+'-'+(c.seed<131134?'old':'new'))).map(([k,v])=>[k,v.length]))
console.log('Geometry exclusions',filtered)
const sizes={train:0,validation:0,test:0,transfer:0,tune:0}
const ownership=new Map()
for(const c of cases)for(const id of c.groups){
 if(!ownership.has(id))ownership.set(id,c.split)
 assert.equal(ownership.get(id),c.split)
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
 filtered,original:digest(readFileSync(original)),omitted:raw.length-cases.length,aircraft:ownership.size,stats}
const bytes=gzipSync(JSON.stringify({meta,library,cases}),{level:9})
writeFileSync(file,bytes)
console.log(meta.aircraft,meta.omitted,duplicates,stats,digest(bytes))
