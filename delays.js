import {minima} from './public/ztl/separation.js'
// Screen a whole range of downstream retimings at once. If our original
// position at u meets a neighbor at t, delaying that point by t-u seconds
// would bring the aircraft together. An insertion after u is unaffected.
// This is advisory. The independent verifier still tests the actual path.
import {sample,pos} from './public/ztl/sample.js'
import {distance} from './public/engine.js'
const cell=(p,surface)=>[Math.floor(p[1]*(surface?2100:5)),Math.floor(p[2]*(surface?1600:4))]
const key=(i,j)=>i*1000000+j
function ranges(values){
 const out=[]
 for(const d of values){
  if(out.length&&out.at(-1)[1]===d-1)out.at(-1)[1]=d
  else out.push([d,d])
 }
 return out
}
function risks(e,w,i,earliest,maxShift){
 const f=w.flights[e.ids[i]],start=Math.max(Math.ceil(f.sim[0][0]),Math.ceil(e.t+earliest)),end=Math.floor(f.sim.at(-1)[0])
 const grid=[new Map(),new Map()]
 const external=[],paired=[],stationary=new Map()
 for(let t=start;t<=end;t++){
  const p=sample(f.sim,t),ground=p[3]==null
  const [x,y]=cell(p,ground),box=grid[+ground]
  const point=pos(p)
  point.t=t
  // Expand our positions by one cell so each neighbor needs only one lookup.
  for(let a=x-1;a<=x+1;a++)for(let b=y-1;b<=y+1;b++){
   const k=key(a,b)
   if(!box.has(k))box.set(k,[])
   box.get(k).push(point)
  }
 }
 for(const other of w.flights){
  if(other.hex===f.hex)continue
  const first=Math.max(start,Math.ceil(other.sim[0][0])),last=Math.min(end+maxShift,Math.floor(other.sim.at(-1)[0]))
  if(first>last)continue
  const partner=e.ids.includes(other.id)
  const hits=partner?paired:external
  const ref=partner?1-i:'T'+other.id
  for(let t=first;t<=last;t++){
   const p=sample(other.sim,t),ground=p[3]==null
   const [x,y]=cell(p,ground),near=grid[+ground].get(key(x,y))
   if(!near)continue
   for(const q of near){
    const d=t-q.t
    if(d<0)break
    if(d>maxShift)continue
    const limit=ground?{h:.025}:minima(q.alt,p[3],false,'guard')
    if(!ground&&Math.abs(q.alt-p[3])>=limit.v)continue
    if(distance(q,pos(p))>=limit.h)continue
    const hit={source:q.t-e.t,at:t-e.t,ref,type:other.type,point:[+p[1].toFixed(5),+p[2].toFixed(5),p[3]==null?null:Math.round(p[3])]}
    if(d>0&&(!hits[d]||hits[d].source<hit.source))hits[d]=hit
    if(ground&&q.t<=e.t){
     const held=stationary.get(hit.source)
     if(!held||hit.at<held.at)stationary.set(hit.source,hit)
    }
   }
  }
 }
 return {paired,external,stationary}
}
export function shiftedTraffic(e,w,i,result,limits){
 const releases=result.releaseDelaySec||[],stops=result.stopOptions||[]
 const shifts=[...releases,...stops.flatMap(r=>r.soloDelaySec)]
 if(!shifts.length){
  result.soloHoldSummary='No positive solo stop or release delay identified within 900 s.'
  return
 }
 const start=Math.min(...stops.map(s=>s.startSecRange[0]),releases.length?limits.release.at:Infinity)
 const {external,paired,stationary}=risks(e,w,i,start,Math.max(...shifts.map(r=>r[1])))
 function evaluate(from,to,options){
  const possible=[],examples=[]
  for(const [a,b] of options)for(let d=a;d<=b;d++){
   const hit=[external[d],paired[d]].find(v=>v&&v.source>=to)
   if(hit){
    if(d===a||d===b)examples.push([d,hit.at,hit.ref,'shifted',hit.type,hit.point])
    continue
   }
   // Choose an integer start that also clears the hold location. A fractional
   // release time is sampled approximately and flagged for exact rechecking.
   let ok=false,blocking
   for(let s=Math.ceil(to);s>=Math.ceil(from);s--){
    const hold=stationary.get(s)
    if(hold&&hold.at<=s+d){blocking=hold;continue}
    if([external[d],paired[d]].some(v=>v&&v.source>=s))continue
    ok=true;break
   }
   if(ok)possible.push(d)
   else if(blocking&&(d===a||d===b))examples.push([d,blocking.at,blocking.ref,'stationary',blocking.type,blocking.point])
  }
  return {afterTrafficSec:ranges(possible),exampleBlocks:examples}
 }
 if(releases.length)result.releaseTraffic=evaluate(limits.release.at,limits.release.at,releases)
 for(const stop of stops)if(stop.soloDelaySec.length){
  Object.assign(stop,evaluate(...stop.startSecRange,stop.soloDelaySec))
 }
 if(!result.releaseTraffic?.afterTrafficSec.length&&!stops.some(s=>s.afterTrafficSec?.length)){
  result.soloHoldSummary='No tested solo stop or release delay avoided predicted traffic. Consider a timing-neutral change if feasible.'
 }
}
