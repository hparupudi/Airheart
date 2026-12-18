// Research encounter screens. Units are nautical miles, seconds, knots and feet.
import {distance} from '../engine.js'
import {sample,pos} from './sample.js'
import {runway} from './verify.js'
export function loss(p,q){
 if(!p||!q)return false
 if(p[3]==null||q[3]==null)return p[3]==null&&q[3]==null&&Math.max(p[4],q[4])>=4&&distance(pos(p),pos(q))<.025
 return Math.abs(p[3]-q[3])<(Math.max(p[3],q[3])>41000?2000:1000)&&distance(pos(p),pos(q))<5
}
export function slot(row){return row[0]+(row[4].startsWith('Cleared to land')?65:0)}
// Shared by the offline solver and the full-day comparison. Yield between
// time blocks so the browser can draw while a large replay is being scanned.
export function* scanTraffic(flights,log,key='sim',exposure){
 if(key!=='sim'&&key!=='real')throw Error('Unknown replay track')
 const seen=new Map(),out=[],bins=Array.from({length:8640},()=>[])
 function add(type,t,a,b,extra={}){
  const id=type+' '+Math.min(a,b)+' '+Math.max(a,b),prior=seen.get(id)
  if(prior&&t-prior.end<=(type==='air'?90:15)){prior.end=t;return}
  const e={type,t,end:t,ids:[a,b],...extra}
  out.push(e);seen.set(id,e)
 }
 function* scan(surface,step){
  for(const box of bins)box.length=0
  for(const f of flights){
   const path=f[key]
   let start=path[0][0],end=path.at(-1)[0]
   if(surface){
    if(path[0][3]!=null&&path.at(-1)[3]!=null)continue
    if(path[0][3]!=null)start=path.find(p=>p[3]==null)[0]-step
    if(path.at(-1)[3]!=null)end=path.findLast(p=>p[3]==null)[0]+step
   }
   for(let j=Math.max(0,Math.floor(start/10));j<bins.length&&j*10<=end;j++)bins[j].push(f)
  }
  for(let j=0;j<bins.length;j++)for(let t=j*10;t<(j+1)*10;t+=step){
   if(j%24===0&&t===j*10)yield
   const grid=new Map()
   for(const f of bins[j]){
    const p=sample(f[key],t)
    if(!p||(surface?p[3]!=null:p[3]<10000))continue
    if(exposure)exposure[surface?'surface':'air']+=step
    const x=Math.floor(p[1]*(surface?2300:11)),y=Math.floor(p[2]*(surface?1850:9))
    const cell=x*1000000+y
    for(const dx of [-1000000,0,1000000])for(let dy=-1;dy<=1;dy++){
     const list=grid.get(cell+dx+dy)
     if(list)for(const [g,q] of list)if(f.hex!==g.hex&&loss(p,q))add(surface?'surface':'air',t,g.id,f.id)
    }
    if(!grid.has(cell))grid.set(cell,[])
    grid.get(cell).push([f,p])
   }
  }
 }
 yield* scan(false,10);yield* scan(true,2)
 if(key==='real')return out.sort((a,b)=>a.t-b.t)
 const runways=new Map()
 const clearances=log.filter(r=>r[2]==='Tower'&&/^Cleared (for takeoff|to land)/.test(r[4])&&runway(r[4])).sort((a,b)=>slot(a)-slot(b))
 for(const r of clearances){
  const key=r[3]+':'+runway(r[4]),prev=runways.get(key)||[]
  for(const q of prev)if(q[1]!==r[1]&&slot(r)-slot(q)<65)add('runway',slot(q),q[1],r[1],{site:r[3],rw:runway(r[4]),gap:slot(r)-slot(q)})
  runways.set(key,[...prev.filter(q=>slot(r)-slot(q)<65),r])
 }
 return out.sort((a,b)=>a.t-b.t)
}
export function detect(flights,log,key='sim'){
 const scan=scanTraffic(flights,log,key)
 let result
 do{result=scan.next()}while(!result.done)
 return result.value
}
export function active(e,flights,log){
 if(e.type==='runway'){
  const slots=e.ids.map((id,i)=>log.find(r=>Math.abs(slot(r)-(e.t+(i?e.gap:0)))<.1&&r[1]===id&&r[2]==='Tower'&&r[3]===e.site&&r[4].startsWith('Cleared')&&runway(r[4])===e.rw))
  return slots.every(Boolean)&&Math.abs(slot(slots[0])-slot(slots[1]))<65
 }
 const [a,b]=e.ids.map(id=>flights[id].sim)
 for(let t=e.t;t<=e.end;t+=e.type==='air'?5:1)if(loss(sample(a,t),sample(b,t)))return true
 return false
}
export function owner(f,t,airports){
 const p=sample(f.sim,t)
 if(!p)return
 for(const [k] of [f.origin,f.dest]){
  const a=airports[k]
  if(!a)continue
  const d=distance(pos(p),pos([0,...a.p]))
  if(p[3]==null&&a.tower&&d<4)return ['Ground',k]
  if(p[3]!=null&&p[3]<=16000&&d<45&&a.app)return ['TRACON',a.app]
 }
 if(p[3]!=null)return ['ARTCC','ZTL '+(p[1]<34?'S':'N')+(p[2]<-84?'W':'E')]
}
