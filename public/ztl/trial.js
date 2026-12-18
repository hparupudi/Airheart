import {resolution} from './resolution.js'
import {applyEntry} from './hybrid.js'
import {evaluate} from './benchmark.js'
import {pos,sample} from './sample.js'
import {distance,course} from '../engine.js'

// Freeze path references. The replay replaces, never edits, these arrays.
// Times, reservations, log rows and maneuver windows need independent copies.
function fork({flights,log,airports,ring}){
 return {airports,ring,flights:flights.map(f=>({...f,times:f.times.slice(),windows:f.windows?.slice()})),
  log:log.map(r=>Object.assign(r.slice(),{caseId:r.caseId,source:r.source}))}
}
export function trialBank(world,cases){
 const baseline=fork(world),accepted=[],trials=[]
 return {
  trials,
  remember(entry){
   const {key,model,actions,ok}=entry.audit,e=cases[key]
   if(e.type==='air'&&model&&actions?.length&&actions.every(a=>a.effect==='profile')){
    trials.push({e,actions,model,index:accepted.length,original:ok})
   }
   if(ok)accepted.push(entry)
  },
  branch(trial){
   const copy=fork(baseline)
   for(let i=0;i<trial.index;i++)applyEntry(accepted[i],copy)
   return copy
  }
 }
}
export function snapshot(e,w,offset){
 const t=e.t+offset,points=e.ids.map(id=>sample(w.flights[id].sim,t))
 if(!points.every(Boolean))return
 const [a,b]=points.map(pos)
 return {t,points,h:distance(a,b),bearing:course(a,b),v:b.alt-a.alt}
}
export function neighbors(e,w){
 const {points}=snapshot(e,w,0)
 const list=[]
 for(const f of w.flights){
  if(e.ids.includes(f.id))continue
  const p=sample(f.sim,e.t)
  if(!p||p[3]==null||Math.abs(p[1]-points[0][1])>.5)continue
  const h=Math.min(...points.map(q=>distance(pos(p),pos(q))))
  if(h<25)list.push({h,call:f.call,p})
 }
 return list.sort((a,b)=>a.h-b.h)
}
export async function score(e,w,actions){
 const result=actions.length?resolution(e,{actions,reason:'Offline comparison',instruction:'Profile trial'},w):null
 const pair=e.ids.map(id=>{
  const f=w.flights[id]
  const sim=result?.plans.find(p=>p.id===id)?.path||f.sim
  return {...f,sim,start:Math.max(f.sim[0][0],e.t-360),end:Math.min(f.sim.at(-1)[0],e.end+600)}
 })
 // Use the same 5 NM screen that generated the escalation, on both paths.
 const {events}=await evaluate(pair,'sim',w.airports,{scenario:'wide'})
 return {accepted:!!result?.audit.ok,why:result?.audit.why||'No change',alerts:events.length,
  duration:events.reduce((s,x)=>s+x.duration,0),worst:events[0]?.rank??-1,min:events[0]?.slant??null}
}
