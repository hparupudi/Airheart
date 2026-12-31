// All geometry, desk state, ownership, pilot response and scoring use the installed Airheart code.
import {root,setup,centerPolicy,centerResults,reservations,candidate,counts,measure,packed} from './world.mjs'
import {restoreIndependent} from './independent.mjs'
import {guardCandidates} from './neighbors.mjs'
import {gunzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const load=name=>import(new URL('public/ztl/'+name+'.js',root))
export const {ControlLoop,controlledWorld}=await load('sector-loop')
export const {tick,linear,probe,near,predict,commanded,envelope,authorize}=await load('sector-prediction')
export const {guardRevision}=await load('guard')
export const {sample}=await load('sample')
export const {artccWindows,inWindows}=await load('artcc')
export const {sectorAt}=await load('sector-map')
export const key=(a,b)=>a<b?a+'/'+b:b+'/'+a
export function rng(seed){
 let state=seed>>>0
 return ()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296)
}
export async function build(mode,graph,seed=0){
 const world=setup(mode),{flights,airports}=world
 const saved=JSON.parse(gunzipSync(readFileSync(new URL('data/center-20261113-v4/'+mode+'.json.gz',root))))
 assert.equal(saved.schedule,centerResults.schedule)
 const source=await restoreIndependent(world,graph)
 const policy=world.separationPolicy=centerPolicy(world,saved.evidence,mode)
 let perturbed=0
 if(seed){
  const rand=rng(seed)
  for(const f of flights){
   if(!f.demand)continue
   const choice=rand()
   const [a,b]=[f.sim[0][0],f.sim.at(-1)[0]]
   const t=a+(.2+.6*rand())*(b-a),event={ids:[f.id],t,start:t-90,end:t+90}
   const edit=choice<.33?{stepFt:[-2000,-1000,1000,2000][Math.floor(rand()*4)]}:
    choice<.6&&f.coverage.from&&f.coverage.from!=='ZTL'?{shiftSeconds:30*(1+Math.floor(rand()*6))}:null
   let proposal=edit&&candidate(event,{aircraft:0,...edit},flights)
   if(!proposal)proposal=candidate(event,{aircraft:0,slowPct:[1,2,3,6,9][Math.floor(rand()*5)]},flights)
   if(proposal){f.sim=proposal.path;perturbed++}
  }
 }
 const index=reservations(airports,policy)
 index.indexed=true
 const original=flights.map(f=>f.sim)
 const buckets=Array.from({length:86400/tick},()=>[])
 for(const f of flights){
  index.commit(f,f.sim)
  const start=Math.max(0,Math.ceil(f.sim[0][0]/tick)),end=Math.min(buckets.length-1,Math.floor((f.sim.at(-1)[0]+(f.demand?0:30))/tick))
  for(let i=start;i<=end;i++)buckets[i].push(f.id)
 }
 const narrow=seed?guardCandidates(flights):null
 let before
 if(!seed){
  before=await measure(world)
  assert.deepEqual(counts(before),centerResults.plans[mode].initial)
 }
 return {world,original,buckets,index,narrow,before,mode,seed,source,perturbed}
}
// Generated traffic follows the plant. An observed track supplies only past reports.
export function reports(env,now){
 const rows=[]
 for(const id of env.buckets[now/tick]){
  const f=env.world.flights[id],path=f.sim,model=f.simSource==='model'
  let p
  if(model)p=sample(path,now)
  else{
   let l=0,r=path.length
   while(l+1<r){const m=(l+r)>>1;if(path[m][0]<=now)l=m;else r=m}
   const last=path[l]
   if(now-last[0]>30||last[3]==null)continue
   p=linear(last,now)
  }
  if(p&&p[3]>0&&p[4]>0&&p[4]<=750&&p.every(Number.isFinite))rows.push({point:p,id,model,hex:f.hex})
 }
 return rows
}
