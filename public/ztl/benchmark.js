import {minima as limits} from './separation.js'
// Research-only pair geometry. Work in a tangent plane for each overlap of
// two linear ADS-B legs (at most ten seconds). No operational determinations.
export const FT=1852/.3048
const DEG=3440.065*Math.PI/180
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
const cutoffs=[16000,29000,41000,60000],operational=[16000,23000,29000,41000,45000,60000]
export const severity=['Proximity','Close','Under 500 ft']
export function minima(z1,z2,sameApproach,scenario='terminal'){
 return limits(z1,z2,sameApproach,scenario)
}
// Intersection of |p + t*d| < radius and a given time window. Using the
// simultaneous interval avoids combining minima reached at different times.
function interval(x,y,dx,dy,r,lo,hi){
 const a=dx*dx+dy*dy,b=x*dx+y*dy,c=x*x+y*y-r*r
 if(!a)return c<0?[lo,hi]:null
 const disc=b*b-a*c
 if(disc<=0)return null
 const root=Math.sqrt(disc)
 lo=Math.max(lo,(-b-root)/a);hi=Math.min(hi,(-b+root)/a)
 return hi>lo?[lo,hi]:null
}
function closest(dot,sq,a,b){return sq?clamp(-dot/sq,a,b):a}
export function geometry(x,y,z,dx,dy,dz,lo,hi,h,v){
 const vertical=interval(z,0,dz,0,v,lo,hi)
 if(!vertical)return
 const window=interval(x,y,dx,dy,h,...vertical)
 if(!window)return
 const [a,b]=window,hor=t=>Math.hypot(x+dx*t,y+dy*t),vert=t=>Math.abs(z+dz*t)
 const H=x*dx+y*dy,D=dx*dx+dy*dy
 const th=closest(H,D,a,b),tv=closest(z*dz,dz*dz,a,b)
 const t=closest(H+z*dz/FT**2,D+(dz/FT)**2,a,b)
 const horizontal=hor(t),verticalFt=vert(t),slant=Math.hypot(horizontal*FT,verticalFt)
 const close=interval(z,0,dz,0,500,a,b)
 const rank=slant<500?2:close&&interval(x,y,dx,dy,1,...close)?1:0
 return {start:a,end:b,duration:b-a,rank,minH:hor(th),minV:vert(tv),th,tv,t,horizontal,verticalFt,slant}
}
function terminal(f,airports,y,x){
 for(const endpoint of [f.origin,f.dest]){
  const a=airports[endpoint?.[0]]
  if(a?.app&&Math.hypot((a.p[0]-y)*DEG,(a.p[1]-x)*DEG*Math.cos(y*Math.PI/180))<=40)return a.app
 }
}
export function record(events,latest,e,continuous=false){
 if(continuous)e.ids.sort((a,b)=>a-b)
 const k=e.ids.join('/'),prev=latest.get(k)
 if(!prev||e.start-prev.end>(continuous?1e-8:90)){
  events.push(e);latest.set(k,e);return
 }
 if(continuous){
  prev.parts.push(...e.parts)
  prev.duration=Math.max(prev.end,e.end)-prev.start
 }else prev.duration+=e.duration
 prev.end=Math.max(prev.end,e.end)
 prev.rank=Math.max(prev.rank,e.rank)
 if(e.minH<prev.minH){prev.minH=e.minH;prev.th=e.th}
 if(e.minV<prev.minV){prev.minV=e.minV;prev.tv=e.tv}
 if(e.slant<prev.slant){
  for(const key of ['t','horizontal','verticalFt','slant','context','h','v','gap','site'])prev[key]=e[key]
  if('sector' in e)prev.sector=e.sector
 }
}
export function compare(a,b,from,to,airports,scenario,emit){
 const y1=a.y+a.dy*(from-a.t),y2=b.y+b.dy*(from-b.t)
 const x1=a.x+a.dx*(from-a.t),x2=b.x+b.dx*(from-b.t)
 const z1=a.z+a.dz*(from-a.t),z2=b.z+b.dz*(from-b.t)
 const span=to-from,z=z1-z2,dz=a.dz-b.dz
 const extended=scenario==='extended',policy=scenario?.resolve
 if(Math.abs(z)>=(extended||policy?5000:2000)+Math.abs(dz*span))return
 const lon=DEG*Math.cos((y1+y2)*Math.PI/360)
 const x=(x1-x2)*lon,y=(y1-y2)*DEG,dx=(a.dx-b.dx)*lon,dy=(a.dy-b.dy)*DEG
 const r=extended?12:policy||scenario?.startsWith('guard')||Math.max(a.top,b.top)>=60000?10:5
 if(Math.abs(x)>r+Math.abs(dx*span)||Math.abs(y)>r+Math.abs(dy*span))return
 const splits=[0,span]
 for(const limit of extended||policy||scenario==='common'?operational:cutoffs){
  const l=(limit-z1)/a.dz,m=(limit-z2)/b.dz
  if(l>0&&l<span)splits.push(l)
  if(m>0&&m<span)splits.push(m)
 }
 const frame=policy?scenario.boundaries(a,b,from,to,splits):undefined
 splits.sort((u,v)=>u-v)
 for(let i=1;i<splits.length;i++){
  const lo=splits[i-1],hi=splits[i],mid=(lo+hi)/2
  if(hi<=lo)continue
  const za=z1+a.dz*mid,zb=z2+b.dz*mid
  let site=''
  if(Math.max(za,zb)<=16000&&['terminal','nonrvsm'].includes(scenario)){
   const app=terminal(a.f,airports,y1+a.dy*mid,x1+a.dx*mid)
   if(app&&app===terminal(b.f,airports,y2+b.dy*mid,x2+b.dx*mid))site=app
  }
  const rule=policy?policy(a,b,from+mid,za,zb,scenario.planning,frame):extended?{h:12,v:5000,context:'Evidence search'}:minima(za,zb,!!site,scenario)
  const e=geometry(x,y,z,dx,dy,dz,lo,hi,rule.h,rule.v)
  if(!e)continue
  for(const k of ['start','end','t','th','tv'])e[k]+=from
  emit({...e,...rule,site,ids:[Math.min(a.f.id,b.f.id),Math.max(a.f.id,b.f.id)],gap:Math.max(a.gap,b.gap)})
 }
}

export function cohort(flights){
 const matched=[]
 for(const {id,hex,call,type,real,legacy,sim,stationary,origin,dest,benchmarkEnd} of flights){
  if(stationary||!real[0].every((v,i)=>v===sim[0][i]))continue
  const end=Math.min(real.at(-1)[0],sim.at(-1)[0],benchmarkEnd??86400,86400)
  if(end<=real[0][0])continue
  matched.push({id,hex,call,type,real,legacy,sim,origin,dest,start:real[0][0],end})
 }
 return matched
}
export function piece(f,p,q,t,end){
 const gap=q[0]-p[0],dy=(q[1]-p[1])/gap,dx=(q[2]-p[2])/gap,dz=(q[3]-p[3])/gap
 const y=p[1]+dy*(t-p[0]),x=p[2]+dx*(t-p[0]),z=p[3]+dz*(t-p[0])
 const h=end-t
 const ds=Number.isFinite(p[4])&&Number.isFinite(q[4])?(q[4]-p[4])/gap:NaN
 return {f,t,end,y,x,z,dy,dx,dz,gap,speed:p[4]+ds*(t-p[0]),ds,south:Math.min(y,y+dy*h),north:Math.max(y,y+dy*h),
 west:Math.min(x,x+dx*h),east:Math.max(x,x+dx*h),top:Math.max(z,z+dz*h),bottom:Math.min(z,z+dz*h)}
}
function scanBin(legs,airports,scenario,emit,focus){
 legs.sort((a,b)=>a.south-b.south)
 const extended=scenario==='extended',policy=scenario?.resolve
 const high=extended||policy||scenario?.startsWith('guard')||legs.some(a=>a.top>=60000),latPad=high?.21:.085,lonPad=high?.26:.11,pad=extended||policy?5000:2000
 // Pad for Atlanta Center's latitude range (31–38 degrees).
 for(let i=0;i<legs.length;i++){
  const a=legs[i]
  for(let j=i+1;j<legs.length;j++){
   const b=legs[j]
   if(b.south>a.north+latPad)break
   if(focus!=null&&a.f.id!==focus&&b.f.id!==focus)continue
   if(a.east+lonPad<b.west||b.east+lonPad<a.west||a.top+pad<=b.bottom||b.top+pad<=a.bottom||a.f.hex===b.f.hex)continue
   const from=Math.max(a.t,b.t),to=Math.min(a.end,b.end)
   if(from<to)compare(a,b,from,to,airports,scenario,emit)
  }
 }
}
export async function evaluate(entries,key,airports,{scenario='terminal',floor=0,progress,stop,focus,continuous=['common','extended','guard'].includes(scenario)}={}){
 const tracks=entries.map(f=>({f,path:f[key],i:1})).sort((a,b)=>a.f.start-b.f.start)
 const events=[],latest=new Map(),active=new Set()
 let seconds=0,next=0,last=performance.now()
 const first=Math.floor((tracks[0]?.f.start||0)/10)*10,lastTime=entries.reduce((n,f)=>Math.max(n,f.end),0)
 for(let t=first;t<lastTime;t+=10){
  if(stop?.())return
  if(progress&&performance.now()-last>10){
   await progress(t/lastTime);last=performance.now()
  }
  while(next<tracks.length&&tracks[next].f.start<t+10)active.add(tracks[next++])
  const legs=[]
  for(const state of active){
   const {f,path}=state
   if(f.end<=t){active.delete(state);continue}
   while(state.i<path.length&&path[state.i][0]<=t)state.i++
   for(let i=state.i;i<path.length&&path[i-1][0]<t+10;i++){
    const p=path[i-1],q=path[i]
    if(p[3]==null||q[3]==null||Math.max(p[3],q[3])<floor)continue
    let start=Math.max(f.start,t,p[0]),end=Math.min(f.end,t+10,q[0])
    if(Math.min(p[3],q[3])<floor){
     const crossing=p[0]+(floor-p[3])*(q[0]-p[0])/(q[3]-p[3])
     if(p[3]<floor)start=Math.max(start,crossing)
     else end=Math.min(end,crossing)
    }
    if(end<=start)continue
    seconds+=end-start
    legs.push(piece(f,p,q,start,end))
   }
  }
  const hits=[]
  scanBin(legs,airports,scenario,e=>hits.push(e),focus)
  hits.sort((a,b)=>a.start-b.start)
  for(const e of hits){
   // The same endpoint can differ by a few floating-point ULPs.
   if(continuous&&e.end-e.start<=1e-8)continue
   if(continuous)e.parts=[{...e}]
   record(events,latest,e,continuous)
  }
 }
 events.sort((a,b)=>b.rank-a.rank||a.slant-b.slant)
 return {events,seconds,levels:severity.map((_,i)=>events.filter(e=>e.rank===i).length)}
}

// The supplementary archive file contains intermediate positions only.
// Never overwrite a recorded endpoint, flight identity or simulator input.
export function enrich(entries,extra,offset=0){
 return entries.map(f=>{
  const rows=extra[f.id-offset]
  if(!rows)throw Error('Observation dataset does not match this replay.')
  if(!rows.length)return f
  const real=[]
  let j=0
  for(const p of f.real){
   while(j<rows.length&&rows[j][0]<p[0]){
    if(!real.length||rows[j][0]<=real.at(-1)[0])throw Error('Observation time mismatch.')
    real.push(rows[j++])
   }
   real.push(p)
  }
  if(j!==rows.length)throw Error('Observations outside replay window.')
  return {...f,real}
 })
}
