// Rolling simulation, independent of the retrospective sector decision queue.
// The sensor adapter alone sees paths. Controllers receive current reports.
import {Network} from './sector-agents.js'
import {sectorAt} from './sector-map.js'
import {sample} from './sample.js'
import {RadarDesk,tick,horizon,linear,commanded,near,authorize,probe} from './sector-prediction.js'

const key=(a,b)=>a<b?a+'/'+b:b+'/'+a
const valid=p=>p?.length===6&&p.every(Number.isFinite)&&p[4]>0&&p[4]<=750&&p[3]>0
const siteAt=(p,w)=>sectorAt({sim:[p]},p,w)

export class ControlLoop {
 constructor({airports,ring},{seconds=horizon,policy={},monitor=false}={}){
  if(!Number.isInteger(seconds)||seconds<120||seconds>900||seconds%tick)throw Error('Invalid prediction horizon')
  this.map={airports,ring}
  this.seconds=seconds
  this.monitor=monitor
  this.net=new Network(policy,RadarDesk)
  this.pending=new Map()
  this.alerts=[]
  this.orders=[]
  this.watch=new Map()
  this.recovery=new Map()
  this.time=null
  this.stats={checks:0,accepted:0,declined:0,cancelled:0,completed:0,followups:0,escalations:0,recoveries:0}
 }
 step(now,reports){
  if(!Number.isFinite(now)||this.time!=null&&now!==this.time+tick)throw Error('Nonsequential controller clock')
  const seen=new Set()
  for(const {id,point} of reports){
   if(!Number.isInteger(id)||seen.has(id)||!valid(point)||point[0]!==now)throw Error('Invalid controller observation')
   seen.add(id)
  }
  this.time=now
  const net=this.net,tracks=net.tracks,seconds=this.seconds
  for(const [id,tr] of tracks)if(!seen.has(id)){
   if(tr.order){tr.order.status='track ended';tr.order.lostAt=now}
   net.release(id)
  }
  const traffic=[]
  for(const {id,point,model=false,hex} of reports){
   const p=point.slice(),site=siteAt(p,this.map)
   let tr=tracks.get(id)
   if(!tr)tr=net.register({id,sim:[p],sectorModel:model,hex},site,now)
   else{
    tr.f.sim=[p]
    if(tr.pending){
     if(tr.pending.to===site){
      net.checkIn(tr,tr.pending,now-tick/2)
      net.commit(tr,tr.pending,now)
     }else net.cancel(tr)
    }
    tr.blocked=tr.owner.id!==site
   }
   if(tr.order&&now>=tr.order.end){
    tr.order.status='completed'
    tr.cooldown=now+60
    tr.order=null
    this.stats.completed++
   }
   tr.owner.observe(tr,p,now,seconds)
   traffic.push(tr.intent)
  }
  // A recovery is a new coordinated instruction. Its prefix must match the
  // flown maneuver exactly, including through the pilot's response delay.
  for(const [id,request] of this.recovery){
   this.recovery.delete(id)
   const tr=tracks.get(id),peer=tracks.get(request.peer)
   if(!tr?.order||tr.order!==request.original||!peer||tr.version!==request.version||
      net.policy.noReadback?.includes(id)||!tr.owner.consent(id,'readback'))continue
   const grant=authorize(net,tr,peer,request.change,now,seconds,traffic,this.map)
   if(!grant)continue
   tr.order.plannedEnd=tr.order.end
   tr.order.end=request.change.end
   tr.order.recovery={issued:now-tick,acknowledged:now,by:tr.owner.desk,peer:request.peer,coordinated:grant.coordinated}
   Object.assign(tr.intent,grant.box)
   this.stats.recoveries++
  }
  // Final re-probe at readback, including new entrants and earlier grants.
  for(const [id,o] of this.pending){
   this.pending.delete(id)
   const tr=tracks.get(id),peer=tracks.get(o.peer)
   const declined=net.policy.noReadback?.includes(id)||net.policy.lostContact?.includes(id)||
    net.policy.unable?.includes(id)||tr&&!tr.owner.consent(id,'readback')
   const approval=!declined&&tr&&peer&&tr.version===o.version&&peer.version===o.peerVersion&&
    probe(tr.intent.path,peer.intent.path)&&authorize(net,tr,peer,o,now,seconds,traffic,this.map)
   o.replyAt=now
   if(!approval){
    o.status=declined?'declined':'cancelled'
    this.stats[o.status]++
    if(tr)tr.cooldown=now+60
    continue
   }
   o.status='executing'
   o.confirmed=approval.coordinated
   tr.order=o
   Object.assign(tr.intent,approval.box)
   tr.owner.log('readback')
   this.stats.accepted++
  }

  // Spatial router distributes candidate pairs to their owners. The desks
  // independently probe the two local views before any command is proposed.
  traffic.sort((a,b)=>a.south-b.south||a.id-b.id)
  const active=new Map(),risks=[]
  for(let i=0;i<traffic.length;i++){
   const a=traffic[i],x=tracks.get(a.id)
   if(x.order)this.stats.followups++
   for(let j=i+1;j<traffic.length&&traffic[j].south<=a.north+.16;j++){
    const b=traffic[j]
    if(!near(a,b))continue
    const y=tracks.get(b.id)
    if(x.f.hex&&x.f.hex===y.f.hex)continue
    this.stats.checks++
    const hit=x.owner.scan(x,b)
    if(!hit||x.owner!==y.owner&&!y.owner.scan(y,a))continue
    const k=key(a.id,b.id)
    const alert=this.watch.get(k)||{ids:[a.id,b.id].sort((a,b)=>a-b),at:now,entry:hit.entry,
     desks:[x.owner.desk,y.owner.desk],last:now,checks:0}
    if(!alert.checks){
     this.alerts.push(alert)
     for(const desk of new Set([x.owner,y.owner]))desk.log('predicted')
    }
    alert.last=now;alert.checks++
    active.set(k,alert)
    if(x.owner!==y.owner){
     x.owner.peers.add(y.owner.desk)
     y.owner.peers.add(x.owner.desk)
    }
    for(const tr of [x,y])if(tr.order){
     const o=tr.order,peer=tr===x?y:x
     if(o.kind==='altitude'&&!o.recovery&&now+tick>=o.start+o.ramp&&now+tick+o.ramp<o.end){
      const change={...o,by:tr.owner.desk,end:now+tick+o.ramp}
      if(authorize(net,tr,peer,change,now,seconds,traffic,this.map))
       this.recovery.set(o.id,{change,original:o,peer:peer.f.id,version:tr.version})
     }
     if(tr.order.reviewAt==null){
      tr.order.reviewAt=now
      tr.order.reviewPair=alert.ids
      tr.owner.log('reassess')
      this.stats.escalations++
     }
    }
    if(!this.monitor&&alert.checks>=2&&hit.entry-now>=105&&hit.entry-now<=240&&
      !x.order&&!y.order&&x.steady>=3&&y.steady>=3&&Math.abs(x.vz)<=8&&Math.abs(y.vz)<=8)
     risks.push({x,y,hit,alert})
   }
  }
  this.watch=active
  const busy=new Set()
  for(const {x,y,hit,alert} of risks.sort((a,b)=>a.hit.entry-b.hit.entry)){
   if(busy.has(x.f.id)||busy.has(y.f.id))continue
   let sent=false
   for(const [a,b] of [[x,y],[y,x]]){
    for(const order of a.owner.choices(a,b.intent,now,hit.entry)){
     const grant=authorize(net,a,b,order,now,seconds,traffic,this.map)
     if(!grant)continue
     Object.assign(order,{peer:b.f.id,version:a.version,peerVersion:b.version,status:'issued',
      firstWarning:alert.at,entry:hit.entry,coordinated:grant.coordinated})
     this.orders.push(order)
     this.pending.set(order.id,order)
     a.owner.log(order.kind)
     busy.add(a.f.id);busy.add(b.f.id)
     sent=true
     break
    }
    if(sent)break
   }
  }
  for(const tr of tracks.values()){
   const site=tr.blocked?siteAt(tr.intent.path[0],this.map):tr.owner.id
   const target=tr.blocked?site:siteAt(commanded(linear(tr.base,now+tick,tr.vz),tr.order),this.map)
   if(target!==tr.owner.id)net.offer(tr,target,now,now+tick)
  }
 }
 finish(){
  for(const o of this.pending.values()){o.status='cancelled';this.stats.cancelled++}
  for(const [id,tr] of this.net.tracks){
   if(tr.order)tr.order.status='end of run'
   this.net.release(id)
  }
  const desks=[...this.net.posts.values()].map(d=>({name:d.desk,peak:d.max,limit:d.limit,actions:d.actions}))
  const transfers=this.net.messages.filter(m=>m.outcome==='transferred').length
  return {seconds:this.seconds,alerts:this.alerts,orders:this.orders,stats:this.stats,desks,transfers}
 }
}

export function* runControllers(world,key='sim',options={}){
 if(!['real','sim'].includes(key))throw Error('Unknown traffic source')
 const loop=new ControlLoop(world,{...options,monitor:key==='real'||options.monitor})
 const sources=world.flights.map(f=>({id:f.id,hex:f.hex,path:f[key],index:-1,
  model:key==='sim'&&f.simSource==='model'})).filter(x=>x.path.length).sort((a,b)=>a.path[0][0]-b.path[0][0])
 const active=new Set()
 let cursor=0
 for(let t=0;t<86400;t+=tick){
  if(t%150===0)yield t/86400
  while(cursor<sources.length&&sources[cursor].path[0][0]<=t)active.add(sources[cursor++])
  const reports=[]
  for(const s of active){
   const {path,id,hex,model}=s
   while(s.index+1<path.length&&path[s.index+1][0]<=t)s.index++
   const last=path[s.index]
   let point
   if(model){
    // Plant state at this instant, never the next waypoint or planned track.
    if(t>last[0]&&s.index===path.length-1){active.delete(s);continue}
    if(t>last[0]&&path[s.index+1]?.breakBefore)continue
    point=commanded(sample(path,t),loop.net.tracks.get(id)?.order)
   }else{
    if(t-last[0]>30){
     if(s.index===path.length-1)active.delete(s)
     continue
    }
    if(valid(last))point=linear(last,t)
   }
   if(valid(point))reports.push({id,hex,model,point})
  }
  loop.step(t,reports)
 }
 return loop.finish()
}

// Render the pilot response for evaluation only, after the loop is complete.
export function controlledWorld(world,run){
 const grouped=new Map()
 for(const o of run.orders)if(o.confirmed){
  if(!grouped.has(o.id))grouped.set(o.id,[])
  grouped.get(o.id).push(o)
 }
 const flights=world.flights.map(f=>{
  const orders=grouped.get(f.id)
  if(!orders)return {...f}
  if(f.simSource!=='model')throw Error('Recorded track is read-only')
  const rows=f.sim,sim=[]
  let i=0
  for(const order of orders){
   while(i<rows.length&&rows[i][0]<=order.start)sim.push(rows[i++])
   const times=new Set([order.start,order.end])
   while(i<rows.length&&rows[i][0]<=order.end)times.add(rows[i++][0])
   for(let t=order.start+5;t<order.end;t+=5)times.add(t)
   for(const t of [...times].sort((a,b)=>a-b)){
    if(t===sim.at(-1)?.[0])continue
    const p=sample(rows,t)
    if(p)sim.push(commanded(p,order))
   }
  }
  for(;i<rows.length;i++)sim.push(rows[i])
  return {...f,sim}
 })
 return {...world,flights}
}
