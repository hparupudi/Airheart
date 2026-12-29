import {compare,piece,record,evaluate} from '../public/ztl/benchmark.js'

// Dynamic reservations indexed by UTC and latitude. Store each short
// continuous leg in all touched bins, but compare each pair exactly once.
export function reservations(airports,policy){
 const bins=new Map(),stored=new Map()
 function visit(f,path,fn){
  for(let i=1;i<path.length;i++){
   const p=path[i-1],q=path[i]
   if(p[3]==null||q[3]==null)continue
   for(let j=Math.floor(p[0]/10);j*10<q[0];j++){
    const t=Math.max(j*10,p[0]),end=Math.min(j*10+10,q[0])
    const part=piece(f,p,q,t,end)
    fn(j*1000,part)
   }
  }
 }
 function commit(f,path){
  for(const [set,leg] of stored.get(f.id)||[])set.delete(leg)
  const refs=[]
  visit(f,path,(time,leg)=>{
   for(let y=Math.floor(leg.south*5);y<=Math.floor(leg.north*5);y++){
    const key=time+y
    if(!bins.has(key))bins.set(key,new Set())
    const bin=bins.get(key)
    bin.add(leg)
    if(f.demand)refs.push([bin,leg])
   }
  })
  if(f.demand)stored.set(f.id,refs)
 }
 function scan(f,path,floor=-Infinity,scenario=policy??'terminal',continuous=false){
  const hits=[],pad=scenario?.resolve?5000:2000
  visit(f,path,(time,a)=>{
   const lo=Math.floor((a.south-.17)*5),hi=Math.floor((a.north+.17)*5)
   for(let y=lo;y<=hi;y++){
    const bin=bins.get(time+y)
    if(!bin)continue
    for(const b of bin){
     if(a.f.hex===b.f.hex||a.east+.22<b.west||b.east+.22<a.west||
       a.top+pad<=b.bottom||b.top+pad<=a.bottom||y!==Math.max(lo,Math.floor(b.south*5)))continue
     let from=Math.max(a.t,b.t),to=Math.min(a.end,b.end)
     if(floor!==-Infinity){
      if(a.top<floor||b.top<floor)continue
      for(const part of [a,b]){
       if(part.bottom>=floor)continue
       const crossing=part.t+(floor-part.z)/part.dz
       if(part.dz>0)from=Math.max(from,crossing)
       else to=Math.min(to,crossing)
      }
     }
     if(from<to)compare(a,b,from,to,airports,scenario,e=>hits.push(e))
    }
   }
  })
  const events=[],latest=new Map()
  hits.sort((a,b)=>a.start-b.start)
  for(const e of hits){
   if(continuous){
    if(e.duration<=1e-8)continue
    e.parts=[{...e}]
   }
   record(events,latest,e,continuous)
  }
  return events
 }
 return {commit,scan,policy}
}

export function score(events){
 const counts=[0,0,events.length,0]
 for(const e of events){
  if(e.rank===2)counts[0]++
  if(e.rank>=1)counts[1]++
  counts[3]+=e.duration
 }
 return counts
}
export function better(a,b,protect=false){
 // During the final pass only, prefer removing the highest tier even at
 // the cost of up to two ordinary proximity episodes per removal. The
 // combined close-or-higher count cannot increase.
 if(protect&&a[0]<b[0]&&a[1]<=b[1]&&a[2]<=b[2]+2*(b[0]-a[0]))return true
 if(a[2]>b[2]||a[0]>b[0]||a[1]>b[1])return false
 for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]<b[i]
 return false
}
export function fleetScan(flights,key,airports,floor=-Infinity,scenario){
 return evaluate(flights.map(f=>({...f,start:0,end:86400})),key,airports,{floor,scenario})
}
export async function optimize(flights,airports,alternatives,policy){
 const index=reservations(airports,policy)
 for(const f of flights)index.commit(f,f.sim)
 const before=await fleetScan(flights,'sim',airports,-Infinity,policy)
 let audit=before
 for(let pass=0;pass<5;pass++){
  let changes=0
  const order=new Set(audit.events.flatMap(e=>pass%2?[...e.ids].reverse():e.ids))
  for(const id of order){
   const f=flights[id]
   if(!f.demand)continue
   const initial=index.scan(f,f.sim)
   if(!initial.length||pass===3&&!initial.some(e=>e.rank>=1)||pass===4&&!initial.some(e=>e.rank===2))continue
   const baseline=score(initial)
   let best=baseline,choice
   for(const proposal of alternatives(f,pass,initial)){
    if(!proposal)continue
    const candidate=score(index.scan(f,proposal.path))
    if(pass===4&&candidate[0]>=baseline[0])continue
    if(!better(candidate,best,pass===4))continue
    if(index.scan(f,proposal.path,-Infinity,policy?.guard??'guard').length)continue
    best=candidate;choice=proposal
    if(!best[2])break
   }
   if(!choice)continue
   index.commit(f,choice.path)
   f.plan=choice;f.sim=choice.path
   changes++
  }
  const next=await fleetScan(flights,'sim',airports,-Infinity,policy)
  console.log('Pass',pass+1,'changes',changes,'episodes',next.events.length,'tiers',next.levels)
  if(changes&&!better(score(next.events),score(audit.events),pass===4))throw Error('Full fleet check disagrees with reservations')
  audit=next
  if(!audit.events.length)break
 }
 return {before,audit}
}
