import {sample} from './sample.js'
// Sensitivity parameters in NM, seconds, feet and knots. No FAA credit.
export const defaults={maxGap:30,positionNM:.05,altitudeFt:50,incrementFt:25,clockSec:.5,
 driftKt:20,driftFpm:300,maxKt:900,maxFpm:12000}
export function parameters(input={}){
 const settings={...defaults,...input}
 if(Object.values(settings).some(x=>!Number.isFinite(x)||x<0))throw Error('Invalid uncertainty parameter')
 return settings
}
const point=p=>p?.length>=6&&p.slice(0,6).every(Number.isFinite)&&Math.abs(p[1])<=90&&Math.abs(p[2])<=180&&p[4]>=0
export function observation(path,t,o=defaults,markers=[],source='archive',accuracy={}){
 let l=0,r=path.length
 while(l<r){const m=(l+r)>>1;if(path[m][0]<t)l=m+1;else r=m}
 const b=path[l],exact=b?.[0]===t,a=exact?b:path[l-1]
 const gap=b&&a?b[0]-a[0]:null,age=gap==null?null:Math.min(t-a[0],b[0]-t)
 const meta={source,measured:exact&&source!=='model',interpolated:!exact,from:a?.[0]??null,to:b?.[0]??null,gap,age}
 const bad=reason=>({...meta,valid:false,reason,p:null})
 if(!a||!b||!Number.isFinite(t))return bad('outside track')
 if(!point(a)||!point(b))return bad('invalid position or altitude')
 if(!Number.isFinite(gap)||gap<0||!exact&&(gap===0||b.breakBefore))return bad('discontinuous track')
 if(source!=='model'&&markers.some(m=>m[0]>=a[0]&&m[0]<=b[0])||path[l+1]?.[0]===b[0]||!exact&&path[l-2]?.[0]===a[0])return bad('ambiguous report')
 // A model vertex interval defines the trajectory. Receiver limits and
 // reported accuracy belong only to original-world observation support.
 if(source==='model'){
  const p=exact?b:sample(path,t)
  if(!point(p))return bad('invalid model interpolation')
  return {...meta,valid:true,p,rate:gap?(b[3]-a[3])*60/gap:null,qualityKnown:true,nm:0,ft:0}
 }
 if(gap>o.maxGap)return bad('gap')
 const nm=Math.hypot(a[1]-b[1],(a[2]-b[2])*Math.cos((a[1]+b[1])*Math.PI/360))*60
 if(!exact&&(gap<=0||nm*3600>gap*o.maxKt||Math.abs(a[3]-b[3])*60>gap*o.maxFpm))return bad('jump')
 const p=exact?b:sample(path,t),rate=gap?(b[3]-a[3])*60/gap:null
 const known=Number.isFinite(accuracy.nm)&&accuracy.nm>=0
 return {...meta,valid:true,p,rate,qualityKnown:known,
  nm:(known?accuracy.nm:o.positionNM)+(o.clockSec*p[4]+age*o.driftKt)/3600,
  ft:o.altitudeFt+o.incrementFt/2+(o.clockSec*Math.abs(rate??o.driftFpm)+age*o.driftFpm)/60}
}
