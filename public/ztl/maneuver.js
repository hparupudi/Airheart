import {authority as policy} from './authority.js'
// Temporary profile changes with an exact return to the timed baseline.
// Lateral and speed maneuvers use smooth cross-track and along-track displacement.
import {distance,course,move,inside,norm} from '../engine.js'
import {sample,pos} from './sample.js'
import {verify} from './verify.js'
import {owner} from './traffic.js'
export const fail=reason=>({ok:false,reason})
export function makePlan(e,id,params,world){
 const {flights,airports,log}=world,f=flights[id]
 if(!e.ids.includes(id)||!f)return fail('Unknown aircraft')
 if(e.type==='surface'&&params.taxiShiftSec){
  const shift=params.taxiShiftSec
  if(!Number.isInteger(shift)||Math.abs(shift)>60)return fail('Taxi timing limit')
  const own=owner(f,e.t,airports,world)
  if(own?.[0]!=='Ground')return fail('Ground control unavailable')
  // Adjust intermediate taxi timing without moving the runway release.
  let a=e.t,b=e.end
  const taxi=u=>{const q=sample(f.sim,u);return q&&q[3]==null&&q[4]<=28}
  const extent=Math.max(15,Math.abs(shift)*3)
  while(e.t-a<extent&&taxi(a-1))a--
  while(b-e.end<extent&&taxi(b+1))b++
  if(e.t-a<Math.abs(shift)*1.6||b-e.end<Math.abs(shift)*1.6||!taxi(e.t))return fail('Insufficient taxi space')
  if(f.windows?.some(([start,end])=>start<b&&end>a))return fail('Overlapping maneuver')
  const path=f.sim.filter(p=>p[0]<a)
  for(let u=a;u<=b;u++){
   const x=Math.min(1,(u-a)/(e.t-a),(b-u)/(b-e.end))
   const q=sample(f.sim,u-shift*x*x*(3-2*x))
   if(!q||q[3]!=null||q[4]>28)return fail('Runway transition')
   path.push([u,...q.slice(1)])
   if(u>a)path.at(-2)[4]=distance(pos(path.at(-2)),pos(q))*3600
  }
  path.push(...f.sim.filter(p=>p[0]>b))
  return {ok:true,id,at:a,end:b,kind:'Ground',site:own[1],path,taxi:true,label:'Adjust taxi pace to pass conflict point '+Math.abs(shift)+' s '+(shift>0?'later.':'earlier.')}
 }
 const {altitudeFt=0,speedKt=0,turnDeg=0,durationSec=240,leadSec=90,delaySec=0}=params
 if(![altitudeFt,speedKt,turnDeg,durationSec,leadSec,delaySec].every(Number.isInteger))return fail('Invalid parameters')
 if(e.type!=='air'){
  if(altitudeFt||speedKt||turnDeg||delaySec<5||delaySec>300)return fail('Invalid surface action')
  const tower=e.type==='runway'
  const row=log.find(r=>r[1]===id&&(tower?r[2]==='Tower'&&r[3]===e.site&&r[4].startsWith('Cleared for takeoff'):r[2]==='Ground'&&r[4].startsWith('Taxi to')&&r[0]<=e.t))
  if(!row)return fail('No controllable departure or taxi release')
  const check=verify(row,{delay:delaySec},flights,log,world)
  if(!check.ok)return check
  return {ok:true,id,at:row[0],kind:row[2],site:row[3],delay:delaySec,path:check.path,label:'Hold position for '+delaySec+' seconds before release.'}
 }
 if(delaySec||!altitudeFt&&!speedKt&&!turnDeg||Math.abs(altitudeFt)>4000||Math.abs(speedKt)>70||Math.abs(turnDeg)>40||durationSec<90||durationSec>720||leadSec<30||leadSec>360)return fail('Outside maneuver envelope')
 const t=e.t-leadSec,end=t+durationSec
 if(t<f.sim[0][0]||end>f.sim.at(-1)[0]||end<=e.end||end>=86400)return fail('Insufficient time for maneuver and rejoin')
 const own=owner(f,t,airports,world)
 if(!own)return fail('No assigned facility')
 if(f.windows?.some(([a,b])=>a<end&&b>t))return fail('Overlapping maneuver')
 const start=sample(f.sim,t)
 const ramp=Math.min(90,leadSec,durationSec/3)
 const targets=[t,e.t,e.end,end].map(u=>[u,sample(f.sim,u)[3]+(u===t||u===end?0:altitudeFt)])
 const path=f.sim.filter(p=>p[0]<t)
 const points=new Set([end,...f.sim.filter(p=>p[0]>t&&p[0]<end).map(p=>p[0])])
 for(let u=t;u<end;u+=5)points.add(u)
 for(const u of [...points].sort((a,b)=>a-b)){
  const p=sample(f.sim,u)
  if(p[3]==null)return fail('Surface transition')
  let z=p[3]+altitudeFt*Math.min(1,(u-t)/ramp,(end-u)/ramp)
  if(params.level&&altitudeFt){
   const i=u<=e.t?0:u<=e.end?1:2
   const [l,v]=targets[i],[r,w]=targets[i+1]
   z=u===r?w:v+(w-v)*(u-l)/(r-l)
  }
  const angle=2*Math.PI*(u-t)/durationSec
  const wave=(1-Math.cos(angle))*durationSec/(7200*Math.PI)
  const cross=wave*start[4]*Math.tan(turnDeg*Math.PI/180),along=wave*speedKt
  const q=cross||along?move(pos(p),start[5]+Math.atan2(cross,along)*180/Math.PI,Math.hypot(cross,along)):pos(p)
  path.push([u,q.lat,q.lon,z,p[4],p[5]])
 }
 if(turnDeg||speedKt)for(let i=0;i<path.length-1;i++){
  const p=path[i],q=path[i+1]
  if(p[0]<t)continue
  p[4]=distance(pos(p),pos(q))*3600/(q[0]-p[0]);p[5]=course(pos(p),pos(q))
 }
 path.push(...f.sim.filter(p=>p[0]>end))
 const details=[altitudeFt&&((altitudeFt>0?'Climb ':'Descend ')+Math.abs(altitudeFt)+' ft'),speedKt&&('speed adjustment '+speedKt+' kt'),turnDeg&&('vector '+Math.abs(turnDeg)+'° '+(turnDeg>0?'right':'left'))].filter(Boolean)
 return {ok:true,id,at:t,end,ramp,horizontal:!!(speedKt||turnDeg),kind:own[0],site:own[1],label:details.join(', ')+'. Rejoin profile in '+durationSec+' s.',path}
}
export function applyPlan(plan,world,archived=false){
 if(world.airports||world.ledger||world.mode){const denied=policy(plan,world,archived);if(denied)throw new RangeError(denied)}
 const {flights,log}=world,f=flights[plan.id]
 f.sim=plan.path;f.times[3]=f.sim.at(-1)[0];f.changed=true
 if(plan.delay){
  for(const r of log)if(r[1]===f.id&&r[0]>=plan.at)r[0]+=plan.delay
 }else (f.windows??=[]).push([plan.at,plan.end])
 const event=[plan.at,f.id,plan.kind,plan.site,plan.label]
 event.end=plan.end;event.ramp=plan.ramp
 event.source=plan.source||'Local solver'
 log.push(event)
 return event
}
