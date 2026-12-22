import {course,distance,move,inside} from '../public/engine.js'
import {dependencies,motion} from './terminal-surface.js'
import {point} from './terminal-air.js'

// Experimental resource intervals in seconds, never operational minima.
export function spacing(lead,follow){
 if(lead.kind!=='flight'||follow.kind!=='flight')return 8
 const extra={Super:65,Heavy:35,Medium:0,Light:0}
 return (lead.dep?20:32)+(extra[lead.wake]||0)+(follow.wake==='Light'?15:0)
}
export function overlaps(a,b){
 if(a.start>b.start)return overlaps(b,a)
 return a.end+spacing(a,b)>b.start
}
export function schedule(airports={}){
 const links=dependencies(airports)
 const slots=new Map()
 function intersects(op){
  return links.get(op.key)?.some(key=>slots.get(key)?.some(old=>op.start<old.end+8&&old.start<op.end+8))
 }
 function free(list){
  return list.every((op,i)=>!intersects(op)&&!slots.get(op.key)?.some(old=>overlaps(op,old))&&
   !list.slice(0,i).some(old=>old.key===op.key&&overlaps(op,old)))
 }
 function book(list){
  for(const op of list){
   if(!slots.has(op.key))slots.set(op.key,[])
   slots.get(op.key).push(op)
  }
 }
 return {free,book,intersects}
}

// Project onto runway axes in a local tangent plane.
function projection(a,b,p){
 const scale=60*Math.cos(a.lat*Math.PI/180)
 const x=(b.lon-a.lon)*scale,y=(b.lat-a.lat)*60
 const u=(p.lon-a.lon)*scale,v=(p.lat-a.lat)*60
 const length=Math.hypot(x,y)
 return {along:(x*u+y*v)/length,side:(y*u-x*v)/length,length}
}
function axes(a){
 return a.run.map(r=>[point(r.slice(2,4)),point(r.slice(4,6))])
}
export function observedSlots(id,a,rows){
 const tracks=[]
 if(!a.run.length)return tracks
 for(const [index,[start,end]] of axes(a).entries()){
  let last
  for(const [t,lat,lon,alt] of rows){
   if(alt!=null&&alt>a.p[2]+100)continue
   const p=projection(start,end,{lat,lon})
   if(Math.abs(p.side)>.032||p.along<-.025||p.along>p.length+.025)continue
   if(last&&last.end>=t-20)last.end=t+20
   else{last={key:id+'/'+index,kind:'fixed',start:t-20,end:t+20};tracks.push(last)}
  }
 }
 return tracks
}

// Adjacent taxiway vertices share nodes. Only mapped edges can be traversed.
// Parking positions are proxies on an apron or at a centerline terminus.
function taxiGraph(a){
 const nodes=[],byKey=new Map()
 const aprons=(a.surface||[]).filter(s=>s[0]==='Apron').map(([,n,poly])=>{
  const ys=poly.map(p=>p[0]),xs=poly.map(p=>p[1])
  return {poly,l:Math.min(...xs),r:Math.max(...xs),b:Math.min(...ys),t:Math.max(...ys)}
 })
 for(const [name,points] of a.lines||[]){
  let prev
  for(const [y,x] of points){
   const key=Math.round(y*1e5)+'/'+Math.round(x*1e5)
   if(!byKey.has(key)){
    const node={lat:y,lon:x,id:nodes.length,edges:[]}
    byKey.set(key,node);nodes.push(node)
   }
   const p=byKey.get(key)
   if(prev&&p!==prev){
    const len=distance(prev,p)
    prev.edges.push({to:p,name,len});p.edges.push({to:prev,name,len})
   }
   prev=p
  }
 }
 const run=axes(a)
 for(const p of nodes){
  if(run.some(([s,e])=>{
   const q=projection(s,e,p)
   return Math.abs(q.side)<.065&&q.along>-.05&&q.along<q.length+.05
  }))continue
  const {lat:y,lon:x}=p
  p.apron=aprons.some(v=>x>=v.l&&x<=v.r&&y>=v.b&&y<=v.t&&inside(y,x,v.poly))
  p.parking=p.apron||p.edges.length===1
 }
 return {nodes,run}
}
function routes(graph,r){
 const {nodes,run}=graph
 const start=move(r.a,r.h,r.length*(r.dep?.035:.77))
 const near=nodes.map(n=>({n,d:distance(n,start)})).filter(v=>v.d<.134).sort((a,b)=>a.d-b.d)
 if(!near.length)return []
 const {n:origin}=near[0]
 const todo=[origin],seen=new Map([[origin,{cost:0}]]),stands=[]
 while(todo.length){
  todo.sort((a,b)=>seen.get(b).cost-seen.get(a).cost)
  const p=todo.pop(),cost=seen.get(p).cost
  if(cost>3.5)break
  if(p.parking&&cost>.2)stands.push(p)
  for(const edge of p.edges){
   const {to,name,len}=edge
   if(seen.has(to)&&seen.get(to).cost<=cost+len)continue
   if(!seen.has(to))todo.push(to)
   seen.set(to,{cost:cost+len,prev:p,name})
  }
 }
 const chosen=[],paths=[]
 for(const p of stands.sort((a,b)=>Number(b.apron)-Number(a.apron))){
  if(chosen.some(q=>distance(q,p)<.04))continue
  chosen.push(p)
  const taxi=[],via=new Set(),cross=[]
  let q=p
  while(q){
   const {prev,name}=seen.get(q)
   taxi.unshift(q)
   if(name)via.add(name)
   q=prev
  }
  for(const [index,[a,b]] of run.entries()){
   let prev=projection(a,b,start)
   for(const [i,n] of taxi.entries()){
    const v=projection(a,b,n)
    if(prev.side*v.side<=0&&v.along>=0&&v.along<=v.length){
     if(index!==r.index||i>1&&Math.abs(v.along-(r.dep?.035:.77)*r.length)>.10)cross.push({index,i})
    }
    prev=v
   }
  }
  if(cross.some(x=>x.index===r.index))continue
  paths.push({taxi,stand:(p.apron?'Apron ':'Stand ')+(p.id+1),via:r.dep?[...via]:[...via].reverse(),cross})
  if(paths.length===10)break
 }
 return paths
}
export function groundPlanner(airports){
 const graphs=new Map(),cache=new Map()
 return function ground(r,contact,variant=0){
  if(!graphs.has(r.id))graphs.set(r.id,taxiGraph(airports[r.id]))
  const key=[r.id,r.index,r.name,r.dep].join('/')
  if(!cache.has(key))cache.set(key,routes(graphs.get(r.id),r))
  const options=cache.get(key)
  const option=options[variant%options.length]
  const sign=r.dep?-1:1
  let time=contact[0],p={lat:contact[1],lon:contact[2]},speed=contact[4]
  const rows=[],slots=[],crossings=[]
  function add(q,v){
   const len=distance(p,q)
   if(len<.0001)return
   time+=sign*7200*len/(speed+v)
   const h=sign<0?course(q,p):course(p,q)
   rows.push([+time.toFixed(3),+q.lat.toFixed(7),+q.lon.toFixed(7),null,v,+h.toFixed(1)])
   p=q;speed=v
  }
  const end=r.dep?.035:.77,begin=r.dep?.64:.09
  for(let i=1;i<=9;i++){
   const ratio=i/9
   add(move(r.a,r.h,r.length*(begin+(end-begin)*ratio)),+(Math.sqrt((1-ratio)*contact[4]**2+ratio*14**2)).toFixed(1))
  }
  const roll=time
  const slot={key:r.id+'/'+r.index,kind:'flight',dep:r.dep,wake:r.wake,start:Math.min(time,contact[0])-6,end:Math.max(time,contact[0])+6}
  slots.push(slot)
  if(option){
   for(const [i,q] of option.taxi.entries()){
    const prev=time
    add(q,i===option.taxi.length-1?0:14)
    for(const c of option.cross)if(c.i===i){
     const at=(prev+time)/2
     slots.push({key:r.id+'/'+c.index,kind:'cross',start:at-12,end:at+12})
     crossings.push({at,runway:airports[r.id].run[c.index].slice(0,2).join('/')})
    }
   }
   slots.push({key:r.id+'/'+option.stand,kind:'stand',start:time-90,end:time+90})
  }
  if(r.dep)rows.reverse()
  const legs=motion(airports[r.id],r.dep?[...rows,contact]:[contact,...rows])
  return {rows,slots,legs,options:options.length,event:{id:r.id,runway:r.name,index:r.index,dep:r.dep,wake:r.wake,
   at:contact[0],tail:r.tail,stand:option?.stand,via:option?.via,crossings,
   roll:Math.round(Math.abs(roll-contact[0])),taxi:Math.round(Math.abs(time-roll)),edge:rows.at(r.dep?0:-1)[0]}}
 }
}
