// ZTL display eligibility only. Never trim the solver or benchmark population.
export const segmentKey=f=>[f.hex,f.times[0],f.times[1]].join('/')
const nm=(a,b)=>Math.hypot((a[1]-b[1])*60,(a[2]-b[2])*49.5)
export function crosses(p,q,outside){
 if(!q||!Number.isFinite(p[3])||!Number.isFinite(q[3])||!outside(q))return false
 const dt=Math.abs(q[0]-p[0])
 return dt>0&&dt<=100&&nm(p,q)<=Math.max(.3,.23*dt)
}
export function edgeDistance(p,ring){
 let best=Infinity
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [a,b]=ring[j],[c,d]=ring[i]
  const x=(c-a)*60,y=(d-b)*49.5,u=(p[1]-a)*60,v=(p[2]-b)*49.5
  const t=Math.min(1,Math.max(0,(u*x+v*y)/(x*x+y*y||1)))
  best=Math.min(best,Math.hypot(u-t*x,v-t*y))
 }
 return best
}

function endpoint(f,world,enter,flag){
 const [id,evidence]=enter?f.origin:f.dest
 const index=enter?0:-1,points=[f.real.at(index),f.sim.at(index)]
 const airport=world.airports[id]
 if(airport&&points.every(p=>nm(p,[0,...airport.p])<=4)){
  if(points.every(p=>p[3]==null))return id
  if(evidence==='low altitude estimate'&&points.every(p=>Number.isFinite(p[3])&&Math.abs(p[3]-airport.p[2])<1600)){
   const first=points[0],sign=enter?1:-1
   // The airport match may belong to a different fragment of this leg.
   if(f.real.some(p=>p[3]!=null&&Math.abs(p[0]-first[0])<=100&&p[3]-first[3]>=125&&
     (p[0]-first[0])*sign>0))return id
  }
 }
 if((flag==='both'||flag===(enter?'enter':'exit'))&&
    points.every(p=>Number.isFinite(p[3])&&edgeDistance(p,world.ring)<=3))return 'ZTL'
 return null
}

// Use type groups and recognizable cargo callsigns. Passenger status, training
// intent and private ownership cannot be established from these tracks.
export const categories={
 airliner:'Airliner types',cargo:'Cargo callsigns',jet:'Business jets',
 light:'Light / turboprop',rotor:'Helicopters',other:'Other / unknown',
 local:'Same-airport returns',military:'Military flag'
}
const types={
 airliner:'A20N A21N A306 A30B A310 A319 A320 A321 A332 A333 A339 A359 A35K A388 AT73 B190 B37M B38M B39M B712 B733 B734 B735 B737 B738 B739 B744 B748 B752 B753 B762 B763 B764 B772 B77L B77W B788 B789 B78X BCS1 BCS3 CRJ1 CRJ2 CRJ7 CRJ9 D328 DC93 DH8C DH8D E110 E120 E135 E145 E170 E190 E295 E45X E75L E75S MD11 SB20 SF34',
 jet:'ASTR BE40 BE4W C25A C25B C25C C25M C501 C510 C525 C550 C560 C56X C650 C680 C68A C700 C750 CL30 CL35 CL60 E35L E50P E545 E550 E55P EA50 F2TH F900 FA10 FA20 FA50 FA6X FA7X FA8X G150 G280 GA5C GA6C GA7C GALX GL5T GL7T GLEX GLF4 GLF5 GLF6 H25B H25C HA4T HDJT LJ31 LJ35 LJ45 LJ55 LJ60 PC24 PRM1 SF50',
 rotor:'A119 AS31 AS50 B06 B407 B412 B429 B505 BK17 EC30 EC35 EC45 H47 H500 H60 R22 R44 R66 S58T S76',
 light:'AA5 AC11 B350 B36T B58T BE10 BE20 BE22 BE23 BE24 BE30 BE33 BE35 BE36 BE55 BE58 BE60 BE76 BE77 BE95 BE9L BE9T C140 C150 C152 C170 C172 C175 C177 C182 C185 C206 C208 C210 C240 C310 C337 C340 C402 C408 C414 C421 C441 C72R C77R C82R C82S C82T COL3 COL4 DA40 DA42 DA50 DA62 DV20 M20P M20T P06T P180 P28A P28B P28R P32R P32T P337 P46T PA11 PA22 PA23 PA24 PA25 PA30 PA31 PA32 PA34 PA44 PA46 PC12 PC6T RV10 RV12 RV14 RV4 RV6 RV7 RV8 RV9 S22T SR20 SR22 T206 T210 TBM7 TBM8 TBM9'
}
const byType=new Map(Object.entries(types).flatMap(([k,list])=>list.split(' ').map(type=>[type,k])))
export function category(f,military){
 if(military.has(f.hex))return 'military'
 if(f.origin[0]!=='?'&&f.origin[0]===f.dest[0])return 'local'
 if(/^(FDX|UPS|GTI|ABX|ATN|CKS|PAC|CLX|DHK|NCR|AJT)\d/.test(f.call))return 'cargo'
 return byType.get(f.type)||'other'
}
// Avoid displaying long unobserved hops, jumps or abrupt airborne reversals
// as continuous flight. This is a visual quality screen, not a bank model.
function continuous(rows){
 let previous
 for(let i=1;i<rows.length;i++){
  const p=rows[i-1],q=rows[i],dt=q[0]-p[0]
  if(dt<=0)return false
  if(p[3]==null||q[3]==null){previous=null;continue}
  const distance=nm(p,q)
  if(dt>100||distance>Math.max(.3,.23*dt))return false
  if(previous&&previous.distance>.25&&distance>.25&&dt+previous.dt<=35&&
     Math.min(p[4],q[4])>150){
   const before=rows[i-2]
   const dot=(p[1]-before[1])*(q[1]-p[1])*60**2+(p[2]-before[2])*(q[2]-p[2])*49.5**2
   if(dot<-.5*previous.distance*distance)return false
  }
  previous={distance,dt}
 }
 return true
}
export function coverage(f,world,evidence){
 const flag=evidence.boundary[segmentKey(f)]
 const from=endpoint(f,world,true,flag),to=endpoint(f,world,false,flag)
 const interrupted=from&&to&&(!continuous(f.real)||!continuous(f.sim))
 const complete=!!(from&&to&&!f.stationary&&!interrupted)
 const label=f.stationary?'Stationary':interrupted?'Discontinuous':!complete?'Partial track':
  from==='ZTL'?(to==='ZTL'?'Overflight':'Arrival'):to==='ZTL'?'Departure':from===to?'Local return':'Internal'
 return {from,to,complete,label,category:category(f,evidence.military)}
}
export const defaults=()=>({scope:'complete',groups:Object.keys(categories).filter(k=>k!=='military'&&k!=='local')})
export function matches(c,{scope,groups}){
 return (scope==='all'||c.complete===(scope==='complete'))&&groups.includes(c.category)
}
