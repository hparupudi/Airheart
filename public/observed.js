import {distance,course,move,norm} from './engine.js'
export const MAX_GAP=120
const pos=row=>({lat:row[1],lon:row[2]})
export function recorded(record,t){
  const a=record.points
  if(t<a[0][0])return {status:'Before takeoff'}
  if(t>a.at(-1)[0])return {status:'Landed'}
  let lo=0,hi=a.length-1
  while(hi-lo>1){
    const mid=(lo+hi)>>1
    if(a[mid][0]<=t)lo=mid
    else hi=mid
  }
  const p=a[lo],q=a[hi],dt=q[0]-p[0],w=(t-p[0])/dt
  if(dt>MAX_GAP&&w>0&&w<1)return {status:'Coverage gap',gap:dt}
  const u=pos(p),v=pos(q),nm=distance(u,v),bearing=course(u,v)
  const interp=i=>w===0?p[i]:w===1?q[i]:p[i]==null||q[i]==null?null:p[i]+(q[i]-p[i])*w
  const gs=interp(4)??(dt<=MAX_GAP?nm*3600/dt:null)
  const track=p[5]!=null&&q[5]!=null?norm(p[5]+w*(norm(q[5]-p[5]+180)-180)):bearing
  return {...(w===0?u:w===1?v:move(u,bearing,nm*w)),alt:interp(3),gs,track,status:'Airborne',span:dt}
}
export function compare(flights,records,t){
  const rows=flights.map(f=>{
    const record=records[f.id],obs=recorded(record,t)
    const valid=!f.arrived&&!f.stationary&&obs.status==='Airborne'
    return {id:f.id,call:f.call,obs,
      nm:valid?distance(f,obs):null,alt:valid&&obs.alt!=null?f.alt-obs.alt:null,
      speed:valid&&Number.isFinite(f.gs)&&obs.gs!=null?f.gs-obs.gs:null,
      arrivalSeconds:f.arrived?f.arrived-(record.arrival[0]+record.arrival[1])/2:null}
  })
  const mean=k=>{
    const xs=rows.flatMap(r=>r[k]==null?[]:[Math.abs(r[k])])
    return xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null
  }
  return {rows,paired:rows.filter(r=>r.nm!=null).length,airborne:rows.filter(r=>r.obs.status==='Airborne').length,
    gaps:rows.filter(r=>r.obs.status==='Coverage gap').length,landed:rows.filter(r=>r.obs.status==='Landed').length,
    meanNM:mean('nm'),meanAltitude:mean('alt'),meanSpeed:mean('speed'),meanArrivalSeconds:mean('arrivalSeconds')}
}
