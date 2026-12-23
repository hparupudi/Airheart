import {analyze} from './encounters.js'
import {sample} from './sample.js'
import {within} from './motion.js'
import {scanTraffic} from './traffic.js'

// A scan uses one revision of the replay even if another decision arrives.
// Maneuvers replace complete path arrays. Copy only references and slot rows.
export async function measure(flights,log,key,pause=()=>new Promise(resolve=>setTimeout(resolve,0))){
 const seconds={air:0,surface:0}
 const snapshot=flights.map(f=>({id:f.id,hex:f.hex,[key]:f[key]}))
 const tower=key==='sim'?log.filter(row=>row[2]==='Tower').map(r=>r.slice()):[]
 const scan=scanTraffic(snapshot,tower,key,seconds)
 let result,since=performance.now()
 while(!(result=scan.next()).done){
  if(performance.now()-since<9)continue
  await pause()
  since=performance.now()
 }
 const paths=new Map(snapshot.map(f=>[f.id,f[key]]))
 const longHold=result.value.filter(e=>e.type==='surface'&&e.ids.some(id=>{
  const path=paths.get(id)
  const anchor=sample(path,e.t)
  const near=p=>p&&p[3]==null&&within(p,anchor,6)
  let start=e.t,end=e.t
  const j=path.findIndex(p=>p[0]>=e.t)
  for(let i=j-1;near(path[i]);i--)start=path[i][0]
  for(let i=j;near(path[i]);i++)end=path[i][0]
  return end-start>60
 })).length
 const counts={air:0,surface:0,runway:key==='sim'?0:null}
 for(const e of result.value)counts[e.type]++
 counts.total=counts.air+counts.surface
 const rates={}
 for(const k of ['air','surface'])rates[k]=seconds[k]?counts[k]*360000/seconds[k]:null
 return {counts,seconds,rates,longHold,events:result.value}
}

export function difference(real,sim){
 if(real==null||sim==null)return null
 const delta=sim-real
 return {delta,percent:real?100*delta/real:null}
}

// One in-flight computation per immutable replay revision. Share the continuous
// analysis across Analytics, the map, the encounter list and the flight log.
const cache=new WeakMap()
export function comparison(world,notify=()=>{}){
 let task=cache.get(world)
 if(!task||task.review!==world.review||task.evidence!==world.separationEvidence){
  const snapshot={...world,flights:world.flights.map(f=>({...f}))}
  task={review:world.review,evidence:world.separationEvidence,subscribers:new Set(),message:'Preparing tracks…'}
  cache.set(world,task)
  task.promise=(async()=>{
   const result={}
   for(const side of ['real','sim']){
    const progress=async (fraction,classified)=>{
     task.message=(side==='real'?'ADS-B':'Simulation')+' · '+(classified==null?'Scanning ':'Assessing ')+Math.round(100*(classified??fraction))+'%'
     for(const update of task.subscribers)update(task.message)
     await new Promise(resolve=>setTimeout(resolve,0))
    }
    result[side]=await analyze(snapshot,side,{progress,stop:()=>cache.get(world)!==task})
    if(!result[side])throw Error('Replay changed')
   }
   return result
  })().catch(err=>{if(cache.get(world)===task)cache.delete(world);throw err})
 }
 task.subscribers.add(notify)
 notify(task.message)
 return task.promise.finally(()=>task.subscribers.delete(notify))
}
