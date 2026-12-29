import test from 'node:test'
import assert from 'node:assert/strict'
import {gunzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {centerResults} from '../public/ztl/center-results.js'
import {traceEpisodes,studyRun,stagePath} from '../public/ztl/center-replay.js'
import {installReview} from '../public/ztl/fleet-review.js'

const event=(start,end,ids=[1,2])=>({ids,start,end,t:(start+end)/2,duration:end-start,rank:0,slant:1000,minH:1,minV:500})
test('episode attribution preserves separate recurrences, displaced, split and worsened episodes',()=>{
 const first=event(0,10),second=event(15,25),moved=event(25,30),split=event(5,8)
 const solver=[event(2,4,[2,1]),split,moved,{...event(40,50),rank:1}]
 const g=traceEpisodes([first,second,event(40,50)],solver,solver.slice(1))
 assert.equal(g.solver[0].event,second)
 assert.equal(g.luna[0].row.initial,first)
 assert.equal(g.luna[0].event,solver[0])
 assert.deepEqual(g.changes.map(x=>x.row.change),['New','New','Worsened'])
 assert.deepEqual(g.existing.map(x=>x.event),solver.slice(1))
 assert.equal(g.original.length,3)
})
test('playback applies solver routes, gives accepted Luna paths priority and restores the scheduled routes',()=>{
 const path=z=>[[0,33,-84,z,350,90],[50,33,-83,z,350,90]]
 const f={id:0,fleet:{path:path(33000),route:['base']},times:[]}
 const study={initial:new Map([[0,path(31000)]]),solver:new Map([[0,{path:path(35000),route:['solver']}]]),luna:new Map([[0,path(36000)]])}
 const world={flights:[f]}
 installReview(world,{study,changed:study.luna})
 assert.equal(stagePath(study,f,'combined'),f.sim)
 assert.equal(stagePath(study,f,'initial')[0][3],31000)
 assert.equal(stagePath(study,f,'deterministic')[0][3],35000)
 assert.deepEqual(f.route,['solver'])
 installReview(world,null)
 assert.equal(f.sim,f.fleet.path)
 assert.deepEqual(f.route,['base'])
})
test('both public benchmarks reconcile by stage and bind every Luna resolution to a changed participant',()=>{
 function read(name){
  const bytes=readFileSync(new URL('../public/ztl/center-'+name+'.json',import.meta.url))
  assert.equal(createHash('sha256').update(bytes).digest('hex'),centerResults.files['center-'+name])
  return JSON.parse(gunzipSync(bytes))
 }
 const base=read('initial')
 const world={fleet:{terminal:{hash:centerResults.schedule}},flights:Array.from({length:13292},()=>({fleet:{path:[]}}))}
 for(const [mode,counts] of Object.entries(centerResults.plans)){
  const plan=read(mode),run=studyRun(world,base,plan,mode)
  assert.throws(()=>studyRun(world,base,{...plan,schedule:'stale'},mode),/mismatch/)
  assert.throws(()=>studyRun(world,base,{...plan,luna:[]},mode),/revision/)
  for(const [key,g] of Object.entries(run.study.groups)){
   assert.equal(g.original.length,counts.initial[key])
   assert.equal(g.existing.length,counts.combined[key])
   assert.equal(g.luna.length,counts.deterministic[key]-counts.combined[key])
   assert.equal(g.solver.length-g.changes.filter(({row})=>row.change==='New').length,counts.initial[key]-counts.deterministic[key])
   assert.ok(g.changes.every(({row})=>row.stage==='deterministic'))
   for(const {event} of g.luna)assert.ok(event.ids.some(id=>run.study.luna.has(id)))
  }
  assert.ok(run.decisions.every(d=>!('request' in d)&&!('prompt' in d)))
 }
})
