// Independent check of both actors against the frozen verifier table. No training needed.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createPolicy} from './policy.mjs'
import assert from 'node:assert/strict'
const bytes=name=>readFileSync(new URL(name,import.meta.url))
const data=JSON.parse(gunzipSync(bytes('encounters.json.gz')))
const records=JSON.parse(bytes('training.json'))
const units={step:4000,altitude:2000,retime:45,release:300,pace:9}
for(const [label,filename] of [['original','original.json'],['chosen','larger.json']]){
 const actor=createPolicy(JSON.parse(bytes(filename)))
 for(const split of ['test','transfer']){
  const rows=data.cases.filter(c=>c.split===split)
  let optimal=0,accepted=0,rejected=0,abstained=0,total=0
  for(const c of rows){
   const {choice}=actor.propose(c.id,c.packet)
   function reward([id,status]){
    if(id===-1)return 0
    if(status!=='accepted')return -1
    const [,,kind,amt,,delay]=c.packet.menu.find(m=>m[0]===id)
    return 1-.2*Math.min(1,Math.abs(delay)/300)-.1*Math.min(1,Math.abs(amt)/units[kind])
   }
   const r=reward(c.outcomes.find(o=>o[0]===choice))
   if(Math.max(...c.outcomes.map(reward))-r<=1e-6)optimal++
   if(r>0)accepted++
   else if(r<0)rejected++
   else abstained++
   total+=r
  }
  const scores={optimal,accepted,rejected,abstained,cases:rows.length}
  for(const [k,v] of Object.entries(scores))assert.equal(records[label][split][k],v)
  assert(Math.abs(records[label][split].mean-total/rows.length)<1e-6)
  console.log(label,split,scores)
 }
}
