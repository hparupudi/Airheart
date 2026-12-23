import {guardPlan} from './guard.js'
import {insideLimits,minima} from './separation.js'
import {authority} from './authority.js'
// Independent, deterministic replay check. No prompt, model risk flags or proposed coordinates are trusted.
import {sample,pos} from './sample.js'
import {distance} from '../engine.js'
export function runway(msg){
 const id=msg.match(/runway (\d{1,2})([LRC]?)/i)
 if(!id)return ''
 const n=Number(id[1]),s=id[2]
 return n>18?(n-18)+({L:'R',R:'L'}[s]||s):n+s
}
export function verify(event,action,flights,log,world){
 const [at,id,kind,site,msg]=event,f=flights[id]
 const fail=reason=>({ok:false,reason})
 if(!log.includes(event)||!f||!['Ground','Tower','TRACON','ARTCC'].includes(kind))return fail('Unknown assignment')
 const t=Math.max(at,f.sim[0][0]),base=sample(f.sim,t)
 if(!base||t-at>1)return fail('No position')
 const delay=Number.isInteger(action?.delay)&&action.delay>=5&&action.delay<=300?action.delay:action==='wait'?30:0,offset=action==='up'?1200:action==='down'?-1200:0
 if(!offset&&!delay&&action!=='keep')return fail('Unknown action')
 if(world){
  const reason=authority({id,at,kind,site,delay,path:f.sim},world)
  if(reason)return fail(reason)
 }
 const release=kind==='Tower'&&msg.startsWith('Cleared for takeoff')

 if(delay&&(!((kind==='Ground'&&msg.startsWith('Taxi to'))||release)||base[3]!=null||base[4]>32))return fail('No eligible ground release')
 if(offset&&(!['ARTCC','TRACON'].includes(kind)||base[3]<12000||base[3]>39800||f.sim.at(-1)[0]<t+180))return fail('Altitude change outside scope')
 const end=delay?f.sim.at(-1)[0]+delay:Math.min(f.sim.at(-1)[0],t+180)
 if(end>=86400||end-t<15)return fail('Insufficient replay coverage')
 const affected=log.filter(r=>r[1]===id&&r[0]>=at&&r[0]<=end)
 if((offset||delay)&&log.some(r=>r[1]===id&&r.audit?.ok&&r.audit.until>=at&&r[0]<=end))return fail('Overlaps an accepted decision')
 if(delay&&!affected.some(r=>r[2]==='Tower'&&r[4].startsWith('Cleared for takeoff')))return fail('Missing departure slot')
 if(offset&&affected.some(r=>r!==event&&(r[3]!==site||/traffic|altitude/i.test(r[4]))))return fail('Competing clearance or handoff')
 for(const row of affected){
  if(row[2]!=='Tower'||!/^Cleared (for takeoff|to land)/.test(row[4]))continue
  const rw=runway(row[4])
  if(!rw)return fail('Runway unknown')
  const slot=row[0]+delay+(row[4].startsWith('Cleared to land')?65:0)
  if(log.some(r=>r[1]!==id&&r[3]===row[3]&&r[2]==='Tower'&&/^Cleared (for takeoff|to land)/.test(r[4])&&runway(r[4])===rw&&Math.abs(r[0]+(r[4].startsWith('Cleared to land')?65:0)-slot)<65))return fail('Runway spacing')
 }
 let path=f.sim
 if(offset){
  const boundaries=[t,t+60,t+120,t+180]
  path=[...f.sim,...boundaries.filter(x=>!f.sim.some(p=>p[0]===x)).map(x=>sample(f.sim,x))].sort((a,b)=>a[0]-b[0])
  path=path.map(p=>{
   const sec=p[0]-t
   return sec<=0||sec>=180?p:[...p.slice(0,3),p[3]+offset*Math.min(sec/60,1,(180-sec)/60),...p.slice(4)]
  })
  for(let i=1;i<path.length;i++){
   const p=path[i],q=path[i-1]
   if(q[0]<t||p[0]>t+180)continue
   if(p[3]<10000||p[3]>41000||Math.abs(p[3]-q[3])>45*(p[0]-q[0]))return fail('Altitude or vertical rate limit')
  }
 }
 if(delay){
  if(log.some(r=>r[1]===id&&r[0]+delay>=86400))return fail('Outside replay day')
  if(flights.some(g=>g!==f&&g.hex===f.hex&&g.sim[0][0]<=end&&g.sim.at(-1)[0]>=t))return fail('Overlaps next segment')
  path=[...f.sim.filter(p=>p[0]<t),[t,base[1],base[2],null,0,base[5]],[t+delay,...base.slice(1)],...f.sim.filter(p=>p[0]>t).map(p=>[p[0]+delay,...p.slice(1)])]
 }
 const traffic=flights.filter(g=>g.hex!==f.hex&&g.sim[0][0]<=end&&g.sim.at(-1)[0]>=t)
 // Re-sample the entire modified interval against all traffic, including previous accepted changes.
 for(let u=t;;){
  const p=sample(path,u)
  if(!p||!p.every((x,i)=>Number.isFinite(x)||(i===3&&x===null)))return fail('Missing telemetry')
  for(const g of traffic){
   const q=sample(g.sim,u)
   if(!q||Math.abs(p[1]-q[1])>.09)continue
   if(p[3]==null&&q[3]==null){
    if(distance(pos(p),pos(q))<.025)return fail('Surface proximity')
   }else if(p[3]!=null&&q[3]!=null&&insideLimits(distance(pos(p),pos(q)),Math.abs(p[3]-q[3]),minima(p[3],q[3])))return fail('Airborne proximity')
  }
  if(u>=end)break
  u=Math.min(end,u+(p[3]==null?1:5))
 }
 const reason=guardPlan(world||{flights},f,path,t,end)
 if(reason)return fail(reason)
 return {ok:true,path,delay,offset,reason:'Passed replay checks',seconds:Math.round(end-t)}
}
