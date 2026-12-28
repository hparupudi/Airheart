// Display records are deliberately separate from solver/benchmark segments.
import {inside} from '../engine.js'
import {displaySample,clock} from './sample.js'
import {displayPath} from './motion.js'
import {crosses,edgeDistance} from './coverage.js'
const nm=(a,b)=>Math.hypot((a[1]-b[1])*60,(a[2]-b[2])*49.5)
const bearing=(a,b)=>Math.atan2((b[2]-a[2])*49.5,(b[1]-a[1])*60)*180/Math.PI
const angle=(a,b)=>Math.abs((a-b+540)%360-180)
const within=(p,ring)=>inside(p[2],p[1],ring)
const interpolate=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t)
const keyOf=f=>f.hex+'/'+f.leg
export function groups(flights){
 return Object.values(Object.groupBy(flights,keyOf)).map(parts=>parts.sort((a,b)=>a.times[0]-b.times[0]))
}
function crossesEdge(a,b,ring){
 // Intersect the finite motion segment with each edge of the concave footprint.
 let first=Infinity
 const dx=b[2]-a[2],dy=b[1]-a[1]
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [y,x]=ring[j],[v,u]=ring[i],ex=u-x,ey=v-y
  const det=dx*ey-dy*ex
  if(!det)continue
  const t=((x-a[2])*ey-(y-a[1])*ex)/det,s=((x-a[2])*dy-(y-a[1])*dx)/det
  if(t>0&&t<=1&&s>=0&&s<=1)first=Math.min(first,t)
 }
 return first
}
export function bridge(a,b,ring){
 if(a[3]==null||b[3]==null||Math.min(a[4],b[4])<25)return false
 const dt=b[0]-a[0],speed=nm(a,b)*3600/dt,track=bearing(a,b)
 return dt>0&&dt<=300&&Math.abs(b[3]-a[3])<=dt*45&&
  speed>=.55*Math.min(a[4],b[4])&&speed<=1.35*Math.max(a[4],b[4])&&speed<=750&&
  [a,b].every(p=>angle(track,p[5])<=55)&&!Number.isFinite(crossesEdge(a,b,ring))
}

export function endpoint(path,start,f,world,witness,recorded){
 const sign=start?-1:1,p=path.at(start?0:-1),{airports,ring}=world
 const id=(start?f.origin:f.dest)[0],airport=airports[id]
 const location=airport&&[0,...airport.p]
 const local=location&&within(location,ring)&&nm(p,location)<5
 const remaining=start?p[0]:86400-p[0]
 const unknown={label:remaining<90?'cut off by replay':'incomplete'}
 if(p[3]==null)return {label:recorded?'ground observed':'modeled ground'}
 if(f.stationary||p[4]<25||p[4]>750)return unknown
 const estimate=(q,label)=>{
  if(q[0]<0||q[0]>=86400)return {label:'cut off by replay'}
  return {label,path:start?[q,p]:[p,q]}
 }
 const bracket=witness&&crosses(p,witness,q=>!within(q,ring))&&(witness[0]-p[0])*sign>0
 if(bracket&&recorded){
  const fraction=crossesEdge(p,witness,ring)
  if(Number.isFinite(fraction)){
   const q=interpolate(p,witness,fraction);q[5]=p[5]
   return estimate(q,'boundary crossing')
  }
 }
 const context=path.filter(q=>q[3]!=null&&Math.abs(q[0]-p[0])<=100)
 const trend=context.some(q=>q[3]-p[3]>=100)
 if(local&&!witness&&Math.abs(p[3]-location[3])<1800){
  if(!recorded&&f.fleet?.path&&nm(p,location)<.02)return {label:'modeled airport'}
  if(trend){
   const label=start?'departure only':'approach only'
   // Prefer a runway threshold aligned with the final/initial track.
   const targets=(airport.extra||airport.run||[]).flatMap(([, ,y,x,v,u])=>[[y,x,v,u],[v,u,y,x]])
    .filter(([y,x,v,u])=>angle(p[5],bearing([0,y,x],[0,v,u]))<32)
    .map(([y,x])=>[0,y,x,location[3]])
   targets.sort((a,b)=>nm(a,p)-nm(b,p))
   for(const q of [...targets,location]){
    const d=nm(p,q),dt=3600*d/p[4]
    if(d<.015||d>4||dt>150||Math.abs(p[3]-q[3])>150+dt*45||
       angle(p[5],start?bearing(q,p):bearing(p,q))>50||Number.isFinite(crossesEdge(p,q,ring)))continue
    return estimate([p[0]+sign*dt,q[1],q[2],q[3],p[4],p[5]],label)
   }
   return {label}
  }
 }
 // A short, stable course near the edge is required even for a modeled crossing.
 const prior=context.find(q=>nm(p,q)>.1)
 if(edgeDistance(p,ring)<=3&&(witness||!local)&&
    (bracket||prior&&angle(p[5],start?bearing(p,prior):bearing(prior,p))<25)){
  const rad=p[5]*Math.PI/180,d=sign*Math.min(4,p[4]*60/3600)
  const q=[p[0]+d*3600/p[4],p[1]+d*Math.cos(rad)/60,p[2]+d*Math.sin(rad)/49.5,...p.slice(3)]
  const t=crossesEdge(p,q,ring)
  if(Number.isFinite(t))return estimate(interpolate(p,q,t),'boundary crossing')
 }
 return unknown
}

function buildSide(parts,items,key,world){
 const byId=new Map(parts.map(f=>[f.id,f]))
 const chunks=[]
 for(const [index,item] of items.entries()){
  const f=byId.get(item.id)
  if(!f&&key==='sim')continue
  let path=f?f[key]:item.points
  if(key==='real'&&item.more)path=path.concat(item.more).sort((a,b)=>a[0]-b[0])
  if(!path)throw Error('Leg evidence mismatch')
  chunks.push({path,f,index,item})
 }
 const spans=chunks.map(({path,f})=>({path,id:f?.id})),notes=[],ends=[]
 const add=(result,limit)=>{
  if(result.path&&limit)spans.push({path:result.path,estimate:result.label})
  return result.path&&!limit?'incomplete':result.label
 }
 for(let i=0;i<chunks.length;i++){
  const c=chunks[i],prev=chunks[i-1],next=chunks[i+1]
  const edge=start=>endpoint(c.path,start,c.f||parts[0],world,start?c.item.before:c.item.after,key==='real'||!!c.f?.fleet?.reason)
  const a=prev?.path.at(-1),b=c.path[0]
  if(!prev)ends.push(add(edge(true),true))
  else if(prev.item.after||c.item.before||items.slice(prev.index+1,c.index).some(x=>x.before||x.after)){
   const exit=edgeForExit(prev),entry=edge(true)
   const x=exit.path?.at(-1)?.[0]??a[0],y=entry.path?.[0][0]??b[0]
   add(exit,x<y);add(entry,x<y)
   notes.push('ZTL exit / re-entry')
  }else if(prev.index+1===c.index&&bridge(a,b,world.ring)){
   spans.push({path:[a,b],estimate:'reporting gap'})
   notes.push(Math.round(b[0]-a[0])+' s estimated gap')
  }else notes.push('open gap')
  if(!next)ends.push(add(edge(false),true))
 }
 function edgeForExit(c){
  return endpoint(c.path,false,c.f||parts[0],world,c.item.after,key==='real'||!!c.f?.fleet?.reason)
 }
 return {spans,ends,notes:[...new Set(notes)]}
}

export function legDisplay(world,evidence){
 const byId=new Map()
 const legs=groups(world.flights).map(parts=>{
  const first=parts[0],items=evidence[keyOf(first)]
  if(!items||items.filter(x=>x.id!=null).some((x,i)=>x.id!==parts[i]?.id)||
     items.filter(x=>x.id!=null).length!==parts.length)throw Error('Missing or stale leg evidence')
  const side={real:buildSide(parts,items,'real',world),sim:buildSide(parts,items,'sim',world)}
  const reviewed=world.review?.decisions.find(d=>d.changedId!=null&&parts.some(f=>f.id===d.changedId))
  const leg={...first,parts,side,reviewed,utc:clock(first.times[0]),route:parts.flatMap(f=>f.route),markers:parts.flatMap(f=>f.markers||[])}
  leg.search=[...parts.map(f=>f.call),first.hex,first.origin[0],first.dest[0],leg.utc].join(' ').toUpperCase()
  for(const f of parts)byId.set(f.id,leg)
  return leg
 })
 const buckets=Array.from({length:1440},()=>[])
 for(const leg of legs){
  const spans=[...leg.side.real.spans,...leg.side.sim.spans]
  const start=Math.min(...spans.map(s=>s.path[0][0])),end=Math.max(...spans.map(s=>s.path.at(-1)[0]))
  for(let i=Math.floor(start/60);i<=Math.min(1439,Math.floor(end/60));i++)buckets[i].push(leg)
 }
 return {legs,byId,buckets}
}
export function position(leg,key,t,estimates=true,outside=false){
 let held
 for(const span of leg.side[key].spans){
  const {path,estimate}=span
  if(span.outside&&!outside)continue
  if(t<path[0][0]||t>path.at(-1)[0]||estimate&&!estimates)continue
  const rows=estimate?path:displayPath(path,key==='real')
  const r=displaySample(rows,t)
  const hit={r,rows,estimate,outside:!!span.outside}
  if(!span.outside)return hit
  held??=hit
 }
 return held
}
