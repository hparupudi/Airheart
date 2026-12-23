import {minima} from './public/ztl/separation.js'
import {legacyOnly} from './public/ztl/scope.js'
import {shiftedTraffic} from './delays.js'
// Analytical guidance for the model, not a clearance or a substitute for screen().
// Ranges only cover the stated constraints. Joint plans still require full replay.
import {sample,pos} from './public/ztl/sample.js'
import {distance} from './public/engine.js'
import {gaps} from './planning.js'
const endOf=(ranges,t)=>ranges.find(([a,b])=>a<=t&&t<=b)
function airGuide(f,other,e,l){
 const span=e.end-e.t,window=endOf(l.profileRanges,0)
 if(!window||window[0]>=0||window[1]<=span)return {profile:'No continuous baseline time band extending before onset and after encounter'}
 const starts=l.roleStartRanges.map(([a,b])=>[Math.max(window[0],a),Math.min(-1,b)]).filter(([a,b])=>a<=b)
 if(!starts.length)return {profile:'No matching start under this controller'}
 const [a,b]=starts.at(-1),start=Math.max(a,Math.min(b,-180)),end=Math.min(window[1],span+180)
 const at=t=>sample(f.sim,e.t+t)[3]
 const z0=at(0),z1=at(span)
 const timing={startSec:start,durationSec:end-start,minDurationForThisStart:span-start+1}
 const rates=l.baselineVerticalRateViolations.filter(([x,y])=>x<end&&y>start)
 const result={...timing,baselineExcessRateIntervals:rates.length}
 if(rates.length)result.horizontalOnlyWarning='Speed or turn alone preserves excessive baseline vertical rates'
 if(span>0&&Math.abs(z1-z0)>48*span){
  result.levelWarning='Average rate through encounter already exceeds the limit, even with a constant offset'
  return result
 }
 // For level=true the planner interpolates linearly from the start altitude
 // to the offset at onset, through the encounter, and back to the exit.
 const from=at(start),to=at(end)
 const min=Math.ceil(Math.max(5000-Math.min(z0,z1),from+48*start-z0,to-48*(end-span)-z1))
 const max=Math.floor(Math.min(45000-Math.max(z0,z1),from-48*start-z0,to+48*(end-span)-z1))
 if(min>max){result.levelWarning='No level offset fits these rate bounds';return result}
 result.levelOffsetRateBandFt=[min,max]
 let above=min,below=max
 for(let t=start;t<=end;t++){
  const q=sample(other.sim,e.t+t),p=sample(f.sim,e.t+t)
  if(!q||q[3]==null||distance(pos(p),pos(q))>=minima(p[3],q[3],false,'guard').h)continue
  const scale=t<0?(t-start)/(-start):t>span?(end-t)/(end-span):1
  const base=t<0?from+scale*(z0-from):t>span?to+scale*(z1-to):span?z0+(z1-z0)*t/span:z0
  const sep=minima(base+scale*max,q[3],false,'guard').v
  if(!scale){
   if(base<q[3]+sep)above=max+1
   if(base>q[3]-sep)below=min-1
  }else{
   above=Math.max(above,Math.ceil((q[3]+sep-base)/scale))
   below=Math.min(below,Math.floor((q[3]-sep-base)/scale))
  }
 }
 result.levelOffsetWithOriginalPairOnlyFt=[]
 if(below>=min)result.levelOffsetWithOriginalPairOnlyFt.push([min,below])
 if(above<=max)result.levelOffsetWithOriginalPairOnlyFt.push([above,max])
 return result
}
function surfaceGuide(e,l,slots,book){
 const span=e.end-e.t,result={}
 const shiftEnd=Math.min(l.maxDelayBeforeNextSegmentOrMidnightSec,900)
 // A stop ahead of onset shifts every later slot, including a destination
 // landing if this segment also contains one.
 function openings(start){
  if(start==null||start>0||l.noShiftBeforeSec!=null&&l.noShiftBeforeSec>start||shiftEnd<1)return []
  let available=[[1,shiftEnd]]
  for(const r of slots){
   if(r.clearanceSec<start)continue
   if(!book[r.strip])return []
   const other=book[r.strip].slice()
   const index=other.indexOf(r.slotSec)
   if(index<0)return []
   other.splice(index,1)
   available=available.flatMap(([a,b])=>gaps(other,r.slotSec,a,b))
  }
  return available
 }
 if(l.noShiftBeforeSec>0)result.warning='Later reserved maneuver blocks any downstream retiming starting before this encounter.'
 if(e.kind==='Ground'||e.kind==='Tower'){
  result.stopOptions=l.stopsBeforeConflict.map(([a,b])=>({startSecRange:[a,b],soloDelaySec:openings(a)}))
  const release=l.release
  result.releaseDelaySec=release?.speedEligible&&!release.overlap?openings(release.at):[]
  if(e.kind==='Ground'){
   const interval=endOf(l.taxiRanges,0)
   if(interval&&l.maxSymmetricTaxiShiftSec>0){
    const [a,b]=interval,role=l.roleStartRanges.map(([x,y])=>Math.max(a,x)<=Math.min(-1,y)?Math.max(a,x):0).filter(x=>x<0)
    if(role.length){
     const start=Math.min(...role)
     result.taxiReturnTiming={startSec:start,durationSec:b-start,maxAbsDelaySecFromTiming:Math.max(0,Math.ceil(Math.min(-start,b-span)/1.5)-1)}
    }
   }
  }
 }
 if(e.kind==='Tower'&&slots.some(r=>r.operation.startsWith('Cleared to land')))result.arrival='Release is for departures. For a climbing circuit use the arrival slot shift as durationSec, starting before touchdown.'
 return result
}
export function guide(e,w,b){
 legacyOnly(w)
 const pair=e.ids.map(id=>w.flights[id])
 return pair.map((f,i)=>{
  const l=b.limits[i],slots=b.runways.pairSlots.filter(r=>r.aircraft===i)
  const readiness=e.type==='air'?airGuide(f,pair[1-i],e,l):surfaceGuide(e,l,slots,b.runways.byStrip)
  if(e.type!=='air')shiftedTraffic(e,w,i,readiness,l)
  return {aircraft:i,spanSec:e.end-e.t,affectedSlots:slots.map(r=>[r.strip,r.slotSec,r.soloSlotShiftSec]),...readiness}
 })
}
