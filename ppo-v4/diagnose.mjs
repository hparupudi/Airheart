// Quantify initial screening coverage separately from actual accepted actions.
import {createPolicy} from './policy.mjs'
import {createReadStream,readFileSync} from 'node:fs'
import {createGunzip} from 'node:zlib'
import {createInterface} from 'node:readline'
import assert from 'node:assert/strict'
const file=s=>new URL(s,import.meta.url)
const get=s=>JSON.parse(readFileSync(file(s)))
const v3='../ppo-v3/'
const {episodes}=get(v3+'manifest.json')
const agents=[createPolicy(get(v3+'model.json')),createPolicy(get('model.json'))]
const baseline=get(v3+'replay.json')
const old=get(v3+'test-replay.json').at(-1)
const updated=get('test-replay.json').at(-1)
const test={total:0,locked:0,clearHint:0,choiceChanges:0,abstentionChanges:0,
 v3Cleared:old.cleared,v4Cleared:updated.cleared,v3Accepted:old.accepted}
let index=0
for await(const line of createInterface({input:createReadStream(file(v3+'packets.jsonl.gz')).pipe(createGunzip())})){
 if(index++<episodes.train+episodes.validation)continue
 for(const {item,hash} of JSON.parse(line).cases){
  assert(item.menu.length>0)
  test.total++
  test.locked+=Number(item.aircraft.every(a=>a.fixed))
  test.clearHint+=Number(item.menu.some(m=>m[4]===0&&m[6]===false))
  const [a,b]=agents.map(policy=>policy.propose(hash,item).choice)
  test.choiceChanges+=Number(a!==b)
  test.abstentionChanges+=Number((a===-1)!==(b===-1))
 }
}
assert.equal(test.total,old.targets)
assert.equal(test.total,updated.targets)
const full=[]
for(const r of get('replay.json').rows.filter(x=>x.stage==='independent')){
 const {profile,scope,coverage,v3:cleared}=r
 const original=baseline.profiles[profile].independent
 const decisions=original.scopeDecisions[scope]
 assert.equal(original.metrics[scope].net,cleared)
 const adjustable=coverage.total-coverage.locked
 full.push({profile,scope,...coverage,adjustable,cleared,fullRate:cleared/coverage.total,
  adjustableRate:cleared/adjustable,clearHintRate:coverage.clearHint/coverage.total,
  v3QueueDecisions:decisions,v3AllAccepted:original.outcomes.accepted})
}
console.log(JSON.stringify({test,full},null,2))
