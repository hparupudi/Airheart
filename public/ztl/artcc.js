import {geography} from './geography.js'
import {sample} from './sample.js'
import {evaluate} from './benchmark.js'

// Atlanta geography assigns Tower/TRACON only at or below this handoff.
// Above it, ZTL ARTCC is the modeled owner. Chart sectors also use floors
// at 0, 11,000, 13,000, 24,000, 30,000 and 35,000 ft.
export const ARTCC_HANDOFF_FT=16000
export const ARTCC_FLOORS_FT=[0,11000,13000,16000,24000,30000,35000]

const airborne=p=>p&&p[3]!=null
const ztl=site=>site?.[0]==='ARTCC'&&String(site[1]||'').startsWith('ZTL')

export function artccManaged(f,p,airports){
 if(!airborne(p))return false
 return ztl(geography(f,p,airports))
}

function lerpTime(a,b,z){
 if(a[3]==null||b[3]==null||a[3]===b[3])return (a[0]+b[0])/2
 return a[0]+(z-a[3])*(b[0]-a[0])/(b[3]-a[3])
}

function crossing(prev,p,entering){
 if(!airborne(prev)||!airborne(p))return entering?p[0]:prev[0]
 const lo=Math.min(prev[3],p[3]),hi=Math.max(prev[3],p[3])
 if(lo<=ARTCC_HANDOFF_FT&&hi>ARTCC_HANDOFF_FT)return lerpTime(prev,p,ARTCC_HANDOFF_FT)
 return (prev[0]+p[0])/2
}

export function artccWindows(f,path,airports){
 if(!path?.length)return []
 const windows=[]
 let open=null
 for(let i=0;i<path.length;i++){
  const p=path[i],prev=path[i-1],managed=artccManaged(f,p,airports)
  if(managed&&!open){
   const enter=i?crossing(prev,p,true):p[0]
   const at=sample(path,enter)
   open={enter,enterAlt:at?.[3]??p[3],exit:p[0],exitAlt:p[3]}
  }else if(managed&&open){
   open.exit=p[0];open.exitAlt=p[3]
  }else if(!managed&&open){
   const exit=crossing(prev,p,false)
   const at=sample(path,exit)
   open.exit=exit;open.exitAlt=at?.[3]??prev[3]
   if(open.exit>open.enter)windows.push(open)
   open=null
  }
 }
 if(open&&open.exit>=open.enter)windows.push(open)
 return windows
}

export function inWindows(windows,t){
 return !!windows?.some(w=>w.enter<=t&&t<=w.exit)
}

export function inArtcc(f,t,key='sim'){
 return inWindows(f?.artcc?.[key],t)
}

export function clipInterval(path,start,end){
 if(!path?.length||!(end>start))return []
 const out=[]
 const enter=sample(path,start)
 if(enter)out.push(enter)
 for(const p of path)if(p[0]>start&&p[0]<end)out.push(p)
 const exit=sample(path,end)
 if(exit&&(!out.length||out.at(-1)[0]!==exit[0]))out.push(exit)
 return out
}

export function clipPath(path,windows){
 if(!path?.length||!windows?.length)return []
 const out=[]
 for(const w of windows){
  const piece=clipInterval(path,w.enter,w.exit)
  for(const p of piece)if(!out.length||out.at(-1)[0]!==p[0])out.push(p)
 }
 return out
}

export function outsideIntervals(path,windows){
 if(!path?.length)return []
 const start=path[0][0],end=path.at(-1)[0]
 if(!(end>start))return []
 if(!windows?.length)return [[start,end]]
 const cuts=[]
 let cursor=start
 for(const w of windows){
  if(w.exit<=start||w.enter>=end)continue
  const enter=Math.max(start,w.enter),exit=Math.min(end,w.exit)
  if(enter>cursor)cuts.push([cursor,enter])
  cursor=Math.max(cursor,exit)
 }
 if(end>cursor)cuts.push([cursor,end])
 return cuts.filter(([a,b])=>b>a)
}

export function describeWindows(windows){
 if(!windows?.length)return 'No ZTL ARTCC interval'
 return windows.map(w=>
  clockSafe(w.enter)+'–'+clockSafe(w.exit)+' UTC · '+
  Math.round(w.enterAlt)+'–'+Math.round(w.exitAlt)+' ft'
 ).join(' · ')
}
const clockSafe=t=>new Date(Math.floor(t)*1000).toISOString().slice(11,19)

export function annotateArtcc(world){
 const {flights,airports}=world
 for(const f of flights){
  f.artcc={
   real:artccWindows(f,f.real,airports),
   sim:artccWindows(f,f.sim,airports)
  }
 }
}

function pushSpan(spans,span,path,extra){
 if(path.length>=2)spans.push({...span,path,...extra})
}

export function clipArtccDisplay(world){
 annotateArtcc(world)
 const {display,flights}=world
 for(const leg of display.legs){
  for(const key of ['real','sim']){
   const side=leg.side[key],spans=[]
   for(const span of side.spans){
    const part=span.id!=null?flights[span.id]:leg.parts[0]
    const windows=part?.artcc?.[key]||[]
    for(const w of windows){
     pushSpan(spans,span,clipPath(span.path,[w]),{artcc:w})
    }
    for(const [start,end] of outsideIntervals(span.path,windows)){
     pushSpan(spans,span,clipInterval(span.path,start,end),{outside:true})
    }
   }
   side.spans=spans
   side.windows=leg.parts.flatMap(p=>p.artcc[key])
   side.notes=[...new Set([...side.notes.filter(n=>!n.startsWith('ZTL ARTCC')),
    side.windows.length?'ZTL ARTCC '+describeWindows(side.windows):'Outside ZTL ARTCC'])]
  }
 }
 const buckets=Array.from({length:1440},()=>[])
 for(const leg of display.legs){
  const spans=[...leg.side.real.spans,...leg.side.sim.spans].filter(s=>!s.outside)
  if(!spans.length)continue
  const start=Math.min(...spans.map(s=>s.path[0][0])),end=Math.max(...spans.map(s=>s.path.at(-1)[0]))
  for(let i=Math.floor(start/60);i<=Math.min(1439,Math.floor(end/60));i++)buckets[i].push(leg)
 }
 display.buckets=buckets
 return display
}

const terminalKinds=new Set(['Tower','Ground','TRACON','Taxi','Runway','Advisory','Hold','Procedure'])
export function enrouteRow(row,flights,key='sim'){
 const ids=row.participants||row.decision?.ids||[row[1]]
 const t=Number.isFinite(row.at)?row.at:row[0]
 if(!ids.some(id=>inArtcc(flights[id],t,key)))return false
 const kinds=[row[2],row.other?.[0]].filter(Boolean)
 if(kinds.some(kind=>kind==='ARTCC'||kind==='Planner'||kind==='Review'))return true
 return !kinds.some(kind=>terminalKinds.has(kind))
}

export function enroutePair(event,flights,key='sim'){
 return event.ids.every(id=>inArtcc(flights[id],event.t,key))
}

export function resolved(before,after){
 if(before==null||after==null||!Number.isFinite(before)||!Number.isFinite(after))return null
 if(!before)return after?0:100
 return 100*(before-after)/before
}

function trackFor(f,arm){
 if(arm==='real')return f.real
 if(arm==='luna')return f.sim
 return f.terminal?.path||f.fleet?.path||f.sim
}

export async function scanArtcc(world,arm,progress,stop){
 const key=arm==='real'?'real':'sim'
 const scenario=(arm==='real'?world.recordedPolicy:world.separationPolicy)??'terminal'
 const entries=[],byId=new Map()
 let last=performance.now()
 for(const f of world.flights){
  if(progress&&performance.now()-last>16){
   await progress(.25*byId.size/world.flights.length)
   if(stop?.())return
   last=performance.now()
  }
  const path=trackFor(f,arm)
  if(!path?.length)continue
  const windows=artccWindows(f,path,world.airports)
  byId.set(f.id,windows)
  const clipped=clipPath(path,windows)
  if(clipped.length<2)continue
  entries.push({...f,start:clipped[0][0],end:clipped.at(-1)[0],[key]:clipped})
 }
 if(!entries.length)return {events:[],seconds:0,levels:[0,0,0],count:0}
 const result=await evaluate(entries,key,world.airports,{floor:-Infinity,scenario,continuous:true,stop,
  progress:progress?p=>progress(.25+.75*p):undefined})
 if(!result||stop?.())return
 const events=result.events.filter(e=>e.ids.every(id=>inWindows(byId.get(id),e.t)))
 return {...result,events,count:events.length,levels:[0,1,2].map(i=>events.filter(e=>e.rank===i).length)}
}

export function archivedHigh(scan){
 if(!scan)return null
 return scan.count??scan.events?.length??null
}

export function resolutionTable({initialHigh,combinedHigh,lunaHigh,artcc}){
 const detPct=resolved(initialHigh,combinedHigh)
 const lunaPct=lunaHigh==null?null:resolved(combinedHigh,lunaHigh)
 const lunaOverall=lunaHigh==null?null:resolved(initialHigh,lunaHigh)
 const artccLuna=artcc?.luna&&artcc?.deterministic?resolved(artcc.deterministic.count,artcc.luna.count):null
 const cell=v=>v==null?'—':(Math.round(v*10)/10).toFixed(1)+'%'
 return {detPct,lunaPct,lunaOverall,artccLuna,cell}
}
