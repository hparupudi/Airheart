import test from 'node:test'
import assert from 'node:assert/strict'
import {combinedReview,installReview,queue} from '../public/ztl/fleet-review.js'
import {decisionRows,matchDecisions} from '../public/ztl/fleet-decisions.js'

const key='terminal/0/sim'
function fixture(){
 const flights=['ONE','TWO','THREE'].map((search,id)=>({search,id,sim:[[1],[3]],times:[],fleet:{path:[[1],[2]]}}))
 flights[2].terminal={events:[{}]}
 const world={flights,fleet:{terminal:{base:'fleet',hash:'plan'},scans:{[key]:{events:[{},{}]}}}}
 const run={sourceHash:'fleet',provider:'luna',groups:1,accepted:2,
  changed:[[0,[[1],[4]]],[2,[[1],[9]]]],decisions:[0,2].map(id=>({changedId:id,ids:[id,1],status:'accepted',t:id+10}))}
 const proof={terminalHash:'plan',reportHash:'file',excluded:{2:'Schedule occupied'},scans:{[key]:{events:[{}]}}}
 return {world,run,proof}
}
test('Only reverified changes apply and archived pairs are searchable by either participant',()=>{
 const {world,run,proof}=fixture()
 const review=combinedReview(world,run,proof,'file')
 assert.equal(review.net,-1)
 const rows=decisionRows(review)
 assert.equal(rows.filter(r=>r.result==='applied').length,1)
 for(const query of ['two','three'])assert.equal(matchDecisions(rows,world.flights,'archived',query)[0].id,2)
 installReview(world,review)
 assert.equal(world.flights[0].times[3],4)
 assert.deepEqual(world.flights[2].sim,[[1],[3]])
 installReview(world,null)
 assert.equal(world.flights[0].times[3],2)
 assert.deepEqual(world.flights[2].sim,[[1],[3]])
 assert.equal(run.decisions[1].status,'accepted')
})
test('Stale reports, schedules and changes to scheduled flights fail closed',()=>{
 const {world,run,proof}=fixture()
 assert.throws(()=>combinedReview(world,run,proof,'other'))
 assert.throws(()=>combinedReview(world,run,{...proof,terminalHash:'old'},'file'))
 assert.throws(()=>combinedReview(world,run,{...proof,excluded:{}},'file'))
 world.flights[1].fleet.path=null
 assert.deepEqual(queue([{ids:[1,2]}],world.flights,1),[])
})

test('Default offline proof is for this fleet and airport schedule at both altitude scopes',async()=>{
 const {readFileSync}=await import('node:fs')
 const {gunzipSync}=await import('node:zlib')
 const {createHash}=await import('node:crypto')
 const bytes=name=>readFileSync(new URL('../public/ztl/'+name+'.json',import.meta.url))
 const hash=name=>createHash('sha256').update(bytes(name)).digest('hex')
 const read=name=>JSON.parse(gunzipSync(bytes(name)))
 const t=read('schedule'),proof=read('schedule-review'),reference=read('terminal')
 assert.equal(t.base,hash('fleet'))
 assert.equal(proof.terminalHash,hash('schedule'))
 const population=s=>Object.keys({...s.entries,...s.fallback})
 assert.deepEqual(population(t),population(reference))
 assert.ok(Object.keys(reference.fallback).some(id=>t.entries[id]))
 assert.ok(Object.keys(t.fallback).every(id=>!t.entries[id]))
 for(const floor of [0,10000]){
  const label='terminal/'+floor+'/sim'
  assert.ok(proof.scans[label].events.length<=t.scans[label].events.length)
 }
})
