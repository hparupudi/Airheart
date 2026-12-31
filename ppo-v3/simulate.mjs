// One deterministic shard. All packets in a rollout share a traffic snapshot.
import {reservations,centerPolicy,packet,groundedPacket,verify,identity,matchEpisodes,wire,root,modes,digest} from './world.mjs'
import {encode,createPolicy} from './policy.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
const lib=name=>import(new URL('public/ztl/'+name+'.js',root))
const {useAtlantaAirspace}=await lib('geography'),{artccManaged}=await lib('artcc')
const {guardPair}=await lib('guard'),{sample}=await lib('sample')
const {inside}=await import(new URL('public/engine.js',root))
const [cache,split,n,count,out,weights]=process.argv.slice(2)
const actor=weights?createPolicy(JSON.parse(readFileSync(weights))):null
const live={cleared:0,accepted:0,rejected:0,abstained:0,superseded:0}
const {pools,airports,ring}=JSON.parse(gunzipSync(readFileSync(cache)))
useAtlantaAirspace(airports)
let seed=1742693+Number(n)*74891
const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
const pick=a=>a[Math.floor(rand()*a.length)],noise=x=>(2*rand()-1)*x
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
const raw=[],hashes=[],pool=pools[split],start=Date.now()
const S=182,A=33,D=17,K=7,W=S+A*(D+K),bytes=Buffer.alloc(4*W*4*count)
const floats=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)
const ints=new Int32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)
const stats={attempts:0,high:0,artcc:0,accepted:0,verified:0,interactions:0,blocks:0,multiple:0,solvable:0}
function traffic(){
 const [a,b]=pick(pool),[t,y,x,z]=a.s,T=clamp(Math.round(t+noise(1200)),700,85690)
 const src=[a,b,...Array.from({length:3},()=>pick(pick(pool)))]
 const slots=[0,1,2,3,4],flights=[],tracks=[]
 for(const [i,s] of src.entries()){
  const id=slots.splice(Math.floor(rand()*slots.length),1)[0]
  const parent=pick(tracks),dt=70*i-175+noise(20)
  const [lat,lon,alt]=i?parent.at(dt):[y+noise(.1),x+noise(.1),clamp(z+noise(600),8900,40300)]
  const h=(s.s[5]+noise(15)+360)%360,v=clamp(s.s[4]+noise(25),120,605),theta=h*Math.PI/180
  const r=i?rand()*4.8:0,bearing=noise(Math.PI)
  const elev=clamp(alt+noise(i?930:0),8200,41700),vz=rand()<.6?0:clamp(s.v+noise(2),-7,7)
  const at=u=>[lat+(r*Math.sin(bearing)+(u-dt)*v*Math.cos(theta)/3600)/60,
   lon+(r*Math.cos(bearing)+(u-dt)*v*Math.sin(theta)/3600)/(60*Math.cos(lat*Math.PI/180)),elev+(u-dt)*vz]
  const fixed=!parent?.fixed&&rand()<(s.fixed ? .72 : .28)
  tracks.push({at,fixed})
  const path=Array.from({length:17},(_,k)=>{const u=(k-8)*40;return [T+u,...at(u),v,h]})
  flights[id]={id,hex:'local'+id,times:[T-320,T+320],origin:[s.origin],dest:[s.dest],type:s.type,
   sim:path,fleet:{path:fixed?null:path,delay:pick([0,0,60,120])},demand:!fixed,route:[],coverage:{from:s.dep?s.origin:'ZTL'}}
 }
 return flights
}
async function episode(j){
 const flights=traffic(),mode=modes[j%2],policy=centerPolicy({flights,airports,ring},undefined,mode)
 const index=reservations(airports,policy),base={}
 index.indexed=true
 for(const f of flights)index.commit(f,f.sim)
 for(const floor of [0,10000])base[floor]=flights.flatMap(f=>index.scan(f,f.sim,floor||-Infinity).filter(e=>e.ids[0]===f.id))
 const prior=flights.map(f=>base[0].filter(e=>e.ids.includes(f.id)))
 const queue=[],seen=new Set()
 for(const e of base[0].sort((a,b)=>b.rank-a.rank||a.slant-b.slant)){
  if(!e.ids.some(id=>flights[id].demand)||seen.has(e.ids.join()))continue
  const states=e.ids.map(id=>sample(flights[id].sim,e.t))
  if(!states.every(p=>p&&inside(p[2],p[1],ring)))continue
  const high=states.every(p=>p[3]>=10000),center=states.every((p,k)=>artccManaged(flights[e.ids[k]],p,airports))
  if(!high&&!center)continue
  queue.push({e,high,center})
  seen.add(e.ids.join())
  if(queue.length===4)break
 }
 if(queue.length!==4)return false
 for(const q of queue){
  const item=packet(q.e,flights,airports,index,prior)
  if(!item.menu.length)return false
  q.item=wire(q.center?groundedPacket(item,q.e,flights,airports):item,{})
 }
 // Optional test-only replay. Rebuild the same windows and use the current
 // reservations at every decision, bypassing all precomputed transitions.
 if(actor){
  assert.equal(split,'test')
  const edited=new Set()
  let events=base
  for(const {e,item} of queue){
   hashes.push(digest(JSON.stringify(item)))
   if(e.ids.some(id=>edited.has(id))||!events[0].includes(e)){live.superseded++;continue}
   const reply=actor.propose(identity(e),item)
   const result=await verify(e,reply,flights,airports,events,index)
   if(result.status==='accepted'){
    const {f,path}=result
    edited.add(f.id)
    f.sim=path
    index.commit(f,path)
    events=result.updated
    live.accepted++
   }else if(reply.choice===-1)live.abstained++
   else live.rejected++
  }
  const match=matchEpisodes(base[0]),kept=new Set(events[0].map(match))
  live.cleared+=queue.filter(q=>!kept.has(q.e)).length
  return true
 }
 const cases=[],plans=[]
 for(const [k,{e,high,center,item}] of queue.entries()){
  const {state,actions,choices}=encode(item),offset=(j*4+k)*W
  assert(state.length===S&&actions[0].length===D)
  floats.set(state,offset)
  const row=offset+S+A*D
  let solvable=false
  for(let a=0;a<A;a++){
   const idx=row+a*K,choice=choices[a]
   ints[idx]=choice??-2
   if(choice==null)continue
   floats.set(actions[a],offset+S+a*D)
   if(a===0)continue
   stats.verified++
   const result=await verify(e,{caseId:identity(e),choice},flights,airports,base,index)
   if(result.status!=='accepted'){ints[idx+1]=-1;continue}
   solvable=true
   stats.accepted++
   const {f,path,updated}=result,match=matchEpisodes(base[0])
   const kept=new Set(updated[0].map(match))
   for(const [l,q] of queue.entries()){
    if(!kept.has(q.e))ints[idx+1]|=1<<l
    if(q.e.ids.includes(f.id))ints[idx+2]|=1<<l
   }
   assert(ints[idx+1]&(1<<k))
   if(ints[idx+1]!==1<<k)stats.multiple++
   for(const prev of plans){
    if(prev.k===k||(ints[prev.idx+2]&(1<<k)))continue
    stats.interactions++
    if(guardPair(f,path,prev.f,prev.path,0,86400,[],null,policy)){
     ints[prev.idx+3+k]|=1<<(a-1)
     stats.blocks++
    }
   }
   plans.push({k,idx,f,path})
  }
  stats.solvable+=Number(solvable)
  stats.high+=Number(high);stats.artcc+=Number(center)
  const hash=digest(JSON.stringify(item))
  hashes.push(hash)
  cases.push({hash,ids:e.ids,high,center,item})
 }
 raw.push(JSON.stringify({mode,cases})+'\n')
 return true
}
for(let j=0;j<Number(count);){
 if(++stats.attempts>100*count)throw Error('Insufficient traffic')
 if(await episode(j))j++
}
if(actor){
 writeFileSync(out+'.json',JSON.stringify({live,hashes}))
 process.exit(0)
}
writeFileSync(out+'.bin.gz',gzipSync(bytes,{level:3}))
writeFileSync(out+'.jsonl.gz',gzipSync(raw.join(''),{level:3}))
writeFileSync(out+'.sha',hashes.join('\n')+'\n')
writeFileSync(out+'.json',JSON.stringify(stats))
console.log(split,n,count,stats,(Date.now()-start)/1000)
