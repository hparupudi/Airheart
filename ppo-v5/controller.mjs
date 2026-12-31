import {ControlLoop,reports,probe,near,predict,envelope,authorize,tick,rng,key} from './environment.mjs'
import {propose} from './policy.mjs'
import {commit} from './guard.mjs'
import assert from 'node:assert/strict'

// Each desk must consent to its own instruction and its peer's instruction.
// Re-probe the coordinated paths at readback, after entrants and handoffs.
function grant(loop,request,now,traffic){
 const {net}=loop
 const tr=request.ids.map(id=>net.tracks.get(id))
 if(tr.some((a,i)=>!a||a.version!==request.versions[i]||a.owner.desk!==request.owners[i]||
   a.executing||a.blocked||a.pending))return
 const boxes=tr.map((a,i)=>request.orders[i]?envelope(a.f.id,predict(a,now,600,request.orders[i])):a.intent)
 const tentative=traffic.map(b=>b.id===request.ids[0]?boxes[0]:b.id===request.ids[1]?boxes[1]:b)
 const desks=new Set()
 for(const [i,o] of request.orders.entries()){
  if(!o)continue
  if(!tr[i].editable||!tr[i].owner.consent(o.id,'readback'))return
  const approval=authorize(net,tr[i],tr[1-i],o,now,600,tentative,loop.map)
  if(!approval)return
  for(const d of approval.coordinated)desks.add(d)
 }
 return {tr,boxes,desks:[...desks]}
}

export async function run(env,{start=0,end=86400,layers,seed=0,log=false}){
 assert(start%tick===0&&end%tick===0&&start>=0&&end<=86400)
 const {world,index}=env,random=seed?rng(seed):null
 const loop=new ControlLoop(world,{monitor:true,seconds:600})
 const {net}=loop,rows=[],edited=new Map(),active=new Map(),commands=[],reasons={}
 let pending=[],ticks=0,deskTicks=0,dual=0,cross=0,detected=0,issued=0
 const rejected=(req,why,r)=>{
  req.reason=why;req.reward=r
  reasons[why]=(reasons[why]||0)+1
 }
 const horizon=600
 const startClock=Date.now()
 for(let now=start;now<end;now+=tick){
  loop.step(now,reports(env,now))
  ticks++
  const traffic=[],desks=new Set()
  for(const tr of net.tracks.values()){
   const id=tr.f.id,o=active.get(id)
   tr.editable=world.flights[id].demand
   tr.executing=!!o&&now<o.end+60
   desks.add(tr.owner.desk)
   traffic.push(tr.intent)
  }
  deskTicks+=desks.size
  for(const req of pending){
   const ok=grant(loop,req,now,traffic)
   if(!ok){rejected(req,'readback',-.02);continue}
   const result=commit(env,req,edited)
   if(!result.removed){rejected(req,result.reason,result.reason==='noTarget'?-.01:-.04);continue}
   const orders=req.orders.filter(Boolean)
   for(const [i,o] of req.orders.entries())if(o){
    active.set(o.id,o)
    ok.tr[i].executing=true
    Object.assign(ok.tr[i].intent,ok.boxes[i])
   }
   if(orders.length===2)dual++
   if(req.owners[0]!==req.owners[1])cross++
   commands.push({at:req.now,ids:req.ids,owners:req.owners,confirmed:ok.desks,orders,removed:result.removed})
   rejected(req,'accepted',2*Math.min(3,result.removed)-.025*orders.length)
  }
  pending=[]
  if(now+tick>=end)continue
  // All desks take an idle action unless a local or cross-boundary forecast
  // qualifies for intervention. Both tracks must be observable on this tick.
  const threats=[]
  traffic.sort((a,b)=>a.south-b.south||a.id-b.id)
  for(let i=0;i<traffic.length;i++){
   const a=traffic[i],x=net.tracks.get(a.id)
   if(x.executing||x.steady<2||x.base[3]<8500)continue
   for(let j=i+1;j<traffic.length&&traffic[j].south<=a.north+.16;j++){
    const b=traffic[j]
    if(!near(a,b))continue
    const y=net.tracks.get(b.id)
    if(y.executing||y.steady<2||y.base[3]<8500||(!x.editable&&!y.editable)||x.f.hex===y.f.hex)continue
    const hit=probe(a.path,b.path,5,env.mode==='context'?2000:1000)
    if(!hit||hit.entry-now<75||hit.entry-now>255)continue
    detected++
    threats.push({x,y,hit})
   }
  }
  const busy=new Set()
  for(let {x,y,hit} of threats.sort((a,b)=>a.hit.entry-b.hit.entry)){
   if(busy.has(x.f.id)||busy.has(y.f.id))continue
   if(!x.editable||y.editable&&y.f.id<x.f.id)[x,y]=[y,x]
   const req=propose(env,net,x,y,now,hit,layers,random)
   if(!req)continue
   req.global=[traffic.length/500,desks.size/100,threats.length/20,active.size/500]
   rows.push(req)
   if(!req.orders.some(Boolean)){rejected(req,'hold',-.01);continue}
   if(!grant(loop,req,now,traffic)){rejected(req,'veto',-.018);continue}
   issued++
   pending.push(req)
   busy.add(x.f.id);busy.add(y.f.id)
  }
 }
 const done=loop.finish()
 assert(done.desks.every(d=>d.peak<=d.limit))
 assert(rows.every(r=>Number.isFinite(r.reward)))
 const stats={ticks,deskTicks,desks:done.desks.length,transfers:done.transfers,detected,decisions:rows.length,
  issued,accepted:commands.length,dual,cross,changed:edited.size,reasons,seconds:(Date.now()-startClock)/1000}
 if(env.seed)for(const [id,path] of edited){
  world.flights[id].sim=path
  index.commit(world.flights[id],path)
 }
 if(env.seed)return {stats,rows:rows.map(({now,owners,decisions,reward,global})=>({now,owners,decisions,reward,global}))}
 return {stats,commands,desks:done.desks}
}
