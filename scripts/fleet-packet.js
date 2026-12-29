import {compare,piece} from '../public/ztl/benchmark.js'
import {context,candidate,noHarm} from '../public/ztl/fleet-review.js'
import {centerContext} from '../artcc-retrieval.js'
import {artccWindows,inWindows} from '../public/ztl/artcc.js'

// Project only the subject pair for the menu. Final validation is independent
// of these rounded hints, using the current full population at both floors.
function exposure(f,a,g,b,airports,policy){
 let seconds=0
 for(let i=1,j=1;i<a.length&&j<b.length;){
  const p=a[i-1],q=a[i],r=b[j-1],s=b[j]
  const end=Math.min(q[0],s[0])
  if(p[3]!=null&&q[3]!=null&&r[3]!=null&&s[3]!=null){
   for(let t=Math.max(p[0],r[0]);t<end;){
    const next=Math.min(end,(Math.floor(t/10)+1)*10)
    compare(piece(f,p,q,t,next),piece(g,r,s,t,next),t,next,airports,policy??'terminal',e=>seconds+=e.duration)
    t=next
   }
  }
  if(q[0]<=end)i++
  if(s[0]<=end)j++
 }
 return Math.ceil(seconds*10)/10
}
export function packet(e,flights,airports,index,prior){
 const {aircraft,options,limits}=context(e,flights,index.legacy?'legacy':true)
 const baseline=new Map()
 const menu=[]
 for(const [i,o] of options.entries()){
  const trial=candidate(e,o,flights)
  if(!trial)continue
  const {f,path}=trial,g=flights[e.ids[1-o.aircraft]]
  const seconds=exposure(f,path,g,g.sim,airports,index.policy)
  let risk=seconds?null:!noHarm(prior[f.id],index.scan(f,path),e)
  if(!index.legacy&&risk===false){
   // Conservative planning-buffer hint, recomputed independently by verify.
   const scan=rows=>index.scan(f,rows,-Infinity,index.policy?.guard??'guard',true)
   if(!baseline.has(f))baseline.set(f,scan(f.sim))
   risk=!noHarm(baseline.get(f),scan(path),e)
  }
  const kind=o.stepFt?'step':o.retimeSec?'retime':o.shiftSeconds?'release':o.slowPct?'pace':'altitude'
  menu.push([i,o.aircraft,kind,o.stepFt||o.retimeSec||o.shiftSeconds||o.slowPct||o.offsetFt,
   seconds,Math.round(path.at(-1)[0]-f.sim.at(-1)[0]),risk])
 }
 if(!index.legacy){
  // Preserve option IDs. Rank zero-exposure options without warning flags
  // first and prefer less disruption within each maneuver family.
  menu.sort((a,b)=>a[4]-b[4]||Number(a[6])-Number(b[6])||Math.abs(a[5])-Math.abs(b[5])||
   (a[2]===b[2]?Math.abs(a[3])-Math.abs(b[3]):a[2].localeCompare(b[2])))
  if(menu.length>32)menu.length=32
 }
 // Model sees only anonymous, rounded simulation states. Preserve null gaps.
 for(const a of aircraft)a.states=a.states.map(p=>p?.map((v,i)=>+v.toFixed(i===1||i===2?5:1))??null)
 return {aircraft,limits,menu,...(index.policy?{separation:index.policy.describe(e)}:{})}
}

// Window boundaries are geography hints only. They are not verified handoffs.
export function groundedPacket(item,e,flights,airports){
 const windows=e.ids.map(id=>artccWindows(flights[id],flights[id].sim,airports))
 const boundary=windows.some(a=>a.some(w=>Math.abs(w.enter-e.t)<120||Math.abs(w.exit-e.t)<120))
 return {...item,artcc:centerContext({...item,boundary,spanSec:e.end-e.start,horizontal:e.horizontal,
  slantFt:e.slant},{compact:true})}
}
export function centerPair(e,flights,airports){
 return e.ids.every(id=>inWindows(artccWindows(flights[id],flights[id].sim,airports),e.t))
}
