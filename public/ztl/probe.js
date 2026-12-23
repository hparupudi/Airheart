import {vertical,minima} from './separation-rules.js'
// Independent research geometry. Only the evaluator receives future observations.
import {geometry} from './benchmark.js'
import {sample} from './sample.js'
import {move} from '../engine.js'
const finite=Number.isFinite
export function usable(f,t){
 const p=f.observed,s=f.sensor
 return p?.length===6&&p.every(finite)&&s?.available===true&&!!s.source&&
  s.precisionNM>=0&&finite(s.precisionNM)&&finite(s.maxAgeSec)&&p[0]<=t&&t-p[0]<=s.maxAgeSec
}
export function forecast(f,t,seconds=120,deltaFt=0){
 if(!usable(f,t))return []
 return projection(f,t,seconds,deltaFt)
}
// A kinematic display forecast may exist without separation credit.
export function projection(f,t,seconds=120,deltaFt=0){
 if(f.observed?.length!==6||!f.observed.every(finite)||f.observed[0]>t)return []
 const [at,lat,lon,z,kt,heading]=f.observed,prev=f.previous
 const vz=finite(prev?.[3])&&prev[0]<at?(z-prev[3])/(at-prev[0]):0
 return [0,seconds/2,seconds].map(dt=>{
  const point=move({lat,lon},heading,kt*(t+dt-at)/3600)
  return [t+dt,point.lat,point.lon,z+vz*(t+dt-at)+deltaFt*dt/seconds,kt,heading]
 })
}
export function limits(a,b,z,lower=z){
 if(![a,b].every(f=>f.rules==='IFR'&&f.reference==='standard'&&f.service==='radar'&&
   ['approved','negative','degraded'].includes(f.rvsm)&&f.wake?.applicable===false))return
 // Deliberately limited to the explicit domestic en-route research cohort.
 if(z>=60000||[a,b].some(f=>f.regime!=='domestic'))return
 return {h:minima(z,lower).h,v:vertical(z,lower,[a,b].some(f=>f.rvsm!=='approved'))}
}
export function compare(a,b,x,y){
 if(!x?.length||!y?.length||!a.sensor?.available||!b.sensor?.available)return 'unknown'
 const start=Math.max(x[0][0],y[0][0]),end=Math.min(x.at(-1)[0],y.at(-1)[0])
 if(!(end>start))return 'unknown'
 const times=new Set([start,end])
 for(const path of [x,y])for(const [i,p] of path.entries()){
  if(!p.every(finite)||p.length!==6||i&&p[0]<=path[i-1][0])return 'unknown'
  if(p[0]>start&&p[0]<end)times.add(p[0])
  if(i)for(const z of [29000,41000,60000]){
   const q=path[i-1],u=(z-q[3])/(p[3]-q[3]),t=q[0]+u*(p[0]-q[0])
   if(u>0&&u<1&&start<t&&t<end)times.add(t)
  }
 }
 const sorted=[...times].sort((a,b)=>a-b)
 for(let i=1;i<sorted.length;i++){
  const l=sorted[i-1],r=sorted[i]
  const [p,q]=[x,y].map(path=>sample(path,l)),[u,v]=[x,y].map(path=>sample(path,r))
  const za=(p[3]+u[3])/2,zb=(q[3]+v[3])/2
  const m=limits(a,b,Math.max(za,zb),Math.min(za,zb))
  if(!m)return 'unknown'
  const scale=60*Math.cos((p[1]+q[1])*Math.PI/360)
  const rel=(s,t)=>[(s[2]-t[2])*scale,(s[1]-t[1])*60,s[3]-t[3]]
  const d=rel(p,q),change=rel(u,v).map((n,j)=>n-d[j])
  if(geometry(...d,...change,0,1,m.h,m.v))return 'proximity'
 }
 return 'clear'
}
export function conflicts(state,id,paths={}){
 const a=state.flights[id],x=paths[id]||forecast(a,state.time)
 const issues=[]
 for(const [other,b] of Object.entries(state.flights)){
  if(other===String(id)||b.ended)continue
  const status=compare(a,b,x,paths[other]||forecast(b,state.time))
  if(status!=='clear')issues.push({other,status})
 }
 return issues
}
