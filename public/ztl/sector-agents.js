// Offline event replay. Each position owns its traffic and can refuse a
// request. Predicted crossings come from the plan, never the causal ledger.
import {towerCatalog,towerContext,towerPermit,unsupported} from './sector-tower.js'
import {sample} from './sample.js'
import {sectorAt,hubs} from './sector-map.js'
import {scenario,terminalDecision,visualAccepted} from './sector-rules.js'
import {overlay,roleCounts} from './modes.js'

// Scenario assumptions, expressed as concurrent aircraft per controller.
// A reserved handoff slot counts until the transfer succeeds or is cancelled.
export const limits=Object.freeze({Ground:12,Tower:8,Final:6,Approach:12,Departure:12,TRACON:12,Center:15})
export class Position {
 constructor(id,policy={},number=1,lanes=new Map()){
  this.id=id
  this.role=id.split(' ').at(-1)
  this.desk=number===1?id:id+' #'+number
  this.limit=policy.capacity?.[id]??limits[this.role]??limits.Center
  if(!Number.isSafeInteger(this.limit)||this.limit<0)throw Error('Invalid controller capacity for '+id)
  this.reserved=new Set()
  this.peers=new Set()
  this.traffic=new Map()
  this.policy=policy
  this.max=0
  this.actions={}
  this.lanes=lanes
  this.watch=new Map()
 }
 get free(){return this.traffic.size+this.reserved.size<this.limit}
 get available(){return this.policy.offline?.includes(this.id)!==true}
 log(kind){this.actions[kind]=(this.actions[kind]||0)+1}
 acquire(track){
  if(!this.free||this.traffic.has(track.f.id))throw Error('Invalid acquisition at '+this.desk)
  this.traffic.set(track.f.id,track)
  this.max=Math.max(this.max,this.traffic.size)
  this.log('acquired')
 }
 // Accept intent, reserve a surface movement, or ask the donor to wait.
 receive(track,time){
  if(!this.available||(!this.free&&!this.reserved.has(track.f.id)))return 'defer'
  if(this.role==='Tower'||this.role==='Ground'){
   const p=sample(track.f.sim,time)
   if(p?.[3]==null){
    const op=track.f.sectorModel&&track.f.terminal?.events.find(x=>x.id===this.id.split(' ')[0]&&
      time>=Math.min(x.edge,x.at)-90&&time<=Math.max(x.edge,x.at)+90)
    const lane=op&&(this.role==='Ground'?op.stand:op.index)
    const reservation=this.lanes.get(lane)
    if(lane!=null&&reservation?.id!==track.f.id&&reservation?.until>time)return 'defer'
   }
  }
  return 'accept'
 }
 consent(id,kind){
  const track=this.traffic.get(id)
  return !!track&&this.available&&!track.pending&&!track.blocked&&
   !this.policy.deny?.includes(kind)&&this.id!=='External'&&this.role!=='Advisory'&&this.role!=='Ground'
 }
 approve(kind,ids,t){
  if(!this.available||this.policy.deny?.includes(kind))return false
  if(this.policy.review?.(this,kind,ids,t)===false)return false
  return true
 }
 reviewPair(track,peer,event){
  if(this.traffic.get(track.f.id)!==track)throw Error('Position does not control this track')
  if(peer.desk!==this.desk){
   this.peers.add(peer.desk)
   this.log('point-out')
  }
  this.watch.set(track.f.id,{peer:peer.id,through:event.end,adjacent:peer.desk})
  return this.consent(track.f.id,'separation')&&this.approve('separation',event.ids,event.t)
 }
 choose(track,e){
  if(this.watch.get(track.f.id)?.through!==e.end||!this.consent(track.f.id,'maneuver')||!track.f.sectorModel||this.role==='Tower'||this.role==='Final')return
  if(this.role==='Departure')return 'expedite climb'
  if(this.role==='Approach')return 'adjust descent'
  return 'level offset'
 }
}
export class Network {
 constructor(policy={},Desk=Position){
  this.Desk=Desk
  this.policy=policy
  this.posts=new Map()
  this.teams=new Map()
  this.tracks=new Map()
  this.messages=[]
  for(const id of Object.keys(hubs))for(const role of ['Ground','Tower','Departure','Final','Approach'])this.at(id+' '+role)
 }
 staff(id){
  const team=this.teams.get(id)||[]
  // Desks share the runway/stand schedule, never each other's traffic maps.
  const desk=new this.Desk(id,this.policy,team.length+1,team[0]?.lanes)
  team.push(desk)
  this.teams.set(id,team)
  this.posts.set(desk.desk,desk)
  return desk
 }
 at(id){return this.posts.get(id)||this.staff(id)}
 receiver(id){
  const primary=this.at(id)
  if(!primary.limit)return primary
  return this.teams.get(id).find(a=>a.free)||this.staff(id)
 }
 register(f,site,time){
  if(this.tracks.has(f.id))throw Error('Duplicate sector ownership')
  const owner=this.receiver(site)
  const track={f,owner,radio:owner.desk,version:1,since:time}
  owner.acquire(track)
  this.tracks.set(f.id,track)
  return track
 }
 offer(track,site,t,crossing){
  const from=track.owner
  if(this.tracks.get(track.f.id)!==track)throw Error('Inactive track')
  if(track.pending||t<track.since||crossing<t)throw Error('Overlapping or stale negotiation')
  if(from.id===site)return
  const ready=from.available&&crossing-t>=2
  const to=ready&&this.at(site).available?this.receiver(site):this.at(site)
  const request={id:track.f.id,version:track.version,from:from.id,to:site,fromDesk:from.desk,toDesk:to.desk,t,crossing}
  from.peers.add(to.desk)
  to.peers.add(from.desk)
  request.reply=ready?to.receive(track,crossing):'defer'
  if(request.reply==='accept')to.reserved.add(request.id)
  track.pending=request
  from.log('offer')
  to.log(request.reply)
  this.messages.push(request)
  return request
 }
 checkIn(track,request,t){
  if(!request||track.pending!==request||request.reply!=='accept'||t<=request.t||t>=request.crossing||
    request.version!==track.version||this.policy.lostContact?.includes(request.id))return false
  const receiver=this.posts.get(request.toDesk)
  if(!receiver.available||!track.owner.available)return false
  request.checkedIn=t
  track.radio=receiver.desk
  receiver.log('check-in')
  return true
 }
 commit(track,request,t){
  if(!request||request!==track.pending||t!==request.crossing||track.owner.desk!==request.fromDesk||
     track.version!==request.version||this.tracks.get(request.id)!==track)return false
  const to=this.posts.get(request.toDesk)
  track.pending=null
  const reserved=to.reserved.delete(request.id)
  if(!reserved||request.reply!=='accept'||track.radio!==to.desk||request.checkedIn==null||!track.owner.available||to.receive(track,t)!=='accept'){
   track.radio=track.owner.desk
   track.blocked=true
   request.outcome='retained'
   track.owner.log('retain')
   return false
  }
  request.outcome='transferred'
  track.owner.watch.delete(request.id)
  track.owner.traffic.delete(request.id)
  track.owner=to
  track.version++
  track.since=t
  track.blocked=false
  to.acquire(track)
  return true
 }
 cancel(track){
  if(track.pending){
   this.posts.get(track.pending.toDesk).reserved.delete(track.f.id)
   track.pending.outcome='cancelled'
   track.pending=null
   track.radio=track.owner.desk
  }
 }
 release(id){
  const track=this.tracks.get(id)
  this.cancel(track)
  track.owner.watch.delete(id)
  track.owner.traffic.delete(id)
  this.tracks.delete(id)
 }
}
function scheduleTrack(f,world,queue){
 const path=f.sim,last=path.at(-1)[0]
 const start=path[0][0]
 let at=start,site=sectorAt(f,path[0],world),prior=start
 queue.push({t:start,kind:0,f,site})
 // Bound the polling interval even on widely spaced model vertices.
 for(let i=1;i<path.length;i++){
  const p=path[i],a=path[i-1],steps=p.breakBefore?1:Math.max(1,Math.ceil((p[0]-a[0])/15))
  for(let j=1;j<=steps;j++){
   const point=j===steps?p:sample(path,a[0]+j*(p[0]-a[0])/steps)
   const next=sectorAt(f,point,world)
   if(next!==site||j===steps&&p.breakBefore){
    let lo=prior,hi=point[0]
    if(!p.breakBefore)while(hi-lo>.2){
     const mid=(lo+hi)/2
     if(sectorAt(f,sample(path,mid),world)===next)hi=mid
     else lo=mid
    }
    const t=Math.max(at,hi-20)
    if(p.breakBefore){
     queue.push({kind:1,t:hi,f,site:next,reset:true})
    }else{
     const message={kind:2,t,f,site:next,crossing:hi}
     queue.push(message,{kind:2.5,t:t+(hi-t)*.7,f,message},{kind:1,t:hi,f,site:next,message})
    }
    site=next;at=hi
   }
   prior=point[0]
  }
 }
 queue.push({t:last,kind:5,f})
}
function surfaceOrder(track,post,t,op,net){
 const ground=post.role==='Ground',lane=ground?op.stand:op.index
 if(!['Tower','Ground'].includes(post.role)||lane==null||post.id.split(' ')[0]!==op.id)return 'outside'
 const other=net.at(op.id+(ground?' Tower':' Ground'))
 post.peers.add(other.desk)
 other.peers.add(post.desk)
 const accept=other.approve(ground?'taxi':'runway',[track.f.id],t)
 other.log(accept?'movement coordinated':'movement veto')
 if(!accept)return 'hold for review'
 const prior=post.lanes.get(lane)
 if(!post.available||track.blocked||prior?.until>t&&prior.id!==track.f.id)return 'hold for review'
 post.lanes.set(lane,{id:track.f.id,until:t+(ground?15:op.roll||45)})
 return ground?'taxi release':'runway reserved'
}
function coordinate(net,row,world,profile,fields){
 const e=row.event,tracks=e.ids.map(id=>net.tracks.get(id))
 if(!tracks.every(Boolean))throw Error('Encounter outside track')
 const pair=tracks.map(x=>x.f),agents=tracks.map(x=>x.owner),posts=agents.map(x=>x.id)
 row.tower=towerContext(row,pair,posts,fields)
 if(row.tower?.action){
  const site=row.tower.site+' Tower'
  const owners=[...new Set(agents)]
  const ready=!unsupported(e)&&agents.every((a,i)=>a.id===site&&a.consent(e.ids[i],'pattern'))&&
   owners.every(a=>a.approve(row.tower.action,e.ids,e.t))
  row.tower.response=ready?'advisory issued':'review required'
  if(ready)for(const a of owners)a.log(row.tower.action)
 }
 if(row.classification!=='MODELED_SHORTFALL')return
 const record={ids:e.ids,t:e.t,posts,controllers:agents.map(a=>a.desk),versions:tracks.map(x=>x.version),mode:'retained'}
 // Each owner evaluates its own track and receives only a point-out for the peer.
 const peers=agents.map((a,i)=>({desk:a.desk,id:e.ids[i]}))
 const approvals=agents.map((a,i)=>a.reviewPair(tracks[i],peers[1-i],e))
 for(const agent of new Set(agents))agent.log('conflicts')
 if(unsupported(e))return record
 const permit=terminalDecision(row,pair,posts,world,profile)||towerPermit(row,pair,posts,fields,profile)
 const consent=what=>agents.every((a,i)=>a.consent(e.ids[i],what))
 if(permit){
  const monitors=permit.tower?[net.at(permit.hub+' Tower')]:[net.at(permit.hub+' Approach'),net.at(permit.hub+' Tower')]
  if(permit.mode.startsWith('parallel'))monitors.push(net.at(permit.hub+' Final'))
  const ok=approvals.every(Boolean)&&[...new Set([...agents,...monitors])].every(a=>a.approve(permit.mode,e.ids,e.t))
  record.coordination={requested:permit.mode,positions:monitors.map(a=>a.id),accepted:ok}
  for(const a of monitors)a.log(ok?'coordinated':'veto')
  if(!ok)return record
  if(permit.tower){
   const radio=tracks.every(tr=>tr.since<=e.start&&tr.radio===tr.owner.desk&&
    !net.policy.lostContact?.includes(tr.f.id)&&!net.policy.noReadback?.includes(tr.f.id))
   const ack=radio&&consent('readback')
   record.exchange={trafficIssued:true,acknowledged:ack,simulated:true}
   if(!ack){record.coordination.accepted=false;return record}
  }
  if(permit.requiresReadback){
   const ack=consent('readback')&&!net.policy.noReadback?.includes(e.ids[permit.observer])
   const exchange={trafficIssued:true,inSight:ack,acknowledged:ack,otherAdvised:true,maintainVisual:ack,
    before:true,after:true,weather:true,inCommunication:true,otherReachable:true,performanceChecked:true,
    superLead:false,merge:false,z:Math.max(...pair.map(f=>sample(f.sim,e.t)[3])),nm:e.horizontal,ft:e.verticalFt}
   record.exchange={...exchange,observer:e.ids[permit.observer],simulated:true}
   if(!ack)record.coordination.accepted=false
   if(!visualAccepted(exchange))return record
  }
  Object.assign(record,permit)
  for(const a of new Set(agents))a.log(permit.mode)
 }else if(approvals.every(Boolean)&&consent('maneuver')&&agents.every(a=>a.approve('maneuver',e.ids,e.t))){
  record.options=tracks.flatMap((tr,i)=>{
   const intent=agents[i].choose(tr,e)
   return intent?[{id:tr.f.id,position:agents[i].id,controller:agents[i].desk,since:tr.since,intent}]:[]
  })
 }
 return record
}
export function* sectorSteps(report,world,key,policy={},profile=scenario){
 const inputs=overlay(report,world,key,'inferred')
 const fields=towerCatalog(world.airports)
 const net=new Network(policy),queue=[],moves=[],assignments=[]
 function assign(f,site,t){
  const track=net.register(f,site,t)
  assignments.push({id:f.id,site,controller:track.owner.desk,t,end:f.sim.at(-1)[0]})
 }
 for(const [index,original] of world.flights.entries()){
  if(index%100===0)yield .7*index/world.flights.length
  const f={...original,sim:original[key],sectorModel:key==='sim'&&original.simSource==='model'}
  scheduleTrack(f,world,queue)
  if(f.sectorModel)for(const op of f.terminal?.events||[]){
   if(!fields.has(op.id))continue
   for(const t of [op.edge,op.at])if(t>=f.sim[0][0]&&t<=f.sim.at(-1)[0])queue.push({kind:3,t,f,op})
  }
 }
 for(const [i,r] of inputs.rows.entries())queue.push({kind:4,t:r.event.t,i})
 queue.sort((a,b)=>a.t-b.t||a.kind-b.kind)
 const decisions=[],counts={...inputs.counts},effects={}
 for(const [index,msg] of queue.entries()){
  if(index%1500===0)yield .7+.3*index/queue.length
  const {t,f,kind,site}=msg
  if(kind===0){
   assign(f,site,t)
  }
  else if(kind===1){
   if(msg.reset){
    net.release(f.id)
    assign(f,site,t)
    continue
   }
   const track=net.tracks.get(f.id)
   if(msg.message.request)net.commit(track,msg.message.request,t)
   else if(track.owner.id===site)track.blocked=false
  }else if(kind===2)msg.request=net.offer(net.tracks.get(f.id),site,t,msg.crossing)
  else if(kind===2.5)net.checkIn(net.tracks.get(f.id),msg.message.request,t)
  else if(kind===3){
   const track=net.tracks.get(f.id),post=track.owner
   const action=surfaceOrder(track,post,t,msg.op,net)
   post.log(action)
   moves.push({id:f.id,t,post:post.id,controller:post.desk,action})
  }else if(kind===4){
   const row=inputs.rows[msg.i],decision=coordinate(net,row,world,profile,fields)
   if(!decision)continue
   decisions.push(decision)
   row.sector=decision
   effects[decision.mode]=(effects[decision.mode]||0)+1
   if(decision.mode!=='retained'){
    counts.MODELED_SHORTFALL--
    counts.MODELED_COMPLIANT=(counts.MODELED_COMPLIANT||0)+1
    row.classification='MODELED_COMPLIANT'
    row.h=decision.h
    row.explanation='Scenario only · '+decision.mode
   }
  }else net.release(f.id)
 }
 if(net.tracks.size||[...net.posts.values()].some(a=>a.traffic.size||a.reserved.size||a.watch.size))throw Error('Leaked flight ownership')
 // Preserve the pre-screen result even when an episode lacks reliable telemetry.
 const rawCounts={...counts}
 for(const row of inputs.rows){
  row.rawClassification=row.classification
  if(!unsupported(row.event))continue
  counts[row.classification]--
  row.classification='INSUFFICIENT_TELEMETRY'
  counts[row.classification]=(counts[row.classification]||0)+1
  row.explanation='Review required · '+(row.event.issues?.join(', ')||'incomplete track support')
 }
 const coverage=[...fields.values()].map(({id,axes,warnings})=>({id,ends:axes.length,validated:axes.filter(a=>a.validated).length,warnings}))
 return {...inputs,mode:'sectors',baseline:inputs.counts,counts,rawCounts,coverage,roles:roleCounts(counts),decisions,effects,moves,assignments,
  handoffs:net.messages,agents:[...net.posts.values()].map(a=>({id:a.desk,site:a.id,limit:a.limit,peak:a.max,peers:[...a.peers].sort(),actions:a.actions}))}
}

export function sectorReplay(...args){
 const run=sectorSteps(...args)
 let step
 do{step=run.next()}while(!step.done)
 return step.value
}
