// Cross-check every saved input and legal action, plus PyTorch vs JS logits on validation examples.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,createReadStream} from 'node:fs'
import {createGunzip,gunzipSync} from 'node:zlib'
import {createInterface} from 'node:readline'
import {createPolicy,encode} from './policy.mjs'
const file=name=>new URL(name,import.meta.url)
const sha=d=>createHash('sha256').update(d).digest('hex')
const meta=JSON.parse(readFileSync(file('manifest.json')))
const model=JSON.parse(readFileSync(process.argv[2]??file('model.json')))
assert.equal(meta.encoder,model.encoder)
assert.equal(meta.encoder,sha(readFileSync(file('policy.mjs'))))
assert.equal(meta.schedule,model.schedule)
for(const [name,hash] of Object.entries(meta.files))assert.equal(sha(readFileSync(file(name))),hash)
assert.equal(model.dataset,meta.files['encounters.bin.gz'])
const actor=createPolicy(model),seen=new Set(),width=182+33*24
const binary=gunzipSync(readFileSync(file('encounters.bin.gz')))
const f=new Float32Array(binary.buffer,binary.byteOffset,binary.length/4)
const i=new Int32Array(f.buffer,f.byteOffset,f.length)
let n=0,parity=0,maxError=0
for await(const line of createInterface({input:createReadStream(file('packets.jsonl.gz')).pipe(createGunzip())})){
 const {cases,mode}=JSON.parse(line)
 assert.equal(cases.length,4)
 for(const {hash,item,center,high} of cases){
  assert(center||high)
  assert.equal(!!item.artcc,center)
  assert.equal(item.separation.mode??'context',mode)
  assert.equal(sha(JSON.stringify(item)),hash)
  assert(!seen.has(hash));seen.add(hash)
  const {state,actions,choices}=encode(item),offset=n*width
  assert(state.every((x,j)=>Math.fround(x)===f[offset+j]))
  for(let a=0;a<33;a++){
   const pos=offset+182+33*17+a*7
   assert.equal(i[pos],choices[a]??-2)
   if(choices[a]==null)continue
   assert(actions[a].every((x,j)=>Math.fround(x)===f[offset+182+a*17+j]))
   if(a>0)assert(i[pos+1]===-1||((i[pos+1]&(1<<(n%4)))&&(i[pos+2]&(1<<(n%4)))))
  }
  const reference=model.parity[n-meta.episodes.train*4]
  if(reference){
   const {logits}=actor.scores(item)
   assert.equal(logits.length,reference.length)
   maxError=Math.max(maxError,...logits.map((x,j)=>Math.abs(x-reference[j])))
   assert.equal(actor.propose(hash,item).choice,choices[reference.indexOf(Math.max(...reference))])
   parity++
  }
  n++
 }
}
assert.equal(parity,12)
assert.equal(n,meta.distinct)
assert.equal(n*width,f.length)
assert(maxError<.0001)
console.log({checked:n,parity,maxError})
