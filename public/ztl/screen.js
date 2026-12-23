import {guardPlan} from './guard.js'
import {authority as policy} from './authority.js'
// Independent, deterministic checks on the generated trajectories. Never
// interpret the agent's prose, citations or confidence as authorization.
import {distance,course,inside} from '../engine.js'
import {owner,active,slot,loss} from './traffic.js'
import {sample,pos} from './sample.js'
import {runway} from './verify.js'
import {revised} from './changes.js'
import {delta,requirePlan as check,onRunway,threshold} from './geometry.js'

function authority(p,e,f,w){
 const denied=policy(p,w)
 check(!denied,denied)
 const phase=sample(f.sim,p.at)
 const who=owner(f,p.at,w.airports,w)
 const surface=['stop','release','taxi','taxiRoute']
 if(e.kind==='Tower'){
  check(['release','goAround','runway','pace','stop'].includes(p.effect),'Requires another controller')
  const row=w.log.find(r=>r[1]===f.id&&r[3]===e.site&&r[2]==='Tower'&&/^Cleared (for takeoff|to land)/.test(r[4]))
  check(row&&p.at<=slot(row),'No matching runway operation')
  check(distance(pos(phase),pos([0,...w.airports[e.site].p]))<=15,'Outside tower scenario')
  if(p.effect==='goAround')check(row[4].startsWith('Cleared to land')&&phase[3]!=null,'No arrival under tower control')
  if(p.effect==='pace')check(phase[3]==null,'Airborne sequencing requires approach coordination')
  if(p.effect==='stop')check(row[4].startsWith('Cleared for takeoff'),'No controllable departure')
 }else{
  check(who?.[0]===e.kind&&who[1]===e.site,'Requires facility coordination')
  if(e.kind==='Ground')check([...surface,'pace'].includes(p.effect),'Not a ground operation')
  else check(![...surface,'runway','goAround'].includes(p.effect),'Not an airborne operation')
 }
 if(surface.includes(p.effect))check(phase[3]==null,'Not on the surface')
 if(['stop','release'].includes(p.effect))check(phase[4]<=8,'Cannot stop at current speed')
 if(['taxiRoute','stop'].includes(p.effect)){
  const field=w.airports[e.site]
  for(const r of field.run){
   const strip=threshold(field,r[0])
   check(strip?.width,'Unknown runway width')
   for(const v of p.path)if(v[0]>=p.at&&v[0]<=p.changedEnd)
    check(!onRunway(pos(v),strip,.002),'Requires runway crossing or occupancy clearance')
  }
 }
}
function dynamics(p,e,w){
 const f=w.flights[p.id],base=f.sim,path=p.path,start=path[0][0],finish=path.at(-1)[0]
 check(e.ids.includes(p.id)&&p.kind===e.kind&&p.site===e.site,'Unassigned aircraft')
 check(start===base[0][0]&&finish===base.at(-1)[0]+p.shift&&start>=0&&finish<86400,'Outside replay day')
 check(!f.windows?.some(([a,b])=>a<p.end&&b>p.at),'Overlapping maneuver')
 if(p.shift)check(!w.flights.some(g=>g!==f&&g.hex===f.hex&&g.sim[0][0]<=finish&&g.sim.at(-1)[0]>=p.at),'Overlaps next segment')
 authority(p,e,f,w)
 const ground=sample(base,p.at)[3]==null
 const verticalOnly=p.effect==='profile'&&!p.horizontal
 let changed=false,lastHeading,lastSpeed
 for(let i=0;i<path.length;i++){
  const q=path[i],prev=path[i-1],t=q[0]
  check(q.length===6&&q.every((v,j)=>Number.isFinite(v)||(v===null&&j===3))&&(!prev||prev[0]<t),'Invalid track sample')
  if(t<p.at||t>p.changedEnd)continue
  const orig=sample(base,t)
  if(!orig||distance(pos(orig),pos(q))>1e-5||Math.abs(q[3]-orig[3])>.01)changed=true
  check(inside(q[2],q[1],w.ring),'Outside replay boundary')
  if(p.effect!=='runway')check((q[3]==null)===ground,'Surface transition')
  if(q[3]==null)check(q[4]>=0&&q[4]<=(p.effect==='runway'?220:28),'Taxi speed limit')
  else{
   const floor=['goAround','runway'].includes(p.effect)?w.airports[p.site].p[2]:5000
   check(q[3]>=floor&&q[3]<=45000&&q[4]>=50&&q[4]<=650,'Outside simulation bounds')
  }
  if(!prev)continue
  const dt=t-prev[0]
  if(q[3]!=null&&prev[3]!=null)check(Math.abs(q[3]-prev[3])<=48*dt+.01,'Vertical rate limit')
  if(verticalOnly||prev[0]<p.at)continue
  const v=distance(pos(prev),pos(q))*3600/dt
  const hdg=course(pos(prev),pos(q))
  if(q[3]!=null&&prev[3]!=null){
   check(v>=50&&v<=650,'Invalid groundspeed')
   const rate=9.81*Math.tan(25*Math.PI/180)/(v*.51444)*180/Math.PI
   const prevSample=sample(base,p.at)
   check(Math.abs(delta(hdg-(lastHeading??prevSample[5])))<=rate*dt+2,'Turn rate limit')
   check(Math.abs(v-(lastSpeed??prevSample[4]))<=3*dt+2,'Acceleration limit')
   if(t===p.changedEnd&&t<finish){
    const exit=sample(base,p.until)
    check(Math.abs(delta(hdg-exit[5]))<=rate*dt+2&&Math.abs(v-exit[4])<=3*dt+2,'Discontinuous exit velocity')
   }
   lastHeading=hdg;lastSpeed=v
  }else if(p.effect!=='runway')check(v<=28,'Taxi speed limit')
 }
 check(changed,'No trajectory change')
 for(const [oldTime,newTime] of [[p.at,p.at],[p.until,p.changedEnd]]){
  if(p.effect==='runway'&&(newTime===start||newTime===finish))continue
  const x=sample(base,oldTime),y=sample(path,newTime)
  check(x&&y&&distance(pos(x),pos(y))<.00001&&(x[3]===y[3]||newTime===finish&&p.stay),'Discontinuous track')
 }
}
function checkSlots(w,plans,e){
 const byId=new Map(plans.map(p=>[p.id,p]))
 const slots=[]
 for(const row of w.log){
  const p=byId.get(row[1]),q=p?revised(row,p):row
  if(q[0]!==row[0])check(q[0]>=0&&q[0]<86400,'Clearance outside replay day')
  if(q[2]!=='Tower'||!/^Cleared (for takeoff|to land)/.test(q[4]))continue
  const changed=q[0]!==row[0]||q[4]!==row[4]
  if(changed)check(runway(q[4])&&slot(q)<86400,'Unknown runway or slot')
  slots.push({q,changed})
 }
 for(const {q,changed} of slots)if(changed)for(const {q:r} of slots){
  if(q[1]!==r[1]&&q[3]===r[3]&&runway(q[4])===runway(r[4]))check(Math.abs(slot(q)-slot(r))>=65,'Runway spacing')
 }
 if(e.type==='runway')check(!active(e,w.flights,slots.map(x=>x.q)),'Runway pair remains in conflict')
}
export function screen(e,w,plans){
 check(active(e,w.flights,w.log),'Encounter no longer active')
 check(plans.length&&new Set(plans.map(p=>p.id)).size===plans.length,'Expected one action per affected aircraft')
 for(const p of plans)dynamics(p,e,w)
 checkSlots(w,plans,e)
 const proposed=new Map(plans.map(p=>[p.id,p.path]))
 const path=f=>proposed.get(f.id)||f.sim
 for(const p of plans){
  const finish=p.path.at(-1)[0],end=Math.min(finish,p.end)
  const unsafe=guardPlan(w,w.flights[p.id],p.path,p.at,p.shift?finish:end,e.ids,proposed)
  check(!unsafe,unsafe)
  const traffic=w.flights.filter(g=>g.hex!==w.flights[p.id].hex&&path(g)[0][0]<=end&&path(g).at(-1)[0]>=p.at)
  for(let t=p.at;;t=Math.min(t+1,end)){
   const v=sample(p.path,t)
   check(v,'Incomplete path')
   for(const g of traffic){
    const q=sample(path(g),t)
    if(!q||Math.abs(v[1]-q[1])>.09)continue
    const near=v[3]==null&&q[3]==null?distance(pos(v),pos(q))<.025:loss(v,q)
    check(!near,e.ids.includes(g.id)?'Pair still conflicts':'Secondary conflict')
   }
   if(t>=end)break
  }
 }
 if(e.type!=='runway'){
  const [a,b]=e.ids.map(id=>path(w.flights[id]))
  for(let t=e.t;t<=e.end;t++)check(!loss(sample(a,t),sample(b,t)),'Pair still conflicts')
 }
}
