import {course,distance,move} from '../engine.js'
import {sample,pos} from './sample.js'
import {clock} from './sample.js'
import {requirePlan as check,intervals,circuit,routePoints,runwayPoints,smooth} from './geometry.js'

const fields={
 profile:['durationSec','altitudeFt','speedKt','turnDeg','level'],
 pace:['durationSec','delaySec'],taxi:['durationSec','delaySec'],
 stop:['delaySec'],release:['delaySec'],direct:['durationSec','delaySec','via'],
 route:['durationSec','delaySec','via'],taxiRoute:['durationSec','delaySec','via'],
 hold:['durationSec','turnDeg'],goAround:['durationSec','altitudeFt','turnDeg'],runway:['via']
}
function validate(a){
 check(Object.hasOwn(fields,a.effect),'Unsupported simulation effect: '+a.effect)
 for(const k of ['startSec','durationSec','delaySec','altitudeFt','turnDeg','speedKt']){
  check(Number.isSafeInteger(a[k]),'Invalid '+k)
  if(k!=='startSec')check(!a[k]||fields[a.effect].includes(k),'Unexpected '+k+' for '+a.effect)
 }
 check(a.durationSec>=0&&a.durationSec<86400&&Math.abs(a.delaySec)<86400,'Outside replay day')
 check(!a.via.length||fields[a.effect].includes('via'),'Unused route')
 check(!a.level||a.effect==='profile'&&a.altitudeFt,'Unused level instruction')
 check(a.intent.trim(),'Missing intent')
}
function profile(a,e,f,p,to){
 const from=p[0],span=to-from,stay=!a.durationSec
 check(a.altitudeFt||a.speedKt||a.turnDeg,'No trajectory change')
 check(from<e.t&&to>e.end,'Profile must span encounter')
 check(!stay||a.altitudeFt&&!a.speedKt&&!a.turnDeg&&f.sim.at(-1)[3]!=null,'Sustained offset needs an airborne exit')
 check(Math.abs(a.turnDeg)<=180&&p[4]+a.speedKt>0,'Invalid direction or speed')
 const origin=sample(f.sim,e.t),last=sample(f.sim,e.end)
 const times=[...new Set([...intervals(from,to,3),e.t,e.end,...f.sim.filter(r=>r[0]>from&&r[0]<to).map(r=>r[0])])].sort((x,y)=>x-y)
 return times.map(t=>{
  const r=sample(f.sim,t)
  check(r[3]!=null,'Profile crosses a surface transition')
  const up=(t-from)/(e.t-from),down=(to-t)/(to-e.end)
  let z=r[3]+a.altitudeFt*Math.min(1,up,stay?1:down)
  if(a.level){
   if(t<e.t)z=p[3]+up*(origin[3]+a.altitudeFt-p[3])
   else if(t>e.end&&!stay){const target=sample(f.sim,to)[3];z=target+down*(last[3]+a.altitudeFt-target)}
   else if(e.end>e.t&&t<=e.end)z=origin[3]+(last[3]-origin[3])*(t-e.t)/(e.end-e.t)+a.altitudeFt
  }
  if(t===from||t===to&&!stay)return r
  const wave=(1-Math.cos(2*Math.PI*(t-from)/span))*span/(7200*Math.PI)
  const angle=a.turnDeg*Math.PI/180,speed=p[4]+a.speedKt
  const cross=wave*speed*Math.sin(angle),along=wave*(speed*Math.cos(angle)-p[4])
  const v=move(pos(r),p[5]+Math.atan2(cross,along)*180/Math.PI,Math.hypot(cross,along))
  return [t,v.lat,v.lon,z,r[4],r[5]]
 })
}
function retime(a,e,f,from,to){
 const d=a.delaySec,taxi=a.effect==='taxi'
 check(d!==0,'Zero timing change')
 if(taxi)check(from<e.t&&to>e.end,'Taxi interval must span encounter')
 const duration=to-from+(taxi?0:d)
 check(duration>0,'Invalid timing change')
 let previous=-Infinity
 return intervals(from,from+duration,1).map(t=>{
  const u=taxi?Math.min(1,(t-from)/(e.t-from),(to-t)/(to-e.end)):(t-from)/duration
  const source=t-d*smooth(u)
  check(source>previous,'Timing would reverse track')
  previous=source
  const p=sample(f.sim,Math.min(to,Math.max(from,source)))
  return [t,...p.slice(1)]
 })
}
function kinematics(points){
 for(let i=0;i<points.length-1;i++){
  const p=points[i],q=points[i+1]
  p[4]=distance(pos(p),pos(q))*3600/(q[0]-p[0])
  if(p[4]>.01)p[5]=course(pos(p),pos(q))
 }
}
export function build(a,e,w){
 validate(a)
 check([0,1].includes(a.aircraft),'Invalid aircraft')
 const id=e.ids[a.aircraft],f=w.flights[id],base=f.sim,field=w.airports[e.site],effect=a.effect
 const first=base[0][0],last=base.at(-1)[0]
 let at=e.t+a.startSec,until=at+a.durationSec,shift=0,points,rename=null,release
 const messages=w.log.filter(r=>r[1]===id&&r[3]===e.site&&r.caseId==null)
 if(effect==='release'){
  release=messages.find(r=>r[2]===e.kind&&(e.kind==='Tower'?r[4].startsWith('Cleared for takeoff'):r[4].startsWith('Taxi to')))
  check(release,'No controllable release')
  at=Math.max(first,release[0])
 }
 check(at>=first&&at<=last,'Start outside recorded segment')
 const p=sample(base,at)
 const insertion=['stop','release','goAround','hold'].includes(effect)
 if(insertion){
  until=at
  if(effect==='stop'||effect==='release'){
   check(p[3]==null&&a.delaySec>0,'Expected a positive surface hold')
   shift=a.delaySec
   points=[[at,p[1],p[2],null,0,p[5]],[at+shift,...p.slice(1)]]
  }else{
   check(p[3]!=null&&a.durationSec>0,'Expected airborne circuit')
   if(effect==='goAround'){
    check(a.altitudeFt>0&&messages.some(r=>r[4].startsWith('Cleared to land')&&r[0]+65>at),'Missing arrival or climb')
   }
   shift=a.durationSec
   points=circuit(p,shift,a.altitudeFt,a.turnDeg<0)
  }
 }else if(effect==='runway'){
  const row=messages.find(r=>r[2]==='Tower'&&/^Cleared (for takeoff|to land)/.test(r[4]))
  const old=row?.[4].match(/runway (\d{1,2}[LRC]?)/i)?.[1]
  check(old&&a.via.length===1,'Missing runway assignment')
  const arrival=row[4].startsWith('Cleared to land')
  if(arrival)until=last
  else{until=at;at=first}
  check(until>at&&at<=row[0]+(arrival?65:0),'No runway transition')
  rename={old,name:a.via[0]}
  points=runwayPoints(f,field,old,rename.name,at,until,arrival)
 }else{
  if(effect==='profile'&&!a.durationSec)until=last
  check(until>at&&until<=last,'End outside recorded segment')
  if(['pace','direct','route','taxiRoute'].includes(effect))shift=a.delaySec
  check(until+shift>at&&last+shift<86400,'Invalid downstream timing')
  if(effect==='profile')points=profile(a,e,f,p,until)
  else if(effect==='pace'||effect==='taxi')points=retime(a,e,f,at,until)
  else points=routePoints(a,f,field,p,sample(base,until),until+shift,e.ids.map(i=>w.flights[i]))
 }
 check(last+shift<86400,'Outside replay day')
 if(!insertion&&(effect!=='profile'||a.speedKt||a.turnDeg))kinematics(points)
 const path=[...base.filter(r=>r[0]<at),...points,...base.filter(r=>r[0]>until).map(r=>shift?[r[0]+shift,...r.slice(1)]:r)]
 const label=[effect,clock(at)+' UTC',a.durationSec&&a.durationSec+' s',a.altitudeFt&&'altitude Δ '+a.altitudeFt+' ft',
  a.speedKt&&'speed Δ '+a.speedKt+' kt',a.turnDeg&&'turn '+a.turnDeg+'°',a.delaySec&&'timing Δ '+a.delaySec+' s',
  a.level&&'level',a.via.join(' → ')].filter(Boolean).join(' · ')
 return {id,maneuver:a,recoveryAt:e.end,horizontal:!!(a.turnDeg||a.speedKt),stay:effect==='profile'&&!a.durationSec,kind:e.kind,site:e.site,effect,label,at,until,shift,rename,path,
  messageAt:release?.[0]??at,end:shift?Math.max(last,last+shift):until,changedEnd:until+shift}
}
