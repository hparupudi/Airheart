// Research policy for the fixed Nov 13 replay only. Never promotes a trace
// registration or a simulated following relationship to verified evidence.
import {wakeCategory} from './wake-type.js'
import {vertical,wake} from './separation-rules.js'

const DEG=3440.065*Math.PI/180, LATERAL=2500*.3048/1852
const possible=w=>w==='super'||w==='heavy'||w==='B757'
const at=(l,t)=>l.z+(t-l.t)*l.dz

// The relative position and both velocities are affine/constant within
// each overlap. Intersect constraints in time, including changes of leader.
// Use the mean course for ordering and the leader's course for lateral offset.
function windows(a,b,from,to,out,A,B){
 if(!A||!B||(!possible(A)&&!possible(B)))return null
 const ay=a.y+(from-a.t)*a.dy,by=b.y+(from-b.t)*b.dy
 const lon=DEG*Math.cos((ay+by)*Math.PI/360)
 const ax=a.dx*lon,bx=b.dx*lon,an=a.dy*DEG,bn=b.dy*DEG
 const u=Math.hypot(ax,an),v=Math.hypot(bx,bn)
 if(!u||!v||ax*bx+an*bn<u*v*Math.SQRT1_2)return null
 const x=(a.x+(from-a.t)*a.dx-b.x-(from-b.t)*b.dx)*lon,y=(ay-by)*DEG
 const dx=ax-bx,dy=an-bn,z=at(a,from)-at(b,from),dz=a.dz-b.dz
 const mx=ax/u+bx/v,my=an/u+bn/v
 const span=to-from,found=[]
 function check(sign,leader,lead,follow,east,north){
  if(!possible(lead)||lead==='B757'&&follow!=='small')return
  let lo=0,hi=span
  // Restrict c + d*t to positive values. Isolated equalities have zero duration.
  function above(c,d,inclusive=false){
   if(d>0)lo=Math.max(lo,-c/d)
   else if(d<0)hi=Math.min(hi,-c/d)
   else if(c<0||!inclusive&&c===0)hi=0
  }
  above(sign*(x*mx+y*my),sign*(dx*mx+dy*my))
  const cross=x*north-y*east,rate=dx*north-dy*east
  above(LATERAL-cross,-rate,true)
  above(LATERAL+cross,rate,true)
  above(sign*z,sign*dz,true)
  above((lead==='B757'?500:1000)-sign*z,-sign*dz)
  if(hi<=lo)return
  if(lo>0)out.push(lo)
  if(hi<span)out.push(hi)
  if(lead==='super'){
   const height=(24000-at(leader,from))/leader.dz
   const speed=(250-leader.speed)/leader.ds+leader.t-from
   for(const t of [height,speed])if(t>lo&&t<hi)out.push(t)
  }
  found.push({start:from+lo,end:from+hi,leader,lead,follow,sign})
 }
 check(1,a,A,B,ax/u,an/u)
 check(-1,b,B,A,bx/v,bn/v)
 return found
}

export function replayPolicy(world,profiles,{useWake=true,observe}={}){
 if(profiles.date!=='2026-11-13'||profiles.classes.length!==world.flights.length)throw Error('Replay profile mismatch')
 const aircraft=world.flights.map((f,i)=>{
  const entry=profiles.classes[i]
  if(i!==f.id||!['full_listing','domestic_section9','unknown'].includes(entry.status))throw Error('Invalid profile')
  const inferred=!!entry.candidateType
  if(inferred&&(f.type!=='?'||entry.status!=='unknown'))throw Error('Cannot replace reported type or grant RVSM via candidate')
  const category=wakeCategory(entry.candidateType||f.type)
  return {...category,inferred,rvsm:entry.status,reason:entry.reason}
 })
 function boundaries(a,b,from,to,out){
  if(!useWake)return null
  return windows(a,b,from,to,out,aircraft[a.f.id].weightClass,aircraft[b.f.id].weightClass)
 }
 function resolve(a,b,t,za,zb,planning=false,frame){
  const A=aircraft[a.f.id],B=aircraft[b.f.id]
  const v=vertical(za,zb,A.rvsm==='unknown'||B.rvsm==='unknown')
  const rule={h:5,v,sector:null,context:v===2000&&Math.max(za,zb)<=41000?'RVSM unresolved':'Standardized'}
  if(!useWake)return rule
  if(frame===undefined)frame=boundaries(a,b,Math.max(a.t,b.t),Math.min(a.end,b.end),[])
  const w=frame?.find(r=>t>=r.start&&t<r.end)
  if(!w)return rule
  const level=w.sign===1?za:zb
  const knots=w.leader.speed+w.leader.ds*(t-w.leader.t)
  const missing=w.lead==='super'&&level<=24000&&!Number.isFinite(knots)
  // Bound an unobserved speed in the low-super case by the wider minimum.
  const h=wake({kind:'enroute',lead:w.lead,follow:w.follow,level,knots:missing?0:knots})?.h
  if(h>rule.h){rule.h=h;rule.context=missing?'En route wake (speed unknown)':'En route wake'}
  if(observe)observe(w.leader.f.id,w.sign===1?b.f.id:a.f.id,h,planning)
  return rule
 }
 return {resolve,boundaries,aircraft,planning:false,guard:{resolve,boundaries,planning:true}}
}
