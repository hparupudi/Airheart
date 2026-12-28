// Simulation research only. All inputs here are past observations, current
// positions or issued instructions. No replay path or encounter cache.
import {geometry} from './benchmark.js'
import {Position} from './sector-agents.js'
import {sectorAt} from './sector-map.js'
import {inside} from '../engine.js'

const rad=Math.PI/180
export const tick=15
export const horizon=600
const clamp=(v,m)=>Math.max(-m,Math.min(m,v))
const angle=(a,b)=>Math.abs((a-b+540)%360-180)
const scale=y=>60*Math.cos(y*rad)
const bearing=p=>[Math.cos(p[5]*rad),Math.sin(p[5]*rad)]
export function linear(p,t,vz=0){
 const dt=t-p[0],nm=p[4]*dt/3600,[n,e]=bearing(p)
 return [t,p[1]+nm*n/60,p[2]+nm*e/scale(p[1]),p[3]+vz*Math.min(dt,60),p[4],p[5]]
}

// Smooth pilot response and recovery. Integrating a sinusoidal change in
// velocity gives zero displacement and zero velocity change at rejoin.
export function commanded(p,c,sign=1){
 if(!c||p[0]<=c.start||p[0]>=c.end||p[3]==null)return p
 const dt=p[0]-c.start,duration=(c.plannedEnd??c.end)-c.start
 if(c.kind==='altitude'){
  const u=Math.min(1,dt/c.ramp,(c.end-p[0])/c.ramp)
  return [p[0],p[1],p[2],p[3]+sign*c.change*u*u*(3-2*u),p[4],p[5]]
 }
 const phi=2*Math.PI*dt/duration
 const delta=sign*c.velocity
 const offset=delta*(1-Math.cos(phi))*duration/(7200*Math.PI)
 const speed=delta*Math.sin(phi)
 const [north,east]=bearing(p)
 const dy=Math.cos(c.axis*rad),dx=Math.sin(c.axis*rad)
 const vy=p[4]*north+speed*dy,vx=p[4]*east+speed*dx
 return [p[0],p[1]+dy*offset/60,p[2]+dx*offset/c.scale,p[3],Math.hypot(vx,vy),
  (Math.atan2(vx,vy)/rad+360)%360]
}

export function predict(track,now,seconds,order=track.order){
 const p=track.base
 const path=[p]
 const end=now+seconds
 const add=t=>path.push(commanded(linear(p,t,track.vz),order))
 if(order){
  path[0]=commanded(p,order)
  for(let t=now+tick;t<end&&t<=order.end;t+=tick)add(t)
 }
 if(path.at(-1)[0]<now+60&&seconds>60)add(now+60)
 add(end)
 return path
}

// Intersect horizontal and vertical windows continuously on each pair of
// forecast legs. Return first predicted entry rather than the closest sample.
export function probe(x,y,h=5,v=1000){
 const k=scale((x[0][1]+y[0][1])/2)
 let i=1,j=1,t=x[0][0]
 while(i<x.length&&j<y.length){
  const a=x[i-1],b=x[i],c=y[j-1],d=y[j],end=Math.min(b[0],d[0])
  const u=(t-a[0])/(b[0]-a[0]),w=(t-c[0])/(d[0]-c[0])
  const rel=n=>a[n]+u*(b[n]-a[n])-c[n]-w*(d[n]-c[n])
  const rate=n=>(b[n]-a[n])/(b[0]-a[0])-(d[n]-c[n])/(d[0]-c[0])
  const hit=geometry(rel(2)*k,rel(1)*60,rel(3),rate(2)*k,rate(1)*60,rate(3),0,end-t,h,v)
  if(hit)return {entry:t+hit.start,closest:t+hit.t,nm:hit.horizontal,feet:hit.verticalFt}
  if(b[0]===end)i++
  if(d[0]===end)j++
  t=end
 }
}

// Index swept forecast envelopes. Each desk runs the narrow phase only on
// its own tracks and nearby intents, including those across a sector edge.
export function envelope(id,path){
 let south=Infinity,north=-Infinity,west=Infinity,east=-Infinity,low=Infinity,high=-Infinity
 for(const [,y,x,z] of path){
  south=Math.min(south,y);north=Math.max(north,y)
  west=Math.min(west,x);east=Math.max(east,x)
  low=Math.min(low,z);high=Math.max(high,z)
 }
 return {id,path,south,north,west,east,low,high}
}
export function near(a,b,horizontalOnly=false){
 return a.south<=b.north+.16&&b.south<=a.north+.16&&a.west<=b.east+.21&&b.west<=a.east+.21&&
  (horizontalOnly||a.low<=b.high+2000&&b.low<=a.high+2000)
}
export class RadarDesk extends Position {
 observe(tr,p,now,seconds){
  if(!this.traffic.has(tr.f.id))throw Error('Wrong controller')
  const last=tr.base
  tr.base=commanded(p,tr.order,-1)
  tr.vz=last&&now>last[0]?clamp((tr.base[3]-last[3])/(now-last[0]),45):0
  const steady=last&&now-last[0]===tick&&angle(last[5],tr.base[5])<3&&Math.abs(last[4]-tr.base[4])<12
  tr.level=last&&Math.abs(last[3]-tr.base[3])<10?(tr.level||0)+1:0
  tr.steady=steady?(tr.steady||0)+1:0
  tr.intent=envelope(tr.f.id,predict(tr,now,seconds))
  tr.intent.model=tr.f.sectorModel
  tr.intent.level=tr.level
 }
 scan(tr,peer){
  if(this.traffic.get(tr.f.id)!==tr)throw Error('Inactive owner')
  return probe(tr.intent.path,peer.path)
 }
 *choices(tr,peer,now,entry){
  const p=tr.base,q=peer.path[0]
  if(!tr.f.sectorModel||!this.consent(tr.f.id,'maneuver')||tr.radio!==this.desk||
    ['Tower','Final'].includes(this.role)||tr.order||tr.steady<2||p[3]<9000||p[3]>41000||
    p[4]<175||p[4]>540||Math.abs(tr.vz)>8||now<tr.cooldown)return
  const angleBetween=angle(p[5],q[5]),along=angleBetween<20
  const [n,e]=bearing(p)
  const behind=(q[1]-p[1])*60*n+(q[2]-p[2])*scale(p[1])*e>0
  const change=p[3]>=q[3]?2000:-2000
  const choices=[]
  if(behind&&angleBetween<85)choices.push(['sequence',-40])
  if(!along)choices.push(['speed',-35],['speed',35])
  // Reserve vertical room for the offset and the subsequent return.
  // Two minutes of observed level flight on both sides before changing
  // altitude. A recent level-off or a speed disparity favors lateral action.
  if(p[3]>=14000&&p[3]<=39000&&peer.model&&tr.level>=8&&peer.level>=8&&Math.abs(p[4]-q[4])<=150)
   for(const dz of [change,-change])if(p[3]+dz<=39000)choices.push(['altitude',dz])
  choices.push(['heading',20],['heading',-20])
  if(along)choices.push(['speed',behind?-30:30])
  for(const [kind,value] of choices){
   const start=now+tick,lead=entry-start
   const ramp=90
   const duration=Math.min(540,Math.max(210,2*Math.ceil(lead/tick)*tick+60))
   const turn=kind==='heading'
   yield {id:tr.f.id,by:this.desk,issued:now,start,end:start+duration,kind,change:value,ramp,
    axis:p[5]+(turn?90:0),scale:scale(p[1]),velocity:turn?p[4]*Math.tan(value*rad):value}
  }
 }
}

// Resolve against every projected neighbor, not just the triggering pair.
// A proposal also needs consent from affected downstream desks.
export function authorize(net,tr,other,order,now,seconds,traffic,world){
 const id=tr.f.id,ids=[id,other.f.id]
 if(order.kind==='altitude'&&order.start===now&&(tr.level<8||other.level<8))return
 if(order.end>now+seconds||order.end>=86400||tr.owner.desk!==order.by||
    !tr.owner.consent(id,'maneuver')||!other.owner.consent(other.f.id,'coordination')||
    tr.radio!==tr.owner.desk||other.radio!==other.owner.desk)return
 const path=predict(tr,now,seconds,order)
 const box=envelope(id,path)
 if(box.low<7000||box.high>43000)return
 for(const peer of traffic){
  if(peer.id===id||!near(box,peer,true))continue
  if(probe(path,peer.path,peer.id===other.f.id?5.35:8,peer.id===other.f.id?1100:2000))return
  // For other climbing/descending traffic, also test a sustained rate.
  if(peer.id!==other.f.id&&peer.path.length===3){
   const [a,b,c]=peer.path
   const z=a[3]+(b[3]-a[3])*(c[0]-a[0])/(b[0]-a[0])
   if(z!==c[3]&&probe(path,[a,b,[c[0],c[1],c[2],z]],8,2000))return
  }
 }
 const desks=new Set([tr.owner,other.owner])
 for(const p of path){
  if(p[0]>order.end)break
  if(p[4]<130||p[4]>610||!inside(p[2],p[1],world.ring))return
  const site=sectorAt({sim:[p]},p,world)
  if(site==='External'||/ (Advisory|Tower|Ground|Final)$/.test(site))return
  if(site!==tr.owner.id)desks.add(net.at(site))
 }
 for(const a of desks){
  if(!a.approve(order.kind,ids,now)||!a.approve('coordination',ids,now))return
 }
 for(const a of desks)if(a!==tr.owner){
  a.peers.add(tr.owner.desk)
  tr.owner.peers.add(a.desk)
 }
 return {coordinated:[...desks].map(a=>a.desk),box}
}
