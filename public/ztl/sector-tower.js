// Retrospective tower context. A runway match describes geometry only.
import {ends} from './runway-reference.js'
import {validateRunway} from './runway-validation.js'
import {sample} from './sample.js'
import {nm,projection} from './sector-map.js'
import {defaults} from './telemetry.js'
import {stationWeather} from './weather.js'
import {clearWeather} from './sector-rules.js'
import {inService,serviceWindow} from './geography.js'
import {simulateWake} from './wake-sim.js'

const ft=6076.12
const angle=(a,b)=>Math.abs((a-b+540)%360-180)
const normalize=name=>name.replace(/^([1-9])([LRC]?)$/,'0$1$2')
export function towerCatalog(airports){
 const fields=new Map()
 for(const [id,field] of Object.entries(airports)){
  if(!field.tower)continue
  const run=(field.run||[]).map(([a,b,...rest])=>[normalize(a),normalize(b),...rest])
  const axes=[],warnings=[]
  for(const [index,row] of run.entries())for(const side of [0,1]){
   const name=row[side],ref=ends[id+' '+name],other=ends[id+' '+row[1-side]]
   const check=validateRunway({[id]:{run}},id,name,index)
   if(check.status!=='validated')warnings.push(name+' · '+check.status)
   // Reference-only or derived headings may describe an operation, never authorize it.
   if(!ref||!other||ref[0]!==other[0])continue
   const [,y,x,h,offset,ty,tx]=ref
   const [lat,lon]=check.threshold||(offset?[ty,tx]:[y,x])
   if(![lat,lon,other[1],other[2]].every(Number.isFinite))continue
   const heading=h??(360+Math.atan2((other[2]-lon)*Math.cos(lat*Math.PI/180),other[1]-lat)*180/Math.PI)%360
   const length=nm([0,lat,lon],[0,other[1],other[2]])
   if(length>.1)axes.push({name,lat,lon,heading,length,strip:ref[0],validated:check.status==='validated'})
  }
  fields.set(id,{id,axes,warnings,center:[0,...field.p],elevation:field.p[2]})
 }
 return fields
}
export const unsupported=e=>!!(e.issues?.length||e.common==='unsupported'||e.assessment?.classification==='INSUFFICIENT_TELEMETRY'||
 Number.isFinite(e.supported)&&e.duration-e.supported>1e-5)

function windowAround(f,t){
 const path=f.sim
 let lo=0,hi=path.length
 while(lo<hi){const m=(lo+hi)>>1;if(path[m][0]<t-180)lo=m+1;else hi=m}
 const rows=[]
 for(let i=lo;i<path.length&&path[i][0]<=t+180;i++){
  const p=path[i],last=rows.at(-1)
  if(p.breakBefore||last&&!f.sectorModel&&p[0]-last[0]>defaults.maxGap){
   if(p[0]>t)break
   rows.length=0
  }
  rows.push(p)
 }
 return rows
}
function aligned(p,axis,tolerance=.065){
 if(!p||!Number.isFinite(p[5])||angle(p[5],axis.heading)>15)return false
 const {along,cross}=projection(p,axis)
 return Math.abs(cross)<tolerance&&along>=-axis.length&&along<=5
}
// Recognize an ordered turn from downwind through base to final. A single
// heading, a callsign or a same-airport endpoint cannot prove pattern work.
export function operation(f,t,field){
 const rows=windowAround(f,t),z=field.elevation
 const candidates=[]
 const local=rows.filter(p=>(p[3]===null||p[3]>=z-300&&p[3]<z+2500)&&nm(p,field.center)<6)
 for(const axis of field.axes){
  const on=local.filter(p=>aligned(p,axis)&&p[4]>30)
  if(on.length<2)continue
  const near=on.reduce((a,b)=>Math.abs(a[0]-t)<=Math.abs(b[0]-t)?a:b)
  const dist=Math.abs(near[0]-t)
  if(dist>120)continue
  const arrivals=on.filter(p=>p[3]!=null&&projection(p,axis).along>0)
  const strip=on.filter(p=>projection(p,axis).along<=0)
  const touch=strip.find(p=>p[3]===null&&p[0]>(arrivals.at(-1)?.[0]??-Infinity))
  const bottom=strip.filter(p=>p[3]!=null).sort((a,b)=>a[3]-b[3])[0]
  const low=touch||bottom
  const inbound=arrivals.length>=2&&arrivals[0][3]>arrivals.at(-1)[3]
  const climb=low&&local.some(p=>p[0]>low[0]&&p[0]-low[0]<=90&&p[3]!=null&&
   p[3]>=(low[3]??z)+100&&p[4]>40&&angle(p[5],axis.heading)<30&&projection(p,axis).along<projection(low,axis).along)
  let phase='runway aligned'
  if(inbound){
   phase='final'
   if(touch)phase=climb&&!local.some(p=>p[0]>=touch[0]&&p[0]<=touch[0]+90&&p[4]<30)?'touch-and-go':'landing'
   else if(bottom&&bottom[0]>arrivals[0][0]&&bottom[3]-z<=500&&climb)phase='low approach'
  }else if(climb)phase='departure'
  let down,base
  if(inbound)for(const p of local){
   if(p[0]>=arrivals[0][0])break
   if(p[3]==null||p[4]<40)continue
   const {cross,along}=projection(p,axis),a=angle(p[5],axis.heading)
   if(a>150&&Math.abs(cross)>.2&&Math.abs(cross)<3){if(!down||base)down=p;base=null}
   if(down&&a>60&&a<120&&along>0&&Math.abs(cross)<Math.abs(projection(down,axis).cross))base=p
  }
  const pattern=!!base
  const leg=pattern&&t<arrivals[0][0]&&t>=down[0]?(t<base[0]?'downwind':'base'):null
  candidates.push({runway:axis.name,validated:axis.validated,phase,pattern,leg,dist})
 }
 candidates.sort((a,b)=>a.dist-b.dist)
 if(!candidates.length||candidates[1]?.dist===candidates[0].dist)return null
 const {dist,...match}=candidates[0]
 return match
}
export function towerContext(row,pair,posts,fields){
 const e=row.event,points=pair.map(f=>sample(f.sim,e.t))
 if(points.some(p=>!p||p[3]==null||p[3]>6500))return
 const towers=[...new Set(posts.filter(s=>s.endsWith(' Tower')).map(s=>s.split(' ')[0]))]
 const near=[...fields.values()].filter(f=>points.every(p=>p[3]<f.elevation+2500&&nm(p,f.center)<5))
 const field=towers.length===1?near.find(f=>f.id===towers[0]):near.length===1?near[0]:null
 if(!field)return
 const ops=pair.map((f,i)=>{
  const match=operation(f,e.t,field)
  if(match||!unsupported(e))return match
  // A gapped interpolated position can explain the map, never a procedure.
  const p=points[i]
  const near=field.axes.filter(a=>angle(p[5],a.heading)<=25&&Math.abs(projection(p,a).cross)<.06&&
   projection(p,a).along>=0&&projection(p,a).along<2)
  if(near.length!==1)return null
  return {runway:near[0].name,phase:'uncertain alignment',validated:false,pattern:false}
 })
 const context={site:field.id,ops,parallel:false}
 // A low pass or touch-and-go keeps the runway and climb-out in scope.
 // Do not count either as a full-stop landing or grant parallel credit.
 if(ops.some(op=>op?.phase==='touch-and-go'||op?.phase==='low approach'))context.action='protect runway and climb-out'
 else if(ops.some(op=>op?.pattern))context.action='sequence pattern traffic'
 if(!ops.every(Boolean))return context
 const [a,b]=ops.map(op=>field.axes.find(axis=>axis.name===op.runway))
 if(a.strip===b.strip||angle(a.heading,b.heading)>2)return context
 const spacing=Math.min(...[[a,b],[b,a]].map(([x,y])=>Math.abs(projection([0,x.lat,x.lon],y).cross)*ft))
 return {...context,parallel:true,spacingFt:spacing,kind:spacing<2500?'close parallel geometry':'parallel geometry'}
}
// Conservative research subset of same-direction tower operations. This is
// independent of the instrument procedure allowlist in sector-rules.js.
export function towerPermit(row,pair,posts,fields,profile){
 const c=row.tower,e=row.event
 if(!Number.isFinite(c?.spacingFt)||!Number.isFinite(e.duration)||!Number.isFinite(e.minH)||!c?.parallel||!profile.parallel||!profile.towerVisual||!profile.visual||e.start<profile.from||e.end>profile.until||
    !posts.every(p=>p===c.site+' Tower')||unsupported(e)||e.duration<4||row.wake?.applicable||
    !c.ops.every(op=>op.validated&&!op.leg&&['final','landing'].includes(op.phase))||
    ![row.wake?.categoryA,row.wake?.categoryB].every(a=>a?.cwt&&'FGHI'.includes(a.cwt)))return
 const field=fields.get(c.site),axes=c.ops.map(op=>field.axes.find(a=>a.name===op.runway))
 if(c.spacingFt<500||c.spacingFt>=2500||e.minH*ft<500)return
 const times=new Set([e.start,e.t,e.end])
 for(const [i,f] of pair.entries()){
  const scheduled=f.sectorModel&&f.terminal?.events.find(x=>x.id===c.site&&Math.abs(x.at-e.t)<600)
  if(scheduled&&(scheduled.dep||!scheduled.runway||normalize(scheduled.runway)!==axes[i].name||
     f.runwayChecks?.[f.terminal.events.indexOf(scheduled)]?.status!=='validated'))return
  for(const p of f.sim)if(p[0]>e.start&&p[0]<e.end)times.add(p[0])
  if(!(sample(f.sim,e.start)?.[3]>sample(f.sim,e.end)?.[3]))return
 }
 for(let t=e.start;t<e.end;t+=3)times.add(t)
 for(const t of times){
  if(!inService(serviceWindow(['Tower',c.site]),t))return
  const r=pair.map(f=>sample(f.sim,t))
  if(!r.every((p,i)=>p&&Number.isFinite(p[3])&&p[3]>=field.elevation-100&&p[3]<field.elevation+2500&&
    nm(p,field.center)<5&&aligned(p,axes[i],.03)&&!aligned(p,axes[1-i],.03)))return
  if(!clearWeather(stationWeather(c.site,t),Math.max(...r.map(p=>p[3]))-field.elevation))return
  const [a,b]=r.map((p,i)=>({lat:p[1],lon:p[2],baro:p[3],track:p[5],type:pair[i].type,
   phase:'Arrival',runway:axes[i].name}))
  const wake=simulateWake(a,b,{space:row.airspace})
  if(!wake.known||wake.applicable||/missing|incomplete|ambiguous/.test(wake.reason))return
 }
 return {mode:'tower visual parallel',hub:c.site,runways:axes.map(a=>a.name),h:500/ft,tower:true}
}
