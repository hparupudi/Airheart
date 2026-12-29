// Offline rescan of the exact public paths used in playback. No private provider data required.
import {loadSchedule,measure} from './artcc-world.js'
import {centerPolicy} from '../public/ztl/center-policy.js'
import {installReview} from '../public/ztl/fleet-review.js'
import {studyRun,stagePath} from '../public/ztl/center-replay.js'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
const read=key=>JSON.parse(gunzipSync(readFileSync(new URL('../public/ztl/center-'+key+'.json',import.meta.url))))
const base=read('initial')
const world=loadSchedule()
for(const key of ['standardized','context']){
 world.separationPolicy=centerPolicy(world,undefined,key)
 const packed=read(key)
 const run=studyRun(world,base,packed,key)
 for(const stage of ['initial','deterministic','combined']){
  if(stage==='combined')installReview(world,run)
  else for(const f of world.flights)f.sim=stagePath(run.study,f,stage)
  const scan=await measure(world)
  const known=stage==='initial'?base.initial[key]:packed[stage]
  for(const pop of ['high','artcc']){
   const ids=e=>[e.ids,e.t,e.start,e.end,e.horizontal,e.verticalFt]
   assert.deepEqual(scan[pop].map(ids),known[pop].map(ids))
   console.log('matched',key,stage,pop,known[pop].length)
  }
 }
 installReview(world,null)
}
