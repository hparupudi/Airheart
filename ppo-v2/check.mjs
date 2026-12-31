import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {encode,createPolicy,schema} from './policy.mjs'
const sha=b=>createHash('sha256').update(b).digest('hex')
const [weights,data]=process.argv.slice(2)
const model=JSON.parse(readFileSync(weights)),packed=readFileSync(data)
assert.equal(sha(packed),model.dataset)
const {meta,cases,library}=JSON.parse(gunzipSync(packed))
assert.equal(meta.schema,schema)
assert.equal(meta.encoder,model.encoder)
assert.equal(meta.encoder,sha(readFileSync(new URL('policy.mjs',import.meta.url))))
assert(meta.seeds.every(s=>s.schedule===model.schedule))
const policy=createPolicy(model)
const groups=new Map(),ids=new Map(),test={accepted:0,skipped:0,rejected:0}
let maxError=0
for(const c of cases){
 assert(c.artcc||c.high)
 assert.equal(c.artcc,!!c.packet.artcc)
 assert(c.edits.some(Boolean))
 assert(!ids.has(c.id))
 ids.set(c.id,c)
 for(const group of c.groups){
  if(groups.has(group))assert.equal(groups.get(group),c.split)
  groups.set(group,c.split)
 }
 const {packet,obs}=c
 assert.deepEqual(encode(packet),obs)
 if(c.artcc){
  const {ids:references,...facts}=packet.artcc
  assert(references.every(id=>library[id]))
  const item={...packet,artcc:{facts,passages:references.map(id=>library[id])}}
  assert.deepEqual(encode(item),obs)
 }
 assert.deepEqual(obs.choices,c.outcomes.map(o=>o[0]))
 const reply=policy.propose(c.id,packet)
 assert.deepEqual(Object.keys(reply),['caseId','choice'])
 assert.equal(reply.caseId,c.id)
 const outcome=c.outcomes.find(o=>o[0]===reply.choice)
 assert(outcome)
 if(c.split==='test')test[outcome[1]]++
}
assert(model.parity.length>0)
for(const {id,logits} of model.parity){
 const {packet}=ids.get(id)
 const js=policy.scores(packet)
 assert.equal(js.logits.length,logits.length)
 for(const [i,x] of logits.entries())maxError=Math.max(maxError,Math.abs(x-js.logits[i]))
 assert.equal(policy.propose(id,packet).choice,js.choices[logits.indexOf(Math.max(...logits))])
}
assert(maxError<.0001)
const bad=structuredClone(cases[0].packet)
bad.menu.push(bad.menu[0])
assert.throws(()=>encode(bad))
assert.throws(()=>createPolicy({...model,schema:'unknown'}))
console.log({cases:cases.length,aircraft:groups.size,test,parity:model.parity.length,maxError})
