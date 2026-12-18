// All route geometry comes from the replay. No model-provided coordinates.
import {course,distance,move,norm} from '../engine.js'
import {pos,sample} from './sample.js'
const coord=([lat,lon])=>({lat,lon})
export const requirePlan=(condition,message)=>{if(!condition)throw new RangeError(message)}
const radians=Math.PI/180
export const smooth=x=>x*x*(3-2*x)
export const delta=d=>norm(d+180)-180
export function intervals(start,finish,step){
 const n=Math.ceil((finish-start)/step)
 requirePlan(n>0&&n<=86400,'Invalid time interval')
 return Array.from({length:n+1},(_,i)=>start+(finish-start)*i/n)
}
// Follow a connected path on the requested taxiways in the specified order.
function taxiPath(field,via,start,finish){
 const graph=new Map(),nodes=new Map()
 const key=p=>p.lat+','+p.lon
 for(const [name,line] of field?.lines||[]){
  if(!via.includes(name))continue
  const points=line.map(coord)
  for(let i=0;i<points.length;i++){
   const p=points[i],k=key(p)
   if(!graph.has(k))graph.set(k,[])
   nodes.set(k,p)
   for(const q of [points[i-1],points[i+1]])if(q)graph.get(k).push({name,to:key(q),d:distance(p,q)})
  }
 }
 const open=[],best=new Map()
 function push(k,i,d,prior){
  const hash=i+'|'+k
  if(d>=(best.get(hash)??Infinity))return
  best.set(hash,d);open.push({k,i,d,prior,hash})
 }
 for(const [k,p] of nodes){
  const d=distance(start,p)
  if(d<.015)push(k,-1,d,null)
 }
 let result,cost=Infinity
 while(open.length){
  open.sort((a,b)=>b.d-a.d)
  const n=open.pop()
  if(n.d>=cost||n.d>best.get(n.hash))continue
  const gap=distance(nodes.get(n.k),finish)
  if(n.i===via.length-1&&gap<.015&&gap+n.d<cost){result=n;cost=gap+n.d}
  for(const {name,to,d} of graph.get(n.k)){
   const i=name===via[n.i]?n.i:name===via[n.i+1]?n.i+1:-1
   if(i>=0)push(to,i,n.d+d,n)
  }
 }
 requirePlan(result,'No connected taxiway route between these points')
 const points=[]
 for(let n=result;n;n=n.prior)points.unshift(nodes.get(n.k))
 return points
}
export function routePoints(a,f,field,p,q,finish,pair){
 const start=pos(p),end=pos(q),taxi=a.effect==='taxiRoute'
 requirePlan(a.via.length&&(a.effect!=='direct'||a.via.length===1),'Missing or ambiguous route')
 const middle=taxi?taxiPath(field,a.via,start,end):a.via.map(name=>{
  const fix=pair.flatMap(g=>g.route).find(r=>r[1]===name)
  requirePlan(fix,'Unknown route fix '+name)
  return coord(fix.slice(2,4))
 })
 const vertices=[start,...middle,end]
 const legs=[],total=vertices.reduce((length,v,i)=>{
  if(!i)return 0
  const u=vertices[i-1],d=distance(u,v)
  if(d>1e-7)legs.push({u,d,from:length,hdg:course(u,v)})
  return length+d
 },0)
 requirePlan(legs.length&&total>0,'Empty route')
 const times=intervals(p[0],finish,taxi?1:3)
 for(const leg of legs)times.push(p[0]+(finish-p[0])*leg.from/total)
 const points=[]
 let i=0
 for(const t of times.sort((x,y)=>x-y)){
  if(points.length&&t-points.at(-1)[0]<1e-5)continue
  const ratio=(t-p[0])/(finish-p[0]),nm=ratio*total
  while(legs[i+1]?.from<=nm)i++
  const leg=legs[i],v=move(leg.u,leg.hdg,nm-leg.from)
  const r=sample(f.sim,p[0]+ratio*(q[0]-p[0]))
  points.push([t,v.lat,v.lon,r[3],total*3600/(finish-p[0]),leg.hdg])
 }
 points[0]=p;points[points.length-1]=[finish,...q.slice(1)]
 return points
}
// Racetrack with tangent entries and exits. The two turns each occupy
// one third of the added duration, with two equal straight legs.
export function circuit(p,duration,altitude,left){
 const sign=left?-1:1,unit=duration/6,v=p[4]/3600,r=2*unit*v/Math.PI
 const origin=pos(p),heading=p[5]
 return intervals(0,duration,2).map(t=>{
  const u=t/unit,angle=Math.PI/2*(u<2?u:u<3?2:u<5?u-1:4)
  let x,y
  if(u<=2){x=r*Math.sin(angle);y=r*(1-Math.cos(angle))}
  else if(u<=3){x=-(u-2)*unit*v;y=2*r}
  else if(u<=5){x=-unit*v+r*Math.sin(angle);y=r*(1-Math.cos(angle))}
  else{x=(u-6)*unit*v;y=0}
  const loc=move(origin,heading+sign*Math.atan2(y,x)/radians,Math.hypot(x,y))
  return [t+p[0],loc.lat,loc.lon,p[3]+altitude*Math.sin(Math.PI*t/duration)**2,p[4],norm(heading+sign*angle/radians)]
 })
}
const canon=s=>String(s).replace(/^0/,'').toUpperCase()
export function threshold(field,name){
 for(const [a,b,x,y,u,v,width] of field?.run||[]){
  const from=coord([x,y]),to=coord([u,v])
  if(canon(a)===canon(name))return {from,to,width}
  if(canon(b)===canon(name))return {from:to,to:from,width}
 }
}
export function onRunway(p,r,margin=0){
 const d=distance(r.from,p),a=delta(course(r.from,p)-course(r.from,r.to))*radians
 const along=Math.cos(a)*d
 return along>=-margin&&along<=distance(r.from,r.to)+margin&&Math.abs(Math.sin(a)*d)<=r.width/12152+margin
}
export function runwayPoints(f,field,old,name,at,end,arrival){
 const src=threshold(field,old),dst=threshold(field,name)
 requirePlan(src&&dst&&src.width&&dst.width,'Unknown runway geometry')
 const hdg=course(src.from,src.to),to=course(dst.from,dst.to)
 requirePlan(Math.abs(delta(to-hdg))<5&&distance(src.from,dst.from)>.005,'Requires a different parallel runway')
 const ground=f.sim.filter(p=>p[3]==null&&p[0]>=at&&p[0]<=end)
 requirePlan(ground.length&&ground.every(p=>onRunway(pos(p),src,.01)),'Runway change requires a mapped taxi connection')
 const pivot=arrival?ground[0][0]:ground.at(-1)[0]
 requirePlan(arrival?pivot>at:pivot<end,'No approach or departure transition')
 return intervals(at,end,1).map(t=>{
  const p=sample(f.sim,t),v=pos(p)
  const offset=move(dst.from,course(src.from,v)+delta(to-hdg),distance(src.from,v))
  const ratio=smooth(Math.min(1,arrival?(t-at)/(pivot-at):(end-t)/(end-pivot)))
  const point=move(v,course(v,offset),distance(v,offset)*ratio)
  requirePlan(p[3]!=null||onRunway(point,dst,.01),'Outside assigned runway')
  return [t,point.lat,point.lon,...p.slice(3)]
 })
}
